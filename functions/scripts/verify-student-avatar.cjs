const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHash } = require('node:crypto');
const sharp = require('sharp');
const { HttpsError } = require('firebase-functions/v2/https');
const { createStudentAvatarHandlers, createStudentAvatarDeletionHandler, encodeThumbnail } = require('../studentAvatar');
const { defaultLook, catalog, validateLook, canWearItem, sanitizePublicAvatar, lookHash, SLOTS, PET_MIN_PRICE, petMinPrice, effectiveAvatarPrice, MIXED_GAME_ITEMS, effectGame, avatarEffectsForLook } = require('../studentAvatarCatalog');
const { accountIdFor } = require('../studentWisWallet');

const uid = 'avatar-student', semesterId = '2026-2', accountId = accountIdFor(semesterId, uid);
const accountPath = `semester_wis_accounts/${accountId}`, avatarPath = `student_avatars/${uid}`;
const paid = catalog.items.filter(item => item.price > 0);
const req = data => ({ auth: { uid }, data: { _session: {}, ...data } });
const purchase = (item = paid[0], requestId = 'purchase-0001') => req({ year: '2026', semester: '2', itemId: item.id, requestId,
  expectedPrice: item.price, expectedPricingRevision: 0, expectedPricingPolicyVersion: catalog.pricingPolicyVersion });
const initialDocuments = (balance = 1000) => ({
  'site_settings/semester_active': { semesterId, revision: 1 },
  [`semester_manifests/${semesterId}`]: { semesterId, status: 'ACTIVE', revision: 1 },
  [`semester_wis_economies/${semesterId}`]: { semesterId, status: 'ACTIVE_OPEN', revision: 1, ledgerEntryCount: 0 },
  [`users/${uid}`]: { uid, email: 'avatar@yongshin-ms.ms.kr', role: 'student', registrationApprovalStatus: 'APPROVED', untouched: 'kept' },
  [`student_identities/${uid}`]: { studentUid: uid, accountStatus: 'ACTIVE' },
  [`semester_enrollment_slots/slot_${createHash('sha256').update(`${semesterId}\n${uid}`).digest('hex').slice(0, 40)}`]: { studentUid: uid, semesterId, status: 'ACTIVE', activeEnrollmentId: 'one' },
  'semester_enrollments/one': { enrollmentId: 'one', studentUid: uid, semesterId, enrollmentStatus: 'ACTIVE', classId: 'one' },
  'semester_classes/one': { classId: 'one', semesterId, status: 'ACTIVE' },
  [accountPath]: { schemaVersion: 1, policyVersion: 'w7-v1', accountId, studentUid: uid, semesterId,
    enrollmentId: 'one', classId: 'one', status: 'ACTIVE', revision: 1, balance,
    earnedTotal: 2000, rankEarnedTotal: 1900, spentTotal: 500, adjustedTotal: -500, recentLedgerEntries: [] },
  [`years/2026/semesters/2/point_wallets/${uid}`]: { balance: 999999 },
});
function memoryBucket() {
  const objects = new Map();
  const bucket = { name: 'avatar-test.appspot.com', objects, fail: false, afterSave: null, file(path) { return {
    async save(bytes, options) {
      if (bucket.fail) throw Object.assign(new Error('storage unavailable'), { code: 503 });
      assert.equal(options.preconditionOpts.ifGenerationMatch, 0);
      if (objects.has(path)) throw Object.assign(new Error('immutable'), { code: 412 });
      objects.set(path, { bytes, ...options.metadata });
      if (bucket.afterSave) await bucket.afterSave();
    },
    async getMetadata() { return [objects.get(path)]; },
    async delete() { objects.delete(path); },
  }; } };
  bucket.deleteFiles = async ({ prefix, force }) => {
    if (bucket.fail) throw new Error('storage unavailable');
    assert.equal(force, true);
    for (const path of objects.keys()) if (path.startsWith(prefix)) objects.delete(path);
  };
  return bucket;
}
function fixture(balance = 1000) {
  const documents = new Map(Object.entries(initialDocuments(balance))), versions = new Map(), writes = [], reads = [];
  let clock = 100000, rejectSession = false, sessionUid;
  // Firestore's merge keeps nested keys the new map leaves out; mergeFields
  // replaces each named field as a whole.
  const plain = value => value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
  const deepMerge = (before, after) => Object.entries(after).reduce((result, [key, value]) => ({ ...result,
    [key]: plain(value) && plain(result[key]) ? deepMerge(result[key], value) : value }), { ...before });
  const written = (before, { data, options }) => options?.merge ? deepMerge(before, data)
    : options?.mergeFields ? { ...before, ...Object.fromEntries(options.mergeFields.map(key => [key, data[key]])) } : data;
  const snapshot = (source, path) => ({ exists: source.has(path), data: () => structuredClone(source.get(path)) });
  const db = {
    doc(path) { return { path, get: async () => { reads.push(path); return snapshot(documents, path); } }; },
    async recursiveDelete(ref) {
      for (const path of documents.keys()) if (path === ref.path || path.startsWith(`${ref.path}/`)) {
        documents.delete(path); versions.set(path, (versions.get(path) || 0) + 1);
      }
    },
    async runTransaction(callback) {
      for (let attempt = 0; attempt < 30; attempt++) {
        const source = new Map([...documents].map(([path, data]) => [path, structuredClone(data)]));
        const baseline = new Map(versions), readPaths = new Set(), pending = [];
        const tx = {
          async get(ref) { assert.equal(pending.length, 0, 'All transaction reads precede writes'); reads.push(ref.path); readPaths.add(ref.path); return snapshot(source, ref.path); },
          getAll(...refs) {
            const options = refs.at(-1)?.fieldMask ? refs.pop() : null;
            return Promise.all(refs.map(async ref => {
              const result = await tx.get(ref);
              if (!options || !result.exists) return result;
              const data = result.data(), projected = {};
              for (const key of options.fieldMask) {
                const parts = key.split('.');
                const value = parts.reduce((entry, part) => entry?.[part], data);
                if (value === undefined) continue;
                let target = projected;
                for (const part of parts.slice(0, -1)) target = target[part] ??= {};
                target[parts.at(-1)] = value;
              }
              return { ...result, data: () => structuredClone(projected) };
            }));
          },
          set(ref, data, options) { pending.push({ path: ref.path, data, options }); },
          create(ref, data) { pending.push({ path: ref.path, data, create: true }); },
          delete(ref) { pending.push({ path: ref.path, delete: true }); },
        };
        const result = await callback(tx);
        if ([...readPaths].some(path => baseline.get(path) !== versions.get(path))) continue;
        for (const entry of pending) if (entry.create) assert.equal(documents.has(entry.path), false, 'Immutable create only');
        for (const entry of pending) {
          if (entry.delete) documents.delete(entry.path);
          else documents.set(entry.path, { ...written(documents.get(entry.path), entry) });
          versions.set(entry.path, (versions.get(entry.path) || 0) + 1); writes.push(entry);
        }
        return result;
      }
      throw new Error('Transaction retry exhausted');
    },
  };
  const bucket = memoryBucket();
  // 위스 비밀번호 검사는 verify-wis-stock-pin.cjs가 맡는다.
  const api = createStudentAvatarHandlers({ db, bucket, now: () => clock, assertPin: async () => {}, assertSession: async request => {
    if (rejectSession || !request.auth?.uid) throw new HttpsError('unauthenticated', 'Fixture expired session');
    return { uid: sessionUid || request.auth.uid };
  } });
  return { api, db, bucket, documents, writes, reads, advance: () => { clock += 3000; },
    rejectSession: () => { rejectSession = true; }, sessionActor: value => { sessionUid = value; } };
}
const thumbnail = sharp({ create: { width: 512, height: 512, channels: 4, background: '#e8d5c2' } }).webp().toBuffer()
  .then(value => `data:image/webp;base64,${value.toString('base64')}`);
