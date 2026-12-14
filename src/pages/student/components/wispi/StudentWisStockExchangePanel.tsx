import { useEffect, useId, useRef, useState } from "react";
import InfoHelp from "../../../../components/common/InfoHelp";
import { useAppToast } from "../../../../components/common/AppToastProvider";
import {
  useStudentWisStockAccount,
  useWisStockFxRate,
} from "../../../../hooks/useStudentWisStocks";
import {
  exchangeStudentWisStockCurrency,
  studentWisStockError,
} from "../../../../lib/studentWisStockClient";
import { OVERSEAS_STOCK_VENUE } from "../../../../lib/studentWisStockVenue";
import type { WisStockScope } from "../../../../lib/studentWisStockTypes";
import {
  quoteWisStockExchange,
  type WisStockFxDirection,
} from "../../../../../functions/wisStockFx.mjs";
import { wisStockUnitText } from "../../../../lib/wisStockUnit";
import {
  WisStockFxBoard,
  WisStockFxHistory,
} from "../../../../components/common/WisStockFxBoard";
import StudentWisStockReadStatus from "./StudentWisStockReadStatus";

const money = (value: number) => value.toLocaleString("ko-KR");
const percent = (bps: number) =>
  (bps / 100).toLocaleString("ko-KR", { maximumFractionDigits: 2 });
const units = {
  WIS_TO_YUS: { from: "위스", to: "어스", label: "위스 → 어스" },
  YUS_TO_WIS: { from: "어스", to: "위스", label: "어스 → 위스" },
} as const;

