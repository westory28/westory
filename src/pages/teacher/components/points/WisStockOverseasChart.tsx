import { useMemo, useState } from "react";
import StockChart, {
  stockObservations,
} from "../../../../components/common/WisStockPriceChart";
import overseasCatalog from "../../../../../functions/wisStockOverseasCatalog.json";
import {
  catalogExitAtMs,
  catalogSessionAtMs,
  type WisStockCatalogPlan,
} from "../../../../../functions/wisStockCatalogTimeline.mjs";
import type { WisStock } from "../../../../lib/wisStocksClient";
import "./WisStockCatalog.css";

type CatalogEntry = (typeof overseasCatalog)[number];
export type WisStockOverseasChartRow = {
  entry: CatalogEntry;
  stock: WisStock | null;
  listingAtMs: number | null;
};

const DAY = 86_400_000;
const periods = [
  { key: "day", label: "1일", days: 1 },
  { key: "week", label: "1주", days: 7 },
  { key: "month", label: "1개월", days: 30 },
  { key: "all", label: "전체", days: Infinity },
] as const;
const money = (value: number) => value.toLocaleString("ko-KR");
const when = new Intl.DateTimeFormat("ko-KR", {
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Seoul",
});
// Timeline labels stay on one line on phones: 11.24 16시 (KST).
const short = (atMs: number) => {
  const kst = new Date(atMs + 9 * 3_600_000);
  return `${kst.getUTCMonth() + 1}.${kst.getUTCDate()} ${kst.getUTCHours()}시`;
};
const exitLabel: Record<string, string> = {
  delist: "상장 폐지",
  merge: "합병",
  survive: "존속",
};

/** 주식 차트 관리 · 해외 주식: recorded 어스 prices and each stock's 4-week
 * scenario. The overseas market has no engine forecast to preview. */
