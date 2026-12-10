import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAppDialog } from "../../../../components/common/AppDialogProvider";
import { useAppToast } from "../../../../components/common/AppToastProvider";
import InfoHelp from "../../../../components/common/InfoHelp";
import RefreshButton from "../../../../components/common/RefreshButton";
import { formatWisAmount } from "../../../../lib/pointFormatters";
import { listPointProducts } from "../../../../lib/points";
import {
  cancelWisAuction,
  closeWisAuctionNow,
  listWisAuctionBidders,
  listWisReservations,
  newWisRequestId,
  openWisAuction,
  resolveWisReservations,
  startWisAuction,
  subscribeSemesterWisAuctions,
  updateWisAuction,
  wisAuctionErrorMessage,
  wisAuctionPhase,
  wisMinimumBid,
  wisSemesterIdOf,
  type WisAuction,
  type WisAuctionBidderRow,
  type WisReservationRow,
} from "../../../../lib/wisAuction";
import type { PointProduct, SystemConfig } from "../../../../types";
import "./TeacherWisShop.css";
import "./TeacherWisAuction.css";

type ScopeConfig = Pick<SystemConfig, "year" | "semester"> | null | undefined;

interface Props {
  config: ScopeConfig;
  canManage: boolean;
}

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
// 서버와 같은 한도: 경매 수량·예약 판매 확정은 한 번에 10개, 예약은 5명까지.
const MAX_QUANTITY = 10;
const RESERVATION_LIMIT = 5;
const RESERVED = /\[예약\]/;
const isReserved = (product: PointProduct) =>
  RESERVED.test(product.name) || RESERVED.test(product.description || "");
