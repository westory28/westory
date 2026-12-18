// 위스피 주식 계좌 비밀번호: 설정·잠금 해제·잠금·교사 초기화와 거래 함수의 서버 검사.
// 메모리 안의 가짜 DB만 쓴다(에뮬레이터·운영 접근 없음).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWisStockPin, assertWisStockPinUnlocked, pinTooSimple, UNLOCK_TTL_MS, SOFT_LOCK_MS, SET_FRESH_LOGIN_MS } = require('../wisStockPin');
const { createWisStockTrading } = require('../wisStockTrading');

function fakeDb(seed = {}) {
  const docs = new Map(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  const snap = path => ({ exists: docs.has(path), id: path.split('/').at(-1), data: () => structuredClone(docs.get(path)) });
  const ref = path => ({ path, get: async () => snap(path),
    set: async (value, options) => { docs.set(path, options?.merge ? { ...(docs.get(path) || {}), ...structuredClone(value) } : structuredClone(value)); },
    update: async value => { if (!docs.has(path)) throw new Error('missing'); docs.set(path, { ...docs.get(path), ...structuredClone(value) }); } });
  const collection = path => {
    const filters = [];
    const query = { where: (field, op, value) => { filters.push([field, value]); return query; }, limit: () => query,
      get: async () => { const hits = [...docs.keys()].filter(key => key.startsWith(path + '/') && key.split('/').length === path.split('/').length + 1)
        .filter(key => filters.every(([field, value]) => docs.get(key)[field] === value)).map(snap);
        return { size: hits.length, docs: hits }; } };
    return query;
  };
  const db = { docs, doc: ref, collection,
    runTransaction: async callback => {
      const writes = [];
      const tx = { get: async r => snap(r.path), getAll: async (...refs) => refs.map(r => snap(r.path)),
        set: (r, v, o) => writes.push(() => r.set(v, o)), update: (r, v) => writes.push(() => r.update(v)),
        create: (r, v) => writes.push(() => r.set(v)) };
      const result = await callback(tx);
      for (const write of writes) await write();
      return result;
    } };
  return db;
}
const reason = expected => error => { assert.equal(error?.details?.reason, expected, error?.message); return true; };
const UID = 'studentA', AUTH = 1797000000, TEACHER = 'teacherT';
const setup = () => {
  // 검사 시작 시각은 로그인 1분 뒤(비밀번호를 처음 만들 수 있는 때).
  let clock = AUTH * 1000 + 60_000;
  const db = fakeDb({ [`users/${UID}`]: { role: 'student' }, [`users/${TEACHER}`]: { role: 'teacher' }, 'users/studentB': { role: 'student' },
    'years/2026/semesters/2/wis_stock_accounts/wisacct_a': { studentUid: UID, semesterId: '2026-2',
      studentKey: `student_${require('node:crypto').createHash('sha256').update(UID).digest('hex').slice(0, 24)}` } });
  const api = createWisStockPin({ db, assertSession: async request => ({ uid: request.auth.uid, email: '' }), now: () => clock });
  const call = (action, extra = {}, uid = UID, authTime = AUTH) => api.commandStudentWisStockPin({ auth: { uid, token: { auth_time: authTime } },
    data: { action, _session: { revision: 'x' }, ...extra } });
  return { db, api, call, tick: ms => { clock += ms; }, now: () => clock };
};

test('단순한 비밀번호 판별', () => {
  for (const pin of ['0000', '1111', '1234', '4321', '6789', '9876']) assert.equal(pinTooSimple(pin), true, pin);
  for (const pin of ['2580', '1357', '7890', '1122', '0901']) assert.equal(pinTooSimple(pin), false, pin);
});

test('설정 → 잠금 해제 토큰은 같은 로그인 세션에서만, 만료 전까지만 통과', async () => {
  const f = setup();
  assert.equal((await f.call('status')).hasPin, false);
  await assert.rejects(f.call('set', { pin: '1111' }), reason('WIS_STOCK_PIN_TOO_SIMPLE'));
  await assert.rejects(f.call('set', { pin: '12a4' }), reason('WIS_STOCK_PIN_INPUT_INVALID'));
  const { token, expiresAtMs } = await f.call('set', { pin: '2580' });
  assert.equal(expiresAtMs, f.now() + UNLOCK_TTL_MS);
  const stored = f.db.docs.get(`wis_stock_pins/${UID}`);
  assert.ok(!JSON.stringify(stored).includes('2580') && !JSON.stringify(stored).includes(token), '원문 비밀번호·토큰 저장 금지');
  await assertWisStockPinUnlocked({ db: f.db, uid: UID, authTime: AUTH, token, nowMs: f.now() });
  await assert.rejects(assertWisStockPinUnlocked({ db: f.db, uid: UID, authTime: AUTH + 1, token, nowMs: f.now() }), reason('WIS_STOCK_PIN_REQUIRED'));
  await assert.rejects(assertWisStockPinUnlocked({ db: f.db, uid: UID, authTime: AUTH, token: undefined, nowMs: f.now() }), reason('WIS_STOCK_PIN_REQUIRED'));
  await assert.rejects(assertWisStockPinUnlocked({ db: f.db, uid: 'studentB', authTime: AUTH, token, nowMs: f.now() }), reason('WIS_STOCK_PIN_REQUIRED'));
  await assert.rejects(assertWisStockPinUnlocked({ db: f.db, uid: UID, authTime: AUTH, token, nowMs: expiresAtMs }), reason('WIS_STOCK_PIN_REQUIRED'));
  await assert.rejects(f.call('set', { pin: '1357' }), reason('WIS_STOCK_PIN_ALREADY_SET'));
  // 다른 기기(다른 로그인 세션)에서 다시 열면 이전 토큰은 무효가 된다.
  const second = await f.call('unlock', { pin: '2580' }, UID, AUTH + 5);
  await assert.rejects(assertWisStockPinUnlocked({ db: f.db, uid: UID, authTime: AUTH, token, nowMs: f.now() }), reason('WIS_STOCK_PIN_REQUIRED'));
  await assertWisStockPinUnlocked({ db: f.db, uid: UID, authTime: AUTH + 5, token: second.token, nowMs: f.now() });
  await f.call('lock', { _stockPin: second.token }, UID, AUTH + 5);
  await assert.rejects(assertWisStockPinUnlocked({ db: f.db, uid: UID, authTime: AUTH + 5, token: second.token, nowMs: f.now() }), reason('WIS_STOCK_PIN_REQUIRED'));
});

test('5번 틀리면 10분 잠금, 15번이면 교사 초기화 전까지 잠금', async () => {
  const f = setup();
  await f.call('set', { pin: '2580' });
  for (let i = 1; i <= 4; i++)
    await assert.rejects(f.call('unlock', { pin: '0001' }), error => error.details.reason === 'WIS_STOCK_PIN_MISMATCH' && error.details.remainingAttempts === 5 - i);
  await assert.rejects(f.call('unlock', { pin: '0001' }), reason('WIS_STOCK_PIN_LOCKED'));
  await assert.rejects(f.call('unlock', { pin: '2580' }), reason('WIS_STOCK_PIN_LOCKED'));
  f.tick(SOFT_LOCK_MS);
  const ok = await f.call('unlock', { pin: '2580' });
  assert.ok(ok.token);
  assert.equal(f.db.docs.get(`wis_stock_pins/${UID}`).failedCount, 0);
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 5; i++) await assert.rejects(f.call('unlock', { pin: '0001' }));
    f.tick(SOFT_LOCK_MS);
  }
  await assert.rejects(f.call('unlock', { pin: '2580' }), reason('WIS_STOCK_PIN_HARD_LOCKED'));
  await assert.rejects(assertWisStockPinUnlocked({ db: f.db, uid: UID, authTime: AUTH, token: ok.token, nowMs: f.now() }), reason('WIS_STOCK_PIN_REQUIRED'));
  const studentKey = f.db.docs.get('years/2026/semesters/2/wis_stock_accounts/wisacct_a').studentKey;
  const reset = (uid, key = studentKey) => f.api.resetStudentWisStockPin({ auth: { uid, token: {} },
    data: { year: '2026', semester: '2', studentKey: key, _session: { revision: 'x' } } });
  await assert.rejects(reset('studentB'), reason('WIS_STOCK_TEACHER_REQUIRED'));
  await assert.rejects(reset(TEACHER, 'student_' + '0'.repeat(24)), reason('WIS_STOCK_PIN_STUDENT_NOT_FOUND'));
  await reset(TEACHER);
  const status = await f.call('status');
  assert.equal(status.hasPin, false); assert.equal(status.hardLocked, false);
  // 초기화 뒤에도 오래된 로그인(40분 전)으로는 새 비밀번호를 만들 수 없다.
  assert.equal(status.needsFreshLogin, true);
  await assert.rejects(f.call('set', { pin: '1357' }), reason('WIS_STOCK_PIN_FRESH_LOGIN_REQUIRED'));
  const fresh = Math.floor(f.now() / 1000) - 60;
  assert.equal((await f.call('status', {}, UID, fresh)).needsFreshLogin, false);
  assert.ok((await f.call('set', { pin: '1357' }, UID, fresh)).token);
});

