import { getHistoryDictionaryCallable } from "./historyDictionarySession";
import { getYearSemester } from "./semesterScope";
import type { WeplayConfig } from "./weplay";
import type {
  JumakEvent,
  JumakMode,
} from "../components/common/weplay/jumak/jumakCore";

export const JUMAK_GAME_ID = "bbang-jumak";

/** Today's challenge rounds: free ones first, then each costs `paidCost` WIS. */
export interface JumakChallenge {
  dailyFreeLimit: number;
  paidCost: number;
  freeRemaining: number;
}
export type JumakState =
  | {
      manager: false;
      enabled: true;
      rulesVersion: number;
      challenge?: JumakChallenge;
    }
  | {
      manager: true;
      canWrite: boolean;
      enabled: boolean;
      revision: number;
      rulesVersion: number;
      challenge?: JumakChallenge;
    };
export interface JumakStartResult {
  sessionId: string;
  mode: JumakMode;
  dishId?: string;
  seed: number;
  rulesVersion: number;
  weekId: string;
  chargedCost: number;
  freeRemaining: number;
}
export interface JumakFinishResult {
  sessionId: string;
  category: string;
  score: number;
  dishes: number;
  accuracy: number;
  wrong: number;
  perfectDishes: number;
  maxCombo: number;
  averageMs: number;
  rankingSkipped: boolean;
  /** Ranked on the challenge boards; a round from before the challenge is not. */
  challenge?: boolean;
  weeklyBest?: number;
  weeklyRank?: number;
}

async function call<T>(name: string, config: WeplayConfig, data: object) {
  if (!config?.year || !config?.semester)
    throw new Error("현재 학기를 확인하지 못했습니다.");
  const fn = await getHistoryDictionaryCallable<object, T>(name, {
    reuseSessionProof: true,
  });
  return (await fn({ ...getYearSemester(config), ...data })).data;
}

// One read per account, semester and authorization boundary while it lasts.
// The catalog and the game entry share it; a teacher's save replaces it. The
// server checks publication again on every start and finish.
const STATE_MS = 60_000;
let stateCache: {
  scope: string;
  expires: number;
  promise: Promise<JumakState>;
} | null = null;

export function getJumakState(config: WeplayConfig, scope: string) {
  if (stateCache?.scope === scope && stateCache.expires > Date.now())
    return stateCache.promise;
  const entry = {
    scope,
    expires: Date.now() + STATE_MS,
    promise: call<JumakState>("getJumakState", config, {}),
  };
  stateCache = entry;
  entry.promise.catch(() => {
    if (stateCache === entry) stateCache = null;
  });
  return entry.promise;
}

export function invalidateJumakState() {
  stateCache = null;
}

export async function saveJumakPublication(
  config: WeplayConfig,
  enabled: boolean,
  expectedRevision: number,
) {
  invalidateJumakState();
  return call<{ enabled: boolean; revision: number; rulesVersion: number }>(
    "saveJumakPublication",
    config,
    { enabled, expectedRevision },
  );
}

/** The game's menu only, never cached: today's free tries change with each round. */
export async function getJumakChallenge(config: WeplayConfig) {
  const state = await call<JumakState>("getJumakState", config, {
    challenge: true,
  });
  if (!state.challenge) throw new Error("오늘의 도전을 확인하지 못했습니다.");
  return state.challenge;
}

/** `paid`: the player accepted the WIS cost, needed once today's free rounds are used. */
export const startJumakGame = (
  config: WeplayConfig,
  data: {
    requestId: string;
    mode: JumakMode;
    dishId?: string;
    rulesVersion: number;
    paid: boolean;
  },
) =>
  call<JumakStartResult>("startJumakGame", config, {
    ...data,
    challengeVersion: 1,
  });

export const finishJumakGame = (
  config: WeplayConfig,
  data: { sessionId: string; events: JumakEvent[] },
) => call<JumakFinishResult>("finishJumakGame", config, data);

export function jumakErrorMessage(error: unknown, fallback: string) {
  const failure = error as { code?: string; message?: string };
  const code = String(failure?.code || "").replace(/^functions\//, "");
  if (
    [
      "permission-denied",
      "failed-precondition",
      "invalid-argument",
      "resource-exhausted",
      "aborted",
    ].includes(code) &&
    failure.message
  )
    return failure.message;
  return fallback;
}
