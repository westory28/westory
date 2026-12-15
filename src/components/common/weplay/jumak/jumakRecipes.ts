// 빵주모의 주막: menu data shared by the game screen and the trusted server
// replay (scripts/generate-jumak-core.mjs copies this file to functions/).
// Keep this file free of imports and browser APIs.
//
// The kitchen: a big cauldron (가마솥) sits in the stove's large hole and the
// griddle (번철) on the small hole, both from the start. A dish cooked in its
// own earthen pot (뚝배기) puts that pot on the small hole instead; the 번철
// waits on the wall until the 뚝배기 is lifted off. Each hole has its own fire
// mouth. Serving dishes go on the mat, then to the guest.
//
// To add a dish:
// 1. Reuse ingredients below, or add a new one here. A new ingredient needs a
//    picture public/assets/weplay/jumak/v1/ing-<id>.webp (150px on its long
//    side, transparent) listed in jumakSprites.ts and a place on the shelves
//    (SHELF in JumakKitchen.tsx); liquids also get a colour in POOL in
//    JumakArt.tsx. See docs/reviews/bbang-jumak-20261206.md for the art steps.
// 2. Add the dish to JUMAK_DISHES. Steps run in order; "serve" is implicit.
//    A dish cooked in 뚝배기 starts with a "pot" step and is served in it, so
//    it has no "vessel" step. The 번철 is always on the stove: no step.
//    Add its finished picture dish-<id>.webp (same width rule as the others);
//    until then the dish shows no picture.
// 3. Raise JUMAK_RULES_VERSION whenever the menu changes (a dish added,
//    removed or reordered, or a dish's steps, timings or points changed)
//    or the round length (JUMAK_ROUND_MS in jumakCore.ts) changes:
//    mixed-mode orders are drawn from this list, so a screen opened before the
//    update must not submit runs the server would score differently.
// 4. Run `node scripts/generate-jumak-core.mjs` and `node scripts/verify-jumak-core.mjs`.

export const JUMAK_RULES_VERSION = 4;

export const JUMAK_INGREDIENTS = [
  { id: "rice", name: "밥" },
  { id: "namul", name: "나물" },
  { id: "egg", name: "달걀 지단" },
  { id: "gochujang", name: "고추장" },
  { id: "sesame-oil", name: "참기름" },
  { id: "broth", name: "육수" },
  { id: "garaetteok", name: "가래떡" },
  { id: "green-onion", name: "파" },
  { id: "beef", name: "소고기" },
  { id: "shiitake", name: "표고버섯" },
  { id: "soy-sauce", name: "간장" },
  { id: "batter", name: "부침 반죽" },
  { id: "seafood", name: "해물" },
  { id: "chicken", name: "영계" },
  { id: "glutinous-rice", name: "찹쌀" },
  { id: "ginseng", name: "인삼" },
  { id: "jujube", name: "대추" },
  { id: "garlic", name: "마늘" },
] as const;

/** Dishes the food is served in, placed on the counter. */
export const JUMAK_VESSELS = [
  { id: "brass-bowl", name: "놋그릇" },
  { id: "porcelain-bowl", name: "사발" },
  { id: "ttukbaegi", name: "뚝배기" },
  { id: "plate", name: "접시" },
] as const;

/** Pots on the stove. The cauldron never moves; the others go on the small hole. */
export const JUMAK_COOKWARE = [
  { id: "gamasot", name: "가마솥" },
  { id: "beoncheol", name: "번철" },
  { id: "ttukbaegi", name: "뚝배기" },
] as const;

export type JumakIngredientId = (typeof JUMAK_INGREDIENTS)[number]["id"];
export type JumakVesselId = (typeof JUMAK_VESSELS)[number]["id"];
export type JumakCookwareId = (typeof JUMAK_COOKWARE)[number]["id"];
/**
 * boil and stir-fry run from lighting the fire to ladling the food out;
 * pan-fry runs from lighting the fire to flipping, flip from flipping to
 * taking it off the griddle.
 */
export type JumakCookAction = "boil" | "stir-fry" | "pan-fry" | "flip";

export const JUMAK_COOK_LABELS: Record<JumakCookAction, string> = {
  boil: "끓이기",
  "stir-fry": "볶기",
  "pan-fry": "부치기",
  flip: "뒤집어 굽기",
};