test('처음 만들기는 로그인 30분 안에만', async () => {
  const f = setup();
  assert.equal((await f.call('status')).needsFreshLogin, false);
  f.tick(SET_FRESH_LOGIN_MS);
  await assert.rejects(f.call('set', { pin: '2580' }), reason('WIS_STOCK_PIN_FRESH_LOGIN_REQUIRED'));
  assert.equal(f.db.docs.has(`wis_stock_pins/${UID}`), false);
  // 이미 만든 비밀번호는 오래된 로그인에서도 입력해 열 수 있다.
  const g = setup();
  await g.call('set', { pin: '2580' });
  g.tick(SET_FRESH_LOGIN_MS * 4);
  assert.equal((await g.call('status')).needsFreshLogin, false);
  assert.ok((await g.call('unlock', { pin: '2580' })).token);
});

test('교사 계정은 학생 비밀번호를 만들 수 없음', async () => {
  const f = setup();
  await assert.rejects(f.call('status', {}, TEACHER), reason('WIS_STOCK_STUDENT_REQUIRED'));
});

test('주식 계좌 함수는 비밀번호 잠금 해제 없이 거부', async () => {
  const f = setup();
  const trading = createWisStockTrading({ db: f.db, assertSession: async request => ({ uid: request.auth.uid }), now: f.now });
  const request = extra => ({ auth: { uid: UID, token: { auth_time: AUTH } },
    data: { year: '2026', semester: '2', _session: { revision: 'a'.repeat(64) }, ...extra } });
  await assert.rejects(trading.getStudentWisStockState(request({})), reason('WIS_STOCK_PIN_REQUIRED'));
  await assert.rejects(trading.placeStudentWisStockOrder(request({ requestId: 'r'.repeat(20), stockId: 'stock_' + 'a'.repeat(24), side: 'BUY',
    quantity: 1, quote: { price: 1, atMs: 1, marketRevision: 0 } })), reason('WIS_STOCK_PIN_REQUIRED'));
  await assert.rejects(trading.transferStudentWisStock(request({ requestId: 'r'.repeat(20), direction: 'DEPOSIT', amount: 1, _stockPin: 'x'.repeat(43) })),
    reason('WIS_STOCK_PIN_REQUIRED'));
  const { token } = await f.call('set', { pin: '2580' });
  // 잠금 해제 뒤에는 비밀번호 검사를 지나 다음 단계(가짜 DB의 학기 정보)에서 멈춘다.
  await assert.rejects(trading.getStudentWisStockState(request({ _stockPin: token })),
    error => error?.details?.reason !== 'WIS_STOCK_PIN_REQUIRED');
});
