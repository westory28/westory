import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAppDialog } from "../../../../components/common/AppDialogProvider";
import { useAppToast } from "../../../../components/common/AppToastProvider";
import InfoHelp from "../../../../components/common/InfoHelp";
import { formatWisAmount } from "../../../../lib/pointFormatters";
import { listPointProducts } from "../../../../lib/points";
import {
  cancelWisAuction,
  closeWisAuctionNow,
  createWisAuction,
  listWisAuctionBidders,
  newWisRequestId,
  subscribeSemesterWisAuctions,
  updateWisAuction,
  wisAuctionErrorMessage,
  wisAuctionPhase,
  wisMinimumBid,
  wisSemesterIdOf,
  type WisAuction,
  type WisAuctionBidderRow,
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
  LEADING: "낙찰권",
  OUTBID: "밀림",
  WON: "낙찰",
  REFUNDED: "환불",
};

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
  startMode: "now" | "later";
  startAt: string;
  endAt: string;
  stopSale: boolean;
  note: string;
};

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
    startMode: "now",
    startAt: toLocalInput(Date.now() + 10 * MINUTE),
    endAt: toLocalInput(atClock(Date.now(), 1, 16, 30)),
    stopSale: true,
    note: "",
  }));
  const [creating, setCreating] = useState(false);
  const createRequest = useRef<{ signature: string; requestId: string } | null>(
    null,
  );
  const [busyId, setBusyId] = useState("");
  const [editing, setEditing] = useState<{
    auctionId: string;
    startAt: string;
    endAt: string;
    startPrice: string;
  } | null>(null);
  const [bidders, setBidders] = useState<{
    auctionId: string;
    rows: WisAuctionBidderRow[] | null;
  } | null>(null);
  const [showDone, setShowDone] = useState(false);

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

  useEffect(() => {
    if (!visible || !semesterId) return;
    setAuctionError("");
    return subscribeSemesterWisAuctions(semesterId, setAuctions, (error) => {
      console.error("wis auction subscription failed", error);
      setAuctionError("경매 정보를 불러오지 못했습니다. 새로고침해 주세요.");
    });
  }, [visible, semesterId]);

  const hasLive = Boolean(
    auctions?.some((auction) => auction.status === "ACTIVE"),
  );
  useEffect(() => {
    if (!hasLive || !visible) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasLive, visible]);

  const runningProductIds = useMemo(
    () =>
      new Set(
        (auctions || [])
          .filter((auction) => auction.status === "ACTIVE")
          .map((auction) => auction.productId),
      ),
    [auctions],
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
  const maxQuantity = Math.min(10, available);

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
        .filter((auction) => auction.status !== "ACTIVE")
        .sort(
          (a, b) => (b.settledAtMs || b.endAtMs) - (a.settledAtMs || a.endAtMs),
        ),
    [auctions],
  );

  const chooseProduct = (productId: string) => {
    const product = (products || []).find((item) => item.id === productId);
    setForm((current) => ({
      ...current,
      productId,
      startPrice: product ? String(suggestedStart(product.price)) : "",
      quantity: "1",
    }));
  };
  const startMs =
    form.startMode === "now" ? Date.now() : fromLocalInput(form.startAt);
  const endPresets: [string, () => number][] = [
    ["30분", () => startMs + 30 * MINUTE],
    ["1시간", () => startMs + 60 * MINUTE],
    ["내일 16:30", () => atClock(Date.now(), 1, 16, 30)],
    ["3일 뒤 16:30", () => atClock(Date.now(), 3, 16, 30)],
  ];

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManage || creating || !selected?.inventoryId) return;
    const startPrice = Math.floor(Number(form.startPrice));
    const quantity = Math.floor(Number(form.quantity));
    const startAtMs =
      form.startMode === "now" ? null : fromLocalInput(form.startAt);
    const endAtMs = fromLocalInput(form.endAt);
    const problem =
      !Number.isFinite(startPrice) || startPrice < 10
        ? "시작가는 10위스 이상으로 정해 주세요."
        : !quantity || quantity < 1 || quantity > maxQuantity
          ? `수량은 1~${maxQuantity}개로 정해 주세요.`
          : startAtMs !== null && startAtMs <= Date.now()
            ? "시작 시각을 지금 이후로 정해 주세요."
            : endAtMs - (startAtMs ?? Date.now()) < 5 * MINUTE
              ? "경매는 5분 이상 열어 주세요."
              : "";
    if (problem) {
      showToast({
        tone: "warning",
        title: "경매를 열 수 없습니다.",
        message: problem,
      });
      return;
    }
    const accepted = await confirm({
      title: "경매를 열까요?",
      message: (
        <span>
          {selected.name} {quantity}개 · 시작가 {formatWisAmount(startPrice)}
          <br />
          {startAtMs ? `${formatClock(startAtMs)} 시작 · ` : "지금 시작 · "}
          {formatClock(endAtMs)} 마감
          <br />
          {form.stopSale
            ? "경매 동안 이 상품의 일반 구매를 막습니다."
            : "경매에 쓰지 않은 재고는 계속 일반 판매합니다."}
        </span>
      ),
      confirmLabel: "경매 열기",
    });
    if (!accepted) return;
    const signature = JSON.stringify([
      selected.inventoryId,
      startPrice,
      quantity,
      startAtMs,
      endAtMs,
      form.stopSale,
      form.note.trim(),
    ]);
    if (createRequest.current?.signature !== signature)
      createRequest.current = { signature, requestId: newWisRequestId() };
    setCreating(true);
    try {
      await createWisAuction(config, {
        requestId: createRequest.current.requestId,
        inventoryId: selected.inventoryId,
        startPrice,
        quantity,
        startAtMs,
        endAtMs,
        stopSale: form.stopSale,
        note: form.note.trim(),
      });
      createRequest.current = null;
      showToast({
        tone: "success",
        title: "경매를 열었습니다.",
        message: `${selected.name} · ${formatClock(endAtMs)} 마감`,
      });
      setForm((current) => ({
        ...current,
        productId: "",
        startPrice: "",
        note: "",
      }));
      void loadProducts();
    } catch (error) {
      const failure = error as { details?: { reason?: string } };
      if (failure?.details?.reason) createRequest.current = null;
      showToast({
        tone: "error",
        title: "경매를 열지 못했습니다.",
        message: wisAuctionErrorMessage(error, "잠시 후 다시 시도해 주세요."),
      });
    } finally {
      setCreating(false);
    }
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
    const reason = await prompt({
      title: "경매를 취소할까요?",
      message: `입찰 보증금 ${auction.standing.length}건을 모두 돌려주고 재고를 되돌립니다.`,
      inputLabel: "취소 사유",
      placeholder: "예: 상품 상태 확인 필요",
      confirmLabel: "경매 취소",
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
        showToast({
          tone: "success",
          title: "경매를 취소했습니다.",
          message: `보증금 ${result.refunded}건을 돌려줬습니다.`,
        });
        void loadProducts();
      },
      "경매를 취소하지 못했습니다.",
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
        title: "입찰자를 불러오지 못했습니다.",
        message: wisAuctionErrorMessage(error, "잠시 후 다시 시도해 주세요."),
      });
    }
  };

  const productOption = (product: PointProduct) => {
    const stock = Math.max(0, Number(product.availableStock ?? 0));
    const running = runningProductIds.has(product.id);
    return (
      <option
        key={product.id}
        value={product.id}
        disabled={running || stock < 1}
      >
        {product.name} · {formatWisAmount(product.price)} · 남은 {stock}개
        {running ? " · 경매 중" : ""}
      </option>
    );
  };

  const renderBidders = (auction: WisAuction) =>
    bidders?.auctionId === auction.id && (
      <div className="teacher-wis-auction__bidders">
        {bidders.rows === null ? (
          <p>입찰자를 불러오는 중입니다.</p>
        ) : bidders.rows.length === 0 ? (
          <p>아직 입찰자가 없습니다.</p>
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
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    );

  return (
    <div className="teacher-wis-auction">
      {canManage && (
        <form className="teacher-wis-auction__create" onSubmit={create}>
          <h3>
            새 경매
            <InfoHelp
              label="경매 규칙"
              sections={[
                {
                  rows: [
                    {
                      label: "입찰",
                      content:
                        "학생은 정한 시간 동안 언제든 입찰합니다. 입찰 금액은 보증금으로 빠지고, 밀리면 바로 환불됩니다.",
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
                      label: "낙찰",
                      content:
                        "마감 때 상위 입찰자가 낙찰되고, 승인된 주문으로 구매 요청 관리 ② 상품 준비에 올라갑니다. 유찰 재고는 판매 가능으로 돌아갑니다.",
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
              <div className="teacher-wis-auction__field is-wide">
                <span>기간</span>
                <div className="teacher-wis-auction__inline">
                  <div
                    className="teacher-wis-auction__chips"
                    role="radiogroup"
                    aria-label="시작 방식"
                  >
                    {(
                      [
                        ["now", "지금"],
                        ["later", "예약"],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        type="button"
                        role="radio"
                        key={value}
                        aria-checked={form.startMode === value}
                        disabled={creating}
                        onClick={() =>
                          setForm((current) => ({
                            ...current,
                            startMode: value,
                          }))
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {form.startMode === "later" && (
                    <input
                      type="datetime-local"
                      aria-label="시작 시각"
                      value={form.startAt}
                      disabled={creating}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          startAt: event.target.value,
                        }))
                      }
                    />
                  )}
                  <span aria-hidden="true">~</span>
                  <input
                    type="datetime-local"
                    aria-label="마감 시각"
                    value={form.endAt}
                    disabled={creating}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        endAt: event.target.value,
                      }))
                    }
                    required
                  />
                  <div className="teacher-wis-auction__chips">
                    {endPresets.map(([label, value]) => (
                      <button
                        type="button"
                        key={label}
                        disabled={creating}
                        onClick={() =>
                          setForm((current) => ({
                            ...current,
                            endAt: toLocalInput(value()),
                          }))
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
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
                  {creating ? "여는 중…" : "경매 열기"}
                </button>
              </div>
            </div>
          )}
        </form>
      )}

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
                <div className="teacher-wis-auction__thumb">
                  {auction.previewImageUrl || auction.imageUrl ? (
                    <img
                      src={auction.previewImageUrl || auction.imageUrl}
                      alt=""
                      loading="lazy"
                    />
                  ) : (
                    <i className="fas fa-gift" aria-hidden="true" />
                  )}
                </div>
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
          done.map((auction) => (
            <article
              key={auction.id}
              className="teacher-wis-auction__row is-done"
            >
              <div className="teacher-wis-auction__thumb">
                {auction.previewImageUrl || auction.imageUrl ? (
                  <img
                    src={auction.previewImageUrl || auction.imageUrl}
                    alt=""
                    loading="lazy"
                  />
                ) : (
                  <i className="fas fa-gift" aria-hidden="true" />
                )}
              </div>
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
                  입찰 {auction.bidCount}회 · {auction.bidderCount}명 ·{" "}
                  {formatClock(auction.settledAtMs || auction.endAtMs)}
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
          ))}
      </section>
    </div>
  );
}
