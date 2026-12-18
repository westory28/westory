import { InlineLoading } from "../../../../components/common/LoadingState";
import { useEffect, useMemo, useRef, useState } from "react";
import { animate, createScope } from "animejs";
import InfoHelp from "../../../../components/common/InfoHelp";
import RefreshButton from "../../../../components/common/RefreshButton";
import WisStockLoadMore from "../../../../components/common/WisStockLoadMore";
import WisStockReturnHistoryChart from "./WisStockReturnHistoryChart";
import {
  getWisStockInvestmentHistories,
  getWisStockRankTrace,
  type WisStockRankSample,
  wisStockInvestmentHistoryError,
  type WisStockInvestmentHistory,
} from "../../../../lib/wisStockInvestmentHistoryClient";
import {
  topWisStockHoldingReturns,
  withRankTrace,
} from "./wisStockInvestmentReturns";
import {
  watchWisStockInvestmentBoard,
  type WisStockBoardConnection,
  type WisStockInvestmentBoardState,
} from "../../../../lib/wisStockInvestmentBoardClient";
import "./WisStockInvestmentBoard.css";
import { resetStudentWisStockPin } from "../../../../lib/wisStocksClient";

const money = (value: number | undefined) =>
  value === undefined ? "—" : value.toLocaleString("ko-KR");
const signed = (value: number) => `${value > 0 ? "+" : ""}${money(value)}`;
const direction = (value: number | undefined) =>
  !value ? "flat" : value > 0 ? "up" : "down";
const time = new Intl.DateTimeFormat("ko-KR", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "Asia/Seoul",
});
const PAGE_SIZE = 20;
const periods = [
  { days: 1, label: "1일" },
  { days: 7, label: "1주" },
  { days: 30, label: "1개월" },
  { days: Infinity, label: "전체" },
];
const holdingReturn = (row: WisStockInvestmentBoardState["rows"][number]) =>
  row.holdingCount > 0 && row.holdingCostBasis > 0
    ? (row.unrealizedPnl / row.holdingCostBasis) * 100
    : null;
const historyVersion = (
  row: WisStockInvestmentBoardState["rows"][number],
  sourceRevision: number,
) =>
  row.accountRevision === undefined
    ? `board:${sourceRevision}`
    : `account:${row.accountRevision}`;
const percent = (value: number | null) =>
  value === null
    ? "미보유"
    : `${value > 0 ? "+" : ""}${value.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}%`;
