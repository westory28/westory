const { createHash } = require('node:crypto');
const catalog = require('./avatarCatalog.json');

const SLOTS = Object.freeze(['character', 'skinTone', 'faceShape', 'expression', 'hairStyle', 'hairTone', 'pose', 'top', 'bottom', 'shoes', 'accessory']);
// Optional look keys: further accessories worn with `accessory`, a background,
// a pet and the yut set thrown in 윷놀이 (game gear: never drawn on the avatar).
// A key is left out while it holds nothing, so a look without them
// keeps the eleven keys, and the hash, it had before they existed.
const NONE = 'mm-none';
const EXTRA_ACCESSORY_KEYS = Object.freeze(['accessoryTwo', 'accessoryThree', 'accessoryFour', 'accessoryFive']);
const ACCESSORY_KEYS = Object.freeze(['accessory', ...EXTRA_ACCESSORY_KEYS]);
const OPTIONAL_SLOTS = Object.freeze(['background', 'pet', 'yut']);
const LOOK_KEYS = Object.freeze([...SLOTS, ...EXTRA_ACCESSORY_KEYS, ...OPTIONAL_SLOTS]);
const ITEM_SLOTS = Object.freeze([...SLOTS, ...OPTIONAL_SLOTS]);
// One accessory per place it is worn: two hats, two pairs of glasses or two
// hairpins in one bun are never worn together; anything else may be.
const WEAR_ZONES = Object.freeze(['head', 'eyes', 'back', 'side', 'pin']);
const PET_MIN_PRICE = 1000;
const slotForKey = key => ACCESSORY_KEYS.includes(key) ? 'accessory' : key;
const PURCHASE_TIER_CODES = Object.freeze(['tier_1', 'tier_2', 'tier_3', 'tier_4', 'tier_5']);
const itemMinPurchaseTier = item => item.minPurchaseTier ?? 'tier_1';
// Game effects of worn items, in percent; 'rhythm-shield' counts the 어이쿠
// a run cancels and 'yut-boost' extra 확률 올리기 uses per match. The caps equal YUT_EFFECT_LIMITS in yutCore.mjs,
// RHYTHM_EFFECT_LIMIT and RHYTHM_SHIELD_LIMIT in rhythmCore.ts (checked by
// tests); the games cap again when they read a saved record.
const AVATAR_EFFECT_LIMITS = Object.freeze({ 'yut-geol': 30, 'yut-yut': 30, 'yut-mo': 30, 'yut-back': 20, 'yut-boost': 1, 'rhythm-perfect': 20, 'rhythm-shield': 3 });
// One item, one game: effects only add up inside a single game. The pets sold
// before 2026-12-15 keep the effects their owners paid for.
const effectGame = kind => kind.slice(0, kind.indexOf('-'));
const MIXED_GAME_ITEMS = new Set(['jangseung', 'dolhareubang', 'sapsal', 'bulgasari', 'cheongnyong', 'baekho', 'jujak', 'hyeonmu'].map(name => `minimi-pet-${name}`));
const validEffects = effects => effects === undefined || (Array.isArray(effects) && effects.length <= 3
  && new Set(effects.map(effect => effect?.kind)).size === effects.length
  && effects.every(effect => effect && Object.keys(effect).length === 2 && Object.hasOwn(AVATAR_EFFECT_LIMITS, effect.kind)
    && Number.isSafeInteger(effect.percent) && effect.percent >= 1 && effect.percent <= AVATAR_EFFECT_LIMITS[effect.kind]));
const items = new Map();
const itemIdFor = (slot, value) => `minimi-${slot}-${String(value).replace(/^mm-/, '')}`;
const itemMetadata = item => ({
  label: item.label,
  gender: item.gender ?? (item.characters.length === 1 ? item.characters[0] : 'unisex'),
  description: item.description ?? '',
});
const freeClothingItemIds = new Set(catalog.freeClothingItemIds);
// Pets are always sold; their price never drops below PET_MIN_PRICE.
const itemPricePolicy = item => ['top', 'bottom'].includes(item.slot)
  ? (freeClothingItemIds.has(item.id) ? 'free' : 'paid')
  : item.slot === 'pet' && item.value !== NONE ? 'paid' : null;
