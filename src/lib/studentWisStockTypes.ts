import type {
  WisStock,
  WisStockSettings,
  WisStockMarketRules,
} from "./wisStocksClient";

export const STUDENT_WISPI_URL = "/student/wispi";
// Each view is also a sidebar submenu: /student/wispi?tab=<id>. 주식 시장 and
// 주식 계좌 choose 국내/해외 with the switch under the tabs (2026-12-02).
export const STUDENT_WISPI_VIEWS = [
  { id: "market", label: "주식 시장" },
  { id: "account", label: "주식 계좌" },
  { id: "exchange", label: "환전소" },
  { id: "ranking", label: "투자 랭킹" },
] as const;
export type StudentWispiView = (typeof STUDENT_WISPI_VIEWS)[number]["id"];
export const studentWispiViewSearch = (id: StudentWispiView) =>
  id === "market" ? "" : `?tab=${id}`;
export type WisStockScope = { year: string; semester: string };
export type WisStockLoad<T> =
  | { status: "idle" | "loading"; data: null; error: "" }
  | { status: "ready"; data: T; error: "" }
  | { status: "error"; data: null; error: string };
export interface StudentWisStockStatus {
  schemaVersion: 1;
  semesterId: string;
  studentOpen: boolean;
  halted: boolean;
  tradingEpoch: number;
  revision: number;
  updatedAtMs: number;
  /** Domestic status only: the teacher's 위스<>어스 exchange fee. */
  exchangeFeeBps?: number;
}
export interface StudentWisStockMarket {
  schemaVersion: 1;
  semesterId: string;
  studentOpen: true;
  tradingEpoch: number;
  revision: number;
  updatedAtMs: number;
  rules: WisStockMarketRules;
  stocks: StudentWisStockInstrument[];
}
/** A scheduled delisting or merger, or a teacher's ordinary close ("close"). */
export interface StudentWisStockExit {
  atMs: number;
  kind: "merge" | "delist" | "close";
}
export type StudentWisStockInstrument = Omit<WisStock, "settings"> & {
  listedAtMs?: number;
  exit?: StudentWisStockExit;
  settings: Pick<
    WisStockSettings,
    | "name"
    | "description"
    | "period"
    | "issuedShares"
    | "lotSize"
    | "tradingStatus"
  >;
};
export interface StudentWisStockPosition {
  stockId: string;
  quantity: number;
  principal: number;
  costBasis: number;
  reservedSellQuantity: number;
}
export interface StudentWisStockOrder {
  id: string;
  stockId: string;
  side: "BUY" | "SELL";
  quantity: number;
  unitPrice: number;
  fee: number;
  dueAtMs: number;
  status: string;
}
export interface StudentWisStockState {
  semesterId: string;
  serverNowMs: number;
  marketRevision: number;
  studentOpen: boolean;
  halted: boolean;
  tradingEpoch: number;
  rules: WisStockMarketRules;
  stocks: Array<
    Pick<
      StudentWisStockInstrument,
      "id" | "settings" | "price" | "updatedAtMs" | "haltedUntilMs"
    >
  >;
  mainCash: number;
  /** Present only on the 어스 venue's state. */
  venue?: "OVERSEAS";
  unit?: "어스";
  accountPath: string | null;
  /** Local response receipt time; never sent as an execution timestamp. */
  clientReceivedAtMs?: number;
  account: {
    accountId: string;
    revision: number;
    stockCash: number;
    reservedCash: number;
    outstandingPrincipal: number;
    lastDepositAtMs: number;
    eventBonusTotal?: number;
    eventBonusRestrictionVersion?: 1;
    eventBonusRestrictedCash?: number;
    eventBonusReservedCash?: number;
    eventBonusLossCarryforward?: number;
    eventBonusLegacyWithdrawn?: number;
    positions: StudentWisStockPosition[];
    pendingOrders: StudentWisStockOrder[];
    recentOrders: StudentWisStockOrder[];
  };
  funding: {
    maximumDeposit: number;
    maximumWithdrawal: number;
    /** Next KST midnight once today's deposit limit is used up, otherwise 0. */
    nextDepositAtMs: number;
  };
}
export interface StudentWisStockHistoryEntry {
  id: string;
  kind:
    | "DEPOSIT"
    | "EVENT_BONUS"
    | "WITHDRAW"
    | "ORDER_ACCEPTED"
    | "ORDER_FILLED"
    | "ORDER_CANCELLED"
    | "EXCHANGE";
  atMs: number;
  stockId?: string;
  side?: "BUY" | "SELL";
  quantity?: number;
  unitPrice?: number;
  amount?: number;
  fee?: number;
  stockCashDelta: number;
  mainCashDelta: number;
  earnedDelta: number;
  campaignId?: string;
  automaticSettlement?: "GRADUATION";
  /** Exchange rows: the converted counter-amount and the day's rate. */
  direction?: "WIS_TO_YUS" | "YUS_TO_WIS";
  counterAmount?: number;
  fxRate?: number;
}
export interface StudentWisStockHistoryPage {
  semesterId: string;
  entries: StudentWisStockHistoryEntry[];
  nextCursor: string;
  hasMore: boolean;
}
export interface StudentWisStockReturns {
  semesterId: string;
  asOfMs: number;
  points: { atMs: number; returnPercent: number | null }[];
}
export interface StudentWisStockMutation {
  changed: boolean;
  duplicate: boolean;
  bonusAmount?: number;
  depositBonus?: StudentWisStockBonus;
  state: StudentWisStockState;
  order?: StudentWisStockOrder;
  receipt?: { withdrawnProfit?: number; principalReturned?: number };
}
export interface StudentWisStockExchangeResult {
  changed: boolean;
  duplicate: boolean;
  receipt: {
    id: string;
    direction: "WIS_TO_YUS" | "YUS_TO_WIS";
    debit: number;
    credit: number;
    /** Present when the request carried a fee (absent on older receipts). */
    fee?: number;
    feeBps?: number;
    rate: number;
    fxDayKey: string;
    appliedAtMs: number;
  };
  state: StudentWisStockState;
  peer: { revision: number; stockCash: number; reservedCash: number } | null;
}
export interface StudentWisStockBonus {
  campaignId: string;
  threshold: number;
  amount: number;
  status: "DISABLED" | "INELIGIBLE" | "ELIGIBLE" | "CLAIMED";
  qualifyingDepositAmount: number;
}