export default function WisStockInvestmentBoard({
  year,
  semester,
  classKey,
  onClassKeyChange,
  displayOpen,
}: {
  year: string;
  semester: string;
  /** Class scope, shared with the exchange display opened from the tab row. */
  classKey: string;
  onClassKeyChange: (next: string) => void;
  /** The exchange display is open: this board pauses its own live reads. */
  displayOpen: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [snapshot, setData] = useState<WisStockInvestmentBoardState | null>(
    null,
  );
  const [classes, setClasses] = useState<
    WisStockInvestmentBoardState["classes"]
  >([]);
  const [connection, setConnection] =
    useState<WisStockBoardConnection>("CONNECTING");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  // A scope change renders before the watcher effect clears its old snapshot.
  // Gate that snapshot synchronously so old students never enter the new request.
  const data =
    snapshot?.semesterId === `${year}-${semester}` &&
    (classKey === "all"
      ? !snapshot.grade && !snapshot.classNumber
      : `${snapshot.grade}:${snapshot.classNumber}` === classKey)
      ? snapshot
      : null;
  const [sort, setSort] = useState("class");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const displayActive = useRef(false);
  displayActive.current = displayOpen;
  const connectionNow = useRef(connection);
  connectionNow.current = connection;
  // Closing the display resumes a board that paused while it was open.
  const displayWasOpen = useRef(displayOpen);
  useEffect(() => {
    if (
      displayWasOpen.current &&
      !displayOpen &&
      connectionNow.current === "PAUSED" &&
      !document.hidden
    )
      setRetry((value) => value + 1);
    displayWasOpen.current = displayOpen;
  }, [displayOpen]);
  const [histories, setHistories] = useState<WisStockInvestmentHistory[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [historyStale, setHistoryStale] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRetry, setHistoryRetry] = useState(0);
  const [selectedStudentKey, setSelectedStudentKey] = useState("");
  const [periodDays, setPeriodDays] = useState(Infinity);
  // View-local reuse only. Session/connection/scope changes discard it.
  const historyCache = useRef({
    scope: "",
    entries: new Map<string, WisStockInvestmentHistory>(),
    versions: new Map<string, string>(),
  });
  useEffect(() => setSelectedStudentKey(""), [year, semester, classKey]);
  useEffect(() => setVisibleCount(PAGE_SIZE), [year, semester]);
  useEffect(() => {
    setError("");
    setData(null);
    setConnection("CONNECTING");
    const [grade, classNumber] = classKey === "all" ? [] : classKey.split(":");
    try {
      return watchWisStockInvestmentBoard(
        { year, semester, ...(grade ? { grade, classNumber } : {}) },
        (next) => {
          setData(next);
          if (classKey === "all") setClasses(next.classes);
        },
        (next) => {
          setConnection(next);
          if (next !== "CONNECTED") setData(null);
        },
        (failure) => {
          setError(failure.message);
          setData(null);
        },
        () => !displayActive.current,
      );
    } catch {
      setError("조회 범위를 확인하지 못했습니다. 다시 시도해 주세요.");
    }
  }, [year, semester, classKey, retry]);
  const revision = data?.revision;
  useEffect(() => {
    if (data?.status !== "READY") return;
    const scope = createScope({
      root,
      mediaQueries: { reduce: "(prefers-reduced-motion: reduce)" },
    }).add((context) => {
      if (context && !context.matches.reduce)
        animate(".wis-investment-board__number", {
          opacity: [0.55, 1],
          duration: 350,
          ease: "out(2)",
        });
    });
    return () => scope.revert();
  }, [revision]);
  const rows = useMemo(
    () =>
      [...(data?.rows || [])].sort((a, b) => {
        const order =
          sort === "assets"
            ? b.totalAssets - a.totalAssets
            : sort === "pnl"
              ? b.unrealizedPnl - a.unrealizedPnl
              : 0;
        return (
          order ||
          Number(a.grade) - Number(b.grade) ||
          Number(a.classNumber) - Number(b.classNumber) ||
          Number(a.studentNumber) - Number(b.studentNumber) ||
          a.studentKey.localeCompare(b.studentKey)
        );
      }),
    [data, sort],
  );
  const visibleRows = rows.slice(0, visibleCount);
  const totals = data?.totals;
  const ready = data?.status === "READY";
  const live = !error && ready && connection === "CONNECTED";
  const topReturns = useMemo(
    () => (live ? topWisStockHoldingReturns(data?.rows || []) : []),
    [data, live],
  );
  const selectedStudent = live
    ? rows.find((row) => row.studentKey === selectedStudentKey)
    : undefined;
  const chartRows = selectedStudent
    ? [{ ...selectedStudent, returnPercent: holdingReturn(selectedStudent) }]
    : topReturns;
  // Rank/order changes alone do not repeat history reads.
  const historyKeys = JSON.stringify(
    chartRows.map((row) => row.studentKey).sort(),
  );
  const sourceRevision = live ? data.sourceRevision : 0;
  const historyVersions = JSON.stringify(
    chartRows
      .map(
        (row) => [row.studentKey, historyVersion(row, sourceRevision)] as const,
      )
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  const historyScope = JSON.stringify([
    year,
    semester,
    classKey,
    retry,
    historyRetry,
  ]);
  const through = data?.revision || 0;
  const fromMs = Number.isFinite(periodDays)
    ? Math.max(0, (data?.asOfMs || 0) - periodDays * 86400000)
    : 0;
  const traceKey = live ? JSON.stringify([historyScope, through, fromMs]) : "";
  const traceCache = useRef<{
    scope: string;
    fromMs: number;
    readMs: number;
    samples: WisStockRankSample[];
    through: number;
    refresh: number;
  } | null>(null);
  const [trace, setTrace] = useState<{
    key: string;
    samples: WisStockRankSample[];
    error: string;
  } | null>(null);
  const traceReady = !!traceKey && trace?.key === traceKey;
  const showTop = !selectedStudent && !displayOpen;
  useEffect(() => {
    if (!live) {
      traceCache.current = null;
      setTrace(null);
      return;
    }
    if (!showTop || !through || traceReady) return;
    let active = true;
    const [grade = "", classNumber = ""] =
      classKey === "all" ? [] : classKey.split(":");
    const ownerScope = JSON.stringify([year, semester, classKey]);
    const cached =
      traceCache.current?.scope === ownerScope &&
      traceCache.current.fromMs <= fromMs
        ? traceCache.current
        : null;
    if (
      cached &&
      cached.through === through &&
      cached.refresh === historyRetry
    ) {
      setTrace({
        key: traceKey,
        samples: cached.samples.filter((sample) => sample.atMs >= fromMs),
        error: "",
      });
      return;
    }
    void getWisStockRankTrace(
      {
        year,
        semester,
        grade,
        classNumber,
        through,
        fromMs,
        sinceMs: cached?.readMs || 0,
      },
      () => active,
    )
      .then(({ samples: changes, readMs }) => {
        if (!active) return;
        const merged = new Map(
          (cached?.samples || [])
            .filter((sample) => sample.atMs >= fromMs)
            .map((sample) => [sample.revision, sample]),
        );
        changes.forEach((sample) => merged.set(sample.revision, sample));
        const samples = [...merged.values()].sort(
          (a, b) => a.revision - b.revision,
        );
        traceCache.current = {
          scope: ownerScope,
          fromMs,
          readMs,
          samples,
          through,
          refresh: historyRetry,
        };
        setTrace({ key: traceKey, samples, error: "" });
      })
      .catch((failure) => {
        if (active)
          setTrace({
            key: traceKey,
            samples: [],
            error: wisStockInvestmentHistoryError(failure),
          });
      });
    return () => {
      active = false;
    };
  }, [live, showTop, through, traceReady, traceKey, year, semester, classKey]);
  const selectedHoldings =
    selectedStudent && historyCache.current.scope === historyScope
      ? histories.find(
          (history) =>
            history.studentKey === selectedStudent.studentKey &&
            history.semesterId === `${year}-${semester}` &&
            historyCache.current.versions.get(history.studentKey) ===
              historyVersion(selectedStudent, sourceRevision),
        )?.holdings
      : undefined;
  useEffect(() => {
    let active = true;
    const studentKeys: string[] = JSON.parse(historyKeys);
    const versions = new Map<string, string>(JSON.parse(historyVersions));
    setHistories([]);
    setHistoryError("");
    setHistoryStale(false);
    setHistoryLoading(false);
    if (!live) {
      historyCache.current = {
        scope: "",
        entries: new Map(),
        versions: new Map(),
      };
      return;
    }
    if (historyCache.current.scope !== historyScope)
      historyCache.current = {
        scope: historyScope,
        entries: new Map(),
        versions: new Map(),
      };
    if (!studentKeys.length) return;
    const missing = studentKeys.filter((key) => {
      const cached = historyCache.current.entries.get(key);
      return (
        !cached || historyCache.current.versions.get(key) !== versions.get(key)
      );
    });
    const showCached = () =>
      setHistories(
        studentKeys.map((key) => historyCache.current.entries.get(key)!),
      );
    if (!missing.length) {
      showCached();
      return;
    }
    setHistoryLoading(true);
    const [grade = "", classNumber = ""] =
      classKey === "all" ? [] : classKey.split(":");
    void getWisStockInvestmentHistories(
      {
        year,
        semester,
        grade,
        classNumber,
        studentKeys: missing,
      },
      Object.fromEntries(versions),
    )
      .then((next) => {
        if (!active || historyCache.current.scope !== historyScope) return;
        // A new operation may land after the one-time summary and before detail opens.
        if (
          next.some((history) => {
            const requested = versions.get(history.studentKey);
            return (
              requested?.startsWith("account:") &&
              requested !== "account:" + history.sourceRevision
            );
          })
        ) {
          setHistoryStale(true);
          return;
        }
        next.forEach((history) => {
          historyCache.current.entries.set(history.studentKey, history);
          const requested = versions.get(history.studentKey)!;
          // Legacy rows retain whole-board invalidation. Account revisions
          // allow unaffected students to survive another student's trade.
          historyCache.current.versions.set(
            history.studentKey,
            requested.startsWith("account:")
              ? `account:${history.sourceRevision}`
              : requested,
          );
        });
        showCached();
      })
      .catch((failure) => {
        if (active) setHistoryError(wisStockInvestmentHistoryError(failure));
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    year,
    semester,
    classKey,
    live,
    historyKeys,
    historyVersions,
    historyScope,
  ]);
  useEffect(() => {
    if (!live || !data || historyCache.current.scope !== historyScope) return;
    // Keep actual quote observations for visited students without rereading ledgers.
    const cached = historyCache.current.entries;
    cached.forEach((history, key) => {
      const row = data.rows.find((item) => item.studentKey === key);
      if (
        !row ||
        data.asOfMs <= history.asOfMs ||
        historyCache.current.versions.get(key) !==
          historyVersion(row, sourceRevision)
      )
        return;
      cached.set(key, {
        ...history,
        asOfMs: data.asOfMs,
        priceRevision: data.priceRevision,
        points: [
          ...history.points,
          {
            atMs: data.asOfMs,
            holdingValue: row.holdingValue,
            holdingCostBasis: row.holdingCostBasis,
          },
        ],
      });
    });
    setHistories((previous) =>
      previous.map((history) => cached.get(history.studentKey) || history),
    );
  }, [data, live, historyScope]);
  const historySeries = chartRows.map((row) => {
    const history = histories.find(
      (item) =>
        item.studentKey === row.studentKey &&
        item.semesterId === `${year}-${semester}` &&
        historyCache.current.scope === historyScope &&
        historyCache.current.versions.get(item.studentKey) ===
          historyVersion(row, sourceRevision),
    );
    return {
      studentKey: row.studentKey,
      studentName: row.displayName,
      studentLabel: `${row.grade}-${row.classNumber} · ${row.studentNumber}번`,
      returnPercent: row.returnPercent,
      // The latest point is the actual scoped board observation, not an
      // interpolated or synthetic past return. Price updates add no requests.
      observations: history
        ? [
            ...history.points,
            ...(data && data.asOfMs > history.asOfMs
              ? [
                  {
                    atMs: data.asOfMs,
                    holdingValue: row.holdingValue,
                    holdingCostBasis: row.holdingCostBasis,
                  },
                ]
              : []),
          ]
        : [],
    };
  });
  const traceSamples = showTop && traceReady ? trace.samples : [];
  const displaySeries = useMemo(() => {
    if (!data || !traceSamples.length) return historySeries;
    const latest = {
      atMs: data.asOfMs,
      revision: data.revision,
      leaders: topReturns,
    };
    return withRankTrace(historySeries, rows, [
      ...traceSamples.filter((sample) => sample.revision < latest.revision),
      latest,
    ]);
  }, [historySeries, traceSamples, data, topReturns, rows]);
  const traceError = showTop && traceReady ? trace.error : "";
  const chartAsOfMs = Math.max(
    data?.asOfMs || 0,
    ...histories.map((history) => history.asOfMs),
  );
  const chartRange = Number.isFinite(periodDays)
    ? {
        fromMs: Math.max(1, chartAsOfMs - periodDays * 86_400_000),
        toMs: chartAsOfMs,
      }
    : undefined;
  const chartTitle = selectedStudent
    ? `${selectedStudent.displayName}의 보유 수익률`
    : "보유 수익률 상위 5명";
  const status = error
    ? "연결 오류"
    : connection === "PAUSED"
      ? "조회 일시 중지"
      : connection === "OFFLINE"
        ? "오프라인"
        : connection === "CONNECTING"
          ? "연결 중"
          : ready
            ? "조회 완료"
            : "투자 현황 대기";
  const stats = [
    { label: "투자 학생", value: totals?.studentCount, unit: "명" },
    { label: "계좌 현금", value: totals?.stockCash, unit: "위스" },
    { label: "매수 예약", value: totals?.reservedCash, unit: "위스" },
    { label: "주식 평가액", value: totals?.holdingValue, unit: "위스" },
    { label: "실현손익", value: totals?.realizedPnl, unit: "위스", pnl: true },
    {
      label: "평가손익",
      value: totals?.unrealizedPnl,
      unit: "위스",
      pnl: true,
    },
  ];
  const content = (
    <div
      ref={root}
      className="wis-investment-board"
      aria-label="학생 투자 현황"
    >
      <div className="wis-investment-board__toolbar">
        <h2 className="sr-only">학생 투자 현황</h2>
        <label>
          학급
          <select
            aria-label="투자 현황 학급"
            value={classKey}
            onChange={(event) => {
              onClassKeyChange(event.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
          >
            <option value="all">전체</option>
            {classes.map((item) => (
              <option
                key={`${item.grade}:${item.classNumber}`}
                value={`${item.grade}:${item.classNumber}`}
              >
                {item.grade}학년 {item.classNumber}반
              </option>
            ))}
          </select>
        </label>
        <InfoHelp label="투자 현황 기준">
          <p>
            주식 계좌의 현금에는 매수 예약금이 포함됩니다. 총자산은 계좌 현금과
            체결된 주식 평가액의 합계입니다. 평가손익은 매수 수수료를 포함한
            보유 원가와 비교하며, 실현손익과 구분합니다. 일반 지갑의 위스는
            포함하지 않습니다.
          </p>
        </InfoHelp>
        <RefreshButton
          label="투자 현황 새로고침"
          loading={connection === "CONNECTING" && !error}
          onClick={() => setRetry((value) => value + 1)}
        />
      </div>
      <div className="wis-investment-board__status" role="status">
        <span className={live ? "is-live" : ""}>{status}</span>
        {ready && (
          <time dateTime={new Date(data.asOfMs).toISOString()}>
            {time.format(data.asOfMs)} 기준
          </time>
        )}
      </div>
      {error && (
        <div role="alert" className="wis-stocks__error">
          <p>{error}</p>
          {error && (
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
            >
              다시 조회
            </button>
          )}
        </div>
      )}
      <div className="wis-investment-board__stats" aria-label="투자 합계">
        {stats.map((stat) => (
          <div key={stat.label}>
            <span>{stat.label}</span>
            <strong
              className={`wis-investment-board__number${stat.pnl ? ` is-${direction(stat.value)}` : ""}`}
            >
              {stat.pnl && stat.value !== undefined
                ? signed(stat.value)
                : money(stat.value)}{" "}
              <small>{stat.unit}</small>
            </strong>
          </div>
        ))}
      </div>
      <div className="wis-investment-board__workspace">
        <section
          className="wis-investment-board__students"
          aria-label="투자 학생 목록"
        >
          <div className="wis-investment-board__list-heading">
            <span>
              {ready ? `${rows.length.toLocaleString()}명` : "학생별 투자 현황"}
            </span>
            <div className="wis-investment-board__sort">
              <label htmlFor="wis-investment-sort">정렬</label>
              <InfoHelp
                label="투자 현황 정렬 기준"
                sections={[
                  {
                    title: "총자산 높은 순",
                    items: [
                      "주식 계좌 현금 + 현재 보유 주식의 평가액 기준",
                      "매수 예약금은 계좌 현금에 포함, 일반 위스 지갑은 제외",
                      "총자산이 많은 학생부터 표시",
                    ],
                  },
                  {
                    title: "평가손익 높은 순",
                    items: [
                      "현재 보유 주식의 평가액 − 해당 주식의 매수 원가 기준",
                      "이미 매도해 확정된 실현손익과 수익률은 제외",
                      "평가이익이 큰 학생부터 표시, 손실은 작은 학생부터 표시",
                    ],
                  },
                  { items: ["같은 금액이면 학년·반·번호순"] },
                ]}
              />
              <select
                id="wis-investment-sort"
                aria-label="투자 현황 정렬"
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
              >
                <option value="class">학급·번호</option>
                <option value="assets">총자산 높은 순</option>
                <option value="pnl">평가손익 높은 순</option>
              </select>
            </div>
          </div>
          <div
            className="wis-investment-board__list"
            tabIndex={0}
            role="region"
            aria-label="학생 투자 내역"
            aria-busy={connection === "CONNECTING" && !error}
          >
            {ready && rows.length > 0 ? (
              <ul>
                {visibleRows.map((row) => {
                  const value = holdingReturn(row);
                  return (
                    <li key={row.studentKey}>
                      <button
                        type="button"
                        className="wis-investment-board__student"
                        aria-pressed={
                          selectedStudent?.studentKey === row.studentKey
                        }
                        onClick={() => setSelectedStudentKey(row.studentKey)}
                      >
                        <span className="wis-investment-board__identity">
                          <strong>{row.displayName}</strong>
                          <small>
                            {row.grade}학년 {row.classNumber}반 ·{" "}
                            {row.studentNumber}번
                          </small>
                        </span>
                        <span className="wis-investment-board__student-values">
                          <strong
                            className={`is-${direction(value ?? undefined)}`}
                          >
                            {percent(value)}
                          </strong>
                          <small>총자산 {money(row.totalAssets)} 위스</small>
                        </span>
                      </button>
                    </li>
                  );
                })}
                {rows.length > PAGE_SIZE && (
                  <li className="wis-investment-board__load-more">
                    {visibleRows.length < rows.length ? (
                      <WisStockLoadMore
                        onClick={() =>
                          setVisibleCount((count) =>
                            Math.min(count + PAGE_SIZE, rows.length),
                          )
                        }
                        progress={`${visibleRows.length} / ${rows.length}명`}
                      />
                    ) : (
                      <span role="status">
                        {visibleRows.length} / {rows.length}명
                      </span>
                    )}
                  </li>
                )}
              </ul>
            ) : !error && connection === "CONNECTING" ? (
              <InlineLoading />
            ) : (
              <div className="wis-investment-board__empty">
                <strong>
                  {error
                    ? "투자 현황을 불러오지 못했습니다."
                    : connection === "PAUSED" || connection === "OFFLINE"
                      ? "투자 현황 조회가 중지되었습니다."
                      : ready
                        ? "투자 내역이 없습니다."
                        : "아직 집계된 투자 현황이 없습니다."}
                </strong>
              </div>
            )}
          </div>
        </section>
        <section
          className="wis-investment-board__returns"
          aria-label="학생 보유 수익률"
          data-view={selectedStudent ? "student" : "top-five"}
        >
          <div className="wis-investment-board__returns-heading">
            <h3>{chartTitle}</h3>
            <InfoHelp label="보유 수익률 변화 기준">
              <p>
                상위 5명에서 벗어난 학생은 당시 순위에 들었던 구간만 남습니다.
                개인을 선택하면 전체 보유 기록을 볼 수 있습니다. 당시 주식
                평가손익을 수수료가 포함된 보유 원가로 나눈 비율이며, 계좌
                현금과 실현손익은 제외합니다. 보관된 실제 시세와 체결 기록을
                사용하며, 시세 기록이 없거나 주식을 보유하지 않은 구간은 선을
                잇지 않습니다. 기간은 마지막 확인 시각부터 최근 24시간·7일·30일
                또는 보관된 전체 기록입니다.
              </p>
            </InfoHelp>
            <RefreshButton
              label="수익률 기록 새로고침"
              disabled={!live}
              loading={historyLoading}
              onClick={() => setHistoryRetry((value) => value + 1)}
            />
          </div>
          <div className="wis-investment-board__chart-controls">
            <div
              className="ws-page-tabs"
              role="group"
              aria-label="수익률 조회 기간"
            >
              {periods.map((period) => (
                <button
                  key={period.label}
                  type="button"
                  aria-pressed={periodDays === period.days}
                  onClick={() => setPeriodDays(period.days)}
                >
                  {period.label}
                </button>
              ))}
            </div>
            {selectedStudent && (
              <button
                type="button"
                className="wis-investment-board__top-five"
                onClick={() => setSelectedStudentKey("")}
              >
                상위 5명 보기
              </button>
            )}
          </div>
          {!live ? (
            <p className="wis-investment-board__returns-empty">
              투자 현황을 불러오면 수익률 기록을 확인할 수 있습니다.
            </p>
          ) : !chartRows.length &&
            !displaySeries.length &&
            (!showTop || (traceReady && !traceError)) ? (
            <p className="wis-investment-board__returns-empty">
              보유 주식이 있는 학생이 없습니다.
            </p>
          ) : historyStale ? (
            <div className="wis-stocks__error" role="status">
              <p>조회한 뒤 학생 계좌가 갱신되었습니다.</p>
              <button
                type="button"
                onClick={() => setRetry((value) => value + 1)}
              >
                투자 현황 다시 조회
              </button>
            </div>
          ) : historyError || traceError ? (
            <div className="wis-stocks__error" role="alert">
              <p>{historyError || traceError}</p>
              <button
                type="button"
                onClick={() => setHistoryRetry((value) => value + 1)}
              >
                수익률 기록 다시 조회
              </button>
            </div>
          ) : historyLoading || (showTop && !traceReady) ? (
            <InlineLoading />
          ) : (
            <WisStockReturnHistoryChart
              series={displaySeries}
              range={chartRange}
              label={chartTitle}
            />
          )}
          {selectedStudent && (
            <>
              <dl
                className="wis-investment-board__detail"
                aria-label={`${selectedStudent.displayName} 투자 상세`}
              >
                {[
                  {
                    label: "계좌 현금",
                    value: money(selectedStudent.stockCash),
                  },
                  {
                    label: "매수 예약",
                    value: money(selectedStudent.reservedCash),
                  },
                  {
                    label: "보유 종목",
                    value: `${selectedStudent.holdingCount}개`,
                  },
                  {
                    label: "주식 평가액",
                    value: money(selectedStudent.holdingValue),
                  },
                  {
                    label: "보유 원가",
                    value: money(selectedStudent.holdingCostBasis),
                  },
                  {
                    label: "총자산",
                    value: money(selectedStudent.totalAssets),
                  },
                  {
                    label: "실현손익",
                    value: signed(selectedStudent.realizedPnl),
                    className: `is-${direction(selectedStudent.realizedPnl)}`,
                  },
                  {
                    label: "평가손익",
                    value: signed(selectedStudent.unrealizedPnl),
                    className: `is-${direction(selectedStudent.unrealizedPnl)}`,
                  },
                ].map((item) => (
                  <div key={item.label}>
                    <dt>{item.label}</dt>
                    <dd className={item.className}>
                      {item.value}
                      {item.label !== "보유 종목" && <small> 위스</small>}
                    </dd>
                  </div>
                ))}
              </dl>
              <section
                className="wis-investment-board__holdings"
                aria-label={`${selectedStudent.displayName} 보유 주식`}
              >
                <h4>보유 주식</h4>
                {selectedHoldings === undefined &&
                historyLoading &&
                !historyStale &&
                !historyError ? (
                  <InlineLoading />
                ) : selectedHoldings === undefined ? (
                  <p role="status">
                    {historyStale
                      ? "투자 현황을 다시 조회해 주세요."
                      : historyError
                        ? "보유 종목을 확인하지 못했습니다."
                        : "조회된 보유 종목 내역이 없습니다."}
                  </p>
                ) : selectedHoldings.length === 0 ? (
                  <p>보유한 주식이 없습니다.</p>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">종목</th>
                        <th scope="col">보유 수량</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedHoldings.map((holding) => (
                        <tr key={holding.stockId}>
                          <td>{holding.name}</td>
                          <td>{holding.quantity.toLocaleString("ko-KR")}주</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
              <WisStockPinReset
                key={selectedStudent.studentKey}
                year={year}
                semester={semester}
                studentKey={selectedStudent.studentKey}
                name={selectedStudent.displayName}
              />
            </>
          )}
        </section>
      </div>
    </div>
  );
  return content;
}

/** 학생이 위스 비밀번호(주식 계좌·상점·아바타·경매 공용)를 잊었거나 여러 번 틀려 잠겼을 때 지운다. */
function WisStockPinReset({
  year,
  semester,
  studentKey,
  name,
}: {
  year: string;
  semester: string;
  studentKey: string;
  name: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const reset = async () => {
    if (
      !window.confirm(
        `${name} 학생의 위스 비밀번호를 초기화할까요?\n학생은 다시 로그인한 뒤 위스를 쓰거나 위스피를 열 때 새 비밀번호를 만듭니다.`,
      )
    )
      return;
    setBusy(true);
    setMessage("");
    try {
      await resetStudentWisStockPin({ year, semester }, studentKey);
      setMessage("비밀번호를 초기화했습니다.");
    } catch (error) {
      setMessage(
        (error as Error)?.message?.replace(/^Firebase:\s*/, "") ||
          "비밀번호를 초기화하지 못했습니다.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="wis-investment-board__pin"
      aria-label={`${name} 위스 비밀번호`}
    >
      <h4>위스 비밀번호</h4>
      <button type="button" disabled={busy} onClick={() => void reset()}>
        {busy ? "초기화 중" : "비밀번호 초기화"}
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
