import { callWisStockService, wisStockErrorMessage } from "./wisStocksClient";

// The display imports Firebase only through this module, so browser fixtures can
// replace the whole contest service in one place.
/** Orders placed just before the end are still filling: ask again shortly. */
export function wisStockContestRetryable(failure: unknown) {
  const reason = (failure as { details?: { reason?: string } })?.details
    ?.reason;
  return (
    reason === "WIS_STOCK_CONTEST_SETTLING" ||
    reason === "WIS_STOCK_CONTEST_NOT_ENDED"
  );
}

export function wisStockContestErrorMessage(failure: unknown) {
  const value = failure as { details?: { reason?: string }; code?: string };
  if (value?.code === "functions/not-found" && !value.details?.reason)
    return "대회 기능이 아직 준비되지 않았습니다. 잠시 뒤 다시 열어 주세요.";
  return wisStockErrorMessage(failure).replace(
    "주식 자료를 처리하지 못했습니다.",
    "대회 자료를 처리하지 못했습니다.",
  );
}

/** One ranked student. Scores are hundredths (7850 = 78.50점); returnBps 1234 = +12.34%. */
export interface WisStockContestRow {
  key: string;
  rank: number;
  displayName: string;
  studentNumber: string;
  netProfit: number;
  returnBps: number;
  capital: number;
  tradeCount: number;
  volume: number;
  profitScore: number;
  returnScore: number;
  score: number;
  avatarUrl?: string;
}
/** A student of the class with no contest trade (kept since 2026-12-14). */
export interface WisStockContestIdle {
  key: string;
  displayName: string;
  studentNumber: string;
}
export interface WisStockContestResult {
  computedAtMs: number;
  classSize: number;
  participantCount: number;
  tradeCount: number;
  rows: WisStockContestRow[];
  /** Missing in contests finished before 2026-12-14. */
  idle?: WisStockContestIdle[];
}
export interface WisStockContest {
  id: string;
  grade: string;
  classNumber: string;
  status: "RUNNING" | "FINISHED";
  startedAtMs: number;
  endsAtMs: number;
  endedAtMs?: number;
  durationMinutes: number;
  profitWeight: number;
  returnWeight: number;
  result?: WisStockContestResult;
}
export interface WisStockContestClass {
  grade: string;
  classNumber: string;
}
export interface WisStockContestState {
  /** Server clock minus this device's clock when the answer arrived. */
  clockOffsetMs: number;
  classes: WisStockContestClass[];
  contests: WisStockContest[];
}

const time = (value: unknown) =>
  Number.isSafeInteger(value) && (value as number) >= 0;
const int = (value: unknown) => Number.isSafeInteger(value);
const text = (value: unknown) => typeof value === "string";
const classPart = (value: unknown) =>
  typeof value === "string" && /^\d{1,2}$/.test(value);
const invalid = () =>
  new Error("대회 자료를 확인하지 못했습니다. 다시 시도해 주세요.");

function parseRow(row: WisStockContestRow) {
  if (
    !text(row?.key) ||
    !int(row.rank) ||
    row.rank < 1 ||
    !text(row.displayName) ||
    !text(row.studentNumber) ||
    ![
      row.netProfit,
      row.returnBps,
      row.capital,
      row.tradeCount,
      row.volume,
      row.profitScore,
      row.returnScore,
      row.score,
    ].every(int) ||
    (row.avatarUrl !== undefined &&
      !(
        text(row.avatarUrl) &&
        row.avatarUrl.startsWith("https://firebasestorage.googleapis.com/")
      ))
  )
    throw invalid();
  return row;
}

function parseContest(value: WisStockContest): WisStockContest {
  if (
    !text(value?.id) ||
    !/^contest_[a-f0-9]{24}$/.test(value.id) ||
    !classPart(value.grade) ||
    !classPart(value.classNumber) ||
    !["RUNNING", "FINISHED"].includes(value.status) ||
    !time(value.startedAtMs) ||
    !time(value.endsAtMs) ||
    (value.endedAtMs !== undefined && !time(value.endedAtMs)) ||
    !int(value.durationMinutes) ||
    !int(value.profitWeight) ||
    !int(value.returnWeight)
  )
    throw invalid();
  if (value.status === "FINISHED") {
    const result = value.result;
    if (
      !result ||
      !time(result.computedAtMs) ||
      !int(result.classSize) ||
      !int(result.participantCount) ||
      !int(result.tradeCount) ||
      !Array.isArray(result.rows) ||
      (result.idle !== undefined &&
        !(
          Array.isArray(result.idle) &&
          result.idle.every(
            (item) =>
              text(item?.key) &&
              text(item.displayName) &&
              text(item.studentNumber),
          )
        ))
    )
      throw invalid();
    result.rows.forEach(parseRow);
  }
  return value;
}

