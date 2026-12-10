import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { InlineLoading } from "../../../../components/common/LoadingState";
import PointRankBadge from "../../../../components/common/PointRankBadge";
import {
  getPointRankDisplay,
  getPointWalletCumulativeEarned,
} from "../../../../lib/pointRanks";
import {
  formatPointDateShortTime,
  formatPointStudentLabel,
  formatWisAmount,
} from "../../../../lib/pointFormatters";
import { readStorage, writeStorage } from "../../../../lib/safeStorage";
import type {
  PointRankPolicy,
  PointTransaction,
  PointWallet,
} from "../../../../types";
import WisGrantPanel, {
  parseWisGrantAmount,
  type WisGrantDraft,
  type WisGrantIssue,
  type WisGrantMode,
  type WisGrantProgress,
  type WisPickedStudent,
} from "./WisGrantPanel";
import WisSheetDialog from "./WisSheetDialog";
import WisStudentDetail from "./WisStudentDetail";
import "./TeacherWisOverview.css";

export type {
  WisGrantDraft,
  WisGrantIssue,
  WisGrantMode,
  WisGrantProgress,
  WisPickedStudent,
};

type OverviewSortKey =
  | "none"
  | "affiliation"
  | "balance"
  | "earnedTotal"
  | "spentTotal";
type OverviewSortDirection = "asc" | "desc";
type SortableKey = "balance" | "earnedTotal" | "spentTotal";

export type WisGrantRequest = {
  mode: WisGrantMode;
  amount: number;
  reason: string;
};

interface PointsOverviewTabProps {
  wallets: PointWallet[];
  totalWalletCount: number;
  currentPage: number;
  totalPages: number;
  loading?: boolean;
  sortKey: OverviewSortKey;
  sortDirection: OverviewSortDirection;
  selectedWallet: PointWallet | null;
  selectedUid: string;
  rankPolicy: PointRankPolicy;
  rankManualAdjustEarnedPointsByUid: Record<string, number>;
  gradeFilter: string;
  classFilter: string;
  numberFilter: string;
  nameSearch: string;
  gradeOptions: string[];
  classOptions: string[];
  numberOptions: string[];
  transactions: PointTransaction[];
  transactionsLoading?: boolean;
  transactionsError?: string;
  transactionsHasMore?: boolean;
  onLoadMoreTransactions?: () => void;
  onReloadTransactions?: () => void | Promise<unknown>;
  canManage: boolean;
  selectedEditableTransactionId: string;
  adjustmentDraftValue: string;
  adjustmentFeedback: string;
  adjustmentSaving: boolean;
  onGradeFilterChange: (value: string) => void;
  onClassFilterChange: (value: string) => void;
  onNumberFilterChange: (value: string) => void;
  onNameSearchChange: (value: string) => void;
  onSortChange: (sortKey: Exclude<OverviewSortKey, "none">) => void;
  onPageChange: (page: number) => void;
  /** Opens a student's history; an empty uid closes it. */
  onSelectWallet: (uid: string) => void;
  onSelectEditableTransaction: (transactionId: string) => void;
  onAdjustmentDraftChange: (value: string) => void;
  onSubmitAdjustmentUpdate: () => void;
  onSubmitAdjustmentCancel: () => void;
  actorUid?: string;
  manualAdjustEnabled?: boolean;
  picked?: WisPickedStudent[];
  onPickedChange?: (next: WisPickedStudent[]) => void;
  grantProgress?: WisGrantProgress | null;
  grantIssues?: WisGrantIssue[];
  /** Resolves with the number of students that were granted. */
  onSubmitGrant?: (request: WisGrantRequest) => Promise<number>;
  onStopGrant?: () => void;
}

