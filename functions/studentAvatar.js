const { createHash, randomUUID } = require('node:crypto');
const { Timestamp } = require('firebase-admin/firestore');
const { HttpsError } = require('firebase-functions/v2/https');
const sharp = require('sharp');
const { assertScoreWorkflowSession } = require('./scoreWorkflowGuard');
const { readStudentMenuAccess, assertStudentMenuVisible } = require('./studentMenuVisibility');
const { assertWisStockPinUnlocked } = require('./wisStockPin');
const { createStudentWisWallet } = require('./studentWisWallet');
const { catalog, items, PURCHASE_TIER_CODES, defaultLook, validateLook, validateWearableLook, restoreStoredLook, lookHash, avatarEffectsRecord } = require('./studentAvatarCatalog');
const { readAvatarPricing, assertAvatarIdentity, readAvatarTeacher, ownedLookIds, canUsePricedLook } = require('./avatarCatalogPricing');
const { resolveRankPolicy, getCurrentTierCodeForEarnedTotal, getProfileEmojiEntryById, DEFAULT_PROFILE_EMOJI_ID } = require('./studentProfileEmojiPolicy');

const hash = value => createHash('sha256').update(value).digest('hex');
const safe = (value, min = 0) => Number.isSafeInteger(value) && value >= min;
const fail = (code, message, reason, extra = {}) => { throw new HttpsError(code, message, { reason, ...extra }); };
const invalid = () => fail('invalid-argument', '아바타 선택 내용을 확인해 주세요.', 'AVATAR_INPUT_INVALID');
const keysOnly = (value, allowed) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).every(key => allowed.includes(key));
const scopeOf = data => {
  if (!/^\d{4}$/.test(data.year || '') || !/^[12]$/.test(data.semester || '')) invalid();
  return { year: String(data.year), semester: String(data.semester) };
};
const requestKey = value => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(value)) invalid();
  return hash(`avatar-catalog-${catalog.version}\n${value}`);
};
const publicState = state => {
  const look = restoreStoredLook(state.look);
  return {
    schemaVersion: 1, catalogVersion: catalog.version, look,
    revision: state.revision, lookHash: lookHash(look),
    ...(state.thumbnailUrl && lookHash(look) === lookHash(state.look) ? { thumbnailUrl: state.thumbnailUrl } : {}),
  };
};
const privateState = state => {
  const current = publicState(state);
  return { ...current, ownedItemIds: [...state.ownedItemIds],
    ...(state.requiresThumbnailRefresh || current.lookHash !== lookHash(state.look) ? { requiresThumbnailRefresh: true } : {}) };
};
const walletState = account => Object.fromEntries(['semesterId', 'accountId', 'balance', 'earnedTotal', 'rankEarnedTotal', 'spentTotal', 'adjustedTotal', 'revision'].map(key => [key, account[key]]));

// The new shop has its own visibility key; wardrobe reads and saves keep their
// existing gate. Older settings need one menu read until the next atomic menu save.
const readAvatarShopAccess = async (tx, db) => {
  const config = (await tx.get(db.doc('site_settings/config'))).data();
  assertStudentMenuVisible(config, ['mypage', 'avatar', 'avatar_shop']);
  if (config?.studentMenuVisibility && Object.hasOwn(config.studentMenuVisibility, 'avatar_shop')) return;
  const menu = (await tx.get(db.doc('site_settings/menu_config'))).data();
  if (!Array.isArray(menu?.student)) return;
  const parse = value => {
    const [raw = '', query = ''] = String(value || '').trim().split('?');
    const path = (raw.startsWith('/') ? raw : `/${raw}`).replace(/\/{2,}/g, '/').replace(/\/+$/, '');
    return { path, params: new URLSearchParams(query) };
  };
  const shopTarget = value => {
    const { path, params } = parse(value);
    return path === '/student/points' && params.get('tab') === 'shop'
      && (!params.has('shop') || params.get('shop') === 'avatar');
  };
  const hidden = menu.student.some(item => {
    if (!item || typeof item !== 'object') return false;
    const children = Array.isArray(item.children) ? item.children : [];
    return (item.hidden === true && (parse(item.url).path === '/student/points'
      || children.some(child => shopTarget(child?.url))))
      || children.some(child => child?.hidden === true && shopTarget(child.url));
  });
  if (hidden) fail('permission-denied', '지금은 이 메뉴를 이용할 수 없습니다.', 'STUDENT_MENU_HIDDEN');
};