const save = async (overrides = {}) => req({ look: defaultLook(), expectedRevision: 0, requestId: 'save-0000001', thumbnailWebp: await thumbnail, ...overrides });
const reason = expected => error => error.details?.reason === expected;

if (require.main === module) {
test('closed avatar-shop projection rejects paid, free and receipt replays without writes or menu reads', async () => {
  const state = fixture();
  state.documents.set('site_settings/config', { studentMenuVisibility: { mypage: true, avatar: true, avatar_shop: true } });
  await state.api.purchaseStudentAvatarItem(purchase());
  const balance = state.documents.get(accountPath).balance;
  const owned = [...state.documents.get(avatarPath).ownedItemIds];
  const receiptCount = [...state.documents.keys()].filter(path => path.startsWith(`${avatarPath}/requests/`)).length;
  state.documents.set('site_settings/config', { studentMenuVisibility: { mypage: true, avatar: true, avatar_shop: false } });
  state.writes.length = 0; state.reads.length = 0;
  for (const input of [purchase(), purchase(paid[1], 'closed-new-item'), purchase(catalog.items[0], 'closed-free-item')]) {
    await assert.rejects(state.api.purchaseStudentAvatarItem(input), reason('STUDENT_MENU_HIDDEN'));
  }
  assert.equal(state.writes.length, 0);
  assert.equal(state.documents.get(accountPath).balance, balance);
  assert.deepEqual(state.documents.get(avatarPath).ownedItemIds, owned);
  assert.equal([...state.documents.keys()].filter(path => path.startsWith(`${avatarPath}/requests/`)).length, receiptCount);
  assert.equal(state.reads.filter(path => path === 'site_settings/config').length, 3);
  assert.equal(state.reads.includes('site_settings/menu_config'), false);
  assert.equal(state.reads.some(path => path.startsWith(`${avatarPath}/requests/`)), false);
});

test('legacy shop hiding checks one menu document before any receipt, wallet or ownership writes', async () => {
  const blockedMenus = [
    { student: [{ url: '/student/points', hidden: true }] },
    ...['/student/points?tab=shop', '/student/points?tab=shop&shop=avatar',
      '/student/points?shop=avatar&tab=shop', '/student/points/?shop=avatar&tab=shop&extra=fixture'].map(url => ({
      student: [{ url: '/student/points', children: [{ url, hidden: true }] }],
    })),
  ];
  for (const menu of blockedMenus) {
    const state = fixture();
    state.documents.set('site_settings/config', { studentMenuVisibility: { mypage: true, avatar: true } });
    state.documents.set('site_settings/menu_config', menu);
    await assert.rejects(state.api.purchaseStudentAvatarItem(purchase()), reason('STUDENT_MENU_HIDDEN'));
    assert.equal(state.writes.length, 0);
    assert.equal(state.documents.get(accountPath).balance, 1000);
    assert.equal(state.documents.has(avatarPath), false);
    assert.equal(state.reads.filter(path => path === 'site_settings/config').length, 1);
    assert.equal(state.reads.filter(path => path === 'site_settings/menu_config').length, 1);
    assert.equal(state.reads.some(path => path.startsWith(`${avatarPath}/requests/`)), false);
  }
});

test('published projection avoids fallback reads; missing legacy menus stay compatible', async () => {
  const projected = fixture();
  projected.documents.set('site_settings/config', { studentMenuVisibility: { avatar_shop: true } });
  projected.documents.set('site_settings/menu_config', { student: [{ url: '/student/points', hidden: true }] });
  assert.equal((await projected.api.purchaseStudentAvatarItem(purchase())).charged, paid[0].price);
  assert.equal(projected.reads.filter(path => path === 'site_settings/config').length, 1);
  assert.equal(projected.reads.includes('site_settings/menu_config'), false);
  const legacy = fixture();
  assert.equal((await legacy.api.purchaseStudentAvatarItem(purchase())).charged, paid[0].price);
  assert.equal(legacy.reads.filter(path => path === 'site_settings/config').length, 1);
  assert.equal(legacy.reads.filter(path => path === 'site_settings/menu_config').length, 1);
});

test('closed shop preserves wardrobe reads and saves while original avatar and mypage gates remain enforced', async () => {
  for (const projected of [false, true]) {
    const state = fixture();
    state.documents.set('site_settings/config', { studentMenuVisibility: {
      mypage: true, avatar: true, ...(projected ? { avatar_shop: false } : {}),
    } });
    state.documents.set('site_settings/menu_config', { student: [{ url: '/student/points', hidden: true }] });
    assert.equal((await state.api.getAvatarStudioState(req({ year: '2026', semester: '2' }))).balance, 1000);
    assert.equal((await state.api.saveStudentAvatar(await save())).revision, 1);
    assert.equal(state.reads.includes('site_settings/menu_config'), false);
    assert.equal(state.documents.get(accountPath).balance, 1000);
  }
  for (const key of ['mypage', 'avatar']) {
    const state = fixture();
    state.documents.set('site_settings/config', { studentMenuVisibility: { avatar_shop: true, [key]: false } });
    await assert.rejects(state.api.purchaseStudentAvatarItem(purchase()), reason('STUDENT_MENU_HIDDEN'));
    assert.equal(state.writes.length, 0);
    assert.equal(state.reads.includes('site_settings/menu_config'), false);
  }
});

test('default, free catalog choices and private state never return another identity', async () => {
  const state = fixture(); const result = await state.api.getStudentAvatar(req({}));
  assert.deepEqual(result.look, defaultLook()); assert.equal(result.revision, 0); assert.deepEqual(result.ownedItemIds, []);
  assert.equal(result.look.top, 'mm-school-white'); assert.equal(result.look.bottom, 'mm-school-shorts');
  assert.deepEqual(catalog.items.filter(item => ['top', 'bottom'].includes(item.slot) && item.price === 0)
    .map(item => item.id).sort(), [...catalog.freeClothingItemIds].sort());
  await assert.rejects(state.api.getStudentAvatar(req({ uid: 'foreign' })), reason('AVATAR_INPUT_INVALID'));
  assert.equal(state.writes.length, 0);
});
test('real purchase debits canonical balance, preserves rank/earned/adjustments, updates all projections and immutable ledger', async () => {
  const state = fixture(), result = await state.api.purchaseStudentAvatarItem(purchase());
  assert.equal(result.charged, paid[0].price); assert.equal(result.wallet.balance, 1000 - paid[0].price);
  const account = state.documents.get(accountPath);
  assert.equal(account.earnedTotal, 2000); assert.equal(account.rankEarnedTotal, 1900); assert.equal(account.adjustedTotal, -500);
  assert.equal(account.spentTotal, 500 + paid[0].price);
  for (const collection of ['semester_wis_balances', 'semester_wis_rankings']) {
    const projection = state.documents.get(`${collection}/${accountId}`);
    assert.equal(projection.balance, account.balance); assert.equal(projection.ledgerRevision, account.revision);
  }
  const ledger = state.documents.get(`semester_wis_ledger/${result.ledgerEntryId}`);
  assert.equal(ledger.type, 'ORDER_DEBIT'); assert.equal(ledger.delta, -paid[0].price);
  assert.equal(ledger.studentUid, uid); assert.equal(ledger.balanceBefore + ledger.delta, ledger.balanceAfter);
  assert.equal(state.documents.get(`years/2026/semesters/2/point_wallets/${uid}`).balance, 999999);
  assert.equal(state.reads.some(path => path.includes('point_wallets')), false);
});
test('parallel duplicate request retries create one debit and one ownership; distinct request for owned item costs zero', async () => {
  const state = fixture(); const results = await Promise.all(Array.from({ length: 4 }, () => state.api.purchaseStudentAvatarItem(purchase())));
  assert.equal(results.filter(value => !value.duplicate).length, 1);
  assert.equal([...state.documents.keys()].filter(key => key.startsWith('semester_wis_ledger/')).length, 1);
  const other = await state.api.purchaseStudentAvatarItem(purchase(paid[0], 'purchase-0002'));
  assert.equal(other.alreadyOwned, true); assert.equal(other.charged, 0);
  assert.equal(state.documents.get(accountPath).balance, 1000 - paid[0].price);
});
test('concurrent different requests for same item charge once', async () => {
  const state = fixture(); const values = await Promise.all([state.api.purchaseStudentAvatarItem(purchase()), state.api.purchaseStudentAvatarItem(purchase(paid[0], 'purchase-0002'))]);
  assert.equal(values.reduce((sum, value) => sum + value.charged, 0), paid[0].price);
  assert.equal(state.documents.get(avatarPath).ownedItemIds.length, 1);
});
test('concurrent different items cannot overspend the real remaining balance', async () => {
  const state = fixture(Math.max(paid[0].price, paid[1].price));
  const values = await Promise.allSettled([state.api.purchaseStudentAvatarItem(purchase()), state.api.purchaseStudentAvatarItem(purchase(paid[1], 'purchase-0002'))]);
  assert.equal(values.filter(value => value.status === 'fulfilled').length, 1);
  assert.ok(state.documents.get(accountPath).balance >= 0);
});
test('request ID cannot be reused across items or operations', async () => {
  const state = fixture(); await state.api.purchaseStudentAvatarItem(purchase());
  await assert.rejects(state.api.purchaseStudentAvatarItem(purchase(paid[1])), reason('AVATAR_REQUEST_REUSED'));
  await assert.rejects(state.api.saveStudentAvatar(await save({ requestId: 'purchase-0001', expectedRevision: 1 })), reason('AVATAR_REQUEST_REUSED'));
});
test('insufficient current wallet ignores rich legacy wallet; free item does not change wallet or grant a paid item', async () => {
  const state = fixture(0); await assert.rejects(state.api.purchaseStudentAvatarItem(purchase()), reason('WIS_INSUFFICIENT_BALANCE'));
  const result = await state.api.purchaseStudentAvatarItem(purchase(catalog.items[0]));
  assert.equal(result.charged, 0); assert.equal(state.documents.get(accountPath).revision, 1);
  assert.equal([...state.documents.keys()].some(path => path.startsWith('semester_wis_ledger/')), false);
});
test('free or already-owned items with new request IDs cause zero writes and zero additional receipts', async () => {
  const state = fixture();
  for (let index = 0; index < 5; index++) await state.api.purchaseStudentAvatarItem(purchase(catalog.items[0], `free-${index}-request`));
  assert.equal(state.writes.length, 0);
  await state.api.purchaseStudentAvatarItem(purchase()); const baseline = state.writes.length;
  for (let index = 0; index < 5; index++) await state.api.purchaseStudentAvatarItem(purchase(paid[0], `owned-${index}-request`));
  assert.equal(state.writes.length, baseline);
  assert.equal([...state.documents.keys()].filter(path => path.startsWith(`${avatarPath}/requests/`)).length, 1);
  assert.equal((await state.api.purchaseStudentAvatarItem(purchase())).duplicate, true);
});
test('untrusted price, unknown item, malformed request IDs and cross-user parameters rejected', async () => {
  for (const patch of [{ price: 0 }, { uid: 'other' }, { itemId: 'unknown' }, { requestId: '../evil' }]) {
    const state = fixture(); const input = purchase(); Object.assign(input.data, patch);
    await assert.rejects(state.api.purchaseStudentAvatarItem(input), reason('AVATAR_INPUT_INVALID')); assert.equal(state.writes.length, 0);
  }
});
test('inactive semester, changed pointer, blocked migration, closed economy and missing account reject purchase', async () => {
  for (const [path, patch] of [
    ['site_settings/semester_active', { semesterId: '2026-1' }], ['semester_manifests/2026-2', { readOnly: true }],
    ['semester_wis_economies/2026-2', { status: 'CLOSED' }], ['wis_legacy_migration_controls/2026-2', { writesBlocked: true }],
    ['semester_enrollments/one', { enrollmentStatus: 'INACTIVE' }], [accountPath, { studentUid: 'other' }],
  ]) {
    const state = fixture(); state.documents.set(path, { ...state.documents.get(path), ...patch });
    await assert.rejects(state.api.purchaseStudentAvatarItem(purchase()), error => error.code === 'failed-precondition'); assert.equal(state.writes.length, 0);
  }
  const state = fixture(); state.documents.delete(accountPath); await assert.rejects(state.api.purchaseStudentAvatarItem(purchase()));
});
test('approved-student authority and valid application session precede all writes', async () => {
  for (const patch of [{ role: 'teacher' }, { registrationApprovalStatus: 'PENDING' }, { isDeleted: true }, { weplayDeletionPending: true }]) {
    const state = fixture(); state.documents.set(`users/${uid}`, { ...state.documents.get(`users/${uid}`), ...patch });
    await assert.rejects(state.api.getStudentAvatar(req({})), reason('AVATAR_STUDENT_REQUIRED')); assert.equal(state.writes.length, 0);
  }
  const state = fixture(); state.rejectSession(); await assert.rejects(state.api.getStudentAvatar(req({}))); assert.equal(state.reads.length, 0);
  const other = fixture(); other.sessionActor('foreign'); await assert.rejects(other.api.getStudentAvatar(req({}))); assert.equal(other.reads.length, 0);
});
test('save validates every equipped slot and ownership; all minimi hair supports both characters', async () => {
  const state = fixture();
  const look = { ...defaultLook(), [paid[0].slot]: paid[0].value };
  await assert.rejects(state.api.saveStudentAvatar(await save({ look })), reason('AVATAR_ITEM_NOT_OWNED'));
  for (const hair of catalog.items.filter(item => item.slot === 'hairStyle')) {
    for (const character of ['girl', 'boy']) assert.ok(validateLook({ ...defaultLook(character), hairStyle: hair.value }));
  }
  await assert.rejects(state.api.saveStudentAvatar(await save({ look: { ...defaultLook(), top: 'none' } })), reason('AVATAR_INPUT_INVALID'));
  assert.equal(state.bucket.objects.size, 0); assert.equal(state.writes.length, 0);
});
test('accessories stack one per wear zone; background and pet are optional keys that keep legacy hashes', async () => {
  const find = (slot, value) => catalog.items.find(item => item.slot === slot && item.value === value);
  const accessories = catalog.items.filter(item => item.slot === 'accessory' && item.value !== 'mm-none');
  const zone = name => accessories.filter(item => item.wearZone === name);
  assert.ok(accessories.every(item => ['head', 'eyes', 'back', 'side', 'pin'].includes(item.wearZone)));
  const [hat, otherHat] = zone('head'), [glasses] = zone('eyes'), [wings] = zone('back'), [ribbon] = zone('side');
  const index = item => catalog.items.indexOf(item);
  const look = validateLook({ ...defaultLook(), accessory: wings.value, accessoryTwo: hat.value, accessoryThree: glasses.value,
    accessoryFour: ribbon.value, background: 'mm-none', pet: 'mm-haetae' });
  assert.ok(look, 'a hat, wings, glasses and a ribbon are worn together');
  assert.deepEqual([look.accessory, look.accessoryTwo, look.accessoryThree, look.accessoryFour],
    [wings, hat, glasses, ribbon].sort((a, b) => index(a) - index(b)).map(item => item.value), 'stored in catalog order');
  assert.equal(Object.hasOwn(look, 'background'), false, 'an empty optional key is not stored');
  assert.equal(look.pet, 'mm-haetae');
  assert.equal(lookHash(look), lookHash(validateLook({ ...defaultLook(), accessory: ribbon.value, accessoryTwo: glasses.value,
    accessoryThree: hat.value, accessoryFour: wings.value, pet: 'mm-haetae' })), 'order of choosing does not change the hash');
  assert.equal(validateLook({ ...defaultLook(), accessory: hat.value, accessoryTwo: otherHat.value }), null, 'never two hats');
  assert.equal(validateLook({ ...defaultLook(), accessory: hat.value, accessoryTwo: hat.value }), null);
  assert.equal(validateLook({ ...defaultLook(), pet: 'mm-unknown' }), null);
  assert.equal(validateLook({ ...defaultLook(), accessorySix: hat.value }), null);
  assert.equal(validateLook({ ...defaultLook(), pet: 'mm-bg-snow' }), null);
  assert.ok(validateLook({ ...defaultLook(), background: 'mm-bg-snow' }));
  // Saved avatars from before keep their hash, thumbnail and effect records.
  for (const legacy of [defaultLook('girl'), { ...defaultLook('boy'), accessory: hat.value }]) {
    const before = createHash('sha256').update(JSON.stringify(SLOTS.map(key => [key, legacy[key]]))).digest('hex');
    assert.equal(lookHash(legacy), before);
    assert.equal(lookHash(validateLook({ ...legacy, background: 'mm-none', pet: 'mm-none' })), before);
  }
  const pets = catalog.items.filter(item => item.slot === 'pet' && item.value !== 'mm-none');
  assert.ok(pets.length >= 7);
  for (const pet of pets) {
    assert.ok(pet.price >= petMinPrice(pet) && petMinPrice(pet) >= PET_MIN_PRICE && (pet.effects || []).length >= 2, pet.id);
    assert.equal(effectiveAvatarPrice(pet, 10), petMinPrice(pet)); assert.equal(effectiveAvatarPrice(pet, 0), pet.price);
    assert.equal(effectiveAvatarPrice(pet, 3000), 3000);
  }
  // The four 사신 cost at least 2000 and outdo every other pet in each effect they grant.
  const sasin = pets.filter(pet => ['mm-cheongnyong', 'mm-baekho', 'mm-jujak', 'mm-hyeonmu'].includes(pet.value));
  const others = pets.filter(pet => !sasin.includes(pet));
  const total = pet => pet.effects.reduce((sum, effect) => sum + effect.percent, 0);
  const best = kind => Math.max(0, ...others.flatMap(pet => pet.effects.filter(effect => effect.kind === kind).map(effect => effect.percent)));
  assert.equal(sasin.length, 4);
  for (const pet of sasin) {
    assert.ok(petMinPrice(pet) >= 2000 && pet.price >= 2000 && pet.effects.length >= 3, pet.id);
    assert.ok(total(pet) > Math.max(...others.map(total)), pet.id);
    assert.ok(pet.effects.every(effect => effect.percent >= best(effect.kind)), pet.id);
  }
  assert.deepEqual(avatarEffectsForLook({ ...defaultLook(), pet: 'mm-hyeonmu' }), { 'rhythm-perfect': 10, 'rhythm-shield': 3, 'yut-back': 15 });
  assert.deepEqual(avatarEffectsForLook({ ...defaultLook(), pet: 'mm-haetae' }), { 'rhythm-perfect': 5, 'rhythm-shield': 2 });
});
test('an item counts in one game only; only pets sold before the rule keep two', () => {
  const games = item => new Set((item.effects || []).map(effect => effectGame(effect.kind)));
  const mixed = catalog.items.filter(item => games(item).size > 1);
  assert.deepEqual(new Set(mixed.map(item => item.id)), MIXED_GAME_ITEMS);
  assert.ok(mixed.every(item => item.slot === 'pet' && !item.season));
  const season = catalog.items.filter(item => item.season === 'christmas');
  for (const slot of ['top', 'bottom', 'shoes', 'accessory', 'background', 'pet', 'yut'])
    assert.ok(season.some(item => item.slot === slot && item.price > 0), slot);
  for (const set of catalog.items.filter(item => item.slot === 'yut' && item.value !== 'mm-none'))
    assert.deepEqual([...games(set)], ['yut'], set.id);
});
test('a yut set is bought, saved with the look and recorded without changing older hashes', async () => {
  const state = fixture(3000), set = catalog.items.find(item => item.slot === 'yut' && item.value === 'mm-yut-dragon');
  await assert.rejects(state.api.saveStudentAvatar(await save({ look: { ...defaultLook(), yut: set.value } })), reason('AVATAR_ITEM_NOT_OWNED'));
  const bought = await state.api.purchaseStudentAvatarItem(purchase(set, 'purchase-yut-01'));
  assert.equal(bought.charged, set.price);
  const saved = await state.api.saveStudentAvatar(await save({ look: { ...defaultLook(), yut: set.value }, expectedRevision: bought.avatar.revision }));
  assert.equal(saved.look.yut, set.value);
  const profile = state.documents.get(`users/${uid}`);
  assert.deepEqual(profile.avatarEffects.values, { 'yut-yut': 15, 'yut-mo': 15, 'yut-boost': 1 });
  assert.deepEqual(sanitizePublicAvatar(profile.avatar), profile.avatar);
  assert.equal(lookHash(validateLook({ ...defaultLook(), yut: 'mm-none' })), lookHash(defaultLook()));
  assert.equal(validateLook({ ...defaultLook(), yut: 'mm-yut-unknown' }), null);
});
test('a stacked look with a bought pet saves once and records its effects', async () => {
  const state = fixture(3000), pet = catalog.items.find(item => item.slot === 'pet' && item.value === 'mm-jangseung');
  await assert.rejects(state.api.saveStudentAvatar(await save({ look: { ...defaultLook(), pet: pet.value } })), reason('AVATAR_ITEM_NOT_OWNED'));
  const bought = await state.api.purchaseStudentAvatarItem(purchase(pet, 'purchase-pet-01'));
  assert.equal(bought.charged, pet.price);
  const saved = await state.api.saveStudentAvatar(await save({ look: { ...defaultLook(), pet: pet.value, background: 'mm-bg-classroom' }, expectedRevision: bought.avatar.revision }));
  assert.equal(saved.look.pet, pet.value); assert.equal(saved.look.background, 'mm-bg-classroom');
  const profile = state.documents.get(`users/${uid}`);
  assert.equal(profile.avatarEffects.lookHash, profile.avatar.lookHash);
  assert.deepEqual(profile.avatarEffects.values, { 'rhythm-shield': 1, 'yut-yut': 10 });
  assert.deepEqual(sanitizePublicAvatar(profile.avatar), profile.avatar);
});
test('taking off optional items clears them from the public copy, so the avatar stays visible everywhere', async () => {
  const state = fixture();
  const worn = ['background', 'pet', 'yut'].map(slot => catalog.items.find(item => item.slot === slot && item.value !== 'mm-none'
    && canWearItem(item, 'girl') && (slot === 'background' || item.effects?.length)));
  const accessories = ['head', 'back', 'side'].map(zone => catalog.items.find(item => item.slot === 'accessory' && item.wearZone === zone && canWearItem(item, 'girl')));
  state.documents.set(avatarPath, { schemaVersion: 1, catalogVersion: catalog.version, studentUid: uid, revision: 1,
    look: defaultLook(), lookHash: lookHash(defaultLook()), ownedItemIds: [...worn, ...accessories].map(item => item.id) });
  const dressed = { ...defaultLook(), ...Object.fromEntries(worn.map(item => [item.slot, item.value])),
    accessory: accessories[0].value, accessoryTwo: accessories[1].value, accessoryThree: accessories[2].value };
  const visible = expected => {
    const profile = state.documents.get(`users/${uid}`), stored = state.documents.get(avatarPath);
    assert.deepEqual(profile.avatar.look, expected); assert.deepEqual(profile.avatar.look, stored.look);
    assert.equal(sanitizePublicAvatar(profile.avatar)?.thumbnailUrl, stored.thumbnailUrl);
    assert.deepEqual(profile.avatarEffects.values, avatarEffectsForLook(expected));
    assert.equal(profile.untouched, 'kept'); assert.equal(profile.role, 'student');
  };
  const first = await state.api.saveStudentAvatar(await save({ look: dressed, expectedRevision: 1 }));
  visible(validateLook(dressed)); assert.ok(Object.keys(state.documents.get(`users/${uid}`).avatarEffects.values).length);
  state.advance();
  await state.api.saveStudentAvatar(await save({ look: defaultLook(), expectedRevision: first.revision, requestId: 'save-undressed' }));
  visible(defaultLook());
  // A purchase rewrites the same copy and must keep the saved picture.
  const item = paid.find(entry => !state.documents.get(avatarPath).ownedItemIds.includes(entry.id));
  await state.api.purchaseStudentAvatarItem(purchase(item, 'purchase-after-undress'));
  visible(defaultLook());
});
test('save persists only validated public projection and immutable bounded reencoded WebP', async () => {
  const state = fixture(), saved = await state.api.saveStudentAvatar(await save());
  assert.equal(saved.revision, 1); assert.match(saved.thumbnailUrl, /^https:\/\/firebasestorage.googleapis.com\//);
  const projection = state.documents.get(`users/${uid}`).avatar;
  assert.equal(projection.studentUid, undefined); assert.equal(projection.ownedItemIds, undefined); assert.equal(projection.thumbnailPath, undefined);
  assert.deepEqual(sanitizePublicAvatar(projection), projection);
  assert.equal(state.documents.get(`users/${uid}`).untouched, 'kept');
  assert.equal(state.documents.get(accountPath).revision, 1);
  const image = [...state.bucket.objects.values()][0]; const meta = await sharp(image.bytes).metadata();
  assert.equal(meta.format, 'webp'); assert.ok(meta.width <= 384 && meta.height <= 512); assert.ok(image.bytes.length <= 64 * 1024); assert.equal(meta.exif, undefined);
});

test('existing navy skirt keeps its body restriction and new clothing follows explicit compatibility', async () => {
  const skirt = catalog.items.find(item => item.id === 'minimi-bottom-skirt-navy');
  assert.ok(skirt, 'Keep the existing navy skirt contract');
  const state = fixture();
  assert.deepEqual(skirt.characters, ['girl']);
  assert.ok(validateLook({ ...defaultLook('girl'), bottom: skirt.value }, [skirt.id]));
  assert.equal(validateLook({ ...defaultLook('boy'), bottom: skirt.value }, [skirt.id]), null);
  await assert.rejects(state.api.saveStudentAvatar(await save({ look: { ...defaultLook('boy'), bottom: skirt.value } })), reason('AVATAR_INPUT_INVALID'));
  assert.equal(state.writes.length, 0);
  assert.equal(state.bucket.objects.size, 0);
  for (const item of catalog.items.filter(item => ['top', 'bottom', 'shoes'].includes(item.slot))) {
    for (const character of ['girl', 'boy']) {
      const look = { ...defaultLook(character), [item.slot]: item.value };
      assert.equal(Boolean(validateLook(look, [item.id])), item.characters.includes(character), `${item.id}:${character}`);
    }
  }
  for (const item of catalog.items.filter(item => item.slot === 'bottom' && /^mm-skirt-/.test(item.value) && item.id !== skirt.id)) {
    for (const character of item.characters) {
      const compatible = fixture();
      await compatible.api.purchaseStudentAvatarItem(purchase(item));
      const input = await save({ look: { ...defaultLook(character), bottom: item.value }, expectedRevision: 1 });
      if (canWearItem(item, character)) {
        const result = await compatible.api.saveStudentAvatar(input);
        assert.equal(result.look.character, character); assert.equal(result.look.bottom, item.value);
        assert.ok(result.ownedItemIds.includes(item.id));
      } else {
        await assert.rejects(compatible.api.saveStudentAvatar(input), reason('AVATAR_GENDER_MISMATCH'));
        assert.ok(compatible.documents.get(avatarPath).ownedItemIds.includes(item.id));
        assert.equal(compatible.bucket.objects.size, 0);
      }
    }
  }
});

test('retired selections, ownership and thumbnails disconnect without read-time writes', async () => {
  const state = fixture();
  const old = { schemaVersion: 1, catalogVersion: 1, studentUid: uid, revision: 3,
    look: { character: 'boy', bottom: 'pleated-navy' }, lookHash: 'retired-hash',
    ownedItemIds: ['bottom:pleated-navy', 'top:jacket-navy'], lastSavedAtMs: 1,
    thumbnailPath: 'student_avatar_thumbnails/v1/legacy/example.webp', thumbnailUrl: 'retired-thumbnail' };
  state.documents.set(avatarPath, structuredClone(old));
  const current = await state.api.getStudentAvatar(req({}));
  assert.deepEqual(current.look, defaultLook()); assert.deepEqual(current.ownedItemIds, []);
  assert.equal(current.requiresThumbnailRefresh, undefined); assert.equal(current.thumbnailUrl, undefined);
  assert.equal(current.revision, 3); assert.equal(current.catalogVersion, 2);
  const combined = await state.api.getAvatarStudioState(req({ year: '2026', semester: '2' }));
  assert.deepEqual(combined.avatar, current); assert.deepEqual(state.documents.get(avatarPath), old);
  assert.equal(state.writes.length, 0); assert.equal(sanitizePublicAvatar(old), null);
  const saved = await state.api.saveStudentAvatar(await save({ expectedRevision: 3 }));
  assert.equal(saved.requiresThumbnailRefresh, undefined); assert.ok(saved.thumbnailUrl.includes('%2Fv2%2F'));
  assert.equal(saved.ownedItemIds.some(id => !id.startsWith('minimi-')), false);
  assert.equal(state.documents.get(avatarPath).previousThumbnailPath, null);
  assert.equal(state.documents.get(accountPath).balance, 1000);
});

test('current generation rejects malformed and retired values rather than repairing them', async () => {
  for (const patch of [{ bottom: 'chima-navy' }, { hairStyle: 'bob' }, { unknown: 'extra' }]) {
    const state = fixture(), look = { ...defaultLook('boy'), bottom: 'pleated-navy', ...patch };
    const old = { schemaVersion: 1, catalogVersion: catalog.version, studentUid: uid, revision: 1,
      look, lookHash: lookHash(look), ownedItemIds: [] };
    state.documents.set(avatarPath, old);
    await assert.rejects(state.api.getStudentAvatar(req({})), reason('AVATAR_STATE_INVALID'));
    assert.equal(sanitizePublicAvatar(old), null);
    assert.equal(state.writes.length, 0);
  }
});
test('duplicate save is idempotent; conflicting revision and save burst preserve existing profile', async () => {
  const state = fixture(), input = await save(); const saved = await state.api.saveStudentAvatar(input);
  assert.equal((await state.api.saveStudentAvatar(input)).duplicate, true); assert.equal(state.bucket.objects.size, 1);
  await assert.rejects(state.api.saveStudentAvatar(await save({ requestId: 'save-0000002' })), reason('AVATAR_REVISION_CONFLICT'));
  await assert.rejects(state.api.saveStudentAvatar(await save({ requestId: 'save-0000002', expectedRevision: 1 })), reason('AVATAR_SAVE_RATE_LIMIT'));
  assert.equal(state.documents.get(avatarPath).thumbnailUrl, saved.thumbnailUrl);
});
test('save continues across semester closure while monetary purchase stays gated', async () => {
  const state = fixture(); state.documents.delete(accountPath); state.documents.set('site_settings/semester_active', { semesterId: '2027-1' });
  assert.equal((await state.api.saveStudentAvatar(await save())).revision, 1);
});
test('storage failure preserves the last saved profile; transaction conflict removes only new orphan image', async () => {
  const state = fixture(); state.bucket.fail = true;
  await assert.rejects(state.api.saveStudentAvatar(await save()), reason('AVATAR_STORAGE_UNAVAILABLE'));
  assert.equal(state.documents.has(avatarPath), false);
  state.bucket.fail = false;
  state.bucket.afterSave = async () => { state.documents.set(avatarPath, { schemaVersion: 1, studentUid: uid, revision: 1, look: defaultLook(), lookHash: lookHash(defaultLook()), ownedItemIds: [] }); };
  await assert.rejects(state.api.saveStudentAvatar(await save()), reason('AVATAR_REVISION_CONFLICT')); assert.equal(state.bucket.objects.size, 0);
});
test('old thumbnails are bounded to current and previous after three committed saves', async () => {
  const state = fixture();
  for (let index = 0; index < 3; index++) { state.advance(); await state.api.saveStudentAvatar(await save({ expectedRevision: index, requestId: `save-000000${index}` })); }
  assert.equal(state.bucket.objects.size, 2);
});
test('submitted avatar image is retained across later saves and cleanup removes personal marker fields without reopening participation', async () => {
  const state = fixture(); await state.api.saveStudentAvatar(await save());
  const markerPath = `avatar_event_participations/${createHash('sha256').update(uid).digest('hex')}`;
  const submittedPath = state.documents.get(avatarPath).thumbnailPath;
  state.documents.set(markerPath, { schemaVersion: 1, semesterId: '2026-2', questionId: 'avatar-example',
    thumbnailPath: submittedPath, submittedAt: 1, rewardWis: 100, rewardedAt: 2, rewardedBy: 'teacher' });
  for (let index = 1; index < 4; index++) { state.advance(); await state.api.saveStudentAvatar(await save({ expectedRevision: index, requestId: `event-save-000${index}` })); }
  assert.equal(state.bucket.objects.has(submittedPath), true); assert.equal(state.bucket.objects.size, 3);
  state.documents.delete(`users/${uid}`);
  const cleanup = createStudentAvatarDeletionHandler(state);
  const event = { id: 'delete-event-participant', params: { uid }, data: { data: () => ({ role: 'student' }) } };
  await cleanup(event); await cleanup(event);
  assert.equal(state.bucket.objects.size, 0);
  assert.deepEqual(state.documents.get(markerPath), { schemaVersion: 1, deleted: true, participated: true, rewarded: true });
});
test('URL, SVG, malformed, animated and oversized image inputs cannot become public image payloads', async () => {
  for (const value of ['https://evil.test/a.webp', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/webp;base64,YWJj', 'data:image/png;base64,YWJj', `data:image/webp;base64,${'A'.repeat(180000)}`]) {
    await assert.rejects(encodeThumbnail(value), reason('AVATAR_INPUT_INVALID'));
  }
  const big = await sharp({ create: { width: 513, height: 512, channels: 3, background: '#fff' } }).webp().toBuffer();
  await assert.rejects(encodeThumbnail(`data:image/webp;base64,${big.toString('base64')}`), reason('AVATAR_INPUT_INVALID'));
  const frames = Buffer.alloc(16 * 32 * 3, 128); frames.fill(255, 16 * 16 * 3);
  const animated = await sharp(frames, { raw: { width: 16, height: 32, channels: 3, pageHeight: 16 } }).webp().toBuffer();
  assert.equal((await sharp(animated, { animated: true }).metadata()).pages, 2);
  await assert.rejects(encodeThumbnail(`data:image/webp;base64,${animated.toString('base64')}`), reason('AVATAR_INPUT_INVALID'));
  const png = await sharp({ create: { width: 384, height: 512, channels: 4, background: '#fff' } }).png().toBuffer();
  const bigPng = await sharp({ create: { width: 513, height: 512, channels: 4, background: '#fff' } }).png().toBuffer();
  await assert.rejects(encodeThumbnail(`data:image/png;base64,${bigPng.toString('base64')}`), reason('AVATAR_INPUT_INVALID'));
  await assert.rejects(encodeThumbnail(`data:image/webp;base64,${png.toString('base64')}`), reason('AVATAR_INPUT_INVALID'));
  await assert.rejects(encodeThumbnail((await thumbnail).replace('image/webp', 'image/png')), reason('AVATAR_INPUT_INVALID'));
  const animation = Buffer.alloc(20); animation.writeUInt32BE(8, 0); animation.write('acTL', 4); animation.writeUInt32BE(2, 8);
  const apng = Buffer.concat([png.subarray(0, 33), animation, png.subarray(33)]);
  await assert.rejects(encodeThumbnail(`data:image/png;base64,${apng.toString('base64')}`), reason('AVATAR_INPUT_INVALID'));
});

test('Safari PNG fallback saves an immutable WebP and produces the saved snapshot used by the event', async () => {
  const state = fixture();
  const source = await sharp({ create: { width: 384, height: 512, channels: 4, background: { r: 240, g: 180, b: 120, alpha: 0.5 } } }).png().toBuffer();
  const input = await save({ thumbnailWebp: `data:image/png;base64,${source.toString('base64')}` });
  const saved = await state.api.saveStudentAvatar(input);
  const stored = [...state.bucket.objects.values()][0];
  assert.equal(stored.contentType, 'image/webp');
  assert.equal((await sharp(stored.bytes).metadata()).format, 'webp');
  assert.ok(stored.bytes.length <= 64 * 1024);
  const { readSavedAvatarSnapshot } = require('../avatarEvent');
  const snapshot = await state.db.runTransaction(tx => readSavedAvatarSnapshot(state.db, tx, uid, saved.revision));
  assert.equal(snapshot.thumbnailUrl, saved.thumbnailUrl);
  assert.equal(snapshot.avatarRevision, 1);
  assert.deepEqual(snapshot.look, saved.look);
  state.reads.length = 0; state.writes.length = 0;
  const duplicate = await state.api.saveStudentAvatar(input);
  assert.equal(duplicate.duplicate, true);
  assert.equal(state.writes.length, 0);
  assert.equal(state.bucket.objects.size, 1);
  assert.equal(state.reads.some(path => path.startsWith('semester_wis_')), false);
});
test('public sanitizer rejects invalid hashes/URLs, unsupported catalog and altered or missing slots', () => {
  const look = defaultLook(), value = { schemaVersion: 1, catalogVersion: catalog.version, look, lookHash: lookHash(look), revision: 1 };
  assert.ok(sanitizePublicAvatar(value)); assert.equal(sanitizePublicAvatar({ ...value, lookHash: 'bad' }), null);
  assert.equal(sanitizePublicAvatar({ ...value, catalogVersion: 999 }), null);
  assert.equal(sanitizePublicAvatar({ ...value, thumbnailUrl: 'javascript:evil' }).thumbnailUrl, undefined);
});

test('old purchase IDs and receipts cannot reattach retired ownership or saved images', async () => {
  const state = fixture();
  for (const itemId of ['character:girl', 'top:summer-white', 'hairStyle:bob']) {
    await assert.rejects(state.api.purchaseStudentAvatarItem(req({ ...purchase().data, itemId })), reason('AVATAR_INPUT_INVALID'));
  }
  const input = await save(), legacyKey = createHash('sha256').update(input.data.requestId).digest('hex');
  const receiptPath = `${avatarPath}/requests/${legacyKey}`;
  const receipt = { schemaVersion: 1, studentUid: uid, payloadHash: 'legacy', result: { thumbnailUrl: 'retired-image', charged: 25 } };
  state.documents.set(receiptPath, structuredClone(receipt));
  const result = await state.api.saveStudentAvatar(input);
  assert.equal(result.duplicate, false); assert.equal(result.catalogVersion, 2);
  assert.ok(result.thumbnailUrl.includes('%2Fv2%2F'));
  assert.deepEqual(state.documents.get(receiptPath), receipt);
  assert.equal(state.documents.get(accountPath).balance, 1000);
});

test('thumbnail normalization preserves exact pixel colors, transparent cells and nearest-neighbor edges', async () => {
  const width = 512, height = 512, pixels = Buffer.alloc(width * height * 4);
  const palette = [[32, 28, 43, 255], [248, 216, 184, 255], [49, 73, 126, 255], [0, 0, 0, 0]];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const color = palette[(Math.floor(x / 8) + Math.floor(y / 8)) % palette.length];
    color.forEach((value, channel) => { pixels[(y * width + x) * 4 + channel] = value; });
  }
  for (const format of ['webp', 'png']) {
    const source = await sharp(pixels, { raw: { width, height, channels: 4 } }).toFormat(format, { lossless: true }).toBuffer();
    const encoded = await encodeThumbnail(`data:image/${format};base64,${source.toString('base64')}`);
    const actual = await sharp(encoded).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const expected = await sharp(source).resize({ width: 384, height: 512, fit: 'inside', withoutEnlargement: true, kernel: 'nearest' }).ensureAlpha().raw().toBuffer();
    assert.equal(actual.info.width, 384); assert.equal(actual.info.height, 384);
    assert.deepEqual(actual.data, expected); assert.ok(encoded.length <= 64 * 1024);
  }
});
test('ranking preview and full hall reuse existing profile batches and expose only sanitized avatar fields', async () => {
  const { setup, publicId } = require('./verify-wis-ranking-preview.cjs');
  for (const projection of ['ranking-preview', 'hall-index']) {
    const ctx = setup();
    const args = { projection, ...(projection === 'hall-index' ? { uid: 'teacher', audience: 'teacher' } : {}) };
    await ctx.request(args); ctx.store.resetStats(); await ctx.request(args);
    const baselineReads = ctx.store.reads.filter(name => name.startsWith('users/')).length;
    const look = defaultLook(), value = { schemaVersion: 1, catalogVersion: catalog.version, look, lookHash: lookHash(look), revision: 1 };
    ctx.store.patch('users/student-0', { avatar: { ...value, ownedItemIds: ['secret'], studentUid: 'student-0' } });
    ctx.store.resetStats(); const result = await ctx.request(args);
    const entries = Object.values(result.hallOfFame.gradeLeaderboardByGrade).flat();
    const student = entries.find(entry => entry.uid === publicId('2026-2', 'student-0'));
    assert.deepEqual(student.avatar, value);
    assert.equal(ctx.store.reads.filter(name => name.startsWith('users/')).length, baselineReads);
    assert.equal(JSON.stringify(result).includes('ownedItemIds'), false);
    assert.equal(JSON.stringify(result).includes('studentUid'), false);
  }
});
test('student deletion removes only own private avatar tree and own hashed image prefix, including orphans; replay is harmless', async () => {
  const state = fixture(); await state.api.saveStudentAvatar(await save());
  const ownPrefix = `student_avatar_thumbnails/v1/${createHash('sha256').update(uid).digest('hex')}/`;
  state.bucket.objects.set(`${ownPrefix}orphan.webp`, {});
  state.bucket.objects.set('student_avatar_thumbnails/v1/other/image.webp', {});
  state.bucket.objects.set(`${ownPrefix.slice(0, -1)}-neighbor/image.webp`, {});
  state.documents.set('student_avatars/other/requests/private', { keep: true });
  state.documents.delete(`users/${uid}`);
  const cleanup = createStudentAvatarDeletionHandler(state);
  const event = { id: 'deletion-event', params: { uid }, data: { data: () => ({ role: 'student' }) } };
  await cleanup(event); await cleanup(event);
  assert.equal([...state.documents.keys()].some(path => path === avatarPath || path.startsWith(`${avatarPath}/`)), false);
  assert.equal(state.documents.has('student_avatars/other/requests/private'), true);
  assert.equal([...state.bucket.objects.keys()].some(path => path.startsWith(ownPrefix)), false);
  assert.equal(state.bucket.objects.size, 2);
  assert.equal(state.documents.has(`student_avatar_deletions/${uid}`), false);
  assert.equal(state.documents.get(accountPath).balance, 1000);
});
test('deletion ignores teachers and recreated users; failed cleanup keeps a retryable lock and blocks new avatar writes', async () => {
  const state = fixture(); await state.api.saveStudentAvatar(await save());
  const cleanup = createStudentAvatarDeletionHandler(state);
  const event = { id: 'deletion-event', params: { uid }, data: { data: () => ({ role: 'student' }) } };
  await cleanup(event); assert.equal(state.documents.has(avatarPath), true); assert.equal(state.bucket.objects.size, 1);
  state.documents.delete(`users/${uid}`);
  await cleanup({ ...event, data: { data: () => ({ role: 'teacher' }) } }); assert.equal(state.documents.has(avatarPath), true);
  state.bucket.fail = true; await assert.rejects(cleanup(event));
  assert.equal(state.documents.has(`student_avatar_deletions/${uid}`), true);
  state.documents.set(`users/${uid}`, initialDocuments()[`users/${uid}`]);
  await assert.rejects(state.api.getStudentAvatar(req({})), reason('AVATAR_DELETION_PENDING'));
  state.documents.delete(`users/${uid}`); state.bucket.fail = false; await cleanup(event);
  assert.equal(state.documents.has(avatarPath), false); assert.equal(state.documents.has(`student_avatar_deletions/${uid}`), false);
});

}
module.exports = { fixture, initialDocuments, memoryBucket, uid, semesterId, accountPath, avatarPath, req, purchase, save, paid };
