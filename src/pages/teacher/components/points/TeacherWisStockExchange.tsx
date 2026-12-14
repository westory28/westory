import { useId, useState } from "react";
import {
  WisStockFxBoard,
  WisStockFxHistory,
} from "../../../../components/common/WisStockFxBoard";
import type { WisStockFxSnapshot } from "../../../../lib/wisStocksClient";
import { quoteWisStockExchange } from "../../../../../functions/wisStockFx.mjs";

const money = (value: number) => value.toLocaleString("ko-KR");
const percent = (bps: number) =>
  (bps / 100).toLocaleString("ko-KR", { maximumFractionDigits: 2 });
const directions = {
  WIS_TO_YUS: { from: "위스", to: "어스", label: "위스 → 어스" },
  YUS_TO_WIS: { from: "어스", to: "위스", label: "어스 → 위스" },
} as const;

/** 환전소 (teacher): today's rate board, a counter calculation that writes
 * nothing, and the recent daily rates. */
export default function TeacherWisStockExchange({
  fx,
  loading,
  canManage,
  refreshing,
  onRefresh,
  feeBps,
}: {
  fx: WisStockFxSnapshot | null;
  loading: boolean;
  canManage: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  /** The domestic market's exchange fee, taken from the amount received. */
  feeBps: number;
}) {
  const amountId = useId();
  const [direction, setDirection] =
    useState<keyof typeof directions>("WIS_TO_YUS");
  const [amount, setAmount] = useState("1000");
  const unit = directions[direction];
  const parsed = /^[0-9]{1,12}$/.test(amount) ? Number(amount) : 0;
  // The same quote a student's exchange makes, fee included.
  let quote: { credit: number; fee: number } | null = null;
  if (fx && parsed > 0) {
    try {
      quote = quoteWisStockExchange({
        direction,
        amount: parsed,
        rate: fx.rate,
        available: parsed,
        feeBps,
      });
    } catch {
      quote = null;
    }
  }
  return (
    <div className="wis-stocks__exchange">
      <WisStockFxBoard
        fx={fx}
        loading={loading}
        actions={
          (!fx || !fx.current) && (
            <button
              type="button"
              className="wis-stocks__fx-refresh"
              disabled={!canManage || refreshing}
              onClick={onRefresh}
            >
              {refreshing ? "받는 중…" : "환율 지금 받기"}
            </button>
          )
        }
      />
      <div className="wis-stocks__exchange-body">
        <section
          className="wis-stocks__exchange-counter"
          aria-label="환전 계산"
        >
          <h2>환전 계산</h2>
          <div
            className="wis-stocks__exchange-directions"
            role="group"
            aria-label="환전 방향"
          >
            {(Object.keys(directions) as (keyof typeof directions)[]).map(
              (value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={direction === value}
                  onClick={() => setDirection(value)}
                >
                  {directions[value].label}
                </button>
              ),
            )}
          </div>
          <label className="wis-stocks__exchange-field" htmlFor={amountId}>
            <span>보내는 {unit.from}</span>
            <span className="wis-stocks__exchange-input">
              <input
                id={amountId}
                inputMode="numeric"
                pattern="[0-9]*"
                value={amount}
                onChange={(event) =>
                  setAmount(event.target.value.replace(/[^0-9]/g, ""))
                }
              />
              <small>{unit.from}</small>
            </span>
          </label>
          <p className="wis-stocks__exchange-result" aria-live="polite">
            <span>받는 {unit.to}</span>
            <strong>
              {quote === null ? "—" : money(quote.credit)}{" "}
              <small>{unit.to}</small>
            </strong>
          </p>
          {quote && quote.fee > 0 && (
            <p className="wis-stocks__exchange-fee">
              수수료 {money(quote.fee)} {unit.to} ({percent(feeBps)}%) 제외
            </p>
          )}
        </section>
        {fx && fx.history.length > 1 && (
          <WisStockFxHistory history={fx.history} limit={10} />
        )}
      </div>
    </div>
  );
}
