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
const { createHash, randomInt } = require('node:crypto');
const { Timestamp, FieldValue } = require('firebase-admin/firestore');
const { HttpsError } = require('firebase-functions/v2/https');
const { assertScoreWorkflowSession } = require('./scoreWorkflowGuard');
const { createStudentWisWallet } = require('./studentWisWallet');

const ADMIN_EMAIL = 'westoria28@gmail.com';
const AUCTIONS = 'semester_wis_auctions';
const BIDDERS = 'semester_wis_auction_bidders';
const LAYOUTS = 'semester_wis_shop_layouts';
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

const assertAuctionShape = (auction) => {
  if (auction.schemaVersion !== SCHEMA || !safe(auction.quantity, 1) || auction.quantity > MAX_QUANTITY
    || !safe(auction.startPrice, MIN_PRICE) || !safe(auction.revision, 1) || !Array.isArray(auction.standing)
    || auction.standing.length > auction.quantity || !Array.isArray(auction.recentBids)
    || !safe(auction.bidCount) || !safe(auction.bidderCount) || !safe(auction.paddleStep, 1) || !safe(auction.paddleSalt)
    || !millis(auction.startAt) || !millis(auction.endAt) || !millis(auction.maxEndAt))
    fail('failed-precondition', '경매 정보를 확인하지 못했습니다.', 'WIS_AUCTION_INVALID');
};

function createWisAuctionHandlers({ db, now = Date.now, assertSession = assertScoreWorkflowSession, notifyWinners = null }) {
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
    const flush = (actorUid) => {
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
      if (touched.size) tx.set(ref(`semester_wis_economies/${semesterId}`), { ledgerEntryCount, updatedAt: timestamp, updatedBy: actorUid }, { merge: true });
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
      const running = await tx.get(db.collection(AUCTIONS).where('semesterId', '==', scope.id).where('status', '==', 'ACTIVE'));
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
      if (auction.status !== 'ACTIVE') fail('failed-precondition', '이미 끝난 경매입니다.', 'WIS_AUCTION_CLOSED');
      const bidders = await readLeaders(tx, data.auctionId, auction);
      const accountSnaps = bidders.length ? await tx.getAll(...bidders.map(({ bidder }) => ref(`semester_wis_accounts/${bidder.accountId}`))) : [];
      const inventorySnap = await tx.get(ref(`semester_wis_inventory/${auction.inventoryId}`));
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
      tx.set(snapshot.ref, { status: 'CANCELLED', cancelReason: reason, cancelledAt: timestamp, cancelledByRole: actor.role,
        pendingSettlementAt: FieldValue.delete(), standing: [], revision: auction.revision + 1, updatedAt: timestamp }, { merge: true });
      return { auctionId: data.auctionId, status: 'CANCELLED', refunded: bidders.length };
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
      const [inventorySnap, economySnap] = await tx.getAll(ref(`semester_wis_inventory/${auction.inventoryId}`),
        ref(`semester_wis_economies/${scopeId}`));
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

  // ── 학생: 입찰 ────────────────────────────────────────────────────
  const placeBid = async (request, scope) => {
    const data = request.data;
    const uid = request.auth.uid;
    if (!keysOnly(data, ['_session', 'year', 'semester', 'action', 'auctionId', 'amount', 'requestId'])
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
      if (auction.status !== 'ACTIVE' || nowMs >= millis(auction.endAt))
        fail('failed-precondition', '마감된 경매입니다.', 'WIS_AUCTION_CLOSED');
      if (nowMs < millis(auction.startAt)) fail('failed-precondition', '아직 시작하지 않은 경매입니다.', 'WIS_AUCTION_NOT_STARTED');
      if (bidderSnap.exists && bidder.status === 'LEADING')
        fail('failed-precondition', '이미 낙찰권 안에 있습니다. 다른 입찰에 밀리면 다시 입찰할 수 있어요.', 'WIS_AUCTION_ALREADY_LEADING');
      const minimum = minimumBid(auction);
      if (data.amount < minimum)
        fail('failed-precondition', `지금은 ${minimum.toLocaleString('ko-KR')}위스부터 입찰할 수 있습니다.`, 'WIS_AUCTION_BID_TOO_LOW', { minimumBid: minimum });
      if (data.amount > account.balance)
        fail('failed-precondition', '위스 잔액이 부족합니다.', 'WIS_INSUFFICIENT_BALANCE', { balance: account.balance, required: data.amount });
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
      const firstBid = !bidderSnap.exists;
      const paddle = firstBid ? paddleFor(auction, auction.bidderCount) : bidder.paddle;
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
        ...(firstBid ? { createdAt: timestamp, outbidCount: 0 } : {}), updatedAt: timestamp,
      }, { merge: true });
      const merged = { ...auction, ...nextAuction };
      return { ...publicAuction(data.auctionId, merged, nowMs), bidderId, paddle, myStatus: 'LEADING', myAmount: data.amount,
        balance: debit.balance, extended, outbidPaddle: displaced ? displaced.paddle : 0, duplicate: false };
    });
  };

  const bidWisAuction = async (request) => {
    await assertSession(request);
    const data = request.data || {};
    const scope = scopeOf(data);
    const actor = await westoryUserOf(db, request);
    if (data.action === 'bid') {
      if (actor.role !== 'student') fail('permission-denied', '학생만 입찰할 수 있습니다.', 'WIS_STUDENT_REQUIRED');
      return placeBid(request, scope);
    }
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

  return { manageWisShop, bidWisAuction, settleDueAuctions, settle, bidIncrement, minimumBid };
}

module.exports = { createWisAuctionHandlers, bidIncrement, minimumBid };
