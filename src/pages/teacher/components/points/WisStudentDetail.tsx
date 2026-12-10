import React from "react";
import RefreshButton from "../../../../components/common/RefreshButton";
import { LoadingOverlay } from "../../../../components/common/LoadingState";
import NumericInput from "../../../../components/common/NumericInput";
import PointRankBadge from "../../../../components/common/PointRankBadge";
import InfoHelp from "../../../../components/common/InfoHelp";
import {
  POINT_TRANSACTION_TYPE_LABELS,
  getPointDeltaToneClass,
} from "../../../../constants/pointLabels";
import {
  getPointRankDisplay,
  getPointWalletCumulativeEarned,
} from "../../../../lib/pointRanks";
import {
  formatPointDateTime,
  formatPointStudentLabel,
  formatWisAmount,
  formatWisDelta,
} from "../../../../lib/pointFormatters";
import type {
  PointRankPolicy,
  PointTransaction,
  PointWallet,
} from "../../../../types";

interface WisStudentDetailProps {
  wallet: PointWallet;
  rankPolicy: PointRankPolicy;
  manualAdjustEarnedPoints: number;
  transactions: PointTransaction[];
  transactionsLoading: boolean;
  transactionsError: string;
  transactionsHasMore: boolean;
  onLoadMoreTransactions?: () => void;
  onReloadTransactions?: () => void | Promise<unknown>;
  canManage: boolean;
  selectedEditableTransactionId: string;
  adjustmentDraftValue: string;
  adjustmentFeedback: string;
  adjustmentSaving: boolean;
  onSelectEditableTransaction: (transactionId: string) => void;
  onAdjustmentDraftChange: (value: string) => void;
  onSubmitAdjustmentUpdate: () => void;
  onSubmitAdjustmentCancel: () => void;
}