type Scope = { year: string; semester: string };

async function call<T extends { nowMs: number }>(
  scope: Scope,
  payload: Record<string, unknown>,
) {
  const sentAt = Date.now();
  const answer = await callWisStockService<T>("manageWisStockContest", {
    ...scope,
    ...payload,
  });
  if (!time(answer?.nowMs)) throw invalid();
  // Midpoint of the round trip: the classroom PC's clock may be off.
  const clockOffsetMs = Math.round(answer.nowMs - (sentAt + Date.now()) / 2);
  return { answer, clockOffsetMs };
}

export async function getWisStockContestState(
  scope: Scope,
): Promise<WisStockContestState> {
  const { answer, clockOffsetMs } = await call<{
    nowMs: number;
    classes: WisStockContestClass[];
    contests: WisStockContest[];
  }>(scope, { action: "STATE" });
  if (
    !Array.isArray(answer.classes) ||
    !Array.isArray(answer.contests) ||
    answer.classes.some(
      (item) => !classPart(item?.grade) || !classPart(item?.classNumber),
    )
  )
    throw invalid();
  return {
    clockOffsetMs,
    classes: answer.classes,
    contests: answer.contests.map(parseContest),
  };
}

export async function startWisStockContest(
  scope: Scope,
  input: WisStockContestClass & {
    durationMinutes: number;
    profitWeight: number;
  },
) {
  const { answer, clockOffsetMs } = await call<{
    nowMs: number;
    contest: WisStockContest;
  }>(scope, { action: "START", ...input });
  return { clockOffsetMs, contest: parseContest(answer.contest) };
}

/**
 * `auto`: the time is up, so the server closes at the contest's exact end time.
 * Otherwise `endAtMs` is when the teacher first pressed finish (server clock),
 * kept the same on every retry.
 */
export async function finishWisStockContest(
  scope: Scope,
  contestId: string,
  close: { auto: true } | { auto: false; endAtMs: number },
) {
  const { answer, clockOffsetMs } = await call<{
    nowMs: number;
    contest: WisStockContest;
  }>(scope, {
    action: "FINISH",
    contestId,
    ...(close.auto ? { auto: true } : { endAtMs: Math.round(close.endAtMs) }),
  });
  const contest = parseContest(answer.contest);
  if (contest.status !== "FINISHED") throw invalid();
  return { clockOffsetMs, contest };
}

export async function cancelWisStockContest(scope: Scope, contestId: string) {
  await call<{ nowMs: number }>(scope, { action: "CANCEL", contestId });
}

/** Where the next page of finished contests starts. Pass it back unchanged. */
export interface WisStockContestCursor {
  startedAtMs: number;
  id: string;
}
export interface WisStockContestPage {
  /** Finished contests, newest first. */
  contests: WisStockContest[];
  nextCursor: WisStockContestCursor | null;
  /** The class filter's choices: only with the first unfiltered page. */
  classes?: WisStockContestClass[];
}

/** One page (10) of this semester's finished contests, optionally one class. */
export async function listWisStockContests(
  scope: Scope,
  filter: {
    grade?: string;
    classNumber?: string;
    cursor?: WisStockContestCursor;
  } = {},
): Promise<WisStockContestPage> {
  const { grade, classNumber, cursor } = filter;
  const filtered = grade !== undefined || classNumber !== undefined;
  const { answer } = await call<{
    nowMs: number;
    contests: WisStockContest[];
    nextCursor: WisStockContestCursor | null;
    classes?: WisStockContestClass[];
  }>(scope, {
    action: "LIST",
    ...(filtered ? { grade, classNumber } : {}),
    ...(cursor
      ? { cursor: { startedAtMs: cursor.startedAtMs, id: cursor.id } }
      : {}),
  });
  const next = answer?.nextCursor;
  if (
    !Array.isArray(answer.contests) ||
    (next !== null &&
      !(
        time(next?.startedAtMs) &&
        text(next.id) &&
        /^contest_[a-f0-9]{24}$/.test(next.id)
      )) ||
    (answer.classes !== undefined &&
      (!Array.isArray(answer.classes) ||
        answer.classes.some(
          (item) => !classPart(item?.grade) || !classPart(item?.classNumber),
        )))
  )
    throw invalid();
  const contests = answer.contests.map(parseContest);
  if (
    contests.some(
      (contest) =>
        contest.status !== "FINISHED" ||
        (filtered &&
          (contest.grade !== grade || contest.classNumber !== classNumber)),
    )
  )
    throw invalid();
  return {
    contests,
    nextCursor: next ? { startedAtMs: next.startedAtMs, id: next.id } : null,
    ...(answer.classes ? { classes: answer.classes } : {}),
  };
}
