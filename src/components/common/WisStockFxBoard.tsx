import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import "./wisStockFxBoard.css";

/** Fields shared by the public daily rate (students) and the teacher snapshot. */
export interface WisStockFxBoardRate {
  rate: number;
  krwPerUsd: number;
  dayKey: string;
  sourceDate: string;
  source: string;
  current: boolean;
  history: { dayKey: string; rate: number }[];
}

const money = (value: number) => value.toLocaleString("ko-KR");
const monthDay = (dayKey: string) => {
  const [, month, day] = dayKey.split("-").map(Number);
  return `${month}.${day}`;
};
const weekday = (dayKey: string) =>
  ["일", "월", "화", "수", "목", "금", "토"][
    new Date(`${dayKey}T00:00:00Z`).getUTCDay()
  ];

// Seven-segment glyphs (same geometry as the teacher exchange display).
const segments = {
  a: "M3 2 5 0h12l2 2-2.5 2.5h-11z",
  b: "M19.8 3l1.7 1.7v10.8l-2.2 2.2-2.3-2.3V5.8z",
  c: "M19.3 18.3l2.2 2.2v10.8L19.8 33 17 30.2v-9.6z",
  d: "M3 34l2.5-2.5h11L19 34l-2 2H5z",
  e: "M2.7 18.3 5 20.6v9.6L2.2 33 .5 31.3V20.5z",
  f: "M2.2 3 5 5.8v9.6l-2.3 2.3L.5 15.5V4.7z",
  g: "M3.5 18l2.3-2.1h10.4l2.3 2.1-2.3 2.1H5.8z",
};
const digitPath = [
  "abcdef",
  "bc",
  "abdeg",
  "abcdg",
  "bcfg",
  "acdfg",
  "acdefg",
  "abc",
  "abcdefg",
  "abcdfg",
].map((bars) =>
  Array.from(bars, (bar) => segments[bar as keyof typeof segments]).join(" "),
);

/** A static LED number. The rate changes once a day, so it never animates. */
function SegmentNumber({ value }: { value: string }) {
  let width = 0;
  const glyphs = Array.from(value).flatMap((character) => {
    const x = width;
    if (character === ",") {
      width += 9;
      return [{ x, path: "M1 31h4v4l-3.5 5H0L2 35H1z", digit: false }];
    }
    if (character === ".") {
      width += 9;
      return [{ x, path: "M1 31h4v5H1z", digit: false }];
    }
    const index = Number(character);
    if (!Number.isInteger(index)) return [];
    width += 26;
    return [{ x, path: digitPath[index], digit: true }];
  });
  const box = width + 2;
  return (
    <svg
      className="wis-fx-board__digits"
      viewBox={`0 0 ${box} 42`}
      style={{ aspectRatio: `${box} / 42` }}
      focusable="false"
      aria-hidden="true"
    >
      <g transform="translate(1 3)" fill="currentColor">
        {glyphs.map(({ x, path, digit }) => (
          <g key={x} transform={`translate(${x})`}>
            {digit && <path d={digitPath[8]} opacity=".07" />}
            <path d={path} />
          </g>
        ))}
      </g>
    </svg>
  );
}

function previousRate(fx: WisStockFxBoardRate) {
  return fx.history.filter((point) => point.dayKey < fx.dayKey).at(-1) ?? null;
}

/** The exchange-booth rate board: 1,000어스 = N위스 in LED digits. */
export function WisStockFxBoard({
  fx,
  loading = false,
  status,
  actions,
}: {
  fx: WisStockFxBoardRate | null;
  loading?: boolean;
  /** Whether the counter is open now. */
  status?: { open: boolean; label: string };
  actions?: ReactNode;
}) {
  const previous = fx ? previousRate(fx) : null;
  const change = fx && previous ? fx.rate - previous.rate : null;
  const percent =
    change !== null && previous ? (change / previous.rate) * 100 : null;
  const tone =
    change === null || change === 0
      ? "is-flat"
      : change > 0
        ? "is-up"
        : "is-down";
  return (
    <section className="wis-fx-board" aria-label="오늘의 환율">
      <div className="wis-fx-board__bar">
        <strong className="wis-fx-board__title">오늘의 환율</strong>
        {fx && (
          <span className="wis-fx-board__date">
            {monthDay(fx.dayKey)}({weekday(fx.dayKey)}) 고시
          </span>
        )}
        {(status || actions) && (
          <span className="wis-fx-board__tools">
            {status && (
              <span
                className={`wis-fx-board__lamp ${status.open ? "is-open" : "is-closed"}`}
                role="status"
              >
                {status.label}
              </span>
            )}
            {actions}
          </span>
        )}
      </div>
      {fx ? (
        <>
          <div className="wis-fx-board__quote">
            <span className="wis-fx-board__base">
              <span className="wis-fx-board__code" aria-hidden="true">
                Us
              </span>
              <span>
                1,000 <small>어스</small>
              </span>
            </span>
            <span className="wis-fx-board__equals" aria-hidden="true">
              =
            </span>
            <span className="wis-fx-board__led">
              <span className="sr-only">1,000어스는 {money(fx.rate)}위스</span>
              <SegmentNumber value={money(fx.rate)} />
              <small aria-hidden="true">위스</small>
            </span>
            <span className={`wis-fx-board__change ${tone}`}>
              <span>전일 대비</span>
              <strong>
                {change === null
                  ? "—"
                  : change === 0
                    ? "보합"
                    : `${change > 0 ? "▲" : "▼"} ${money(Math.abs(change))}`}
              </strong>
              {percent !== null && change !== 0 && (
                <small>
                  {percent > 0 ? "+" : ""}
                  {percent.toFixed(2)}%
                </small>
              )}
            </span>
          </div>
          <ul className="wis-fx-board__facts">
            <li>
              1 어스 ≈ <b>{(fx.rate / 1000).toFixed(3)}</b> 위스
            </li>
            <li>
              1 위스 ≈ <b>{(1000 / fx.rate).toFixed(3)}</b> 어스
            </li>
            <li>
              원/달러 <b>{fx.krwPerUsd.toLocaleString("ko-KR")}</b>원
            </li>
            <li>
              {monthDay(fx.sourceDate)} {fx.source}
            </li>
          </ul>
          {!fx.current && (
            <p className="wis-fx-board__stale" role="status">
              오늘 환율 대기 중 · 이전 고시 환율
            </p>
          )}
        </>
      ) : (
        <p className="wis-fx-board__empty">
          {loading ? "환율 확인 중" : "아직 고시된 환율이 없습니다."}
        </p>
      )}
    </section>
  );
}

