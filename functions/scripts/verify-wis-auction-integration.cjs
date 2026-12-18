// 위스 경매·옵션 묶음 통합 검사(전용 Firestore 에뮬레이터 전용).
// 실제 트랜잭션으로 입찰 보증금·상회 환불·마감 연장·정산 주문·취소 환불과
// 원장 무결성, 그리고 새 컬렉션의 보안 규칙을 확인한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const projectId = 'demo-westory-session-wis-auction';
const host = process.env.FIRESTORE_EMULATOR_HOST || '';
if (!/^127\.0\.0\.1:\d+$/.test(host) || process.env.GCLOUD_PROJECT !== projectId)
  throw new Error('Only the dedicated local demo-westory-session-wis-auction emulator may run these fixtures.');
process.env.GOOGLE_CLOUD_PROJECT = projectId;
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId });
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, getDoc, getDocs, setDoc, collection, query, where } = require('firebase/firestore');
const { createWisAuctionHandlers, bidIncrement } = require('../wisAuction');
const { inspectWisLedger } = require('../wisLedgerIntegrity');

const app = initializeApp({ projectId }), db = getFirestore(app);
const hash = (value) => createHash('sha256').update(value).digest('hex');
const semesterId = '2026-2';
const accountIdFor = (uid) => `wisacct_${hash(`${semesterId}\n${uid}`)}`;
const productId = 'prod-crown';
const inventoryId = `wisinv_${hash(`${semesterId}\n${productId}`)}`;
const otherProductId = 'prod-comb';
const otherInventoryId = `wisinv_${hash(`${semesterId}\n${otherProductId}`)}`;
const students = ['stu-a', 'stu-b', 'stu-c', 'stu-d', 'stu-e', 'stu-f', 'stu-g'];
// 예약 상품: 이름의 [예약]으로 판정한다. 재고 1개, 정가 6250.
const reserveProductId = 'prod-gonggi';
const reserveInventoryId = `wisinv_${hash(`${semesterId}\n${reserveProductId}`)}`;
const teacherUid = 'teacher-wis';
const authTime = Math.floor(Date.now() / 1000);
const START = Date.UTC(2026, 11, 10, 0, 0, 0);
let clock = START;
const notified = [];
const api = createWisAuctionHandlers({ db, now: () => clock, assertSession: async () => ({}), assertPin: async () => {},
  notifyWinners: async (year, semester, uid, payload) => { notified.push({ year, semester, uid, ...payload }); } });
const base = { year: '2026', semester: '2' };
const asStudent = (uid, data) => ({ auth: { uid, token: { email: `${uid}@yongshin-ms.ms.kr`, auth_time: authTime } }, data: { ...base, ...data } });
const asTeacher = (data) => ({ auth: { uid: teacherUid, token: { email: 'teacher@yongshin-ms.ms.kr', auth_time: authTime } }, data: { ...base, ...data } });
let requestSeq = 0;
const rid = () => `req-${String(++requestSeq).padStart(6, '0')}`;
const get = async (name) => (await db.doc(name).get()).data();
const reason = (code) => (error) => error?.details?.reason === code || (console.error(error), false);

const session = { status: 'active', authTime, schemaVersion: 2, authorityGeneration: 'w1r2-2026-08-09',
  protocolVersion: 2, sessionRevision: 'a'.repeat(64), authorityModeAtOpen: 'ENFORCE',
  generalExpiresAt: Timestamp.fromMillis(Date.now() + 3_600_000), highRiskExpiresAt: Timestamp.fromMillis(Date.now() + 3_600_000) };

