const assert = require('node:assert/strict');
const { test } = require('node:test');
const { contestPerformance, contestFill, contestWindowFills, rankWisStockContest, priceAt, sellFee } = require('../wisStockContestScore');
const { createWisStockContest } = require('../wisStockContest');
const { FieldPath } = require('firebase-admin/firestore');

const A = 'stock_' + 'a'.repeat(24), B = 'stock_' + 'b'.repeat(24);
let sequence = 0;
const fill = (stockId, side, quantity, unitPrice, fee = 0, extra = {}) => contestFill({
  kind: 'ORDER_FILLED', stockId, side, quantity, unitPrice, sequence: ++sequence, atMs: 1000 + sequence,
  stockCashDelta: side === 'BUY' ? -(quantity * unitPrice + fee) : quantity * unitPrice - fee, ...extra,
});

test('대회 중 매수·매도는 수수료까지 순이익에 넣고, 최대 투입 원금으로 수익률을 낸다', () => {
  const result = contestPerformance([
    fill(A, 'BUY', 10, 100, 10), // 원가 1,010
    fill(A, 'SELL', 10, 110, 11), // 1,089 회수 → +79
    fill(A, 'BUY', 10, 110, 11), // 원가 1,111 (같은 돈을 다시 투입)
  ], {}, { [A]: 120 });
  assert.equal(result.realized, 79);
  assert.equal(result.unrealized, 1200 - 1111);
  assert.equal(result.netProfit, 79 + 89);
  assert.equal(result.capital, 1111);
  assert.equal(result.returnBps, Math.round(168 * 10000 / 1111));
  assert.equal(result.tradeCount, 3);
  assert.equal(result.volume, 1000 + 1100 + 1100);
});

test('대회 전부터 가진 주식을 팔면 시작 시각 가격을 원가로 본다', () => {
  const result = contestPerformance([fill(B, 'SELL', 5, 130, 6)], { [B]: 120 }, { [B]: 140 });
  assert.equal(result.netProfit, 650 - 6 - 600);
  assert.equal(result.capital, 600);
  assert.equal(result.unrealized, 0);
});

test('대회 중 산 수량보다 많이 팔면 넘는 몫만 이전 보유분으로 본다', () => {
  const result = contestPerformance([fill(A, 'BUY', 2, 100), fill(A, 'SELL', 5, 110)], { [A]: 90 }, { [A]: 110 });
  // 대회 매수 2주: 220-200 = +20, 이전 보유 3주: 330-270 = +60
  assert.equal(result.netProfit, 80);
  assert.equal(result.capital, 200 + 270);
});

test('자동 정산 체결은 손익에는 넣되 거래 횟수에는 세지 않는다', () => {
  const result = contestPerformance([fill(A, 'BUY', 1, 100), fill(A, 'SELL', 1, 105, 0, { automaticSettlement: 'GRADUATION' })], {}, {});
  assert.equal(result.netProfit, 5);
  assert.equal(result.tradeCount, 1);
});

test('끝까지 들고 있는 주식은 매도 수수료를 뺀 값으로 평가한다', () => {
  const result = contestPerformance([fill(A, 'BUY', 10, 100, 10)], {}, { [A]: 120 }, 100);
  assert.equal(sellFee(1200, 100), 12);
  assert.equal(result.unrealized, 1200 - 12 - 1010);
  assert.deepEqual(result.heldStockIds, [A]);
});

test('대회 시간 안에 접수된 주문의 체결만 센다', () => {
  const entry = (kind, orderId, atMs, extra = {}) => ({ kind, orderId, atMs, sequence: atMs, stockId: A, side: 'BUY', quantity: 1,
    unitPrice: 100, stockCashDelta: kind === 'ORDER_FILLED' ? -100 : 0, ...extra });
  const fills = contestWindowFills([
    entry('ORDER_ACCEPTED', 'before', 90), entry('ORDER_FILLED', 'before', 130), // 시작 전 가격으로 접수: 제외
    entry('ORDER_ACCEPTED', 'inside', 150), entry('ORDER_FILLED', 'inside', 190),
    entry('ORDER_ACCEPTED', 'late', 199), entry('ORDER_FILLED', 'late', 240), // 마감 직전 접수, 마감 뒤 체결: 포함
    entry('ORDER_ACCEPTED', 'after', 210), entry('ORDER_FILLED', 'after', 230), // 마감 뒤 접수: 제외
    entry('ORDER_FILLED', 'auto-in', 180, { side: 'SELL', stockCashDelta: 100, automaticSettlement: 'GRADUATION' }),
    entry('ORDER_FILLED', 'auto-out', 220, { side: 'SELL', stockCashDelta: 100, automaticSettlement: 'GRADUATION' }),
  ], 100, 200);
  assert.deepEqual(fills.map(item => item.orderId), ['inside', 'late', 'auto-in']);
});

