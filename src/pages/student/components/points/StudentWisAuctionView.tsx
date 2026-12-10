import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAppDialog } from "../../../../components/common/AppDialogProvider";
import { useAppToast } from "../../../../components/common/AppToastProvider";
import InfoHelp from "../../../../components/common/InfoHelp";
import { formatWisAmount } from "../../../../lib/pointFormatters";
import {
  fetchSettledWisAuctions,
  joinWisAuction,
  newWisRequestId,
  placeWisAuctionBid,
  settleDueWisAuction,
  subscribeActiveWisAuctions,
  subscribeMyWisAuctionBids,
  wisAuctionErrorMessage,
  wisAuctionPhase,
  wisBidIncrement,
  wisBidSteps,
  wisMinimumBid,
  type WisAuction,
  type WisAuctionMyBid,
} from "../../../../lib/wisAuction";
import type { SystemConfig } from "../../../../types";
import "./wisAuction.css";

type ScopeConfig = Pick<SystemConfig, "year" | "semester"> | null | undefined;

interface Props {
  config: ScopeConfig;
  semesterId: string;
  uid: string;
  balance: number;
  onWalletChanged: () => void;
  onOpenOrders: () => void;
}

const SOFT_CLOSE_MS = 2 * 60 * 1000;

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

const pad = (value: number) => String(value).padStart(2, "0");
const formatLeft = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}일 ${hours}시간`;
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
};
const formatAgo = (atMs: number, nowMs: number) => {
  const seconds = Math.max(0, Math.round((nowMs - atMs) / 1000));
  if (seconds < 10) return "방금";
  if (seconds < 60) return `${seconds}초 전`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}분 전`;
  return `${Math.floor(seconds / 3600)}시간 전`;
};
const formatClock = (ms: number) =>
  new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(ms);

const SEEN_WINS_KEY = "westory:wis-auction:seen-wins";
const readSeenWins = () => {
  try {
    return new Set<string>(
      JSON.parse(localStorage.getItem(SEEN_WINS_KEY) || "[]"),
    );
  } catch {
    return new Set<string>();
  }
};

const CONFETTI = Array.from({ length: 18 }, (_, index) => index);

