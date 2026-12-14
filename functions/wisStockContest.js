'use strict';

const { randomBytes } = require('node:crypto');
const { FieldPath } = require('firebase-admin/firestore');
const { HttpsError } = require('firebase-functions/v2/https');
const { assertScoreWorkflowSession } = require('./scoreWorkflowGuard');
const { sanitizePublicAvatar } = require('./studentAvatarCatalog');
const { contestWindowFills, contestPerformance, rankWisStockContest, priceAt } = require('./wisStockContestScore');

// 교사가 학급을 정해 여는 위스피(국내 주식) 대회. 학생 화면과 학생 쓰기 경로는
// 바꾸지 않고, 끝날 때 그 학급 학생들의 대회 시작 뒤 거래 기록만 읽어 순위를
// 만든다. 시작할 때 학급 계좌마다 기록 번호(revision)를 적어 두고, 끝날 때는
// 그 번호보다 뒤의 기록만 읽는다. 거래하지 않은 학생은 빈 조회 한 번이다.
// 대회 문서는 규칙 블록이 없는 경로라 이 함수(관리자 SDK)만 읽고 쓴다.

const ADMIN_EMAIL = 'westoria28@gmail.com';
const CLASS_LIMIT = 60;
const ACCOUNT_LIMIT = 80;
const HISTORY_PAGE = 100;
const HISTORY_PAGE_LIMIT = 30;
const RECENT_LIMIT = 6;
const AVATAR_RANK_LIMIT = 3;
// Orders fill 5~60 seconds after acceptance. An order accepted before the end is
// waited for (the screen retries); one still open this long after is left out.
const PENDING_WAIT_MS = 5 * 60_000;
// The screen's countdown may run a few seconds ahead of the server clock.
const AUTO_EARLY_MS = 15_000;
const DURATIONS = new Set([5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);
const HISTORY_FIELDS = ['kind', 'atMs', 'sequence', 'orderId', 'stockId', 'side', 'quantity', 'unitPrice', 'stockCashDelta', 'automaticSettlement'];
// 교사 위스피 `대회` 탭: 끝난 대회를 최신순으로 10개씩. 시작 시세·기록 번호는 읽지 않는다.
const LIST_PAGE = 10;
const LIST_FIELDS = ['schemaVersion', 'semesterId', 'grade', 'classNumber', 'status', 'startedAtMs', 'endsAtMs', 'endedAtMs',
  'durationMinutes', 'profitWeight', 'result'];

const record = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const safeInt = (value, min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const fail = (code, message, reason) => { throw new HttpsError(code, message, { reason }); };
const invalid = () => fail('invalid-argument', '대회 입력값을 확인해 주세요.', 'WIS_STOCK_CONTEST_INPUT_INVALID');
const allowed = (value, fields) => record(value) && Object.keys(value).every(key => ['year', 'semester', '_session', 'action', ...fields].includes(key));
const classPart = value => (typeof value === 'number' ? String(value) : value);
const classValue = value => typeof value === 'string' && /^\d{1,2}$/.test(value);
const rootPath = scope => `years/${scope.year}/semesters/${scope.semester}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const numberOrder = value => {
  const number = Number.parseInt(String(value || ''), 10);
  return Number.isSafeInteger(number) ? number : Number.MAX_SAFE_INTEGER;
};

function scopeInput(input) {
  if (!record(input) || !/^20\d{2}$/.test(input.year) || !/^[12]$/.test(input.semester)) invalid();
  return { year: input.year, semester: input.semester, semesterId: `${input.year}-${input.semester}` };
}

function contestView(id, value) {
  const view = {
    id, grade: value.grade, classNumber: value.classNumber, status: value.status,
    startedAtMs: value.startedAtMs, endsAtMs: value.endsAtMs, durationMinutes: value.durationMinutes,
    profitWeight: value.profitWeight, returnWeight: 100 - value.profitWeight,
  };
  if (safeInt(value.endedAtMs, 0)) view.endedAtMs = value.endedAtMs;
  if (value.status === 'FINISHED' && record(value.result)) view.result = value.result;
  return view;
}

/** `startState: false` for list reads, which leave out the start prices and revisions. */
function validContest(value, scope, startState = true) {
  return record(value) && value.schemaVersion === 1 && value.semesterId === scope.semesterId
    && classValue(value.grade) && classValue(value.classNumber) && ['RUNNING', 'FINISHED', 'CANCELLED'].includes(value.status)
    && safeInt(value.startedAtMs, 1) && safeInt(value.endsAtMs, value.startedAtMs + 1) && safeInt(value.profitWeight, 0, 100)
    && safeInt(value.durationMinutes, 1) && (!startState || (record(value.startPrices) && record(value.startRevisions)));
}

function createWisStockContest({ db, assertSession = assertScoreWorkflowSession, now = Date.now, wait = sleep }) {
  const contests = scope => db.collection(`${rootPath(scope)}/wis_stock_contests`);

  const identity = async request => {
    const session = await assertSession(request);
    const uid = request.auth?.uid;
    if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || (session?.uid && session.uid !== uid)) {
      fail('unauthenticated', '다시 로그인해 주세요.', 'WIS_STOCK_CONTEST_SESSION_INVALID');
    }
    return { uid, email: String(session?.email || request.auth?.token?.email || '').trim().toLowerCase() };
  };
  // Same teacher check as the stock management functions.
  const authority = async (tx, actor, write) => {
    const snapshot = await tx.get(db.doc(`users/${actor.uid}`)), profile = snapshot.data() || {};
    const perms = profile.teacherPortalEnabled === true && Array.isArray(profile.staffPermissions) ? profile.staffPermissions : [];
    if (!snapshot.exists || profile.disabled || profile.deletedAt || profile.isDeleted || profile.weplayDeletionPending
      || (actor.email !== ADMIN_EMAIL && profile.role !== 'teacher' && (profile.role === 'student'
        || !(perms.includes('point_manage') || (!write && perms.includes('point_read')))))) {
      fail('permission-denied', '위스피 대회를 운영할 권한이 없습니다.', 'WIS_STOCK_CONTEST_TEACHER_REQUIRED');
    }
  };
  const activeScope = async (tx, scope) => {
    const [config, pointer, manifest] = await Promise.all([
      tx.get(db.doc('site_settings/config')), tx.get(db.doc('site_settings/semester_active')),
      tx.get(db.doc(`semester_manifests/${scope.semesterId}`)),
    ]);
    if (!config.exists || String(config.data().year) !== scope.year || String(config.data().semester) !== scope.semester
      || !pointer.exists || pointer.data().semesterId !== scope.semesterId
      || !manifest.exists || manifest.data().status !== 'ACTIVE') {
      fail('failed-precondition', '현재 운영 중인 학기에서 다시 열어 주세요.', 'WIS_STOCK_CONTEST_SCOPE_CHANGED');
    }
  };
  const checked = async (actor, scope, write) => db.runTransaction(async tx => {
    await authority(tx, actor, write);
    await activeScope(tx, scope);
  }, { readOnly: true });

  const readClasses = async scope => {
    const snapshot = await db.collection('semester_classes').where('semesterId', '==', scope.semesterId).where('status', '==', 'ACTIVE')
      .select('semesterId', 'status', 'readOnly', 'grade', 'classNumber').limit(CLASS_LIMIT + 1).get();
    if (snapshot.size > CLASS_LIMIT) fail('failed-precondition', '학급 목록이 너무 많습니다.', 'WIS_STOCK_CONTEST_CLASSES_LIMIT');
    const unique = new Map();
    for (const doc of snapshot.docs) {
      const value = doc.data(), grade = classPart(value.grade), classNumber = classPart(value.classNumber);
      if (value.readOnly === true || !classValue(grade) || !classValue(classNumber)) continue;
      unique.set(`${grade}:${classNumber}`, { grade, classNumber });
    }
    return [...unique.values()].sort((a, b) => Number(a.grade) - Number(b.grade) || Number(a.classNumber) - Number(b.classNumber));
  };

  const readMarket = async (scope, tx) => {
    const ref = db.doc(`${rootPath(scope)}/wis_stock_markets/current`);
    const snapshot = await (tx ? tx.get(ref) : ref.get());
    const value = snapshot.exists ? snapshot.data() : null;
    if (!record(value) || value.semesterId !== undefined && value.semesterId !== scope.semesterId || !Array.isArray(value.stocks)) {
      return { stocks: [], sellFeeBps: 0 };
    }
    return {
      stocks: value.stocks.filter(stock => record(stock) && typeof stock.id === 'string' && /^stock_[a-f0-9]{24}$/.test(stock.id)
        && safeInt(stock.price, 1)),
      // Same default as the market rules when the field is missing.
      sellFeeBps: safeInt(value.rules?.sellFeeBps, 0, 1000) ? value.rules.sellFeeBps : 100,
    };
  };
  const classAccounts = (scope, contest, fields) => db.collection(`${rootPath(scope)}/wis_stock_accounts`)
    .where('grade', '==', contest.grade).where('classNumber', '==', contest.classNumber)
    .select(...fields).limit(ACCOUNT_LIMIT + 1).get().then(snapshot => {
      if (snapshot.size > ACCOUNT_LIMIT) fail('failed-precondition', '학급 계좌가 너무 많습니다.', 'WIS_STOCK_CONTEST_ACCOUNTS_LIMIT');
      return snapshot.docs.map(doc => doc.data()).filter(value => value.semesterId === scope.semesterId
        && typeof value.accountId === 'string' && value.grade === contest.grade && value.classNumber === contest.classNumber);
    });

  async function state(request) {
    const actor = await identity(request), input = request.data;
    if (!allowed(input, [])) invalid();
    const scope = scopeInput(input);
    await checked(actor, scope, false);
    const [classes, running, recent] = await Promise.all([
      readClasses(scope),
      contests(scope).where('status', '==', 'RUNNING').limit(CLASS_LIMIT + 1).get(),
      contests(scope).orderBy('startedAtMs', 'desc').limit(RECENT_LIMIT).get(),
    ]);
    if (running.size > CLASS_LIMIT) fail('failed-precondition', '진행 중인 대회가 너무 많습니다.', 'WIS_STOCK_CONTEST_RUNNING_LIMIT');
    const views = new Map();
    for (const doc of [...running.docs, ...recent.docs]) {
      const value = doc.data();
      if (validContest(value, scope) && value.status !== 'CANCELLED') views.set(doc.id, contestView(doc.id, value));
    }
    return { semesterId: scope.semesterId, nowMs: now(), classes,
      contests: [...views.values()].sort((a, b) => b.startedAtMs - a.startedAtMs) };
  }

  async function start(request) {
    const actor = await identity(request), input = request.data;
    if (!allowed(input, ['grade', 'classNumber', 'durationMinutes', 'profitWeight']) || !classValue(input.grade)
      || !classValue(input.classNumber) || !DURATIONS.has(input.durationMinutes)
      || !safeInt(input.profitWeight, 0, 100) || input.profitWeight % 10 !== 0) invalid();
    const scope = scopeInput(input);
    await checked(actor, scope, true);
    const classes = await readClasses(scope);
    if (!classes.some(item => item.grade === input.grade && item.classNumber === input.classNumber)) {
      fail('failed-precondition', '현재 학기의 학급을 다시 선택해 주세요.', 'WIS_STOCK_CONTEST_CLASS_INVALID');
    }
    // Read before the start time is taken: every later entry has a larger number.
    const startRevisions = Object.fromEntries((await classAccounts(scope, input, ['semesterId', 'accountId', 'revision', 'grade', 'classNumber']))
      .filter(value => safeInt(value.revision, 0)).map(value => [value.accountId, value.revision]));
    const id = `contest_${randomBytes(12).toString('hex')}`;
    const created = await db.runTransaction(async tx => {
      await authority(tx, actor, true);
      await activeScope(tx, scope);
      const busy = await tx.get(contests(scope).where('status', '==', 'RUNNING').where('grade', '==', input.grade)
        .where('classNumber', '==', input.classNumber).limit(1));
      if (busy.size) fail('failed-precondition', '이 학급은 이미 대회가 진행 중입니다.', 'WIS_STOCK_CONTEST_RUNNING');
      const { stocks } = await readMarket(scope, tx);
      const startedAtMs = now();
      const startPrices = Object.fromEntries(stocks.map(stock => [stock.id, priceAt(stock, startedAtMs)]).filter(([, price]) => safeInt(price, 1)));
      const contest = {
        schemaVersion: 1, id, semesterId: scope.semesterId, grade: input.grade, classNumber: input.classNumber,
        status: 'RUNNING', startedAtMs, endsAtMs: startedAtMs + input.durationMinutes * 60_000,
        durationMinutes: input.durationMinutes, profitWeight: input.profitWeight, startPrices, startRevisions,
        createdByUid: actor.uid, updatedAtMs: startedAtMs,
      };
      tx.create(contests(scope).doc(id), contest);
      return contest;
    });
    return { nowMs: now(), contest: contestView(id, created) };
  }

  const readContest = async (scope, id) => {
    const snapshot = await contests(scope).doc(id).get();
    const value = snapshot.exists ? snapshot.data() : null;
    if (!validContest(value, scope)) fail('not-found', '대회를 찾을 수 없습니다. 화면을 다시 열어 주세요.', 'WIS_STOCK_CONTEST_NOT_FOUND');
    return value;
  };

  /** One student's history entries recorded after `afterSequence` (the contest start). */
  const readEntries = async (scope, accountId, afterSequence) => {
    const entries = [];
    let after;
    for (let page = 0; page < HISTORY_PAGE_LIMIT; page++) {
      let query = db.collection(`${rootPath(scope)}/wis_stock_history`).where('accountId', '==', accountId)
        .where('sequence', '>', afterSequence).orderBy('sequence', 'desc').select(...HISTORY_FIELDS).limit(HISTORY_PAGE);
      if (after) query = query.startAfter(after);
      const snapshot = await query.get();
      entries.push(...snapshot.docs.map(doc => doc.data()));
      if (snapshot.size < HISTORY_PAGE) return entries;
      after = snapshot.docs.at(-1);
    }
    fail('resource-exhausted', '거래 기록이 너무 많아 대회를 집계하지 못했습니다.', 'WIS_STOCK_CONTEST_HISTORY_LIMIT');
  };

  // The same public-avatar check as the other avatar readers.
  const avatarUrl = async uid => {
    try {
      return sanitizePublicAvatar((await db.doc(`users/${uid}`).get()).data()?.avatar)?.thumbnailUrl;
    } catch {
      return undefined;
    }
  };

  async function settle(scope, contest, endAtMs) {
    // Accounts first: an order no longer pending here already has its fill entry.
    const accounts = await classAccounts(scope, contest, ['semesterId', 'accountId', 'studentUid', 'studentKey', 'displayName',
      'studentNumber', 'boardEligible', 'grade', 'classNumber', 'pendingOrders']);
    const students = accounts.filter(value => value.boardEligible !== false && typeof value.studentUid === 'string');
    const waiting = now() - endAtMs < PENDING_WAIT_MS && students.some(student => record(student.pendingOrders)
      && Object.values(student.pendingOrders).some(order => safeInt(order?.acceptedAtMs, 0)
        && order.acceptedAtMs >= contest.startedAtMs && order.acceptedAtMs <= endAtMs));
    if (waiting) fail('unavailable', '마감 직전 주문의 체결을 기다리고 있습니다.', 'WIS_STOCK_CONTEST_SETTLING');
    const { stocks, sellFeeBps } = await readMarket(scope);
    const endPrices = {}, unknownPrices = new Set();
    for (const stock of stocks) {
      const price = priceAt(stock, endAtMs);
      if (safeInt(price, 1)) endPrices[stock.id] = price;
      else unknownPrices.add(stock.id);
    }
    const performances = [];
    for (let index = 0; index < students.length; index += 8) {
      const batch = students.slice(index, index + 8);
      performances.push(...await Promise.all(batch.map(async student => {
        const startRevision = safeInt(contest.startRevisions[student.accountId], 0) ? contest.startRevisions[student.accountId] : 0;
        const entries = await readEntries(scope, student.accountId, startRevision);
        const performance = contestPerformance(contestWindowFills(entries, contest.startedAtMs, endAtMs),
          contest.startPrices, endPrices, sellFeeBps);
        return { student, performance };
      })));
    }
    if (performances.some(({ performance }) => performance.heldStockIds.some(stockId => unknownPrices.has(stockId)))) {
      fail('failed-precondition', '대회가 끝난 지 오래되어 종료 시각 시세를 확인할 수 없습니다. 이 대회는 취소해 주세요.', 'WIS_STOCK_CONTEST_TOO_OLD');
    }
    const participants = performances.filter(({ performance }) => performance.tradeCount > 0);
    const ranked = rankWisStockContest(participants.map(({ student, performance }) => ({
      key: student.studentKey || student.accountId, uid: student.studentUid,
      displayName: String(student.displayName || '학생'), studentNumber: String(student.studentNumber || ''),
      netProfit: performance.netProfit, returnBps: performance.returnBps, capital: performance.capital,
      tradeCount: performance.tradeCount, volume: performance.volume,
    })), contest.profitWeight);
    const avatars = await Promise.all(ranked.map(row => (row.rank <= AVATAR_RANK_LIMIT ? avatarUrl(row.uid) : undefined)));
    // Teacher instruction (2026-12-14): the record keeps every student of the class.
    // Students without a contest trade are listed apart, unranked, by number.
    const idle = performances.filter(({ performance }) => performance.tradeCount === 0).map(({ student }) => ({
      key: student.studentKey || student.accountId,
      displayName: String(student.displayName || '학생'), studentNumber: String(student.studentNumber || ''),
    })).sort((a, b) => numberOrder(a.studentNumber) - numberOrder(b.studentNumber) || a.displayName.localeCompare(b.displayName, 'ko'));
    return {
      result: {
        computedAtMs: now(), classSize: students.length, participantCount: ranked.length,
        tradeCount: ranked.reduce((total, row) => total + row.tradeCount, 0),
        rows: ranked.map(({ uid, ...row }, index) => (avatars[index] ? { ...row, avatarUrl: avatars[index] } : row)),
        idle,
      },
    };
  }

  async function finish(request) {
    const actor = await identity(request), input = request.data;
    if (!allowed(input, ['contestId', 'auto', 'endAtMs']) || typeof input.contestId !== 'string' || !/^contest_[a-f0-9]{24}$/.test(input.contestId)
      || (input.auto !== undefined && typeof input.auto !== 'boolean')
      || (input.endAtMs !== undefined && (!safeInt(input.endAtMs, 0) || input.auto === true))) invalid();
    const scope = scopeInput(input);
    await checked(actor, scope, true);
    const contest = await readContest(scope, input.contestId);
    if (contest.status === 'FINISHED') return { nowMs: now(), contest: contestView(input.contestId, contest) };
    if (contest.status === 'CANCELLED') fail('failed-precondition', '취소된 대회입니다.', 'WIS_STOCK_CONTEST_CANCELLED');
    // Time up on the screen: close exactly at the end, whatever the screen's clock says.
    if (input.auto === true) {
      const early = contest.endsAtMs - now();
      if (early > AUTO_EARLY_MS) fail('failed-precondition', '아직 대회 시간이 남아 있습니다.', 'WIS_STOCK_CONTEST_NOT_ENDED');
      if (early > 0) await wait(early);
    }
    // An early finish keeps the moment it was first pressed, so asking again while
    // fills settle does not move the end (and let new orders in).
    const endAtMs = input.auto === true ? contest.endsAtMs : Math.min(contest.endsAtMs, now(), input.endAtMs ?? Infinity);
    if (endAtMs < contest.startedAtMs) invalid();
    const { result } = await settle(scope, contest, endAtMs);
    const saved = await db.runTransaction(async tx => {
      const ref = contests(scope).doc(input.contestId), snapshot = await tx.get(ref), current = snapshot.data();
      if (!validContest(current, scope)) fail('not-found', '대회를 찾을 수 없습니다.', 'WIS_STOCK_CONTEST_NOT_FOUND');
      if (current.status === 'CANCELLED') fail('failed-precondition', '취소된 대회입니다.', 'WIS_STOCK_CONTEST_CANCELLED');
      if (current.status === 'FINISHED') return current;
      const next = { ...current, status: 'FINISHED', endedAtMs: endAtMs, finishedByUid: actor.uid, updatedAtMs: now(), result };
      tx.set(ref, next);
      return next;
    });
    return { nowMs: now(), contest: contestView(input.contestId, saved) };
  }

  async function cancel(request) {
    const actor = await identity(request), input = request.data;
    if (!allowed(input, ['contestId']) || typeof input.contestId !== 'string' || !/^contest_[a-f0-9]{24}$/.test(input.contestId)) invalid();
    const scope = scopeInput(input);
    await db.runTransaction(async tx => {
      await authority(tx, actor, true);
      await activeScope(tx, scope);
      const ref = contests(scope).doc(input.contestId), current = (await tx.get(ref)).data();
      if (!validContest(current, scope)) fail('not-found', '대회를 찾을 수 없습니다.', 'WIS_STOCK_CONTEST_NOT_FOUND');
      if (current.status !== 'RUNNING') fail('failed-precondition', '이미 끝난 대회입니다.', 'WIS_STOCK_CONTEST_NOT_RUNNING');
      const at = now();
      tx.set(ref, { ...current, status: 'CANCELLED', endedAtMs: Math.min(at, current.endsAtMs), cancelledByUid: actor.uid, updatedAtMs: at });
    });
    return { nowMs: now(), cancelled: input.contestId };
  }

  /**
   * Finished contests of this semester, newest first, 10 at a time; optionally one
   * class (grade and classNumber together). The cursor is the last listed contest's
   * start time and id. The class list for the filter comes with the first
   * unfiltered page only: the screen keeps it while the filter changes.
   */
  async function list(request) {
    const actor = await identity(request), input = request.data;
    if (!allowed(input, ['grade', 'classNumber', 'cursor'])) invalid();
    const filtered = input.grade !== undefined || input.classNumber !== undefined;
    if (filtered && (!classValue(input.grade) || !classValue(input.classNumber))) invalid();
    const { cursor } = input;
    if (cursor !== undefined && !(record(cursor) && Object.keys(cursor).every(key => ['startedAtMs', 'id'].includes(key))
      && safeInt(cursor.startedAtMs, 1) && typeof cursor.id === 'string' && /^contest_[a-f0-9]{24}$/.test(cursor.id))) invalid();
    const scope = scopeInput(input);
    await checked(actor, scope, false);
    let query = contests(scope).where('status', '==', 'FINISHED');
    if (filtered) query = query.where('grade', '==', input.grade).where('classNumber', '==', input.classNumber);
    query = query.orderBy('startedAtMs', 'desc').orderBy(FieldPath.documentId(), 'desc');
    if (cursor) query = query.startAfter(cursor.startedAtMs, cursor.id);
    const [page, classes] = await Promise.all([
      query.select(...LIST_FIELDS).limit(LIST_PAGE + 1).get(),
      cursor || filtered ? null : readClasses(scope),
    ]);
    const docs = page.docs.slice(0, LIST_PAGE), last = docs.at(-1);
    const views = docs.flatMap(doc => {
      const value = doc.data();
      return validContest(value, scope, false) && value.status === 'FINISHED' && record(value.result) ? [contestView(doc.id, value)] : [];
    });
    return {
      nowMs: now(), contests: views,
      nextCursor: page.docs.length > LIST_PAGE ? { startedAtMs: last.data().startedAtMs, id: last.id } : null,
      ...(classes ? { classes } : {}),
    };
  }

  async function manageWisStockContest(request) {
    const action = request.data?.action;
    if (action === 'STATE') return state(request);
    if (action === 'LIST') return list(request);
    if (action === 'START') return start(request);
    if (action === 'FINISH') return finish(request);
    if (action === 'CANCEL') return cancel(request);
    return invalid();
  }

  return { manageWisStockContest };
}

module.exports = { createWisStockContest };