test('잘못된 체결 기록은 버린다', () => {
  assert.equal(contestFill({ kind: 'ORDER_ACCEPTED', stockId: A, side: 'BUY', quantity: 1, unitPrice: 1, stockCashDelta: -1, sequence: 1, atMs: 1 }), null);
  assert.equal(contestFill({ kind: 'ORDER_FILLED', stockId: A, side: 'BUY', quantity: 1, unitPrice: 1, stockCashDelta: 5, sequence: 1, atMs: 1 }), null);
});

test('순이익·수익률을 학급 안 0~100점으로 바꿔 비율대로 더한다', () => {
  const rows = [
    { key: 'a', displayName: '가', studentNumber: '1', netProfit: 1000, returnBps: 500 },
    { key: 'b', displayName: '나', studentNumber: '2', netProfit: 200, returnBps: 4000 },
    { key: 'c', displayName: '다', studentNumber: '3', netProfit: -300, returnBps: -1000 },
  ];
  const even = rankWisStockContest(rows, 50);
  assert.deepEqual(even.map(row => [row.key, row.rank]), [['b', 1], ['a', 2], ['c', 3]]);
  assert.equal(even[0].profitScore, Math.round((500 / 1300) * 10000));
  assert.equal(even[0].returnScore, 10000);
  assert.equal(even[2].score, 0);
  const profitHeavy = rankWisStockContest(rows, 70);
  assert.deepEqual(profitHeavy.map(row => row.key), ['a', 'b', 'c']);
  const tied = rankWisStockContest([{ key: 'x', studentNumber: '2', netProfit: 1, returnBps: 1 }, { key: 'y', studentNumber: '1', netProfit: 1, returnBps: 1 }], 50);
  assert.deepEqual(tied.map(row => [row.key, row.rank, row.score]), [['y', 1, 10000], ['x', 1, 10000]]);
});

test('시세는 해당 시각 직전 체결 가격을 쓰고, 기록이 거기까지 없으면 모른다고 한다', () => {
  const stock = { price: 130, updatedAtMs: 300, history: [{ atMs: 100, price: 100 }, { atMs: 200, price: 120 }, { atMs: 300, price: 130 }] };
  assert.equal(priceAt(stock, 250), 120);
  assert.equal(priceAt(stock, 50), undefined);
  assert.equal(priceAt(stock, 400), 130);
  assert.equal(priceAt({ price: 140, updatedAtMs: 350, history: stock.history }, 400), 140);
});

// ---- 함수 흐름: 시작 → 종료 집계 → 다시 종료(같은 결과) / 취소 / 권한 ----
const root = 'years/2026/semesters/2';
const thumbnail = n => `https://firebasestorage.googleapis.com/v0/b/demo/o/student_avatar_thumbnails%2Fv2%2F${String(n).repeat(64)}%2F${'f'.repeat(64)}.webp?alt=media&token=${'0'.repeat(36)}`;
const avatarCatalog = require('../studentAvatarCatalog');
const publicAvatar = n => {
  const look = avatarCatalog.defaultLook();
  return { schemaVersion: 1, catalogVersion: avatarCatalog.catalog.version, look, revision: 1, lookHash: avatarCatalog.lookHash(look), thumbnailUrl: thumbnail(n) };
};