// A pet's own floor (the 사신 keep 2000) or the general pet floor.
const petMinPrice = item => item.minPrice ?? PET_MIN_PRICE;
const effectiveAvatarPrice = (item, override) => {
  const policy = itemPricePolicy(item);
  if (policy === 'free') return 0;
  if (policy === 'paid' && override === 0) return item.price;
  // A pet is never sold below its floor, whatever price is set for it.
  if (item.slot === 'pet' && item.value !== NONE) return Math.max(petMinPrice(item), override ?? item.price);
  return override ?? item.price;
};
const catalogOrder = new Map(catalog.items.map((item, index) => [item.id, index]));
for (const item of catalog.items) {
  if (!ITEM_SLOTS.includes(item.slot) || item.id !== itemIdFor(item.slot, item.value) || items.has(item.id)
    || (item.slot === 'accessory' && (item.value === NONE ? item.wearZone !== undefined : !WEAR_ZONES.includes(item.wearZone)))
    || (item.slot !== 'accessory' && item.wearZone !== undefined)
    || (item.minPrice !== undefined && (item.slot !== 'pet' || item.value === NONE || !Number.isSafeInteger(item.minPrice)
      || item.minPrice < PET_MIN_PRICE))
    || (item.slot === 'pet' && item.value !== NONE && item.price < petMinPrice(item))
    || !PURCHASE_TIER_CODES.includes(itemMinPurchaseTier(item))
    || !Number.isSafeInteger(item.price) || item.price < 0 || !Array.isArray(item.characters)
    || (itemPricePolicy(item) === 'free' ? item.price !== 0 : itemPricePolicy(item) === 'paid' && item.price === 0)
    || !item.characters.length || item.characters.some(value => !['girl', 'boy'].includes(value))
    || !validEffects(item.effects)
    || (!MIXED_GAME_ITEMS.has(item.id) && new Set((item.effects || []).map(effect => effectGame(effect.kind))).size > 1)) {
    throw new Error('Invalid server avatar catalog');
  }
  items.set(item.id, Object.freeze(item));
}
for (const slot of OPTIONAL_SLOTS) {
  if (items.get(itemIdFor(slot, NONE))?.price !== 0) throw new Error('Invalid server avatar catalog');
}
const defaultLook = (character = 'girl') => Object.fromEntries(SLOTS.map(slot => {
  const preferred = slot === 'hairStyle' ? catalog.defaultHairStyle[character] : catalog.defaultClothing[slot];
  const item = catalog.items.find(entry => entry.slot === slot && entry.price === 0
    && entry.characters.includes(character) && (slot !== 'character' || entry.value === character)
    && (!preferred || entry.value === preferred));
  if (!item) throw new Error(`Missing free avatar slot: ${slot}`);
  return [slot, item.value];
}));
// Returns the canonical look: worn accessories in catalog order from
// `accessory` on, and no optional key that holds nothing.
const validateLook = (look, ownedItemIds) => {
  if (!look || typeof look !== 'object' || Array.isArray(look)
    || Object.keys(look).some(key => !LOOK_KEYS.includes(key)) || SLOTS.some(slot => !Object.hasOwn(look, slot))
    || !['girl', 'boy'].includes(look.character)) return null;
  const owned = ownedItemIds === undefined ? null : new Set(ownedItemIds);
  const itemFor = key => {
    if (typeof look[key] !== 'string') return null;
    const item = items.get(itemIdFor(slotForKey(key), look[key]));
    return !item || !item.characters.includes(look.character) || (owned && item.price > 0 && !owned.has(item.id)) ? null : item;
  };
  const result = {};
  for (const slot of SLOTS) {
    if (slot === 'accessory') continue;
    const item = itemFor(slot);
    if (!item) return null;
    result[slot] = item.value;
  }
  const worn = [];
  for (const key of ACCESSORY_KEYS) {
    if (!Object.hasOwn(look, key)) continue;
    const item = itemFor(key);
    if (!item) return null;
    if (item.value !== NONE) worn.push(item);
  }
  if (new Set(worn.map(item => item.wearZone)).size !== worn.length) return null;
  worn.sort((left, right) => catalogOrder.get(left.id) - catalogOrder.get(right.id));
  result.accessory = worn[0]?.value ?? NONE;
  worn.slice(1).forEach((item, index) => { result[EXTRA_ACCESSORY_KEYS[index]] = item.value; });
  for (const slot of OPTIONAL_SLOTS) {
    if (!Object.hasOwn(look, slot)) continue;
    const item = itemFor(slot);
    if (!item) return null;
    if (item.value !== NONE) result[slot] = item.value;
  }
  return result;
};
// The catalog item IDs a look wears, one per key it holds.
const lookItemIds = look => LOOK_KEYS.filter(key => typeof look?.[key] === 'string').map(key => itemIdFor(slotForKey(key), look[key]));
// Editing eligibility follows the administrator's current gender setting. Keep
// this separate from stored/public validation so older saved looks still render.
const canWearItem = (item, character, metadata = {}) => {
  if (!item || !item.characters.includes(character)) return false;
  if (item.slot === 'character') return item.value === character;
  const gender = metadata[item.id]?.gender ?? itemMetadata(item).gender;
  return gender === 'unisex' || gender === character;
};
const validateWearableLook = (look, metadata = {}) => {
  const validated = validateLook(look);
  return validated && lookItemIds(validated).every(id => canWearItem(items.get(id), validated.character, metadata))
    ? validated : null;
};
// Retired generations must never reconnect through a per-slot fallback.
const restoreStoredLook = look => validateLook(look);
// An optional key enters the hash only while it holds something.
const lookHash = look => createHash('sha256').update(JSON.stringify(LOOK_KEYS
  .filter(key => SLOTS.includes(key) || (typeof look[key] === 'string' && look[key] !== NONE))
  .map(key => [key, look[key]]))).digest('hex');
