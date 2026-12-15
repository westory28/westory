import catalog from "../../../functions/avatarCatalog.json";

export type AvatarCharacter = "girl" | "boy";
export type AvatarItemGender = AvatarCharacter | "unisex";
export type AvatarAccessoryGroup = "hat" | "accessory" | "glasses" | "wings";
/** Where an accessory is worn; one accessory per place (never two hats). */
export type AvatarWearZone = "head" | "eyes" | "back" | "side" | "pin";
export const AVATAR_PURCHASE_TIERS = [
  { code: "tier_1", label: "노비 이상" },
  { code: "tier_2", label: "상민 이상" },
  { code: "tier_3", label: "중인 이상" },
  { code: "tier_4", label: "양반 이상" },
  { code: "tier_5", label: "왕실" },
] as const;
export type AvatarPurchaseTier = (typeof AVATAR_PURCHASE_TIERS)[number]["code"];
export const isAvatarPurchaseTier = (
  value: unknown,
): value is AvatarPurchaseTier =>
  AVATAR_PURCHASE_TIERS.some((tier) => tier.code === value);
export const normalizeAvatarPurchaseTiers = (
  value: unknown,
): AvatarPurchaseTier[] | null =>
  Array.isArray(value) &&
  value.length <= AVATAR_PURCHASE_TIERS.length &&
  value.every(isAvatarPurchaseTier)
    ? [...new Set(value)]
    : null;
export const avatarPurchaseTierLabel = (tier: AvatarPurchaseTier) =>
  AVATAR_PURCHASE_TIERS.find((entry) => entry.code === tier)!.label;
export interface AvatarItemMetadata {
  label: string;
  gender: AvatarItemGender;
  description: string;
}
type AvatarBaseLook = {
  character: AvatarCharacter;
  skinTone: string;
  faceShape: string;
  expression: string;
  hairStyle: string;
  hairTone: string;
  pose: string;
  top: string;
  bottom: string;
  shoes: string;
  accessory: string;
};
/**
 * Optional look keys, left out while they hold nothing (as the server stores
 * them): further accessories worn with `accessory` in catalog order, a
 * background, a pet and the yut set thrown in 윷놀이 (game gear, never drawn
 * on the avatar). Looks without them keep their earlier shape and hash.
 */
export const EXTRA_ACCESSORY_KEYS = [
  "accessoryTwo",
  "accessoryThree",
  "accessoryFour",
  "accessoryFive",
] as const;
export const ACCESSORY_KEYS = ["accessory", ...EXTRA_ACCESSORY_KEYS] as const;
export const OPTIONAL_AVATAR_SLOTS = ["background", "pet", "yut"] as const;
export type AvatarAccessoryKey = (typeof ACCESSORY_KEYS)[number];
export type AvatarOptionalSlot = (typeof OPTIONAL_AVATAR_SLOTS)[number];
export type AvatarLook = AvatarBaseLook &
  Partial<
    Record<(typeof EXTRA_ACCESSORY_KEYS)[number] | AvatarOptionalSlot, string>
  >;
/** A catalog slot: what an item is. Accessory keys all hold accessory items. */
export type AvatarSlot = keyof AvatarBaseLook | AvatarOptionalSlot;
export const AVATAR_NONE = "mm-none";
export const PET_MIN_PRICE = 1000;
export interface AvatarItem {
  id: string;
  slot: AvatarSlot;
  value: string;
  label: string;
  price: number;
  tier: "basic" | "premium";
  characters: AvatarCharacter[];
  color?: string;
  /** Wearable gender; characters also limits rendering compatibility. */
  gender?: AvatarItemGender;
  accessoryGroup?: AvatarAccessoryGroup;
  wearZone?: AvatarWearZone;
  /** A seasonal line shown together in the shop. */
  season?: "christmas";
  /** A pet's lowest allowed price when above PET_MIN_PRICE. */
  minPrice?: number;
  description?: string;
  minPurchaseTier?: AvatarPurchaseTier;
}
export const avatarItemPurchaseTier = (item: AvatarItem): AvatarPurchaseTier =>
  item.price === 0 ? "tier_1" : (item.minPurchaseTier ?? "tier_1");