function fixture() {
  let clock = Date.parse('2026-12-15T10:00:00+09:00');
  const docs = {
    'site_settings/config': { year: '2026', semester: '2' },
    'site_settings/semester_active': { semesterId: '2026-2' },
    'semester_manifests/2026-2': { status: 'ACTIVE' },
    'users/teacher': { role: 'teacher' },
    'users/pupil': { role: 'student' },
    'semester_classes/c1': { semesterId: '2026-2', status: 'ACTIVE', grade: 3, classNumber: 2 },
    'semester_classes/c2': { semesterId: '2026-2', status: 'ACTIVE', grade: 3, classNumber: 5 },
    [root + '/wis_stock_markets/current']: { semesterId: '2026-2', stocks: [
      { id: A, price: 100, updatedAtMs: clock - 300_000, history: [{ atMs: clock - 300_000, price: 100 }] },
      { id: B, price: 50, updatedAtMs: clock - 300_000, history: [{ atMs: clock - 300_000, price: 50 }] },
    ] },
  };
  const student = (n, classNumber, extra = {}) => {
    docs[`${root}/wis_stock_accounts/acct_${n}`] = { semesterId: '2026-2', accountId: `acct_${n}`, studentUid: `uid_${n}`,
      studentKey: `student_${n}`, displayName: `학생${n}`, studentNumber: String(n), grade: '3', classNumber, revision: 10, pendingOrders: {}, ...extra };
    docs[`users/uid_${n}`] = { role: 'student', avatar: publicAvatar(n % 10) };
  };
  for (let n = 1; n <= 5; n++) student(n, '2');
  student(6, '2', { boardEligible: false });
  student(7, '5');
  let historyId = 0;
  const seq = {};
  // One order: its acceptance entry, then its fill `fillDelay` later (5~60s in production).
  const history = (n, atMs, side, quantity, unitPrice, stockId = A, fillDelay = 10_000) => {
    const orderId = `stockord_${++historyId}`, base = { accountId: `acct_${n}`, orderId, stockId, side, quantity, unitPrice };
    seq[n] = Math.max(seq[n] || 10, 10);
    docs[`${root}/wis_stock_history/h${historyId}a`] = { ...base, kind: 'ORDER_ACCEPTED', atMs, sequence: ++seq[n], stockCashDelta: 0 };
    docs[`${root}/wis_stock_history/h${historyId}f`] = { ...base, kind: 'ORDER_FILLED', atMs: atMs + fillDelay, sequence: ++seq[n],
      stockCashDelta: side === 'BUY' ? -(quantity * unitPrice) : quantity * unitPrice };
  };
  const oldHistory = (n, atMs) => {
    docs[`${root}/wis_stock_history/old${++historyId}`] = { accountId: `acct_${n}`, orderId: `stockord_old${historyId}`, kind: 'ORDER_FILLED',
      atMs, sequence: 5, stockId: A, side: 'BUY', quantity: 5, unitPrice: 90, stockCashDelta: -450 };
  };
  const reads = [];
  const queries = [];
  const snapshot = (path, value) => ({ id: path.split('/').at(-1), exists: value !== undefined, data: () => structuredClone(value), path });
  // `select` returns only the chosen fields, as Firestore does.
  const project = (value, fields) => (fields ? Object.fromEntries(fields.filter(field => field in value).map(field => [field, value[field]])) : value);
  const documentId = field => typeof field !== 'string' && field.isEqual(FieldPath.documentId());
  const fieldValue = ([path, value], field) => (documentId(field) ? path.split('/').at(-1) : value[field]);
  const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  class Query {
    constructor(path) { this.path = path; this.filters = []; this.orders = []; this.max = Infinity; }
    where(field, op, value) { assert.ok(['==', '>'].includes(op)); const next = this.clone(); next.filters.push([field, op, value]); return next; }
    orderBy(field, direction = 'asc') { const next = this.clone(); next.orders.push([field, direction]); return next; }
    select(...fields) { const next = this.clone(); next.fields = fields; return next; }
    limit(max) { const next = this.clone(); next.max = max; return next; }
    // A document snapshot, or one value per orderBy field.
    startAfter(...values) {
      const next = this.clone();
      if (values.length === 1 && values[0]?.path) next.after = values[0];
      else { assert.equal(values.length, this.orders.length); next.cursor = values; }
      return next;
    }
    doc(id) { return ref(`${this.path}/${id}`); }
    clone() { return Object.assign(Object.create(Query.prototype), { ...this, filters: [...this.filters], orders: [...this.orders] }); }
    async get() {
      let rows = Object.entries(docs).filter(([path]) => path.startsWith(this.path + '/') && !path.slice(this.path.length + 1).includes('/'))
        .filter(([, value]) => this.filters.every(([field, op, wanted]) => (op === '>' ? value[field] > wanted : value[field] === wanted)));
      rows.sort((a, b) => {
        for (const [field, direction] of this.orders) {
          const result = compare(fieldValue(a, field), fieldValue(b, field));
          if (result) return direction === 'desc' ? -result : result;
        }
        return 0;
      });
      if (this.after) rows = rows.slice(rows.findIndex(([path]) => path === this.after.path) + 1);
      if (this.cursor) {
        rows = rows.filter(row => {
          for (let index = 0; index < this.orders.length; index++) {
            const [field, direction] = this.orders[index];
            const result = compare(fieldValue(row, field), this.cursor[index]);
            if (result) return (direction === 'desc' ? -result : result) > 0;
          }
          return false;
        });
      }
      rows = rows.slice(0, this.max);
      reads.push([this.path, rows.length]);
      queries.push({ path: this.path, filters: this.filters, orders: this.orders, fields: this.fields, max: this.max, cursor: this.cursor });
      const result = rows.map(([path, value]) => snapshot(path, project(value, this.fields)));
      return { docs: result, size: result.length };
    }
  }
  const ref = path => ({ path, get: async () => { reads.push([path, 1]); return snapshot(path, docs[path]); } });
  const db = {
    doc: ref, collection: path => new Query(path),
    runTransaction: async fn => {
      const staged = [];
      const value = await fn({
        get: target => target.get(),
        create: (target, data) => { assert.equal(docs[target.path], undefined); staged.push([target.path, structuredClone(data)]); },
        set: (target, data) => staged.push([target.path, structuredClone(data)]),
      });
      for (const [path, data] of staged) docs[path] = data;
      return value;
    },
  };
  const handler = createWisStockContest({
    db, now: () => clock, wait: async ms => { clock += ms; },
    assertSession: async request => ({ uid: request.auth.uid }),
  }).manageWisStockContest;
  const call = (uid, data) => handler({ auth: { uid }, data: { year: '2026', semester: '2', ...data } });
  return { docs, reads, queries, history, oldHistory, call, advance: ms => { clock += ms; }, now: () => clock };
}

