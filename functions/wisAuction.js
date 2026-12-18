// 위스 경매와 상점 옵션 묶음.
//
// 경매는 영국식 오름 경매다. 교사가 시작·마감 시각과 시작가, 수량을 정하고
// 학생은 그 사이 언제든 입찰한다. 입찰 금액은 입찰 순간 계좌에서 보증금으로
// 묶이고(ORDER_DEBIT), 더 높은 입찰에 밀리면 같은 거래 안에서 바로 돌려받는다
// (ORDER_REFUND). 마감 직전 입찰은 마감을 늦춰 막판 끼어들기를 막는다.
// 마감 후 남은 최고 입찰은 그 보증금을 결제로 삼는 승인된 주문이 되어 기존
// 주문 처리(준비·전달·취소 환불)를 그대로 따른다. 주문 번호는 보증금 원장의
// sourceId와 같아서, 교사가 낙찰 주문을 취소하면 기존 환불 경로가 동작한다.
//
// 공개 게시판(semester_wis_auctions)에는 학생 대신 경매마다 다른 패들 번호만
// 남긴다. 학생 이름과 계좌는 입찰자 문서에만 있고, 학생은 자기 문서만 읽는다.
//
// 예약 상품('[예약]')은 주문 대신 예약을 받는다(2026-12-10). 예약하면 정가가
// 보증금으로 묶이지만 재고는 줄지 않아 여러 학생이 예약할 수 있다. 예약자가
// 5명을 넘으면 보증금을 모두 돌려주고 경매 모집(RECRUITING)으로 넘긴다. 모집
// 중에는 예약자와 시작가 이상을 가진 학생에게 참여 의사를 묻고, '참여'한
// 학생만 입찰한다. 경매 시작과 마감 시각은 교사가 정한다.
const { createHash, randomInt } = require('node:crypto');
const { Timestamp, FieldValue } = require('firebase-admin/firestore');
const { HttpsError } = require('firebase-functions/v2/https');
const { assertScoreWorkflowSession } = require('./scoreWorkflowGuard');
const { assertWisStockPinUnlocked } = require('./wisStockPin');
const { createStudentWisWallet } = require('./studentWisWallet');
const { ITEM_LIMIT_REASON, ITEM_LIMIT_MESSAGES, findHeldItem } = require('./wisItemLimit');

const ADMIN_EMAIL = 'westoria28@gmail.com';
const AUCTIONS = 'semester_wis_auctions';
const BIDDERS = 'semester_wis_auction_bidders';
const LAYOUTS = 'semester_wis_shop_layouts';
const RESERVATIONS = 'semester_wis_reservations';
const BOARDS = 'semester_wis_reservation_boards';
const NOTICES = 'semester_wis_auction_notices';
// 예약자가 이 수를 넘으면(6번째 예약) 경매 모집으로 넘긴다.
const RESERVATION_LIMIT = 5;
const RESERVED_PRODUCT = /\[예약\]/;
const OPEN_STATUSES = ['ACTIVE', 'RECRUITING'];
const NOTICE_TARGET = '/student/points?tab=shop&view=auction';
const NOTICE_RETRY_MS = 60 * 60_000;
const SCHEMA = 1;
const POLICY = 'w7-v1';
const ACTIVITY = 'wis_auction';
const SYSTEM_ACTOR = 'system:wis-auction';
const SOFT_CLOSE_MS = 2 * 60_000;
const MAX_EXTENSION_MS = 30 * 60_000;
const MIN_DURATION_MS = 5 * 60_000;
const MAX_DURATION_MS = 14 * 24 * 3600_000;
const MAX_LEAD_MS = 30 * 24 * 3600_000;
const RECENT_BIDS = 20;
const MAX_QUANTITY = 10;
const MIN_PRICE = 10;
const MAX_PRICE = 1_000_000;
const RECENT_LEDGER = 100;
const ACTIVE_LIMIT = 30;
const SETTLE_BATCH = 20;
const OPTION_GROUP_LIMIT = 40;
const OPTION_ITEM_LIMIT = 12;
// 900 = 2^2·3^2·5^2. Steps coprime with it walk every paddle once.
const PADDLE_STEPS = [7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 49, 53];

const hash = (value) => createHash('sha256').update(String(value), 'utf8').digest('hex');
const hashId = (prefix, ...parts) => `${prefix}_${hash(parts.join('\n'))}`;
const safe = (value, min = 0) => Number.isSafeInteger(value) && value >= min;
const fail = (code, message, reason, extra = {}) => {
  throw new HttpsError(code, message, { reason, ...extra });
};
const invalid = (message = '입력 내용을 확인해 주세요.') => fail('invalid-argument', message, 'WIS_AUCTION_INPUT_INVALID');
const keysOnly = (value, allowed) => !!value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).every((key) => allowed.includes(key));
const identifier = (value, max = 160) => typeof value === 'string' && value.length > 0 && value.length <= max
  && /^[A-Za-z0-9_-]+$/.test(value);
const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const accountIdFor = (semesterId, uid) => hashId('wisacct', semesterId, uid);
const inventoryIdFor = (semesterId, productId) => hashId('wisinv', semesterId, productId);
const ledgerIdFor = (semesterId, accountId, type, sourceId) => hashId('wisled', semesterId, accountId, type, sourceId);
// '경매 동안 일반 구매 막기'는 경매가 끝나면(정산·취소) 풀린다. 경매 전에 팔던 상품만
// 다시 열고, 교사가 그사이 직접 바꾼 판매 상태는 그대로 둔다(숨김은 상품 문서에도 남는다).
const reopenSale = (auction, inventory) =>
  auction.stopSale && auction.activeBeforeAuction === true && inventory.active === false ? { active: true } : {};
const bidderIdFor = (auctionId, accountId) => hashId('wisbidder', auctionId, accountId);
const reservationIdFor = (semesterId, inventoryId, accountId) => hashId('wisrsv', semesterId, inventoryId, accountId);
const identityOf = (enrollment, account) => {
  const snap = enrollment.snapshot || {};
  return {
    studentName: text(String(enrollment.displayName || enrollment.studentName || snap.displayName || account.displayName || '학생'), 40),
    grade: String(snap.grade || enrollment.grade || account.grade || ''),
    class: String(snap.classNumber || enrollment.classNumber || account.classNumber || ''),
    number: String(enrollment.studentNumber || snap.studentNumber || account.studentNumber || ''),
    enrollmentId: account.enrollmentId, classId: account.classId,
  };
};
const endLabelOf = (ms) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
const millis = (value) => (value && typeof value.toMillis === 'function' ? value.toMillis() : 0);
const scopeOf = (data) => {
  if (typeof data?.year !== 'string' || !/^\d{4}$/.test(data.year) || !['1', '2'].includes(data.semester))
    invalid('현재 학기를 확인해 주세요.');
  return { year: data.year, semester: data.semester, id: `${data.year}-${data.semester}` };
};
const requestKey = (value) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(value)) invalid();
  return value;
};

// 실제 경매 호가 단위처럼 가격대가 오를수록 단위도 커진다(대략 2~10%).
const bidIncrement = (amount) => {
  if (amount < 500) return 20;
  if (amount < 1000) return 50;
  if (amount < 3000) return 100;
  if (amount < 5000) return 200;
  if (amount < 10000) return 250;
  if (amount < 20000) return 500;
  if (amount < 50000) return 1000;
  return 2500;
};
const minimumBid = (auction) => {
  const standing = Array.isArray(auction.standing) ? auction.standing : [];
  if (standing.length < auction.quantity) return auction.startPrice;
  const lowest = standing[standing.length - 1].amount;
  return lowest + bidIncrement(lowest);
};
const paddleFor = (auction, seq) => (seq < 900
  ? 100 + ((seq * auction.paddleStep + auction.paddleSalt) % 900)
  : 1000 + seq);

// 모집 중(RECRUITING) 경매와 시작 전에 취소된 경매는 시각이 없다.
const assertAuctionShape = (auction) => {
  if (auction.schemaVersion !== SCHEMA || !safe(auction.quantity, 1) || auction.quantity > MAX_QUANTITY
    || !safe(auction.startPrice, MIN_PRICE) || !safe(auction.revision, 1) || !Array.isArray(auction.standing)
    || auction.standing.length > auction.quantity || !Array.isArray(auction.recentBids)
    || !safe(auction.bidCount) || !safe(auction.bidderCount) || !safe(auction.paddleStep, 1) || !safe(auction.paddleSalt)
    || (auction.participantCount !== undefined && !safe(auction.participantCount))
    || (auction.status !== 'RECRUITING' && !(auction.status === 'CANCELLED' && auction.startAt === undefined)
      && (!millis(auction.startAt) || !millis(auction.endAt) || !millis(auction.maxEndAt))))
    fail('failed-precondition', '경매 정보를 확인하지 못했습니다.', 'WIS_AUCTION_INVALID');
};

