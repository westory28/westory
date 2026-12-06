// 빵주모의 주막: menu data shared by the game screen and the trusted server
// replay (scripts/generate-jumak-core.mjs copies this file to functions/).
// Keep this file free of imports and browser APIs.
//
// To add a dish:
// 1. Reuse ingredients below, or add a new one here. A new ingredient needs a
//    picture public/assets/weplay/jumak/v1/ing-<id>.webp (150px on its long
//    side, transparent) listed in jumakSprites.ts; liquids also get a colour
//    in POOL in JumakArt.tsx. A new vessel needs vessel-<id>.webp and a MOUTH
//    entry there. See docs/reviews/bbang-jumak-20261206.md for the art steps.
// 2. Add the dish to JUMAK_DISHES. Steps run in order; "serve" is implicit.
//    Add its finished picture dish-<id>.webp (same width rule as the others);
//    until then the dish shows no picture.
// 3. Raise JUMAK_RULES_VERSION whenever the menu changes (a dish added,
//    removed or reordered, or a dish's steps, timings or points changed):
//    mixed-mode orders are drawn from this list, so a screen opened before the
//    update must not submit runs the server would score differently.
// 4. Run `node scripts/generate-jumak-core.mjs` and `node scripts/verify-jumak-core.mjs`.

export const JUMAK_RULES_VERSION = 1;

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

export const JUMAK_VESSELS = [
  { id: "brass-bowl", name: "놋그릇" },
  { id: "porcelain-bowl", name: "사발" },
  { id: "ttukbaegi", name: "뚝배기" },
  { id: "plate", name: "접시" },
] as const;

export type JumakIngredientId = (typeof JUMAK_INGREDIENTS)[number]["id"];
export type JumakVesselId = (typeof JUMAK_VESSELS)[number]["id"];
export type JumakCookAction = "boil" | "stir-fry" | "pan-fry" | "flip";

export const JUMAK_COOK_LABELS: Record<JumakCookAction, string> = {
  boil: "끓이기",
  "stir-fry": "볶기",
  "pan-fry": "부치기",
  flip: "뒤집어 굽기",
};

export type JumakStep =
  | { kind: "vessel"; vessel: JumakVesselId }
  | { kind: "add"; ingredient: JumakIngredientId }
  /** durationMs is the time from lighting the fire to "just right". */
  | { kind: "cook"; action: JumakCookAction; durationMs: number }
  | { kind: "mix"; taps: number };

export interface JumakDish {
  id: string;
  name: string;
  stars: 1 | 2 | 3;
  /** Points for a dish with no mistakes, before the speed bonus. */
  base: number;
  /** Serving within parMs earns a speed bonus; parMs/2 or faster earns all of it. */
  parMs: number;
  steps: readonly JumakStep[];
}

const vessel = (id: JumakVesselId): JumakStep => ({ kind: "vessel", vessel: id });
const add = (ingredient: JumakIngredientId): JumakStep => ({ kind: "add", ingredient });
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
    parMs: 10_000,
    steps: [
      vessel("brass-bowl"),
      add("rice"),
      add("namul"),
      add("egg"),
      add("gochujang"),
      add("sesame-oil"),
      { kind: "mix", taps: 6 },
    ],
  },
  {
    id: "tteokguk",
    name: "떡국",
    stars: 1,
    base: 100,
    parMs: 12_000,
    steps: [
      vessel("porcelain-bowl"),
      add("broth"),
      add("garaetteok"),
      cook("boil", 2200),
      add("egg"),
      add("green-onion"),
    ],
  },
  {
    id: "gungjung-tteokbokki",
    name: "궁중 떡볶이",
    stars: 2,
    base: 140,
    parMs: 14_000,
    steps: [
      vessel("plate"),
      add("garaetteok"),
      add("beef"),
      add("shiitake"),
      add("soy-sauce"),
      cook("stir-fry", 2400),
      add("sesame-oil"),
    ],
  },
  {
    id: "janggukbap",
    name: "장국밥",
    stars: 2,
    base: 140,
    parMs: 14_000,
    steps: [
      vessel("ttukbaegi"),
      add("rice"),
      add("beef"),
      add("broth"),
      add("soy-sauce"),
      cook("boil", 2600),
      add("green-onion"),
    ],
  },
  {
    id: "haemul-pajeon",
    name: "해물파전",
    stars: 3,
    base: 180,
    parMs: 16_000,
    steps: [
      vessel("plate"),
      add("batter"),
      add("green-onion"),
      add("seafood"),
      cook("pan-fry", 2000),
      cook("flip", 1800),
      add("soy-sauce"),
    ],
  },
  {
    id: "samgyetang",
    name: "삼계탕",
    stars: 3,
    base: 180,
    parMs: 16_000,
    steps: [
      vessel("ttukbaegi"),
      add("chicken"),
      add("glutinous-rice"),
      add("ginseng"),
      add("jujube"),
      add("garlic"),
      cook("boil", 3200),
      add("green-onion"),
    ],
  },
];

export const JUMAK_GUEST_COUNT = 6;

export function jumakDish(id: unknown): JumakDish | undefined {
  return JUMAK_DISHES.find((dish) => dish.id === id);
}