test('교사가 학급 대회를 열고 끝내면 그 학급 체결만 집계해 순위와 상위 3명 아바타를 남긴다', async () => {
  const f = fixture();
  const opened = await f.call('teacher', { action: 'STATE' });
  assert.deepEqual(opened.classes, [{ grade: '3', classNumber: '2' }, { grade: '3', classNumber: '5' }]);
  assert.deepEqual(opened.contests, []);
  const started = await f.call('teacher', { action: 'START', grade: '3', classNumber: '2', durationMinutes: 30, profitWeight: 50 });
  const { contest } = started;
  assert.equal(contest.status, 'RUNNING');
  assert.equal(contest.endsAtMs - contest.startedAtMs, 30 * 60_000);
  await assert.rejects(f.call('teacher', { action: 'START', grade: '3', classNumber: '2', durationMinutes: 30, profitWeight: 50 }),
    error => error.details?.reason === 'WIS_STOCK_CONTEST_RUNNING');

  const t = contest.startedAtMs;
  f.oldHistory(1, t - 60_000); // 대회 시작 전 기록: 읽지 않는다
  f.history(1, t + 60_000, 'BUY', 10, 100);
  f.history(1, t + 700_000, 'SELL', 10, 120); // +200
  f.history(2, t + 60_000, 'BUY', 1, 100);
  f.history(2, t + 700_000, 'SELL', 1, 130); // +30, 30%
  f.history(3, t + 120_000, 'BUY', 4, 100); // 보유: 종료 시세로 평가
  f.history(4, t + 120_000, 'SELL', 2, 60, B); // 이전 보유분: (60-50)*2 = +20
  f.history(5, t + 31 * 60_000, 'BUY', 1, 100); // 종료 뒤 접수는 제외
  f.history(6, t + 60_000, 'BUY', 1, 100); // 학적 없는 계좌
  f.history(7, t + 60_000, 'BUY', 1, 100); // 다른 반
  // 학급 계좌에 매도 수수료가 없는 시장(기본값 대신 0)으로 둔다.
  f.docs[root + '/wis_stock_markets/current'].rules = { sellFeeBps: 0 };
  const market = f.docs[root + '/wis_stock_markets/current'];
  market.stocks[0].history.push({ atMs: t + 600_000, price: 110 }, { atMs: t + 40 * 60_000, price: 200 });

  f.advance(30 * 60_000);
  const finished = await f.call('teacher', { action: 'FINISH', contestId: contest.id });
  const { result } = finished.contest;
  assert.equal(finished.contest.status, 'FINISHED');
  assert.equal(finished.contest.endedAtMs, contest.endsAtMs);
  assert.equal(result.classSize, 5);
  assert.equal(result.participantCount, 4);
  const byName = Object.fromEntries(result.rows.map(row => [row.displayName, row]));
  assert.equal(byName['학생1'].netProfit, 200);
  assert.equal(byName['학생2'].returnBps, 3000);
  assert.equal(byName['학생3'].netProfit, 40); // (110-100)*4, 종료 뒤 200은 반영하지 않음
  assert.equal(byName['학생4'].netProfit, 20);
  assert.equal(byName['학생5'], undefined);
  // 거래하지 않은 학생도 기록에 남는다(순위 없이 번호순). 게시 제외 학생(6)과 다른 반(7)은 빠진다.
  assert.deepEqual(result.idle, [{ key: 'student_5', displayName: '학생5', studentNumber: '5' }]);
  assert.equal(result.rows.length + result.idle.length, result.classSize);
  assert.equal(result.rows[0].displayName, '학생1');
  assert.ok(result.rows.filter(row => row.rank <= 3).every(row => row.avatarUrl));
  assert.ok(result.rows.filter(row => row.rank > 3).every(row => row.avatarUrl === undefined));
  assert.ok(result.rows.every(row => row.uid === undefined));
  assert.ok(!f.reads.some(([path]) => path.includes('acct_7') || path === 'users/uid_7'));
  // 학생마다 대회 시작 뒤 기록만 읽는다: 시작 전 기록(sequence 5)은 한 건도 오지 않는다.
  const historyReads = f.reads.filter(([path]) => path.endsWith('/wis_stock_history'));
  assert.equal(historyReads.length, 5);
  assert.equal(historyReads.reduce((total, [, rows]) => total + rows, 0), 4 + 4 + 2 + 2 + 2);

  // 다시 눌러도 같은 결과를 돌려주고 다시 계산하지 않는다.
  const again = await f.call('teacher', { action: 'FINISH', contestId: contest.id });
  assert.deepEqual(again.contest, finished.contest);
  const state = await f.call('teacher', { action: 'STATE' });
  assert.equal(state.contests[0].id, contest.id);
  assert.equal(state.contests[0].result.participantCount, 4);
});

