// 빵주모의 주막 rules. The browser plays with this engine and the server replays
// the recorded taps with an exact copy (scripts/generate-jumak-core.mjs), so the
// ranked score never comes from the browser. Integer arithmetic only.
import {
  JUMAK_COOKWARE,
  JUMAK_DISHES,
  JUMAK_GUEST_COUNT,
  JUMAK_INGREDIENTS,
  JUMAK_VESSELS,
  jumakDish,
  type JumakDish,
  type JumakStep,
} from "./jumakRecipes";

export const JUMAK_ROUND_MS = 180_000;
/** The next guest sits down this long after a dish is served. */
export const JUMAK_SERVE_GAP_MS = 700;
/** A guest who sends back burnt or undercooked food ("별로야!") throws the
 * dish away before leaving, so the next guest comes later. */
export const JUMAK_REJECT_GAP_MS = 1600;
/** A dish sent back keeps this many tenths of its points, and no speed bonus. */
export const JUMAK_REJECT_TENTHS = 3;
/** A wrong move blocks input briefly, so trying everything never pays. */
export const JUMAK_WRONG_LOCK_MS = 300;
/** Food left on the fire past 160% of its cooking time is burnt. */
export const JUMAK_BURN_PERMILLE = 1600;
export const JUMAK_PERFECT_WINDOW = [900, 1120] as const;
export const JUMAK_GOOD_WINDOW = [750, 1300] as const;
export const JUMAK_MAX_EVENTS = 4500;
export const JUMAK_MIXED_CATEGORY = "mixed";
const ORDER_COUNT = 120;
const SERVED_LIMIT = 120;

export type JumakMode = "single" | "mixed";
/**
 * vessel: a serving dish onto the counter; pot: 뚝배기 onto the small hole;
 * add: an ingredient into the pot; top: an ingredient onto the serving dish;
 * fire: firewood into the fire mouth; flip: the pancake turned over;
 * plate: the food taken off the fire into its dish; mix: one stir of the bowl;
 * serve: the dish handed to the guest.
 */
export type JumakEventKind =
  | "vessel"
  | "pot"
  | "add"
  | "top"
  | "fire"
  | "flip"
  | "plate"
  | "mix"
  | "serve";
export interface JumakEvent {
  /** Milliseconds since the three-minute round started. */
  t: number;
  k: JumakEventKind;
  id?: string;
}
export interface JumakRound {
  mode: JumakMode;
  dishId?: string;
  seed: number;
}
export interface JumakOrder {
  index: number;
  dishId: string;
  guest: number;
}
export type JumakCookGrade = "perfect" | "good" | "under" | "over" | "burnt";
export const JUMAK_COOK_GRADE_LABELS: Record<JumakCookGrade, string> = {
  perfect: "딱 좋아요!",
  good: "괜찮아요",
  under: "덜 익었어요",
  over: "너무 익었어요",
  burnt: "탔어요!",
};
export interface JumakServed {
  dishId: string;
  ms: number;
  points: number;
  bonus: number;
  comboBonus: number;
  perfect: boolean;
  /** Burnt or undercooked: the guest found it 별로 and threw the dish away. */
  rejected: boolean;
}
export type JumakFeedback =
  | { type: "ignored"; t: number }
  | { type: "wrong"; t: number; kind: JumakEventKind }
  | { type: "step"; t: number; step: JumakStep }
  | { type: "cook-start"; t: number }
  | { type: "cook-done"; t: number; grade: JumakCookGrade; by: "flip" | "plate" }
  | { type: "mix"; t: number; count: number; done: boolean }
  | ({ type: "served"; t: number; combo: number } & JumakServed);

export interface JumakState {
  round: JumakRound;
  orders: JumakOrder[];
  orderIndex: number;
  orderStartMs: number;
  stepIndex: number;
  cookStartMs: number | null;
  mixCount: number;
  lockUntilMs: number;
  dishQuality: number;
  dishWrong: number;
  dishFlawless: boolean;
  cookGrades: JumakCookGrade[];
  score: number;
  dishes: number;
  quality: number;
  graded: number;
  wrong: number;
  combo: number;
  maxCombo: number;
  perfectDishes: number;
  servedMs: number;
  served: JumakServed[];
  ended: boolean;
}
export interface JumakSummary {
  score: number;
  dishes: number;
  /** Per mille: 1000 means every move and every cooking time was right. */
  accuracy: number;
  wrong: number;
  perfectDishes: number;
  maxCombo: number;
  averageMs: number;
  served: JumakServed[];
}