// Summed over the worn items and capped per kind; keys are sorted so equal
// looks store equal records. Bound to the look hash it was derived from.
const avatarEffectsForLook = look => {
  const totals = {};
  for (const id of lookItemIds(look)) {
    for (const effect of items.get(id)?.effects || []) {
      totals[effect.kind] = Math.min(AVATAR_EFFECT_LIMITS[effect.kind], (totals[effect.kind] || 0) + effect.percent);
    }
  }
  return Object.fromEntries(Object.keys(totals).sort().map(kind => [kind, totals[kind]]));
};
const avatarEffectsRecord = look => ({ schemaVersion: 1, catalogVersion: catalog.version, lookHash: lookHash(look), values: avatarEffectsForLook(look) });
const sanitizePublicAvatar = value => {
  if (!value || value.schemaVersion !== 1 || value.catalogVersion !== catalog.version
    || !Number.isSafeInteger(value.revision) || value.revision < 1) return null;
  const look = restoreStoredLook(value.look);
  if (!look || value.lookHash !== lookHash(value.look)) return null;
  const currentHash = lookHash(look);
  const result = { schemaVersion: 1, catalogVersion: catalog.version, look, revision: value.revision, lookHash: currentHash };
  // Only the server's immutable object namespace is eligible for public projection.
  if (currentHash === value.lookHash && typeof value.thumbnailUrl === 'string' && value.thumbnailUrl.length < 1024
    && /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/student_avatar_thumbnails%2Fv2%2F[a-f0-9]{64}%2F[a-f0-9]{64}\.webp\?alt=media&token=[a-f0-9-]{36}$/.test(value.thumbnailUrl)) {
    result.thumbnailUrl = value.thumbnailUrl;
  }
  return result;
};

module.exports = { AVATAR_EFFECT_LIMITS, MIXED_GAME_ITEMS, effectGame, avatarEffectsForLook, avatarEffectsRecord, SLOTS, LOOK_KEYS, ACCESSORY_KEYS, OPTIONAL_SLOTS, ITEM_SLOTS, WEAR_ZONES, PET_MIN_PRICE, petMinPrice, slotForKey, lookItemIds, PURCHASE_TIER_CODES, itemMinPurchaseTier, catalog, items, itemIdFor, itemMetadata, itemPricePolicy, effectiveAvatarPrice, defaultLook, validateLook, canWearItem, validateWearableLook, restoreStoredLook, lookHash, sanitizePublicAvatar };
