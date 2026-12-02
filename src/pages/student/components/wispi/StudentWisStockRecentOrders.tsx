import type { StudentWisStockState } from "../../../../lib/studentWisStockTypes";
import { useWisStockVenue } from "./wisStockVenueContext";

const money = (n: number) => n.toLocaleString("ko-KR");
const status = (value: string) =>
  value === "FILLED"
    ? { label: "체결 완료", tone: "is-filled" }
    : value === "CANCELLED"
      ? { label: "취소", tone: "is-cancelled" }
      : { label: "처리 완료", tone: "is-done" };

/** The account's latest order results as one compact line each. */
export default function StudentWisStockRecentOrders({
  state,
}: {
  state: StudentWisStockState;
}) {
  const { unit } = useWisStockVenue();
  const orders = state.account.recentOrders;
  if (!orders.length) return null;
  const names = new Map(
    state.stocks.map((stock) => [stock.id, stock.settings.name]),
  );
  return (
    <section className="student-wispi-recent" aria-label="최근 주문 결과">
      <h2>
        최근 주문 <span>{orders.length}건</span>
      </h2>
      <ul>
        {orders.map((order) => {
          const result = status(order.status);
          const side = order.side === "BUY" ? "매수" : "매도";
          const name = names.get(order.stockId) || "주식";
          return (
            <li key={order.id}>
              <span
                className={`student-wispi-recent-side ${order.side === "BUY" ? "is-buy" : "is-sell"}`}
              >
                {side}
              </span>
              <strong>{name}</strong>
              <span className="student-wispi-recent-amount">
                {money(order.quantity)}주 ·{" "}
                <span className="sr-only">접수 가격 </span>
                {money(order.unitPrice)} {unit}
              </span>
              <span className={`student-wispi-recent-status ${result.tone}`}>
                {result.label}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
