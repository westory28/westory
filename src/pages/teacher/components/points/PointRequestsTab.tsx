import RefreshButton from "../../../../components/common/RefreshButton";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAppDialog } from "../../../../components/common/AppDialogProvider";
import InfoHelp from "../../../../components/common/InfoHelp";
import { LoadingOverlay } from "../../../../components/common/LoadingState";
import {
  formatPointDateTime,
  formatPointStudentLabel,
  formatWisAmount,
} from "../../../../lib/pointFormatters";
import type {
  PointOrderBatchReviewOutcome,
  PointOrderReviewItem,
} from "../../../../lib/pointEconomyAdapter";
import type { PointOrder, PointOrderStatus } from "../../../../types";
import { WisStudentCells, WisStudentHeadCells } from "./WisStudentCells";
import "./TeacherWisShop.css";
import "./TeacherWisOrders.css";

export type PointOrderReviewHandler = (
  items: PointOrderReviewItem[],
  onProgress: (completed: number, total: number) => void,
) => Promise<PointOrderBatchReviewOutcome | null>;

interface PointRequestsTabProps {
  orders: PointOrder[];
  canManage: boolean;
  onReviewOrders: PointOrderReviewHandler;
  onRefresh?: () => void | Promise<unknown>;
}

type StepKey = "requested" | "approved" | "ready" | "history";
type HistoryFilter = "all" | "fulfilled" | "rejected" | "cancelled";
type BusyState = {
  label: string;
  done: number;
  total: number;
  ids: Set<string>;
};

const WORK_STEPS: { key: Exclude<StepKey, "history">; label: string }[] = [
  { key: "requested", label: "새 주문" },
  { key: "approved", label: "상품 준비" },
  { key: "ready", label: "전달" },
];
const STEP_LABELS: Record<StepKey, string> = {
  requested: "새 주문",
  approved: "상품 준비",
  ready: "전달",
  history: "완료·취소 내역",
};
const HISTORY_FILTERS: { key: HistoryFilter; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "fulfilled", label: "전달 완료" },
  { key: "rejected", label: "거절" },
  { key: "cancelled", label: "취소" },
];
const HISTORY_RESULT: Partial<
  Record<PointOrderStatus, { label: string; tone: string }>
> = {
  fulfilled: { label: "전달 완료", tone: "is-complete" },
  rejected: { label: "거절·환불", tone: "is-warning" },
  cancelled: { label: "취소·환불", tone: "is-warning" },
};
const HISTORY_PAGE_SIZE = 50;
const NO_ORDERS: PointOrder[] = [];
const AUCTION_MEMO_PREFIX = "경매 낙찰";

const millis = (value: any) =>
  value?.seconds ? Number(value.seconds) * 1000 : 0;
const sortNumber = (value?: string) => {
  const parsed = Number(value);
  return value && Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
};
const compareStudents = (a: PointOrder, b: PointOrder) =>
  sortNumber(a.grade) - sortNumber(b.grade) ||
  sortNumber(a.class) - sortNumber(b.class) ||
  sortNumber(a.number) - sortNumber(b.number) ||
  (a.studentName || "").localeCompare(b.studentName || "", "ko") ||
  millis(a.requestedAt) - millis(b.requestedAt);
const quantityOf = (order: PointOrder) => order.quantity || 1;
const studentCode = (order: PointOrder) =>
  order.grade && order.class && order.number
    ? `${order.grade}-${order.class}-${order.number}`
    : formatPointStudentLabel({
        grade: order.grade || "",
        class: order.class || "",
        number: order.number || "",
      });
const studentName = (order: PointOrder) => order.studentName || "이름 없음";
const describeOrder = (order: PointOrder) =>
  `${[studentCode(order), studentName(order)].filter(Boolean).join(" ")} · ${order.productName} ${quantityOf(order)}개`;
const readMemo = (memo = "") => {
  const text = memo.trim();
  if (!text.startsWith(AUCTION_MEMO_PREFIX))
    return { auction: false, note: text };
  return {
    auction: true,
    note: text
      .slice(AUCTION_MEMO_PREFIX.length)
      .replace(/^[\s·:,-]+/, "")
      .trim(),
  };
};
const closedAt = (order: PointOrder) =>
  millis(order.fulfilledAt) ||
  millis(order.cancelledAt) ||
  millis(order.reviewedAt) ||
  millis(order.requestedAt);
const normalizeSearch = (value: string) =>
  value.toLocaleLowerCase("ko-KR").replace(/\s+/g, "");

