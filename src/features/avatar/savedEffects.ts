/**
 * Game effects of avatar items, without the catalog: games read only the
 * record the avatar save function derived on the server. The catalog lists the
 * effects per item; the save function sums the worn items into
 * `users/{uid}.avatarEffects`, bound to the saved look. Caps mirror
 * AVATAR_EFFECT_LIMITS in functions/studentAvatarCatalog.js.
 */
export type AvatarEffectKind =
  | "yut-geol"
  | "yut-yut"
  | "yut-mo"
  | "yut-back"
  | "yut-boost"
  | "rhythm-perfect"
  | "rhythm-shield";
export interface AvatarEffect {
  kind: AvatarEffectKind;
  /**
   * A percentage, except "rhythm-shield", which counts misses forgiven, and
   * "yut-boost", which counts extra 확률 올리기 uses.
   */
  percent: number;
}
export type AvatarEffectValues = Partial<Record<AvatarEffectKind, number>>;

export const AVATAR_EFFECT_LIMITS: Readonly<Record<AvatarEffectKind, number>> =
  Object.freeze({
    "yut-geol": 30,
    "yut-yut": 30,
    "yut-mo": 30,
    "yut-back": 20,
    "yut-boost": 1,
    "rhythm-perfect": 20,
    "rhythm-shield": 3,
  });
export const AVATAR_EFFECT_KINDS = Object.keys(
  AVATAR_EFFECT_LIMITS,
) as AvatarEffectKind[];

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
  for (const kind of AVATAR_EFFECT_KINDS) {
    const percent = values[kind];
    if (Number.isSafeInteger(percent) && (percent as number) > 0)
      result[kind] = Math.min(AVATAR_EFFECT_LIMITS[kind], percent as number);
  }
  return result;
}

/** The yut set of the saved avatar, read from the same profile document. */
export const savedAvatarYut = (profile: unknown): unknown =>
  (profile as { avatar?: { look?: { yut?: unknown } } } | null | undefined)
    ?.avatar?.look?.yut;
