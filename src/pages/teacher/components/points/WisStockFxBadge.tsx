import type { WisStockFxSnapshot } from "../../../../lib/wisStocksClient";
import { Movement } from "./WisStockMovement";

const money = (value: number) => value.toLocaleString("ko-KR");
const notice = (dayKey: string) => {
  const [, month, day] = dayKey.split("-").map(Number);
  return `${month}월 ${day}일 고시`;
};

/** The overseas board's day exchange rate, as a badge above the index. */
export default function WisStockFxBadge({
  fx,
  loading,
  feeBps,
}: {
  fx: WisStockFxSnapshot | null;
  loading: boolean;
  /** The exchange fee (basis points), taken from the amount received. */
  feeBps: number;
}) {
  if (!fx)
    return (
      <p className="wis-exchange__fx-badge is-empty">
        {loading ? "환율을 불러오는 중입니다." : "아직 고시된 환율이 없습니다."}
      </p>
    );
  const previous =
    fx.history.filter((point) => point.dayKey < fx.dayKey).at(-1) ?? null;
  // The day's notice small on top, then 1,000어스, then the rate itself
  // (= N위스) largest, in orange, with the day-over-day change at its right.
  return (
    <div className="wis-exchange__fx-badge">
      <p className="wis-exchange__fx-meta">
        <span className="wis-exchange__fx-label">오늘의 환율</span>
        <span className="wis-exchange__fx-notice">
          {notice(fx.dayKey)}
          {!fx.current && " · 최신 고시 전"}
        </span>
        {feeBps > 0 && (
          <span className="wis-exchange__fx-notice">
            환전 수수료{" "}
            {(feeBps / 100).toLocaleString("ko-KR", {
              maximumFractionDigits: 2,
            })}
            %
          </span>
        )}
      </p>
      <p className="wis-exchange__fx-value">
        <span className="sr-only">1,000어스는 {money(fx.rate)}위스</span>
        <span className="wis-exchange__fx-base" aria-hidden="true">
          1,000<small>어스</small>
        </span>
        <span className="wis-exchange__fx-rate-line">
          <strong className="wis-exchange__fx-rate" aria-hidden="true">
            = {money(fx.rate)}
            <small>위스</small>
          </strong>
          <span className="sr-only">, 전일 대비 </span>
          <Movement price={fx.rate} previous={previous?.rate ?? null} />
        </span>
      </p>
    </div>
  );
}