export type JumakStep =
  /** A serving dish onto the counter. */
  | { kind: "vessel"; vessel: JumakVesselId }
  /** 번철 or 뚝배기 onto the small hole. */
  | { kind: "pot"; cookware: Exclude<JumakCookwareId, "gamasot"> }
  /** An ingredient into the pot on the stove. */
  | { kind: "add"; ingredient: JumakIngredientId }
  /** An ingredient onto the serving dish. */
  | { kind: "top"; ingredient: JumakIngredientId }
  /** durationMs is the time from its start to "just right". */
  | { kind: "cook"; action: JumakCookAction; durationMs: number }
  | { kind: "mix"; strokes: number };

export interface JumakDish {
  id: string;
  name: string;
  stars: 1 | 2 | 3;
  /** Points for a dish with no mistakes, before the speed bonus. */
  base: number;
  /** Serving within parMs earns a speed bonus; parMs/2 or faster earns all of it. */
  parMs: number;
  /** The pot it is cooked in, or null for a dish only put together. */
  cookware: JumakCookwareId | null;
  steps: readonly JumakStep[];
}

const vessel = (id: JumakVesselId): JumakStep => ({ kind: "vessel", vessel: id });
const pot = (id: "beoncheol" | "ttukbaegi"): JumakStep => ({ kind: "pot", cookware: id });
const add = (ingredient: JumakIngredientId): JumakStep => ({ kind: "add", ingredient });
const top = (ingredient: JumakIngredientId): JumakStep => ({ kind: "top", ingredient });
const cook = (action: JumakCookAction, durationMs: number): JumakStep => ({
  kind: "cook",
  action,
  durationMs,
});

export const JUMAK_DISHES: readonly JumakDish[] = [
  {
    id: "bibimbap",
    name: "비빔밥",
    stars: 1,
    base: 100,
    parMs: 11_000,
    cookware: null,
    steps: [
      vessel("brass-bowl"),
      top("rice"),
      top("namul"),
      top("egg"),
      top("gochujang"),
      top("sesame-oil"),
      { kind: "mix", strokes: 3 },
    ],
  },
  {
    id: "tteokguk",
    name: "떡국",
    stars: 1,
    base: 100,
    parMs: 12_000,
    cookware: "gamasot",
    steps: [
      vessel("porcelain-bowl"),
      add("broth"),
      add("garaetteok"),
      cook("boil", 2400),
      top("egg"),
      top("green-onion"),
    ],
  },
  {
    id: "gungjung-tteokbokki",
    name: "궁중 떡볶이",
    stars: 2,
    base: 140,
    parMs: 13_000,
    cookware: "beoncheol",
    steps: [
      vessel("plate"),
      add("beef"),
      add("shiitake"),
      add("garaetteok"),
      add("soy-sauce"),
      cook("stir-fry", 2400),
    ],
  },
  {
    id: "janggukbap",
    name: "장국밥",
    stars: 2,
    base: 140,
    parMs: 14_000,
    cookware: "gamasot",
    steps: [
      vessel("ttukbaegi"),
      top("rice"),
      add("broth"),
      add("beef"),
      add("soy-sauce"),
      cook("boil", 2600),
      top("green-onion"),
    ],
  },
  {
    // Fire and the 뒤집개 twice (turn it over, then lift it onto the plate):
    // the hardest dish pays the most for one plate.
    id: "haemul-pajeon",
    name: "해물파전",
    stars: 3,
    base: 250,
    parMs: 15_000,
    cookware: "beoncheol",
    steps: [
      vessel("plate"),
      add("sesame-oil"),
      add("batter"),
      add("seafood"),
      add("green-onion"),
      cook("pan-fry", 2000),
      cook("flip", 1800),
    ],
  },
  {
    id: "samgyetang",
    name: "삼계탕",
    stars: 3,
    base: 180,
    parMs: 16_000,
    cookware: "ttukbaegi",
    steps: [
      pot("ttukbaegi"),
      add("chicken"),
      add("glutinous-rice"),
      add("ginseng"),
      add("jujube"),
      add("garlic"),
      add("broth"),
      cook("boil", 3000),
    ],
  },
];

export const JUMAK_GUEST_COUNT = 6;

export function jumakDish(id: unknown): JumakDish | undefined {
  return JUMAK_DISHES.find((dish) => dish.id === id);
}