async function encodeThumbnail(input) {
  if (typeof input !== 'string' || input.length > 175000) invalid();
  const match = /^data:image\/(webp|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input);
  if (!match) invalid();
  const format = match[1], bytes = Buffer.from(match[2], 'base64');
  if (bytes.length < 20 || bytes.length > 128 * 1024
    || (format === 'webp' && (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP'))
    || (format === 'png' && bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')) invalid();
  if (format === 'png') {
    // Some decoders expose only APNG's first frame. Reject its animation chunk
    // explicitly rather than depending on decoder support for page metadata.
    for (let offset = 8; offset < bytes.length;) {
      if (offset + 12 > bytes.length) invalid();
      const length = bytes.readUInt32BE(offset);
      if (length > bytes.length - offset - 12 || bytes.toString('ascii', offset + 4, offset + 8) === 'acTL') invalid();
      offset += length + 12;
    }
  }
  try {
    const meta = await sharp(bytes, { limitInputPixels: 512 * 512, animated: true }).metadata();
    if (meta.format !== format || !meta.width || !meta.height || meta.width > 512 || meta.height > 512 || (meta.pages || 1) !== 1) invalid();
    const result = await sharp(bytes, { limitInputPixels: 512 * 512 }).rotate()
      .resize({ width: 384, height: 512, fit: 'inside', withoutEnlargement: true, kernel: 'nearest' })
      .webp({ lossless: true, effort: 4 }).toBuffer();
    if (result.length <= 64 * 1024) return result;
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    invalid();
  }
  invalid();
}

const createStudentAvatarHandlers = ({ db, bucket, assertSession = assertScoreWorkflowSession, now = () => Date.now(), audience = 'student', loadPolicy,
  assertPin = assertWisStockPinUnlocked }) => {
  if (!['student', 'teacher'].includes(audience)) throw new Error('Invalid avatar audience');
  const teacher = audience === 'teacher';
  const collection = teacher ? 'teacher_avatars' : 'student_avatars';
  const deletionCollection = teacher ? 'teacher_avatar_deletions' : 'student_avatar_deletions';
  const thumbnailFolder = teacher ? 'teacher_avatar_thumbnails' : 'student_avatar_thumbnails';
  const ownerField = teacher ? 'teacherUid' : 'studentUid';
  // Match the existing semester point-policy source. No legacy wallet or client
  // supplied rank may grant a purchase; this read joins the purchase transaction.
  const readPurchaseAccess = async (tx, scope, wallet) => {
    const policy = loadPolicy ? await loadPolicy(tx, scope.year, scope.semester)
      : (await tx.getAll(db.doc(`years/${scope.year}/semesters/${scope.semester}/point_policies/current`), { fieldMask: ['rankPolicy.tiers'] }))[0].data();
    const rankPolicy = resolveRankPolicy(policy?.rankPolicy);
    const purchaseTierCode = getCurrentTierCodeForEarnedTotal(wallet.earnedTotal, rankPolicy);
    const currentIndex = rankPolicy.tiers.findIndex(tier => tier.code === purchaseTierCode);
    const reachedCodes = new Set(rankPolicy.tiers.slice(0, currentIndex + 1).map(tier => tier.code));
    // Codes are stable identities, not numeric ranks: the policy permits extra
    // tiers, removal and reordered thresholds. Missing requirements stay locked;
    // tier_1 remains the unrestricted legacy baseline even if removed or moved.
    const allowedPurchaseTiers = PURCHASE_TIER_CODES.filter(code => code === 'tier_1' || reachedCodes.has(code));
    return { purchaseTierCode, allowedPurchaseTiers };
  };
  const exposeState = state => privateState(teacher ? { ...state, ownedItemIds: [...items.keys()] } : state);
  const canonicalWallet = createStudentWisWallet({ db, actorUid: 'system:student-avatar', validateStudentProfile: profile => {
    if (profile.weplayDeletionPending) fail('permission-denied', '승인된 학생 계정에서 사용할 수 있습니다.', 'AVATAR_STUDENT_REQUIRED');
  } });
  const authenticate = request => assertAvatarIdentity(request, assertSession);
  const readStudent = async (tx, uid, authIdentity) => {
    if (teacher) {
      const profile = await readAvatarTeacher(tx, db, authIdentity);
      if ((await tx.get(db.doc(`${deletionCollection}/${uid}`))).exists) {
        fail('failed-precondition', '계정 정리 중입니다. 잠시 후 다시 시도해 주세요.', 'AVATAR_DELETION_PENDING');
      }
      return profile;
    }
    const [user, identity, deletion] = await tx.getAll(db.doc(`users/${uid}`), db.doc(`student_identities/${uid}`), db.doc(`student_avatar_deletions/${uid}`));
    if (deletion.exists) fail('failed-precondition', '계정 정리 중입니다. 잠시 후 다시 시도해 주세요.', 'AVATAR_DELETION_PENDING');
    const profile = user.data() || {}, actor = identity.data() || {};
    if (!user.exists || profile.role !== 'student' || profile.deletedAt || profile.isDeleted || profile.weplayDeletionPending
      || (profile.registrationApprovalStatus && profile.registrationApprovalStatus !== 'APPROVED')
      || !identity.exists || actor.studentUid !== uid || (actor.accountStatus && actor.accountStatus !== 'ACTIVE')) {
      fail('permission-denied', '승인된 학생 계정에서 사용할 수 있습니다.', 'AVATAR_STUDENT_REQUIRED');
    }
    return profile;
  };
  const readState = async (tx, uid) => {
    const doc = await tx.get(db.doc(`${collection}/${uid}`));
    if (!doc.exists) return { [ownerField]: uid, revision: 0, ownedItemIds: [], look: defaultLook() };
    const value = doc.data();
    if (value[ownerField] !== uid || value.schemaVersion !== 1 || !safe(value.revision, 1)) {
      fail('failed-precondition', '아바타 보관함을 확인하지 못했습니다.', 'AVATAR_STATE_INVALID');
    }
    if (value.catalogVersion === undefined || value.catalogVersion === 1) {
      // Disconnect every retired choice and image without a write on page load.
      // The revision remains a CAS boundary until the explicit reset/save commits.
      return { [ownerField]: uid, revision: value.revision, ownedItemIds: [], look: defaultLook() };
    }
    if (value.catalogVersion !== catalog.version
      || !Array.isArray(value.ownedItemIds) || value.ownedItemIds.length > 500
      || value.ownedItemIds.some(id => typeof id !== 'string' || !items.has(id))
      || new Set(value.ownedItemIds).size !== value.ownedItemIds.length
      || !restoreStoredLook(value.look) || value.lookHash !== lookHash(value.look)) {
      fail('failed-precondition', '아바타 보관함을 확인하지 못했습니다.', 'AVATAR_STATE_INVALID');
    }
    // Items legitimately saved while free remain owned after a price increase.
    // Validate the stored shape independently of today's catalog prices.
    const savedItems = value.lastSavedAtMs && value.thumbnailPath ? ownedLookIds(value.look) : [];
    return { ...value, ownedItemIds: [...new Set([...value.ownedItemIds, ...savedItems])] };
  };
  const readReceipt = async (tx, ref, uid, digest) => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists) return null;
    const receipt = snapshot.data();
    if (receipt[ownerField] !== uid || receipt.catalogVersion !== catalog.version || receipt.payloadHash !== digest) {
      fail('already-exists', '이 요청 번호는 다른 선택에 사용되었습니다. 다시 시도해 주세요.', 'AVATAR_REQUEST_REUSED');
    }
    return { ...receipt.result, duplicate: true };
  };
  const writeState = (tx, uid, state, timestamp) => {
    const data = { ...state, schemaVersion: 1, catalogVersion: catalog.version, [ownerField]: uid, lookHash: lookHash(state.look), updatedAt: timestamp };
    tx.set(db.doc(`${collection}/${uid}`), data);
    // Games read these effects from the profile they already load, so a match
    // costs no extra read. Only this server write sets them; rules keep the
    // field out of every client write, and a stale record never matches the look.
    // Each field is replaced whole: a deep merge would keep an accessory,
    // background, pet or effect taken off since, and a copy that no longer
    // matches its look hash is hidden from every ranking.
    const avatar = publicState(data), profile = { avatar, avatarEffects: avatarEffectsRecord(avatar.look), updatedAt: timestamp };
    tx.set(db.doc(`users/${uid}`), profile, { mergeFields: Object.keys(profile) });
  };
  const writeReceipt = (tx, ref, uid, digest, result, timestamp) => tx.create(ref, {
    schemaVersion: 1, catalogVersion: catalog.version, [ownerField]: uid, payloadHash: digest, result, createdAt: timestamp,
  });

  const getStudentAvatar = async request => {
    const identity = await authenticate(request), uid = identity.uid, data = request.data || {};
    if (!keysOnly(data, ['_session', 'year', 'semester'])) invalid();
    if (data.year !== undefined || data.semester !== undefined) scopeOf(data);
    return db.runTransaction(async tx => { await readStudent(tx, uid, identity); return exposeState(await readState(tx, uid)); }, { readOnly: true });
  };

  const getAvatarStudioState = async request => {
    const identity = await authenticate(request), uid = identity.uid, data = request.data || {};
    if (teacher || !keysOnly(data, ['_session', 'year', 'semester'])) invalid();
    const scope = scopeOf(data);
    return db.runTransaction(async tx => {
      await readStudentMenuAccess(tx, db, ['mypage', 'avatar']);
      // Wallet validation already reads the student profile and identity. Avoid
      // a second copy of those reads on this combined studio load.
      const { wallet } = await canonicalWallet.read(tx, scope, uid);
      if ((await tx.get(db.doc(`${deletionCollection}/${uid}`))).exists) fail('failed-precondition', '계정 정리 중입니다.', 'AVATAR_DELETION_PENDING');
      const [state, pricing, purchaseAccess] = await Promise.all([readState(tx, uid), readAvatarPricing(tx, db), readPurchaseAccess(tx, scope, wallet)]);
      return { avatar: exposeState(state), balance: wallet.balance, wallet: walletState(wallet), pricing, ...purchaseAccess };
    }, { readOnly: true });
  };

  const getTeacherMyPage = async request => {
    const identity = await authenticate(request), uid = identity.uid, data = request.data || {};
    if (!teacher || !keysOnly(data, ['_session', 'year', 'semester'])) invalid();
    const scope = scopeOf(data);
    return db.runTransaction(async tx => {
      const profile = await readStudent(tx, uid, identity);
      const [state, policy, pricing] = await Promise.all([readState(tx, uid), loadPolicy(tx, scope.year, scope.semester), readAvatarPricing(tx, db)]);
      const emojiRegistry = resolveRankPolicy(policy?.rankPolicy).emojiRegistry.filter(entry => entry.enabled !== false);
      const selected = emojiRegistry.find(entry => entry.id === profile.profileEmojiId)
        || emojiRegistry.find(entry => entry.emoji === profile.profileIcon)
        || emojiRegistry.find(entry => entry.id === DEFAULT_PROFILE_EMOJI_ID) || emojiRegistry[0];
      return { avatar: exposeState(state), pricing, allAvailable: true, emojiRegistry,
        profileEmojiId: selected?.id || '', profileIcon: selected?.emoji || '😀' };
    }, { readOnly: true });
  };

  const updateTeacherProfileIcon = async request => {
    const identity = await authenticate(request), uid = identity.uid, data = request.data || {};
    if (!teacher || !keysOnly(data, ['_session', 'year', 'semester', 'emojiId']) || typeof data.emojiId !== 'string' || data.emojiId.length > 100) invalid();
    const scope = scopeOf(data);
    return db.runTransaction(async tx => {
      const profile = await readStudent(tx, uid, identity);
      const policy = await loadPolicy(tx, scope.year, scope.semester);
      const entry = getProfileEmojiEntryById(data.emojiId, resolveRankPolicy(policy?.rankPolicy).emojiRegistry);
      if (!entry || entry.enabled === false) fail('invalid-argument', '선택할 수 없는 이모지입니다.', 'AVATAR_EMOJI_INVALID');
      if (profile.profileEmojiId !== entry.id || profile.profileIcon !== entry.emoji) {
        tx.set(db.doc(`users/${uid}`), { profileEmojiId: entry.id, profileIcon: entry.emoji, updatedAt: Timestamp.fromMillis(now()) }, { merge: true });
      }
      return { emojiId: entry.id, profileIcon: entry.emoji };
    });
  };

  const purchaseStudentAvatarItem = async request => {
    const identity = await authenticate(request), uid = identity.uid, data = request.data || {};
    if (teacher || !keysOnly(data, ['_session', '_stockPin', 'year', 'semester', 'itemId', 'requestId', 'expectedPrice', 'expectedPricingRevision', 'expectedPricingPolicyVersion'])) invalid();
    const hasQuote = data.expectedPrice !== undefined || data.expectedPricingRevision !== undefined;
    if (hasQuote && (!safe(data.expectedPrice) || !safe(data.expectedPricingRevision))) invalid();
    const scope = scopeOf(data), key = requestKey(data.requestId), item = items.get(data.itemId);
    if (!item) invalid();
    const digest = hash(JSON.stringify(['purchase', uid, scope, item.id]));
    const receiptRef = db.doc(`${collection}/${uid}/requests/${key}`);
    // 위스를 쓰는 구매라 이 로그인에 묶인 위스 비밀번호 잠금 해제가 있어야 한다.
    await assertPin({ db, uid, authTime: request.auth?.token?.auth_time, token: data._stockPin, nowMs: now() });
    return db.runTransaction(async tx => {
      await readStudent(tx, uid, identity);
      await readAvatarShopAccess(tx, db);
      const previous = await readReceipt(tx, receiptRef, uid, digest);
      if (previous) return previous;
      const state = await readState(tx, uid);
      const pricing = await readAvatarPricing(tx, db), price = pricing.prices[item.id];
      const alreadyOwned = price === 0 || state.ownedItemIds.includes(item.id);
      if (!alreadyOwned && (data.expectedPricingPolicyVersion !== pricing.policyVersion
        || !hasQuote
        || (hasQuote && (data.expectedPrice !== price || data.expectedPricingRevision !== pricing.revision))
      )) {
        fail('failed-precondition', '아바타 가격이 변경되었습니다. 새 가격을 확인한 뒤 다시 구매해 주세요.', 'AVATAR_PRICE_CHANGED', { currentPrice: price, pricing });
      }
      const { wallet, economy } = await canonicalWallet.read(tx, scope, uid);
      const purchaseAccess = await readPurchaseAccess(tx, scope, wallet);
      if (!alreadyOwned && !purchaseAccess.allowedPurchaseTiers.includes(pricing.purchaseTiers[item.id])) {
        fail('permission-denied', '이 아이템을 구매할 수 있는 등급에 도달하지 않았습니다.', 'AVATAR_TIER_LOCKED',
          { ...purchaseAccess, minPurchaseTier: pricing.purchaseTiers[item.id], pricing });
      }
      const timestamp = Timestamp.fromMillis(now());
      const result = { itemId: item.id, charged: 0, alreadyOwned, duplicate: false, ledgerEntryId: null, wallet: walletState(wallet), avatar: exposeState(state), pricing, ...purchaseAccess };
      // No-charge probes must not grow a receipt collection. An earlier charged
      // receipt was already checked above and still replays exactly once.
      if (alreadyOwned) return result;
      if (!alreadyOwned) {
        if (wallet.balance < price) fail('failed-precondition', '위스 잔액이 부족합니다.', 'WIS_INSUFFICIENT_BALANCE', { balance: wallet.balance, required: price });
        if (![wallet.revision + 1, wallet.spentTotal + price, economy.revision + 1, economy.ledgerEntryCount + 1, state.revision + 1].every(value => safe(value, 1))) {
          fail('failed-precondition', '위스 계좌의 금액과 합계를 확인해 주세요.', 'WIS_ACCOUNT_TOTALS_INVALID');
        }
        const sourceId = `avatar:${hash(`${uid}\n${key}`)}`;
        const ledgerEntryId = `wisled_${hash([wallet.semesterId, wallet.accountId, 'ORDER_DEBIT', sourceId].join('\n'))}`;
        const ledger = {
          schemaVersion: 1, policyVersion: 'w7-v1', ledgerEntryId, semesterId: wallet.semesterId,
          accountId: wallet.accountId, studentUid: uid, type: 'ORDER_DEBIT', activityType: 'avatar_purchase',
          delta: -price, balanceBefore: wallet.balance, balanceAfter: wallet.balance - price,
          sourceId, reason: `아바타 구매: ${pricing.metadata[item.id].label}`, actorUid: uid, actorRole: 'student',
          commandId: `avatar_${key}`, receiptId: receiptRef.path, createdAt: timestamp,
          avatarItemId: item.id, catalogVersion: catalog.version, pricingRevision: pricing.revision,
        };
        const totals = { balance: wallet.balance - price, earnedTotal: wallet.earnedTotal,
          rankEarnedTotal: wallet.rankEarnedTotal, spentTotal: wallet.spentTotal + price, adjustedTotal: wallet.adjustedTotal };
        const nextWallet = { ...wallet, ...totals, revision: wallet.revision + 1 };
        const nextState = { ...state, revision: state.revision + 1, ownedItemIds: [...state.ownedItemIds, item.id].sort() };
        const common = { schemaVersion: 1, policyVersion: 'w7-v1', accountId: wallet.accountId,
          semesterId: wallet.semesterId, studentUid: uid, ledgerRevision: nextWallet.revision, updatedAt: timestamp };
        tx.create(db.doc(`semester_wis_ledger/${ledgerEntryId}`), ledger);
        tx.set(db.doc(`semester_wis_accounts/${wallet.accountId}`), { ...totals, revision: nextWallet.revision,
          recentLedgerEntries: [ledger, ...wallet.recentLedgerEntries].slice(0, 100), updatedAt: timestamp, updatedBy: uid }, { merge: true });
        tx.set(db.doc(`semester_wis_balances/${wallet.accountId}`), { ...common, ...totals }, { merge: true });
        tx.set(db.doc(`semester_wis_rankings/${wallet.accountId}`), { ...common, displayName: wallet.displayName || '',
          classId: wallet.classId, grade: String(wallet.grade || ''), classNumber: String(wallet.classNumber || ''),
          balance: totals.balance, rankEarnedTotal: totals.rankEarnedTotal }, { merge: true });
        tx.set(db.doc(`semester_wis_economies/${wallet.semesterId}`), { revision: economy.revision + 1,
          ledgerEntryCount: economy.ledgerEntryCount + 1, updatedAt: timestamp, updatedBy: uid }, { merge: true });
        writeState(tx, uid, nextState, timestamp);
        Object.assign(result, { charged: price, ledgerEntryId, wallet: walletState(nextWallet), avatar: exposeState(nextState) });
      }
      writeReceipt(tx, receiptRef, uid, digest, result, timestamp);
      return result;
    });
  };

  const saveStudentAvatar = async request => {
    const identity = await authenticate(request), uid = identity.uid, data = request.data || {};
    if (!keysOnly(data, ['_session', 'look', 'expectedRevision', 'requestId', 'thumbnailWebp']) || !safe(data.expectedRevision)) invalid();
    const look = validateLook(data.look), key = requestKey(data.requestId);
    if (!look) invalid();
    // Never accept a URL, SVG, HTML or client-chosen Storage path. Pixel truth is
    // profile-image trust; decode/re-encode cannot prove a screenshot depicts look.
    const bytes = await encodeThumbnail(data.thumbnailWebp), thumbnailHash = hash(bytes);
    const digest = hash(JSON.stringify(['save', uid, lookHash(look), data.expectedRevision, thumbnailHash]));
    const receiptRef = db.doc(`${collection}/${uid}/requests/${key}`);
    const validateSave = async tx => {
      await readStudent(tx, uid, identity);
      if (!teacher) await readStudentMenuAccess(tx, db, ['mypage', 'avatar']);
      const previous = await readReceipt(tx, receiptRef, uid, digest);
      if (previous) return { previous };
      const state = await readState(tx, uid);
      if (state.revision !== data.expectedRevision) fail('aborted', '다른 화면에서 아바타가 변경되었습니다. 보관함을 새로고침해 주세요.', 'AVATAR_REVISION_CONFLICT', { currentRevision: state.revision });
      const pricing = await readAvatarPricing(tx, db);
      if (!validateWearableLook(look, pricing.metadata)) {
        fail('permission-denied', '현재 아바타 성별에 맞지 않는 아이템이 있습니다. 아이템을 다시 선택해 주세요.', 'AVATAR_GENDER_MISMATCH', { pricing });
      }
      if (!teacher) {
        if (!canUsePricedLook(look, state.ownedItemIds, pricing)) {
          fail('permission-denied', '현재 가격표에서 구매하지 않은 아이템이 있습니다. 가격을 확인해 주세요.', 'AVATAR_ITEM_NOT_OWNED', { pricing });
        }
      }
      if (!safe(state.revision + 1, 1)) fail('failed-precondition', '아바타 보관함을 확인해 주세요.', 'AVATAR_STATE_INVALID');
      if (state.lastSavedAtMs && now() - state.lastSavedAtMs < 2000) fail('resource-exhausted', '잠시 후 다시 저장해 주세요.', 'AVATAR_SAVE_RATE_LIMIT');
      return { state };
    };
    const prepared = await db.runTransaction(validateSave, { readOnly: true });
    if (prepared.previous) return prepared.previous;
    const storageBucket = typeof bucket === 'function' ? bucket() : bucket;
    if (!storageBucket) fail('unavailable', '아바타 이미지를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', 'AVATAR_STORAGE_UNAVAILABLE');
    const objectPath = `${thumbnailFolder}/v2/${hash(uid)}/${hash(`${key}\n${digest}`)}.webp`;
    const file = storageBucket.file(objectPath);
    let token = randomUUID(), created = false;
    try {
      await file.save(bytes, { resumable: false, validation: 'crc32c', preconditionOpts: { ifGenerationMatch: 0 },
        metadata: { contentType: 'image/webp', cacheControl: 'public,max-age=31536000,immutable',
          metadata: { firebaseStorageDownloadTokens: token, avatarLookHash: lookHash(look), avatarThumbnailHash: thumbnailHash } } });
      created = true;
    } catch (error) {
      if (Number(error.code) !== 412) fail('unavailable', '아바타 이미지를 저장하지 못했습니다. 기존 모습은 유지됩니다.', 'AVATAR_STORAGE_UNAVAILABLE');
      const [metadata] = await file.getMetadata();
      if (metadata.metadata?.avatarLookHash !== lookHash(look) || metadata.metadata?.avatarThumbnailHash !== thumbnailHash
        || !/^[a-f0-9-]{36}$/.test(metadata.metadata?.firebaseStorageDownloadTokens || '')) {
        fail('failed-precondition', '아바타 이미지 정보를 확인하지 못했습니다.', 'AVATAR_THUMBNAIL_CONFLICT');
      }
      token = metadata.metadata.firebaseStorageDownloadTokens;
    }
    const thumbnailUrl = `https://firebasestorage.googleapis.com/v0/b/${storageBucket.name}/o/${encodeURIComponent(objectPath)}?alt=media&token=${token}`;
    try {
      let retiredPath = null;
      const result = await db.runTransaction(async tx => {
        const checked = await validateSave(tx);
        if (checked.previous) return checked.previous;
        const state = checked.state, timestamp = Timestamp.fromMillis(now());
        retiredPath = state.previousThumbnailPath || null;
        const next = { ...state, look, revision: state.revision + 1, requiresThumbnailRefresh: false,
          ownedItemIds: [...new Set([...state.ownedItemIds, ...ownedLookIds(look)])].sort(), thumbnailUrl, thumbnailPath: objectPath,
          previousThumbnailPath: state.thumbnailPath || null, lastSavedAtMs: now() };
        writeState(tx, uid, next, timestamp);
        const saved = { ...exposeState(next), duplicate: false };
        writeReceipt(tx, receiptRef, uid, digest, saved, timestamp);
        return saved;
      });
      // Retain current and previous image so normal page/cache transitions work.
      // Cleanup is best-effort; failures must not turn a committed save into failure.
      if (retiredPath && retiredPath !== objectPath && retiredPath.startsWith(`${thumbnailFolder}/v2/${hash(uid)}/`)) {
        try {
          const current = (await db.doc(`${collection}/${uid}`).get()).data() || {};
          const event = teacher ? null : (await db.doc(`avatar_event_participations/${hash(uid)}`).get()).data();
          if (![current.thumbnailPath, current.previousThumbnailPath, event?.thumbnailPath].includes(retiredPath)) await storageBucket.file(retiredPath).delete({ ignoreNotFound: true });
        } catch (_) { /* Retention cleanup may be retried operationally. */ }
      }
      return result;
    } catch (error) {
      if (created) {
        try {
          const receipt = await receiptRef.get();
          if (!receipt.exists) await file.delete({ ignoreNotFound: true });
        } catch (_) { /* An unknown commit outcome must never delete a live image. */ }
      }
      throw error;
    }
  };
  return { getStudentAvatar, getAvatarStudioState, getTeacherMyPage, updateTeacherProfileIcon,
    purchaseStudentAvatarItem, saveStudentAvatar };
};

const createStudentAvatarDeletionHandler = ({ db, bucket, audience = 'student' }) => async event => {
  const teacher = audience === 'teacher', collection = teacher ? 'teacher_avatars' : 'student_avatars';
  const deletions = teacher ? 'teacher_avatar_deletions' : 'student_avatar_deletions';
  const thumbnails = teacher ? 'teacher_avatar_thumbnails' : 'student_avatar_thumbnails';
  const uid = event.params?.uid;
  if (!uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)
    || (!teacher && event.data?.data()?.role !== 'student')
    || typeof event.id !== 'string' || !event.id || event.id.length > 256) return;
  const eventHash = hash(event.id), userRef = db.doc(`users/${uid}`), lockRef = db.doc(`${deletions}/${uid}`);
  if (teacher && event.data?.data()?.role !== 'teacher'
    && String(event.data?.data()?.email || '').toLowerCase() !== 'westoria28@gmail.com'
    && !(await db.doc(`${collection}/${uid}`).get()).exists) {
    // A previous attempt may have removed the inventory before its final lock
    // cleanup failed. Keep that event retryable after a teacher role change.
    const lock = await lockRef.get();
    if (!lock.exists || lock.data().eventHash !== eventHash) return;
  }
  // The lock shares every avatar transaction's read set. A recreated identity
  // cannot save new avatar data while old subcollections/assets are removed.
  const acquired = await db.runTransaction(async tx => {
    const [user, lock] = await tx.getAll(userRef, lockRef);
    if (user.exists) {
      if (lock.exists && lock.data().eventHash === eventHash) tx.delete(lockRef);
      return false;
    }
    if (lock.exists && lock.data().eventHash !== eventHash) return false;
    tx.set(lockRef, { eventHash, startedAt: Timestamp.now() });
    return true;
  });
  if (!acquired) return;
  const storageBucket = typeof bucket === 'function' ? bucket() : bucket;
  if (!storageBucket) throw new Error('Avatar cleanup storage unavailable');
  for (const version of ['v1', 'v2']) {
    await storageBucket.deleteFiles({ prefix: `${thumbnails}/${version}/${hash(uid)}/`, force: true });
  }
  await db.recursiveDelete(db.doc(`${collection}/${uid}`));
  await db.runTransaction(async tx => {
    const markerRef = db.doc(`avatar_event_participations/${hash(uid)}`);
    const [lock, marker] = await tx.getAll(lockRef, ...(!teacher ? [markerRef] : []));
    if (lock.exists && lock.data().eventHash === eventHash) {
      // Preserve only the lifetime uniqueness tombstone after account deletion;
      // semester cleanup separately removes questions and private receipts.
      if (marker?.exists) tx.set(markerRef, { schemaVersion: 1, deleted: true, participated: true,
        rewarded: Boolean(marker.data().rewardedAt || marker.data().rewarded) });
      tx.delete(lockRef);
    }
  });
};

module.exports = { createStudentAvatarHandlers, createStudentAvatarDeletionHandler, encodeThumbnail };