export const canPurchaseAvatarItem = (
  item: AvatarItem,
  allowedPurchaseTiers: readonly AvatarPurchaseTier[] | null | undefined,
): boolean => {
  const minimum = avatarItemPurchaseTier(item);
  if (item.price === 0 || minimum === "tier_1") return true;
  return allowedPurchaseTiers?.includes(minimum) === true;
};
export interface AvatarPublic {
  schemaVersion: number;
  catalogVersion: number;
  look: AvatarLook;
  revision: number;
  lookHash: string;
  thumbnailUrl?: string;
}
export interface AvatarState extends AvatarPublic {
  ownedItemIds: string[];
  requiresThumbnailRefresh?: boolean;
}
export const AVATAR_CATALOG_VERSION = catalog.version;
export const AVATAR_PRICING_POLICY_VERSION = catalog.pricingPolicyVersion;
export const AVATAR_ITEMS = catalog.items as AvatarItem[];
const freeClothingItemIds = new Set(catalog.freeClothingItemIds);
export const avatarItemPricePolicy = (
  item: AvatarItem,
): "free" | "paid" | null =>
  item.slot === "top" || item.slot === "bottom"
    ? freeClothingItemIds.has(item.id)
      ? "free"
      : "paid"
    : item.slot === "pet" && item.value !== AVATAR_NONE
      ? "paid"
      : null;
/** A pet's own floor (the 사신 keep 2000) or the general pet floor. */
export const avatarPetMinPrice = (item: AvatarItem) =>
  item.minPrice ?? PET_MIN_PRICE;
export const effectiveAvatarItemPrice = (
  item: AvatarItem,
  override?: number,
): number => {
  const policy = avatarItemPricePolicy(item);
  if (policy === "free") return 0;
  if (policy === "paid" && override === 0) return item.price;
  const price =
    Number.isSafeInteger(override) && override! >= 0 && override! <= 1_000_000
      ? override!
      : item.price;
  // A pet is never sold below its floor, whatever price is set for it.
  return item.slot === "pet" && item.value !== AVATAR_NONE
    ? Math.max(avatarPetMinPrice(item), price)
    : price;
};
export const avatarItemGender = (item: AvatarItem): AvatarItemGender =>
  item.gender ?? (item.characters.length === 1 ? item.characters[0] : "unisex");
export const canWearAvatarItem = (
  item: AvatarItem,
  character: AvatarCharacter,
) =>
  item.characters.includes(character) &&
  (item.slot === "character"
    ? item.value === character
    : avatarItemGender(item) === "unisex" ||
      avatarItemGender(item) === character);
export const AVATAR_ACCESSORY_GROUPS = [
  { key: "all", label: "장식 전체" },
  { key: "hat", label: "모자" },
  { key: "accessory", label: "액세서리" },
  { key: "glasses", label: "안경" },
  { key: "wings", label: "날개" },
] as const;
export const avatarAccessoryGroup = (item: AvatarItem): AvatarAccessoryGroup =>
  item.accessoryGroup ?? "accessory";
