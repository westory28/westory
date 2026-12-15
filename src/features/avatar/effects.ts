import catalog from "../../../functions/avatarCatalog.json";
import {
  AVATAR_EFFECT_KINDS,
  AVATAR_EFFECT_LIMITS,
  type AvatarEffect,
  type AvatarEffectKind,
  type AvatarEffectValues,
} from "./savedEffects";

/**
 * Catalog-side helpers for avatar game effects: what an item grants and how
 * the shop describes it. Games read the server record via ./savedEffects.
 */
export * from "./savedEffects";

const EFFECT_TEXT: Record<AvatarEffectKind, (percent: number) => string> = {
  "yut-geol": (percent) => `윷놀이 걸 확률 ${percent}% 증가`,
  "yut-yut": (percent) => `윷놀이 윷 확률 ${percent}% 증가`,
  "yut-mo": (percent) => `윷놀이 모 확률 ${percent}% 증가`,
  "yut-back": (percent) => `윷놀이 빽도 확률 ${percent}% 증가`,
  "yut-boost": (count) => `윷놀이 확률 올리기 ${count}번 추가`,
  "rhythm-perfect": (percent) =>
    `덩기덕 지화자 좋다! 판정 범위 ${percent}% 확대`,
  "rhythm-shield": (count) => `덩기덕 어이쿠 ${count}번 상쇄`,
};

export function describeAvatarEffect(effect: AvatarEffect) {
  return EFFECT_TEXT[effect.kind](effect.percent);
}

const SHORT_NAMES: Record<AvatarEffectKind, string> = {
  "yut-geol": "걸",
  "yut-yut": "윷",
  "yut-mo": "모",
  "yut-back": "빽도",
  "yut-boost": "확률 올리기",
  "rhythm-perfect": "지화자",
  "rhythm-shield": "어이쿠 상쇄",
};
/** "모 +15%", "어이쿠 상쇄 2번" or "확률 올리기 +1번" for a card badge. */
export function shortAvatarEffect(effect: AvatarEffect) {
  if (effect.kind === "yut-boost")
    return `${SHORT_NAMES[effect.kind]} +${effect.percent}번`;
  return effect.kind === "rhythm-shield"
    ? `${SHORT_NAMES[effect.kind]} ${effect.percent}번`
    : `${SHORT_NAMES[effect.kind]} +${effect.percent}%`;
}

type CatalogEntry = { id: string; effects?: AvatarEffect[] };
const effectsById = new Map(
  (catalog.items as CatalogEntry[])
    .filter((item) => Array.isArray(item.effects) && item.effects.length)
    .map((item) => [item.id, item.effects as AvatarEffect[]]),
);

/** The catalog effects of one item, in catalog order; empty for most items. */
export function avatarItemEffects(itemId: string): readonly AvatarEffect[] {
  return effectsById.get(itemId) ?? [];
}

/** The capped total over several worn items, in display order. */
export function sumAvatarEffects(itemIds: readonly string[]): AvatarEffect[] {
  const totals: AvatarEffectValues = {};
  for (const id of itemIds)
    for (const effect of avatarItemEffects(id))
      totals[effect.kind] = Math.min(
        AVATAR_EFFECT_LIMITS[effect.kind],
        (totals[effect.kind] ?? 0) + effect.percent,
      );
  return AVATAR_EFFECT_KINDS.filter((kind) => totals[kind]).map((kind) => ({
    kind,
    percent: totals[kind]!,
  }));
}