const OrderTime: React.FC<{ value: any; className?: string }> = ({
  value,
  className = "teacher-wis-orders__time",
}) => {
  const time = millis(value);
  if (!time) return <span className={className}>—</span>;
  return (
    <time
      className={className}
      dateTime={new Date(time).toISOString()}
      title={formatPointDateTime(value)}
    >
      {new Date(time).toLocaleString("ko-KR", {
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })}
    </time>
  );
};

const AuctionBadge = () => (
  <span className="teacher-wis-shop__badge teacher-wis-orders__auction">
    경매 낙찰
  </span>
);

const OrderNote: React.FC<{ order: PointOrder }> = ({ order }) => {
  const { auction, note } = readMemo(order.memo);
  if (!auction && !note) return null;
  return (
    <span className="teacher-wis-orders__note-line">
      {auction && <AuctionBadge />}
      {note && (
        <small className="teacher-wis-orders__memo">
          {!auction && <span>요청</span>}
          {note}
        </small>
      )}
    </span>
  );
};

/** Narrow lists keep only the table cells; the time moves behind an i. */
const OrderInfo: React.FC<{ order: PointOrder; label: string; value: any }> = ({
  order,
  label,
  value,
}) => (
  <span className="teacher-wis-orders__info">
    <InfoHelp
      label={`${studentName(order)} ${order.productName} ${label}`}
      sections={[
        {
          rows: [
            {
              label,
              content: millis(value) ? formatPointDateTime(value) : "기록 없음",
            },
          ],
        },
      ]}
    />
  </span>
);

const StepChevron = () => (
  <svg
    className="teacher-wis-orders__step-arrow"
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <path
      d="M6 3.5 10.5 8 6 12.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const OrderList: React.FC<{ orders: PointOrder[] }> = ({ orders }) => (
  <ul className="teacher-wis-orders__dialog-list">
    {orders.slice(0, 5).map((order) => (
      <li key={order.id}>{describeOrder(order)}</li>
    ))}
    {orders.length > 5 && <li>외 {orders.length - 5}건</li>}
  </ul>
);

const firstStepWithWork = (orders: PointOrder[]): StepKey =>
  WORK_STEPS.find((step) => orders.some((order) => order.status === step.key))
    ?.key || "history";