export default function StudentWisAuctionView({
  config,
  semesterId,
  uid,
  balance,
  onWalletChanged,
  onOpenOrders,
}: Props) {
  const visible = useDocumentVisible();
  const { confirm } = useAppDialog();
  const { showToast } = useAppToast();
  const [auctions, setAuctions] = useState<WisAuction[] | null>(null);
  const [myBids, setMyBids] = useState<WisAuctionMyBid[]>([]);
  const [loadError, setLoadError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [biddingId, setBiddingId] = useState("");
  const [joiningId, setJoiningId] = useState("");
  // 참여 응답 뒤 내 입찰자 문서가 구독으로 들어오기 전까지 참여 버튼을 다시 띄우지 않는다.
  const [joinedIds, setJoinedIds] = useState<string[]>([]);
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const [history, setHistory] = useState<WisAuction[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [celebrate, setCelebrate] = useState<WisAuctionMyBid | null>(null);
  const pendingRequest = useRef<
    Record<string, { amount: number; requestId: string }>
  >({});
  const settleAsked = useRef<Record<string, number>>({});
  const bidStatuses = useRef(new Map<string, string>());
  const latestAuctions = useRef<WisAuction[] | null>(null);
  latestAuctions.current = auctions;
  const walletChanged = useRef(onWalletChanged);
  walletChanged.current = onWalletChanged;

  // 실시간 구독은 화면이 보일 때만 연다(숨긴 탭은 읽지 않는다).
  useEffect(() => {
    if (!visible || !semesterId || !uid) return;
    setLoadError("");
    const stopAuctions = subscribeActiveWisAuctions(
      semesterId,
      setAuctions,
      (error) => {
        console.error("wis auction subscription failed", error);
        setLoadError("경매 정보를 불러오지 못했습니다. 새로고침해 주세요.");
      },
    );
    const stopBids = subscribeMyWisAuctionBids(
      semesterId,
      uid,
      setMyBids,
      (error) => console.error("wis auction bids subscription failed", error),
    );
    return () => {
      stopAuctions();
      stopBids();
    };
  }, [visible, semesterId, uid]);

  // 모집 중 경매는 시각이 없어(0) 1초 시계가 필요 없다.
  const ticking =
    Boolean(auctions?.some((auction) => auction.status !== "RECRUITING")) &&
    visible;
  useEffect(() => {
    if (!ticking) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);

  const myBidOf = useMemo(
    () => new Map(myBids.map((bid) => [bid.auctionId, bid])),
    [myBids],
  );

  // 처음 보는 낙찰은 한 번만 축하한다.
  useEffect(() => {
    const seen = readSeenWins();
    const fresh = myBids.find(
      (bid) => bid.status === "WON" && !seen.has(bid.id),
    );
    if (!fresh) return;
    seen.add(fresh.id);
    try {
      localStorage.setItem(
        SEEN_WINS_KEY,
        JSON.stringify([...seen].slice(-100)),
      );
    } catch {
      /* 저장하지 못해도 축하 화면은 보여 준다. */
    }
    setCelebrate(fresh);
    walletChanged.current();
  }, [myBids]);

  // 밀린 입찰·취소된 경매의 보증금은 서버가 같은 트랜잭션에서 돌려주므로 잔액을 다시 읽는다.
  useEffect(() => {
    const previous = bidStatuses.current;
    const refunded = myBids.some(
      (bid) =>
        (bid.status === "OUTBID" || bid.status === "REFUNDED") &&
        previous.has(bid.id) &&
        previous.get(bid.id) !== bid.status,
    );
    bidStatuses.current = new Map(myBids.map((bid) => [bid.id, bid.status]));
    if (refunded) walletChanged.current();
  }, [myBids]);

  // 마감이 지난 경매는 입찰한 학생의 화면만 정산을 앞당긴다(낙찰권 학생 먼저, 서버가 시각을 다시 확인).
  // 누가 먼저 확정하면 진행 중 목록에서 빠지므로 남은 요청은 보내지 않는다. 나머지는 예약 정산이 맡는다.
  // 모집 중(RECRUITING) 경매는 마감 시각이 없어 phase가 CLOSING이 되지 않으므로 건너뛴다.
  // 참여만 하고 입찰하지 않은(JOINED) 학생도 정산 요청을 보내지 않는다.
  useEffect(() => {
    if (!auctions) return;
    for (const auction of auctions) {
      if (wisAuctionPhase(auction, nowMs) !== "CLOSING") continue;
      const mine = myBidOf.get(auction.id);
      if (!mine || mine.status === "JOINED") continue;
      const asked = settleAsked.current[auction.id] || 0;
      if (asked >= 2) continue;
      const due =
        auction.endAtMs +
        1500 +
        (mine.status === "LEADING" ? 0 : 4000) +
        asked * 8000;
      if (nowMs < due) continue;
      settleAsked.current[auction.id] = asked + 1;
      window.setTimeout(
        () => {
          const current = latestAuctions.current?.find(
            (item) => item.id === auction.id,
          );
          if (!current || Date.now() < current.endAtMs) return;
          settleDueWisAuction(config, auction.id).catch((error) =>
            console.warn("wis auction settle request failed", error),
          );
        },
        Math.floor(Math.random() * 2500),
      );
    }
  }, [auctions, nowMs, config, myBidOf]);

  // 진행 중 → 시작 전 → 모집 중(시각 없음) 순서다.
  const sorted = useMemo(
    () =>
      [...(auctions || [])].sort((a, b) => {
        const rank = (auction: WisAuction) => {
          const phase = wisAuctionPhase(auction, nowMs);
          return phase === "RECRUITING" ? 2 : phase === "UPCOMING" ? 1 : 0;
        };
        return rank(a) - rank(b) || a.endAtMs - b.endAtMs;
      }),
    [auctions, nowMs],
  );

  const wonBids = myBids.filter((bid) => bid.status === "WON");

  const submitBid = async (auction: WisAuction, amount: number) => {
    if (biddingId || joiningId) return;
    const accepted = await confirm({
      title: `${formatWisAmount(amount)}로 입찰할까요?`,
      message:
        "입찰 금액은 보증금으로 바로 빠집니다. 더 높은 입찰에 밀리면 곧바로 돌려받고, 마감 때 낙찰권 안에 있으면 그대로 결제됩니다.",
      confirmLabel: "입찰하기",
    });
    if (!accepted) return;
    const previous = pendingRequest.current[auction.id];
    const requestId =
      previous && previous.amount === amount
        ? previous.requestId
        : newWisRequestId();
    pendingRequest.current[auction.id] = { amount, requestId };
    setBiddingId(auction.id);
    try {
      const result = await placeWisAuctionBid(config, {
        auctionId: auction.id,
        amount,
        requestId,
      });
      delete pendingRequest.current[auction.id];
      setAmounts((current) => {
        const next = { ...current };
        delete next[auction.id];
        return next;
      });
      showToast({
        tone: "success",
        title: `입찰 완료 · 패들 ${result.paddle}`,
        message: result.extended
          ? "마감 직전 입찰이라 경매가 2분 연장됐습니다."
          : `${formatWisAmount(amount)}로 낙찰권에 들어갔습니다.`,
      });
      onWalletChanged();
    } catch (error) {
      const failure = error as { details?: { reason?: string } };
      // 서버가 거절한 입찰은 같은 요청 번호를 다시 쓸 이유가 없다.
      if (failure?.details?.reason) delete pendingRequest.current[auction.id];
      showToast({
        tone: "warning",
        title: "입찰하지 못했습니다.",
        message: wisAuctionErrorMessage(
          error,
          "연결 상태를 확인한 뒤 다시 시도해 주세요.",
        ),
      });
    } finally {
      setBiddingId("");
    }
  };

  // 참여 신청: 서버가 패들 번호를 주고, 내 입찰자 문서(JOINED)는 구독으로 들어온다.
  const submitJoin = async (auction: WisAuction) => {
    if (joiningId || biddingId) return;
    setJoiningId(auction.id);
    try {
      const result = await joinWisAuction(config, auction.id);
      setJoinedIds((current) =>
        current.includes(auction.id) ? current : [...current, auction.id],
      );
      showToast({
        tone: "success",
        title: result.paddle
          ? `경매 참여 · 패들 ${result.paddle}`
          : "경매에 참여했어요",
        message:
          auction.status === "RECRUITING"
            ? "선생님이 경매를 시작하면 입찰할 수 있어요."
            : "이제 입찰할 수 있어요.",
      });
    } catch (error) {
      showToast({
        tone: "warning",
        title: "경매에 참여하지 못했습니다.",
        message: wisAuctionErrorMessage(
          error,
          "연결 상태를 확인한 뒤 다시 시도해 주세요.",
        ),
      });
    } finally {
      setJoiningId("");
    }
  };

  const loadHistory = async () => {
    if (historyLoading) return;
    setHistoryLoading(true);
    try {
      setHistory(await fetchSettledWisAuctions(semesterId));
    } catch (error) {
      console.error("wis auction history failed", error);
      showToast({
        tone: "error",
        title: "지난 경매를 불러오지 못했습니다.",
        message: "잠시 후 다시 시도해 주세요.",
      });
    } finally {
      setHistoryLoading(false);
    }
  };

  return (
    <section className="wis-auction" aria-label="위스 경매">
      <div className="wis-auction-head">
        <h2>
          <i className="fas fa-gavel" aria-hidden="true" /> 위스 경매장
          <InfoHelp
            label="경매 방법"
            sections={[
              {
                rows: [
                  {
                    label: "참여",
                    content:
                      "모집 중인 경매는 참여하기를 누른 학생만 입찰합니다. 선생님이 경매를 시작하면 입찰이 열립니다.",
                  },
                  {
                    label: "입찰",
                    content:
                      "최소 입찰가 이상이면 언제든 입찰할 수 있습니다. 입찰 금액은 보증금으로 빠지고, 더 높은 입찰에 밀리면 바로 돌려받습니다.",
                  },
                  {
                    label: "호가 단위",
                    content:
                      "500 미만 20 · 1,000 미만 50 · 3,000 미만 100 · 5,000 미만 200 · 10,000 미만 250 · 그 이상 500부터 올라갑니다.",
                  },
                  {
                    label: "마감 연장",
                    content:
                      "마감 2분 안에 입찰이 들어오면 그때부터 2분 연장됩니다(최대 30분).",
                  },
                  {
                    label: "낙찰",
                    content:
                      "마감 때 낙찰권 안에 있으면 낙찰입니다. 같은 금액이면 먼저 입찰한 사람이 앞섭니다. 낙찰 상품은 구매 내역에서 확인합니다.",
                  },
                  {
                    label: "패들 번호",
                    content:
                      "경매마다 붙는 익명 번호입니다. 다른 학생에게 이름은 보이지 않습니다.",
                  },
                ],
              },
            ]}
          />
        </h2>
        <span className="wis-auction-balance">
          보유 <strong>{formatWisAmount(balance)}</strong>
        </span>
      </div>

      {wonBids.length > 0 && (
        <div className="wis-auction-won" role="status">
          <span>
            <i className="fas fa-trophy" aria-hidden="true" /> 낙찰{" "}
            {wonBids.length}건
            <small>
              {wonBids
                .map(
                  (bid) =>
                    `${bid.productName || "상품"} ${formatWisAmount(bid.amount)}`,
                )
                .join(" · ")}
            </small>
          </span>
          <button
            type="button"
            className="wis-shop-button"
            onClick={onOpenOrders}
          >
            구매 내역
          </button>
        </div>
      )}

      {loadError ? (
        <p className="wis-auction-error" role="alert">
          {loadError}
        </p>
      ) : auctions === null ? (
        <p className="wis-auction-empty">경매를 불러오는 중입니다.</p>
      ) : sorted.length === 0 ? (
        <p className="wis-auction-empty">지금 열린 경매가 없습니다.</p>
      ) : (
        <ol className="wis-auction-lots">
          {sorted.map((auction, index) => (
            <AuctionLot
              key={auction.id}
              lot={index + 1}
              auction={auction}
              myBid={myBidOf.get(auction.id) || null}
              nowMs={nowMs}
              balance={balance}
              amount={amounts[auction.id]}
              onAmountChange={(value) =>
                setAmounts((current) => ({ ...current, [auction.id]: value }))
              }
              busy={biddingId === auction.id || joiningId === auction.id}
              locked={
                Boolean(biddingId || joiningId) &&
                biddingId !== auction.id &&
                joiningId !== auction.id
              }
              joining={joiningId === auction.id}
              justJoined={joinedIds.includes(auction.id)}
              onBid={(value) => void submitBid(auction, value)}
              onJoin={() => void submitJoin(auction)}
            />
          ))}
        </ol>
      )}

      <div className="wis-auction-history">
        {history === null ? (
          <button
            type="button"
            className="wis-shop-button"
            disabled={historyLoading}
            onClick={() => void loadHistory()}
          >
            {historyLoading ? "불러오는 중…" : "지난 경매 결과"}
          </button>
        ) : (
          <>
            <h3>지난 경매</h3>
            {history.length === 0 ? (
              <p className="wis-auction-empty">아직 끝난 경매가 없습니다.</p>
            ) : (
              <ul>
                {history.map((auction) => (
                  <li key={auction.id}>
                    <strong>{auction.productName}</strong>
                    <span>
                      {auction.winners.length
                        ? auction.winners
                            .map(
                              (winner) =>
                                `패들 ${winner.paddle} ${formatWisAmount(winner.amount)}`,
                            )
                            .join(" · ")
                        : "유찰"}
                    </span>
                    <small>
                      입찰 {auction.bidCount}회 · {auction.bidderCount}명 ·{" "}
                      {formatClock(auction.endAtMs)}
                    </small>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      {celebrate && (
        <div
          className="wis-auction-celebrate"
          role="dialog"
          aria-modal="true"
          aria-label="낙찰"
          onClick={() => setCelebrate(null)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setCelebrate(null);
          }}
        >
          <div className="wis-auction-celebrate__card">
            <div className="wis-auction-confetti" aria-hidden="true">
              {CONFETTI.map((piece) => (
                <span key={piece} style={{ ["--i" as string]: piece }} />
              ))}
            </div>
            <span className="wis-auction-celebrate__stamp">낙찰!</span>
            <strong>{celebrate.productName || "경매 상품"}</strong>
            <p>
              패들 {celebrate.paddle} · {formatWisAmount(celebrate.amount)}
            </p>
            <div className="wis-auction-celebrate__actions">
              <button
                type="button"
                className="wis-shop-button"
                onClick={() => setCelebrate(null)}
              >
                닫기
              </button>
              <button
                type="button"
                className="wis-shop-button wis-shop-button--primary"
                autoFocus
                onClick={(event) => {
                  event.stopPropagation();
                  setCelebrate(null);
                  onOpenOrders();
                }}
              >
                구매 내역 보기
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function AuctionLot({
  lot,
  auction,
  myBid,
  nowMs,
  balance,
  amount,
  onAmountChange,
  busy,
  locked,
  joining,
  justJoined,
  onBid,
  onJoin,
}: {
  lot: number;
  auction: WisAuction;
  myBid: WisAuctionMyBid | null;
  nowMs: number;
  balance: number;
  amount: number | undefined;
  onAmountChange: (value: number) => void;
  busy: boolean;
  locked: boolean;
  joining: boolean;
  justJoined: boolean;
  onBid: (amount: number) => void;
  onJoin: () => void;
}) {
  const phase = wisAuctionPhase(auction, nowMs);
  const recruiting = phase === "RECRUITING";
  // 참여 신청이 필요한 경매에서 아직 입찰자 문서가 없으면 입찰 대신 참여 버튼을 보인다.
  const needsJoin =
    !myBid &&
    !justJoined &&
    (recruiting || (auction.participantsOnly && phase !== "CLOSING"));
  const minimum = wisMinimumBid(auction);
  const chosen = amount ?? minimum;
  const top = auction.standing[0]?.amount || 0;
  const leftMs =
    phase === "UPCOMING"
      ? auction.startAtMs - nowMs
      : Math.max(0, auction.endAtMs - nowMs);
  const closingSoon = phase === "LIVE" && leftMs <= SOFT_CLOSE_MS;
  const leading = myBid?.status === "LEADING";
  const outbid = myBid?.status === "OUTBID";
  const won = myBid?.status === "WON";
  const joined = myBid?.status === "JOINED";
  const canBid =
    phase === "LIVE" &&
    !leading &&
    !busy &&
    !locked &&
    chosen >= minimum &&
    chosen <= balance;
  const quick = [1, 2, 4].map((steps) => wisBidSteps(minimum, steps));
  const cutLine =
    auction.quantity > 1 && auction.standing.length >= auction.quantity
      ? auction.standing[auction.standing.length - 1].amount
      : 0;
  const image = auction.previewImageUrl || auction.imageUrl;
  const priceKey = `${top}:${auction.bidCount}`;
  const extendedKey = auction.extensionCount;

  return (
    <li
      className={`wis-auction-lot${closingSoon ? " is-closing" : ""}${
        leading ? " is-leading" : ""
      }${outbid ? " is-outbid" : ""}`}
    >
      <div className="wis-auction-lot__photo">
        {image ? (
          <img src={image} alt="" loading="lazy" decoding="async" />
        ) : (
          <i className="fas fa-gift" aria-hidden="true" />
        )}
        <span className="wis-auction-lot__number">LOT {lot}</span>
      </div>
      <div className="wis-auction-lot__body">
        <div className="wis-auction-lot__title">
          <h3>{auction.productName}</h3>
          <span className={`wis-auction-phase is-${phase.toLowerCase()}`}>
            {recruiting
              ? "모집 중"
              : phase === "UPCOMING"
                ? "시작 전"
                : phase === "CLOSING"
                  ? "낙찰 확정 중"
                  : closingSoon
                    ? "마감 임박"
                    : "진행 중"}
          </span>
        </div>
        {auction.note && (
          <p className="wis-auction-lot__note">{auction.note}</p>
        )}

        <div className="wis-auction-lot__board">
          <div>
            <span>{top ? "현재가" : "시작가"}</span>
            <strong key={priceKey} className="wis-auction-price">
              {formatWisAmount(top || auction.startPrice)}
            </strong>
          </div>
          {recruiting ? (
            <div>
              <span>참여</span>
              <strong className="wis-auction-timer">
                {auction.participantCount.toLocaleString("ko-KR")}명
              </strong>
            </div>
          ) : (
            <div>
              <span>{phase === "UPCOMING" ? "시작까지" : "남은 시간"}</span>
              <strong
                className="wis-auction-timer"
                aria-live={closingSoon ? "polite" : "off"}
              >
                {phase === "CLOSING" ? "00:00" : formatLeft(leftMs)}
              </strong>
            </div>
          )}
        </div>

        <p className="wis-auction-lot__facts">
          <span>
            {auction.quantity > 1
              ? `${auction.quantity}개 · 상위 ${auction.quantity}명 낙찰`
              : "1개"}
          </span>
          {!recruiting && auction.participantsOnly && (
            <span>참여 {auction.participantCount}명</span>
          )}
          {!recruiting && (
            <span>
              입찰 {auction.bidCount}회 · {auction.bidderCount}명
            </span>
          )}
          {auction.listPrice > 0 && (
            <span>정가 {formatWisAmount(auction.listPrice)}</span>
          )}
          {cutLine > 0 && <span>낙찰선 {formatWisAmount(cutLine)}</span>}
          {extendedKey > 0 && (
            <span key={extendedKey} className="wis-auction-extended">
              연장 {extendedKey}회
            </span>
          )}
        </p>
        {!recruiting && (
          <p className="wis-auction-lot__clock">
            {phase === "UPCOMING"
              ? `${formatClock(auction.startAtMs)} 시작 · ${formatClock(auction.endAtMs)} 마감`
              : `${formatClock(auction.endAtMs)} 마감`}
          </p>
        )}

        {myBid && (
          <p className={`wis-auction-mine is-${myBid.status.toLowerCase()}`}>
            <span>내 패들 {myBid.paddle}</span>
            {joined && (
              <strong>{recruiting ? "참여함" : "참여함 · 아직 입찰 전"}</strong>
            )}
            {leading && (
              <strong>
                <i className="fas fa-crown" aria-hidden="true" /> 낙찰권 안 ·{" "}
                {formatWisAmount(myBid.amount)}
              </strong>
            )}
            {outbid && <strong>더 높은 입찰에 밀렸어요 · 보증금 환불됨</strong>}
            {won && (
              <strong>
                <i className="fas fa-trophy" aria-hidden="true" /> 낙찰 ·{" "}
                {formatWisAmount(myBid.amount)}
              </strong>
            )}
          </p>
        )}

        {needsJoin && (
          <button
            type="button"
            className="wis-shop-button wis-shop-button--primary wis-auction-join"
            disabled={busy || locked}
            onClick={onJoin}
          >
            {joining ? "참여 신청 중…" : "참여하기"}
          </button>
        )}

        {phase === "LIVE" && !leading && !won && !needsJoin && (
          <div className="wis-auction-bid">
            <div
              className="wis-auction-quick"
              role="group"
              aria-label="빠른 입찰 금액"
            >
              {quick.map((value, index) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={chosen === value}
                  disabled={busy || locked}
                  onClick={() => onAmountChange(value)}
                >
                  <small>
                    {index === 0 ? "최소" : `+${[0, 1, 3][index]}호가`}
                  </small>
                  {value.toLocaleString("ko-KR")}
                </button>
              ))}
            </div>
            <div className="wis-auction-bid__row">
              <div className="wis-shop-quantity-control">
                <button
                  type="button"
                  className="wis-shop-icon-button"
                  aria-label="한 호가 내리기"
                  disabled={busy || locked || chosen <= minimum}
                  onClick={() => {
                    let lower = minimum;
                    while (lower + wisBidIncrement(lower) < chosen)
                      lower += wisBidIncrement(lower);
                    onAmountChange(lower);
                  }}
                >
                  −
                </button>
                <input
                  aria-label="입찰 금액"
                  type="number"
                  inputMode="numeric"
                  min={minimum}
                  step={wisBidIncrement(chosen)}
                  value={chosen || ""}
                  disabled={busy || locked}
                  onChange={(event) =>
                    onAmountChange(Math.floor(Number(event.target.value) || 0))
                  }
                />
                <button
                  type="button"
                  className="wis-shop-icon-button"
                  aria-label="한 호가 올리기"
                  disabled={busy || locked}
                  onClick={() =>
                    onAmountChange(
                      chosen < minimum
                        ? minimum
                        : chosen + wisBidIncrement(chosen),
                    )
                  }
                >
                  +
                </button>
              </div>
              <button
                type="button"
                className="wis-shop-button wis-shop-button--primary wis-auction-bid__submit"
                disabled={!canBid}
                onClick={() => onBid(chosen)}
              >
                {busy ? "입찰 중…" : `${chosen.toLocaleString("ko-KR")} 입찰`}
              </button>
            </div>
            {chosen < minimum ? (
              <p className="wis-auction-bid__hint" role="status">
                지금은 {formatWisAmount(minimum)}부터 입찰할 수 있어요.
              </p>
            ) : chosen > balance ? (
              <p className="wis-auction-bid__hint" role="status">
                {formatWisAmount(chosen - balance)}가 부족합니다.
              </p>
            ) : null}
          </div>
        )}

        {auction.recentBids.length > 0 && (
          <ol className="wis-auction-feed" aria-label="최근 입찰">
            {auction.recentBids.slice(0, 5).map((bid, index) => (
              <li
                key={`${bid.paddle}:${bid.amount}:${bid.atMs}`}
                className={index === 0 ? "is-latest" : undefined}
              >
                <span>
                  {myBid && bid.paddle === myBid.paddle
                    ? `패들 ${bid.paddle} (나)`
                    : `패들 ${bid.paddle}`}
                </span>
                <strong>{formatWisAmount(bid.amount)}</strong>
                <small>
                  {formatAgo(bid.atMs, nowMs)}
                  {bid.extended ? " · 연장!" : ""}
                </small>
              </li>
            ))}
          </ol>
        )}
      </div>
    </li>
  );
}