const QUALITY = 10;
const COOK_QUALITY: Record<JumakCookGrade, number> = {
  perfect: 10,
  good: 7,
  under: 4,
  over: 4,
  burnt: 2,
};
const KINDS: readonly JumakEventKind[] = [
  "vessel",
  "pot",
  "add",
  "top",
  "fire",
  "flip",
  "plate",
  "mix",
  "serve",
];
const INGREDIENT_IDS = new Set<string>(JUMAK_INGREDIENTS.map((item) => item.id));
const VESSEL_IDS = new Set<string>(JUMAK_VESSELS.map((item) => item.id));
const POT_IDS = new Set<string>(
  JUMAK_COOKWARE.filter((item) => item.id !== "gamasot").map((item) => item.id),
);

export function validJumakRound(round: unknown): round is JumakRound {
  const value = round as JumakRound | null;
  return (
    !!value &&
    Number.isSafeInteger(value.seed) &&
    value.seed >= 0 &&
    value.seed <= 0xffffffff &&
    (value.mode === "mixed"
      ? value.dishId === undefined
      : value.mode === "single" && !!jumakDish(value.dishId))
  );
}

/** Ranking board for a round: one per dish, plus one for the mixed menu. */
export function jumakCategory(round: Pick<JumakRound, "mode" | "dishId">) {
  return round.mode === "mixed" ? JUMAK_MIXED_CATEGORY : String(round.dishId);
}

export function validJumakCategory(category: unknown) {
  return category === JUMAK_MIXED_CATEGORY || !!jumakDish(category);
}

