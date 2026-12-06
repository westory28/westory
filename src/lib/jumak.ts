import { getHistoryDictionaryCallable } from "./historyDictionarySession";
import { getYearSemester } from "./semesterScope";
import type { WeplayConfig } from "./weplay";
import type {
  JumakEvent,
  JumakMode,
} from "../components/common/weplay/jumak/jumakCore";

export const JUMAK_GAME_ID = "bbang-jumak";

export type JumakState =
  | { manager: false; enabled: true; rulesVersion: number }
  | {
      manager: true;
      canWrite: boolean;
      enabled: boolean;
      revision: number;
      rulesVersion: number;
    };
export interface JumakStartResult {
  sessionId: string;
  mode: JumakMode;
  dishId?: string;
  seed: number;
  rulesVersion: number;
  weekId: string;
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

export const startJumakGame = (
  config: WeplayConfig,
  data: {
    requestId: string;
    mode: JumakMode;
    dishId?: string;
    rulesVersion: number;
  },
) => call<JumakStartResult>("startJumakGame", config, data);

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
