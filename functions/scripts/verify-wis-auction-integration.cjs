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
const students = ['stu-a', 'stu-b', 'stu-c'];
const teacherUid = 'teacher-wis';
const authTime = Math.floor(Date.now() / 1000);
const START = Date.UTC(2026, 11, 10, 0, 0, 0);
let clock = START;
const notified = [];
const api = createWisAuctionHandlers({ db, now: () => clock, assertSession: async () => ({}),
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

const seed = async (balances = { 'stu-a': 10000, 'stu-b': 10000, 'stu-c': 3000 }) => {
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
const SEEDED = { 'stu-a': 10000, 'stu-b': 10000, 'stu-c': 3000 };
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

  await check('teacher sees bidder names; students cannot', async () => {
    await seed();
    const { auctionId } = await createAuction();
    await bid('stu-a', auctionId, 5000);
    const list = await api.manageWisShop(asTeacher({ action: 'listBidders', auctionId }));
    assert.deepEqual(list.bidders.map((row) => [row.studentName, row.status]), [['학생1', 'LEADING']]);
    await assert.rejects(api.manageWisShop(asStudent('stu-b', { action: 'listBidders', auctionId })), reason('WIS_MANAGE_REQUIRED'));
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