const DAY_MS = 86_400_000;
const dayNumber = (dayKey: string) =>
  Date.parse(`${dayKey}T00:00:00Z`) / DAY_MS;
const changeTone = (change: number | null) =>
  change === null || change === 0
    ? "is-flat"
    : change > 0
      ? "is-up"
      : "is-down";
const changeText = (change: number | null) =>
  change === null
    ? "—"
    : change === 0
      ? "보합"
      : `${change > 0 ? "▲" : "▼"} ${money(Math.abs(change))}`;

/** Round gridline values around the daily rates (never from zero: a rate line
 * reads its movement, not its size). */
function rateAxis(low: number, high: number) {
  const pad = high === low ? 5 : 0;
  const rough = Math.max(1, (high + pad - (low - pad)) / 4);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step =
    ([1, 2, 5, 10].find((value) => value * magnitude >= rough) ?? 10) *
    magnitude;
  const start = Math.floor((low - pad) / step) * step;
  const end = Math.max(start + step, Math.ceil((high + pad) / step) * step);
  const ticks: number[] = [];
  for (let value = start; value <= end + step / 2; value += step)
    ticks.push(value);
  return { start, end, ticks };
}

/** Recent daily rates as a line, oldest to newest, placed by calendar day. */
export function WisStockFxHistory({
  history,
  limit = 7,
}: {
  history: WisStockFxBoardRate["history"];
  limit?: number;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const id = useId().replace(/:/g, "");
  const [width, setWidth] = useState(480);
  const [active, setActive] = useState<number | null>(null);
  const points = history.slice(-(limit + 1));
  const rows = points
    .map((point, index) => ({
      ...point,
      change: index ? point.rate - points[index - 1].rate : null,
    }))
    .slice(points.length > limit ? 1 : 0);
  const hasRows = rows.length > 0;
  useEffect(() => {
    if (!canvas.current) return;
    const measure = () =>
      setWidth(Math.max(240, canvas.current?.clientWidth || 480));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, [hasRows]);
  if (!hasRows) return null;

  const rates = rows.map((row) => row.rate);
  const axis = rateAxis(Math.min(...rates), Math.max(...rates));
  const height = 216,
    left = 48,
    right = width - 12,
    top = 30,
    bottom = height - 44,
    inset = 18;
  const firstDay = dayNumber(rows[0].dayKey);
  const span = dayNumber(rows[rows.length - 1].dayKey) - firstDay;
  const plotted = rows.map((row) => ({
    ...row,
    x:
      left +
      inset +
      (span > 0 ? (dayNumber(row.dayKey) - firstDay) / span : 0.5) *
        (right - left - inset * 2),
    y:
      bottom -
      ((row.rate - axis.start) / (axis.end - axis.start)) * (bottom - top),
  }));
  const last = plotted[plotted.length - 1];
  const before = plotted[plotted.length - 2];
  // The latest value sits on the side its incoming segment leaves free.
  const labelBelow =
    before !== undefined && before.y < last.y && last.y + 22 < bottom;
  const spacing = (right - left - inset * 2) / Math.max(1, plotted.length - 1);
  const labelEvery = Math.max(1, Math.ceil(44 / spacing));
  const selected =
    active !== null && active < plotted.length ? plotted[active] : null;
  const tooltipWidth = 124;
  const inspect = (clientX: number) => {
    if (!canvas.current) return;
    const localX = clientX - canvas.current.getBoundingClientRect().left;
    let nearest = 0;
    plotted.forEach((point, index) => {
      if (Math.abs(point.x - localX) < Math.abs(plotted[nearest].x - localX))
        nearest = index;
    });
    setActive(nearest);
  };
  return (
    <section className="wis-fx-history" aria-label="최근 환율">
      <h2 className="wis-fx-history__title">최근 환율</h2>
      <p id={`${id}-help`} className="sr-only">
        그래프에 마우스를 올리거나 터치하면 그날 환율을 확인합니다. 키보드 좌우
        방향키로 날짜를 이동하고 Escape로 말풍선을 닫습니다.
      </p>
      <div
        ref={canvas}
        className="wis-fx-history__canvas"
        tabIndex={0}
        role="group"
        aria-label={`최근 환율 그래프, ${monthDay(rows[0].dayKey)}부터 ${monthDay(last.dayKey)}까지`}
        aria-describedby={`${id}-help${selected ? ` ${id}-value` : ""}`}
        onFocus={() => setActive(plotted.length - 1)}
        onBlur={() => setActive(null)}
        onPointerMove={(event) => {
          if (event.pointerType === "mouse") inspect(event.clientX);
        }}
        onPointerDown={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          inspect(event.clientX);
        }}
        onPointerLeave={(event) => {
          if (
            event.pointerType === "mouse" &&
            document.activeElement !== canvas.current
          )
            setActive(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setActive(null);
            return;
          }
          if (
            ![
              "ArrowLeft",
              "ArrowRight",
              "ArrowUp",
              "ArrowDown",
              "Home",
              "End",
            ].includes(event.key)
          )
            return;
          event.preventDefault();
          const current = active ?? plotted.length - 1;
          setActive(
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? plotted.length - 1
                : Math.max(
                    0,
                    Math.min(
                      plotted.length - 1,
                      current +
                        (["ArrowLeft", "ArrowDown"].includes(event.key)
                          ? -1
                          : 1),
                    ),
                  ),
          );
        }}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          aria-hidden="true"
          focusable="false"
        >
          <text x={left} y="14" className="wis-fx-history__caption">
            위스 (1,000어스당)
          </text>
          <g className="wis-fx-history__grid">
            {axis.ticks.map((tick) => {
              const tickY =
                bottom -
                ((tick - axis.start) / (axis.end - axis.start)) *
                  (bottom - top);
              return (
                <g key={tick}>
                  <line x1={left} x2={right} y1={tickY} y2={tickY} />
                  <text x={left - 8} y={tickY} dy=".35em" textAnchor="end">
                    {money(tick)}
                  </text>
                </g>
              );
            })}
          </g>
          <g className="wis-fx-history__days">
            {plotted.map((point, index) =>
              (plotted.length - 1 - index) % labelEvery ? null : (
                <text key={point.dayKey} x={point.x} y={bottom + 20}>
                  <tspan x={point.x}>{monthDay(point.dayKey)}</tspan>
                  <tspan x={point.x} dy="15">
                    ({weekday(point.dayKey)})
                  </tspan>
                </text>
              ),
            )}
          </g>
          {selected && (
            <line
              className="wis-fx-history__crosshair"
              x1={selected.x}
              x2={selected.x}
              y1={top - 6}
              y2={bottom}
            />
          )}
          <polyline
            className="wis-fx-history__line"
            points={plotted.map((point) => `${point.x},${point.y}`).join(" ")}
          />
          {plotted.map((point, index) => (
            <circle
              key={point.dayKey}
              className={`wis-fx-history__dot${index === plotted.length - 1 ? " is-latest" : ""}`}
              cx={point.x}
              cy={point.y}
              r={index === active ? 6 : index === plotted.length - 1 ? 5 : 4}
            />
          ))}
          <text
            className="wis-fx-history__latest"
            x={last.x + 8}
            y={labelBelow ? last.y + 22 : last.y - 12}
            textAnchor="end"
          >
            {money(last.rate)}
          </text>
        </svg>
        {selected && (
          <div
            id={`${id}-value`}
            role="tooltip"
            aria-live="polite"
            className="wis-fx-history__tooltip"
            style={{
              width: tooltipWidth,
              left: Math.max(
                4,
                Math.min(
                  width - tooltipWidth - 4,
                  selected.x - tooltipWidth / 2,
                ),
              ),
              top: selected.y - 74 >= 0 ? selected.y - 74 : selected.y + 16,
            }}
          >
            <span>
              {monthDay(selected.dayKey)}({weekday(selected.dayKey)})
            </span>
            <strong>{money(selected.rate)} 위스</strong>
            <small
              className={`wis-fx-history__change ${changeTone(selected.change)}`}
            >
              {selected.change === null
                ? "전일 기록 없음"
                : `전일 대비 ${changeText(selected.change)}`}
            </small>
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>최근 환율 (1,000어스당 위스)</caption>
        <thead>
          <tr>
            <th scope="col">날짜</th>
            <th scope="col">환율</th>
            <th scope="col">전일 대비</th>
          </tr>
        </thead>
        <tbody>
          {[...rows].reverse().map((row) => (
            <tr key={row.dayKey}>
              <th scope="row">
                {monthDay(row.dayKey)}({weekday(row.dayKey)})
              </th>
              <td>{money(row.rate)} 위스</td>
              <td>{changeText(row.change)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