const WisStudentDetail: React.FC<WisStudentDetailProps> = ({
  wallet,
  rankPolicy,
  manualAdjustEarnedPoints,
  transactions,
  transactionsLoading,
  transactionsError,
  transactionsHasMore,
  onLoadMoreTransactions,
  onReloadTransactions,
  canManage,
  selectedEditableTransactionId,
  adjustmentDraftValue,
  adjustmentFeedback,
  adjustmentSaving,
  onSelectEditableTransaction,
  onAdjustmentDraftChange,
  onSubmitAdjustmentUpdate,
  onSubmitAdjustmentCancel,
}) => (
  <>
    <div className="wis-detail-summary">
      <div className="min-w-0">
        <PointRankBadge
          rank={getPointRankDisplay({
            rankPolicy,
            wallet,
            earnedPointsFromTransactions: manualAdjustEarnedPoints,
          })}
        />
        <div className="wis-detail-affiliation">
          {formatPointStudentLabel(wallet) || "소속 정보 없음"}
        </div>
      </div>
      <div className="wis-detail-balance">
        <span>현재 보유 위스</span>
        <strong>{formatWisAmount(wallet.balance || 0)}</strong>
      </div>
    </div>

    <div className="wis-detail-stats">
      <div className="wis-detail-stat">
        <div>
          누적 획득 위스
          <InfoHelp label="누적 획득 위스 기준">
            초기 지급 위스도 포함합니다. 게임·상점에서 사용해도 누적 획득 위스는
            줄지 않습니다.
          </InfoHelp>
        </div>
        <strong className="text-emerald-600">
          {formatWisAmount(getPointWalletCumulativeEarned(wallet))}
        </strong>
      </div>
      <div className="wis-detail-stat">
        <div>
          상점 사용 위스
          <InfoHelp label="상점 사용 위스 기준">
            상품·아바타 구매에서 환불을 뺀 금액입니다. 게임 비용과 교사 환수는
            거래 내역에서 확인할 수 있습니다.
          </InfoHelp>
        </div>
        <strong className="text-rose-500">
          {formatWisAmount(wallet.spentTotal || 0)}
        </strong>
      </div>
    </div>

    <div className="wis-detail-history-head">
      <h3>거래 내역</h3>
      <div className="flex items-center gap-1">
        {canManage && (
          <InfoHelp label="수정 가능한 거래">
            가장 최근의 교사 직접 지급·환수 항목만 수정하거나 취소할 수
            있습니다.
          </InfoHelp>
        )}
        {onReloadTransactions && (
          <RefreshButton
            onClick={onReloadTransactions}
            loading={transactionsLoading}
            label="거래 내역 새로고침"
          />
        )}
      </div>
    </div>
    <div className="wis-detail-history">
      {transactionsError && (
        <div role="alert" className="p-4 text-sm text-red-700">
          {transactionsError}
        </div>
      )}
      {transactionsLoading && <LoadingOverlay />}
      {!transactionsLoading &&
        !transactionsError &&
        transactions.length === 0 && (
          <div className="p-6 text-center text-sm text-gray-400">
            거래 내역이 없습니다.
          </div>
        )}
      {transactions.map((transaction, index) => {
        const labelKey = transaction.activityType || transaction.type;
        const label =
          POINT_TRANSACTION_TYPE_LABELS[labelKey] || transaction.type;
        const isEditable =
          canManage &&
          transaction.canReverse === true &&
          ["manual_adjust", "manual_reclaim"].includes(transaction.type) &&
          index === 0;
        const isSelected = selectedEditableTransactionId === transaction.id;

        return (
          <div
            key={transaction.id}
            className="border-b border-gray-100 p-4 last:border-0"
          >
            <button
              type="button"
              disabled={!isEditable}
              onClick={() =>
                onSelectEditableTransaction(isSelected ? "" : transaction.id)
              }
              className={`w-full text-left ${isEditable ? "cursor-pointer" : "cursor-default"}`}
            >
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="font-bold text-gray-800">
                    {transaction.sourceLabel || label}
                  </div>
                  <div className="mt-1 text-xs text-gray-500">
                    {label}
                    {transaction.targetMonth
                      ? ` · ${transaction.targetMonth}`
                      : ""}
                    {isEditable ? " · 눌러서 수정" : ""}
                  </div>
                </div>
                <div
                  className={`whitespace-nowrap text-sm font-extrabold ${getPointDeltaToneClass(transaction.delta)}`}
                >
                  {formatWisDelta(transaction.delta)}
                </div>
              </div>
              <div className="mt-1 text-[11px] text-gray-500">{`잔액 ${formatWisAmount(transaction.balanceAfter)} · ${formatPointDateTime(transaction.createdAt)}`}</div>
            </button>
            {isSelected && isEditable && (
              <div className="mt-3 rounded-xl border border-blue-100 bg-blue-50 p-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <label className="flex-1">
                    <div className="mb-1 text-xs font-bold text-blue-700">
                      수정 위스
                    </div>
                    <NumericInput
                      allowEmpty
                      type="number"
                      value={adjustmentDraftValue}
                      onChange={(event) =>
                        onAdjustmentDraftChange(event.target.value)
                      }
                      className="min-h-11 w-full rounded-lg border border-blue-200 bg-white px-3 text-sm"
                      disabled={adjustmentSaving}
                    />
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={onSubmitAdjustmentUpdate}
                      disabled={adjustmentSaving}
                      className="min-h-11 flex-1 rounded-lg bg-blue-600 px-4 text-sm font-bold text-white disabled:bg-blue-300 sm:flex-none"
                    >
                      {adjustmentSaving ? "처리 중..." : "위스 수정"}
                    </button>
                    <button
                      type="button"
                      onClick={onSubmitAdjustmentCancel}
                      disabled={adjustmentSaving}
                      className="min-h-11 flex-1 rounded-lg border border-rose-200 bg-white px-4 text-sm font-bold text-rose-600 disabled:text-rose-300 sm:flex-none"
                    >
                      내역 취소
                    </button>
                  </div>
                </div>
                {adjustmentFeedback && (
                  <div className="mt-2 text-xs font-bold text-blue-700">
                    {adjustmentFeedback}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      {transactionsHasMore && (
        <button
          type="button"
          className="min-h-11 w-full border-t border-gray-200 bg-white px-4 text-sm font-bold text-blue-700 disabled:opacity-50"
          onClick={onLoadMoreTransactions}
          disabled={transactionsLoading}
        >
          이전 기록 더 보기
        </button>
      )}
    </div>
  </>
);

export default WisStudentDetail;
