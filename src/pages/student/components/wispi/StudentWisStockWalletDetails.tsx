import { useCallback, useEffect, useRef, useState } from "react";
import WisStockLoadMore from "../../../../components/common/WisStockLoadMore";
import {
  getStudentWisStockHistory,
  studentWisStockError,
} from "../../../../lib/studentWisStockClient";
import type {
  StudentWisStockHistoryEntry,
  StudentWisStockHistoryPage,
  StudentWisStockState,
  WisStockScope,
} from "../../../../lib/studentWisStockTypes";
import StudentWisStockLogo from "./StudentWisStockLogo";
import StudentWisStockReadStatus from "./StudentWisStockReadStatus";
import StudentWisStockRecentOrders from "./StudentWisStockRecentOrders";
import StudentWisStockWalletChart from "./StudentWisStockWalletChart";
import { useWisStockVenue } from "./wisStockVenueContext";

const PAGE_SIZE = 20;
const views = {
  investments: "보유 종목",
  orders: "최근 주문",
  history: "거래 내역",
  graph: "내 그래프",
} as const;
type WalletView = keyof typeof views;
const historyLabels: Record<StudentWisStockHistoryEntry["kind"], string> = {
  DEPOSIT: "입금",
  EVENT_BONUS: "위스피 이벤트 보상",
  WITHDRAW: "출금",
  ORDER_ACCEPTED: "주문 접수",
  ORDER_FILLED: "체결",
  ORDER_CANCELLED: "주문 취소",
  EXCHANGE: "환전",
};
const historyBadges: Record<StudentWisStockHistoryEntry["kind"], string> = {
  DEPOSIT: "입금",
  EVENT_BONUS: "보상",
  WITHDRAW: "출금",
  ORDER_ACCEPTED: "접수",
  ORDER_FILLED: "체결",
  ORDER_CANCELLED: "취소",
  EXCHANGE: "환전",
};
const money = (n: number) => n.toLocaleString("ko-KR");
const signed = (n: number) => (n > 0 ? "+" : "") + money(n);
const date = new Intl.DateTimeFormat("ko-KR", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Seoul",
});
// Statement rows: 12.2 14:05 (KST) keeps the time on one line on phones.
const stamp = (atMs: number) => {
  const kst = new Date(atMs + 9 * 3_600_000);
  return `${kst.getUTCMonth() + 1}.${kst.getUTCDate()} ${String(kst.getUTCHours()).padStart(2, "0")}:${String(kst.getUTCMinutes()).padStart(2, "0")}`;
};
const tone = (n: number | null) =>
  n === null || n === 0 ? "is-flat" : n > 0 ? "is-up" : "is-down";
const percent = (profit: number, cost: number) =>
  `${profit > 0 ? "+" : ""}${((profit / cost) * 100).toFixed(2)}%`;
/** Held stocks at the received quotes, largest first; an unknown quote is null. */
function holdingsOf(state: StudentWisStockState) {
  const stocks = new Map(state.stocks.map((stock) => [stock.id, stock]));
  return state.account.positions
    .filter((position) => position.quantity > 0)
    .map((position) => {
      const stock = stocks.get(position.stockId);
      const value = stock ? stock.price * position.quantity : null;
      return {
        ...position,
        stock,
        value,
        profit: value === null ? null : value - position.costBasis,
      };
    })
    .sort(
      (left, right) =>
        (right.value ?? -1) - (left.value ?? -1) ||
        left.stockId.localeCompare(right.stockId),
    );
}

type HoldingActions = {
  onTrade?: (stockId: string) => void;
  focusHolding?: string;
  onFocused: () => void;
};