const PointRequestsTab: React.FC<PointRequestsTabProps> = ({
  orders,
  canManage,
  onReviewOrders,
  onRefresh,
}) => {
  const { confirm, prompt } = useAppDialog();
  const [step, setStep] = useState<StepKey>(() => firstStepWithWork(orders));
  const [busy, setBusy] = useState<BusyState | null>(null);
  const busyRef = useRef(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [pickupNote, setPickupNote] = useState("");
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE_SIZE);
  const stepsRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const isBusy = Boolean(busy);
  const canAct = (order: PointOrder) => canManage && !order.readOnly;

  const lists = useMemo(() => {
    const requested: PointOrder[] = [];
    const approved: PointOrder[] = [];
    const ready: PointOrder[] = [];
    const history: PointOrder[] = [];
    for (const order of orders) {
      if (order.status === "requested") requested.push(order);
      else if (order.status === "approved") approved.push(order);
      else if (order.status === "ready") ready.push(order);
      else history.push(order);
    }
    requested.sort(
      (a, b) =>
        millis(a.requestedAt) - millis(b.requestedAt) || compareStudents(a, b),
    );
    history.sort((a, b) => closedAt(b) - closedAt(a));
    return { requested, approved, ready, history };
  }, [orders]);
  const counts: Record<StepKey, number> = {
    requested: lists.requested.length,
    approved: lists.approved.length,
    ready: lists.ready.length,
    history: lists.history.length,
  };

  const pickGroups = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        productName: string;
        quantity: number;
        orders: PointOrder[];
      }
    >();
    for (const order of lists.approved) {
      const key = order.productId || order.productName;
      const group = groups.get(key) || {
        key,
        productName: order.productName,
        quantity: 0,
        orders: [],
      };
      group.quantity += quantityOf(order);
      group.orders.push(order);
      groups.set(key, group);
    }
    return Array.from(groups.values())
      .map((group) => ({
        ...group,
        orders: group.orders.sort(compareStudents),
      }))
      .sort((a, b) => a.productName.localeCompare(b.productName, "ko"));
  }, [lists.approved]);

  const handoffGroups = useMemo(() => {
    const classes = new Map<
      string,
      {
        key: string;
        label: string;
        sample: PointOrder;
        orders: PointOrder[];
        students: Map<string, PointOrder[]>;
      }
    >();
    for (const order of [...lists.ready].sort(compareStudents)) {
      const key =
        order.grade && order.class ? `${order.grade}-${order.class}` : "";
      const group = classes.get(key) || {
        key,
        label: key ? `${order.grade}학년 ${order.class}반` : "소속 정보 없음",
        sample: order,
        orders: [],
        students: new Map<string, PointOrder[]>(),
      };
      const studentKey =
        order.uid || `${order.studentName}-${order.number || ""}`;
      group.orders.push(order);
      group.students.set(studentKey, [
        ...(group.students.get(studentKey) || []),
        order,
      ]);
      classes.set(key, group);
    }
    return Array.from(classes.values()).sort(
      (a, b) =>
        Number(!a.key) - Number(!b.key) || compareStudents(a.sample, b.sample),
    );
  }, [lists.ready]);

  const historyRows = useMemo(() => {
    const query = normalizeSearch(historyQuery);
    return lists.history.filter(
      (order) =>
        (historyFilter === "all" || order.status === historyFilter) &&
        (!query ||
          normalizeSearch(
            `${studentCode(order)} ${order.studentName} ${order.productName}`,
          ).includes(query)),
    );
  }, [historyFilter, historyQuery, lists.history]);

  const stepOrders = step === "history" ? NO_ORDERS : lists[step];
  // A selection belongs to the step on screen: orders that moved on, were
  // refunded or disappeared after a refresh leave it.
  useEffect(() => {
    setSelectedIds((current) => {
      const valid = new Set(stepOrders.map((order) => order.id));
      const next = new Set(Array.from(current).filter((id) => valid.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [stepOrders]);

  useEffect(() => {
    const container = stepsRef.current;
    const active = container?.querySelector<HTMLElement>(
      '[aria-pressed="true"]',
    );
    if (!container || !active) return;
    const box = container.getBoundingClientRect();
    const target = active.getBoundingClientRect();
    if (target.left < box.left) container.scrollLeft -= box.left - target.left;
    else if (target.right > box.right)
      container.scrollLeft += target.right - box.right;
  }, [step]);

  const selectableOrders = stepOrders.filter(canAct);
  const selectedOrders = selectableOrders.filter((order) =>
    selectedIds.has(order.id),
  );
  const selectedCount = selectedOrders.length;
  const allSelected =
    selectedCount > 0 && selectedCount === selectableOrders.length;
  // Without a selection the top buttons handle the whole step.
  const bulkOrders = selectedCount ? selectedOrders : selectableOrders;
  const bulkScope = selectedCount && !allSelected ? "선택" : "전체";
  const bulkLabel = (action: string) =>
    bulkOrders.length
      ? `${bulkScope} ${bulkOrders.length}건 ${action}`
      : `전체 ${action}`;
  useEffect(() => {
    if (selectAllRef.current)
      selectAllRef.current.indeterminate = selectedCount > 0 && !allSelected;
  }, [allSelected, selectedCount, step]);
  const toggleSelected = (list: PointOrder[]) =>
    setSelectedIds((current) => {
      const next = new Set(current);
      const remove = list.every((order) => next.has(order.id));
      list.forEach((order) =>
        remove ? next.delete(order.id) : next.add(order.id),
      );
      return next;
    });

  const run = async (
    items: PointOrderReviewItem[],
    label: string,
  ): Promise<PointOrderBatchReviewOutcome | null> => {
    if (!canManage || busyRef.current || !items.length) return null;
    busyRef.current = true;
    setBusy({
      label,
      done: 0,
      total: items.length,
      ids: new Set(items.map((item) => item.orderId)),
    });
    try {
      return await onReviewOrders(items, (done, total) =>
        setBusy((current) => (current ? { ...current, done, total } : current)),
      );
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };
  const toItems = (
    list: PointOrder[],
    nextStatus: PointOrderStatus,
    memo = "",
  ): PointOrderReviewItem[] =>
    list
      .filter(canAct)
      .map((order) => ({ orderId: order.id, nextStatus, memo }));

  const approve = (list: PointOrder[]) =>
    run(toItems(list, "approved"), "승인");
  const approveMany = async (list: PointOrder[]) => {
    const targets = list.filter(canAct);
    if (!targets.length || busyRef.current) return;
    if (targets.length > 1) {
      const accepted = await confirm({
        title: `${targets.length}건을 승인할까요?`,
        message: <OrderList orders={targets} />,
        confirmLabel: "승인",
        tone: "info",
      });
      if (!accepted) return;
    }
    await approve(targets);
  };
  /** New orders handed over on the spot: approve all, then deliver them. */
  const approveAndFulfill = async (list: PointOrder[]) => {
    const targets = list.filter(canAct);
    if (!targets.length || busyRef.current) return;
    const accepted = await confirm({
      title:
        targets.length > 1
          ? `${targets.length}건을 승인하고 전달 완료할까요?`
          : "승인하고 전달 완료할까요?",
      message: (
        <>
          <OrderList orders={targets} />
          <p>전달 완료 후에는 취소·환불할 수 없습니다.</p>
        </>
      ),
      confirmLabel: "승인·전달 완료",
      tone: "info",
    });
    if (!accepted) return;
    const approved = await approve(targets);
    // Stopped part way: approved orders wait in 상품 준비 for the teacher.
    if (!approved || approved.failed) return;
    const approvedIds = new Set(
      approved.succeeded.map((result) => result.orderId),
    );
    await run(
      toItems(
        targets.filter((order) => approvedIds.has(order.id)),
        "fulfilled",
      ),
      "전달 완료",
    );
  };
  const reject = async (order: PointOrder) => {
    if (!canAct(order) || busyRef.current) return;
    const reason = await prompt({
      title: "주문을 거절할까요?",
      message: (
        <>
          <strong>{describeOrder(order)}</strong>
          <br />
          {formatWisAmount(order.priceSnapshot)}가 환불되고 재고가 돌아갑니다.
        </>
      ),
      inputLabel: "거절 사유 (학생에게 표시)",
      maxLength: 200,
      required: true,
      requiredMessage: "거절 사유를 입력해 주세요.",
      confirmLabel: "거절·환불",
      tone: "danger",
    });
    if (reason === null) return;
    await run(toItems([order], "rejected", reason.trim()), "거절");
  };
  const markReady = (list: PointOrder[]) =>
    run(toItems(list, "ready", pickupNote.trim()), "준비 완료");
  const markManyReady = async (list: PointOrder[]) => {
    const targets = list.filter(canAct);
    if (!targets.length || busyRef.current) return;
    if (targets.length > 1) {
      const accepted = await confirm({
        title: `${targets.length}건을 준비 완료로 바꿀까요?`,
        message: <OrderList orders={targets} />,
        confirmLabel: "준비 완료",
        tone: "info",
      });
      if (!accepted) return;
    }
    await markReady(targets);
  };
  const fulfill = async (list: PointOrder[]) => {
    const targets = list.filter(canAct);
    if (!targets.length || busyRef.current) return;
    const accepted = await confirm({
      title:
        targets.length > 1
          ? `${targets.length}건을 전달 완료할까요?`
          : "전달 완료할까요?",
      message: (
        <>
          <OrderList orders={targets} />
          <p>전달 완료 후에는 취소·환불할 수 없습니다.</p>
        </>
      ),
      confirmLabel: "전달 완료",
      tone: "info",
    });
    if (!accepted) return;
    await run(toItems(targets, "fulfilled"), "전달 완료");
  };
  const cancel = async (order: PointOrder) => {
    if (!canAct(order) || busyRef.current) return;
    const reason = await prompt({
      title: "주문을 취소하고 환불할까요?",
      message: (
        <>
          <strong>{describeOrder(order)}</strong>
          <br />
          {formatWisAmount(order.priceSnapshot)}가 환불되고 재고가 돌아갑니다.
        </>
      ),
      inputLabel: "취소 사유 (학생에게 표시, 선택)",
      maxLength: 200,
      confirmLabel: "취소·환불",
      cancelLabel: "닫기",
      tone: "danger",
    });
    if (reason === null) return;
    await run(toItems([order], "cancelled", reason.trim()), "취소");
  };

  const rowBusy = (order: PointOrder) => Boolean(busy?.ids.has(order.id));
  const actionDisabled = (order: PointOrder) => !canAct(order) || isBusy;
  const progressText = busy
    ? busy.done >= busy.total
      ? "목록 갱신 중"
      : busy.total > 1
        ? `${busy.label} ${busy.done + 1}/${busy.total} 처리 중`
        : `${busy.label} 처리 중`
    : "";
  const nextWorkStep = WORK_STEPS.find(
    (item) => item.key !== step && counts[item.key] > 0,
  );
  const emptyState = (message: string) => (
    <div className="teacher-wis-orders__empty ws-surface">
      <p>{message}</p>
      {nextWorkStep && (
        <button
          type="button"
          className="teacher-wis-shop__button"
          onClick={() => setStep(nextWorkStep.key)}
        >
          {nextWorkStep.label} {counts[nextWorkStep.key]}건 보기
        </button>
      )}
    </div>
  );
  const hiddenLabel = (order: PointOrder) => (
    <span className="sr-only"> {describeOrder(order)}</span>
  );

  const selectAll = (
    <label className="teacher-wis-orders__check-all">
      <input
        ref={selectAllRef}
        type="checkbox"
        checked={allSelected}
        disabled={!selectableOrders.length || isBusy}
        onChange={() =>
          setSelectedIds(
            allSelected
              ? new Set()
              : new Set(selectableOrders.map((order) => order.id)),
          )
        }
      />
      <span>전체 선택</span>
    </label>
  );
  const selectBox = (list: PointOrder[], label: string) => (
    <label className="teacher-wis-orders__check">
      <input
        type="checkbox"
        checked={list.every((order) => selectedIds.has(order.id))}
        disabled={!list.some(canAct) || isBusy}
        onChange={() => toggleSelected(list.filter(canAct))}
      />
      <span className="sr-only">{label} 선택</span>
    </label>
  );
  const bulkButton = (
    action: string,
    onClick: (list: PointOrder[]) => Promise<void>,
    primary = false,
  ) => (
    <button
      type="button"
      className={`teacher-wis-shop__button${primary ? " is-primary" : ""}`}
      disabled={!bulkOrders.length || isBusy}
      onClick={() => void onClick(bulkOrders)}
    >
      {bulkLabel(action)}
    </button>
  );

  const renderRequested = () =>
    lists.requested.length ? (
      <>
        <div className="teacher-wis-orders__panel-bar is-sticky">
          {selectAll}
          <div className="teacher-wis-orders__bulk">
            {bulkButton("바로 전달", approveAndFulfill)}
            {bulkButton("승인", approveMany, true)}
          </div>
        </div>
        <div className="teacher-wis-orders__list ws-surface">
          {isBusy && <LoadingOverlay />}
          <div
            className="teacher-wis-orders__columns is-requested"
            aria-hidden="true"
          >
            <span />
            <WisStudentHeadCells />
            <span>상품</span>
            <span>금액</span>
            <span>주문 시각</span>
            <span />
          </div>
          <ul>
            {lists.requested.map((order) => (
              <li
                key={order.id}
                className={`teacher-wis-orders__row is-requested${selectedIds.has(order.id) ? " is-selected" : ""}${rowBusy(order) ? " is-busy" : ""}`}
                aria-busy={rowBusy(order)}
              >
                {selectBox([order], describeOrder(order))}
                <WisStudentCells
                  student={order}
                  className="teacher-wis-orders__student"
                />
                <OrderInfo
                  order={order}
                  label="주문 시각"
                  value={order.requestedAt}
                />
                <span className="teacher-wis-orders__product">
                  <span className="teacher-wis-orders__product-name">
                    <strong>{order.productName}</strong>
                    <span className="teacher-wis-orders__qty">
                      × {quantityOf(order)}
                    </span>
                  </span>
                  <OrderNote order={order} />
                </span>
                <strong className="teacher-wis-orders__amount">
                  {formatWisAmount(order.priceSnapshot)}
                </strong>
                <OrderTime value={order.requestedAt} />
                <span className="teacher-wis-orders__actions">
                  <button
                    type="button"
                    className="teacher-wis-shop__button is-primary"
                    disabled={actionDisabled(order)}
                    onClick={() => void approve([order])}
                  >
                    승인{hiddenLabel(order)}
                  </button>
                  <button
                    type="button"
                    className="teacher-wis-shop__button is-danger-fill"
                    disabled={actionDisabled(order)}
                    onClick={() => void reject(order)}
                  >
                    거절{hiddenLabel(order)}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </>
    ) : (
      emptyState("새 주문이 없습니다.")
    );

  const renderApproved = () =>
    pickGroups.length ? (
      <>
        <div className="teacher-wis-orders__panel-bar is-sticky is-approved">
          {selectAll}
          <label className="teacher-wis-orders__pickup">
            <span>수령 안내</span>
            <input
              type="text"
              value={pickupNote}
              maxLength={200}
              placeholder="예: 점심시간 역사실"
              disabled={!canManage || isBusy}
              onChange={(event) => setPickupNote(event.target.value)}
            />
          </label>
          <div className="teacher-wis-orders__bulk">
            {bulkButton("바로 전달", fulfill)}
            {bulkButton("준비 완료", markManyReady, true)}
          </div>
        </div>
        <div className="teacher-wis-orders__groups">
          {pickGroups.map((group) => {
            const many = group.orders.length > 1;
            const groupDisabled = !group.orders.some(canAct) || isBusy;
            return (
              <section
                key={group.key}
                className="teacher-wis-orders__group ws-surface"
                aria-label={`${group.productName} ${group.quantity}개`}
              >
                <div className="teacher-wis-orders__group-head">
                  <h3>
                    {group.productName}
                    <span className="teacher-wis-orders__qty">
                      × {group.quantity}
                    </span>
                  </h3>
                  {many && (
                    <span className="teacher-wis-orders__group-meta">
                      {group.orders.length}건
                    </span>
                  )}
                  <div className="teacher-wis-orders__group-actions">
                    <button
                      type="button"
                      className="teacher-wis-shop__button"
                      disabled={groupDisabled}
                      onClick={() => void fulfill(group.orders)}
                    >
                      {many
                        ? `${group.orders.length}건 바로 전달`
                        : "바로 전달 완료"}
                    </button>
                    <button
                      type="button"
                      className="teacher-wis-shop__button is-primary"
                      disabled={groupDisabled}
                      onClick={() => void markReady(group.orders)}
                    >
                      {many
                        ? `${group.orders.length}건 준비 완료`
                        : "준비 완료"}
                    </button>
                  </div>
                </div>
                <div
                  className="teacher-wis-orders__columns is-approved"
                  aria-hidden="true"
                >
                  <span />
                  <WisStudentHeadCells />
                  <span>수량</span>
                  <span>메모</span>
                  <span />
                </div>
                <ul>
                  {group.orders.map((order) => (
                    <li
                      key={order.id}
                      className={`teacher-wis-orders__row is-approved${selectedIds.has(order.id) ? " is-selected" : ""}${rowBusy(order) ? " is-busy" : ""}`}
                      aria-busy={rowBusy(order)}
                    >
                      {selectBox([order], describeOrder(order))}
                      <WisStudentCells
                        student={order}
                        className="teacher-wis-orders__student"
                      />
                      <span className="teacher-wis-orders__qty-cell">
                        × {quantityOf(order)}
                      </span>
                      <span className="teacher-wis-orders__detail">
                        <OrderNote order={order} />
                      </span>
                      <span className="teacher-wis-orders__actions">
                        <button
                          type="button"
                          className="teacher-wis-shop__button is-danger"
                          disabled={actionDisabled(order)}
                          onClick={() => void cancel(order)}
                        >
                          취소{hiddenLabel(order)}
                        </button>
                        {many && (
                          <>
                            <button
                              type="button"
                              className="teacher-wis-shop__button"
                              disabled={actionDisabled(order)}
                              onClick={() => void fulfill([order])}
                            >
                              바로 전달{hiddenLabel(order)}
                            </button>
                            <button
                              type="button"
                              className="teacher-wis-shop__button"
                              disabled={actionDisabled(order)}
                              onClick={() => void markReady([order])}
                            >
                              준비 완료{hiddenLabel(order)}
                            </button>
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </>
    ) : (
      emptyState("준비할 상품이 없습니다.")
    );

  const renderReady = () =>
    handoffGroups.length ? (
      <>
        <div className="teacher-wis-orders__panel-bar is-sticky">
          {selectAll}
          <div className="teacher-wis-orders__bulk">
            {bulkButton("전달 완료", fulfill, true)}
          </div>
        </div>
        <div className="teacher-wis-orders__groups">
          {handoffGroups.map((group) => {
            const students = Array.from(group.students.values());
            const itemCount = group.orders.reduce(
              (sum, order) => sum + quantityOf(order),
              0,
            );
            return (
              <section
                key={group.key || "unknown"}
                className="teacher-wis-orders__group ws-surface"
                aria-label={group.label}
              >
                <div className="teacher-wis-orders__group-head">
                  <h3>{group.label}</h3>
                  <span className="teacher-wis-orders__group-meta">
                    {students.length}명 · {itemCount}개
                  </span>
                  {students.length > 1 && (
                    <div className="teacher-wis-orders__group-actions">
                      <button
                        type="button"
                        className="teacher-wis-shop__button is-primary"
                        disabled={!group.orders.some(canAct) || isBusy}
                        onClick={() => void fulfill(group.orders)}
                      >
                        반 전체 전달 완료
                      </button>
                    </div>
                  )}
                </div>
                <div
                  className="teacher-wis-orders__columns is-ready"
                  aria-hidden="true"
                >
                  <span />
                  <WisStudentHeadCells />
                  <span>상품</span>
                  <span />
                </div>
                <ul>
                  {students.map((studentOrders) => {
                    const first = studentOrders[0];
                    const busyRow = studentOrders.some(rowBusy);
                    return (
                      <li
                        key={first.uid || first.id}
                        className={`teacher-wis-orders__row is-ready${studentOrders.every((order) => selectedIds.has(order.id)) ? " is-selected" : ""}${busyRow ? " is-busy" : ""}`}
                        aria-busy={busyRow}
                      >
                        {selectBox(
                          studentOrders,
                          `${studentCode(first)} ${studentName(first)}`,
                        )}
                        <WisStudentCells
                          student={first}
                          className="teacher-wis-orders__student"
                        />
                        <ul className="teacher-wis-orders__items">
                          {studentOrders.map((order) => (
                            <li key={order.id}>
                              <span className="teacher-wis-orders__product-name">
                                <strong>{order.productName}</strong>
                                <span className="teacher-wis-orders__qty">
                                  × {quantityOf(order)}
                                </span>
                              </span>
                              <OrderNote order={order} />
                              <button
                                type="button"
                                className="teacher-wis-shop__button is-danger"
                                disabled={actionDisabled(order)}
                                onClick={() => void cancel(order)}
                              >
                                취소{hiddenLabel(order)}
                              </button>
                            </li>
                          ))}
                        </ul>
                        <span className="teacher-wis-orders__actions">
                          <button
                            type="button"
                            className={`teacher-wis-shop__button${students.length > 1 ? "" : " is-primary"}`}
                            disabled={!studentOrders.some(canAct) || isBusy}
                            onClick={() => void fulfill(studentOrders)}
                          >
                            전달 완료
                            <span className="sr-only">
                              {" "}
                              {studentCode(first)} {studentName(first)}
                            </span>
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </>
    ) : (
      emptyState("전달할 상품이 없습니다.")
    );

  const renderHistory = () => (
    <>
      <div className="teacher-wis-orders__panel-bar">
        <div
          className="teacher-wis-orders__chips"
          role="group"
          aria-label="처리 결과"
        >
          {HISTORY_FILTERS.map((filter) => (
            <button
              key={filter.key}
              type="button"
              className="teacher-wis-orders__chip"
              aria-pressed={historyFilter === filter.key}
              onClick={() => {
                setHistoryFilter(filter.key);
                setHistoryLimit(HISTORY_PAGE_SIZE);
              }}
            >
              {filter.label}
              <span>
                {filter.key === "all"
                  ? lists.history.length
                  : lists.history.filter((order) => order.status === filter.key)
                      .length}
              </span>
            </button>
          ))}
        </div>
        <label className="teacher-wis-shop__search teacher-wis-orders__search">
          <i className="fas fa-search" aria-hidden="true" />
          <span className="sr-only">학생 또는 상품 검색</span>
          <input
            type="search"
            value={historyQuery}
            onChange={(event) => {
              setHistoryQuery(event.target.value);
              setHistoryLimit(HISTORY_PAGE_SIZE);
            }}
            placeholder="학생·상품 검색"
          />
        </label>
      </div>
      {historyRows.length ? (
        <div className="teacher-wis-orders__list ws-surface">
          <div
            className="teacher-wis-orders__columns is-history"
            aria-hidden="true"
          >
            <WisStudentHeadCells />
            <span>상품</span>
            <span>금액</span>
            <span>결과</span>
            <span>처리 시각</span>
          </div>
          <ul>
            {historyRows.slice(0, historyLimit).map((order) => {
              const result = HISTORY_RESULT[order.status];
              const refunded =
                order.status === "rejected" || order.status === "cancelled";
              const handledAt =
                order.fulfilledAt ||
                order.cancelledAt ||
                order.reviewedAt ||
                order.requestedAt;
              return (
                <li
                  key={order.id}
                  className="teacher-wis-orders__row is-history"
                >
                  <WisStudentCells
                    student={order}
                    className="teacher-wis-orders__student"
                  />
                  <span className="teacher-wis-orders__product">
                    <span className="teacher-wis-orders__product-name">
                      <strong>{order.productName}</strong>
                      <span className="teacher-wis-orders__qty">
                        × {quantityOf(order)}
                      </span>
                    </span>
                    <OrderNote order={order} />
                    {refunded && order.reviewReason && (
                      <small className="teacher-wis-orders__memo">
                        <span>사유</span>
                        {order.reviewReason}
                      </small>
                    )}
                  </span>
                  <strong className="teacher-wis-orders__amount">
                    {formatWisAmount(order.priceSnapshot)}
                  </strong>
                  <span className="teacher-wis-orders__result">
                    <span
                      className={`teacher-wis-shop__badge ${result?.tone || ""}`}
                    >
                      {result?.label || order.status}
                    </span>
                  </span>
                  <OrderTime value={handledAt} />
                  <OrderInfo
                    order={order}
                    label="처리 시각"
                    value={handledAt}
                  />
                </li>
              );
            })}
          </ul>
          {historyRows.length > historyLimit && (
            <div className="teacher-wis-orders__more">
              <button
                type="button"
                className="teacher-wis-shop__button"
                onClick={() =>
                  setHistoryLimit((current) => current + HISTORY_PAGE_SIZE)
                }
              >
                더 보기 ({historyRows.length - historyLimit}건)
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="teacher-wis-orders__empty ws-surface">
          <p>
            {lists.history.length
              ? "조건에 맞는 주문이 없습니다."
              : "완료·취소된 주문이 없습니다."}
          </p>
        </div>
      )}
    </>
  );

  return (
    <section
      className="teacher-wis-shop teacher-wis-orders"
      aria-label="구매 요청 관리"
    >
      <div className="teacher-wis-orders__bar">
        <div
          ref={stepsRef}
          className="teacher-wis-orders__steps"
          role="group"
          aria-label="주문 처리 단계"
        >
          {WORK_STEPS.map((item, index) => (
            <React.Fragment key={item.key}>
              {index > 0 && <StepChevron />}
              <button
                type="button"
                className={`teacher-wis-orders__step${counts[item.key] ? " has-work" : ""}`}
                aria-pressed={step === item.key}
                aria-controls="wis-orders-panel"
                onClick={() => setStep(item.key)}
              >
                <span
                  className="teacher-wis-orders__step-number"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                {item.label}
                <span className="teacher-wis-orders__step-count">
                  {counts[item.key]}
                  <span className="sr-only">건</span>
                </span>
              </button>
            </React.Fragment>
          ))}
          <span
            className="teacher-wis-orders__step-divider"
            aria-hidden="true"
          />
          <button
            type="button"
            className="teacher-wis-orders__step is-history"
            aria-pressed={step === "history"}
            aria-controls="wis-orders-panel"
            onClick={() => setStep("history")}
          >
            완료·취소 내역
            <span className="teacher-wis-orders__step-count">
              {counts.history}
              <span className="sr-only">건</span>
            </span>
          </button>
        </div>
        <div className="teacher-wis-orders__bar-end">
          <span
            className="teacher-wis-orders__progress"
            role="status"
            aria-live="polite"
          >
            {progressText}
          </span>
          {!canManage && (
            <span className="teacher-wis-shop__badge">조회 전용</span>
          )}
          <InfoHelp
            label="주문 처리 단계"
            sections={[
              {
                rows: [
                  {
                    label: "한 번에 처리",
                    content:
                      "맨 위 버튼은 고른 주문만, 고른 주문이 없으면 그 단계 전체를 처리합니다.",
                  },
                  {
                    label: "새 주문",
                    content:
                      "승인하면 상품 준비로 넘어갑니다. 바로 전달은 승인과 전달 완료를 한 번에 합니다. 거절하면 위스와 재고가 돌아갑니다.",
                  },
                  {
                    label: "상품 준비",
                    content:
                      "상품별로 모아 준비합니다. 준비 완료하면 학생 주문 내역에 수령 안내가 선생님 메모로 표시됩니다.",
                  },
                  {
                    label: "전달",
                    content:
                      "학생에게 건넨 뒤 전달 완료로 처리합니다. 전달 완료 후에는 취소할 수 없습니다.",
                  },
                  {
                    label: "경매 낙찰",
                    content:
                      "경매로 낙찰된 주문은 승인된 상태로 상품 준비에 들어옵니다.",
                  },
                  {
                    label: "취소",
                    content:
                      "전달 전까지는 승인한 주문도 취소할 수 있으며 위스와 재고가 돌아갑니다.",
                  },
                ],
              },
            ]}
          />
          {onRefresh && (
            <RefreshButton
              onClick={onRefresh}
              disabled={isBusy}
              label="주문 내역 새로고침"
            />
          )}
        </div>
      </div>
      <div
        id="wis-orders-panel"
        className="teacher-wis-orders__panel"
        role="region"
        aria-label={STEP_LABELS[step]}
      >
        {step === "requested" && renderRequested()}
        {step === "approved" && renderApproved()}
        {step === "ready" && renderReady()}
        {step === "history" && renderHistory()}
      </div>
    </section>
  );
};

export default PointRequestsTab;
