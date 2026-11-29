import catalog from "../../../functions/avatarCatalog.json";

/**
 * Game effects of avatar items. The catalog lists them per item; the avatar
 * save function sums the worn items into `users/{uid}.avatarEffects`, and each
 * game reads that server record (bound to the saved look) instead of trusting
 * the browser. Caps mirror AVATAR_EFFECT_LIMITS in studentAvatarCatalog.js.
 */
export type AvatarEffectKind =
  | "yut-yut"
  | "yut-mo"
  | "yut-back"
  | "rhythm-perfect";
export interface AvatarEffect {
  kind: AvatarEffectKind;
  percent: number;
}
export type AvatarEffectValues = Partial<Record<AvatarEffectKind, number>>;

export const AVATAR_EFFECT_LIMITS: Readonly<Record<AvatarEffectKind, number>> =
  Object.freeze({
    "yut-yut": 30,
    "yut-mo": 30,
    "yut-back": 20,
    "rhythm-perfect": 20,
  });
const KINDS = Object.keys(AVATAR_EFFECT_LIMITS) as AvatarEffectKind[];

const EFFECT_TEXT: Record<AvatarEffectKind, (percent: number) => string> = {
  "yut-yut": (percent) => `윷놀이 윷 확률 ${percent}% 증가`,
  "yut-mo": (percent) => `윷놀이 모 확률 ${percent}% 증가`,
  "yut-back": (percent) => `윷놀이 빽도 확률 ${percent}% 증가`,
  "rhythm-perfect": (percent) =>
    `덩기덕 지화자 좋다! 판정 범위 ${percent}% 확대`,
};

export function describeAvatarEffect(effect: AvatarEffect) {
  return EFFECT_TEXT[effect.kind](effect.percent);
}

const SHORT_NAMES: Record<AvatarEffectKind, string> = {
  "yut-yut": "윷",
  "yut-mo": "모",
  "yut-back": "빽도",
  "rhythm-perfect": "지화자",
};
/** "모 +15%" for a card badge. */
export function shortAvatarEffect(effect: AvatarEffect) {
  return `${SHORT_NAMES[effect.kind]} +${effect.percent}%`;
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
  return KINDS.filter((kind) => totals[kind]).map((kind) => ({
    kind,
    percent: totals[kind]!,
  }));
}

/**
 * The effects of the user's saved avatar, from the profile document the app
 * already listens to. A record whose look no longer matches grants nothing.
 */
export function savedAvatarEffects(profile: unknown): AvatarEffectValues {
  const value = profile as
    | {
        avatar?: { lookHash?: unknown };
        avatarEffects?: {
          schemaVersion?: unknown;
          lookHash?: unknown;
          values?: unknown;
        };
      }
    | null
    | undefined;
  const record = value?.avatarEffects;
  if (
    !record ||
    record.schemaVersion !== 1 ||
    typeof record.lookHash !== "string" ||
    record.lookHash !== value?.avatar?.lookHash ||
    !record.values ||
    typeof record.values !== "object" ||
    Array.isArray(record.values)
  )
    return {};
  const values = record.values as Record<string, unknown>;
  const result: AvatarEffectValues = {};
  for (const kind of KINDS) {
    const percent = values[kind];
    if (Number.isSafeInteger(percent) && (percent as number) > 0)
      result[kind] = Math.min(AVATAR_EFFECT_LIMITS[kind], percent as number);
  }
  return result;
}