export default function StudentWisStockExchangePanel({
  scope,
  ownerKey,
  exchangeOpen,
  overseasOpened,
  feeBps,
}: {
  scope: WisStockScope;
  ownerKey: string;
  /** Both markets are open and trading. */
  exchangeOpen: boolean;
  /** The overseas market has been opened to students at least once. */
  overseasOpened: boolean;
  /** The teacher's exchange fee, taken from the amount received. */
  feeBps: number;
}) {
  const { showToast } = useAppToast();
  const amountId = useId();
  const fx = useWisStockFxRate(true);
  const home = useStudentWisStockAccount(true);
  const abroad = useStudentWisStockAccount(
    overseasOpened,
    OVERSEAS_STOCK_VENUE,
  );
  const [direction, setDirection] = useState<WisStockFxDirection>("WIS_TO_YUS");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const owner = useRef(ownerKey);
  owner.current = ownerKey;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    setDirection("WIS_TO_YUS");
    setAmount("");
    setError("");
    setBusy(false);
  }, [ownerKey]);
  const rate = fx.status === "ready" && fx.data?.current ? fx.data.rate : null;
  const homeAvailable =
    home.status === "ready" && home.data.account.revision > 0
      ? home.data.funding.maximumWithdrawal
      : 0;
  const abroadAvailable =
    abroad.status === "ready"
      ? Math.max(
          0,
          abroad.data.account.stockCash - abroad.data.account.reservedCash,
        )
      : 0;
  const available =
    direction === "WIS_TO_YUS" ? homeAvailable : abroadAvailable;
  const parsed = /^[0-9]+$/.test(amount) ? Number(amount) : 0;
  let preview: { credit: number; fee: number } | null = null;
  let problem = "";
  if (!overseasOpened) problem = "아직 해외 주식 시장이 열리지 않았습니다.";
  else if (!exchangeOpen) problem = "지금은 환전할 수 없습니다.";
  else if (fx.status === "ready" && !rate)
    problem = "오늘의 환율을 아직 받지 못했습니다. 잠시 후 다시 확인해 주세요.";
  else if (parsed > 0 && rate) {
    try {
      preview = quoteWisStockExchange({
        direction,
        amount: parsed,
        rate,
        available,
        feeBps,
      });
    } catch (cause) {
      problem = wisStockUnitText((cause as Error).message);
    }
  }
  const ready = !!preview && !problem && !busy && home.status === "ready";
  const submit = async () => {
    if (!ready || !rate) return;
    const key = owner.current;
    setBusy(true);
    setError("");
    try {
      const result = await exchangeStudentWisStockCurrency(scope, {
        direction,
        amount: parsed,
        rate,
        feeBps,
      });
      if (!mounted.current || owner.current !== key) return;
      setAmount("");
      const unit = units[direction];
      showToast({
        tone: "success",
        title: result.duplicate ? "이미 처리된 환전입니다." : "환전했습니다.",
        message:
          `${money(result.receipt.debit)} ${unit.from} → ${money(result.receipt.credit)} ${unit.to}` +
          (result.receipt.fee
            ? ` (수수료 ${money(result.receipt.fee)} ${unit.to})`
            : ""),
      });
    } catch (cause) {
      if (mounted.current && owner.current === key)
        setError(studentWisStockError(cause));
    } finally {
      if (mounted.current && owner.current === key) setBusy(false);
    }
  };
  const unit = units[direction];
  const fromLabel = direction === "WIS_TO_YUS" ? "위스 계좌" : "어스 계좌";
  const toLabel = direction === "WIS_TO_YUS" ? "어스 계좌" : "위스 계좌";
  const toBalance =
    direction === "WIS_TO_YUS"
      ? abroad.status === "ready"
        ? abroad.data.account.stockCash
        : null
      : home.status === "ready"
        ? home.data.account.stockCash
        : null;
  const counterOpen = overseasOpened && exchangeOpen && !!rate;
  const swap = () => {
    setDirection((current) =>
      current === "WIS_TO_YUS" ? "YUS_TO_WIS" : "WIS_TO_YUS",
    );
    setAmount("");
    setError("");
  };
  return (
    <section className="student-wispi-exchange" aria-label="환전소">
      <StudentWisStockReadStatus
        loading={false}
        error={fx.error}
        label="오늘의 환율"
      />
      <WisStockFxBoard
        fx={fx.status === "ready" ? fx.data : null}
        loading={fx.status === "loading"}
        status={{
          open: counterOpen,
          label: counterOpen ? "환전 가능" : "환전 중지",
        }}
      />
      <div className="student-wispi-exchange-layout">
        <form
          className="student-wispi-exchange-counter"
          aria-label="환전 창구"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="student-wispi-exchange-title">
            <h2>환전 창구</h2>
            <InfoHelp
              label="환전 기준"
              sections={[
                {
                  items: [
                    "매일 오전 7시 무렵 실제 원/달러 기준환율을 받아 그날 하루 같은 환율을 씁니다.",
                    "1,000어스는 그날의 원/달러 환율 숫자만큼의 위스와 같습니다.",
                    "환전할 때 받는 금액은 소수점 아래를 버립니다.",
                    ...(feeBps > 0
                      ? [
                          `받는 금액의 ${percent(feeBps)}%를 환전 수수료로 뗍니다. 1 미만은 1로 올려 받습니다.`,
                        ]
                      : []),
                    "매수 예약금과 이벤트 지원금 원금은 환전할 수 없습니다.",
                  ],
                },
              ]}
            />
          </div>
          <div className="student-wispi-exchange-leg">
            <div className="student-wispi-exchange-leg-head">
              <span>보내는 돈</span>
              <span className="student-wispi-exchange-leg-value">
                <span>{fromLabel} · 환전 가능</span>
                <b>{money(available)}</b> {unit.from}
              </span>
            </div>
            <label className="student-wispi-exchange-input" htmlFor={amountId}>
              <span className="sr-only">바꿀 {unit.from}</span>
              <input
                id={amountId}
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="0"
                value={amount}
                disabled={busy || !overseasOpened}
                onChange={(event) => {
                  setAmount(event.target.value.replace(/[^0-9]/g, ""));
                  setError("");
                }}
                aria-describedby={problem ? `${amountId}-problem` : undefined}
              />
              <small aria-hidden="true">{unit.from}</small>
            </label>
            <div
              className="student-wispi-quick-amounts"
              role="group"
              aria-label="빠른 금액"
            >
              {[25, 50, 100].map((percent) => (
                <button
                  key={percent}
                  type="button"
                  disabled={busy || available <= 0}
                  onClick={() =>
                    setAmount(
                      String(Math.floor((available * percent) / 100) || ""),
                    )
                  }
                >
                  {percent === 100 ? "전액" : `${percent}%`}
                </button>
              ))}
            </div>
          </div>
          <div className="student-wispi-exchange-swap-row">
            <button
              type="button"
              className="student-wispi-exchange-swap"
              disabled={busy}
              onClick={swap}
              aria-label={`환전 방향 바꾸기, 지금 ${unit.label}`}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path
                  d="M8 4v15m0 0-4-4m4 4 4-4M16 20V5m0 0-4 4m4-4 4 4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <span>{unit.label}</span>
          </div>
          <div className="student-wispi-exchange-leg is-receive">
            <div className="student-wispi-exchange-leg-head">
              <span>받는 돈</span>
              <span className="student-wispi-exchange-leg-value">
                <span>
                  {toLabel}
                  {toBalance !== null && " · 잔액"}
                </span>
                {toBalance !== null && (
                  <>
                    <b>{money(toBalance)}</b> {unit.to}
                  </>
                )}
              </span>
            </div>
            <p className="student-wispi-exchange-preview" aria-live="polite">
              <span className="sr-only">받을 {unit.to}</span>
              <strong>{preview ? money(preview.credit) : "—"}</strong>
              <small>{unit.to}</small>
            </p>
            {preview && preview.fee > 0 && (
              <p className="student-wispi-exchange-fee">
                수수료 {money(preview.fee)} {unit.to} ({percent(feeBps)}%) 제외
              </p>
            )}
          </div>
          {problem && parsed > 0 && (
            <p
              id={`${amountId}-problem`}
              className="student-wispi-order-problem"
              role="status"
            >
              {problem}
            </p>
          )}
          {problem && !parsed && !busy && (
            <p className="student-wispi-muted" role="status">
              {problem}
            </p>
          )}
          <button
            type="submit"
            className="student-wispi-primary"
            disabled={!ready}
          >
            {busy ? "환전 중" : `${unit.label} 환전`}
          </button>
          {error && (
            <p role="alert" className="student-wispi-error">
              {error}
            </p>
          )}
        </form>
        {fx.status === "ready" && fx.data && fx.data.history.length > 1 && (
          <WisStockFxHistory history={fx.data.history} limit={7} />
        )}
      </div>
    </section>
  );
}
