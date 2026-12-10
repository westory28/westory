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
}: {
  fx: WisStockFxSnapshot | null;
  loading: boolean;
}) {
  if (!fx)
    return (
      <p className="wis-exchange__fx-badge is-empty">
        {loading ? "환율을 불러오는 중입니다." : "아직 고시된 환율이 없습니다."}
      </p>
    );
  const previous =
    fx.history.filter((point) => point.dayKey < fx.dayKey).at(-1) ?? null;
  return (
    <p className="wis-exchange__fx-badge">
      <span className="wis-exchange__fx-label">오늘의 환율</span>
      <strong className="wis-exchange__fx-value">
        <span className="sr-only">1,000어스는 {money(fx.rate)}위스</span>
        <span aria-hidden="true">
          1,000<small>어스</small> = {money(fx.rate)}
          <small>위스</small>
        </span>
      </strong>
      <Movement price={fx.rate} previous={previous?.rate ?? null} />
      <span className="wis-exchange__fx-notice">
        {notice(fx.dayKey)}
        {!fx.current && " · 최신 고시 전"}
      </span>
    </p>
  );
}