function random(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mixed rounds deal every dish once per shuffled bag, so luck stays small. */
export function jumakOrders(round: JumakRound, count = ORDER_COUNT) {
  const next = random(round.seed);
  const orders: JumakOrder[] = [];
  let bag: string[] = [];
  let guest = -1;
  while (orders.length < count) {
    if (round.mode === "single") bag = [String(round.dishId)];
    else if (!bag.length) {
      bag = JUMAK_DISHES.map((dish) => dish.id);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      const previous = orders[orders.length - 1]?.dishId;
      if (bag.length > 1 && bag[0] === previous) [bag[0], bag[1]] = [bag[1], bag[0]];
    }
    let nextGuest = Math.floor(next() * JUMAK_GUEST_COUNT);
    if (nextGuest === guest) nextGuest = (nextGuest + 1) % JUMAK_GUEST_COUNT;
    guest = nextGuest;
    orders.push({ index: orders.length, dishId: bag.shift()!, guest });
  }
  return orders;
}

export function createJumakState(round: JumakRound): JumakState {
  if (!validJumakRound(round)) throw new Error("Invalid jumak round");
  return {
    round: { ...round },
    orders: jumakOrders(round),
    orderIndex: 0,
    orderStartMs: 0,
    stepIndex: 0,
    cookStartMs: null,
    mixCount: 0,
    lockUntilMs: 0,
    dishQuality: 0,
    dishWrong: 0,
    dishFlawless: true,
    cookGrades: [],
    score: 0,
    dishes: 0,
    quality: 0,
    graded: 0,
    wrong: 0,
    combo: 0,
    maxCombo: 0,
    perfectDishes: 0,
    servedMs: 0,
    served: [],
    ended: false,
  };
}

export const jumakOrder = (state: JumakState) => state.orders[state.orderIndex];
export const jumakCurrentDish = (state: JumakState): JumakDish =>
  jumakDish(jumakOrder(state).dishId)!;
export const jumakCurrentStep = (state: JumakState): JumakStep | undefined =>
  jumakCurrentDish(state).steps[state.stepIndex];

/** Cooking progress in per mille of the dish's "just right" time. */
export function jumakCookProgress(state: JumakState, t: number) {
  const step = jumakCurrentStep(state);
  if (step?.kind !== "cook" || state.cookStartMs === null) return 0;
  return Math.max(0, Math.floor(((t - state.cookStartMs) * 1000) / step.durationMs));
}

function gradeCook(elapsed: number, durationMs: number): JumakCookGrade {
  const permille = elapsed * 1000;
  if (permille < JUMAK_GOOD_WINDOW[0] * durationMs) return "under";
  if (permille < JUMAK_PERFECT_WINDOW[0] * durationMs) return "good";
  if (permille <= JUMAK_PERFECT_WINDOW[1] * durationMs) return "perfect";
  if (permille <= JUMAK_GOOD_WINDOW[1] * durationMs) return "good";
  if (permille <= JUMAK_BURN_PERMILLE * durationMs) return "over";
  return "burnt";
}

function completeStep(state: JumakState, quality: number) {
  state.quality += quality;
  state.graded++;
  state.dishQuality += quality;
  state.stepIndex++;
  state.cookStartMs = null;
  state.mixCount = 0;
}

/** Grades the cooking step that ends now; food left too long is burnt. */
function finishCook(state: JumakState, t: number, by: "flip" | "plate"): JumakFeedback {
  const step = jumakCurrentStep(state) as Extract<JumakStep, { kind: "cook" }>;
  const grade = gradeCook(t - state.cookStartMs!, step.durationMs);
  state.cookGrades.push(grade);
  if (grade !== "perfect") state.dishFlawless = false;
  completeStep(state, COOK_QUALITY[grade]);
  return { type: "cook-done", t, grade, by };
}

function wrong(state: JumakState, t: number, kind: JumakEventKind): JumakFeedback {
  state.wrong++;
  state.dishWrong++;
  state.dishFlawless = false;
  state.lockUntilMs = t + JUMAK_WRONG_LOCK_MS;
  return { type: "wrong", t, kind };
}

/** Burnt or undercooked food is sent back; overcooked food is only worth less. */
export const jumakRejects = (grades: readonly JumakCookGrade[]) =>
  grades.some((grade) => grade === "burnt" || grade === "under");

function serve(state: JumakState, t: number): JumakFeedback {
  const dish = jumakCurrentDish(state);
  const ms = t - state.orderStartMs;
  const rejected = jumakRejects(state.cookGrades);
  const earned = Math.round(
    (dish.base * state.dishQuality) / (QUALITY * (dish.steps.length + state.dishWrong)),
  );
  const points = rejected ? Math.round((earned * JUMAK_REJECT_TENTHS) / 10) : earned;
  const speed = Math.min(1, Math.max(0, ((dish.parMs - ms) * 2) / dish.parMs));
  const bonus = rejected ? 0 : Math.round(dish.base * 0.5 * speed);
  const perfect = state.dishFlawless;
  state.combo = perfect ? state.combo + 1 : 0;
  state.maxCombo = Math.max(state.maxCombo, state.combo);
  const comboBonus = perfect ? 10 * Math.min(state.combo, 5) : 0;
  const served: JumakServed = { dishId: dish.id, ms, points, bonus, comboBonus, perfect, rejected };
  state.score += points + bonus + comboBonus;
  state.dishes++;
  if (perfect) state.perfectDishes++;
  state.servedMs += ms;
  if (state.served.length < SERVED_LIMIT) state.served.push(served);
  state.orderIndex = Math.min(state.orderIndex + 1, state.orders.length - 1);
  state.orderStartMs = t + (rejected ? JUMAK_REJECT_GAP_MS : JUMAK_SERVE_GAP_MS);
  state.lockUntilMs = state.orderStartMs;
  state.stepIndex = 0;
  state.cookStartMs = null;
  state.mixCount = 0;
  state.dishQuality = 0;
  state.dishWrong = 0;
  state.dishFlawless = true;
  state.cookGrades = [];
  return { type: "served", t, combo: state.combo, ...served };
}

function matches(step: JumakStep | undefined, event: JumakEvent) {
  switch (event.k) {
    case "vessel":
      return step?.kind === "vessel" && step.vessel === event.id;
    case "pot":
      return step?.kind === "pot" && step.cookware === event.id;
    case "add":
      return step?.kind === "add" && step.ingredient === event.id;
    case "top":
      return step?.kind === "top" && step.ingredient === event.id;
    default:
      return false;
  }
}

export function applyJumakEvent(state: JumakState, event: JumakEvent): JumakFeedback[] {
  const t = event.t;
  if (state.ended || t >= JUMAK_ROUND_MS || t < state.lockUntilMs) return [{ type: "ignored", t }];
  const step = jumakCurrentStep(state);
  const cooking = step?.kind === "cook" && state.cookStartMs !== null;
  switch (event.k) {
    case "vessel":
    case "pot":
    case "add":
    case "top":
      if (!matches(step, event)) return [wrong(state, t, event.k)];
      completeStep(state, QUALITY);
      return [{ type: "step", t, step: step! }];
    case "fire":
      // More wood on a lit fire changes nothing.
      if (cooking) return [{ type: "ignored", t }];
      if (step?.kind !== "cook" || step.action === "flip") return [wrong(state, t, "fire")];
      state.cookStartMs = t;
      return [{ type: "cook-start", t }];
    case "flip": {
      if (!cooking || step.action !== "pan-fry") return [wrong(state, t, "flip")];
      const done = finishCook(state, t, "flip");
      // The other side starts cooking on the same fire.
      const next = jumakCurrentStep(state);
      if (next?.kind !== "cook") return [done];
      state.cookStartMs = t;
      return [done, { type: "cook-start", t }];
    }
    case "plate":
      if (!cooking || step.action === "pan-fry") return [wrong(state, t, "plate")];
      return [finishCook(state, t, "plate")];
    case "mix": {
      // Extra stirring after the bowl is mixed is harmless, not a mistake.
      if (step?.kind !== "mix") return [{ type: "ignored", t }];
      state.mixCount++;
      const count = state.mixCount;
      const done = count >= step.strokes;
      if (done) completeStep(state, QUALITY);
      return [{ type: "mix", t, count, done }];
    }
    default:
      if (step) return [wrong(state, t, "serve")];
      return [serve(state, t)];
  }
}

export function finishJumak(state: JumakState): JumakSummary {
  state.ended = true;
  return {
    score: state.score,
    dishes: state.dishes,
    accuracy:
      state.graded + state.wrong
        ? Math.round((1000 * state.quality) / (QUALITY * (state.graded + state.wrong)))
        : 0,
    wrong: state.wrong,
    perfectDishes: state.perfectDishes,
    maxCombo: state.maxCombo,
    averageMs: state.dishes ? Math.round(state.servedMs / state.dishes) : 0,
    served: state.served.map((item) => ({ ...item })),
  };
}

export function validJumakEvents(events: unknown): events is JumakEvent[] {
  if (!Array.isArray(events) || events.length > JUMAK_MAX_EVENTS) return false;
  let previous = 0;
  for (const event of events) {
    if (!event || typeof event !== "object" || Array.isArray(event)) return false;
    const keys = Object.keys(event);
    const { t, k, id } = event as JumakEvent;
    if (
      !Number.isSafeInteger(t) ||
      t < previous ||
      t >= JUMAK_ROUND_MS ||
      !KINDS.includes(k) ||
      keys.some((key) => key !== "t" && key !== "k" && key !== "id") ||
      (k === "vessel"
        ? !VESSEL_IDS.has(String(id))
        : k === "pot"
          ? !POT_IDS.has(String(id))
          : k === "add" || k === "top"
            ? !INGREDIENT_IDS.has(String(id))
            : id !== undefined)
    )
      return false;
    previous = t;
  }
  return true;
}

/** The trusted scorer: null when the round or the recorded moves are malformed. */
export function replayJumakRound(round: unknown, events: unknown): JumakSummary | null {
  if (!validJumakRound(round) || !validJumakEvents(events)) return null;
  const state = createJumakState(round);
  for (const event of events) applyJumakEvent(state, event);
  return finishJumak(state);
}
