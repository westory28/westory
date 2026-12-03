import type { ExchangeUpcoming } from "../../../../lib/wisStockExchangeDisplayClient";
import type { WisStockFxSnapshot } from "../../../../lib/wisStocksClient";
import { Movement } from "./WisStockMovement";
import { exchangeDateTime } from "./WisStockTradeFeed";

const money = (value: number) => value.toLocaleString("ko-KR");
const notice = (dayKey: string) => {
  const [, month, day] = dayKey.split("-").map(Number);
  return `${month}월 ${day}일 고시`;
};

/** The overseas board's side column, in place of the domestic trade feed:
 * the day's exchange rate and the next catalog listings. */
export default function WisStockOverseasSide({
  fx,
  loading,
  upcoming,
  nextListingAtMs,
  rows,
}: {
  fx: WisStockFxSnapshot | null;
  loading: boolean;
  /** Only while students can see the overseas market. */
  upcoming: ExchangeUpcoming[] | undefined;
  nextListingAtMs: number | null;
  rows: number;
}) {
  const previous =
    fx?.history.filter((point) => point.dayKey < fx.dayKey).at(-1) ?? null;
  const listings = upcoming ?? [];
  const visible = listings.slice(0, Math.max(1, rows));
  return (
    <section
      className="wis-exchange__trades wis-exchange__overseas"
      aria-labelledby="wis-exchange-fx"
    >
      <div className="wis-exchange__heading">
        <h3 id="wis-exchange-fx">오늘의 환율</h3>
        {fx && (
          <span>
            {notice(fx.dayKey)}
            {!fx.current && " · 최신 고시 전"}
          </span>
        )}
      </div>
      <div className="wis-exchange__fx">
        {fx ? (
          <>
            <p className="wis-exchange__fx-rate">
              <span className="sr-only">1,000어스는 {money(fx.rate)}위스</span>
              <span aria-hidden="true">
                1,000<small>어스</small>
              </span>
              <span aria-hidden="true">=</span>
              <strong aria-hidden="true">
                {money(fx.rate)}
                <small>위스</small>
              </strong>
            </p>
            <div className="wis-exchange__fx-change">
              <span>전일 대비</span>
              <Movement price={fx.rate} previous={previous?.rate ?? null} />
            </div>
          </>
        ) : (
          <p className="wis-exchange__empty">
            {loading
              ? "환율을 불러오는 중입니다."
              : "아직 고시된 환율이 없습니다."}
          </p>
        )}
      </div>
      <div className="wis-exchange__heading">
        <h3 id="wis-exchange-upcoming">상장 예정</h3>
        {listings.length > visible.length && (
          <span>
            {listings.length}종목 중 가까운 {visible.length}종목
          </span>
        )}
      </div>
      <div
        className="wis-exchange__window wis-exchange__trade-window"
        role="region"
        aria-labelledby="wis-exchange-upcoming"
      >
        {!loading && !listings.length && (
          <p className="wis-exchange__empty">
            {nextListingAtMs
              ? `다음 상장 ${exchangeDateTime.format(nextListingAtMs)}`
              : "상장 예정 종목이 없습니다."}
          </p>
        )}
        <ol>
          {visible.map((item) => (
            <li key={item.id}>
              <div className="wis-exchange__trade-head">
                <strong>{item.name}</strong>
                <time dateTime={new Date(item.listingAtMs).toISOString()}>
                  {exchangeDateTime.format(item.listingAtMs)}
                </time>
              </div>
              <div className="wis-exchange__trade-stock">
                <span>{item.period}</span>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