const WIDE_BOARD_MIN = 700;
const RECENT_REASON_LIMIT = 6;
const recentReasonsKey = (uid: string) => `westoryWisGrantReasons:${uid}`;
const readRecentReasons = (uid: string) => {
  try {
    const value = JSON.parse(readStorage(recentReasonsKey(uid)) || "null");
    return {
      grant: Array.isArray(value?.grant)
        ? value.grant.filter((item: unknown) => typeof item === "string")
        : [],
      reclaim: Array.isArray(value?.reclaim)
        ? value.reclaim.filter((item: unknown) => typeof item === "string")
        : [],
    } as Record<WisGrantMode, string[]>;
  } catch {
    return { grant: [], reclaim: [] } as Record<WisGrantMode, string[]>;
  }
};

const toPicked = (wallet: PointWallet): WisPickedStudent => ({
  uid: wallet.uid,
  studentName: wallet.studentName || "",
  grade: String(wallet.grade || ""),
  class: String(wallet.class || ""),
  number: String(wallet.number || ""),
  balance: Number(wallet.balance || 0),
});

const SortIcon: React.FC<{ state: "none" | "asc" | "desc" }> = ({ state }) => (
  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path
      d="M5 6.5L8 3.5l3 3"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={state === "desc" ? 0.25 : 1}
    />
    <path
      d="M5 9.5l3 3 3-3"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={state === "asc" ? 0.25 : 1}
    />
  </svg>
);

