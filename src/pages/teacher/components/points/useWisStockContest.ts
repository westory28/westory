import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cancelWisStockContest,
  finishWisStockContest,
  getWisStockContestState,
  startWisStockContest,
  type WisStockContest,
  type WisStockContestClass,
  wisStockContestErrorMessage as contestMessage,
  wisStockContestRetryable,
} from "../../../../lib/wisStockContestClient";

// Fills land 5~60 seconds after an order: keep the drumroll going meanwhile.
const SETTLE_RETRY_MS = 5_000;
const SETTLE_RETRIES = 30;
const pause = (ms: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export type WisStockContestCeremony =
  | { phase: "settling"; contest: WisStockContest }
  | { phase: "ready"; contest: WisStockContest }
  | { phase: "error"; contest: WisStockContest; message: string };

/** Contest state for the exchange display. Reads once when it opens; no polling. */
export function useWisStockContest(
  year: string,
  semester: string,
  preferredClassKey: string,
) {
  const scope = useMemo(() => ({ year, semester }), [year, semester]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [loadError, setLoadError] = useState("");
  const [classes, setClasses] = useState<WisStockContestClass[]>([]);
  const [contests, setContests] = useState<WisStockContest[]>([]);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [ceremony, setCeremony] = useState<WisStockContestCeremony | null>(
    null,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const alive = useRef(true);
  const finishing = useRef(new Set<string>());
  const closedAt = useRef(new Map<string, number>());
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const upsert = useCallback((contest: WisStockContest) => {
    setContests((list) =>
      [contest, ...list.filter((item) => item.id !== contest.id)].sort(
        (a, b) => b.startedAtMs - a.startedAtMs,
      ),
    );
  }, []);

  const load = useCallback(async () => {
    setStatus("loading");
    setLoadError("");
    try {
      const state = await getWisStockContestState(scope);
      if (!alive.current) return;
      setClasses(state.classes);
      setContests(state.contests);
      setClockOffsetMs(state.clockOffsetMs);
      setStatus("ready");
    } catch (failure) {
      if (!alive.current) return;
      setLoadError(contestMessage(failure));
      setStatus("error");
    }
  }, [scope]);
  useEffect(() => {
    void load();
  }, [load]);

  const running = useMemo(
    () => contests.filter((contest) => contest.status === "RUNNING"),
    [contests],
  );
  const focus = useMemo(() => {
    if (!running.length) return null;
    const [grade, classNumber] = preferredClassKey.split(":");
    return (
      running.find(
        (contest) =>
          contest.grade === grade && contest.classNumber === classNumber,
      ) ?? [...running].sort((a, b) => a.endsAtMs - b.endsAtMs)[0]
    );
  }, [running, preferredClassKey]);

  // One clock for the countdown, on the server's time.
  useEffect(() => {
    if (!focus) return;
    const tick = () => setNowMs(Date.now() + clockOffsetMs);
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [focus, clockOffsetMs]);

  const finish = useCallback(
    async (contest: WisStockContest) => {
      if (finishing.current.has(contest.id)) return;
      finishing.current.add(contest.id);
      setActionError("");
      setCeremony({ phase: "settling", contest });
      // Past the end on the server clock: close at the exact end time. An early
      // finish keeps the moment it was first pressed, also on "다시 집계".
      const serverNow = Date.now() + clockOffsetMs;
      let pressedAt = closedAt.current.get(contest.id);
      if (pressedAt === undefined && contest.endsAtMs > serverNow) {
        pressedAt = serverNow;
        closedAt.current.set(contest.id, pressedAt);
      }
      const close =
        pressedAt === undefined
          ? ({ auto: true } as const)
          : ({ auto: false, endAtMs: pressedAt } as const);
      try {
        let result: Awaited<ReturnType<typeof finishWisStockContest>>;
        for (let attempt = 0; ; attempt++) {
          try {
            result = await finishWisStockContest(scope, contest.id, close);
            break;
          } catch (failure) {
            if (
              !alive.current ||
              attempt >= SETTLE_RETRIES ||
              !wisStockContestRetryable(failure)
            )
              throw failure;
            await pause(SETTLE_RETRY_MS);
            if (!alive.current) return;
          }
        }
        if (!alive.current) return;
        // No clock update here: this call may wait on the server for seconds.
        upsert(result.contest);
        setCeremony((current) =>
          current?.contest.id === contest.id
            ? { phase: "ready", contest: result.contest }
            : current,
        );
      } catch (failure) {
        if (!alive.current) return;
        const message = contestMessage(failure);
        setCeremony((current) =>
          current?.contest.id === contest.id
            ? { phase: "error", contest, message }
            : current,
        );
      } finally {
        finishing.current.delete(contest.id);
      }
    },
    [scope, upsert, clockOffsetMs],
  );

  // Time is up: announce without waiting for a click.
  const remainingMs = focus ? focus.endsAtMs - nowMs : null;
  const expired = focus !== null && remainingMs !== null && remainingMs <= 0;
  const autoFinished = useRef(new Set<string>());
  useEffect(() => {
    if (!focus || !expired || autoFinished.current.has(focus.id)) return;
    autoFinished.current.add(focus.id);
    void finish(focus);
  }, [focus, expired, finish]);

  const start = useCallback(
    async (
      input: WisStockContestClass & {
        durationMinutes: number;
        profitWeight: number;
      },
    ) => {
      setBusy(true);
      setActionError("");
      try {
        const result = await startWisStockContest(scope, input);
        if (!alive.current) return false;
        setClockOffsetMs(result.clockOffsetMs);
        upsert(result.contest);
        return true;
      } catch (failure) {
        if (!alive.current) return false;
        setActionError(contestMessage(failure));
        // Another screen may have opened one for this class.
        void load();
        return false;
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [scope, upsert, load],
  );

  const cancel = useCallback(
    async (contest: WisStockContest) => {
      setBusy(true);
      setActionError("");
      try {
        await cancelWisStockContest(scope, contest.id);
        if (!alive.current) return;
        setContests((list) => list.filter((item) => item.id !== contest.id));
      } catch (failure) {
        if (alive.current) setActionError(contestMessage(failure));
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [scope],
  );

  const finished = useMemo(
    () => contests.filter((contest) => contest.status === "FINISHED"),
    [contests],
  );
  return {
    status,
    loadError,
    reload: load,
    classes,
    running,
    finished,
    focus,
    remainingMs,
    busy,
    actionError,
    clearActionError: () => setActionError(""),
    start,
    cancel,
    finish,
    ceremony,
    showResult: (contest: WisStockContest) =>
      setCeremony({ phase: "ready", contest }),
    retryCeremony: () => {
      if (ceremony?.phase === "error") void finish(ceremony.contest);
    },
    closeCeremony: () => setCeremony(null),
  };
}
