// 빵주모의 주막 rules. The browser plays with this engine and the server replays
// the recorded taps with an exact copy (scripts/generate-jumak-core.mjs), so the
// ranked score never comes from the browser. Integer arithmetic only.
import {
  JUMAK_DISHES,
  JUMAK_GUEST_COUNT,
  JUMAK_INGREDIENTS,
  JUMAK_VESSELS,
  jumakDish,
  type JumakDish,
  type JumakStep,
} from "./jumakRecipes";

export const JUMAK_ROUND_MS = 60_000;
/** The next guest sits down this long after a dish is served. */
export const JUMAK_SERVE_GAP_MS = 700;
/** A wrong tap blocks input briefly, so tapping everything never pays. */
export const JUMAK_WRONG_LOCK_MS = 300;
/** A second tap on the fire this soon after lighting it is a double tap. */
export const JUMAK_COOK_GUARD_MS = 200;
/** Fire left alone burns the food at 160% of the cooking time. */
export const JUMAK_BURN_PERMILLE = 1600;
export const JUMAK_PERFECT_WINDOW = [900, 1120] as const;
export const JUMAK_GOOD_WINDOW = [750, 1300] as const;
export const JUMAK_MAX_EVENTS = 1500;
export const JUMAK_MIXED_CATEGORY = "mixed";
const ORDER_COUNT = 120;
const SERVED_LIMIT = 120;

export type JumakMode = "single" | "mixed";
export type JumakEventKind = "vessel" | "add" | "fire" | "mix" | "serve";
export interface JumakEvent {
  /** Milliseconds since the 60-second round started. */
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
}
export type JumakFeedback =
  | { type: "ignored"; t: number }
  | { type: "wrong"; t: number; kind: JumakEventKind }
  | { type: "step"; t: number; step: JumakStep }
  | { type: "cook-start"; t: number }
  | { type: "cook-done"; t: number; grade: JumakCookGrade }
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
  /** Per mille: 1000 means every tap and every fire was right. */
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
const KINDS: readonly JumakEventKind[] = ["vessel", "add", "fire", "mix", "serve"];
const INGREDIENT_IDS = new Set<string>(JUMAK_INGREDIENTS.map((item) => item.id));
const VESSEL_IDS = new Set<string>(JUMAK_VESSELS.map((item) => item.id));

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

export function jumakBurnAt(state: JumakState) {
  const step = jumakCurrentStep(state);
  return step?.kind === "cook" && state.cookStartMs !== null
    ? state.cookStartMs + Math.ceil((step.durationMs * JUMAK_BURN_PERMILLE) / 1000)
    : null;
}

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
  return "over";
}

function completeStep(state: JumakState, quality: number) {
  state.quality += quality;
  state.graded++;
  state.dishQuality += quality;
  state.stepIndex++;
  state.cookStartMs = null;
  state.mixCount = 0;
}

function finishCook(state: JumakState, t: number, grade: JumakCookGrade): JumakFeedback {
  state.cookGrades.push(grade);
  if (grade !== "perfect") state.dishFlawless = false;
  completeStep(state, COOK_QUALITY[grade]);
  return { type: "cook-done", t, grade };
}

/** Burns food left on the fire. The result never depends on when it is called. */
export function advanceJumak(state: JumakState, t: number): JumakFeedback[] {
  const burnAt = jumakBurnAt(state);
  if (state.ended || burnAt === null || t < burnAt || burnAt >= JUMAK_ROUND_MS) return [];
  return [finishCook(state, burnAt, "burnt")];
}

function wrong(state: JumakState, t: number, kind: JumakEventKind): JumakFeedback {
  state.wrong++;
  state.dishWrong++;
  state.dishFlawless = false;
  state.lockUntilMs = t + JUMAK_WRONG_LOCK_MS;
  return { type: "wrong", t, kind };
}

function serve(state: JumakState, t: number): JumakFeedback {
  const dish = jumakCurrentDish(state);
  const ms = t - state.orderStartMs;
  const points = Math.round(
    (dish.base * state.dishQuality) / (QUALITY * (dish.steps.length + state.dishWrong)),
  );
  const speed = Math.min(1, Math.max(0, ((dish.parMs - ms) * 2) / dish.parMs));
  const bonus = Math.round(dish.base * 0.5 * speed);
  const perfect = state.dishFlawless;
  state.combo = perfect ? state.combo + 1 : 0;
  state.maxCombo = Math.max(state.maxCombo, state.combo);
  const comboBonus = perfect ? 10 * Math.min(state.combo, 5) : 0;
  const served: JumakServed = { dishId: dish.id, ms, points, bonus, comboBonus, perfect };
  state.score += points + bonus + comboBonus;
  state.dishes++;
  if (perfect) state.perfectDishes++;
  state.servedMs += ms;
  if (state.served.length < SERVED_LIMIT) state.served.push(served);
  state.orderIndex = Math.min(state.orderIndex + 1, state.orders.length - 1);
  state.orderStartMs = t + JUMAK_SERVE_GAP_MS;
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

export function applyJumakEvent(state: JumakState, event: JumakEvent): JumakFeedback[] {
  const feedback = advanceJumak(state, event.t);
  const t = event.t;
  if (state.ended || t >= JUMAK_ROUND_MS || t < state.lockUntilMs)
    return [...feedback, { type: "ignored", t }];
  const step = jumakCurrentStep(state);
  if (event.k === "vessel" || event.k === "add") {
    const matches =
      event.k === "vessel"
        ? step?.kind === "vessel" && step.vessel === event.id
        : step?.kind === "add" && step.ingredient === event.id;
    if (!matches) return [...feedback, wrong(state, t, event.k)];
    completeStep(state, QUALITY);
    return [...feedback, { type: "step", t, step: step! }];
  }
  if (event.k === "fire") {
    if (step?.kind !== "cook") return [...feedback, wrong(state, t, "fire")];
    if (state.cookStartMs === null) {
      state.cookStartMs = t;
      return [...feedback, { type: "cook-start", t }];
    }
    if (t - state.cookStartMs < JUMAK_COOK_GUARD_MS) return [...feedback, { type: "ignored", t }];
    return [...feedback, finishCook(state, t, gradeCook(t - state.cookStartMs, step.durationMs))];
  }
  if (event.k === "mix") {
    // Extra stirring after the bowl is mixed is harmless, not a mistake.
    if (step?.kind !== "mix") return [...feedback, { type: "ignored", t }];
    state.mixCount++;
    const count = state.mixCount;
    const done = count >= step.taps;
    if (done) completeStep(state, QUALITY);
    return [...feedback, { type: "mix", t, count, done }];
  }
  if (step) return [...feedback, wrong(state, t, "serve")];
  return [...feedback, serve(state, t)];
}

export function finishJumak(state: JumakState): JumakSummary {
  advanceJumak(state, JUMAK_ROUND_MS);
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
        : k === "add"
          ? !INGREDIENT_IDS.has(String(id))
          : id !== undefined)
    )
      return false;
    previous = t;
  }
  return true;
}

/** The trusted scorer: null when the round or the recorded taps are malformed. */
export function replayJumakRound(round: unknown, events: unknown): JumakSummary | null {
  if (!validJumakRound(round) || !validJumakEvents(events)) return null;
  const state = createJumakState(round);
  for (const event of events) applyJumakEvent(state, event);
  return finishJumak(state);
}
