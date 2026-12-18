// 위스피 주식 계좌 비밀번호(4자리 숫자).
// - 비밀번호는 서버에만 scrypt 해시로 저장한다. 클라이언트 규칙은 이 컬렉션을 열지 않는다.
// - 맞는 비밀번호를 넣으면 이 로그인 세션(auth_time)에만 묶인 잠금 해제 토큰을 준다.
//   주식 계좌 조회·거래 함수는 모두 이 토큰을 서버에서 다시 확인한다.
// - 학교 태블릿처럼 다른 학생의 로그인이 남은 기기에서도 비밀번호 없이는 계좌를 열 수 없다.
const { createHash, randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { assertScoreWorkflowSession } = require('./scoreWorkflowGuard');

const PIN_COLLECTION = 'wis_stock_pins';
const PIN_PROOF_FIELD = '_stockPin';
const UNLOCK_TTL_MS = 30 * 60_000;
const SOFT_LOCK_EVERY = 5;
const SOFT_LOCK_MS = 10 * 60_000;
const HARD_LOCK_AT = 15;
const SET_FRESH_LOGIN_MS = 30 * 60_000;
const ADMIN_EMAIL = 'westoria28@gmail.com';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const safeInt = (value, minimum = 0) => Number.isSafeInteger(value) && value >= minimum;
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const fail = (reason, message, code = 'failed-precondition', extra = {}) => {
  throw new HttpsError(code, message, { reason, ...extra });
};
const pinRef = (db, uid) => db.doc(`${PIN_COLLECTION}/${uid}`);
const pinShapeValid = pin => typeof pin === 'string' && /^\d{4}$/.test(pin);
// 같은 숫자 반복(1111)과 한 칸씩 오르내리는 숫자(1234, 4321, 7890 제외)는 쓰지 않는다.
function pinTooSimple(pin) {
  const digits = [...pin].map(Number);
  if (digits.every(digit => digit === digits[0])) return true;
  const steps = digits.slice(1).map((digit, index) => digit - digits[index]);
  return steps.every(step => step === 1) || steps.every(step => step === -1);
}
const hashPin = (uid, pin, salt) => scryptSync(`${uid}\n${pin}`, salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
const tokenValid = token => typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
const hasPin = data => !!record(data) && typeof data.pinHash === 'string' && /^[a-f0-9]{64}$/.test(data.pinHash)
  && typeof data.pinSalt === 'string' && /^[a-f0-9]{32}$/.test(data.pinSalt);

function publicStatus(data, nowMs) {
  const failedCount = safeInt(data?.failedCount) ? data.failedCount : 0;
  const lockedUntilMs = safeInt(data?.lockedUntilMs) && data.lockedUntilMs > nowMs ? data.lockedUntilMs : 0;
  const hardLocked = data?.hardLocked === true;
  return { hasPin: hasPin(data), hardLocked, lockedUntilMs,
    remainingAttempts: hardLocked ? 0 : SOFT_LOCK_EVERY - (failedCount % SOFT_LOCK_EVERY), serverNowMs: nowMs };
}
// 비밀번호를 처음 만들 때(교사 초기화 뒤 포함)는 방금 로그인한 세션이어야 한다.
// 학교 태블릿에 몇 주째 남아 있는 다른 학생의 로그인으로 남이 먼저 비밀번호를
// 정해 버리지 못하게 한다.
const freshLogin = (authTime, nowMs) => nowMs - authTime * 1000 <= SET_FRESH_LOGIN_MS;
function issueUnlock(authTime, nowMs) {
  const token = randomBytes(32).toString('base64url');
  return { token, unlock: { tokenHash: sha256(token), authTime, issuedAtMs: nowMs, expiresAtMs: nowMs + UNLOCK_TTL_MS } };
}

/** 위스를 쓰는 함수가 처리 전에 부른다. 토큰·로그인 세션·만료를 모두 서버 기록과 대조한다. */
async function assertWisStockPinUnlocked({ db, uid, authTime, token, nowMs = Date.now() }) {
  // 새 화면은 사유(reason)를 보고 비밀번호 창을 띄운다. 비밀번호 기능 전에 열어 둔 옛 화면은
  // 이 사유를 몰라 permission-denied면 "지금은 이 작업을 할 수 없습니다"만 보이므로,
  // 서버 문구를 그대로 보이는 failed-precondition으로 새로고침을 안내한다.
  const required = () => fail('WIS_STOCK_PIN_REQUIRED',
    '위스 비밀번호가 필요해요. 화면을 새로고침한 뒤 비밀번호를 입력해 주세요.', 'failed-precondition');
  if (!tokenValid(token)) required();
  const snapshot = await pinRef(db, uid).get();
  const data = snapshot.exists ? snapshot.data() : null;
  const unlock = data?.unlock;
  if (!hasPin(data) || data.hardLocked === true || !record(unlock) || unlock.authTime !== authTime
    || !safeInt(unlock.expiresAtMs) || unlock.expiresAtMs <= nowMs || typeof unlock.tokenHash !== 'string'
    || unlock.tokenHash.length !== 64) required();
  const expected = Buffer.from(unlock.tokenHash, 'hex'), actual = Buffer.from(sha256(token), 'hex');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) required();
}

function createWisStockPin({ db, assertSession = assertScoreWorkflowSession, now = Date.now }) {
  const studentActor = async request => {
    const authority = await assertSession(request);
    const uid = request.auth?.uid, authTime = request.auth?.token?.auth_time;
    if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !safeInt(authTime, 1) || authority?.uid !== uid)
      fail('WIS_STOCK_SESSION_INVALID', '다시 로그인해 주세요.', 'unauthenticated');
    const profile = (await db.doc(`users/${uid}`).get()).data() || {};
    if (profile.role !== 'student' || profile.disabled || profile.deletedAt || profile.isDeleted || profile.weplayDeletionPending)
      fail('WIS_STOCK_STUDENT_REQUIRED', '학생 계정에서만 쓸 수 있습니다.', 'permission-denied');
    return { uid, authTime };
  };
  const inputOf = (request, fields) => {
    const input = request.data;
    if (!record(input) || Object.keys(input).some(key => !['action', '_session', ...fields].includes(key)))
      fail('WIS_STOCK_PIN_INPUT_INVALID', '입력을 다시 확인해 주세요.', 'invalid-argument');
    return input;
  };

  // action: status | set | unlock | lock
  const commandStudentWisStockPin = async request => {
    const action = request.data?.action;
    if (!['status', 'set', 'unlock', 'lock'].includes(action))
      fail('WIS_STOCK_PIN_INPUT_INVALID', '입력을 다시 확인해 주세요.', 'invalid-argument');
    const input = inputOf(request, action === 'lock' ? [PIN_PROOF_FIELD] : action === 'status' ? [] : ['pin']);
    const actor = await studentActor(request), ref = pinRef(db, actor.uid);
    if (action === 'status') {
      const snapshot = await ref.get();
      const data = snapshot.exists ? snapshot.data() : null, atMs = now();
      return { ...publicStatus(data, atMs), needsFreshLogin: !hasPin(data) && !freshLogin(actor.authTime, atMs) };
    }
    if (action === 'lock') {
      const token = input[PIN_PROOF_FIELD];
      if (!tokenValid(token)) return { locked: true };
      await db.runTransaction(async tx => {
        const snapshot = await tx.get(ref), data = snapshot.exists ? snapshot.data() : null;
        if (record(data?.unlock) && data.unlock.tokenHash === sha256(token)) tx.update(ref, { unlock: null, updatedAtMs: now() });
      });
      return { locked: true };
    }
    const pin = input.pin;
    if (!pinShapeValid(pin)) fail('WIS_STOCK_PIN_INPUT_INVALID', '숫자 4자리를 입력해 주세요.', 'invalid-argument');
    if (action === 'set') {
      if (!freshLogin(actor.authTime, now()))
        fail('WIS_STOCK_PIN_FRESH_LOGIN_REQUIRED', '비밀번호를 처음 만들려면 로그아웃한 뒤 다시 로그인해 주세요.');
      if (pinTooSimple(pin)) fail('WIS_STOCK_PIN_TOO_SIMPLE', '같은 숫자나 연속된 숫자는 쓸 수 없어요.', 'invalid-argument');
      const salt = randomBytes(16).toString('hex'), pinHash = hashPin(actor.uid, pin, salt);
      return db.runTransaction(async tx => {
        const snapshot = await tx.get(ref), atMs = now();
        if (hasPin(snapshot.exists ? snapshot.data() : null))
          fail('WIS_STOCK_PIN_ALREADY_SET', '이미 비밀번호가 있습니다. 비밀번호를 입력해 주세요.');
        const { token, unlock } = issueUnlock(actor.authTime, atMs);
        tx.set(ref, { schemaVersion: 1, uid: actor.uid, pinSalt: salt, pinHash, setAtMs: atMs, updatedAtMs: atMs,
          failedCount: 0, lockedUntilMs: 0, hardLocked: false, lastUnlockAtMs: atMs, unlock });
        return { token, expiresAtMs: unlock.expiresAtMs };
      });
    }
    // unlock: 실패 횟수 기록이 남도록 트랜잭션은 결과만 돌려주고, 오류는 커밋 뒤에 던진다.
    const result = await db.runTransaction(async tx => {
      const snapshot = await tx.get(ref), data = snapshot.exists ? snapshot.data() : null, atMs = now();
      if (!hasPin(data)) return { error: 'WIS_STOCK_PIN_NOT_SET' };
      const status = publicStatus(data, atMs);
      if (status.hardLocked) return { error: 'WIS_STOCK_PIN_HARD_LOCKED' };
      if (status.lockedUntilMs) return { error: 'WIS_STOCK_PIN_LOCKED', lockedUntilMs: status.lockedUntilMs };
      const expected = Buffer.from(data.pinHash, 'hex'), actual = Buffer.from(hashPin(actor.uid, pin, data.pinSalt), 'hex');
      if (!timingSafeEqual(expected, actual)) {
        const failedCount = (safeInt(data.failedCount) ? data.failedCount : 0) + 1;
        const hardLocked = failedCount >= HARD_LOCK_AT;
        const lockedUntilMs = !hardLocked && failedCount % SOFT_LOCK_EVERY === 0 ? atMs + SOFT_LOCK_MS : 0;
        tx.update(ref, { failedCount, hardLocked, lockedUntilMs, lastFailureAtMs: atMs, updatedAtMs: atMs, unlock: null });
        if (hardLocked) return { error: 'WIS_STOCK_PIN_HARD_LOCKED' };
        if (lockedUntilMs) return { error: 'WIS_STOCK_PIN_LOCKED', lockedUntilMs };
        return { error: 'WIS_STOCK_PIN_MISMATCH', remainingAttempts: SOFT_LOCK_EVERY - (failedCount % SOFT_LOCK_EVERY) };
      }
      const { token, unlock } = issueUnlock(actor.authTime, atMs);
      tx.update(ref, { failedCount: 0, lockedUntilMs: 0, lastUnlockAtMs: atMs, updatedAtMs: atMs, unlock });
      return { token, expiresAtMs: unlock.expiresAtMs };
    });
    if (result.error === 'WIS_STOCK_PIN_NOT_SET') fail(result.error, '먼저 주식 계좌 비밀번호를 만들어 주세요.');
    if (result.error === 'WIS_STOCK_PIN_HARD_LOCKED')
      fail(result.error, '비밀번호를 여러 번 틀려 잠겼어요. 선생님께 비밀번호 초기화를 요청해 주세요.', 'permission-denied');
    if (result.error === 'WIS_STOCK_PIN_LOCKED')
      fail(result.error, '비밀번호를 5번 틀려 10분 동안 입력할 수 없어요.', 'permission-denied', { lockedUntilMs: result.lockedUntilMs });
    if (result.error === 'WIS_STOCK_PIN_MISMATCH')
      fail(result.error, '비밀번호가 일치하지 않아요.', 'permission-denied', { remainingAttempts: result.remainingAttempts });
    return result;
  };

  // 교사: 투자 현황판에서 고른 학생(studentKey)의 비밀번호를 지운다. 학생은 다음에 새로 만든다.
  const resetStudentWisStockPin = async request => {
    const session = await assertSession(request, { highRisk: true });
    const uid = request.auth?.uid, input = request.data;
    if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || (session?.uid && session.uid !== uid))
      fail('WIS_STOCK_SESSION_INVALID', '다시 로그인해 주세요.', 'unauthenticated');
    if (!record(input) || Object.keys(input).some(key => !['year', 'semester', 'studentKey', '_session'].includes(key))
      || typeof input.year !== 'string' || !/^20\d{2}$/.test(input.year) || !['1', '2'].includes(input.semester)
      || typeof input.studentKey !== 'string' || !/^student_[a-f0-9]{24}$/.test(input.studentKey))
      fail('WIS_STOCK_PIN_INPUT_INVALID', '입력을 다시 확인해 주세요.', 'invalid-argument');
    const email = String(session?.email || request.auth?.token?.email || '').trim().toLowerCase();
    const teacher = (await db.doc(`users/${uid}`).get()).data() || {};
    const perms = teacher.teacherPortalEnabled === true && Array.isArray(teacher.staffPermissions) ? teacher.staffPermissions : [];
    if (teacher.disabled || teacher.deletedAt || teacher.isDeleted
      || (email !== ADMIN_EMAIL && teacher.role !== 'teacher' && (teacher.role === 'student' || !perms.includes('point_manage'))))
      fail('WIS_STOCK_TEACHER_REQUIRED', '위스 주식 관리 권한이 없습니다.', 'permission-denied');
    const semesterId = `${input.year}-${input.semester}`;
    const accounts = await db.collection(`years/${input.year}/semesters/${input.semester}/wis_stock_accounts`)
      .where('studentKey', '==', input.studentKey).limit(2).get();
    const studentUid = accounts.size === 1 ? accounts.docs[0].data().studentUid : null;
    if (typeof studentUid !== 'string' || accounts.docs[0].data().semesterId !== semesterId
      || `student_${sha256(studentUid).slice(0, 24)}` !== input.studentKey)
      fail('WIS_STOCK_PIN_STUDENT_NOT_FOUND', '학생 주식 계좌를 찾지 못했습니다.', 'not-found');
    const atMs = now();
    await pinRef(db, studentUid).set({ schemaVersion: 1, uid: studentUid, pinSalt: null, pinHash: null, failedCount: 0,
      lockedUntilMs: 0, hardLocked: false, unlock: null, resetAtMs: atMs, resetBy: uid, updatedAtMs: atMs }, { merge: true });
    return { reset: true, resetAtMs: atMs };
  };
  return { commandStudentWisStockPin, resetStudentWisStockPin };
}

module.exports = { createWisStockPin, assertWisStockPinUnlocked, pinTooSimple, PIN_COLLECTION, PIN_PROOF_FIELD,
  UNLOCK_TTL_MS, SOFT_LOCK_EVERY, SOFT_LOCK_MS, HARD_LOCK_AT, SET_FRESH_LOGIN_MS };