function createWisAuctionHandlers({ db, now = Date.now, assertSession = assertScoreWorkflowSession, notifyWinners = null,
  prepareNotification = null, deliverNotification = null, assertPin = assertWisStockPinUnlocked }) {
  const wallet = createStudentWisWallet({ db, actorUid: SYSTEM_ACTOR });
  const ref = (path) => db.doc(path);

  const readProfile = async (reader, uid) => {
    const target = ref(`users/${uid}`);
    const snapshot = reader === db ? await target.get() : await reader.get(target);
    return snapshot.data() || {};
  };

  // 위스 관리 권한: 관리자 또는 point_manage 권한(교사 포털)을 가진 교직원.
  const teacherOf = async (reader, request) => {
    const uid = request.auth?.uid;
    const email = String(request.auth?.token?.email || '').toLowerCase();
    if (!uid) fail('unauthenticated', '로그인 후 이용해 주세요.', 'UNAUTHENTICATED');
    if (email !== ADMIN_EMAIL && !/@yongshin-ms\.ms\.kr$/.test(email))
      fail('permission-denied', '위스토리 계정으로 이용해 주세요.', 'WIS_MANAGE_REQUIRED');
    if (email === ADMIN_EMAIL) return { uid, role: 'admin' };
    const profile = await readProfile(reader, uid);
    if (profile.isDeleted || profile.deletedAt || profile.disabled === true
      || profile.teacherPortalEnabled !== true || !Array.isArray(profile.staffPermissions)
      || !profile.staffPermissions.includes('point_manage'))
      fail('permission-denied', '위스 관리 권한이 필요합니다.', 'WIS_MANAGE_REQUIRED');
    return { uid, role: 'teacher' };
  };

  const westoryUserOf = async (reader, request) => {
    const uid = request.auth?.uid;
    const email = String(request.auth?.token?.email || '').toLowerCase();
    if (!uid) fail('unauthenticated', '로그인 후 이용해 주세요.', 'UNAUTHENTICATED');
    if (email !== ADMIN_EMAIL && !/@yongshin-ms\.ms\.kr$/.test(email))
      fail('permission-denied', '위스토리 계정으로 이용해 주세요.', 'WIS_AUCTION_FORBIDDEN');
    const profile = await readProfile(reader, uid);
    if (email !== ADMIN_EMAIL && (profile.isDeleted || profile.deletedAt || profile.disabled === true
      || !['student', 'teacher', 'staff'].includes(profile.role)
      || (Object.hasOwn(profile, 'registrationApprovalStatus') && profile.registrationApprovalStatus !== 'APPROVED')))
      fail('permission-denied', '이 계정으로 이용할 수 없습니다.', 'WIS_AUCTION_FORBIDDEN');
    return { uid, role: profile.role || 'admin' };
  };

  // 교사 쓰기: 현재 운영 학기이고 위스 경제가 열려 있어야 한다.
  const readOpenSemester = async (tx, scope) => {
    const [pointerSnap, manifestSnap, economySnap, fenceSnap] = await tx.getAll(
      ref('site_settings/semester_active'), ref(`semester_manifests/${scope.id}`),
      ref(`semester_wis_economies/${scope.id}`), ref(`wis_legacy_migration_controls/${scope.id}`));
    const pointer = pointerSnap.data() || {}, manifest = manifestSnap.data() || {};
    const economy = economySnap.data() || {}, fence = fenceSnap.data() || {};
    if (pointer.semesterId !== scope.id || manifest.semesterId !== scope.id || manifest.status !== 'ACTIVE'
      || manifest.readOnly === true || !safe(manifest.revision, 1) || pointer.revision !== manifest.revision)
      fail('failed-precondition', '현재 운영 중인 학기에서만 처리할 수 있습니다.', 'WIS_ACTIVE_SEMESTER_INVALID');
    if (economy.semesterId !== scope.id || economy.status !== 'ACTIVE_OPEN' || economy.readOnly === true
      || !safe(economy.revision, 1) || !safe(economy.ledgerEntryCount) || fence.enabled === true || fence.writesBlocked === true)
      fail('failed-precondition', '위스 상점이 열려 있지 않습니다.', 'WIS_ECONOMY_STATE_INVALID');
    return { economy };
  };

  // 환불·정산은 학생의 현재 학적이 바뀌어도 원래 계좌로 돌아가야 한다.
  // 계좌 자체가 사용 가능한지만 확인한다(게이트웨이 postLedger와 같은 조건).
  const ledgerAccount = (snapshot, semesterId) => {
    const account = snapshot.data() || {};
    if (!snapshot.exists || account.semesterId !== semesterId || account.status !== 'ACTIVE' || account.readOnly === true
      || account.schemaVersion !== SCHEMA || account.policyVersion !== POLICY || !safe(account.revision, 1)
      || typeof account.studentUid !== 'string' || account.accountId !== accountIdFor(semesterId, account.studentUid)
      || !['balance', 'earnedTotal', 'rankEarnedTotal', 'spentTotal'].every((field) => safe(account[field]))
      || !Number.isSafeInteger(account.adjustedTotal))
      fail('failed-precondition', '입찰자의 위스 계좌를 확인하지 못했습니다. 위스 관리에서 계좌 상태를 확인해 주세요.', 'WIS_ACCOUNT_INVALID');
    return { ...account, recentLedgerEntries: Array.isArray(account.recentLedgerEntries) ? [...account.recentLedgerEntries] : [] };
  };

  // 한 거래 안에서 여러 원장을 이어 쓴다. 같은 계좌가 두 번 나오면 앞 결과에 잇는다.
  const createPoster = (tx, { semesterId, economy, timestamp, commandId, receiptId }) => {
    const accounts = new Map();
    const touched = new Set();
    let ledgerEntryCount = economy.ledgerEntryCount;
    const use = (account) => { if (!accounts.has(account.accountId)) accounts.set(account.accountId, account); };
    const post = ({ accountId, type, delta, sourceId, reason, actorUid, actorRole, extra = {} }) => {
      const account = accounts.get(accountId);
      const balanceAfter = account.balance + delta;
      const spentTotal = account.spentTotal - delta;
      if (!account || !Number.isSafeInteger(delta) || (type === 'ORDER_DEBIT' && delta >= 0) || (type === 'ORDER_REFUND' && delta <= 0))
        fail('failed-precondition', '위스 금액을 확인해 주세요.', 'WIS_ACCOUNT_TOTALS_INVALID');
      if (balanceAfter < 0)
        fail('failed-precondition', '위스 잔액이 부족합니다.', 'WIS_INSUFFICIENT_BALANCE', { balance: account.balance, required: -delta });
      if (!safe(balanceAfter) || !safe(spentTotal) || !safe(account.revision + 1, 1) || !safe(ledgerEntryCount + 1, 1))
        fail('failed-precondition', '위스 계좌의 금액과 합계를 확인해 주세요.', 'WIS_ACCOUNT_TOTALS_INVALID');
      const ledgerEntryId = ledgerIdFor(semesterId, accountId, type, sourceId);
      const ledger = {
        schemaVersion: SCHEMA, policyVersion: POLICY, ledgerEntryId, semesterId, accountId,
        studentUid: account.studentUid, type, activityType: ACTIVITY, delta,
        balanceBefore: account.balance, balanceAfter, sourceId, reason, actorUid, actorRole,
        commandId, receiptId, createdAt: timestamp, ...extra,
      };
      tx.create(ref(`semester_wis_ledger/${ledgerEntryId}`), ledger);
      accounts.set(accountId, { ...account, balance: balanceAfter, spentTotal, revision: account.revision + 1,
        recentLedgerEntries: [ledger, ...account.recentLedgerEntries].slice(0, RECENT_LEDGER) });
      ledgerEntryCount += 1;
      touched.add(accountId);
      return { ledgerEntryId, balance: balanceAfter, accountRevision: account.revision + 1 };
    };
    // economyPatch: 같은 거래에서 경제 문서에 함께 남길 값(예: 주문 수). 한 문서는 한 번만 쓴다.
    const flush = (actorUid, economyPatch = null) => {
      for (const accountId of touched) {
        const account = accounts.get(accountId);
        const totals = { balance: account.balance, earnedTotal: account.earnedTotal, rankEarnedTotal: account.rankEarnedTotal,
          spentTotal: account.spentTotal, adjustedTotal: account.adjustedTotal };
        const common = { schemaVersion: SCHEMA, policyVersion: POLICY, accountId: account.accountId,
          semesterId, studentUid: account.studentUid, ledgerRevision: account.revision, updatedAt: timestamp };
        tx.set(ref(`semester_wis_accounts/${account.accountId}`), { ...totals, revision: account.revision,
          recentLedgerEntries: account.recentLedgerEntries, updatedAt: timestamp, updatedBy: actorUid }, { merge: true });
        tx.set(ref(`semester_wis_balances/${account.accountId}`), { ...common, ...totals }, { merge: true });
        tx.set(ref(`semester_wis_rankings/${account.accountId}`), { ...common, displayName: account.displayName || '',
          classId: account.classId || '', grade: String(account.grade || ''), classNumber: String(account.classNumber || ''),
          balance: totals.balance, rankEarnedTotal: totals.rankEarnedTotal }, { merge: true });
      }
      // 게이트웨이 원장처럼 경제 revision은 올리지 않는다(학생 주문 충돌 방지).
      if (touched.size || economyPatch) tx.set(ref(`semester_wis_economies/${semesterId}`), {
        ...(touched.size ? { ledgerEntryCount } : {}), ...(economyPatch || {}), updatedAt: timestamp, updatedBy: actorUid }, { merge: true });
    };
    return { use, post, flush, account: (id) => accounts.get(id) };
  };

  const publicAuction = (id, data, nowMs) => {
    const startMs = millis(data.startAt), endMs = millis(data.endAt);
    const phase = data.status !== 'ACTIVE' ? data.status
      : nowMs < startMs ? 'UPCOMING' : nowMs < endMs ? 'LIVE' : 'CLOSING';
    return { auctionId: id, status: data.status, phase, startAt: startMs, endAt: endMs,
      quantity: data.quantity, startPrice: data.startPrice, minimumBid: minimumBid(data), revision: data.revision };
  };

  // 공개 게시판에는 패들·금액·시각만 둔다. 지금 낙찰권 안의 입찰자는 서버가
  // 입찰자 문서에서 직접 찾아 게시판과 맞는지 확인한다.
  const readLeaders = async (tx, auctionId, auction) => {
    if (!auction.standing.length) return [];
    const snapshot = await tx.get(db.collection(BIDDERS).where('auctionId', '==', auctionId).where('status', '==', 'LEADING'));
    const byPaddle = new Map(snapshot.docs.map((doc) => [doc.data().paddle, doc]));
    if (snapshot.size !== auction.standing.length)
      fail('failed-precondition', '입찰 기록을 확인하지 못했습니다.', 'WIS_AUCTION_INVALID');
    return auction.standing.map((row) => {
      const doc = byPaddle.get(row.paddle);
      const bidder = doc ? doc.data() : {};
      if (!doc || bidder.amount !== row.amount || bidder.semesterId !== auction.semesterId
        || !identifier(bidder.bidId || '') || !identifier(bidder.accountId || '') || typeof bidder.studentUid !== 'string')
        fail('failed-precondition', '입찰 기록을 확인하지 못했습니다.', 'WIS_AUCTION_INVALID');
      return { snap: doc, bidder, row };
    });
  };

  // ── 교사: 경매 열기 ──────────────────────────────────────────────
  const createAuction = async (request, scope, actor) => {
    const data = request.data;
    if (!keysOnly(data, ['_session', 'year', 'semester', 'action', 'requestId', 'inventoryId', 'startPrice', 'quantity',
      'startAtMs', 'endAtMs', 'stopSale', 'note'])) invalid();
    const key = requestKey(data.requestId);
    if (!identifier(data.inventoryId) || !safe(data.startPrice, MIN_PRICE) || data.startPrice > MAX_PRICE
      || !safe(data.quantity, 1) || data.quantity > MAX_QUANTITY || typeof data.stopSale !== 'boolean'
      || (data.startAtMs !== null && !safe(data.startAtMs, 1)) || !safe(data.endAtMs, 1)
      || (data.note !== undefined && typeof data.note !== 'string')) invalid();
    const note = text(data.note || '', 120);
    const auctionId = hashId('wisauc', scope.id, data.inventoryId, key);
    return db.runTransaction(async (tx) => {
      const nowMs = now();
      const existing = await tx.get(ref(`${AUCTIONS}/${auctionId}`));
      if (existing.exists) return { auctionId, created: false, ...publicAuction(auctionId, existing.data(), nowMs) };
      await readOpenSemester(tx, scope);
      const inventorySnap = await tx.get(ref(`semester_wis_inventory/${data.inventoryId}`));
      const inventory = inventorySnap.data() || {};
      if (!inventorySnap.exists || inventory.semesterId !== scope.id || !identifier(String(inventory.productId || ''))
        || inventory.inventoryId !== data.inventoryId || inventoryIdFor(scope.id, inventory.productId) !== data.inventoryId)
        fail('not-found', '상품 재고를 찾지 못했습니다.', 'WIS_INVENTORY_NOT_FOUND');
      if (!['stock', 'available', 'reserved', 'sold', 'revision'].every((field) => safe(inventory[field]))
        || inventory.stock !== inventory.available + inventory.reserved + inventory.sold)
        fail('failed-precondition', '재고 수량이 일치하지 않습니다. 상품 관리에서 총 재고를 확인해 주세요.', 'WIS_INVENTORY_INCONSISTENT');
      if (inventory.available < data.quantity)
        fail('failed-precondition', `경매에 올릴 수 있는 재고는 ${inventory.available}개입니다.`, 'WIS_INSUFFICIENT_STOCK');
      const productSnap = await tx.get(ref(`wis_product_catalog/${inventory.productId}`));
      const product = productSnap.data() || {};
      if (!productSnap.exists) fail('not-found', '상품을 찾지 못했습니다.', 'WIS_PRODUCT_NOT_FOUND');
      // 예약 상품은 보증금 환불과 참여 알림이 함께 가야 하므로 모집(openAuction)으로만 연다.
      if (RESERVED_PRODUCT.test(String(product.name || inventory.productName || '')))
        fail('failed-precondition', '예약 상품은 경매 모집으로 열어 주세요.', 'WIS_RESERVATION_AUCTION_REQUIRED');
      const running = await tx.get(db.collection(AUCTIONS).where('semesterId', '==', scope.id).where('status', 'in', OPEN_STATUSES));
      if (running.docs.some((doc) => doc.data().inventoryId === data.inventoryId))
        fail('failed-precondition', '이 상품은 이미 경매 중입니다.', 'WIS_AUCTION_ALREADY_RUNNING');
      if (running.size >= ACTIVE_LIMIT)
        fail('failed-precondition', `동시에 진행할 수 있는 경매는 ${ACTIVE_LIMIT}개까지입니다.`, 'WIS_AUCTION_LIMIT');
      const startMs = data.startAtMs === null ? nowMs : Math.max(data.startAtMs, nowMs);
      if (data.startAtMs !== null && data.startAtMs < nowMs - 5 * 60_000)
        invalid('시작 시각이 이미 지났습니다. 다시 정해 주세요.');
      if (startMs > nowMs + MAX_LEAD_MS) invalid('시작 시각은 30일 안으로 정해 주세요.');
      if (data.endAtMs < startMs + MIN_DURATION_MS) invalid('마감은 시작 후 5분 이상 뒤로 정해 주세요.');
      if (data.endAtMs > startMs + MAX_DURATION_MS) invalid('경매 기간은 14일까지입니다.');
      const timestamp = Timestamp.fromMillis(nowMs);
      const endAt = Timestamp.fromMillis(data.endAtMs);
      const auction = {
        schemaVersion: SCHEMA, auctionId, semesterId: scope.id,
        inventoryId: data.inventoryId, productId: inventory.productId,
        productName: text(product.name || inventory.productName || '상품', 80),
        productDescription: text(product.description || inventory.productDescription || '', 300),
        imageUrl: String(product.imageUrl || inventory.productImageUrl || ''),
        previewImageUrl: String(product.previewImageUrl || inventory.productPreviewImageUrl || ''),
        note, quantity: data.quantity, startPrice: data.startPrice, listPrice: safe(inventory.price) ? inventory.price : 0,
        startAt: Timestamp.fromMillis(startMs), endAt, originalEndAt: endAt,
        maxEndAt: Timestamp.fromMillis(data.endAtMs + MAX_EXTENSION_MS), pendingSettlementAt: endAt,
        status: 'ACTIVE', standing: [], recentBids: [], winners: [], bidCount: 0, bidderCount: 0, extensionCount: 0,
        paddleStep: PADDLE_STEPS[randomInt(PADDLE_STEPS.length)], paddleSalt: randomInt(900),
        stopSale: data.stopSale, activeBeforeAuction: inventory.active === true,
        revision: 1, createdAt: timestamp, createdByRole: actor.role, updatedAt: timestamp,
      };
      tx.create(ref(`${AUCTIONS}/${auctionId}`), auction);
      tx.set(ref(`semester_wis_inventory/${data.inventoryId}`), {
        revision: inventory.revision + 1, available: inventory.available - data.quantity,
        reserved: inventory.reserved + data.quantity, ...(data.stopSale ? { active: false } : {}),
        updatedAt: timestamp, updatedBy: actor.uid,
      }, { merge: true });
      return { auctionId, created: true, ...publicAuction(auctionId, auction, nowMs) };
    });
  };

  // ── 교사: 시각·시작가 바꾸기 ─────────────────────────────────────
  const updateAuction = async (request, scope, actor) => {
    const data = request.data;
    if (!keysOnly(data, ['_session', 'year', 'semester', 'action', 'auctionId', 'expectedRevision', 'startAtMs', 'endAtMs', 'startPrice', 'note'])
      || !identifier(data.auctionId) || !safe(data.expectedRevision, 1) || !safe(data.endAtMs, 1)
      || (data.startAtMs !== undefined && !safe(data.startAtMs, 1))
      || (data.startPrice !== undefined && (!safe(data.startPrice, MIN_PRICE) || data.startPrice > MAX_PRICE))
      || (data.note !== undefined && typeof data.note !== 'string')) invalid();
    return db.runTransaction(async (tx) => {
      const nowMs = now();
      await readOpenSemester(tx, scope);
      const snapshot = await tx.get(ref(`${AUCTIONS}/${data.auctionId}`));
      const auction = snapshot.data() || {};
      if (!snapshot.exists || auction.semesterId !== scope.id) fail('not-found', '경매를 찾지 못했습니다.', 'WIS_AUCTION_NOT_FOUND');
      assertAuctionShape(auction);
      if (auction.revision !== data.expectedRevision)
        fail('aborted', '경매가 방금 바뀌었습니다. 새로 불러온 뒤 다시 저장해 주세요.', 'WIS_AUCTION_REVISION_CONFLICT');
      if (auction.status !== 'ACTIVE' || nowMs >= millis(auction.endAt))
        fail('failed-precondition', '이미 마감된 경매입니다.', 'WIS_AUCTION_CLOSED');
      const started = nowMs >= millis(auction.startAt);
      const startMs = started || data.startAtMs === undefined ? millis(auction.startAt) : Math.max(data.startAtMs, nowMs);
      if (started && data.startAtMs !== undefined && data.startAtMs !== millis(auction.startAt))
        invalid('이미 시작한 경매의 시작 시각은 바꿀 수 없습니다.');
      if (data.startPrice !== undefined && data.startPrice !== auction.startPrice && auction.bidCount > 0)
        invalid('입찰이 들어온 뒤에는 시작가를 바꿀 수 없습니다.');
      if (data.endAtMs < Math.max(startMs + MIN_DURATION_MS, nowMs + 60_000)) invalid('마감은 지금부터 1분 뒤, 시작 후 5분 뒤 이후로 정해 주세요.');
      if (data.endAtMs > startMs + MAX_DURATION_MS) invalid('경매 기간은 14일까지입니다.');
      const timestamp = Timestamp.fromMillis(nowMs);
      const endAt = Timestamp.fromMillis(data.endAtMs);
      const patch = {
        startAt: Timestamp.fromMillis(startMs), endAt, originalEndAt: endAt, pendingSettlementAt: endAt,
        maxEndAt: Timestamp.fromMillis(data.endAtMs + MAX_EXTENSION_MS),
        ...(data.startPrice !== undefined ? { startPrice: data.startPrice } : {}),
        ...(data.note !== undefined ? { note: text(data.note, 120) } : {}),
        revision: auction.revision + 1, updatedAt: timestamp,
      };
      tx.set(snapshot.ref, patch, { merge: true });
      return publicAuction(data.auctionId, { ...auction, ...patch }, nowMs);
    });
  };

  // ── 교사: 취소(묶인 보증금 모두 환불, 재고 되돌림) ───────────────
  // 경매가 끝나면(취소·정산) 그 경매가 잡고 있던 예약 현황판을 다시 예약 받는 상태로 돌린다.
  const reopenBoard = (tx, boardSnap, auctionId, timestamp) => {
    if (boardSnap.exists && boardSnap.data().auctionId === auctionId)
      tx.set(boardSnap.ref, { status: 'OPEN', auctionId: '', updatedAt: timestamp }, { merge: true });
  };

  const cancelAuction = async (request, scope, actor) => {
    const data = request.data;
    if (!keysOnly(data, ['_session', 'year', 'semester', 'action', 'auctionId', 'expectedRevision', 'reason'])
      || !identifier(data.auctionId) || !safe(data.expectedRevision, 1) || typeof data.reason !== 'string') invalid();
    const reason = text(data.reason, 120) || '교사가 경매를 취소했습니다.';
    return db.runTransaction(async (tx) => {
      const nowMs = now();
      const { economy } = await readOpenSemester(tx, scope);
      const snapshot = await tx.get(ref(`${AUCTIONS}/${data.auctionId}`));
      const auction = snapshot.data() || {};
      if (!snapshot.exists || auction.semesterId !== scope.id) fail('not-found', '경매를 찾지 못했습니다.', 'WIS_AUCTION_NOT_FOUND');
      assertAuctionShape(auction);
      if (auction.revision !== data.expectedRevision)
        fail('aborted', '경매가 방금 바뀌었습니다. 새로 불러온 뒤 다시 시도해 주세요.', 'WIS_AUCTION_REVISION_CONFLICT');
      if (!OPEN_STATUSES.includes(auction.status)) fail('failed-precondition', '이미 끝난 경매입니다.', 'WIS_AUCTION_CLOSED');
      const bidders = await readLeaders(tx, data.auctionId, auction);
      const accountSnaps = bidders.length ? await tx.getAll(...bidders.map(({ bidder }) => ref(`semester_wis_accounts/${bidder.accountId}`))) : [];
      const [inventorySnap, boardSnap] = await tx.getAll(ref(`semester_wis_inventory/${auction.inventoryId}`),
        ref(`${BOARDS}/${auction.inventoryId}`));
      const inventory = inventorySnap.data() || {};
      if (!inventorySnap.exists || !safe(inventory.reserved, auction.quantity) || !safe(inventory.revision) || !safe(inventory.available))
        fail('failed-precondition', '경매 재고를 확인하지 못했습니다.', 'WIS_INVENTORY_INCONSISTENT');
      const timestamp = Timestamp.fromMillis(nowMs);
      const poster = createPoster(tx, { semesterId: scope.id, economy, timestamp,
        commandId: `wisauc_cancel_${data.auctionId}`, receiptId: `${AUCTIONS}/${data.auctionId}` });
      accountSnaps.forEach((snap) => poster.use(ledgerAccount(snap, scope.id)));
      bidders.forEach(({ snap, bidder }) => {
        poster.post({ accountId: bidder.accountId, type: 'ORDER_REFUND', delta: bidder.amount, sourceId: bidder.bidId,
          reason: `경매 취소 환불: ${auction.productName}`, actorUid: actor.uid, actorRole: actor.role,
          extra: { auctionId: data.auctionId } });
        tx.set(snap.ref, { status: 'REFUNDED', amount: 0, bidId: '', refundedAt: timestamp, updatedAt: timestamp }, { merge: true });
      });
      poster.flush(actor.uid);
      tx.set(inventorySnap.ref, {
        revision: inventory.revision + 1, available: inventory.available + auction.quantity,
        reserved: inventory.reserved - auction.quantity,
        ...reopenSale(auction, inventory),
        updatedAt: timestamp, updatedBy: actor.uid,
      }, { merge: true });
      reopenBoard(tx, boardSnap, data.auctionId, timestamp);
      tx.set(snapshot.ref, { status: 'CANCELLED', cancelReason: reason, cancelledAt: timestamp, cancelledByRole: actor.role,
        pendingSettlementAt: FieldValue.delete(), standing: [], revision: auction.revision + 1, updatedAt: timestamp }, { merge: true });
      return { auctionId: data.auctionId, status: 'CANCELLED', refunded: bidders.length };
    });
  };

  // ── 예약·경매 모집 공통 읽기 ─────────────────────────────────────
  // 재고·상품·예약 현황판·이 상품의 열린 경매와 보증금이 묶인 예약을 읽는다.
  // 학기 전체 열린 경매(동시 개수 한도)와 예약자 계좌는 모집을 열거나 환불할 때만
  // readRecruitExtras로 더 읽는다. 거래 안에서는 쓰기 전에 읽기를 마쳐야 한다.
  const readRecruitContext = async (tx, scope, inventoryId, { extras = true } = {}) => {
    const inventorySnap = await tx.get(ref(`semester_wis_inventory/${inventoryId}`));
    const inventory = inventorySnap.data() || {};
    if (!inventorySnap.exists || inventory.semesterId !== scope.id || !identifier(String(inventory.productId || ''))
      || inventory.inventoryId !== inventoryId || inventoryIdFor(scope.id, inventory.productId) !== inventoryId)
      fail('not-found', '상품 재고를 찾지 못했습니다.', 'WIS_INVENTORY_NOT_FOUND');
    if (!['stock', 'available', 'reserved', 'sold', 'revision'].every((field) => safe(inventory[field]))
      || inventory.stock !== inventory.available + inventory.reserved + inventory.sold)
      fail('failed-precondition', '재고 수량이 일치하지 않습니다. 상품 관리에서 총 재고를 확인해 주세요.', 'WIS_INVENTORY_INCONSISTENT');
    const [productSnap, boardSnap] = await tx.getAll(ref(`wis_product_catalog/${inventory.productId}`), ref(`${BOARDS}/${inventoryId}`));
    if (!productSnap.exists) fail('not-found', '상품을 찾지 못했습니다.', 'WIS_PRODUCT_NOT_FOUND');
    const productRunning = await tx.get(db.collection(AUCTIONS).where('inventoryId', '==', inventoryId).where('status', 'in', OPEN_STATUSES));
    const reservations = await tx.get(db.collection(RESERVATIONS).where('inventoryId', '==', inventoryId).where('status', '==', 'ACTIVE'));
    const holders = reservations.docs.map((doc) => {
      const reservation = doc.data();
      if (reservation.semesterId !== scope.id || !identifier(reservation.accountId || '') || typeof reservation.studentUid !== 'string'
        || !safe(reservation.amount, 1) || !identifier(reservation.sourceId || '') || !identifier(reservation.debitLedgerEntryId || ''))
        fail('failed-precondition', '예약 기록을 확인하지 못했습니다.', 'WIS_RESERVATION_INVALID');
      return { snap: doc, reservation };
    });
    const ctx = { inventorySnap, inventory, product: productSnap.data() || {}, boardSnap, board: boardSnap.data() || {},
      productRunning, running: null, holders, accountSnaps: null };
    return extras ? readRecruitExtras(tx, scope, ctx) : ctx;
  };
  const readRecruitExtras = async (tx, scope, ctx) => {
    if (!ctx.running)
      ctx.running = await tx.get(db.collection(AUCTIONS).where('semesterId', '==', scope.id).where('status', 'in', OPEN_STATUSES));
    if (!ctx.accountSnaps)
      ctx.accountSnaps = ctx.holders.length
        ? await tx.getAll(...ctx.holders.map(({ reservation }) => ref(`semester_wis_accounts/${reservation.accountId}`)))
        : [];
    return ctx;
  };

  // 경매 모집을 연다. 재고를 경매 몫으로 묶고, 남은 예약 보증금은 모두 돌려준 뒤
  // 예약자와 시작가 이상을 가진 학생에게 참여 의사를 묻는 알림 작업을 남긴다.
  const writeRecruit = (tx, ctx, { scope, economy, actor, auctionId, quantity, startPrice, stopSale, note, nowMs, reserverUid = '' }) => {
    const { inventory, product, holders, accountSnaps } = ctx;
    if (!ctx.productRunning.empty || ctx.running.docs.some((doc) => doc.data().inventoryId === inventory.inventoryId))
      fail('failed-precondition', '이 상품은 이미 경매 중입니다.', 'WIS_AUCTION_ALREADY_RUNNING');
    if (ctx.running.size >= ACTIVE_LIMIT)
      fail('failed-precondition', `동시에 진행할 수 있는 경매는 ${ACTIVE_LIMIT}개까지입니다.`, 'WIS_AUCTION_LIMIT');
    if (!safe(quantity, 1) || quantity > MAX_QUANTITY || inventory.available < quantity)
      fail('failed-precondition', `경매에 올릴 수 있는 재고는 ${inventory.available}개입니다.`, 'WIS_INSUFFICIENT_STOCK');
    const timestamp = Timestamp.fromMillis(nowMs);
    const productName = text(product.name || inventory.productName || '상품', 80);
    if (holders.length) {
      const poster = createPoster(tx, { semesterId: scope.id, economy, timestamp,
        commandId: `wisrsv_move_${auctionId}`, receiptId: `${AUCTIONS}/${auctionId}` });
      accountSnaps.forEach((snap) => poster.use(ledgerAccount(snap, scope.id)));
      holders.forEach(({ snap, reservation }) => {
        poster.post({ accountId: reservation.accountId, type: 'ORDER_REFUND', delta: reservation.amount, sourceId: reservation.sourceId,
          reason: `예약 보증금 환불(경매 전환): ${productName}`, actorUid: actor.uid, actorRole: actor.role,
          extra: { auctionId, reservationId: snap.id } });
        tx.set(snap.ref, { status: 'MOVED_TO_AUCTION', auctionId, amount: 0, refundedAt: timestamp, updatedAt: timestamp }, { merge: true });
      });
      poster.flush(actor.uid);
    }
    const auction = {
      schemaVersion: SCHEMA, auctionId, semesterId: scope.id,
      inventoryId: inventory.inventoryId, productId: inventory.productId, productName,
      productDescription: text(product.description || inventory.productDescription || '', 300),
      imageUrl: String(product.imageUrl || inventory.productImageUrl || ''),
      previewImageUrl: String(product.previewImageUrl || inventory.productPreviewImageUrl || ''),
      note, quantity, startPrice, listPrice: safe(inventory.price) ? inventory.price : 0,
      status: 'RECRUITING', participantsOnly: true, participantCount: 0, reservationCount: holders.length + (reserverUid ? 1 : 0),
      standing: [], recentBids: [], winners: [], bidCount: 0, bidderCount: 0, extensionCount: 0,
      paddleStep: PADDLE_STEPS[randomInt(PADDLE_STEPS.length)], paddleSalt: randomInt(900),
      stopSale, activeBeforeAuction: inventory.active === true,
      revision: 1, createdAt: timestamp, createdByRole: actor.role, recruitedAt: timestamp, updatedAt: timestamp,
    };
    tx.create(ref(`${AUCTIONS}/${auctionId}`), auction);
    tx.set(ctx.inventorySnap.ref, {
      revision: inventory.revision + 1, available: inventory.available - quantity,
      reserved: inventory.reserved + quantity, ...(stopSale ? { active: false } : {}),
      updatedAt: timestamp, updatedBy: actor.uid,
    }, { merge: true });
    if (ctx.boardSnap.exists || holders.length || reserverUid)
      tx.set(ctx.boardSnap.ref, { schemaVersion: SCHEMA, semesterId: scope.id, inventoryId: inventory.inventoryId,
        productId: inventory.productId, status: 'AUCTION', auctionId, count: 0, updatedAt: timestamp }, { merge: true });
    // refundedUids: 보증금을 돌려받은 예약자. 한도를 넘긴 마지막 예약자는 낸 돈이 없어 reserverUids에만 든다.
    const refundedUids = [...new Set(holders.map(({ reservation }) => reservation.studentUid))];
    const reserverUids = [...new Set([...refundedUids, ...(reserverUid ? [reserverUid] : [])])];
    tx.create(ref(`${NOTICES}/${auctionId}_invite`), { schemaVersion: SCHEMA, kind: 'INVITE', semesterId: scope.id, auctionId,
      reserverUids, refundedUids, status: 'PENDING', createdAt: timestamp });
    return { auction, refunded: holders.length };
  };

  // ── 교사: 경매 모집 열기(시작은 교사가 따로 누른다) ──────────────
  const openAuction = async (request, scope, actor) => {
    const data = request.data;
    if (!keysOnly(data, ['_session', 'year', 'semester', 'action', 'requestId', 'inventoryId', 'startPrice', 'quantity', 'stopSale', 'note']))
      invalid();
    const key = requestKey(data.requestId);
    if (!identifier(data.inventoryId) || !safe(data.startPrice, MIN_PRICE) || data.startPrice > MAX_PRICE
      || !safe(data.quantity, 1) || data.quantity > MAX_QUANTITY || typeof data.stopSale !== 'boolean'
      || (data.note !== undefined && typeof data.note !== 'string')) invalid();
    const auctionId = hashId('wisauc', scope.id, data.inventoryId, key);
    return db.runTransaction(async (tx) => {
      const nowMs = now();
      const existing = await tx.get(ref(`${AUCTIONS}/${auctionId}`));
      if (existing.exists) return { auctionId, created: false, refunded: 0, ...publicAuction(auctionId, existing.data(), nowMs) };
      const { economy } = await readOpenSemester(tx, scope);
      const ctx = await readRecruitContext(tx, scope, data.inventoryId);
      const { auction, refunded } = writeRecruit(tx, ctx, { scope, economy, actor, auctionId, quantity: data.quantity,
        startPrice: data.startPrice, stopSale: data.stopSale, note: text(data.note || '', 120), nowMs });
      return { auctionId, created: true, refunded, ...publicAuction(auctionId, auction, nowMs) };
    });
  };

  // ── 교사: 모집 중인 경매 시작(지금부터 정한 마감까지) ─────────────
  const startAuction = async (request, scope, actor) => {
    const data = request.data;
    if (!keysOnly(data, ['_session', 'year', 'semester', 'action', 'auctionId', 'startPrice', 'endAtMs'])
      || !identifier(data.auctionId) || !safe(data.startPrice, MIN_PRICE) || data.startPrice > MAX_PRICE || !safe(data.endAtMs, 1))
      invalid();
    return db.runTransaction(async (tx) => {
      const nowMs = now();
      await readOpenSemester(tx, scope);
      const snapshot = await tx.get(ref(`${AUCTIONS}/${data.auctionId}`));
      const auction = snapshot.data() || {};
      if (!snapshot.exists || auction.semesterId !== scope.id) fail('not-found', '경매를 찾지 못했습니다.', 'WIS_AUCTION_NOT_FOUND');
      assertAuctionShape(auction);
      if (auction.status === 'ACTIVE') return { ...publicAuction(data.auctionId, auction, nowMs), started: false };
      if (auction.status !== 'RECRUITING') fail('failed-precondition', '이미 끝난 경매입니다.', 'WIS_AUCTION_CLOSED');
      if (data.endAtMs < nowMs + MIN_DURATION_MS) invalid('경매는 5분 이상 열어 주세요.');
      if (data.endAtMs > nowMs + MAX_DURATION_MS) invalid('경매 기간은 14일까지입니다.');
      const timestamp = Timestamp.fromMillis(nowMs);
      const endAt = Timestamp.fromMillis(data.endAtMs);
      const patch = {
        status: 'ACTIVE', startAt: timestamp, endAt, originalEndAt: endAt, pendingSettlementAt: endAt,
        maxEndAt: Timestamp.fromMillis(data.endAtMs + MAX_EXTENSION_MS), startPrice: data.startPrice,
        startedAt: timestamp, startedByRole: actor.role, revision: auction.revision + 1, updatedAt: timestamp,
      };
      tx.set(snapshot.ref, patch, { merge: true });
      tx.create(ref(`${NOTICES}/${data.auctionId}_start`), { schemaVersion: SCHEMA, kind: 'START', semesterId: scope.id,
        auctionId: data.auctionId, status: 'PENDING', createdAt: timestamp });
      return { ...publicAuction(data.auctionId, { ...auction, ...patch }, nowMs), started: true };
    });
  };

  // ── 교사: 보증금이 묶인 예약 목록 ───────────────────────────────
  const listReservations = async (request, scope) => {
    if (!keysOnly(request.data, ['_session', 'year', 'semester', 'action'])) invalid();
    const snapshot = await db.collection(RESERVATIONS).where('semesterId', '==', scope.id).where('status', '==', 'ACTIVE')
      .limit(500).get();
    return {
      reservations: snapshot.docs.map((doc) => {
        const row = doc.data();
        return { reservationId: doc.id, inventoryId: row.inventoryId || '', productId: row.productId || '',
          productName: row.productName || '', studentName: row.studentName || '', grade: row.grade || '',
          class: row.class || '', number: row.number || '', amount: row.amount || 0, reservedAt: millis(row.reservedAt) };
      }).sort((a, b) => a.reservedAt - b.reservedAt),
    };
  };

  // ── 교사: 예약 판매 확정·보증금 돌려주기 ─────────────────────────
  // 확정한 예약은 묶여 있던 보증금을 결제로 삼는 승인된 주문이 된다(주문 번호 =
  // 보증금 원장 sourceId라 기존 준비·전달·취소 환불 경로를 그대로 쓴다).
  // 재고가 바닥나면 남은 예약은 함께 돌려준다.
  const resolveReservations = async (request, scope, actor) => {
    const data = request.data;
    if (!keysOnly(data, ['_session', 'year', 'semester', 'action', 'inventoryId', 'confirmIds', 'releaseRest'])
      || !identifier(data.inventoryId) || !Array.isArray(data.confirmIds) || data.confirmIds.length > MAX_QUANTITY
      || !data.confirmIds.every((id) => identifier(id)) || new Set(data.confirmIds).size !== data.confirmIds.length
      || typeof data.releaseRest !== 'boolean') invalid();
    return db.runTransaction(async (tx) => {
      const nowMs = now();
      const { economy } = await readOpenSemester(tx, scope);
      const ctx = await readRecruitContext(tx, scope, data.inventoryId);
      const { inventory, product } = ctx;
      const byId = new Map(ctx.holders.map((holder) => [holder.snap.id, holder]));
      const confirmed = data.confirmIds.map((id) => byId.get(id));
      if (confirmed.some((holder) => !holder))
        fail('aborted', '예약이 방금 바뀌었습니다. 새로 불러온 뒤 다시 시도해 주세요.', 'WIS_RESERVATION_CHANGED');
      if (confirmed.length > inventory.available)
        fail('failed-precondition', `판매할 수 있는 재고는 ${inventory.available}개입니다.`, 'WIS_INSUFFICIENT_STOCK');
      const rest = ctx.holders.filter(({ snap }) => !data.confirmIds.includes(snap.id));
      const released = data.releaseRest || inventory.available === confirmed.length ? rest : [];
      if (!confirmed.length && !released.length) invalid('확정하거나 돌려줄 예약을 골라 주세요.');
      const debitSnaps = confirmed.length
        ? await tx.getAll(...confirmed.map(({ reservation }) => ref(`semester_wis_ledger/${reservation.debitLedgerEntryId}`)))
        : [];
      debitSnaps.forEach((snap, index) => {
        const debit = snap.data() || {}, { reservation } = confirmed[index];
        if (!snap.exists || debit.type !== 'ORDER_DEBIT' || debit.sourceId !== reservation.sourceId
          || debit.accountId !== reservation.accountId || debit.studentUid !== reservation.studentUid || debit.delta !== -reservation.amount)
          fail('failed-precondition', '예약 보증금 기록을 확인하지 못했습니다.', 'WIS_RESERVATION_INVALID');
      });
      const orderSnaps = confirmed.length
        ? await tx.getAll(...confirmed.map(({ reservation }) => ref(`semester_wis_orders/${reservation.sourceId}`)))
        : [];
      if (orderSnaps.some((snap) => snap.exists)) fail('failed-precondition', '이미 만들어진 예약 주문이 있습니다.', 'WIS_RESERVATION_INVALID');
      if (!safe(economy.orderCount ?? 0)) fail('failed-precondition', '위스 운영 정보를 확인하지 못했습니다.', 'WIS_ECONOMY_INVALID');
      // ── 쓰기 ──
      const timestamp = Timestamp.fromMillis(nowMs);
      const productName = text(product.name || inventory.productName || '상품', 80);
      const poster = createPoster(tx, { semesterId: scope.id, economy, timestamp,
        commandId: `wisrsv_resolve_${hash(`${data.inventoryId}\n${nowMs}\n${data.confirmIds.join(',')}`).slice(0, 40)}`,
        receiptId: `${BOARDS}/${data.inventoryId}` });
      const accountById = new Map(ctx.accountSnaps.map((snap) => [snap.id, snap]));
      released.forEach(({ snap, reservation }) => {
        poster.use(ledgerAccount(accountById.get(reservation.accountId), scope.id));
        poster.post({ accountId: reservation.accountId, type: 'ORDER_REFUND', delta: reservation.amount, sourceId: reservation.sourceId,
          reason: `예약 보증금 환불: ${productName}`, actorUid: actor.uid, actorRole: actor.role, extra: { reservationId: snap.id } });
        tx.set(snap.ref, { status: 'RELEASED', amount: 0, refundedAt: timestamp, updatedAt: timestamp }, { merge: true });
      });
      confirmed.forEach(({ snap, reservation }) => {
        tx.create(ref(`semester_wis_orders/${reservation.sourceId}`), {
          schemaVersion: SCHEMA, policyVersion: POLICY, orderId: reservation.sourceId, semesterId: scope.id,
          accountId: reservation.accountId, studentUid: reservation.studentUid, studentName: reservation.studentName || '학생',
          grade: reservation.grade || '', class: reservation.class || '', number: reservation.number || '',
          enrollmentId: reservation.enrollmentId || '', classId: reservation.classId || '',
          inventoryId: data.inventoryId, productId: inventory.productId, productName,
          productImageUrl: String(product.imageUrl || ''), productPreviewImageUrl: String(product.previewImageUrl || ''),
          quantity: 1, unitPrice: reservation.amount, totalPrice: reservation.amount,
          memo: '예약 확정', debitLedgerEntryId: reservation.debitLedgerEntryId,
          source: 'reservation', reservationId: snap.id,
          revision: 1, status: 'APPROVED', reviewReason: '예약 확정', reviewedBy: actor.uid, reviewedAt: timestamp,
          approvedAt: timestamp, createdAt: timestamp, updatedAt: timestamp,
        });
        tx.set(snap.ref, { status: 'CONFIRMED', orderId: reservation.sourceId, confirmedAt: timestamp, updatedAt: timestamp }, { merge: true });
      });
      poster.flush(actor.uid, confirmed.length ? { orderCount: Number(economy.orderCount || 0) + confirmed.length } : null);
      if (confirmed.length)
        tx.set(ctx.inventorySnap.ref, { revision: inventory.revision + 1, available: inventory.available - confirmed.length,
          reserved: inventory.reserved + confirmed.length, updatedAt: timestamp, updatedBy: actor.uid }, { merge: true });
      const remaining = rest.length - released.length;
      tx.set(ctx.boardSnap.ref, { schemaVersion: SCHEMA, semesterId: scope.id, inventoryId: data.inventoryId,
        productId: inventory.productId, status: 'OPEN', auctionId: '', count: remaining, updatedAt: timestamp }, { merge: true });
      return { confirmed: confirmed.length, released: released.length, remaining };
    });
  };

  // ── 정산: 남은 최고 입찰을 승인된 주문으로 바꾸고 남은 재고를 푼다 ──
  // force: 교사의 '지금 마감'. 시스템·학생 호출은 마감 시각이 지난 경매만.
  const settle = async (scopeId, auctionId, { force = false, actorUid = SYSTEM_ACTOR, actorRole = 'system' } = {}) => {
    const result = await db.runTransaction(async (tx) => {
      const nowMs = now();
      const snapshot = await tx.get(ref(`${AUCTIONS}/${auctionId}`));
      const auction = snapshot.data() || {};
      if (!snapshot.exists || auction.semesterId !== scopeId) fail('not-found', '경매를 찾지 못했습니다.', 'WIS_AUCTION_NOT_FOUND');
      if (auction.status !== 'ACTIVE') return { auctionId, status: auction.status, settled: false, winners: [] };
      assertAuctionShape(auction);
      if (!force && nowMs < millis(auction.endAt)) return { auctionId, status: 'ACTIVE', settled: false, winners: [] };
      const winners = await readLeaders(tx, auctionId, auction);
      if (winners.some(({ bidder }) => !identifier(bidder.debitLedgerEntryId || '')))
        fail('failed-precondition', '입찰 기록을 확인하지 못했습니다.', 'WIS_AUCTION_INVALID');
      const debitSnaps = winners.length ? await tx.getAll(...winners.map(({ bidder }) => ref(`semester_wis_ledger/${bidder.debitLedgerEntryId}`))) : [];
      debitSnaps.forEach((snap, index) => {
        const debit = snap.data() || {}, { bidder } = winners[index];
        if (!snap.exists || debit.type !== 'ORDER_DEBIT' || debit.sourceId !== bidder.bidId || debit.accountId !== bidder.accountId
          || debit.studentUid !== bidder.studentUid || debit.delta !== -bidder.amount)
          fail('failed-precondition', '입찰 보증금 기록을 확인하지 못했습니다.', 'WIS_AUCTION_INVALID');
      });
      const orderSnaps = winners.length ? await tx.getAll(...winners.map(({ bidder }) => ref(`semester_wis_orders/${bidder.bidId}`))) : [];
      if (orderSnaps.some((snap) => snap.exists)) fail('failed-precondition', '이미 만들어진 낙찰 주문이 있습니다.', 'WIS_AUCTION_INVALID');
      const [inventorySnap, economySnap, boardSnap] = await tx.getAll(ref(`semester_wis_inventory/${auction.inventoryId}`),
        ref(`semester_wis_economies/${scopeId}`), ref(`${BOARDS}/${auction.inventoryId}`));
      const inventory = inventorySnap.data() || {}, economy = economySnap.data() || {};
      if (!inventorySnap.exists || !safe(inventory.reserved, auction.quantity) || !safe(inventory.revision) || !safe(inventory.available)
        || inventory.productId !== auction.productId)
        fail('failed-precondition', '경매 재고를 확인하지 못했습니다.', 'WIS_INVENTORY_INCONSISTENT');
      if (!economySnap.exists || !safe(economy.orderCount ?? 0)) fail('failed-precondition', '위스 운영 정보를 확인하지 못했습니다.', 'WIS_ECONOMY_INVALID');
      const timestamp = Timestamp.fromMillis(nowMs);
      const unsold = auction.quantity - winners.length;
      winners.forEach(({ snap, bidder, row }) => {
        tx.create(ref(`semester_wis_orders/${bidder.bidId}`), {
          schemaVersion: SCHEMA, policyVersion: POLICY, orderId: bidder.bidId, semesterId: scopeId,
          accountId: bidder.accountId, studentUid: bidder.studentUid, studentName: bidder.studentName || '학생',
          grade: bidder.grade || '', class: bidder.class || '', number: bidder.number || '',
          enrollmentId: bidder.enrollmentId || '', classId: bidder.classId || '',
          inventoryId: auction.inventoryId, productId: auction.productId, productName: auction.productName,
          productImageUrl: auction.imageUrl || '', productPreviewImageUrl: auction.previewImageUrl || '',
          quantity: 1, unitPrice: bidder.amount, totalPrice: bidder.amount,
          memo: `경매 낙찰 · 패들 ${row.paddle}`, debitLedgerEntryId: bidder.debitLedgerEntryId,
          source: 'auction', auctionId, paddle: row.paddle,
          revision: 1, status: 'APPROVED', reviewReason: '경매 낙찰', reviewedBy: actorUid, reviewedAt: timestamp,
          approvedAt: timestamp, createdAt: timestamp, updatedAt: timestamp,
        });
        tx.set(snap.ref, { status: 'WON', orderId: bidder.bidId, wonAt: timestamp, updatedAt: timestamp }, { merge: true });
      });
      tx.set(inventorySnap.ref, {
        revision: inventory.revision + 1,
        ...(unsold ? { available: inventory.available + unsold, reserved: inventory.reserved - unsold } : {}),
        ...reopenSale(auction, inventory),
        updatedAt: timestamp, updatedBy: actorUid,
      }, { merge: true });
      if (winners.length) tx.set(economySnap.ref, { orderCount: Number(economy.orderCount || 0) + winners.length,
        updatedAt: timestamp, updatedBy: actorUid }, { merge: true });
      reopenBoard(tx, boardSnap, auctionId, timestamp);
      tx.set(snapshot.ref, {
        status: 'SETTLED', settledAt: timestamp, settledByRole: actorRole,
        ...(force && nowMs < millis(auction.endAt) ? { endAt: timestamp, closedEarly: true } : {}),
        winners: winners.map(({ row }) => ({ paddle: row.paddle, amount: row.amount })), unsold,
        pendingSettlementAt: FieldValue.delete(), revision: auction.revision + 1, updatedAt: timestamp,
      }, { merge: true });
      return { auctionId, status: 'SETTLED', settled: true, productName: auction.productName,
        winners: winners.map(({ bidder }) => ({ uid: bidder.studentUid, orderId: bidder.bidId, amount: bidder.amount })) };
    });
    if (result.settled && result.winners.length && notifyWinners) {
      const [year, semester] = scopeId.split('-');
      await Promise.allSettled(result.winners.map((winner) => notifyWinners(year, semester, winner.uid, {
        productName: result.productName, amount: winner.amount, orderId: winner.orderId, auctionId })));
    }
    return { auctionId: result.auctionId, status: result.status, settled: result.settled, winnerCount: result.winners.length };
  };

  const listBidders = async (request, scope) => {
    const data = request.data;
    if (!keysOnly(data, ['_session', 'year', 'semester', 'action', 'auctionId']) || !identifier(data.auctionId)) invalid();
    const auctionSnap = await ref(`${AUCTIONS}/${data.auctionId}`).get();
    if (!auctionSnap.exists || auctionSnap.data().semesterId !== scope.id) fail('not-found', '경매를 찾지 못했습니다.', 'WIS_AUCTION_NOT_FOUND');
    const snapshot = await db.collection(BIDDERS).where('auctionId', '==', data.auctionId).limit(500).get();
    return {
      auctionId: data.auctionId,
      bidders: snapshot.docs.map((doc) => {
        const row = doc.data();
        return { bidderId: doc.id, paddle: row.paddle, studentName: row.studentName || '', grade: row.grade || '',
          class: row.class || '', number: row.number || '', status: row.status, amount: row.amount || 0,
          bids: row.bids || 0, lastBidAt: millis(row.lastBidAt), orderId: row.orderId || '' };
      }).sort((a, b) => b.amount - a.amount || a.paddle - b.paddle),
    };
  };

  // ── 교사: 옵션 묶음 저장 ─────────────────────────────────────────
  // 같은 상품의 색·구성을 한 카드에서 고르게 한다. 각 옵션은 원래대로 자기
  // 재고와 가격을 가진 상품이라 주문·재고·환불 경로는 바뀌지 않는다.
  const saveOptionGroups = async (request, scope, actor) => {
    const data = request.data;
    if (!keysOnly(data, ['_session', 'year', 'semester', 'action', 'expectedRevision', 'groups'])
      || !safe(data.expectedRevision) || !Array.isArray(data.groups) || data.groups.length > OPTION_GROUP_LIMIT) invalid();
    const seenProducts = new Set(), seenGroups = new Set();
    const groups = data.groups.map((group) => {
      if (!keysOnly(group, ['groupId', 'name', 'items']) || !identifier(group.groupId, 60) || seenGroups.has(group.groupId)
        || typeof group.name !== 'string' || !Array.isArray(group.items) || group.items.length < 2
        || group.items.length > OPTION_ITEM_LIMIT) invalid('옵션 묶음은 상품 2~12개로 만들어 주세요.');
      seenGroups.add(group.groupId);
      const name = text(group.name, 60);
      if (!name) invalid('옵션 묶음 이름을 입력해 주세요.');
      const items = group.items.map((item) => {
        if (!keysOnly(item, ['productId', 'label']) || !identifier(item.productId) || seenProducts.has(item.productId)
          || typeof item.label !== 'string') invalid('한 상품은 한 옵션 묶음에만 넣을 수 있습니다.');
        seenProducts.add(item.productId);
        const label = text(item.label, 24);
        if (!label) invalid('옵션 이름을 입력해 주세요.');
        return { productId: item.productId, label };
      });
      return { groupId: group.groupId, name, items };
    });
    return db.runTransaction(async (tx) => {
      const nowMs = now();
      await readOpenSemester(tx, scope);
      const layoutSnap = await tx.get(ref(`${LAYOUTS}/${scope.id}`));
      const current = Number(layoutSnap.data()?.revision || 0);
      if (current !== data.expectedRevision)
        fail('aborted', '옵션 묶음이 방금 바뀌었습니다. 새로 불러온 뒤 다시 저장해 주세요.', 'WIS_SHOP_LAYOUT_REVISION_CONFLICT');
      const productIds = [...seenProducts];
      const inventories = productIds.length
        ? await tx.getAll(...productIds.map((productId) => ref(`semester_wis_inventory/${inventoryIdFor(scope.id, productId)}`)))
        : [];
      const missing = inventories.findIndex((snap) => !snap.exists || snap.data().semesterId !== scope.id);
      if (missing >= 0) fail('failed-precondition', '이번 학기에 등록되지 않은 상품이 옵션 묶음에 있습니다.', 'WIS_PRODUCT_NOT_FOUND');
      const timestamp = Timestamp.fromMillis(nowMs);
      tx.set(layoutSnap.ref, { schemaVersion: SCHEMA, semesterId: scope.id, optionGroups: groups,
        revision: current + 1, updatedAt: timestamp, updatedBy: actor.uid });
      return { revision: current + 1, optionGroups: groups };
    });
  };

  const manageWisShop = async (request) => {
    await assertSession(request);
    const data = request.data || {};
    const scope = scopeOf(data);
    const actor = await teacherOf(db, request);
    switch (data.action) {
      case 'createAuction': return createAuction(request, scope, actor);
      case 'openAuction': return openAuction(request, scope, actor);
      case 'startAuction': return startAuction(request, scope, actor);
      case 'listReservations': return listReservations(request, scope);
      case 'resolveReservations': return resolveReservations(request, scope, actor);
      case 'updateAuction': return updateAuction(request, scope, actor);
      case 'cancelAuction': return cancelAuction(request, scope, actor);
      case 'closeAuction': {
        if (!keysOnly(data, ['_session', 'year', 'semester', 'action', 'auctionId']) || !identifier(data.auctionId)) invalid();
        await db.runTransaction((tx) => readOpenSemester(tx, scope), { readOnly: true });
        return settle(scope.id, data.auctionId, { force: true, actorUid: actor.uid, actorRole: actor.role });
      }
      case 'listBidders': return listBidders(request, scope);
      case 'saveOptionGroups': return saveOptionGroups(request, scope, actor);
      default: invalid();
    }
    return null;
  };

  // 한 품목은 학생당 1개만. 다른 경매의 낙찰권·예약·주문에 같은 품목이 있으면 거절한다.
  const assertItemAvailable = async (tx, item) => {
    const held = await findHeldItem({
      rows: async (name, where) => (await tx.get(Object.entries(where)
        .reduce((query, [field, value]) => query.where(field, '==', value), db.collection(name)))).docs.map((doc) => doc.data()),
      docs: async (paths) => (await tx.getAll(...paths.map(ref))).map((snap) => snap.data() || {}),
    }, item);
    if (held) fail('failed-precondition', ITEM_LIMIT_MESSAGES[held], ITEM_LIMIT_REASON);
  };

  // ── 학생: 입찰 ────────────────────────────────────────────────────
  const placeBid = async (request, scope) => {
    const data = request.data;
    const uid = request.auth.uid;
    if (!keysOnly(data, ['_session', '_stockPin', 'year', 'semester', 'action', 'auctionId', 'amount', 'requestId'])
      || !identifier(data.auctionId) || !safe(data.amount, MIN_PRICE) || data.amount > MAX_PRICE) invalid();
    const key = requestKey(data.requestId);
    return db.runTransaction(async (tx) => {
      const nowMs = now();
      const { wallet: account, economy } = await wallet.read(tx, scope, uid);
      const auctionSnap = await tx.get(ref(`${AUCTIONS}/${data.auctionId}`));
      const auction = auctionSnap.data() || {};
      if (!auctionSnap.exists || auction.semesterId !== scope.id) fail('not-found', '경매를 찾지 못했습니다.', 'WIS_AUCTION_NOT_FOUND');
      assertAuctionShape(auction);
      const bidderId = bidderIdFor(data.auctionId, account.accountId);
      const bidderSnap = await tx.get(ref(`${BIDDERS}/${bidderId}`));
      const bidder = bidderSnap.data() || {};
      const view = () => ({ ...publicAuction(data.auctionId, auction, nowMs), bidderId, paddle: bidder.paddle || 0,
        myStatus: bidder.status || '', myAmount: bidder.amount || 0, balance: account.balance });
      if (bidderSnap.exists && bidder.lastRequestId === key) return { ...view(), duplicate: true };
      if (auction.status === 'RECRUITING')
        fail('failed-precondition', '선생님이 경매를 시작하면 입찰할 수 있어요.', 'WIS_AUCTION_NOT_STARTED');
      if (auction.status !== 'ACTIVE' || nowMs >= millis(auction.endAt))
        fail('failed-precondition', '마감된 경매입니다.', 'WIS_AUCTION_CLOSED');
      if (nowMs < millis(auction.startAt)) fail('failed-precondition', '아직 시작하지 않은 경매입니다.', 'WIS_AUCTION_NOT_STARTED');
      if (auction.participantsOnly === true && !bidderSnap.exists)
        fail('failed-precondition', '먼저 경매 참여를 눌러 주세요.', 'WIS_AUCTION_JOIN_REQUIRED');
      if (bidderSnap.exists && bidder.status === 'LEADING')
        fail('failed-precondition', '이미 낙찰권 안에 있습니다. 다른 입찰에 밀리면 다시 입찰할 수 있어요.', 'WIS_AUCTION_ALREADY_LEADING');
      const minimum = minimumBid(auction);
      if (data.amount < minimum)
        fail('failed-precondition', `지금은 ${minimum.toLocaleString('ko-KR')}위스부터 입찰할 수 있습니다.`, 'WIS_AUCTION_BID_TOO_LOW', { minimumBid: minimum });
      if (data.amount > account.balance)
        fail('failed-precondition', '위스 잔액이 부족합니다.', 'WIS_INSUFFICIENT_BALANCE', { balance: account.balance, required: data.amount });
      await assertItemAvailable(tx, { semesterId: scope.id, accountId: account.accountId,
        productId: auction.productId, auctionId: data.auctionId });
      const enrollmentSnap = await tx.get(ref(`semester_enrollments/${account.enrollmentId}`));
      const enrollment = enrollmentSnap.data() || {};
      const standing = [...auction.standing];
      const displaced = standing.length >= auction.quantity ? standing[standing.length - 1] : null;
      let displacedBidderSnap = null, displacedAccountSnap = null;
      if (displaced) {
        const leaders = await readLeaders(tx, data.auctionId, auction);
        displacedBidderSnap = leaders[leaders.length - 1].snap;
        if (leaders.some(({ bidder: leader }) => leader.accountId === account.accountId))
          fail('failed-precondition', '이미 낙찰권 안에 있습니다.', 'WIS_AUCTION_ALREADY_LEADING');
        displacedAccountSnap = await tx.get(ref(`semester_wis_accounts/${displacedBidderSnap.data().accountId}`));
      }
      // ── 쓰기 ──
      const timestamp = Timestamp.fromMillis(nowMs);
      const bidId = hashId('wisord', scope.id, account.accountId, auction.inventoryId, `auction:${data.auctionId}:${key}`);
      const poster = createPoster(tx, { semesterId: scope.id, economy, timestamp,
        commandId: `wisauc_bid_${hash(`${data.auctionId}\n${key}`).slice(0, 40)}`, receiptId: `${AUCTIONS}/${data.auctionId}` });
      poster.use(account);
      const debit = poster.post({ accountId: account.accountId, type: 'ORDER_DEBIT', delta: -data.amount, sourceId: bidId,
        reason: `경매 입찰 보증금: ${auction.productName}`, actorUid: uid, actorRole: 'student', extra: { auctionId: data.auctionId } });
      if (displaced) {
        const previous = displacedBidderSnap.data();
        poster.use(ledgerAccount(displacedAccountSnap, scope.id));
        poster.post({ accountId: previous.accountId, type: 'ORDER_REFUND', delta: previous.amount, sourceId: previous.bidId,
          reason: `경매 상회 입찰 환불: ${auction.productName}`, actorUid: SYSTEM_ACTOR, actorRole: 'system',
          extra: { auctionId: data.auctionId } });
        tx.set(displacedBidderSnap.ref, { status: 'OUTBID', amount: 0, bidId: '', debitLedgerEntryId: '',
          outbidAt: timestamp, outbidCount: Number(previous.outbidCount || 0) + 1, updatedAt: timestamp }, { merge: true });
        standing.pop();
      }
      poster.flush(uid);
      // 참여 신청(JOINED)한 학생은 참여할 때 패들을 받았고, 첫 입찰에서 입찰자 수에 들어간다.
      const firstBid = !bidderSnap.exists || !safe(bidder.bids, 1);
      const paddle = safe(bidder.paddle, 1) ? bidder.paddle : paddleFor(auction, auction.bidderCount);
      const entry = { paddle, amount: data.amount, at: timestamp };
      const insertAt = standing.findIndex((row) => row.amount < data.amount);
      standing.splice(insertAt < 0 ? standing.length : insertAt, 0, entry);
      const endMs = millis(auction.endAt), maxEndMs = millis(auction.maxEndAt);
      const extendedEndMs = endMs - nowMs < SOFT_CLOSE_MS ? Math.min(nowMs + SOFT_CLOSE_MS, maxEndMs) : endMs;
      const extended = extendedEndMs > endMs;
      const nextAuction = {
        standing, bidCount: auction.bidCount + 1, bidderCount: auction.bidderCount + (firstBid ? 1 : 0),
        recentBids: [{ paddle, amount: data.amount, at: timestamp, ...(extended ? { extended: true } : {}),
          ...(displaced ? { outbidPaddle: displaced.paddle } : {}) }, ...auction.recentBids].slice(0, RECENT_BIDS),
        ...(extended ? { endAt: Timestamp.fromMillis(extendedEndMs), pendingSettlementAt: Timestamp.fromMillis(extendedEndMs),
          extensionCount: Number(auction.extensionCount || 0) + 1 } : {}),
        lastBidAt: timestamp, revision: auction.revision + 1, updatedAt: timestamp,
      };
      tx.set(auctionSnap.ref, nextAuction, { merge: true });
      const snap = enrollment.snapshot || {};
      tx.set(bidderSnap.ref, {
        schemaVersion: SCHEMA, bidderId, auctionId: data.auctionId, semesterId: scope.id, studentUid: uid,
        accountId: account.accountId, paddle, status: 'LEADING', amount: data.amount, bidId,
        debitLedgerEntryId: debit.ledgerEntryId, lastRequestId: key, bids: Number(bidder.bids || 0) + 1,
        lastBidAt: timestamp, productName: auction.productName,
        studentName: text(String(enrollment.displayName || enrollment.studentName || snap.displayName || account.displayName || '학생'), 40),
        grade: String(snap.grade || enrollment.grade || account.grade || ''),
        class: String(snap.classNumber || enrollment.classNumber || account.classNumber || ''),
        number: String(enrollment.studentNumber || snap.studentNumber || account.studentNumber || ''),
        enrollmentId: account.enrollmentId, classId: account.classId,
        ...(!bidderSnap.exists ? { createdAt: timestamp, outbidCount: 0 } : {}), updatedAt: timestamp,
      }, { merge: true });
      const merged = { ...auction, ...nextAuction };
      return { ...publicAuction(data.auctionId, merged, nowMs), bidderId, paddle, myStatus: 'LEADING', myAmount: data.amount,
        balance: debit.balance, extended, outbidPaddle: displaced ? displaced.paddle : 0, duplicate: false };
    });
  };

  // ── 학생: 예약 상품 예약(정가를 보증금으로 묶고 재고는 그대로 둔다) ──
  const reserveProduct = async (request, scope) => {
    const data = request.data;
    const uid = request.auth.uid;
    if (!keysOnly(data, ['_session', '_stockPin', 'year', 'semester', 'action', 'inventoryId', 'requestId']) || !identifier(data.inventoryId)) invalid();
    const key = requestKey(data.requestId);
    return db.runTransaction(async (tx) => {
      const nowMs = now();
      const { wallet: account, economy } = await wallet.read(tx, scope, uid);
      const reservationId = reservationIdFor(scope.id, data.inventoryId, account.accountId);
      const ownSnap = await tx.get(ref(`${RESERVATIONS}/${reservationId}`));
      const own = ownSnap.data() || {};
      if (own.lastRequestId === key)
        return { reservationId, status: own.status || '', auctionId: own.auctionId || '', balance: account.balance, duplicate: true };
      if (own.status === 'ACTIVE') fail('failed-precondition', '이미 예약한 상품이에요.', 'WIS_RESERVATION_EXISTS');
      const ctx = await readRecruitContext(tx, scope, data.inventoryId, { extras: false });
      const { inventory, product } = ctx;
      if (!RESERVED_PRODUCT.test(String(product.name || inventory.productName || '')))
        fail('failed-precondition', '예약 상품이 아닙니다.', 'WIS_RESERVATION_NOT_ALLOWED');
      const running = ctx.productRunning.docs[0];
      if (running)
        fail('failed-precondition', '경매로 넘어간 상품이에요. 경매장에서 참여해 주세요.', 'WIS_RESERVATION_MOVED', { auctionId: running.id });
      if (inventory.active !== true || product.active === false)
        fail('failed-precondition', '지금은 예약할 수 없는 상품이에요.', 'WIS_PRODUCT_INACTIVE');
      if (inventory.available < 1) fail('failed-precondition', '남은 수량이 없어요.', 'WIS_INSUFFICIENT_STOCK');
      const price = inventory.price;
      if (!safe(price, 1) || price > MAX_PRICE) fail('failed-precondition', '상품 가격을 확인하지 못했습니다.', 'WIS_PRODUCT_INVALID');
      if (account.balance < price)
        fail('failed-precondition', '위스 잔액이 부족합니다.', 'WIS_INSUFFICIENT_BALANCE', { balance: account.balance, required: price });
      await assertItemAvailable(tx, { semesterId: scope.id, accountId: account.accountId, productId: inventory.productId });
      const enrollment = (await tx.get(ref(`semester_enrollments/${account.enrollmentId}`))).data() || {};
      const count = ctx.holders.length + 1;
      if (count > RESERVATION_LIMIT) await readRecruitExtras(tx, scope, ctx);
      // ── 쓰기 ──
      const timestamp = Timestamp.fromMillis(nowMs);
      const productName = text(product.name || inventory.productName || '상품', 80);
      const base = { schemaVersion: SCHEMA, reservationId, semesterId: scope.id, inventoryId: data.inventoryId,
        productId: inventory.productId, productName, studentUid: uid, accountId: account.accountId, lastRequestId: key,
        ...identityOf(enrollment, account), ...(ownSnap.exists ? {} : { createdAt: timestamp }), reservedAt: timestamp, updatedAt: timestamp };
      if (count > RESERVATION_LIMIT) {
        const auctionId = hashId('wisauc', scope.id, data.inventoryId, `reservations:${key}`);
        tx.set(ownSnap.ref, { ...base, status: 'MOVED_TO_AUCTION', auctionId, amount: 0, sourceId: '', debitLedgerEntryId: '' }, { merge: true });
        writeRecruit(tx, ctx, { scope, economy, actor: { uid: SYSTEM_ACTOR, role: 'system' }, auctionId,
          quantity: Math.min(MAX_QUANTITY, inventory.available), startPrice: Math.max(MIN_PRICE, price), stopSale: true,
          note: '', nowMs, reserverUid: uid });
        return { reservationId, status: 'MOVED_TO_AUCTION', auctionId, reservationCount: count, balance: account.balance, duplicate: false };
      }
      const sourceId = hashId('wisord', scope.id, account.accountId, data.inventoryId, `reserve:${key}`);
      const poster = createPoster(tx, { semesterId: scope.id, economy, timestamp,
        commandId: `wisrsv_${hash(`${reservationId}\n${key}`).slice(0, 40)}`, receiptId: `${RESERVATIONS}/${reservationId}` });
      poster.use(account);
      const debit = poster.post({ accountId: account.accountId, type: 'ORDER_DEBIT', delta: -price, sourceId,
        reason: `예약 보증금: ${productName}`, actorUid: uid, actorRole: 'student', extra: { reservationId } });
      poster.flush(uid);
      tx.set(ownSnap.ref, { ...base, status: 'ACTIVE', auctionId: '', amount: price, sourceId,
        debitLedgerEntryId: debit.ledgerEntryId }, { merge: true });
      tx.set(ctx.boardSnap.ref, { schemaVersion: SCHEMA, semesterId: scope.id, inventoryId: data.inventoryId,
        productId: inventory.productId, status: 'OPEN', auctionId: '', count, updatedAt: timestamp }, { merge: true });
      return { reservationId, status: 'ACTIVE', auctionId: '', reservationCount: count, balance: debit.balance, duplicate: false };
    });
  };

  // ── 학생: 예약 취소(보증금 환불) ─────────────────────────────────
  const cancelReservation = async (request, scope) => {
    const data = request.data;
    const uid = request.auth.uid;
    if (!keysOnly(data, ['_session', '_stockPin', 'year', 'semester', 'action', 'inventoryId']) || !identifier(data.inventoryId)) invalid();
    return db.runTransaction(async (tx) => {
      const nowMs = now();
      const { wallet: account, economy } = await wallet.read(tx, scope, uid);
      const reservationId = reservationIdFor(scope.id, data.inventoryId, account.accountId);
      const ownSnap = await tx.get(ref(`${RESERVATIONS}/${reservationId}`));
      const own = ownSnap.data() || {};
      if (own.status !== 'ACTIVE') return { reservationId, status: own.status || 'NONE', changed: false, balance: account.balance };
      if (own.accountId !== account.accountId || own.semesterId !== scope.id || !safe(own.amount, 1) || !identifier(own.sourceId || ''))
        fail('failed-precondition', '예약 기록을 확인하지 못했습니다.', 'WIS_RESERVATION_INVALID');
      const boardSnap = await tx.get(ref(`${BOARDS}/${data.inventoryId}`));
      const holders = await tx.get(db.collection(RESERVATIONS).where('inventoryId', '==', data.inventoryId).where('status', '==', 'ACTIVE'));
      const timestamp = Timestamp.fromMillis(nowMs);
      const poster = createPoster(tx, { semesterId: scope.id, economy, timestamp,
        commandId: `wisrsv_cancel_${hash(`${reservationId}\n${own.sourceId}`).slice(0, 40)}`, receiptId: `${RESERVATIONS}/${reservationId}` });
      poster.use(account);
      const refund = poster.post({ accountId: account.accountId, type: 'ORDER_REFUND', delta: own.amount, sourceId: own.sourceId,
        reason: `예약 취소 환불: ${own.productName || '상품'}`, actorUid: uid, actorRole: 'student', extra: { reservationId } });
      poster.flush(uid);
      tx.set(ownSnap.ref, { status: 'CANCELLED', amount: 0, cancelledAt: timestamp, updatedAt: timestamp }, { merge: true });
      tx.set(boardSnap.ref, { schemaVersion: SCHEMA, semesterId: scope.id, inventoryId: data.inventoryId,
        productId: own.productId || '', count: Math.max(0, holders.size - 1), updatedAt: timestamp }, { merge: true });
      return { reservationId, status: 'CANCELLED', changed: true, balance: refund.balance };
    });
  };

  // ── 학생: 경매 참여 신청(모집 중이거나 진행 중일 때) ──────────────
  const joinAuction = async (request, scope) => {
    const data = request.data;
    const uid = request.auth.uid;
    if (!keysOnly(data, ['_session', '_stockPin', 'year', 'semester', 'action', 'auctionId']) || !identifier(data.auctionId)) invalid();
    return db.runTransaction(async (tx) => {
      const nowMs = now();
      const { wallet: account } = await wallet.read(tx, scope, uid);
      const auctionSnap = await tx.get(ref(`${AUCTIONS}/${data.auctionId}`));
      const auction = auctionSnap.data() || {};
      if (!auctionSnap.exists || auction.semesterId !== scope.id) fail('not-found', '경매를 찾지 못했습니다.', 'WIS_AUCTION_NOT_FOUND');
      assertAuctionShape(auction);
      const bidderId = bidderIdFor(data.auctionId, account.accountId);
      const bidderSnap = await tx.get(ref(`${BIDDERS}/${bidderId}`));
      if (bidderSnap.exists)
        return { auctionId: data.auctionId, joined: true, paddle: bidderSnap.data().paddle || 0, duplicate: true };
      if (auction.status !== 'RECRUITING' && !(auction.status === 'ACTIVE' && nowMs < millis(auction.endAt)))
        fail('failed-precondition', '마감된 경매입니다.', 'WIS_AUCTION_CLOSED');
      if (auction.participantsOnly !== true) return { auctionId: data.auctionId, joined: true, paddle: 0, duplicate: false };
      const enrollment = (await tx.get(ref(`semester_enrollments/${account.enrollmentId}`))).data() || {};
      const timestamp = Timestamp.fromMillis(nowMs);
      const seq = safe(auction.participantCount) ? auction.participantCount : 0;
      const paddle = paddleFor(auction, seq);
      tx.set(bidderSnap.ref, {
        schemaVersion: SCHEMA, bidderId, auctionId: data.auctionId, semesterId: scope.id, studentUid: uid,
        accountId: account.accountId, paddle, status: 'JOINED', amount: 0, bidId: '', debitLedgerEntryId: '',
        bids: 0, outbidCount: 0, productName: auction.productName, ...identityOf(enrollment, account),
        joinedAt: timestamp, createdAt: timestamp, updatedAt: timestamp,
      });
      // 참여는 교사의 시작·취소와 겹쳐도 되므로 revision은 올리지 않는다.
      tx.set(auctionSnap.ref, { participantCount: seq + 1, updatedAt: timestamp }, { merge: true });
      return { auctionId: data.auctionId, joined: true, paddle, duplicate: false };
    });
  };

  // ── 알림 작업: 모집 초대(예약자 + 시작가 이상 보유 학생), 시작 안내(참여자) ──
  const processAuctionNotice = async (noticeId, notice) => {
    const skipped = (reason) => ({ status: 'skipped', reason });
    if (!notice || notice.status === 'DONE' || !['INVITE', 'START'].includes(notice.kind) || !identifier(notice.auctionId || '')
      || !/^\d{4}-[12]$/.test(notice.semesterId || '')) return skipped('invalid_notice');
    if (!prepareNotification || !deliverNotification) return skipped('no_notifier');
    const noticeRef = ref(`${NOTICES}/${noticeId}`);
    const finish = (extra) => noticeRef.set({ status: 'DONE', doneAt: Timestamp.fromMillis(now()), ...extra }, { merge: true });
    const auctionSnap = await ref(`${AUCTIONS}/${notice.auctionId}`).get();
    const auction = auctionSnap.data() || {};
    if (!auctionSnap.exists || auction.semesterId !== notice.semesterId) {
      await finish({ recipientCount: 0, skippedReason: 'auction_missing' });
      return skipped('auction_missing');
    }
    const [year, semester] = notice.semesterId.split('-');
    const productName = text(auction.productName || '', 80) || '상품';
    const validUid = (uid) => typeof uid === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(uid);
    let event, groups;
    if (notice.kind === 'INVITE') {
      if (!OPEN_STATUSES.includes(auction.status) || !safe(auction.startPrice, MIN_PRICE)) {
        await finish({ recipientCount: 0, skippedReason: 'auction_closed' });
        return skipped('auction_closed');
      }
      const reservers = new Set((Array.isArray(notice.reserverUids) ? notice.reserverUids : []).filter(validUid));
      const refunded = new Set((Array.isArray(notice.refundedUids) ? notice.refundedUids : []).filter(validUid));
      const eligible = await db.collection('semester_wis_accounts').where('semesterId', '==', notice.semesterId)
        .where('balance', '>=', auction.startPrice).select('studentUid', 'status', 'readOnly').get();
      const others = [...new Set(eligible.docs.map((doc) => doc.data())
        .filter((account) => account.status === 'ACTIVE' && account.readOnly !== true && validUid(account.studentUid)
          && !refunded.has(account.studentUid))
        .map((account) => account.studentUid))];
      // 보증금 없이 한도를 넘긴 예약자는 잔액과 관계없이 초대한다.
      reservers.forEach((uid) => { if (!refunded.has(uid) && !others.includes(uid)) others.push(uid); });
      const startPrice = auction.startPrice.toLocaleString('ko-KR');
      const values = (reservedNote) => ({ productName, startPrice, reservedNote });
      const body = (reservedNote) => `${productName} 경매에 참여할까요? 시작가는 ${startPrice}위스이고, 경매 시작은 선생님이 정해요.${reservedNote ? ` ${reservedNote}` : ''}`;
      const refundNote = '예약하며 맡긴 위스는 돌려드렸어요.';
      event = { type: 'wis_auction_invite', title: '위스 경매 참여 안내' };
      groups = [
        { uids: [...refunded], values: values(refundNote), body: body(refundNote) },
        { uids: others, values: values(''), body: body('') },
      ];
    } else {
      if (auction.status !== 'ACTIVE') {
        await finish({ recipientCount: 0, skippedReason: 'auction_not_active' });
        return skipped('auction_not_active');
      }
      const joined = await db.collection(BIDDERS).where('auctionId', '==', notice.auctionId).where('status', '==', 'JOINED')
        .select('studentUid').get();
      const endLabel = endLabelOf(millis(auction.endAt));
      event = { type: 'wis_auction_started', title: '위스 경매가 시작됐어요' };
      groups = [{ uids: [...new Set(joined.docs.map((doc) => doc.data().studentUid).filter(validUid))],
        values: { productName, endLabel }, body: `${productName} 경매가 시작됐어요. ${endLabel}까지 입찰할 수 있어요.` }];
    }
    let delivered = 0, failed = 0;
    for (const group of groups) {
      if (!group.uids.length) continue;
      const prepared = await prepareNotification(year, semester, { type: event.type, title: event.title, body: group.body,
        targetUrl: NOTICE_TARGET, entityType: 'wis_auction', entityId: notice.auctionId, actorUid: SYSTEM_ACTOR,
        priority: 'high', dedupeKey: `${event.type}:${notice.auctionId}`, templateValues: group.values });
      if (prepared?.skipped) continue;
      for (let index = 0; index < group.uids.length; index += 20) {
        const results = await Promise.allSettled(group.uids.slice(index, index + 20)
          .map((uid) => deliverNotification(year, semester, uid, prepared)));
        results.forEach((result) => {
          if (result.status === 'fulfilled') delivered += 1;
          else { failed += 1; console.error('wis auction notice delivery failed', noticeId, result.reason?.message || result.reason); }
        });
      }
    }
    // 실패가 있으면 다시 시도한다(이미 보낸 알림은 같은 알림 ID라 다시 쌓이지 않는다).
    // 작업이 생긴 지 NOTICE_RETRY_MS가 지나면 남은 실패를 기록만 하고 끝낸다.
    const createdMs = millis(notice.createdAt);
    if (failed && !(createdMs > 0 && now() - createdMs > NOTICE_RETRY_MS))
      throw new Error(`wis auction notice ${noticeId}: ${failed} deliveries failed`);
    await finish({ recipientCount: delivered, ...(failed ? { failedCount: failed } : {}) });
    return { status: 'done', delivered };
  };

  const bidWisAuction = async (request) => {
    await assertSession(request);
    const data = request.data || {};
    const scope = scopeOf(data);
    const actor = await westoryUserOf(db, request);
    if (['bid', 'reserve', 'cancelReservation', 'joinAuction'].includes(data.action)) {
      if (actor.role !== 'student') fail('permission-denied', '학생만 이용할 수 있습니다.', 'WIS_STUDENT_REQUIRED');
      // 위스를 맡기거나 돌려받는 학생 동작은 이 로그인에 묶인 위스 비밀번호 잠금 해제가 있어야 한다.
      await assertPin({ db, uid: request.auth.uid, authTime: request.auth?.token?.auth_time, token: data._stockPin, nowMs: now() });
    }
    if (data.action === 'bid') return placeBid(request, scope);
    if (data.action === 'reserve') return reserveProduct(request, scope);
    if (data.action === 'cancelReservation') return cancelReservation(request, scope);
    if (data.action === 'joinAuction') return joinAuction(request, scope);
    if (data.action === 'settleDue') {
      // 마감 시각이 지난 경매만 정산한다. 화면을 보던 누구라도 앞당겨 정산을
      // 부를 수 있고, 아무도 보지 않으면 예약 작업이 마무리한다.
      if (!keysOnly(data, ['_session', 'year', 'semester', 'action', 'auctionId']) || !identifier(data.auctionId)) invalid();
      return settle(scope.id, data.auctionId, { force: false });
    }
    invalid();
    return null;
  };

  const settleDueAuctions = async () => {
    const due = await db.collection(AUCTIONS).where('pendingSettlementAt', '<=', Timestamp.fromMillis(now()))
      .limit(SETTLE_BATCH).get();
    for (const doc of due.docs) {
      try {
        await settle(doc.data().semesterId, doc.id, { force: false });
      } catch (error) {
        console.error('wis auction settlement failed', doc.id, error?.message || error);
      }
    }
  };

  return { manageWisShop, bidWisAuction, settleDueAuctions, settle, processAuctionNotice, bidIncrement, minimumBid };
}

module.exports = { createWisAuctionHandlers, bidIncrement, minimumBid };