test('일찍 끝내면 그 시각까지만 집계하고, 취소한 대회는 목록에서 빠진다', async () => {
  const f = fixture();
  const { contest } = await f.call('teacher', { action: 'START', grade: '3', classNumber: '5', durationMinutes: 20, profitWeight: 70 });
  f.docs[root + '/wis_stock_markets/current'].rules = { sellFeeBps: 0 };
  f.history(7, contest.startedAtMs + 60_000, 'BUY', 1, 100);
  f.history(7, contest.startedAtMs + 9 * 60_000, 'SELL', 1, 104);
  f.advance(5 * 60_000);
  const early = await f.call('teacher', { action: 'FINISH', contestId: contest.id });
  assert.equal(early.contest.endedAtMs, contest.startedAtMs + 5 * 60_000);
  assert.equal(early.contest.result.rows[0].netProfit, 0); // 매수만 반영, 종료 시세 100
  await assert.rejects(f.call('teacher', { action: 'CANCEL', contestId: contest.id }),
    error => error.details?.reason === 'WIS_STOCK_CONTEST_NOT_RUNNING');
  const second = await f.call('teacher', { action: 'START', grade: '3', classNumber: '5', durationMinutes: 10, profitWeight: 50 });
  await f.call('teacher', { action: 'CANCEL', contestId: second.contest.id });
  const state = await f.call('teacher', { action: 'STATE' });
  assert.deepEqual(state.contests.map(item => item.id), [contest.id]);
});

test('학생과 잘못된 입력은 거부한다', async () => {
  const f = fixture();
  await assert.rejects(f.call('pupil', { action: 'STATE' }), error => error.code === 'permission-denied');
  await assert.rejects(f.call('pupil', { action: 'START', grade: '3', classNumber: '2', durationMinutes: 30, profitWeight: 50 }),
    error => error.code === 'permission-denied');
  await assert.rejects(f.call('teacher', { action: 'START', grade: '3', classNumber: '9', durationMinutes: 30, profitWeight: 50 }),
    error => error.details?.reason === 'WIS_STOCK_CONTEST_CLASS_INVALID');
  await assert.rejects(f.call('teacher', { action: 'START', grade: '3', classNumber: '2', durationMinutes: 7, profitWeight: 50 }),
    error => error.code === 'invalid-argument');
  await assert.rejects(f.call('teacher', { action: 'START', grade: '3', classNumber: '2', durationMinutes: 30, profitWeight: 55 }),
    error => error.code === 'invalid-argument');
  await assert.rejects(f.call('teacher', { action: 'DROP' }), error => error.code === 'invalid-argument');
});