export default function WisStockOverseasChart({
  rows,
  eras,
  plan,
}: {
  rows: WisStockOverseasChartRow[];
  eras: string[];
  plan: WisStockCatalogPlan | null;
}) {
  const [week, setWeek] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [period, setPeriod] = useState<(typeof periods)[number]>(periods[3]);
  const visible = useMemo(
    () => (week ? rows.filter((row) => row.entry.week === week) : rows),
    [rows, week],
  );
  const selected =
    visible.find((row) => row.entry.id === selectedId) ?? visible[0] ?? null;
  if (!selected) return null;
  const { entry, stock } = selected;
  const ended = stock?.settings.tradingStatus === "GRADUATED";
  const observations = stock ? stockObservations(stock) : [];
  const lastAt = observations.at(-1)?.atMs || 0;
  const first = stock
    ? observations.find((point) => point.atMs >= lastAt - period.days * DAY)
        ?.price || stock.price
    : 0;
  const change = stock ? stock.price - first : 0;
  const percent = first ? (change / first) * 100 : 0;
  const direction = change > 0 ? "up" : change < 0 ? "down" : "flat";
  const exitAtMs =
    plan && entry.exitSession !== null
      ? catalogExitAtMs(entry as Parameters<typeof catalogExitAtMs>[0], plan)
      : null;
  const events = [
    { kind: "listing", label: "상장", session: entry.listingSession },
    { kind: "rise", label: "상승 구간", session: entry.riseSession },
    { kind: "fall", label: "하락 구간", session: entry.fallSession },
    ...(entry.exitSession === null
      ? []
      : [
          {
            kind: "exit",
            label: exitLabel[entry.exitKind] || "거래 종료",
            session: entry.exitSession,
          },
        ]),
  ];
  // Four weeks of five trading days and seven hourly sessions.
  const position = (session: number, kind: string) => {
    if (!plan) return ((session - 1) / 139) * 100;
    const atMs =
      kind === "exit" && exitAtMs !== null
        ? exitAtMs
        : catalogSessionAtMs(session, plan.startsAtMs);
    return ((atMs - plan.startsAtMs) / (28 * DAY)) * 100;
  };
  return (
    <div className="wis-stock-preview wis-stocks__overseas-chart">
      <div className="wis-stock-preview__heading">
        <h2 className="sr-only">해외 주식 차트</h2>
        <span className="wis-stocks__closed">어스 · 등록 시세</span>
      </div>
      <div
        className="wis-stock-catalog__filters"
        aria-label="해외 차트 자료 선택"
      >
        <label>
          시대
          <select
            aria-label="해외 종목 시대"
            value={week}
            onChange={(event) => setWeek(Number(event.target.value))}
          >
            <option value={0}>전체 시대</option>
            {eras.map((era, index) => (
              <option key={era} value={index + 1}>
                {index + 1}주 · {era}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="wis-stock-preview__layout">
        <div className="wis-stock-preview__catalog" aria-label="해외 종목">
          {visible.map((row) => {
            const baseline = row.stock
              ? stockObservations(row.stock)[0]?.price || row.stock.price
              : 0;
            const difference = row.stock ? row.stock.price - baseline : 0;
            const rowEnded = row.stock?.settings.tradingStatus === "GRADUATED";
            return (
              <button
                type="button"
                key={row.entry.id}
                className={`wis-stock-preview__stock${row === selected ? " is-selected" : ""}`}
                aria-pressed={row === selected}
                onClick={() => setSelectedId(row.entry.id)}
              >
                <span className="wis-stock-preview__symbol" aria-hidden="true">
                  <img src={row.entry.logoUrl} alt="" width={36} height={36} />
                </span>
                <span className="wis-stock-preview__stock-name">
                  <strong>{row.entry.name}</strong>
                  <small>
                    {rowEnded
                      ? exitLabel[row.entry.exitKind] || "거래 종료"
                      : eras[row.entry.week - 1]}
                  </small>
                </span>
                <span className="wis-stock-preview__stock-price">
                  {row.stock ? (
                    <>
                      <strong>{money(row.stock.price)}</strong>
                      <small
                        className={`is-${difference > 0 ? "up" : difference < 0 ? "down" : "flat"}`}
                      >
                        {difference > 0 ? "+" : ""}
                        {baseline
                          ? ((difference / baseline) * 100).toFixed(1)
                          : "0.0"}
                        %
                      </small>
                    </>
                  ) : (
                    <small>{plan ? "상장 예정" : "일정 적용 전"}</small>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <div className="wis-stock-preview__detail">
          <div className="wis-stock-preview__quote">
            <span>
              {eras[entry.week - 1]} · {entry.sector}
            </span>
            <h3>{entry.name}</h3>
            {stock ? (
              <>
                <strong>
                  {money(stock.price)} <small>어스</small>
                </strong>
                <p className={`is-${direction}`}>
                  {ended
                    ? `${exitLabel[entry.exitKind] || "거래 종료"} · 마지막 가격`
                    : `${change > 0 ? "상승" : change < 0 ? "하락" : "변동 없음"} ${change > 0 ? "+" : ""}${money(change)} (${percent > 0 ? "+" : ""}${percent.toFixed(1)}%)`}{" "}
                  {!ended && <span>선택 기간 대비</span>}
                </p>
              </>
            ) : (
              <strong>
                상장 예정{" "}
                <small>
                  {selected.listingAtMs === null
                    ? "일정 적용 전"
                    : when.format(selected.listingAtMs)}
                </small>
              </strong>
            )}
          </div>
          {stock && (
            <>
              <div className={`wis-stock-preview__chart is-${direction}`}>
                <StockChart
                  stock={stock}
                  days={period.days}
                  variant="candlestick"
                  priceUnit="어스"
                  archive={{ venue: "OVERSEAS", seriesId: stock.id }}
                />
              </div>
              <div
                className="wis-stock-preview__periods"
                aria-label="차트 기간"
              >
                {periods.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={item.key === period.key}
                    onClick={() => setPeriod(item)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </>
          )}
          <p className="wis-stock-preview__background">{entry.tagline}</p>
          <details className="wis-stock-catalog__story" key={entry.id} open>
            <summary>종목 시나리오·역사 근거</summary>
            <div
              className="wis-stock-catalog__timeline"
              aria-label="4주 종목 시나리오"
            >
              <div className="wis-stock-catalog__weeks">
                {eras.map((_, index) => (
                  <span key={index}>{index + 1}주</span>
                ))}
              </div>
              {events.map((event) => (
                <div
                  className={`wis-stock-catalog__event is-${event.kind}`}
                  key={event.kind}
                >
                  <span>{event.label}</span>
                  <div>
                    <i
                      style={{
                        left: `${Math.min(98, Math.max(2, position(event.session, event.kind)))}%`,
                      }}
                    />
                  </div>
                  <small>
                    {plan
                      ? short(
                          event.kind === "exit" && exitAtMs !== null
                            ? exitAtMs
                            : catalogSessionAtMs(
                                event.session,
                                plan.startsAtMs,
                              ),
                        )
                      : `${event.session}회차`}
                  </small>
                </div>
              ))}
            </div>
            <dl>
              <div>
                <dt>역사 배경</dt>
                <dd>{entry.fact}</dd>
              </div>
              <div>
                <dt>상승 계기</dt>
                <dd>{entry.riseReason}</dd>
              </div>
              <div>
                <dt>하락 위험</dt>
                <dd>{entry.fallReason}</dd>
              </div>
              <div>
                <dt>{exitLabel[entry.exitKind] || "마무리"}</dt>
                <dd>{entry.exitReason}</dd>
              </div>
            </dl>
            {entry.sourceTitle && (
              <p className="wis-stock-catalog__fiction">
                출처: {entry.sourceTitle}
                {entry.sourceNote ? ` · ${entry.sourceNote}` : ""}
              </p>
            )}
          </details>
        </div>
      </div>
    </div>
  );
}
