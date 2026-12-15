export interface WisStockAccountSnapshot {
  mainCash: number; stockCash: number; reservedCash: number; lastDepositAtMs: number;
  /** KST date of the last deposit and the total deposited on that date. */
  depositDayKey?: string; dailyDepositAmount?: number;
  /** Personal deposited principal not yet returned, retained even after a loss. */
  outstandingPrincipal: number;
  eventBonusRestrictedCash?: number; eventBonusReservedCash?: number; eventBonusMigrationPending?: boolean;
}
export interface WisStockFundingLimits {
  maximumDeposit: number; maximumWithdrawal: number; depositedToday: number; dailyDepositLimit: number;
  /** Next KST midnight while today's limit is used up, otherwise 0. */
  nextDepositAtMs: number; hardCapBps: 5000;
}
export interface WisStockTransferReceipt {
  schemaVersion: 1; id: string; accountId: string; semesterId: string;
  direction: 'DEPOSIT' | 'WITHDRAW'; amount: number; appliedAtMs: number; status: 'APPLIED';
  principalReturned: number; withdrawnProfit: number; outstandingPrincipalDelta: number;
}
export function getWisStockFundingLimits(snapshot: WisStockAccountSnapshot, nowMs: number): WisStockFundingLimits;
export function planWisStockTransfer(input: {
  transferId: string; accountId: string; semesterId: string; direction: 'DEPOSIT' | 'WITHDRAW'; amount: number;
  nowMs: number; snapshot: WisStockAccountSnapshot; existingReceipt?: WisStockTransferReceipt | null;
}): {
  changed: boolean; receipt: WisStockTransferReceipt; limits: WisStockFundingLimits | null;
  effects: { mainCashDelta: number; stockCashDelta: number; outstandingPrincipalDelta: number;
    earnedDelta: number; rankEarnedDelta: 0; lastDepositAtMs: number | null;
    depositDayKey: string | null; dailyDepositAmount: number | null }; executable: false;
};