test('마감 직전 주문이 아직 체결 대기면 기다리게 하고, 자동 종료는 정확히 종료 시각으로 닫는다', async () => {
  const f = fixture();
  f.docs[root + '/wis_stock_markets/current'].rules = { sellFeeBps: 0 };
  const { contest } = await f.call('teacher', { action: 'START', grade: '3', classNumber: '2', durationMinutes: 10, profitWeight: 50 });
  // 화면 시계가 20초 빠르면 아직 닫지 않는다.
  f.advance(10 * 60_000 - 20_000);
  await assert.rejects(f.call('teacher', { action: 'FINISH', contestId: contest.id, auto: true }),
    error => error.details?.reason === 'WIS_STOCK_CONTEST_NOT_ENDED');
  // 마감 5초 전에 접수된 주문이 아직 체결되지 않았다.
  const account = f.docs[root + '/wis_stock_accounts/acct_1'];
  account.pendingOrders = { stockord_x: { acceptedAtMs: contest.endsAtMs - 5_000 } };
  f.advance(10_000); // 종료 10초 전: 서버가 종료 시각까지 기다린다
  await assert.rejects(f.call('teacher', { action: 'FINISH', contestId: contest.id, auto: true }),
    error => error.code === 'unavailable' && error.details?.reason === 'WIS_STOCK_CONTEST_SETTLING');
  assert.ok(f.now() >= contest.endsAtMs);
  // 체결되면 집계한다. 마감 뒤 체결이라도 마감 전에 접수된 주문은 들어간다.
  account.pendingOrders = {};
  f.history(1, contest.endsAtMs - 5_000, 'BUY', 2, 100, A, 30_000);
  f.advance(30_000);
  const done = await f.call('teacher', { action: 'FINISH', contestId: contest.id, auto: true });
  assert.equal(done.contest.endedAtMs, contest.endsAtMs);
  assert.equal(done.contest.result.rows[0].tradeCount, 1);
  assert.equal(done.contest.result.rows[0].capital, 200);
});

test('종료 시각 시세가 이미 지워졌으면 틀린 값을 저장하지 않고 취소를 안내한다', async () => {
  const f = fixture();
  const { contest } = await f.call('teacher', { action: 'START', grade: '3', classNumber: '2', durationMinutes: 10, profitWeight: 50 });
  f.history(2, contest.startedAtMs + 60_000, 'BUY', 1, 100);
  // 며칠 뒤: 남은 시세 기록은 모두 종료 시각 이후다.
  f.advance(3 * 24 * 3600_000);
  const stock = f.docs[root + '/wis_stock_markets/current'].stocks[0];
  stock.history = [{ atMs: f.now() - 3600_000, price: 150 }];
  stock.updatedAtMs = f.now() - 3600_000;
  await assert.rejects(f.call('teacher', { action: 'FINISH', contestId: contest.id }),
    error => error.details?.reason === 'WIS_STOCK_CONTEST_TOO_OLD');
  // 취소는 된다.
  await f.call('teacher', { action: 'CANCEL', contestId: contest.id });
});

test('학생은 대회를 열 때 학급 목록도 읽지 못한다', async () => {
  const f = fixture();
  await assert.rejects(f.call('pupil', { action: 'START', grade: '3', classNumber: '9', durationMinutes: 30, profitWeight: 50 }),
    error => error.code === 'permission-denied');
  assert.ok(!f.reads.some(([path]) => path === 'semester_classes'));
});

test('일찍 끝낸 대회는 다시 집계해도 처음 누른 시각으로 닫는다', async () => {
  const f = fixture();
  f.docs[root + '/wis_stock_markets/current'].rules = { sellFeeBps: 0 };
  const { contest } = await f.call('teacher', { action: 'START', grade: '3', classNumber: '2', durationMinutes: 30, profitWeight: 50 });
  f.history(1, contest.startedAtMs + 60_000, 'BUY', 1, 100);
  f.advance(5 * 60_000);
  const pressedAt = f.now();
  const account = f.docs[root + '/wis_stock_accounts/acct_1'];
  account.pendingOrders = { stockord_y: { acceptedAtMs: pressedAt - 2_000 } };
  await assert.rejects(f.call('teacher', { action: 'FINISH', contestId: contest.id, endAtMs: pressedAt }),
    error => error.details?.reason === 'WIS_STOCK_CONTEST_SETTLING');
  // 기다리는 동안 새로 들어온 주문은 대기 중이어도 막지 않고, 집계에도 넣지 않는다.
  f.advance(20_000);
  account.pendingOrders = { stockord_z: { acceptedAtMs: pressedAt + 10_000 } };
  f.history(2, pressedAt - 2_000, 'BUY', 3, 100, A, 15_000);
  f.history(3, pressedAt + 10_000, 'BUY', 1, 100);
  const done = await f.call('teacher', { action: 'FINISH', contestId: contest.id, endAtMs: pressedAt });
  assert.equal(done.contest.endedAtMs, pressedAt);
  assert.deepEqual(done.contest.result.rows.map(row => row.displayName).sort(), ['학생1', '학생2']);
  await assert.rejects(f.call('teacher', { action: 'FINISH', contestId: contest.id, auto: true, endAtMs: pressedAt }),
    error => error.code === 'invalid-argument');
});