const seed = async (balances = { 'stu-a': 10000, 'stu-b': 10000, 'stu-c': 3000, 'stu-d': 10000, 'stu-e': 10000, 'stu-f': 10000, 'stu-g': 10000 }) => {
  assert.equal((await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' })).ok, true);
  const rows = {
    'site_settings/semester_active': { semesterId, revision: 1 },
    [`semester_manifests/${semesterId}`]: { semesterId, status: 'ACTIVE', revision: 1 },
    [`semester_wis_economies/${semesterId}`]: { semesterId, status: 'ACTIVE_OPEN', revision: 7, ledgerEntryCount: 0, orderCount: 0 },
    [`users/${teacherUid}`]: { role: 'teacher', teacherPortalEnabled: true, staffPermissions: ['point_manage'] },
    [`application_sessions/${teacherUid}/sessions/${authTime}`]: session,
    'semester_classes/class-1': { classId: 'class-1', semesterId, status: 'ACTIVE', grade: '3', classNumber: '1' },
    [`wis_product_catalog/${productId}`]: { productId, name: '금관 머리띠', description: '신라 금관', revision: 1, active: true,
      imageUrl: 'https://example.invalid/crown.webp', previewImageUrl: 'https://example.invalid/crown-s.webp' },
    [`semester_wis_inventory/${inventoryId}`]: { inventoryId, semesterId, productId, productRevision: 1, productName: '금관 머리띠',
      revision: 3, price: 5000, stock: 2, available: 2, reserved: 0, sold: 0, active: true },
    [`wis_product_catalog/${otherProductId}`]: { productId: otherProductId, name: '까치 빗', revision: 1, active: true },
    [`wis_product_catalog/${reserveProductId}`]: { productId: reserveProductId, name: '[예약] 금강산 색동공기', revision: 1, active: true },
    [`semester_wis_inventory/${reserveInventoryId}`]: { inventoryId: reserveInventoryId, semesterId, productId: reserveProductId,
      productRevision: 1, productName: '[예약] 금강산 색동공기', revision: 1, price: 6250, stock: 1, available: 1, reserved: 0, sold: 0, active: true },
    [`semester_wis_inventory/${otherInventoryId}`]: { inventoryId: otherInventoryId, semesterId, productId: otherProductId,
      productRevision: 1, productName: '까치 빗', revision: 1, price: 3000, stock: 3, available: 3, reserved: 0, sold: 0, active: true },
  };
  students.forEach((uid, index) => {
    const enrollmentId = `enr-${uid}`;
    rows[`users/${uid}`] = { role: 'student', registrationApprovalStatus: 'APPROVED' };
    rows[`student_identities/${uid}`] = { studentUid: uid, accountStatus: 'ACTIVE' };
    rows[`semester_enrollment_slots/slot_${hash(`${semesterId}\n${uid}`).slice(0, 40)}`] = { studentUid: uid, semesterId, status: 'ACTIVE', activeEnrollmentId: enrollmentId };
    rows[`semester_enrollments/${enrollmentId}`] = { enrollmentId, studentUid: uid, semesterId, enrollmentStatus: 'ACTIVE', classId: 'class-1',
      displayName: `학생${index + 1}`, studentNumber: String(index + 1), snapshot: { grade: '3', classNumber: '1' } };
    rows[`semester_wis_accounts/${accountIdFor(uid)}`] = { schemaVersion: 1, policyVersion: 'w7-v1', accountId: accountIdFor(uid),
      studentUid: uid, semesterId, enrollmentId, classId: 'class-1', status: 'ACTIVE', revision: 1, balance: balances[uid],
      earnedTotal: balances[uid], rankEarnedTotal: balances[uid], spentTotal: 0, adjustedTotal: 0, recentLedgerEntries: [],
      displayName: `학생${index + 1}`, grade: '3', classNumber: '1' };
    rows[`application_sessions/${uid}/sessions/${authTime}`] = session;
  });
  await Promise.all(Object.entries(rows).map(([name, data]) => db.doc(name).set(data)));
  clock = START;
};

const ledgersOf = async (uid) => (await db.collection('semester_wis_ledger').where('accountId', '==', accountIdFor(uid)).get()).docs.map((d) => d.data());
const SEEDED = { 'stu-a': 10000, 'stu-b': 10000, 'stu-c': 3000, 'stu-d': 10000, 'stu-e': 10000, 'stu-f': 10000, 'stu-g': 10000 };
const assertIntegrity = async () => {
  for (const uid of students) {
    const account = await get(`semester_wis_accounts/${accountIdFor(uid)}`);
    const entries = await ledgersOf(uid);
    if (!entries.length) continue;
    const seeded = SEEDED[uid];
    // 시드 잔액은 원장 없이 넣었으므로 같은 금액의 시작 원장을 앞에 두고 검사한다.
    const opening = { ledgerEntryId: `seed-${uid}`, accountId: account.accountId, semesterId, studentUid: uid,
      type: 'GRANT', delta: seeded, balanceBefore: 0, balanceAfter: seeded };
    const { balance, issues } = inspectWisLedger(account, [opening, ...entries]);
    assert.deepEqual(issues, [], `${uid} ledger chain`);
    assert.equal(balance, account.balance, `${uid} balance follows its ledger`);
    assert.equal(account.spentTotal, entries.reduce((total, e) => total - e.delta, 0), `${uid} spentTotal follows debits and refunds`);
    assert.equal(account.revision, 1 + entries.length, `${uid} revision counts its posts`);
    assert.equal(account.recentLedgerEntries.length, entries.length);
    const projection = await get(`semester_wis_balances/${accountIdFor(uid)}`);
    assert.equal(projection.balance, account.balance, `${uid} balance projection`);
    const ranking = await get(`semester_wis_rankings/${accountIdFor(uid)}`);
    assert.equal(ranking.balance, account.balance, `${uid} ranking projection`);
  }
};
const createAuction = async (overrides = {}) => api.manageWisShop(asTeacher({ action: 'createAuction', requestId: rid(), inventoryId,
  startPrice: 5000, quantity: 1, startAtMs: null, endAtMs: clock + 10 * 60_000, stopSale: true, ...overrides }));
const bid = (uid, auctionId, amount, requestId = rid()) => api.bidWisAuction(asStudent(uid, { action: 'bid', auctionId, amount, requestId }));
const reserve = (uid, requestId = rid()) => api.bidWisAuction(asStudent(uid, { action: 'reserve', inventoryId: reserveInventoryId, requestId }));
const cancelReserve = (uid) => api.bidWisAuction(asStudent(uid, { action: 'cancelReservation', inventoryId: reserveInventoryId }));
const join = (uid, auctionId) => api.bidWisAuction(asStudent(uid, { action: 'joinAuction', auctionId }));
const openAuction = (overrides = {}) => api.manageWisShop(asTeacher({ action: 'openAuction', requestId: rid(), inventoryId,
  startPrice: 5000, quantity: 1, stopSale: true, note: '', ...overrides }));
const reservationOf = (uid) => get(`semester_wis_reservations/${hash(`${semesterId}\n${reserveInventoryId}\n${accountIdFor(uid)}`).replace(/^/, 'wisrsv_')}`);
const balanceOf = async (uid) => (await get(`semester_wis_accounts/${accountIdFor(uid)}`)).balance;
const cases = [];
const check = async (name, action) => { await action(); cases.push(name); console.log(`PASS ${name}`); };

(async () => {
  await check('increment table follows price bands', async () => {
    assert.deepEqual([250, 600, 1500, 3500, 6250, 12000, 30000, 60000].map(bidIncrement), [20, 50, 100, 200, 250, 500, 1000, 2500]);
  });

  await check('teacher opens an auction: units move to reserved and normal sale stops', async () => {
    await seed();
    await assert.rejects(api.manageWisShop(asStudent('stu-a', { action: 'createAuction' })), reason('WIS_MANAGE_REQUIRED'));
    const auction = await createAuction({ quantity: 3 }).catch((error) => error);
    assert.equal(auction.details?.reason, 'WIS_INSUFFICIENT_STOCK');
    const created = await createAuction();
    assert.equal(created.created, true);
    assert.equal(created.phase, 'LIVE');
    assert.equal(created.minimumBid, 5000);
    const inventory = await get(`semester_wis_inventory/${inventoryId}`);
    assert.deepEqual([inventory.available, inventory.reserved, inventory.sold, inventory.stock, inventory.active, inventory.revision], [1, 1, 0, 2, false, 4]);
    const stored = await get(`semester_wis_auctions/${created.auctionId}`);
    assert.equal(stored.status, 'ACTIVE');
    assert.equal(stored.productName, '금관 머리띠');
    assert.equal(stored.createdBy, undefined, 'public board keeps no teacher uid');
    await assert.rejects(createAuction(), reason('WIS_AUCTION_ALREADY_RUNNING'));
  });

  await check('bids escrow wis, outbid bidders are refunded in the same transaction', async () => {
    await seed();
    const { auctionId } = await createAuction();
    await assert.rejects(bid('stu-a', auctionId, 4990), reason('WIS_AUCTION_BID_TOO_LOW'));
    const first = await bid('stu-a', auctionId, 5000);
    assert.equal(first.myStatus, 'LEADING');
    assert.equal(first.balance, 5000);
    assert.equal(first.minimumBid, 5250);
    await assert.rejects(bid('stu-a', auctionId, 6000), reason('WIS_AUCTION_ALREADY_LEADING'));
    await assert.rejects(bid('stu-b', auctionId, 5200), reason('WIS_AUCTION_BID_TOO_LOW'));
    await assert.rejects(bid('stu-c', auctionId, 5250), reason('WIS_INSUFFICIENT_BALANCE'));
    const second = await bid('stu-b', auctionId, 5250);
    assert.equal(second.outbidPaddle, first.paddle);
    const a = await get(`semester_wis_accounts/${accountIdFor('stu-a')}`);
    const b = await get(`semester_wis_accounts/${accountIdFor('stu-b')}`);
    assert.deepEqual([a.balance, a.spentTotal, b.balance, b.spentTotal], [10000, 0, 4750, 5250]);
    const bidderA = (await db.collection('semester_wis_auction_bidders').where('studentUid', '==', 'stu-a').get()).docs[0].data();
    assert.equal(bidderA.status, 'OUTBID');
    const types = (await ledgersOf('stu-a')).map((e) => `${e.type}:${e.delta}`).sort();
    assert.deepEqual(types, ['ORDER_DEBIT:-5000', 'ORDER_REFUND:5000']);
    const board = await get(`semester_wis_auctions/${auctionId}`);
    assert.deepEqual(board.standing.map((row) => Object.keys(row).sort()), [['amount', 'at', 'paddle']]);
    assert.equal(board.bidCount, 2);
    assert.equal(board.bidderCount, 2);
    assert.notEqual(first.paddle, second.paddle);
    const economy = await get(`semester_wis_economies/${semesterId}`);
    assert.equal(economy.ledgerEntryCount, 3);
    assert.equal(economy.revision, 7, 'economy revision is untouched so open shops keep working');
    // 같은 요청의 재시도는 두 번 묶지 않는다.
    const retryKey = rid();
    const again = await bid('stu-a', auctionId, 5500, retryKey);
    const replay = await bid('stu-a', auctionId, 5500, retryKey);
    assert.equal(again.duplicate, false);
    assert.equal(replay.duplicate, true);
    assert.equal((await ledgersOf('stu-a')).length, 3);
    await assertIntegrity();
  });

  await check('a bid in the last two minutes extends the close, capped at thirty minutes', async () => {
    await seed();
    const { auctionId } = await createAuction({ endAtMs: clock + 10 * 60_000 });
    clock += 9 * 60_000;
    const late = await bid('stu-a', auctionId, 5000);
    assert.equal(late.extended, true);
    assert.equal(late.endAt, clock + 2 * 60_000);
    const board = await get(`semester_wis_auctions/${auctionId}`);
    assert.equal(board.extensionCount, 1);
    assert.equal(board.pendingSettlementAt.toMillis(), clock + 2 * 60_000);
    clock += 3 * 60_000;
    await assert.rejects(bid('stu-b', auctionId, 6000), reason('WIS_AUCTION_CLOSED'));
  });

  await check('settlement turns the winning hold into an approved order the refund path accepts', async () => {
    await seed();
    const { auctionId } = await createAuction();
    await bid('stu-a', auctionId, 5000);
    const win = await bid('stu-b', auctionId, 5500);
    const early = await api.bidWisAuction(asStudent('stu-c', { action: 'settleDue', auctionId }));
    assert.equal(early.settled, false);
    clock += 11 * 60_000;
    const settled = await api.bidWisAuction(asStudent('stu-c', { action: 'settleDue', auctionId }));
    assert.deepEqual([settled.settled, settled.winnerCount], [true, 1]);
    const replay = await api.bidWisAuction(asStudent('stu-c', { action: 'settleDue', auctionId }));
    assert.equal(replay.settled, false);
    const orders = (await db.collection('semester_wis_orders').get()).docs.map((d) => d.data());
    assert.equal(orders.length, 1);
    const [order] = orders;
    assert.deepEqual([order.status, order.studentUid, order.totalPrice, order.quantity, order.source, order.inventoryId],
      ['APPROVED', 'stu-b', 5500, 1, 'auction', inventoryId]);
    assert.match(order.memo, new RegExp(`패들 ${win.paddle}`));
    const debit = await get(`semester_wis_ledger/${order.debitLedgerEntryId}`);
    // 게이트웨이 reviewWisOrder 환불 검사와 같은 조건
    assert.deepEqual([debit.type, debit.sourceId, debit.delta, debit.accountId, debit.studentUid],
      ['ORDER_DEBIT', order.orderId, -order.totalPrice, order.accountId, order.studentUid]);
    const inventory = await get(`semester_wis_inventory/${inventoryId}`);
    assert.deepEqual([inventory.available, inventory.reserved, inventory.active], [1, 1, true], 'normal sale reopens after the auction');
    assert.ok(inventory.reserved >= order.quantity);
    const board = await get(`semester_wis_auctions/${auctionId}`);
    assert.equal(board.status, 'SETTLED');
    assert.equal(board.pendingSettlementAt, undefined);
    assert.deepEqual(board.winners, [{ paddle: win.paddle, amount: 5500 }]);
    assert.equal((await get(`semester_wis_economies/${semesterId}`)).orderCount, 1);
    assert.equal(notified.at(-1).uid, 'stu-b');
    await assertIntegrity();
  });

  await check('multi-unit auction: ties keep the earlier bid; unsold units return to stock', async () => {
    await seed();
    const { auctionId } = await createAuction({ quantity: 2, startPrice: 3000, inventoryId: otherInventoryId, stopSale: false });
    const a = await bid('stu-a', auctionId, 3000);
    const b = await bid('stu-b', auctionId, 3000);
    assert.equal(b.minimumBid, 3200);
    await assert.rejects(bid('stu-c', auctionId, 3100), reason('WIS_AUCTION_BID_TOO_LOW'));
    await assert.rejects(bid('stu-c', auctionId, 3000), reason('WIS_AUCTION_BID_TOO_LOW'));
    await db.doc(`semester_wis_accounts/${accountIdFor('stu-c')}`).set({ balance: 4000, earnedTotal: 4000, rankEarnedTotal: 4000 }, { merge: true });
    const winC = await bid('stu-c', auctionId, 3200);
    assert.equal(winC.outbidPaddle, b.paddle, 'the later of the tied bids is displaced');
    const board = await get(`semester_wis_auctions/${auctionId}`);
    assert.deepEqual(board.standing.map((row) => [row.paddle, row.amount]), [[winC.paddle, 3200], [a.paddle, 3000]]);
    clock += 11 * 60_000;
    await api.settleDueAuctions();
    const orders = (await db.collection('semester_wis_orders').get()).docs.map((d) => d.data().studentUid).sort();
    assert.deepEqual(orders, ['stu-a', 'stu-c']);
    const inventory = await get(`semester_wis_inventory/${otherInventoryId}`);
    assert.deepEqual([inventory.available, inventory.reserved, inventory.active], [1, 2, true]);
  });

  await check('teacher close-now settles early; no-bid auction releases every unit', async () => {
    await seed();
    const { auctionId } = await createAuction({ quantity: 2 });
    const closed = await api.manageWisShop(asTeacher({ action: 'closeAuction', auctionId }));
    assert.deepEqual([closed.settled, closed.winnerCount], [true, 0]);
    const inventory = await get(`semester_wis_inventory/${inventoryId}`);
    assert.deepEqual([inventory.available, inventory.reserved, inventory.active], [2, 0, true]);
    const board = await get(`semester_wis_auctions/${auctionId}`);
    assert.equal(board.closedEarly, true);
    // 경매 전에 숨겨 둔 상품은 경매가 끝나도 숨긴 그대로다.
    await seed();
    await db.doc(`semester_wis_inventory/${inventoryId}`).set({ active: false }, { merge: true });
    const hidden = await createAuction({ quantity: 1 });
    await api.manageWisShop(asTeacher({ action: 'closeAuction', auctionId: hidden.auctionId }));
    assert.equal((await get(`semester_wis_inventory/${inventoryId}`)).active, false);
    assert.equal(board.unsold, 2);
  });

  await check('cancel refunds every standing hold and restores the sale state', async () => {
    await seed();
    const { auctionId } = await createAuction({ quantity: 2 });
    await bid('stu-a', auctionId, 5000);
    await bid('stu-b', auctionId, 6000);
    const board = await get(`semester_wis_auctions/${auctionId}`);
    await assert.rejects(api.manageWisShop(asTeacher({ action: 'cancelAuction', auctionId, expectedRevision: board.revision - 1, reason: '' })),
      reason('WIS_AUCTION_REVISION_CONFLICT'));
    const cancelled = await api.manageWisShop(asTeacher({ action: 'cancelAuction', auctionId, expectedRevision: board.revision, reason: '수량 확인' }));
    assert.equal(cancelled.refunded, 2);
    for (const uid of ['stu-a', 'stu-b']) assert.equal((await get(`semester_wis_accounts/${accountIdFor(uid)}`)).balance, 10000);
    const inventory = await get(`semester_wis_inventory/${inventoryId}`);
    assert.deepEqual([inventory.available, inventory.reserved, inventory.active], [2, 0, true]);
    await assert.rejects(bid('stu-c', auctionId, 5000), reason('WIS_AUCTION_CLOSED'));
    await assertIntegrity();
  });

  await check('schedule: upcoming auctions refuse bids; edits keep their own revision', async () => {
    await seed();
    const created = await createAuction({ startAtMs: clock + 60 * 60_000, endAtMs: clock + 2 * 60 * 60_000 });
    assert.equal(created.phase, 'UPCOMING');
    await assert.rejects(bid('stu-a', created.auctionId, 5000), reason('WIS_AUCTION_NOT_STARTED'));
    const updated = await api.manageWisShop(asTeacher({ action: 'updateAuction', auctionId: created.auctionId, expectedRevision: 1,
      startAtMs: clock + 30 * 60_000, endAtMs: clock + 90 * 60_000, startPrice: 4000 }));
    assert.deepEqual([updated.startPrice, updated.revision, updated.startAt], [4000, 2, clock + 30 * 60_000]);
    clock += 31 * 60_000;
    await bid('stu-a', created.auctionId, 4000);
    await assert.rejects(api.manageWisShop(asTeacher({ action: 'updateAuction', auctionId: created.auctionId, expectedRevision: 3,
      endAtMs: clock + 60 * 60_000, startPrice: 3000 })), reason('WIS_AUCTION_INPUT_INVALID'));
  });

  await check('option groups: one product per group, current-semester products only', async () => {
    await seed();
    const saved = await api.manageWisShop(asTeacher({ action: 'saveOptionGroups', expectedRevision: 0, groups: [
      { groupId: 'g1', name: '머리 장식', items: [{ productId, label: '금관' }, { productId: otherProductId, label: '빗' }] }] }));
    assert.equal(saved.revision, 1);
    await assert.rejects(api.manageWisShop(asTeacher({ action: 'saveOptionGroups', expectedRevision: 0, groups: [] })),
      reason('WIS_SHOP_LAYOUT_REVISION_CONFLICT'));
    await assert.rejects(api.manageWisShop(asTeacher({ action: 'saveOptionGroups', expectedRevision: 1, groups: [
      { groupId: 'g1', name: 'x', items: [{ productId, label: 'a' }, { productId, label: 'b' }] }] })), reason('WIS_AUCTION_INPUT_INVALID'));
    await assert.rejects(api.manageWisShop(asTeacher({ action: 'saveOptionGroups', expectedRevision: 1, groups: [
      { groupId: 'g1', name: 'x', items: [{ productId, label: 'a' }, { productId: 'missing', label: 'b' }] }] })), reason('WIS_PRODUCT_NOT_FOUND'));
    const cleared = await api.manageWisShop(asTeacher({ action: 'saveOptionGroups', expectedRevision: 1, groups: [] }));
    assert.equal(cleared.revision, 2);
  });

  await check('one per item: an order, reservation or leading bid in the same option group blocks another', async () => {
    await seed();
    const own = (id, data) => db.doc(id).set({ semesterId, accountId: accountIdFor('stu-a'), ...data });
    const limited = reason('WIS_ITEM_LIMIT_REACHED');
    await db.doc(`semester_wis_shop_layouts/${semesterId}`).set({ optionGroups: [
      { groupId: 'g', name: '머리 장식', items: [{ productId, label: '금관' }, { productId: otherProductId, label: '빗' }, { productId: reserveProductId, label: '공기' }] }] });
    // 이미 산 품목은 예약도 입찰도 안 되고, 주문이 취소되면 다시 된다.
    const { auctionId } = await createAuction({ startPrice: 3000 });
    await own('semester_wis_orders/own', { productId: otherProductId, productName: '까치 빗', status: 'REQUESTED' });
    await assert.rejects(reserve('stu-a'), limited);
    await assert.rejects(bid('stu-a', auctionId, 3000), limited);
    assert.equal(await balanceOf('stu-a'), 10000, 'a refused reservation or bid takes no deposit');
    assert.equal((await reserve('stu-b')).status, 'ACTIVE', 'the limit is per student');
    await db.doc('semester_wis_orders/own').update({ status: 'CANCELLED' });
    // 예약 중이면 같은 품목의 경매에 입찰할 수 없다.
    await reserve('stu-a');
    await assert.rejects(bid('stu-a', auctionId, 3000), limited);
    await cancelReserve('stu-a');
    // 낙찰권 안에 있으면 같은 품목을 예약할 수 없고, 밀려나면 다시 입찰할 수 있다.
    await bid('stu-a', auctionId, 3000);
    await assert.rejects(reserve('stu-a'), limited);
    await bid('stu-d', auctionId, 3500);
    await bid('stu-a', auctionId, 4000);
    await assertIntegrity();
  });

  await check('teacher sees bidder names; students cannot', async () => {
    await seed();
    const { auctionId } = await createAuction();
    await bid('stu-a', auctionId, 5000);
    const list = await api.manageWisShop(asTeacher({ action: 'listBidders', auctionId }));
    assert.deepEqual(list.bidders.map((row) => [row.studentName, row.status]), [['학생1', 'LEADING']]);
    await assert.rejects(api.manageWisShop(asStudent('stu-b', { action: 'listBidders', auctionId })), reason('WIS_MANAGE_REQUIRED'));
  });

  await check('reservations hold a deposit without selling the stock; cancel refunds', async () => {
    await seed();
    await assert.rejects(api.bidWisAuction(asStudent('stu-a', { action: 'reserve', inventoryId, requestId: rid() })), reason('WIS_RESERVATION_NOT_ALLOWED'));
    await assert.rejects(api.bidWisAuction(asTeacher({ action: 'reserve', inventoryId: reserveInventoryId, requestId: rid() })), reason('WIS_STUDENT_REQUIRED'));
    const first = await reserve('stu-a', 'req-same-0001');
    assert.deepEqual([first.status, first.balance, first.reservationCount], ['ACTIVE', 3750, 1]);
    assert.equal((await reserve('stu-a', 'req-same-0001')).duplicate, true);
    await assert.rejects(reserve('stu-a'), reason('WIS_RESERVATION_EXISTS'));
    await assert.rejects(reserve('stu-c'), reason('WIS_INSUFFICIENT_BALANCE'));
    let inventory = await get(`semester_wis_inventory/${reserveInventoryId}`);
    assert.deepEqual([inventory.available, inventory.reserved, inventory.sold, inventory.active], [1, 0, 0, true], 'stock is not sold by reservations');
    assert.equal((await reserve('stu-b')).reservationCount, 2);
    assert.deepEqual(await get(`semester_wis_reservation_boards/${reserveInventoryId}`).then((b) => [b.status, b.count]), ['OPEN', 2]);
    const reservation = await reservationOf('stu-a');
    assert.deepEqual([reservation.status, reservation.amount, reservation.studentName], ['ACTIVE', 6250, '학생1']);
    const cancelled = await cancelReserve('stu-a');
    assert.deepEqual([cancelled.status, cancelled.changed, cancelled.balance], ['CANCELLED', true, 10000]);
    assert.equal((await cancelReserve('stu-a')).changed, false);
    assert.equal((await get(`semester_wis_reservation_boards/${reserveInventoryId}`)).count, 1);
    assert.equal((await reserve('stu-a')).status, 'ACTIVE', 'a cancelled student may reserve again');
    inventory = await get(`semester_wis_inventory/${reserveInventoryId}`);
    assert.deepEqual([inventory.available, inventory.reserved], [1, 0]);
    await assertIntegrity();
  });

  await check('a sixth reservation moves the product to a recruiting auction, refunding every deposit', async () => {
    await seed();
    for (const uid of ['stu-a', 'stu-b', 'stu-d', 'stu-e', 'stu-f']) assert.equal((await reserve(uid)).status, 'ACTIVE');
    assert.equal(await balanceOf('stu-f'), 3750);
    const moved = await reserve('stu-g');
    assert.equal(moved.status, 'MOVED_TO_AUCTION');
    for (const uid of ['stu-a', 'stu-b', 'stu-d', 'stu-e', 'stu-f', 'stu-g']) {
      assert.equal(await balanceOf(uid), 10000, `${uid} deposit returned`);
      assert.equal((await reservationOf(uid)).status, 'MOVED_TO_AUCTION');
    }
    const auction = await get(`semester_wis_auctions/${moved.auctionId}`);
    assert.deepEqual([auction.status, auction.participantsOnly, auction.quantity, auction.startPrice, auction.reservationCount, auction.startAt],
      ['RECRUITING', true, 1, 6250, 6, undefined]);
    const inventory = await get(`semester_wis_inventory/${reserveInventoryId}`);
    assert.deepEqual([inventory.available, inventory.reserved, inventory.active], [0, 1, false]);
    assert.deepEqual(await get(`semester_wis_reservation_boards/${reserveInventoryId}`).then((b) => [b.status, b.count, b.auctionId]),
      ['AUCTION', 0, moved.auctionId]);
    const notice = await get(`semester_wis_auction_notices/${moved.auctionId}_invite`);
    assert.deepEqual([notice.kind, notice.status, [...notice.reserverUids].sort(), [...notice.refundedUids].sort()],
      ['INVITE', 'PENDING', ['stu-a', 'stu-b', 'stu-d', 'stu-e', 'stu-f', 'stu-g'], ['stu-a', 'stu-b', 'stu-d', 'stu-e', 'stu-f']]);
    await assert.rejects(reserve('stu-c'), reason('WIS_RESERVATION_MOVED'));
    await assert.rejects(bid('stu-a', moved.auctionId, 6250), reason('WIS_AUCTION_NOT_STARTED'));
    await assertIntegrity();
  });

  await check('recruiting: students join, the teacher starts it, only participants bid', async () => {
    await seed();
    const opened = await openAuction();
    assert.deepEqual([opened.created, opened.phase, opened.refunded], [true, 'RECRUITING', 0]);
    const joined = await join('stu-a', opened.auctionId);
    assert.equal(joined.joined, true);
    assert.ok(joined.paddle >= 100);
    assert.deepEqual(await join('stu-a', opened.auctionId).then((r) => [r.duplicate, r.paddle]), [true, joined.paddle]);
    await join('stu-b', opened.auctionId);
    let auction = await get(`semester_wis_auctions/${opened.auctionId}`);
    assert.deepEqual([auction.participantCount, auction.revision, auction.bidderCount], [2, 1, 0]);
    await assert.rejects(bid('stu-a', opened.auctionId, 5000), reason('WIS_AUCTION_NOT_STARTED'));
    await assert.rejects(api.manageWisShop(asStudent('stu-a', { action: 'startAuction', auctionId: opened.auctionId, startPrice: 5000,
      endAtMs: clock + 3_600_000 })), reason('WIS_MANAGE_REQUIRED'));
    const start = (endAtMs) => api.manageWisShop(asTeacher({ action: 'startAuction', auctionId: opened.auctionId, startPrice: 4800, endAtMs }));
    await assert.rejects(start(clock + 60_000), reason('WIS_AUCTION_INPUT_INVALID'));
    const started = await start(clock + 30 * 60_000);
    assert.deepEqual([started.started, started.phase, started.startPrice, started.endAt], [true, 'LIVE', 4800, clock + 30 * 60_000]);
    assert.equal((await start(clock + 30 * 60_000)).started, false, 'a second start is a no-op');
    assert.equal((await get(`semester_wis_auction_notices/${opened.auctionId}_start`)).kind, 'START');
    await assert.rejects(bid('stu-c', opened.auctionId, 4800), reason('WIS_AUCTION_JOIN_REQUIRED'));
    assert.equal((await join('stu-c', opened.auctionId)).joined, true, 'joining stays open while live');
    const first = await bid('stu-a', opened.auctionId, 4800);
    assert.deepEqual([first.myStatus, first.paddle], ['LEADING', joined.paddle]);
    await bid('stu-b', opened.auctionId, 5000);
    auction = await get(`semester_wis_auctions/${opened.auctionId}`);
    assert.deepEqual([auction.bidderCount, auction.participantCount, auction.standing.length], [2, 3, 1]);
    const list = await api.manageWisShop(asTeacher({ action: 'listBidders', auctionId: opened.auctionId }));
    // 금액이 같은(0) 행은 무작위 패들 순서라 이름으로 맞춘다.
    assert.deepEqual(list.bidders[0].studentName, '학생2');
    assert.deepEqual(list.bidders.map((row) => [row.studentName, row.status]).sort(), [['학생1', 'OUTBID'], ['학생2', 'LEADING'], ['학생3', 'JOINED']]);
    const closed = await api.manageWisShop(asTeacher({ action: 'closeAuction', auctionId: opened.auctionId }));
    assert.equal(closed.winnerCount, 1);
    await assertIntegrity();
  });

  await check('teacher opening a reserved product refunds holders; notice job invites reservers and affordable students', async () => {
    await seed();
    await reserve('stu-a');
    await reserve('stu-b');
    // 예약 상품은 예전 경매 열기로는 열 수 없다(보증금 환불·참여 알림이 빠지므로).
    await assert.rejects(createAuction({ inventoryId: reserveInventoryId, quantity: 1, startPrice: 6250 }),
      reason('WIS_RESERVATION_AUCTION_REQUIRED'));
    const opened = await openAuction({ inventoryId: reserveInventoryId, startPrice: 6250 });
    assert.equal(opened.refunded, 2);
    assert.equal(await balanceOf('stu-a'), 10000);
    await db.doc(`semester_wis_accounts/${accountIdFor('stu-g')}`).set({ readOnly: true }, { merge: true });
    const delivered = [];
    const notifier = createWisAuctionHandlers({ db, now: () => clock, assertSession: async () => ({}), assertPin: async () => {},
      prepareNotification: async (year, semester, input) => ({ ...input, skipped: false }),
      deliverNotification: async (year, semester, uid, prepared) => { delivered.push({ year, semester, uid, ...prepared }); } });
    const inviteId = `${opened.auctionId}_invite`;
    const result = await notifier.processAuctionNotice(inviteId, await get(`semester_wis_auction_notices/${inviteId}`));
    assert.equal(result.delivered, 5);
    assert.deepEqual(delivered.map((row) => row.uid).sort(), ['stu-a', 'stu-b', 'stu-d', 'stu-e', 'stu-f']);
    assert.ok(delivered.every((row) => row.type === 'wis_auction_invite' && row.entityId === opened.auctionId
      && row.targetUrl === '/student/points?tab=shop&view=auction' && row.year === '2026' && row.semester === '2'));
    assert.ok(delivered.find((row) => row.uid === 'stu-a').body.endsWith('정해요. 예약하며 맡긴 위스는 돌려드렸어요.'));
    assert.equal(delivered.find((row) => row.uid === 'stu-a').templateValues.reservedNote, '예약하며 맡긴 위스는 돌려드렸어요.');
    assert.ok(delivered.find((row) => row.uid === 'stu-d').body.endsWith('경매 시작은 선생님이 정해요.'));
    assert.equal(delivered.find((row) => row.uid === 'stu-d').templateValues.reservedNote, '');
    const done = await get(`semester_wis_auction_notices/${inviteId}`);
    assert.deepEqual([done.status, done.recipientCount], ['DONE', 5]);
    assert.equal((await notifier.processAuctionNotice(inviteId, done)).status, 'skipped');
    await join('stu-a', opened.auctionId);
    await join('stu-d', opened.auctionId);
    await api.manageWisShop(asTeacher({ action: 'startAuction', auctionId: opened.auctionId, startPrice: 6250, endAtMs: clock + 3_600_000 }));
    delivered.length = 0;
    const startId = `${opened.auctionId}_start`;
    await notifier.processAuctionNotice(startId, await get(`semester_wis_auction_notices/${startId}`));
    assert.deepEqual(delivered.map((row) => row.uid).sort(), ['stu-a', 'stu-d']);
    assert.ok(delivered.every((row) => row.type === 'wis_auction_started' && row.body.endsWith('까지 입찰할 수 있어요.')));
    // 보내기 실패는 재시도하되, 작업이 생긴 지 1시간이 지나면 실패 수만 남기고 끝낸다.
    const failing = (at) => createWisAuctionHandlers({ db, now: () => at, assertSession: async () => ({}), assertPin: async () => {},
      prepareNotification: async (year, semester, input) => ({ ...input, skipped: false }),
      deliverNotification: async () => { throw new Error('delivery down'); } });
    const startNotice = { ...(await get(`semester_wis_auction_notices/${startId}`)), status: 'PENDING' };
    await assert.rejects(failing(clock).processAuctionNotice(startId, startNotice), /2 deliveries failed/);
    const gaveUp = await failing(clock + 61 * 60_000).processAuctionNotice(startId, startNotice);
    assert.equal(gaveUp.delivered, 0);
    assert.equal((await get(`semester_wis_auction_notices/${startId}`)).failedCount, 2);
    await db.doc(`semester_wis_accounts/${accountIdFor('stu-g')}`).set({ readOnly: false }, { merge: true });
    await assertIntegrity();
  });

  await check('teacher confirms a reservation as an approved order and the rest are refunded when stock runs out', async () => {
    await seed();
    for (const uid of ['stu-a', 'stu-b', 'stu-d']) { await reserve(uid); clock += 1000; }
    const listed = await api.manageWisShop(asTeacher({ action: 'listReservations' }));
    assert.deepEqual(listed.reservations.map((row) => row.studentName), ['학생1', '학생2', '학생4']);
    const resolve = (confirmIds, releaseRest = false) => api.manageWisShop(asTeacher({ action: 'resolveReservations',
      inventoryId: reserveInventoryId, confirmIds, releaseRest }));
    await assert.rejects(resolve([]), reason('WIS_AUCTION_INPUT_INVALID'));
    await assert.rejects(api.manageWisShop(asStudent('stu-a', { action: 'resolveReservations', inventoryId: reserveInventoryId,
      confirmIds: [], releaseRest: true })), reason('WIS_MANAGE_REQUIRED'));
    const target = listed.reservations[0].reservationId;
    const result = await resolve([target]);
    assert.deepEqual([result.confirmed, result.released, result.remaining], [1, 2, 0]);
    const reservation = await reservationOf('stu-a');
    assert.equal(reservation.status, 'CONFIRMED');
    const order = await get(`semester_wis_orders/${reservation.orderId}`);
    assert.deepEqual([order.status, order.totalPrice, order.source, order.studentUid, order.debitLedgerEntryId],
      ['APPROVED', 6250, 'reservation', 'stu-a', reservation.debitLedgerEntryId]);
    const inventory = await get(`semester_wis_inventory/${reserveInventoryId}`);
    assert.deepEqual([inventory.available, inventory.reserved, inventory.stock], [0, 1, 1]);
    assert.equal((await get(`semester_wis_economies/${semesterId}`)).orderCount, 1);
    assert.deepEqual([await balanceOf('stu-a'), await balanceOf('stu-b'), await balanceOf('stu-d')], [3750, 10000, 10000]);
    assert.deepEqual([(await reservationOf('stu-b')).status, (await reservationOf('stu-d')).status], ['RELEASED', 'RELEASED']);
    assert.equal((await get(`semester_wis_reservation_boards/${reserveInventoryId}`)).count, 0);
    await assert.rejects(resolve([target]), reason('WIS_RESERVATION_CHANGED'));
    await assertIntegrity();
  });

  await check('a recruiting auction can be cancelled and gives the stock back', async () => {
    await seed();
    const opened = await openAuction();
    await join('stu-a', opened.auctionId);
    const cancelled = await api.manageWisShop(asTeacher({ action: 'cancelAuction', auctionId: opened.auctionId, expectedRevision: 1, reason: '상품 확인' }));
    assert.deepEqual([cancelled.status, cancelled.refunded], ['CANCELLED', 0]);
    const inventory = await get(`semester_wis_inventory/${inventoryId}`);
    assert.deepEqual([inventory.available, inventory.reserved, inventory.active], [2, 0, true]);
    await assert.rejects(join('stu-b', opened.auctionId), reason('WIS_AUCTION_CLOSED'));
  });

  await check('ending an auction (cancel or settle) reopens the reservation board it held', async () => {
    await seed();
    const boardOf = () => get(`semester_wis_reservation_boards/${reserveInventoryId}`).then((b) => [b.status, b.count, b.auctionId]);
    await reserve('stu-a');
    const first = await openAuction({ inventoryId: reserveInventoryId, startPrice: 6250 });
    assert.deepEqual(await boardOf(), ['AUCTION', 0, first.auctionId]);
    await api.manageWisShop(asTeacher({ action: 'cancelAuction', auctionId: first.auctionId, expectedRevision: 1, reason: '' }));
    assert.deepEqual(await boardOf(), ['OPEN', 0, '']);
    await reserve('stu-b');
    assert.deepEqual(await boardOf(), ['OPEN', 1, '']);
    const second = await openAuction({ inventoryId: reserveInventoryId, startPrice: 6250 });
    assert.equal(second.refunded, 1);
    await join('stu-a', second.auctionId);
    await api.manageWisShop(asTeacher({ action: 'startAuction', auctionId: second.auctionId, startPrice: 6250, endAtMs: clock + 3_600_000 }));
    await bid('stu-a', second.auctionId, 6250);
    const closed = await api.manageWisShop(asTeacher({ action: 'closeAuction', auctionId: second.auctionId }));
    assert.equal(closed.winnerCount, 1);
    assert.deepEqual(await boardOf(), ['OPEN', 0, '']);
    // 다른 경매가 잡은 현황판은 건드리지 않는다.
    await seed();
    await reserve('stu-a');
    const held = await openAuction({ inventoryId: reserveInventoryId, startPrice: 6250 });
    const other = await openAuction();
    await api.manageWisShop(asTeacher({ action: 'cancelAuction', auctionId: other.auctionId, expectedRevision: 1, reason: '' }));
    assert.deepEqual(await boardOf(), ['AUCTION', 0, held.auctionId]);
    await assertIntegrity();
  });

  await check('rules: board and layout readable with a session, bidder docs only by their owner, no client writes', async () => {
    await seed();
    const { auctionId } = await createAuction();
    await bid('stu-a', auctionId, 5000);
    await api.manageWisShop(asTeacher({ action: 'saveOptionGroups', expectedRevision: 0, groups: [] }));
    const rules = await initializeTestEnvironment({ projectId,
      firestore: { rules: fs.readFileSync(path.join(__dirname, '..', '..', 'firestore.rules'), 'utf8'), host: host.split(':')[0], port: Number(host.split(':')[1]) } });
    const contextFor = (uid) => rules.authenticatedContext(uid, { email: `${uid}@yongshin-ms.ms.kr`, auth_time: authTime }).firestore();
    const a = contextFor('stu-a'), b = contextFor('stu-b');
    await assertSucceeds(getDoc(doc(a, `semester_wis_auctions/${auctionId}`)));
    await assertSucceeds(getDocs(query(collection(b, 'semester_wis_auctions'), where('semesterId', '==', semesterId), where('status', '==', 'ACTIVE'))));
    await assertSucceeds(getDoc(doc(b, `semester_wis_shop_layouts/${semesterId}`)));
    await assertSucceeds(getDocs(query(collection(a, 'semester_wis_auction_bidders'), where('studentUid', '==', 'stu-a'), where('semesterId', '==', semesterId))));
    await assertFails(getDocs(query(collection(b, 'semester_wis_auction_bidders'), where('semesterId', '==', semesterId))));
    await assertFails(getDocs(query(collection(b, 'semester_wis_auction_bidders'), where('studentUid', '==', 'stu-a'))));
    await assertFails(setDoc(doc(a, `semester_wis_auctions/${auctionId}`), { status: 'SETTLED' }, { merge: true }));
    await assertFails(setDoc(doc(a, `semester_wis_shop_layouts/${semesterId}`), { optionGroups: [] }));
    await assertFails(setDoc(doc(a, 'semester_wis_auction_bidders/x'), { studentUid: 'stu-a' }));
    await reserve('stu-b');
    await assertSucceeds(getDoc(doc(a, `semester_wis_reservation_boards/${reserveInventoryId}`)));
    await assertSucceeds(getDocs(query(collection(a, 'semester_wis_reservation_boards'), where('semesterId', '==', semesterId))));
    const own = await assertSucceeds(getDocs(query(collection(b, 'semester_wis_reservations'), where('studentUid', '==', 'stu-b'), where('semesterId', '==', semesterId))));
    assert.equal(own.size, 1);
    await assertFails(getDocs(query(collection(a, 'semester_wis_reservations'), where('semesterId', '==', semesterId))));
    await assertFails(getDocs(query(collection(a, 'semester_wis_reservations'), where('studentUid', '==', 'stu-b'))));
    await assertFails(setDoc(doc(a, `semester_wis_reservation_boards/${reserveInventoryId}`), { count: 0 }, { merge: true }));
    await assertFails(setDoc(doc(a, 'semester_wis_reservations/x'), { studentUid: 'stu-a' }));
    await assertFails(getDoc(doc(a, `semester_wis_auction_notices/${auctionId}_invite`)));
    await assertFails(setDoc(doc(a, 'semester_wis_auction_notices/x'), { kind: 'INVITE' }));
    const anonymous = rules.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonymous, `semester_wis_auctions/${auctionId}`)));
    // 세션이 없으면 읽지 못한다.
    await db.doc(`application_sessions/stu-b/sessions/${authTime}`).delete();
    await assertFails(getDoc(doc(b, `semester_wis_auctions/${auctionId}`)));
    await rules.cleanup();
  });

  console.log(`\n${cases.length} wis auction checks passed.`);
  await deleteApp(app);
})().catch(async (error) => {
  console.error(error);
  await deleteApp(app).catch(() => {});
  process.exit(1);
});