export const avatarItemMetadata = (item: AvatarItem): AvatarItemMetadata => ({
  label: item.label,
  gender: avatarItemGender(item),
  description: item.description ?? "",
});
/** Apply the server's shop fields without changing IDs, geometry or ownership. */
export const applyAvatarCatalogSettings = (
  item: AvatarItem,
  settings: {
    prices: Record<string, number>;
    metadata?: Record<string, AvatarItemMetadata>;
    purchaseTiers?: Record<string, AvatarPurchaseTier>;
  },
): AvatarItem => {
  const price = effectiveAvatarItemPrice(item, settings.prices[item.id]);
  return {
    ...item,
    ...avatarItemMetadata(item),
    ...settings.metadata?.[item.id],
    price,
    minPurchaseTier:
      price === 0
        ? "tier_1"
        : (settings.purchaseTiers?.[item.id] ?? avatarItemPurchaseTier(item)),
  };
};
export const AVATAR_SLOTS: { key: AvatarSlot; label: string; icon: string }[] =
  [
    { key: "character", label: "캐릭터", icon: "fa-user" },
    { key: "hairStyle", label: "헤어", icon: "fa-scissors" },
    { key: "expression", label: "표정", icon: "fa-face-smile" },
    { key: "skinTone", label: "피부", icon: "fa-hand" },
    { key: "top", label: "상의", icon: "fa-shirt" },
    { key: "bottom", label: "하의", icon: "fa-layer-group" },
    { key: "shoes", label: "신발", icon: "fa-shoe-prints" },
    { key: "accessory", label: "장식", icon: "fa-star" },
    { key: "background", label: "배경", icon: "fa-image" },
    { key: "pet", label: "펫", icon: "fa-paw" },
    // Gear for the games. Another game adds its own slot beside the yut sets.
    { key: "yut", label: "게임", icon: "fa-gamepad" },
    { key: "hairTone", label: "염색", icon: "fa-palette" },
    { key: "faceShape", label: "얼굴형", icon: "fa-circle-user" },
    { key: "pose", label: "포즈", icon: "fa-person" },
  ];
export const defaultAvatarLook = (
  character: AvatarCharacter = "girl",
): AvatarLook => ({
  character,
  skinTone: "mm-ivory",
  faceShape: "mm-round",
  expression: "mm-smile",
  hairStyle: character === "boy" ? "mm-parted" : "mm-bob",
  hairTone: "mm-ink",
  pose: "mm-idle",
  top: catalog.defaultClothing.top,
  bottom: catalog.defaultClothing.bottom,
  shoes: "mm-sneakers-white",
  accessory: "mm-none",
});
/** The value a look holds for a catalog slot; an absent optional slot is none. */
export const lookSlotValue = (look: AvatarLook, slot: AvatarSlot): string =>
  (look as Record<string, string | undefined>)[slot] ?? AVATAR_NONE;
export const itemForLook = (look: AvatarLook, slot: AvatarSlot) =>
  AVATAR_ITEMS.find(
    (item) =>
      item.slot === slot &&
      item.value === lookSlotValue(look, slot) &&
      item.characters.includes(look.character),
  );
/** Accessory values worn, `accessory` first; "mm-none" is left out. */
export const wornAccessoryValues = (look: AvatarLook): string[] =>
  ACCESSORY_KEYS.map((key) => look[key]).filter(
    (value): value is string => Boolean(value) && value !== AVATAR_NONE,
  );
const findItem = (
  items: readonly AvatarItem[],
  slot: AvatarSlot,
  value: string,
  character: AvatarCharacter,
) =>
  items.find(
    (item) =>
      item.slot === slot &&
      item.value === value &&
      item.characters.includes(character),
  );
/** Every catalog item a look wears: one per slot, each accessory, bg and pet. */
export const lookItems = (
  look: AvatarLook,
  items: readonly AvatarItem[] = AVATAR_ITEMS,
): (AvatarItem | undefined)[] => [
  ...AVATAR_SLOTS.filter(({ key }) => key !== "accessory").map(({ key }) =>
    findItem(items, key, lookSlotValue(look, key), look.character),
  ),
  ...(wornAccessoryValues(look).length
    ? wornAccessoryValues(look)
    : [AVATAR_NONE]
  ).map((value) => findItem(items, "accessory", value, look.character)),
];
export const avatarWearZone = (item: AvatarItem): AvatarWearZone | null =>
  item.slot === "accessory" && item.value !== AVATAR_NONE
    ? (item.wearZone ?? null)
    : null;
const catalogIndex = new Map(
  AVATAR_ITEMS.map((item, index) => [item.id, index]),
);
/**
 * The server's canonical form: worn accessories in catalog order from
 * `accessory` on, one per wear zone (a later one replaces an earlier one), and
 * no optional key that holds nothing. Unknown values are kept for the caller.
 */