// ---- 교사 `대회` 탭: 끝난 대회 목록(LIST) ----
const contestHex = n => n.toString(16).padStart(24, '0');
function storeContest(f, n, { grade = '3', classNumber = '2', status = 'FINISHED', startedAtMs, ...extra } = {}) {
  const id = `contest_${contestHex(n)}`;
  f.docs[`${root}/wis_stock_contests/${id}`] = {
    schemaVersion: 1, id, semesterId: '2026-2', grade, classNumber, status, startedAtMs, endsAtMs: startedAtMs + 600_000,
    durationMinutes: 10, profitWeight: 50, startPrices: { [A]: 100 }, startRevisions: { acct_1: 10 },
    ...(status === 'FINISHED' ? { endedAtMs: startedAtMs + 600_000, result: { computedAtMs: startedAtMs + 600_000, classSize: 5,
      participantCount: 1, tradeCount: 2, rows: [{ key: 'student_1', rank: 1, displayName: '학생1', studentNumber: '1', netProfit: 10,
        returnBps: 100, capital: 1000, tradeCount: 2, volume: 2000, profitScore: 10000, returnScore: 10000, score: 10000 }] } } : {}),
    ...extra,
  };
  return id;
}

test('LIST는 이번 학기 끝난 대회만 최신순으로 10개씩 주고, 커서로 이어 읽는다', async () => {
  const f = fixture();
  const base = Date.parse('2026-12-01T09:00:00+09:00');
  const expected = [];
  for (let n = 1; n <= 21; n++) expected.push([base + n * 3600_000, storeContest(f, n, { startedAtMs: base + n * 3600_000, classNumber: n % 3 ? '2' : '5' })]);
  // 같은 시각에 시작한 두 대회는 id 순서로 이어진다.
  expected.push([base + 10 * 3600_000, storeContest(f, 99, { startedAtMs: base + 10 * 3600_000 })]);
  storeContest(f, 200, { status: 'RUNNING', startedAtMs: base + 100 * 3600_000 });
  storeContest(f, 201, { status: 'CANCELLED', startedAtMs: base + 101 * 3600_000, endedAtMs: base + 101 * 3600_000 + 1 });
  storeContest(f, 202, { startedAtMs: base + 102 * 3600_000, schemaVersion: 2 }); // 알 수 없는 형식: 건너뜀
  expected.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? 1 : -1));
  const ids = expected.map(([, id]) => id);

  const first = await f.call('teacher', { action: 'LIST' });
  assert.deepEqual(first.classes, [{ grade: '3', classNumber: '2' }, { grade: '3', classNumber: '5' }]);
  // 맨 앞의 형식 오류 문서는 한 칸을 차지하지만 화면에는 보내지 않는다.
  assert.deepEqual(first.contests.map(item => item.id), ids.slice(0, 9));
  assert.ok(first.contests.every(item => item.status === 'FINISHED' && item.result.rows.length === 1));
  assert.ok(first.contests.every(item => item.startPrices === undefined && item.startRevisions === undefined));
  assert.equal(typeof first.nowMs, 'number');
  assert.deepEqual(first.nextCursor, { startedAtMs: expected[8][0], id: ids[8] });
  // 서버에서 끝난 대회만, 필요한 필드만, 한 쪽+1개만 읽는다.
  const listQuery = f.queries.findLast(query => query.path.endsWith('/wis_stock_contests'));
  assert.deepEqual(listQuery.filters, [['status', '==', 'FINISHED']]);
  assert.deepEqual(listQuery.orders.map(([field, direction]) => [typeof field === 'string' ? field : '__name__', direction]),
    [['startedAtMs', 'desc'], ['__name__', 'desc']]);
  assert.equal(listQuery.max, 11);
  assert.ok(!listQuery.fields.includes('startPrices') && !listQuery.fields.includes('startRevisions'));

  const second = await f.call('teacher', { action: 'LIST', cursor: first.nextCursor });
  assert.equal(second.classes, undefined, '학급 목록은 첫 쪽에만 온다');
  assert.deepEqual(second.contests.map(item => item.id), ids.slice(9, 19));
  const third = await f.call('teacher', { action: 'LIST', cursor: second.nextCursor });
  assert.deepEqual(third.contests.map(item => item.id), ids.slice(19));
  assert.equal(third.nextCursor, null);
  assert.equal(new Set([...first.contests, ...second.contests, ...third.contests].map(item => item.id)).size, ids.length);
});