const PointsOverviewTab: React.FC<PointsOverviewTabProps> = ({
  wallets,
  totalWalletCount,
  currentPage,
  totalPages,
  loading = false,
  sortKey,
  sortDirection,
  selectedWallet,
  selectedUid,
  rankPolicy,
  rankManualAdjustEarnedPointsByUid,
  gradeFilter,
  classFilter,
  numberFilter,
  nameSearch,
  gradeOptions,
  classOptions,
  transactions,
  transactionsLoading = false,
  transactionsError = "",
  transactionsHasMore = false,
  onLoadMoreTransactions,
  onReloadTransactions,
  canManage,
  selectedEditableTransactionId,
  adjustmentDraftValue,
  adjustmentFeedback,
  adjustmentSaving,
  onGradeFilterChange,
  onClassFilterChange,
  onNumberFilterChange,
  onNameSearchChange,
  onSortChange,
  onPageChange,
  onSelectWallet,
  onSelectEditableTransaction,
  onAdjustmentDraftChange,
  onSubmitAdjustmentUpdate,
  onSubmitAdjustmentCancel,
  actorUid = "",
  manualAdjustEnabled = true,
  picked = [],
  onPickedChange,
  grantProgress = null,
  grantIssues = [],
  onSubmitGrant,
  onStopGrant,
}) => {
  const canGrant = canManage && Boolean(onPickedChange && onSubmitGrant);
  const running = grantProgress !== null;
  const boardRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(
    () => typeof window !== "undefined" && window.innerWidth >= 1024,
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState<WisGrantDraft>({
    mode: "grant",
    amount: "",
    reason: "",
  });
  const [recentReasons, setRecentReasons] = useState(() =>
    readRecentReasons(actorUid),
  );
  useEffect(() => setRecentReasons(readRecentReasons(actorUid)), [actorUid]);

  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const measure = () => setWide(board.clientWidth >= WIDE_BOARD_MIN);
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (wide || !picked.length) setSheetOpen(false);
  }, [wide, picked.length]);

  const pickedUids = useMemo(
    () => new Set(picked.map((student) => student.uid)),
    [picked],
  );
  const walletByUid = useMemo(
    () => new Map(wallets.map((wallet) => [wallet.uid, wallet])),
    [wallets],
  );
  // Chips show the newest balance this page knows for each picked student.
  const pickedView = useMemo(
    () =>
      picked.map((student) => {
        const wallet = walletByUid.get(student.uid);
        return wallet
          ? { ...student, balance: Number(wallet.balance || 0) }
          : student;
      }),
    [picked, walletByUid],
  );
  const pageAllPicked =
    wallets.length > 0 && wallets.every((wallet) => pickedUids.has(wallet.uid));
  const pageSomePicked =
    !pageAllPicked && wallets.some((wallet) => pickedUids.has(wallet.uid));
  const selectAllRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selectAllRef.current)
      selectAllRef.current.indeterminate = pageSomePicked;
  }, [pageSomePicked]);

  const togglePicked = (wallet: PointWallet) => {
    if (!onPickedChange || running) return;
    onPickedChange(
      pickedUids.has(wallet.uid)
        ? picked.filter((student) => student.uid !== wallet.uid)
        : [...picked, toPicked(wallet)],
    );
  };
  const togglePage = () => {
    if (!onPickedChange || running || !wallets.length) return;
    if (pageAllPicked) {
      const pageUids = new Set(wallets.map((wallet) => wallet.uid));
      onPickedChange(picked.filter((student) => !pageUids.has(student.uid)));
      return;
    }
    onPickedChange([
      ...picked,
      ...wallets.filter((wallet) => !pickedUids.has(wallet.uid)).map(toPicked),
    ]);
  };

  const submitGrant = async () => {
    if (!onSubmitGrant || running) return;
    const amount = parseWisGrantAmount(draft.amount);
    const reason = draft.reason.trim();
    if (!amount || !reason || !picked.length) return;
    const succeeded = await onSubmitGrant({ mode: draft.mode, amount, reason });
    if (succeeded <= 0 || !actorUid) return;
    const current = readRecentReasons(actorUid);
    current[draft.mode] = [
      reason,
      ...current[draft.mode].filter((item) => item !== reason),
    ].slice(0, RECENT_REASON_LIMIT);
    writeStorage(recentReasonsKey(actorUid), JSON.stringify(current));
    setRecentReasons(current);
  };

  const sortState = (key: SortableKey) =>
    sortKey !== key ? "none" : sortDirection;
  const sortButton = (key: SortableKey, label: string, short: string) => (
    <button
      type="button"
      onClick={() => onSortChange(key)}
      disabled={!!nameSearch.trim()}
      className={`wis-sort-button${sortKey === key ? " is-active" : ""}`}
      aria-label={label}
      aria-pressed={sortKey === key}
    >
      <span className="wis-sort-long">{label}</span>
      <span className="wis-sort-short">{short}</span>
      <SortIcon state={sortState(key)} />
    </button>
  );

  const grantPanel = (
    <WisGrantPanel
      draft={draft}
      onDraftChange={(patch) =>
        setDraft((previous) => ({ ...previous, ...patch }))
      }
      picked={pickedView}
      onRemove={(uid) =>
        onPickedChange?.(picked.filter((student) => student.uid !== uid))
      }
      onClear={() => onPickedChange?.([])}
      manualAdjustEnabled={manualAdjustEnabled}
      progress={grantProgress}
      issues={grantIssues}
      recentReasons={recentReasons[draft.mode]}
      onSubmit={() => void submitGrant()}
      onStop={() => onStopGrant?.()}
    />
  );
  const showDock = canGrant && !wide && (picked.length > 0 || running);

  return (
    <>
      <div
        ref={boardRef}
        className={`wis-board${canGrant && wide ? " is-wide" : ""}${showDock ? " has-dock teacher-floating-bar-space" : ""}`}
      >
        <div className="wis-board-main">
          <div className="wis-board-heading">
            <h2>학생별 위스 현황</h2>
            <div className="wis-board-status" aria-live="polite">
              {loading
                ? "불러오는 중"
                : `현재 페이지 ${totalWalletCount}명${nameSearch.trim() ? " · 이름순" : ""}`}
            </div>
          </div>
          <div className="wis-board-filters">
            <select
              aria-label="학년 필터"
              value={gradeFilter}
              onChange={(event) => onGradeFilterChange(event.target.value)}
            >
              <option value="all">전체 학년</option>
              {gradeOptions.map((option) => (
                <option key={option} value={option}>{`${option}학년`}</option>
              ))}
            </select>
            <select
              aria-label="반 필터"
              value={classFilter}
              disabled={gradeFilter === "all"}
              onChange={(event) => onClassFilterChange(event.target.value)}
            >
              <option value="all">전체 반</option>
              {classOptions.map((option) => (
                <option key={option} value={option}>{`${option}반`}</option>
              ))}
            </select>
            <input
              aria-label="번호 필터"
              inputMode="numeric"
              maxLength={3}
              value={numberFilter === "all" ? "" : numberFilter}
              disabled={classFilter === "all"}
              placeholder="전체 번호"
              onChange={(event) =>
                onNumberFilterChange(
                  event.target.value.replace(/\D/g, "").replace(/^0+/, "") ||
                    "all",
                )
              }
            />
            <input
              type="search"
              lang="ko"
              inputMode="text"
              aria-label="학생 이름 앞부분 검색"
              maxLength={60}
              value={nameSearch}
              onChange={(event) => onNameSearchChange(event.target.value)}
              placeholder="이름 앞부분 검색"
            />
          </div>

          <div
            className={`wis-student-list${canGrant ? "" : " is-readonly"}`}
            role="region"
            aria-label="학생별 위스 목록"
          >
            <div className="wis-list-head">
              <div className="wis-list-head-grid">
                {canGrant && (
                  <label className="wis-check-cell">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      aria-label="현재 페이지 전체 선택"
                      checked={pageAllPicked}
                      disabled={running || loading || !wallets.length}
                      onChange={togglePage}
                    />
                  </label>
                )}
                <span>학생</span>
                <span className="wis-head-sorts">
                  {sortButton("balance", "보유 위스", "보유")}
                  {sortButton("earnedTotal", "누적 적립", "누적")}
                  {sortButton("spentTotal", "상점 사용", "사용")}
                </span>
              </div>
              {canGrant && (
                <span className="wis-head-detail-space" aria-hidden="true" />
              )}
            </div>
            {loading && <InlineLoading />}
            {!loading && totalWalletCount === 0 && (
              <div className="wis-list-empty">조건에 맞는 학생이 없습니다.</div>
            )}
            {wallets.length > 0 && (
              <ul>
                {wallets.map((wallet) => {
                  const name = wallet.studentName || "(이름 없음)";
                  const rank = getPointRankDisplay({
                    rankPolicy,
                    wallet,
                    earnedPointsFromTransactions:
                      rankManualAdjustEarnedPointsByUid[wallet.uid] || 0,
                  });
                  const isPicked = pickedUids.has(wallet.uid);
                  const affiliation = formatPointStudentLabel(wallet) || "-";
                  const cells = (
                    <>
                      <span className="wis-row-name">
                        <span className="wis-row-title">
                          <strong>{name}</strong>
                          <PointRankBadge rank={rank} size="sm" />
                        </span>
                        <span className="wis-row-meta">
                          {affiliation}
                          {wallet.lastTransactionAt ? (
                            <span className="wis-row-date">
                              {` · ${formatPointDateShortTime(wallet.lastTransactionAt)}`}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      <span className="wis-row-balance">
                        {formatWisAmount(wallet.balance || 0)}
                      </span>
                      <span className="wis-row-totals">
                        <span className="wis-row-earned">
                          <span className="wis-compact-label">누적 </span>
                          <span>
                            {formatWisAmount(
                              getPointWalletCumulativeEarned(wallet),
                            )}
                          </span>
                        </span>
                        <span className="wis-row-spent">
                          <span className="wis-compact-label">사용 </span>
                          <span>{formatWisAmount(wallet.spentTotal || 0)}</span>
                        </span>
                      </span>
                    </>
                  );
                  return (
                    <li
                      key={wallet.uid}
                      className={`wis-row${isPicked ? " is-picked" : ""}`}
                    >
                      {canGrant ? (
                        <>
                          <label
                            className={`wis-row-pick${running ? " is-disabled" : ""}`}
                          >
                            <span className="wis-check-cell">
                              <input
                                type="checkbox"
                                aria-label={`${name} 선택`}
                                checked={isPicked}
                                disabled={running}
                                onChange={() => togglePicked(wallet)}
                              />
                            </span>
                            {cells}
                          </label>
                          <button
                            type="button"
                            className="wis-row-detail"
                            aria-label={`${name} 위스 내역`}
                            onClick={() => onSelectWallet(wallet.uid)}
                          >
                            내역
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="wis-row-pick"
                          aria-label={`${name} 위스 내역`}
                          onClick={() => onSelectWallet(wallet.uid)}
                        >
                          {cells}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {(currentPage > 1 || totalPages > currentPage) && (
              <div className="wis-pagination">
                <button
                  type="button"
                  disabled={loading || currentPage <= 1}
                  onClick={() => onPageChange(currentPage - 1)}
                >
                  이전
                </button>
                <span aria-current="page">{currentPage}페이지</span>
                <button
                  type="button"
                  disabled={loading || totalPages <= currentPage}
                  onClick={() => onPageChange(currentPage + 1)}
                >
                  다음
                </button>
              </div>
            )}
          </div>
        </div>

        {canGrant && wide && (
          <aside className="wis-board-side" aria-label="위스 지급·환수">
            <div className="wis-board-side-title">위스 지급·환수</div>
            {grantPanel}
          </aside>
        )}
      </div>

      {showDock &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="teacher-floating-bar-above-patch fixed bottom-4 left-1/2 z-40 flex w-[calc(100%-1rem)] max-w-[560px] -translate-x-1/2 items-center gap-2 rounded-2xl border border-gray-200 bg-white px-3 py-2.5 shadow-2xl"
            role="region"
            aria-label="위스 지급·환수 선택"
          >
            <span className="wis-dock-count">
              {running
                ? `${grantProgress?.settled || 0}/${grantProgress?.total || 0}명`
                : `${picked.length}명 선택`}
            </span>
            {!running && (
              <button
                type="button"
                className="wis-dock-clear"
                onClick={() => onPickedChange?.([])}
              >
                선택 해제
              </button>
            )}
            <button
              type="button"
              className="wis-dock-open"
              onClick={() => setSheetOpen(true)}
            >
              {running ? "진행 상황 보기" : "지급·환수"}
            </button>
          </div>,
          document.body,
        )}

      <WisSheetDialog
        open={canGrant && !wide && sheetOpen}
        title="위스 지급·환수"
        closeLabel="위스 지급·환수 닫기"
        onClose={() => setSheetOpen(false)}
      >
        {grantPanel}
      </WisSheetDialog>

      <WisSheetDialog
        open={Boolean(selectedUid && selectedWallet)}
        title={selectedWallet?.studentName || "학생 위스 내역"}
        closeLabel="학생 위스 내역 닫기"
        onClose={() => onSelectWallet("")}
        drawer
        busy={adjustmentSaving}
      >
        {selectedWallet && (
          <WisStudentDetail
            wallet={selectedWallet}
            rankPolicy={rankPolicy}
            manualAdjustEarnedPoints={
              rankManualAdjustEarnedPointsByUid[selectedWallet.uid] || 0
            }
            transactions={transactions}
            transactionsLoading={transactionsLoading}
            transactionsError={transactionsError}
            transactionsHasMore={transactionsHasMore}
            onLoadMoreTransactions={onLoadMoreTransactions}
            onReloadTransactions={onReloadTransactions}
            canManage={canManage}
            selectedEditableTransactionId={selectedEditableTransactionId}
            adjustmentDraftValue={adjustmentDraftValue}
            adjustmentFeedback={adjustmentFeedback}
            adjustmentSaving={adjustmentSaving}
            onSelectEditableTransaction={onSelectEditableTransaction}
            onAdjustmentDraftChange={onAdjustmentDraftChange}
            onSubmitAdjustmentUpdate={onSubmitAdjustmentUpdate}
            onSubmitAdjustmentCancel={onSubmitAdjustmentCancel}
          />
        )}
      </WisSheetDialog>
    </>
  );
};

export default PointsOverviewTab;