export const normalizeAvatarLook = (look: AvatarLook): AvatarLook => {
  const zones = new Map<string, string>();
  const unknown: string[] = [];
  for (const value of wornAccessoryValues(look)) {
    const item = findItem(AVATAR_ITEMS, "accessory", value, look.character);
    const zone = item ? avatarWearZone(item) : null;
    if (zone) zones.set(zone, value);
    else if (!unknown.includes(value)) unknown.push(value);
  }
  const worn = [...zones.values()]
    .sort(
      (left, right) =>
        (catalogIndex.get(`minimi-accessory-${left.replace(/^mm-/, "")}`) ??
          0) -
        (catalogIndex.get(`minimi-accessory-${right.replace(/^mm-/, "")}`) ??
          0),
    )
    .concat(unknown);
  const next = { ...look } as Record<string, string | undefined>;
  for (const key of [...ACCESSORY_KEYS, ...OPTIONAL_AVATAR_SLOTS])
    delete next[key];
  const result = next as AvatarLook;
  result.accessory = worn[0] ?? AVATAR_NONE;
  worn.slice(1, ACCESSORY_KEYS.length).forEach((value, index) => {
    result[EXTRA_ACCESSORY_KEYS[index]] = value;
  });
  for (const slot of OPTIONAL_AVATAR_SLOTS) {
    const value = look[slot];
    if (value && value !== AVATAR_NONE) result[slot] = value;
  }
  return result;
};
const COMPARED_LOOK_KEYS = [
  ...Object.keys(defaultAvatarLook()),
  ...EXTRA_ACCESSORY_KEYS,
  ...OPTIONAL_AVATAR_SLOTS,
] as const;
/** Same outfit, whatever the key order; an absent optional key equals none. */
export const sameAvatarLook = (left: AvatarLook, right: AvatarLook) =>
  COMPARED_LOOK_KEYS.every(
    (key) =>
      ((left as Record<string, string | undefined>)[key] ?? AVATAR_NONE) ===
      ((right as Record<string, string | undefined>)[key] ?? AVATAR_NONE),
  );
export const ownsAvatarItem = (item: AvatarItem, owned: readonly string[]) =>
  item.price === 0 || owned.includes(item.id);
export const unownedAvatarItems = (
  look: AvatarLook,
  owned: readonly string[],
) =>
  lookItems(look).filter((item): item is AvatarItem =>
    Boolean(item && !ownsAvatarItem(item, owned)),
  );
/** Accessories toggle: a new one replaces only the one worn in its place. */
export const isAvatarItemWorn = (look: AvatarLook, item: AvatarItem) =>
  item.slot === "accessory"
    ? item.value === AVATAR_NONE
      ? wornAccessoryValues(look).length === 0
      : wornAccessoryValues(look).includes(item.value)
    : lookSlotValue(look, item.slot) === item.value;
export const selectAvatarItem = (
  look: AvatarLook,
  item: AvatarItem,
  items: readonly AvatarItem[] = AVATAR_ITEMS,
): AvatarLook => {
  if (item.slot !== "character" && !canWearAvatarItem(item, look.character))
    return look;
  if (item.slot === "accessory") {
    const zone = avatarWearZone(item);
    const kept =
      item.value === AVATAR_NONE
        ? []
        : wornAccessoryValues(look).filter((value) => {
            if (value === item.value) return false;
            const worn = findItem(items, "accessory", value, look.character);
            return !worn || avatarWearZone(worn) !== zone;
          });
    const toggledOff = wornAccessoryValues(look).includes(item.value);
    const next = { ...look } as AvatarLook;
    for (const key of EXTRA_ACCESSORY_KEYS) delete next[key];
    const values =
      toggledOff || item.value === AVATAR_NONE ? kept : [...kept, item.value];
    next.accessory = values[0] ?? AVATAR_NONE;
    values.slice(1).forEach((value, index) => {
      next[EXTRA_ACCESSORY_KEYS[index]] = value;
    });
    return normalizeAvatarLook(next);
  }
  const next = { ...look, [item.slot]: item.value } as AvatarLook;
  return item.slot === "character"
    ? reconcileAvatarLook(next, items)
    : normalizeAvatarLook(next);
};