test('LIST 학급 필터는 그 학급의 끝난 대회만 서버에서 골라 이어 읽고, 학급 목록은 다시 읽지 않는다', async () => {
  const f = fixture();
  const base = Date.parse('2026-12-01T09:00:00+09:00');
  const fifth = [];
  for (let n = 1; n <= 14; n++) {
    const classNumber = n % 2 ? '5' : '2';
    const id = storeContest(f, n, { startedAtMs: base + n * 60_000, classNumber });
    if (classNumber === '5') fifth.unshift(id);
  }
  storeContest(f, 50, { status: 'RUNNING', classNumber: '5', startedAtMs: base + 99 * 60_000 });
  const page = await f.call('teacher', { action: 'LIST', grade: '3', classNumber: '5' });
  assert.equal(page.classes, undefined);
  assert.ok(!f.reads.some(([path]) => path === 'semester_classes'));
  assert.deepEqual(page.contests.map(item => item.id), fifth);
  assert.ok(page.contests.every(item => item.grade === '3' && item.classNumber === '5'));
  assert.equal(page.nextCursor, null);
  const listQuery = f.queries.findLast(query => query.path.endsWith('/wis_stock_contests'));
  assert.deepEqual(listQuery.filters, [['status', '==', 'FINISHED'], ['grade', '==', '3'], ['classNumber', '==', '5']]);

  for (let n = 20; n <= 31; n++) storeContest(f, n, { startedAtMs: base + n * 60_000, classNumber: '2' });
  const second = await f.call('teacher', { action: 'LIST', grade: '3', classNumber: '2' });
  assert.equal(second.contests.length, 10);
  const rest = await f.call('teacher', { action: 'LIST', grade: '3', classNumber: '2', cursor: second.nextCursor });
  assert.equal(second.contests.length + rest.contests.length, 7 + 12);
  assert.ok([...second.contests, ...rest.contests].every(item => item.classNumber === '2'));
  assert.equal(rest.nextCursor, null);
});

test('LIST는 학생과 권한 없는 직원을 막고, 읽기 권한 직원은 열어 준다', async () => {
  const f = fixture();
  storeContest(f, 1, { startedAtMs: Date.parse('2026-12-01T09:00:00+09:00') });
  f.docs['users/reader'] = { role: 'staff', teacherPortalEnabled: true, staffPermissions: ['point_read'] };
  f.docs['users/lessons'] = { role: 'staff', teacherPortalEnabled: true, staffPermissions: ['lesson_read'] };
  await assert.rejects(f.call('pupil', { action: 'LIST' }), error => error.code === 'permission-denied');
  await assert.rejects(f.call('lessons', { action: 'LIST' }), error => error.code === 'permission-denied');
  assert.ok(!f.reads.some(([path]) => path.endsWith('/wis_stock_contests') || path === 'semester_classes'));
  const page = await f.call('reader', { action: 'LIST' });
  assert.equal(page.contests.length, 1);
  // 읽기 권한으로는 대회를 열 수 없다.
  await assert.rejects(f.call('reader', { action: 'START', grade: '3', classNumber: '2', durationMinutes: 30, profitWeight: 50 }),
    error => error.code === 'permission-denied');
});

test('LIST의 잘못된 필터·커서는 거부한다', async () => {
  const f = fixture();
  const reject = data => assert.rejects(f.call('teacher', { action: 'LIST', ...data }), error => error.code === 'invalid-argument');
  const id = `contest_${contestHex(1)}`;
  await reject({ grade: '3' });
  await reject({ classNumber: '2' });
  await reject({ grade: 3, classNumber: 2 });
  await reject({ grade: '3', classNumber: '2반' });
  await reject({ cursor: 'contest_1' });
  await reject({ cursor: { startedAtMs: 0, id } });
  await reject({ cursor: { startedAtMs: '1700000000000', id } });
  await reject({ cursor: { startedAtMs: 1700000000000 } });
  await reject({ cursor: { startedAtMs: 1700000000000, id: 'contest_xyz' } });
  await reject({ cursor: { startedAtMs: 1700000000000, id, extra: 1 } });
  await reject({ status: 'RUNNING' });
  await assert.rejects(f.call('teacher', { action: 'LIST', year: '2025' }), error => error.code === 'failed-precondition');
  assert.ok(!f.reads.some(([path]) => path.endsWith('/wis_stock_contests')));
});
