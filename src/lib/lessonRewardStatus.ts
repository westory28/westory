import { readLocalOnly, writeLocalOnly } from "./safeStorage";

// The server receipt decides every payment. This device-only mark just avoids
// asking again about a lesson whose reward is already known to be settled.
const storageKey = (scope: string) => `westoryLessonRewardSettled:${scope}`;

export const isLessonRewardSettled = (scope: string) =>
  readLocalOnly(storageKey(scope)) === "1";

export const markLessonRewardSettled = (scope: string) =>
  writeLocalOnly(storageKey(scope), "1");