const pad = (value: number) => String(value).padStart(2, "0");
const toLocalInput = (ms: number) => {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const fromLocalInput = (value: string) => {
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
};
const atClock = (base: number, daysAhead: number, hour: number, minute = 0) => {
  const date = new Date(base);
  date.setDate(date.getDate() + daysAhead);
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
};
const formatClock = (ms: number) =>
  ms
    ? new Intl.DateTimeFormat("ko-KR", {
        month: "numeric",
        day: "numeric",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(ms)
    : "-";
const formatShort = (ms: number) => {
  if (!ms) return "-";
  const date = new Date(ms);
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const formatLeft = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days}일 ${hours}시간`;
  if (hours > 0) return `${hours}시간 ${minutes}분`;
  return `${minutes}분 ${pad(total % 60)}초`;
};
const suggestedStart = (price: number) =>
  Math.max(10, Math.floor((price * 0.5) / 10) * 10);
const BIDDER_STATUS: Record<string, string> = {
  JOINED: "참여",
  LEADING: "낙찰권",
  OUTBID: "밀림",
  WON: "낙찰",
  REFUNDED: "환불",
};
// 경매 시작 마감 칩: 분 단위는 '지금 시작'을 누른 순간부터 센다.
const START_PRESETS: { key: string; label: string; minutes?: number }[] = [
  { key: "10", label: "10분", minutes: 10 },
  { key: "30", label: "30분", minutes: 30 },
  { key: "60", label: "1시간", minutes: 60 },
  { key: "tomorrow", label: "내일 16:30" },
];
const presetEnd = (key: string) => {
  const preset = START_PRESETS.find((item) => item.key === key);
  return preset?.minutes
    ? Date.now() + preset.minutes * MINUTE
    : atClock(Date.now(), 1, 16, 30);
};
const endProblem = (endAtMs: number) =>
  !endAtMs
    ? "마감 시각을 정해 주세요."
    : endAtMs - Date.now() < 5 * MINUTE
      ? "마감은 지금부터 5분 이후로 정해 주세요."
      : endAtMs - Date.now() > 14 * DAY
        ? "경매 기간은 14일까지입니다."
        : "";

const useDocumentVisible = () => {
  const [visible, setVisible] = useState(
    () => typeof document === "undefined" || !document.hidden,
  );
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
};

type FormState = {
  productId: string;
  startPrice: string;
  quantity: string;
  stopSale: boolean;
  note: string;
};

type StartDraft = {
  auctionId: string;
  startPrice: string;
  endAt: string;
  /** START_PRESETS 키. 마감 시각을 직접 고치면 비운다. */
  preset: string;
};

type ReservationGroup = {
  inventoryId: string;
  productId: string;
  productName: string;
  rows: WisReservationRow[];
};

const Thumb = ({ src }: { src?: string }) => (
  <div className="teacher-wis-auction__thumb">
    {src ? (
      <img src={src} alt="" loading="lazy" />
    ) : (
      <i className="fas fa-gift" aria-hidden="true" />
    )}
  </div>
);

export default function WisAuctionManagementTab({ config, canManage }: Props) {
  const semesterId = wisSemesterIdOf(config);
  const visible = useDocumentVisible();
  const { confirm, prompt } = useAppDialog();
  const { showToast } = useAppToast();
  const [products, setProducts] = useState<PointProduct[] | null>(null);
  const [productError, setProductError] = useState("");
  const [auctions, setAuctions] = useState<WisAuction[] | null>(null);
  const [auctionError, setAuctionError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [form, setForm] = useState<FormState>(() => ({
    productId: "",
    startPrice: "",
    quantity: "1",
    stopSale: true,
    note: "",
  }));
  const [creating, setCreating] = useState(false);
  const openRequest = useRef<{ signature: string; requestId: string } | null>(
    null,
  );
  const [busyId, setBusyId] = useState("");
  const [editing, setEditing] = useState<{
    auctionId: string;
    startAt: string;
    endAt: string;
    startPrice: string;
  } | null>(null);
  const [starting, setStarting] = useState<StartDraft | null>(null);
  const [bidders, setBidders] = useState<{
    auctionId: string;
    rows: WisAuctionBidderRow[] | null;
  } | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [reservations, setReservations] = useState<WisReservationRow[] | null>(
    null,
  );
  const [reservationError, setReservationError] = useState("");
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [reservationBusy, setReservationBusy] = useState("");
  const reservationTicket = useRef(0);

  const loadProducts = async () => {
    setProductError("");
    try {
      setProducts(await listPointProducts(config, false));
    } catch (error) {
      console.error("wis auction products failed", error);
      setProductError("상품 목록을 불러오지 못했습니다.");
    }
  };
  useEffect(() => {
    void loadProducts();
    // 학기가 바뀌면 상품을 다시 읽는다.
  }, [semesterId]);

  const loadReservations = async () => {
    const ticket = ++reservationTicket.current;
    setReservationError("");
    try {
      const result = await listWisReservations(config);
      if (ticket !== reservationTicket.current) return;
      const rows = result.reservations || [];
      const ids = new Set(rows.map((row) => row.reservationId));
      setReservations(rows);
      setPicked((current) => new Set([...current].filter((id) => ids.has(id))));
    } catch (error) {
      if (ticket !== reservationTicket.current) return;
      console.error("wis reservations failed", error);
      setReservationError(
        wisAuctionErrorMessage(error, "예약을 불러오지 못했습니다."),
      );
    }
  };
  useEffect(() => {
    setReservations(null);
    setPicked(new Set());
    // 예약 목록은 관리 권한(point_manage)이 있어야 서버가 내준다.
    if (canManage) void loadReservations();
    // 학기가 바뀌면 예약을 다시 읽는다.
  }, [semesterId, canManage]);

  useEffect(() => {
    if (!visible || !semesterId) return;
    setAuctionError("");
    return subscribeSemesterWisAuctions(semesterId, setAuctions, (error) => {
      console.error("wis auction subscription failed", error);
      setAuctionError("경매 정보를 불러오지 못했습니다. 새로고침해 주세요.");
    });
  }, [visible, semesterId]);

  // 남은 시간은 진행 중(ACTIVE) 경매만 센다. 모집 중에는 시각이 없다.
  const hasLive = Boolean(
    auctions?.some((auction) => auction.status === "ACTIVE"),
  );
  useEffect(() => {
    if (!hasLive || !visible) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasLive, visible]);

  const openAuctions = useMemo(
    () =>
      (auctions || []).filter(
        (auction) =>
          auction.status === "ACTIVE" || auction.status === "RECRUITING",
      ),
    [auctions],
  );
  const openStatusByProduct = useMemo(
    () =>
      new Map(
        openAuctions.map((auction) => [auction.productId, auction.status]),
      ),
    [openAuctions],
  );
  const candidates = useMemo(() => {
    const list = (products || []).filter(
      (product) => product.inventoryId && !product.readOnly,
    );
    return {
      reserved: list.filter(isReserved),
      others: list.filter((product) => !isReserved(product)),
    };
  }, [products]);
  const selected =
    (products || []).find((product) => product.id === form.productId) || null;
  const available = Math.max(0, Number(selected?.availableStock ?? 0));
  const maxQuantity = Math.min(MAX_QUANTITY, available);

  const recruiting = useMemo(
    () =>
      (auctions || [])
        .filter((auction) => auction.status === "RECRUITING")
        .sort((a, b) => a.productName.localeCompare(b.productName, "ko")),
    [auctions],
  );
  const active = useMemo(
    () =>
      (auctions || [])
        .filter((auction) => auction.status === "ACTIVE")
        .sort((a, b) => a.endAtMs - b.endAtMs),
    [auctions],
  );
  const done = useMemo(
    () =>
      (auctions || [])
        .filter(
          (auction) =>
            auction.status === "SETTLED" || auction.status === "CANCELLED",
        )
        .sort(
          (a, b) => (b.settledAtMs || b.endAtMs) - (a.settledAtMs || a.endAtMs),
        ),
    [auctions],
  );

  // 모집·경매가 열린 상품의 예약은 서버가 이미 돌려줬다: 늦게 읽은 행은 감춘다.
  const reservationGroups = useMemo(() => {
    const openInventory = new Set(
      openAuctions.map((auction) => auction.inventoryId),
    );
    const groups = new Map<string, ReservationGroup>();
    (reservations || []).forEach((row) => {
      if (openInventory.has(row.inventoryId)) return;
      const group = groups.get(row.inventoryId);
      if (group) group.rows.push(row);
      else
        groups.set(row.inventoryId, {
          inventoryId: row.inventoryId,
          productId: row.productId,
          productName: row.productName || "상품",
          rows: [row],
        });
    });
    return [...groups.values()];
  }, [reservations, openAuctions]);
  const reservationTotal = reservationGroups.reduce(
    (sum, group) => sum + group.rows.length,
    0,
  );
  const productFor = (inventoryId: string, productId: string) =>
    (products || []).find((product) => product.inventoryId === inventoryId) ||
    (products || []).find((product) => product.id === productId) ||
    null;
  const selectedReservations = selected?.inventoryId
    ? reservationGroups.find(
        (group) => group.inventoryId === selected.inventoryId,
      )?.rows.length
    : undefined;

  const chooseProduct = (productId: string) => {
    const product = (products || []).find((item) => item.id === productId);
    setForm((current) => ({
      ...current,
      productId,
      startPrice: product
        ? String(
            isReserved(product)
              ? Math.max(10, product.price)
              : suggestedStart(product.price),
          )
        : "",
      quantity: "1",
    }));
  };

  /** 모집 열기(폼·예약의 '경매로 넘기기' 공용). 같은 입력의 재시도는 같은 요청 번호를 쓴다. */
  const openRecruit = async (input: {
    inventoryId: string;
    productName: string;
    startPrice: number;
    quantity: number;
    stopSale: boolean;
    note: string;
  }) => {
    const signature = JSON.stringify([
      input.inventoryId,
      input.startPrice,
      input.quantity,
      input.stopSale,
      input.note,
    ]);
    if (openRequest.current?.signature !== signature)
      openRequest.current = { signature, requestId: newWisRequestId() };
    const requestId = openRequest.current.requestId;
    setCreating(true);
    try {
      const result = await openWisAuction(config, {
        requestId,
        inventoryId: input.inventoryId,
        startPrice: input.startPrice,
        quantity: input.quantity,
        stopSale: input.stopSale,
        note: input.note,
      });
      openRequest.current = null;
      showToast({
        tone: "success",
        title: "경매 모집을 열었습니다.",
        message: result.refunded
          ? `${input.productName} · 예약 보증금 ${result.refunded}건을 돌려줬습니다.`
          : input.productName,
      });
      void loadProducts();
      if (result.refunded) void loadReservations();
      return true;
    } catch (error) {
      const failure = error as { details?: { reason?: string } };
      if (failure?.details?.reason) openRequest.current = null;
      showToast({
        tone: "error",
        title: "경매 모집을 열지 못했습니다.",
        message: wisAuctionErrorMessage(error, "잠시 후 다시 시도해 주세요."),
      });
      return false;
    } finally {
      setCreating(false);
    }
  };

  const recruitNotice = (reservationCount: number | undefined) =>
    reservationCount === undefined
      ? "예약 보증금은 돌려주고, 예약자와 시작가 이상 보유 학생에게 참여 알림을 보냅니다."
      : reservationCount > 0
        ? `예약 ${reservationCount}명의 보증금을 돌려주고, 예약자와 시작가 이상 보유 학생에게 참여 알림을 보냅니다.`
        : "시작가 이상 보유 학생에게 참여 알림을 보냅니다.";

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManage || creating || !selected?.inventoryId) return;
    const startPrice = Math.floor(Number(form.startPrice));
    const quantity = Math.floor(Number(form.quantity));
    const problem =
      !Number.isFinite(startPrice) || startPrice < 10
        ? "시작가는 10위스 이상으로 정해 주세요."
        : !quantity || quantity < 1 || quantity > maxQuantity
          ? `수량은 1~${maxQuantity}개로 정해 주세요.`
          : "";
    if (problem) {
      showToast({
        tone: "warning",
        title: "경매 모집을 열 수 없습니다.",
        message: problem,
      });
      return;
    }
    const accepted = await confirm({
      title: "경매 모집을 열까요?",
      message: (
        <span>
          {selected.name} {quantity}개 · 시작가 {formatWisAmount(startPrice)}
          <br />
          {recruitNotice(
            reservations ? (selectedReservations ?? 0) : undefined,
          )}
          {form.stopSale && (
            <>
              <br />
              경매 동안 이 상품의 일반 구매를 막습니다.
            </>
          )}
        </span>
      ),
      confirmLabel: "모집 열기",
    });
    if (!accepted) return;
    const opened = await openRecruit({
      inventoryId: selected.inventoryId,
      productName: selected.name,
      startPrice,
      quantity,
      stopSale: form.stopSale,
      note: form.note.trim(),
    });
    if (opened)
      setForm((current) => ({
        ...current,
        productId: "",
        startPrice: "",
        quantity: "1",
        note: "",
      }));
  };

  const withBusy = async (
    auctionId: string,
    task: () => Promise<void>,
    failTitle: string,
  ) => {
    if (busyId) return;
    setBusyId(auctionId);
    try {
      await task();
    } catch (error) {
      showToast({
        tone: "error",
        title: failTitle,
        message: wisAuctionErrorMessage(error, "잠시 후 다시 시도해 주세요."),
      });
    } finally {
      setBusyId("");
    }
  };

  const saveEdit = (auction: WisAuction) =>
    withBusy(
      auction.id,
      async () => {
        if (!editing) return;
        const upcoming = wisAuctionPhase(auction, Date.now()) === "UPCOMING";
        const endAtMs = fromLocalInput(editing.endAt);
        const startPrice = Math.floor(Number(editing.startPrice));
        await updateWisAuction(config, {
          auctionId: auction.id,
          expectedRevision: auction.revision,
          endAtMs,
          ...(upcoming ? { startAtMs: fromLocalInput(editing.startAt) } : {}),
          ...(auction.bidCount === 0 && startPrice !== auction.startPrice
            ? { startPrice }
            : {}),
        });
        setEditing(null);
        showToast({
          tone: "success",
          title: "경매 시간을 바꿨습니다.",
          message: `${formatClock(endAtMs)} 마감`,
        });
      },
      "경매를 바꾸지 못했습니다.",
    );

  const toggleStart = (auction: WisAuction) =>
    setStarting((current) =>
      current?.auctionId === auction.id
        ? null
        : {
            auctionId: auction.id,
            startPrice: String(auction.startPrice),
            endAt: toLocalInput(presetEnd("30")),
            preset: "30",
          },
    );

  const startNow = async (auction: WisAuction) => {
    if (!starting || starting.auctionId !== auction.id || busyId) return;
    const draft = starting;
    const minutes = START_PRESETS.find(
      (item) => item.key === draft.preset,
    )?.minutes;
    const endFor = () =>
      minutes ? Date.now() + minutes * MINUTE : fromLocalInput(draft.endAt);
    const startPrice = Math.floor(Number(draft.startPrice));
    const problem =
      !Number.isFinite(startPrice) || startPrice < 10
        ? "시작가는 10위스 이상으로 정해 주세요."
        : endProblem(endFor());
    if (problem) {
      showToast({
        tone: "warning",
        title: "경매를 시작할 수 없습니다.",
        message: problem,
      });
      return;
    }
    const accepted = await confirm({
      title: "경매를 시작할까요?",
      message: (
        <span>
          {auction.productName} {auction.quantity}개 · 시작가{" "}
          {formatWisAmount(startPrice)}
          <br />
          지금 시작 · {formatClock(endFor())} 마감
          <br />
          {auction.participantCount > 0
            ? `참여 ${auction.participantCount}명에게 시작 알림을 보냅니다.`
            : "아직 참여한 학생이 없습니다."}
        </span>
      ),
      confirmLabel: "지금 시작",
    });
    if (!accepted) return;
    // 확인 창이 떠 있던 동안 흐른 시간을 반영해 마감을 다시 계산한다.
    const endAtMs = endFor();
    const late = endProblem(endAtMs);
    if (late) {
      showToast({
        tone: "warning",
        title: "경매를 시작할 수 없습니다.",
        message: late,
      });
      return;
    }
    await withBusy(
      auction.id,
      async () => {
        const result = await startWisAuction(config, {
          auctionId: auction.id,
          startPrice,
          endAtMs,
        });
        setStarting(null);
        showToast({
          tone: result.started === false ? "info" : "success",
          title:
            result.started === false
              ? "이미 시작된 경매입니다."
              : "경매를 시작했습니다.",
          message: `${auction.productName} · ${formatClock(result.endAt || endAtMs)} 마감`,
        });
      },
      "경매를 시작하지 못했습니다.",
    );
  };

  const closeNow = async (auction: WisAuction) => {
    const accepted = await confirm({
      title: "지금 마감할까요?",
      message:
        auction.standing.length > 0
          ? `지금 낙찰권 안의 ${auction.standing.length}명이 바로 낙찰됩니다.`
          : "입찰이 없어 유찰되고 재고는 판매 가능으로 돌아갑니다.",
      confirmLabel: "지금 마감",
      tone: "warning",
    });
    if (!accepted) return;
    await withBusy(
      auction.id,
      async () => {
        const result = await closeWisAuctionNow(config, auction.id);
        showToast({
          tone: "success",
          title: "경매를 마감했습니다.",
          message: result.winnerCount
            ? `낙찰 ${result.winnerCount}건이 구매 요청 관리 ② 상품 준비에 올라갔습니다.`
            : "유찰되었습니다.",
        });
        void loadProducts();
      },
      "경매를 마감하지 못했습니다.",
    );
  };

  const cancel = async (auction: WisAuction) => {
    const recruitingOnly = auction.status === "RECRUITING";
    const reason = await prompt({
      title: recruitingOnly ? "경매 모집을 취소할까요?" : "경매를 취소할까요?",
      message: recruitingOnly
        ? "경매를 취소하고 재고를 되돌립니다."
        : `입찰 보증금 ${auction.standing.length}건을 모두 돌려주고 재고를 되돌립니다.`,
      inputLabel: "취소 사유",
      placeholder: "예: 상품 상태 확인 필요",
      confirmLabel: recruitingOnly ? "모집 취소" : "경매 취소",
      tone: "danger",
      required: true,
      requiredMessage: "취소 사유를 입력해 주세요.",
      maxLength: 120,
    });
    if (reason === null) return;
    await withBusy(
      auction.id,
      async () => {
        const result = await cancelWisAuction(config, {
          auctionId: auction.id,
          expectedRevision: auction.revision,
          reason: reason.trim(),
        });
        if (starting?.auctionId === auction.id) setStarting(null);
        showToast({
          tone: "success",
          title: recruitingOnly
            ? "경매 모집을 취소했습니다."
            : "경매를 취소했습니다.",
          message: recruitingOnly
            ? auction.productName
            : `보증금 ${result.refunded}건을 돌려줬습니다.`,
        });
        void loadProducts();
      },
      recruitingOnly
        ? "경매 모집을 취소하지 못했습니다."
        : "경매를 취소하지 못했습니다.",
    );
  };

  const toggleBidders = async (auction: WisAuction) => {
    if (bidders?.auctionId === auction.id) {
      setBidders(null);
      return;
    }
    setBidders({ auctionId: auction.id, rows: null });
    try {
      const result = await listWisAuctionBidders(config, auction.id);
      setBidders((current) =>
        current?.auctionId === auction.id
          ? { auctionId: auction.id, rows: result.bidders }
          : current,
      );
    } catch (error) {
      setBidders(null);
      showToast({
        tone: "error",
        title:
          auction.status === "RECRUITING"
            ? "참여자를 불러오지 못했습니다."
            : "입찰자를 불러오지 못했습니다.",
        message: wisAuctionErrorMessage(error, "잠시 후 다시 시도해 주세요."),
      });
    }
  };

  // ── 예약 처리 ──
  const togglePick = (ids: string[], on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  const resolveGroup = async (
    group: ReservationGroup,
    confirmIds: string[],
    releaseRest: boolean,
    successTitle: string,
  ) => {
    setReservationBusy(group.inventoryId);
    try {
      const result = await resolveWisReservations(config, {
        inventoryId: group.inventoryId,
        confirmIds,
        releaseRest,
      });
      togglePick(
        group.rows.map((row) => row.reservationId),
        false,
      );
      showToast({
        tone: "success",
        title: successTitle,
        message: [
          group.productName,
          result.confirmed ? `확정 ${result.confirmed}명` : "",
          result.released ? `환불 ${result.released}명` : "",
          result.remaining ? `남은 예약 ${result.remaining}명` : "",
        ]
          .filter(Boolean)
          .join(" · "),
      });
    } catch (error) {
      showToast({
        tone: "error",
        title: "예약을 처리하지 못했습니다.",
        message: wisAuctionErrorMessage(error, "잠시 후 다시 시도해 주세요."),
      });
    } finally {
      setReservationBusy("");
      void loadReservations();
      if (confirmIds.length) void loadProducts();
    }
  };

  const confirmSale = async (group: ReservationGroup) => {
    if (reservationBusy || creating) return;
    const ids = group.rows
      .filter((row) => picked.has(row.reservationId))
      .map((row) => row.reservationId);
    if (!ids.length) return;
    const product = productFor(group.inventoryId, group.productId);
    const stock = product
      ? Math.max(0, Number(product.availableStock ?? 0))
      : null;
    const limit = Math.min(MAX_QUANTITY, stock ?? MAX_QUANTITY);
    if (ids.length > limit) {
      showToast({
        tone: "warning",
        title: "판매를 확정할 수 없습니다.",
        message:
          stock !== null && stock < MAX_QUANTITY
            ? `판매할 수 있는 재고는 ${stock}개입니다.`
            : `한 번에 ${MAX_QUANTITY}명까지 확정할 수 있습니다.`,
      });
      return;
    }
    const rest = group.rows.length - ids.length;
    const accepted = await confirm({
      title: "예약 판매를 확정할까요?",
      message: (
        <span>
          {group.productName} · {ids.length}명
          <br />
          보증금으로 결제한 주문이 구매 요청 관리 ② 상품 준비에 올라갑니다.
          {rest > 0 && (
            <>
              <br />
              {stock === null
                ? "재고가 바닥나면 나머지 예약 보증금은 자동으로 돌려줍니다."
                : ids.length >= stock
                  ? `재고가 모두 팔려 나머지 ${rest}명의 보증금은 자동으로 돌려줍니다.`
                  : `나머지 ${rest}명의 예약은 그대로 남습니다.`}
            </>
          )}
        </span>
      ),
      confirmLabel: "판매 확정",
    });
    if (!accepted) return;
    await resolveGroup(group, ids, false, "예약 판매를 확정했습니다.");
  };

  const releaseAll = async (group: ReservationGroup) => {
    if (reservationBusy || creating) return;
    const accepted = await confirm({
      title: "예약을 모두 돌려줄까요?",
      message: `${group.productName} 예약 ${group.rows.length}명의 보증금을 돌려줍니다.`,
      confirmLabel: "모두 돌려주기",
      tone: "warning",
    });
    if (!accepted) return;
    await resolveGroup(group, [], true, "예약 보증금을 돌려줬습니다.");
  };

  const moveToAuction = async (group: ReservationGroup) => {
    if (reservationBusy || creating) return;
    const product = productFor(group.inventoryId, group.productId);
    const stock = Math.max(0, Number(product?.availableStock ?? 0));
    const quantity = Math.min(MAX_QUANTITY, stock);
    if (!product || quantity < 1) return;
    const startPrice = Math.max(10, product.price);
    const accepted = await confirm({
      title: "경매 모집으로 넘길까요?",
      message: (
        <span>
          {group.productName} {quantity}개 · 시작가{" "}
          {formatWisAmount(startPrice)}
          <br />
          {recruitNotice(group.rows.length)}
          <br />
          경매 동안 이 상품의 일반 구매를 막습니다.
        </span>
      ),
      confirmLabel: "모집 열기",
    });
    if (!accepted) return;
    setReservationBusy(group.inventoryId);
    try {
      await openRecruit({
        inventoryId: group.inventoryId,
        productName: group.productName,
        startPrice,
        quantity,
        stopSale: true,
        note: "",
      });
    } finally {
      setReservationBusy("");
    }
  };

  const productOption = (product: PointProduct) => {
    const stock = Math.max(0, Number(product.availableStock ?? 0));
    const status = openStatusByProduct.get(product.id);
    return (
      <option
        key={product.id}
        value={product.id}
        disabled={Boolean(status) || stock < 1}
      >
        {product.name} · {formatWisAmount(product.price)} · 남은 {stock}개
        {status === "RECRUITING"
          ? " · 모집 중"
          : status === "ACTIVE"
            ? " · 경매 중"
            : ""}
      </option>
    );
  };

  const renderBidders = (auction: WisAuction) => {
    if (bidders?.auctionId !== auction.id) return null;
    const joinOnly = auction.status === "RECRUITING";
    const who = joinOnly ? "참여자" : "입찰자";
    return (
      <div className="teacher-wis-auction__bidders">
        {bidders.rows === null ? (
          <p>{who}를 불러오는 중입니다.</p>
        ) : bidders.rows.length === 0 ? (
          <p>아직 {who}가 없습니다.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th scope="col" className="is-num">
                  패들
                </th>
                <th scope="col" className="is-num">
                  학년
                </th>
                <th scope="col" className="is-num">
                  반
                </th>
                <th scope="col" className="is-num">
                  번호
                </th>
                <th scope="col">이름</th>
                {!joinOnly && (
                  <>
                    <th scope="col" className="is-extra">
                      상태
                    </th>
                    <th scope="col" className="is-amount">
                      금액
                    </th>
                    <th scope="col" className="is-extra is-amount">
                      입찰
                    </th>
                    <th scope="col" className="is-info">
                      <span className="sr-only">상태와 입찰 횟수</span>
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {bidders.rows.map((row) => {
                const status = BIDDER_STATUS[row.status] || row.status;
                return (
                  <tr key={row.bidderId} data-status={row.status}>
                    <td className="is-num">{row.paddle}</td>
                    <td className="is-num">{row.grade || "–"}</td>
                    <td className="is-num">{row.class || "–"}</td>
                    <td className="is-num">{row.number || "–"}</td>
                    <td className="is-name">
                      {row.studentName || "이름 없음"}
                    </td>
                    {!joinOnly && (
                      <>
                        <td className="is-extra">{status}</td>
                        <td className="is-amount">
                          {row.amount ? formatWisAmount(row.amount) : "-"}
                        </td>
                        <td className="is-extra is-amount">{row.bids}회</td>
                        <td className="is-info">
                          <InfoHelp
                            label={`${row.studentName || "이름 없음"} 입찰 정보`}
                            sections={[
                              {
                                rows: [
                                  { label: "상태", content: status },
                                  { label: "입찰", content: `${row.bids}회` },
                                ],
                              },
                            ]}
                          />
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    );
  };

  const renderReservationGroup = (group: ReservationGroup) => {
    const product = productFor(group.inventoryId, group.productId);
    const stock = product
      ? Math.max(0, Number(product.availableStock ?? 0))
      : null;
    const ids = group.rows.map((row) => row.reservationId);
    const pickedCount = ids.filter((id) => picked.has(id)).length;
    const allPicked = pickedCount === ids.length;
    const busy = reservationBusy === group.inventoryId;
    const locked = Boolean(reservationBusy) || creating;
    return (
      <article
        key={group.inventoryId}
        className="teacher-wis-auction__row is-reservation"
      >
        <Thumb src={product?.previewImageUrl || product?.imageUrl} />
        <div className="teacher-wis-auction__summary">
          <strong>{group.productName}</strong>
          <span>
            예약 {group.rows.length}/{RESERVATION_LIMIT}
            {product
              ? ` · 정가 ${formatWisAmount(product.price)} · 판매 가능 ${stock}개`
              : ` · 보증금 ${formatWisAmount(group.rows[0]?.amount || 0)}`}
          </span>
        </div>
        {canManage && (
          <div className="teacher-wis-auction__actions">
            <button
              type="button"
              className="teacher-wis-shop__button"
              disabled={locked || pickedCount === 0}
              aria-label={
                !busy && pickedCount > 0
                  ? `판매 확정 ${pickedCount}명`
                  : undefined
              }
              onClick={() => void confirmSale(group)}
            >
              {busy ? "처리 중…" : "판매 확정"}
              {!busy && pickedCount > 0 && (
                <span className="teacher-wis-auction__count">
                  {pickedCount}
                </span>
              )}
            </button>
            <button
              type="button"
              className="teacher-wis-shop__button is-danger"
              disabled={locked}
              onClick={() => void releaseAll(group)}
            >
              모두 돌려주기
            </button>
            <button
              type="button"
              className="teacher-wis-shop__button"
              disabled={locked || !product || !stock}
              onClick={() => void moveToAuction(group)}
            >
              경매로 넘기기
            </button>
          </div>
        )}
        <div className="teacher-wis-auction__bidders">
          <table aria-label={`${group.productName} 예약자`}>
            <thead>
              <tr>
                {canManage && (
                  <th scope="col" className="is-check">
                    <label className="teacher-wis-auction__pick">
                      <input
                        type="checkbox"
                        checked={allPicked}
                        disabled={locked}
                        aria-label={`${group.productName} 예약자 모두 선택`}
                        onChange={(event) =>
                          togglePick(ids, event.target.checked)
                        }
                      />
                    </label>
                  </th>
                )}
                <th scope="col" className="is-num">
                  학년
                </th>
                <th scope="col" className="is-num">
                  반
                </th>
                <th scope="col" className="is-num">
                  번호
                </th>
                <th scope="col">이름</th>
                <th scope="col" className="is-time">
                  예약 시각
                </th>
              </tr>
            </thead>
            <tbody>
              {group.rows.map((row) => {
                const name = row.studentName || "이름 없음";
                return (
                  <tr
                    key={row.reservationId}
                    data-picked={picked.has(row.reservationId) || undefined}
                  >
                    {canManage && (
                      <td className="is-check">
                        <label className="teacher-wis-auction__pick">
                          <input
                            type="checkbox"
                            checked={picked.has(row.reservationId)}
                            disabled={locked}
                            aria-label={`${name} 선택`}
                            onChange={(event) =>
                              togglePick(
                                [row.reservationId],
                                event.target.checked,
                              )
                            }
                          />
                        </label>
                      </td>
                    )}
                    <td className="is-num">{row.grade || "–"}</td>
                    <td className="is-num">{row.class || "–"}</td>
                    <td className="is-num">{row.number || "–"}</td>
                    <td className="is-name">{name}</td>
                    <td className="is-time">{formatShort(row.reservedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </article>
    );
  };

  return (
    <div className="teacher-wis-auction">
      {canManage && (
        <form className="teacher-wis-auction__create" onSubmit={create}>
          <h3>
            경매 모집
            <InfoHelp
              label="경매 규칙"
              sections={[
                {
                  rows: [
                    {
                      label: "모집",
                      content:
                        "모집을 열면 그 상품의 예약 보증금을 돌려주고, 예약자와 시작가 이상 위스를 가진 학생에게 참여 알림을 보냅니다. 예약자가 5명을 넘으면 자동으로 모집이 열립니다.",
                    },
                    {
                      label: "참여",
                      content:
                        "참여를 누른 학생만 입찰합니다. 경매가 진행 중일 때도 참여할 수 있습니다.",
                    },
                    {
                      label: "시작",
                      content:
                        "모집 중 목록에서 교사가 시작가와 마감을 정해 시작합니다. 참여자에게 시작 알림이 갑니다.",
                    },
                    {
                      label: "입찰",
                      content:
                        "입찰 금액은 보증금으로 빠지고, 밀리면 바로 환불됩니다.",
                    },
                    {
                      label: "호가",
                      content:
                        "가격대별로 최소 올림 폭이 정해져 있습니다(500 미만 20 … 1만 이상 500).",
                    },
                    {
                      label: "연장",
                      content:
                        "마감 2분 안에 입찰이 들어오면 2분씩, 최대 30분 연장됩니다.",
                    },
                    {
                      label: "마감",
                      content:
                        "마감 때(또는 교사가 지금 마감하면) 상위 입찰자가 낙찰되고, 승인된 주문으로 구매 요청 관리 ② 상품 준비에 올라갑니다. 유찰 재고는 판매 가능으로 돌아갑니다.",
                    },
                  ],
                },
              ]}
            />
          </h3>
          {productError ? (
            <p className="teacher-wis-auction__error" role="alert">
              {productError}
            </p>
          ) : (
            <div className="teacher-wis-auction__fields">
              <label className="is-wide">
                <span>상품</span>
                <select
                  value={form.productId}
                  onChange={(event) => chooseProduct(event.target.value)}
                  disabled={!products || creating}
                  required
                >
                  <option value="">
                    {products ? "경매에 올릴 상품 선택" : "불러오는 중…"}
                  </option>
                  {candidates.reserved.length > 0 && (
                    <optgroup label="예약 상품">
                      {candidates.reserved.map(productOption)}
                    </optgroup>
                  )}
                  {candidates.others.length > 0 && (
                    <optgroup label="다른 상품">
                      {candidates.others.map(productOption)}
                    </optgroup>
                  )}
                </select>
                {selected && (
                  <small className="teacher-wis-auction__hint">
                    정가 {formatWisAmount(selected.price)} · 판매 가능{" "}
                    {available}개
                    {selectedReservations
                      ? ` · 예약 ${selectedReservations}명`
                      : ""}
                  </small>
                )}
              </label>
              <label>
                <span>시작가</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={10}
                  step={10}
                  value={form.startPrice}
                  disabled={creating}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      startPrice: event.target.value,
                    }))
                  }
                  required
                />
              </label>
              <label>
                <span>수량</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={Math.max(1, maxQuantity)}
                  value={form.quantity}
                  disabled={creating || maxQuantity < 2}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      quantity: event.target.value,
                    }))
                  }
                  required
                />
              </label>
              <div className="teacher-wis-auction__finish is-wide">
                <label className="teacher-wis-auction__note">
                  <span className="sr-only">안내</span>
                  <input
                    type="text"
                    maxLength={120}
                    value={form.note}
                    disabled={creating}
                    placeholder="안내 (선택) 예: 수령은 다음 주 화요일 점심"
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        note: event.target.value,
                      }))
                    }
                  />
                </label>
                <label className="teacher-wis-auction__check">
                  <input
                    type="checkbox"
                    checked={form.stopSale}
                    disabled={creating}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        stopSale: event.target.checked,
                      }))
                    }
                  />
                  경매 동안 일반 구매 막기
                </label>
                <button
                  type="submit"
                  className="teacher-wis-shop__button is-primary"
                  disabled={creating || !selected || maxQuantity < 1}
                >
                  <i className="fas fa-gavel" aria-hidden="true" />
                  {creating ? "여는 중…" : "모집 열기"}
                </button>
              </div>
            </div>
          )}
        </form>
      )}

      {canManage && (
        <section className="teacher-wis-auction__list" aria-label="예약">
          <h3>
            예약 <span>{reservationTotal}</span>
            <RefreshButton
              label="예약 새로고침"
              className="teacher-wis-auction__refresh"
              onClick={() => Promise.all([loadReservations(), loadProducts()])}
            />
          </h3>
          {reservationError ? (
            <p className="teacher-wis-auction__error" role="alert">
              {reservationError}
            </p>
          ) : reservations === null ? (
            <p className="teacher-wis-auction__empty">불러오는 중입니다.</p>
          ) : reservationGroups.length === 0 ? (
            <p className="teacher-wis-auction__empty">예약이 없습니다.</p>
          ) : (
            reservationGroups.map(renderReservationGroup)
          )}
        </section>
      )}

      <section
        className="teacher-wis-auction__list"
        aria-label="모집 중인 경매"
      >
        <h3>
          모집 중 <span>{recruiting.length}</span>
        </h3>
        {auctionError ? (
          <p className="teacher-wis-auction__error" role="alert">
            {auctionError}
          </p>
        ) : auctions === null ? (
          <p className="teacher-wis-auction__empty">불러오는 중입니다.</p>
        ) : recruiting.length === 0 ? (
          <p className="teacher-wis-auction__empty">
            모집 중인 경매가 없습니다.
          </p>
        ) : (
          recruiting.map((auction) => {
            const busy = busyId === auction.id;
            const draft = starting?.auctionId === auction.id ? starting : null;
            return (
              <article
                key={auction.id}
                className="teacher-wis-auction__row is-recruiting"
              >
                <Thumb src={auction.previewImageUrl || auction.imageUrl} />
                <div className="teacher-wis-auction__summary">
                  <strong>{auction.productName}</strong>
                  <span>
                    참여 {auction.participantCount}명 · 예약자{" "}
                    {auction.reservationCount}명
                  </span>
                  <span>
                    시작가 {formatWisAmount(auction.startPrice)} ·{" "}
                    {auction.quantity}개
                    {auction.stopSale ? " · 일반 구매 막음" : ""}
                  </span>
                </div>
                <div className="teacher-wis-auction__actions">
                  <button
                    type="button"
                    className="teacher-wis-shop__button"
                    aria-expanded={bidders?.auctionId === auction.id}
                    onClick={() => void toggleBidders(auction)}
                  >
                    참여자
                  </button>
                  {canManage && (
                    <>
                      <button
                        type="button"
                        className="teacher-wis-shop__button"
                        disabled={busy}
                        aria-expanded={Boolean(draft)}
                        onClick={() => toggleStart(auction)}
                      >
                        경매 시작
                      </button>
                      <button
                        type="button"
                        className="teacher-wis-shop__button is-danger"
                        disabled={busy}
                        onClick={() => void cancel(auction)}
                      >
                        취소
                      </button>
                    </>
                  )}
                </div>
                {canManage && draft && (
                  <div className="teacher-wis-auction__edit teacher-wis-auction__start">
                    <label>
                      <span>시작가</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={10}
                        step={10}
                        value={draft.startPrice}
                        disabled={busy}
                        onChange={(event) =>
                          setStarting({
                            ...draft,
                            startPrice: event.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      <span>마감</span>
                      <input
                        type="datetime-local"
                        value={draft.endAt}
                        disabled={busy}
                        onChange={(event) =>
                          setStarting({
                            ...draft,
                            endAt: event.target.value,
                            preset: "",
                          })
                        }
                      />
                    </label>
                    <div
                      className="teacher-wis-auction__chips"
                      role="group"
                      aria-label="마감 빠른 선택"
                    >
                      {START_PRESETS.map((preset) => (
                        <button
                          type="button"
                          key={preset.key}
                          aria-pressed={draft.preset === preset.key}
                          disabled={busy}
                          onClick={() =>
                            setStarting({
                              ...draft,
                              endAt: toLocalInput(presetEnd(preset.key)),
                              preset: preset.key,
                            })
                          }
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="teacher-wis-shop__button is-primary"
                      disabled={busy}
                      onClick={() => void startNow(auction)}
                    >
                      {busy ? "시작하는 중…" : "지금 시작"}
                    </button>
                  </div>
                )}
                {renderBidders(auction)}
              </article>
            );
          })
        )}
      </section>

      <section
        className="teacher-wis-auction__list"
        aria-label="진행 중인 경매"
      >
        <h3>
          진행 중 <span>{active.length}</span>
        </h3>
        {auctionError ? (
          <p className="teacher-wis-auction__error" role="alert">
            {auctionError}
          </p>
        ) : auctions === null ? (
          <p className="teacher-wis-auction__empty">불러오는 중입니다.</p>
        ) : active.length === 0 ? (
          <p className="teacher-wis-auction__empty">
            진행 중인 경매가 없습니다.
          </p>
        ) : (
          active.map((auction) => {
            const phase = wisAuctionPhase(auction, nowMs);
            const top = auction.standing[0]?.amount || 0;
            const isEditing = editing?.auctionId === auction.id;
            const busy = busyId === auction.id;
            return (
              <article
                key={auction.id}
                className={`teacher-wis-auction__row is-${phase.toLowerCase()}`}
              >
                <Thumb src={auction.previewImageUrl || auction.imageUrl} />
                <div className="teacher-wis-auction__summary">
                  <strong>{auction.productName}</strong>
                  <span>
                    <em
                      className={`teacher-wis-auction__phase is-${phase.toLowerCase()}`}
                    >
                      {phase === "UPCOMING"
                        ? "시작 전"
                        : phase === "CLOSING"
                          ? "마감 처리 중"
                          : "진행 중"}
                    </em>
                    {phase === "UPCOMING"
                      ? `${formatLeft(auction.startAtMs - nowMs)} 뒤 시작`
                      : phase === "LIVE"
                        ? `${formatLeft(auction.endAtMs - nowMs)} 남음`
                        : ""}
                    {auction.extensionCount > 0 &&
                      ` · 연장 ${auction.extensionCount}회`}
                  </span>
                  <span>
                    {top
                      ? `현재가 ${formatWisAmount(top)}`
                      : `시작가 ${formatWisAmount(auction.startPrice)}`}{" "}
                    · 다음 최소 {formatWisAmount(wisMinimumBid(auction))} · 입찰{" "}
                    {auction.bidCount}회 · {auction.bidderCount}명 ·{" "}
                    {auction.quantity}개
                  </span>
                  <small>
                    {formatClock(auction.startAtMs)} ~{" "}
                    {formatClock(auction.endAtMs)}
                    {auction.stopSale ? " · 일반 구매 막음" : ""}
                  </small>
                </div>
                <div className="teacher-wis-auction__actions">
                  <button
                    type="button"
                    className="teacher-wis-shop__button"
                    aria-expanded={bidders?.auctionId === auction.id}
                    onClick={() => void toggleBidders(auction)}
                  >
                    입찰자
                  </button>
                  {canManage && (
                    <>
                      <button
                        type="button"
                        className="teacher-wis-shop__button"
                        disabled={busy}
                        aria-expanded={isEditing}
                        onClick={() =>
                          setEditing(
                            isEditing
                              ? null
                              : {
                                  auctionId: auction.id,
                                  startAt: toLocalInput(auction.startAtMs),
                                  endAt: toLocalInput(auction.endAtMs),
                                  startPrice: String(auction.startPrice),
                                },
                          )
                        }
                      >
                        시간 변경
                      </button>
                      <button
                        type="button"
                        className="teacher-wis-shop__button"
                        disabled={busy || phase === "UPCOMING"}
                        onClick={() => void closeNow(auction)}
                      >
                        지금 마감
                      </button>
                      <button
                        type="button"
                        className="teacher-wis-shop__button is-danger"
                        disabled={busy}
                        onClick={() => void cancel(auction)}
                      >
                        취소
                      </button>
                    </>
                  )}
                </div>
                {isEditing && editing && (
                  <div className="teacher-wis-auction__edit">
                    {phase === "UPCOMING" && (
                      <label>
                        <span>시작</span>
                        <input
                          type="datetime-local"
                          value={editing.startAt}
                          onChange={(event) =>
                            setEditing({
                              ...editing,
                              startAt: event.target.value,
                            })
                          }
                        />
                      </label>
                    )}
                    <label>
                      <span>마감</span>
                      <input
                        type="datetime-local"
                        value={editing.endAt}
                        onChange={(event) =>
                          setEditing({ ...editing, endAt: event.target.value })
                        }
                      />
                    </label>
                    {auction.bidCount === 0 && (
                      <label>
                        <span>시작가</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={10}
                          value={editing.startPrice}
                          onChange={(event) =>
                            setEditing({
                              ...editing,
                              startPrice: event.target.value,
                            })
                          }
                        />
                      </label>
                    )}
                    <div className="teacher-wis-auction__chips">
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({
                            ...editing,
                            endAt: toLocalInput(
                              Math.max(auction.endAtMs, Date.now()) +
                                10 * MINUTE,
                            ),
                          })
                        }
                      >
                        +10분
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({
                            ...editing,
                            endAt: toLocalInput(
                              Math.max(auction.endAtMs, Date.now()) +
                                60 * MINUTE,
                            ),
                          })
                        }
                      >
                        +1시간
                      </button>
                    </div>
                    <button
                      type="button"
                      className="teacher-wis-shop__button is-primary"
                      disabled={busy}
                      onClick={() => void saveEdit(auction)}
                    >
                      저장
                    </button>
                  </div>
                )}
                {renderBidders(auction)}
              </article>
            );
          })
        )}
      </section>

      <section className="teacher-wis-auction__list" aria-label="끝난 경매">
        <h3>
          끝난 경매 <span>{done.length}</span>
          {done.length > 0 && (
            <button
              type="button"
              className="teacher-wis-shop__button is-quiet"
              aria-expanded={showDone}
              onClick={() => setShowDone((value) => !value)}
            >
              {showDone ? "접기" : "펼치기"}
            </button>
          )}
        </h3>
        {showDone &&
          done.map((auction) => {
            const finishedAt = auction.settledAtMs || auction.endAtMs;
            return (
              <article
                key={auction.id}
                className="teacher-wis-auction__row is-done"
              >
                <Thumb src={auction.previewImageUrl || auction.imageUrl} />
                <div className="teacher-wis-auction__summary">
                  <strong>{auction.productName}</strong>
                  <span>
                    <em
                      className={`teacher-wis-auction__phase is-${auction.status.toLowerCase()}`}
                    >
                      {auction.status === "CANCELLED"
                        ? "취소"
                        : auction.winners.length
                          ? "낙찰"
                          : "유찰"}
                    </em>
                    {auction.status === "CANCELLED"
                      ? auction.cancelReason
                      : auction.winners
                          .map(
                            (winner) =>
                              `패들 ${winner.paddle} ${formatWisAmount(winner.amount)}`,
                          )
                          .join(" · ")}
                  </span>
                  <small>
                    입찰 {auction.bidCount}회 · {auction.bidderCount}명
                    {/* 모집 중에 취소한 경매는 시작·마감 시각이 없다. */}
                    {finishedAt ? ` · ${formatClock(finishedAt)}` : ""}
                    {auction.closedEarly ? " · 조기 마감" : ""}
                  </small>
                </div>
                <div className="teacher-wis-auction__actions">
                  <button
                    type="button"
                    className="teacher-wis-shop__button"
                    aria-expanded={bidders?.auctionId === auction.id}
                    onClick={() => void toggleBidders(auction)}
                  >
                    입찰자
                  </button>
                </div>
                {renderBidders(auction)}
              </article>
            );
          })}
      </section>
    </div>
  );
}
