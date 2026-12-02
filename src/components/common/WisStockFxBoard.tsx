import type { ReactNode } from "react";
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

/** The exchange-booth rate board: 1,000유스 = N위스 in LED digits. */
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
                YUS
              </span>
              <span>
                1,000 <small>유스</small>
              </span>
            </span>
            <span className="wis-fx-board__equals" aria-hidden="true">
              =
            </span>
            <span className="wis-fx-board__led">
              <span className="sr-only">1,000유스는 {money(fx.rate)}위스</span>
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
              1 유스 ≈ <b>{(fx.rate / 1000).toFixed(3)}</b> 위스
            </li>
            <li>
              1 위스 ≈ <b>{(1000 / fx.rate).toFixed(3)}</b> 유스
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

/** Recent daily rates, newest first, with a bar for the range. */
export function WisStockFxHistory({
  history,
  limit = 7,
}: {
  history: WisStockFxBoardRate["history"];
  limit?: number;
}) {
  const points = history.slice(-(limit + 1));
  const rows = points
    .map((point, index) => ({
      ...point,
      change: index ? point.rate - points[index - 1].rate : null,
    }))
    .slice(points.length > limit ? 1 : 0)
    .reverse();
  if (!rows.length) return null;
  const rates = rows.map((row) => row.rate);
  const low = Math.min(...rates);
  const high = Math.max(...rates);
  return (
    <section className="wis-fx-history" aria-label="최근 환율">
      <h2 className="wis-fx-history__title">최근 환율</h2>
      <ol>
        {rows.map((row) => (
          <li key={row.dayKey}>
            <span className="wis-fx-history__day">
              {monthDay(row.dayKey)}
              <small>({weekday(row.dayKey)})</small>
            </span>
            <span className="wis-fx-history__bar" aria-hidden="true">
              <i
                style={{
                  width: `${high === low ? 60 : 24 + ((row.rate - low) / (high - low)) * 76}%`,
                }}
              />
            </span>
            <strong>{money(row.rate)}</strong>
            <span
              className={`wis-fx-history__change ${row.change === null || row.change === 0 ? "is-flat" : row.change > 0 ? "is-up" : "is-down"}`}
            >
              {row.change === null
                ? "—"
                : row.change === 0
                  ? "보합"
                  : `${row.change > 0 ? "▲" : "▼"} ${money(Math.abs(row.change))}`}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