/** Repair only the editing draft; historical records and ownership stay intact. */
export const reconcileAvatarLook = (
  look: AvatarLook,
  items: readonly AvatarItem[] = AVATAR_ITEMS,
): AvatarLook => {
  const fallback = defaultAvatarLook(look.character);
  let next = look;
  for (const { key } of AVATAR_SLOTS) {
    if (key === "accessory") continue;
    const candidates = items.filter(
      (item) => item.slot === key && canWearAvatarItem(item, look.character),
    );
    if (candidates.some((item) => item.value === lookSlotValue(look, key)))
      continue;
    if ((OPTIONAL_AVATAR_SLOTS as readonly string[]).includes(key)) {
      if (next === look) next = { ...look };
      delete (next as Record<string, unknown>)[key];
      continue;
    }
    const base = key as keyof AvatarBaseLook;
    const replacement =
      candidates.find(
        (item) => item.value === fallback[base] && item.price === 0,
      ) ??
      candidates.find((item) => item.price === 0) ??
      candidates.find((item) => item.value === fallback[base]) ??
      candidates[0];
    if (replacement && replacement.value !== look[base]) {
      if (next === look) next = { ...look };
      next[base] = replacement.value as never;
    }
  }
  // Accessories the character cannot wear are taken off; the rest stay.
  const worn = wornAccessoryValues(next);
  const wearable = worn.filter((value) =>
    items.some(
      (item) =>
        item.slot === "accessory" &&
        item.value === value &&
        canWearAvatarItem(item, look.character),
    ),
  );
  if (wearable.length !== worn.length || next.accessory === undefined) {
    const repaired = { ...next } as AvatarLook;
    for (const key of EXTRA_ACCESSORY_KEYS) delete repaired[key];
    repaired.accessory = wearable[0] ?? AVATAR_NONE;
    wearable.slice(1).forEach((value, index) => {
      repaired[EXTRA_ACCESSORY_KEYS[index]] = value;
    });
    next = normalizeAvatarLook(repaired);
  }
  return next;
};

// A retired catalog is a reset, never a partial migration of the old character.
export const restoreAvatarLook = (
  look: AvatarLook,
  catalogVersion = AVATAR_CATALOG_VERSION,
): AvatarLook => {
  if (catalogVersion !== AVATAR_CATALOG_VERSION) return defaultAvatarLook();
  const next = { ...look } as Record<string, string | undefined>;
  const fallback = defaultAvatarLook(look.character);
  for (const { key } of AVATAR_SLOTS) {
    if (key === "accessory" || itemForLook(look, key)) continue;
    if ((OPTIONAL_AVATAR_SLOTS as readonly string[]).includes(key))
      delete next[key];
    else next[key] = fallback[key as keyof AvatarBaseLook];
  }
  const known = wornAccessoryValues(look).filter((value) =>
    findItem(AVATAR_ITEMS, "accessory", value, look.character),
  );
  for (const key of EXTRA_ACCESSORY_KEYS) delete next[key];
  next.accessory = known[0] ?? AVATAR_NONE;
  known.slice(1).forEach((value, index) => {
    next[EXTRA_ACCESSORY_KEYS[index]] = value;
  });
  return normalizeAvatarLook(next as AvatarLook);
};

export const isCurrentAvatar = (
  avatar: { catalogVersion?: number; thumbnailUrl?: string } | null | undefined,
): boolean => avatar?.catalogVersion === AVATAR_CATALOG_VERSION;

export const restoreAvatarState = (state: AvatarState): AvatarState => {
  if (!isCurrentAvatar(state)) {
    return {
      schemaVersion: 1,
      catalogVersion: AVATAR_CATALOG_VERSION,
      look: defaultAvatarLook(),
      revision: state.revision,
      lookHash: "",
      ownedItemIds: [],
    };
  }
  return {
    ...state,
    look: restoreAvatarLook(state.look, state.catalogVersion),
    ownedItemIds: state.ownedItemIds.filter((id) =>
      AVATAR_ITEMS.some((item) => item.id === id),
    ),
  };
};