// The parent keys this component by account, semester, revision and explicit refresh.
function WalletTable({
  view,
  state,
  scope,
  onTrade,
  focusHolding,
  onFocused,
}: {
  view: WalletView;
  state: StudentWisStockState;
  scope: WisStockScope;
} & HoldingActions) {
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [history, setHistory] = useState<StudentWisStockHistoryPage | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const started = useRef(false);
  const pending = useRef(false);
  const { year, semester } = scope;
  const venue = useWisStockVenue();
  const unit = venue.unit;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const load = useCallback(
    async (cursor: string) => {
      if (pending.current) return;
      pending.current = true;
      started.current = true;
      setBusy(true);
      setError("");
      try {
        const next = await getStudentWisStockHistory(
          { year, semester },
          cursor,
          venue,
        );
        if (mounted.current)
          setHistory((previous) =>
            cursor && previous
              ? { ...next, entries: [...previous.entries, ...next.entries] }
              : next,
          );
      } catch (cause) {
        if (mounted.current) {
          if (!isTransientHistoryFailure(cause)) setHistory(null);
          setError(studentWisStockError(cause));
        }
      } finally {
        pending.current = false;
        if (mounted.current) setBusy(false);
      }
    },
    [year, semester, venue],
  );
  useEffect(() => {
    if (view === "history" && !started.current) void load("");
  }, [view, load]);

  const stocks = new Map(state.stocks.map((stock) => [stock.id, stock]));
  const holdings = holdingsOf(state);
  const targetRow = useRef<HTMLButtonElement>(null);
  const targetIndex = focusHolding
    ? holdings.findIndex((row) => row.stockId === focusHolding)
    : -1;
  useEffect(() => {
    if (view !== "investments" || targetIndex < 0) return;
    if (targetIndex >= visible) {
      setVisible(PAGE_SIZE * Math.ceil((targetIndex + 1) / PAGE_SIZE));
    } else if (targetRow.current) {
      targetRow.current.focus();
      onFocused();
    }
  }, [view, targetIndex, visible, onFocused]);
  if (view === "graph") return null;
  if (view === "orders")
    return (
      <div
        className="student-wispi-wallet-scroll"
        role="region"
        aria-label="최근 주문 목록"
        tabIndex={0}
      >
        <StudentWisStockRecentOrders state={state} />
      </div>
    );
  const investing = view === "investments";
  const rows = investing ? holdings : history?.entries;
  const columns = ["종목", "현재가", "평가 금액", "평가 손익"];
  const nextCursor = history?.nextCursor || "";
  return (
    <>
      <div
        key={view}
        className="student-wispi-wallet-scroll"
        role="region"
        aria-label={investing ? "보유 종목 목록" : "거래 내역 목록"}
        tabIndex={0}
      >
        {investing ? (
          <table className="student-wispi-wallet-table" aria-label="보유 종목">
            <thead hidden={!holdings.length}>
              <tr>
                {columns.map((column) => (
                  <th key={column} scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {holdings.slice(0, visible).map((position) => (
                <tr
                  key={position.stockId}
                  className={
                    onTrade && position.stock
                      ? "student-wispi-tradable-holding"
                      : undefined
                  }
                  onClick={
                    onTrade && position.stock
                      ? () => onTrade(position.stockId)
                      : undefined
                  }
                >
                  <th scope="row">
                    <div className="student-wispi-holding">
                      {position.stock && (
                        <StudentWisStockLogo stock={position.stock} />
                      )}
                      <div>
                        {onTrade && position.stock ? (
                          <button
                            type="button"
                            className="student-wispi-holding-link"
                            ref={
                              focusHolding === position.stockId
                                ? targetRow
                                : undefined
                            }
                            aria-label={`${position.stock.settings.name} 거래`}
                          >
                            {position.stock.settings.name}
                          </button>
                        ) : (
                          <strong>
                            {position.stock?.settings.name || "이전 종목"}
                          </strong>
                        )}
                        <small>
                          {money(position.quantity)}주
                          {position.reservedSellQuantity > 0 &&
                            ` · 매도 예약 ${money(position.reservedSellQuantity)}주`}
                        </small>
                      </div>
                    </div>
                  </th>
                  <td>
                    {position.stock
                      ? `${money(position.stock.price)} ${unit}`
                      : "시세 확인 중"}
                  </td>
                  <td>
                    <strong>
                      {position.value === null
                        ? "—"
                        : `${money(position.value)} ${unit}`}
                    </strong>
                    <small>
                      매수 {money(position.costBasis)} {unit}
                    </small>
                  </td>
                  <td className={tone(position.profit)}>
                    <strong>
                      {position.profit === null
                        ? "—"
                        : `${signed(position.profit)} ${unit}`}
                    </strong>
                    {position.profit !== null && position.costBasis > 0 && (
                      <small>
                        {percent(position.profit, position.costBasis)}
                      </small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ol className="student-wispi-history" aria-label="거래 내역">
            {history?.entries.map((entry) => {
              const graduation = entry.automaticSettlement === "GRADUATION";
              const side = entry.side
                ? entry.side === "BUY"
                  ? "매수"
                  : "매도"
                : "";
              const title = entry.stockId
                ? [
                    stocks.get(entry.stockId)?.settings.name || "이전 종목",
                    side,
                    entry.quantity ? `${money(entry.quantity)}주` : "",
                  ]
                    .filter(Boolean)
                    .join(" ")
                : entry.kind === "EXCHANGE"
                  ? entry.direction === "WIS_TO_YUS"
                    ? "위스 → 어스"
                    : entry.direction === "YUS_TO_WIS"
                      ? "어스 → 위스"
                      : "환전"
                  : entry.kind === "DEPOSIT"
                    ? "주식 계좌 입금"
                    : entry.kind === "WITHDRAW"
                      ? "일반 위스로 출금"
                      : historyLabels[entry.kind] || "거래 내역";
              const detail = graduation
                ? "거래 종료 정산"
                : entry.kind === "EXCHANGE" && entry.fxRate
                  ? `1,000어스 = ${money(entry.fxRate)}위스` +
                    // The fee is taken in the currency received.
                    (entry.fee
                      ? ` · 수수료 ${money(entry.fee)}${entry.direction === "WIS_TO_YUS" ? "어스" : "위스"}`
                      : "")
                  : "";
              const note =
                entry.earnedDelta > 0
                  ? `출금 수익 +${money(entry.earnedDelta)} 위스`
                  : entry.kind === "EXCHANGE" && entry.counterAmount
                    ? entry.direction === "WIS_TO_YUS"
                      ? unit === "어스"
                        ? `${money(entry.counterAmount)} 위스에서`
                        : `${money(entry.counterAmount)} 어스로`
                      : unit === "어스"
                        ? `${money(entry.counterAmount)} 위스로`
                        : `${money(entry.counterAmount)} 어스에서`
                    : "";
              return (
                <li key={entry.id}>
                  <span
                    className={`student-wispi-history-kind is-${graduation ? "settle" : entry.kind.toLowerCase()}`}
                  >
                    {graduation ? "정산" : historyBadges[entry.kind] || "내역"}
                  </span>
                  <strong className="student-wispi-history-title">
                    {title}
                  </strong>
                  <span
                    className={`student-wispi-history-amount ${tone(entry.stockCashDelta)}`}
                  >
                    {signed(entry.stockCashDelta)} {unit}
                  </span>
                  <span className="student-wispi-history-meta">
                    <time dateTime={new Date(entry.atMs).toISOString()}>
                      {stamp(entry.atMs)}
                    </time>
                    {detail && ` · ${detail}`}
                  </span>
                  {note && (
                    <span className="student-wispi-history-note">{note}</span>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {rows?.length === 0 && (
          <p className="student-wispi-wallet-empty">
            {investing ? "보유한 주식이 없습니다." : "아직 내역이 없습니다."}
          </p>
        )}
        {!investing && (
          <StudentWisStockReadStatus
            label="거래 내역"
            loading={busy && !history}
            error={error}
            retry={() => void load(nextCursor)}
          />
        )}
        {investing && holdings.length > visible && (
          <WisStockLoadMore
            onClick={() => setVisible((count) => count + PAGE_SIZE)}
            progress={`${visible} / ${holdings.length}종목`}
          />
        )}
        {!investing && history?.hasMore && nextCursor && !error && (
          <WisStockLoadMore
            loading={busy}
            onClick={() => void load(nextCursor)}
          />
        )}
      </div>
    </>
  );
}

function isTransientHistoryFailure(cause: unknown) {
  const code = (cause as { code?: string })?.code || "";
  return !["permission-denied", "unauthenticated", "failed-precondition"].some(
    (reason) => code.includes(reason),
  );
}

export default function StudentWisStockWalletDetails({
  scope,
  state,
  graphAvailable,
  refreshToken,
  refreshDisabled,
  onRefresh,
  onTrade,
  focusHolding,
  onFocused,
}: {
  scope: WisStockScope;
  state: StudentWisStockState;
  graphAvailable: boolean;
  refreshToken: number;
  refreshDisabled: boolean;
  onRefresh: () => void;
} & HoldingActions) {
  const [selected, setSelected] = useState<WalletView>("investments");
  const view =
    selected === "graph" && !graphAvailable ? "investments" : selected;
  const version = `${state.account.revision}:${refreshToken}`;
  const { unit } = useWisStockVenue();
  const holdings = holdingsOf(state);
  const cost = holdings.reduce((sum, position) => sum + position.costBasis, 0);
  const value = holdings.reduce<number | null>(
    (sum, position) =>
      sum === null || position.value === null ? null : sum + position.value,
    0,
  );
  const profit = value === null ? null : value - cost;
  return (
    <section
      className="student-wispi-wallet-investments"
      aria-label="보유 주식"
    >
      <div className="student-wispi-investment-heading">
        <h2>보유 주식</h2>
        <div className="student-wispi-account-actions">
          <time
            className="student-wispi-muted"
            dateTime={new Date(state.serverNowMs).toISOString()}
          >
            {date.format(state.serverNowMs)} 조회
          </time>
          <button
            type="button"
            aria-label="주식 계좌 새로고침"
            disabled={refreshDisabled}
            onClick={onRefresh}
          >
            새로고침
          </button>
        </div>
      </div>
      <p className="student-wispi-amount">
        <strong>{value === null ? "—" : money(value)}</strong> {unit}
        {profit !== null && cost > 0 && (
          <span className={tone(profit)}>
            <span className="sr-only">평가 손익 </span>
            {signed(profit)} {unit} ({percent(profit, cost)})
          </span>
        )}
      </p>
      <div
        className="student-wispi-wallet-filters"
        role="group"
        aria-label="투자 항목"
      >
        {(Object.keys(views) as WalletView[])
          .filter((key) => key !== "graph" || graphAvailable)
          .map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === view}
              onClick={() => setSelected(key)}
            >
              {views[key]}
            </button>
          ))}
      </div>
      <WalletTable
        key={version}
        view={view}
        scope={scope}
        state={state}
        onTrade={onTrade}
        focusHolding={focusHolding}
        onFocused={onFocused}
      />
      {graphAvailable && (
        <StudentWisStockWalletChart
          key={`${version}:${state.marketRevision}`}
          scope={scope}
          active={view === "graph"}
        />
      )}
    </section>
  );
}
