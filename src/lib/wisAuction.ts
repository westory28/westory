import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  where,
  type DocumentData,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "./firebase";
import { getHistoryDictionaryCallable } from "./historyDictionarySession";
import { getYearSemester } from "./semesterScope";
import { withStudentWisPin } from "./studentWisStockPin";
import type { SystemConfig } from "../types";

type ScopeConfig = Pick<SystemConfig, "year" | "semester"> | null | undefined;

export interface WisAuctionStanding {
  paddle: number;
  amount: number;
  atMs: number;
}
export interface WisAuctionBidEntry extends WisAuctionStanding {
  extended?: boolean;
  outbidPaddle?: number;
}
export type WisAuctionStatus =
  | "RECRUITING"
  | "ACTIVE"
  | "SETTLED"
  | "CANCELLED";
export type WisAuctionPhase =
  | "RECRUITING"
  | "UPCOMING"
  | "LIVE"
  | "CLOSING"
  | "SETTLED"
  | "CANCELLED";
export interface WisAuction {
  id: string;
  semesterId: string;
  inventoryId: string;
  productId: string;
  productName: string;
  productDescription: string;
  imageUrl: string;
  previewImageUrl: string;
  note: string;
  quantity: number;
  startPrice: number;
  listPrice: number;
  startAtMs: number;
  endAtMs: number;
  originalEndAtMs: number;
  maxEndAtMs: number;
  status: WisAuctionStatus;
  /** 참여 신청한 학생만 입찰한다(예약 전환·교사 모집으로 연 경매). */
  participantsOnly: boolean;
  participantCount: number;
  reservationCount: number;
  standing: WisAuctionStanding[];
  recentBids: WisAuctionBidEntry[];
  winners: { paddle: number; amount: number }[];
  bidCount: number;
  bidderCount: number;
  extensionCount: number;
  stopSale: boolean;
  unsold: number;
  closedEarly: boolean;
  cancelReason: string;
  revision: number;
  settledAtMs: number;
}
export type WisAuctionBidderStatus =
  | "JOINED"
  | "LEADING"
  | "OUTBID"
  | "WON"
  | "REFUNDED";
export interface WisAuctionMyBid {
  id: string;
  auctionId: string;
  paddle: number;
  status: WisAuctionBidderStatus;
  amount: number;
  bids: number;
  orderId: string;
  productName: string;
}
export interface WisShopOptionGroup {
  groupId: string;
  name: string;
  items: { productId: string; label: string }[];
}
export interface WisShopLayout {
  revision: number;
  optionGroups: WisShopOptionGroup[];
}

const AUCTIONS = "semester_wis_auctions";
const BIDDERS = "semester_wis_auction_bidders";
const LAYOUTS = "semester_wis_shop_layouts";
const BOARDS = "semester_wis_reservation_boards";
const RESERVATIONS = "semester_wis_reservations";
const OPEN_STATUSES = ["ACTIVE", "RECRUITING"];

export const wisSemesterIdOf = (config: ScopeConfig) => {
  const { year, semester } = getYearSemester(config);
  return `${year}-${semester}`;
};

const ms = (value: unknown) =>
  value && typeof (value as { toMillis?: () => number }).toMillis === "function"
    ? (value as { toMillis: () => number }).toMillis()
    : 0;
const num = (value: unknown) =>
  Number.isFinite(Number(value)) ? Number(value) : 0;
const rows = (value: unknown) => (Array.isArray(value) ? value : []);

const toAuction = (id: string, data: DocumentData): WisAuction => ({
  id,
  semesterId: String(data.semesterId || ""),
  inventoryId: String(data.inventoryId || ""),
  productId: String(data.productId || ""),
  productName: String(data.productName || "상품"),
  productDescription: String(data.productDescription || ""),
  imageUrl: String(data.imageUrl || ""),
  previewImageUrl: String(data.previewImageUrl || ""),
  note: String(data.note || ""),
  quantity: Math.max(1, num(data.quantity)),
  startPrice: num(data.startPrice),
  listPrice: num(data.listPrice),
  startAtMs: ms(data.startAt),
  endAtMs: ms(data.endAt),
  originalEndAtMs: ms(data.originalEndAt),
  maxEndAtMs: ms(data.maxEndAt),
  status: (["RECRUITING", "ACTIVE", "SETTLED", "CANCELLED"].includes(
    data.status,
  )
    ? data.status
    : "CANCELLED") as WisAuctionStatus,
  participantsOnly: data.participantsOnly === true,
  participantCount: num(data.participantCount),
  reservationCount: num(data.reservationCount),
  standing: rows(data.standing).map((row) => ({
    paddle: num(row?.paddle),
    amount: num(row?.amount),
    atMs: ms(row?.at),
  })),
  recentBids: rows(data.recentBids).map((row) => ({
    paddle: num(row?.paddle),
    amount: num(row?.amount),
    atMs: ms(row?.at),
    extended: row?.extended === true,
    outbidPaddle: num(row?.outbidPaddle) || undefined,
  })),
  winners: rows(data.winners).map((row) => ({
    paddle: num(row?.paddle),
    amount: num(row?.amount),
  })),
  bidCount: num(data.bidCount),
  bidderCount: num(data.bidderCount),
  extensionCount: num(data.extensionCount),
  stopSale: data.stopSale === true,
  unsold: num(data.unsold),
  closedEarly: data.closedEarly === true,
  cancelReason: String(data.cancelReason || ""),
  revision: num(data.revision),
  settledAtMs: ms(data.settledAt),
});

const toMyBid = (id: string, data: DocumentData): WisAuctionMyBid => ({
  id,
  auctionId: String(data.auctionId || ""),
  paddle: num(data.paddle),
  status: (["JOINED", "LEADING", "OUTBID", "WON", "REFUNDED"].includes(
    data.status,
  )
    ? data.status
    : "OUTBID") as WisAuctionBidderStatus,
  amount: num(data.amount),
  bids: num(data.bids),
  orderId: String(data.orderId || ""),
  productName: String(data.productName || ""),
});

/** 실제 경매처럼 가격대가 오를수록 호가 단위가 커진다(서버와 같은 표). */
export const wisBidIncrement = (amount: number) => {
  if (amount < 500) return 20;
  if (amount < 1000) return 50;
  if (amount < 3000) return 100;
  if (amount < 5000) return 200;
  if (amount < 10000) return 250;
  if (amount < 20000) return 500;
  if (amount < 50000) return 1000;
  return 2500;
};

export const wisMinimumBid = (
  auction: Pick<WisAuction, "standing" | "quantity" | "startPrice">,
) => {
  if (auction.standing.length < auction.quantity) return auction.startPrice;
  const lowest = auction.standing[auction.standing.length - 1].amount;
  return lowest + wisBidIncrement(lowest);
};

/** n호가 위: 최소 입찰가에서 호가 단위를 n-1번 더 올린 금액. */
export const wisBidSteps = (minimum: number, steps: number) => {
  let amount = minimum;
  for (let index = 1; index < steps; index += 1)
    amount += wisBidIncrement(amount);
  return amount;
};

export const wisAuctionPhase = (
  auction: Pick<WisAuction, "status" | "startAtMs" | "endAtMs">,
  nowMs: number,
): WisAuctionPhase => {
  if (auction.status === "SETTLED") return "SETTLED";
  if (auction.status === "CANCELLED") return "CANCELLED";
  if (auction.status === "RECRUITING") return "RECRUITING";
  if (nowMs < auction.startAtMs) return "UPCOMING";
  return nowMs < auction.endAtMs ? "LIVE" : "CLOSING";
};

/** 모집 중·진행 중(예정·마감 대기 포함) 경매. 화면이 보일 때만 구독한다. */
export const subscribeActiveWisAuctions = (
  semesterId: string,
  onValue: (auctions: WisAuction[]) => void,
  onError: (error: unknown) => void,
): Unsubscribe =>
  onSnapshot(
    query(
      collection(db, AUCTIONS),
      where("semesterId", "==", semesterId),
      where("status", "in", OPEN_STATUSES),
    ),
    (snapshot) =>
      onValue(snapshot.docs.map((item) => toAuction(item.id, item.data()))),
    onError,
  );

/** 교사 화면: 이번 학기 경매 전체(취소·정산 포함). */
export const subscribeSemesterWisAuctions = (
  semesterId: string,
  onValue: (auctions: WisAuction[]) => void,
  onError: (error: unknown) => void,
): Unsubscribe =>
  onSnapshot(
    query(collection(db, AUCTIONS), where("semesterId", "==", semesterId)),
    (snapshot) =>
      onValue(snapshot.docs.map((item) => toAuction(item.id, item.data()))),
    onError,
  );

/** 내 입찰 상태(패들 번호·최고 입찰 여부·낙찰). 규칙상 본인 문서만 읽힌다. */
export const subscribeMyWisAuctionBids = (
  semesterId: string,
  uid: string,
  onValue: (bids: WisAuctionMyBid[]) => void,
  onError: (error: unknown) => void,
): Unsubscribe =>
  onSnapshot(
    query(
      collection(db, BIDDERS),
      where("studentUid", "==", uid),
      where("semesterId", "==", semesterId),
    ),
    (snapshot) =>
      onValue(snapshot.docs.map((item) => toMyBid(item.id, item.data()))),
    onError,
  );

/** 상점을 열 때 한 번: 경매 탭 표시와 상품 카드의 "경매 중·모집 중" 표시에 쓴다. */
export const fetchActiveWisAuctions = async (semesterId: string) => {
  const snapshot = await getDocs(
    query(
      collection(db, AUCTIONS),
      where("semesterId", "==", semesterId),
      where("status", "in", OPEN_STATUSES),
    ),
  );
  return snapshot.docs.map((item) => toAuction(item.id, item.data()));
};

export const fetchWisAuction = async (auctionId: string) => {
  const snapshot = await getDoc(doc(db, AUCTIONS, auctionId));
  return snapshot.exists() ? toAuction(snapshot.id, snapshot.data()) : null;
};

export const fetchSettledWisAuctions = async (semesterId: string) => {
  const snapshot = await getDocs(
    query(
      collection(db, AUCTIONS),
      where("semesterId", "==", semesterId),
      where("status", "==", "SETTLED"),
    ),
  );
  return snapshot.docs
    .map((item) => toAuction(item.id, item.data()))
    .sort((a, b) => b.endAtMs - a.endAtMs);
};

export const fetchWisShopLayout = async (
  semesterId: string,
): Promise<WisShopLayout> => {
  const snapshot = await getDoc(doc(db, LAYOUTS, semesterId));
  const data = snapshot.exists() ? snapshot.data() : {};
  return {
    revision: num(data.revision),
    optionGroups: rows(data.optionGroups).flatMap((group) =>
      group && typeof group.groupId === "string" && Array.isArray(group.items)
        ? [
            {
              groupId: group.groupId,
              name: String(group.name || ""),
              items: group.items
                .filter((item: unknown) =>
                  Boolean(
                    item &&
                    typeof (item as { productId?: unknown }).productId ===
                      "string",
                  ),
                )
                .map((item: { productId: string; label?: unknown }) => ({
                  productId: item.productId,
                  label: String(item.label || ""),
                })),
            },
          ]
        : [],
    ),
  };
};

export interface WisReservationBoard {
  inventoryId: string;
  productId: string;
  /** 지금 보증금이 묶인 예약자 수 */
  count: number;
  /** AUCTION: 예약자가 많아 경매로 넘어갔다(그 경매가 끝나면 다시 예약을 받는다). */
  status: "OPEN" | "AUCTION";
  auctionId: string;
}
export type WisReservationStatus =
  | "ACTIVE"
  | "CANCELLED"
  | "MOVED_TO_AUCTION"
  | "CONFIRMED"
  | "RELEASED";
export interface WisMyReservation {
  id: string;
  inventoryId: string;
  productId: string;
  /** 예약할 때의 상품 이름. 상품이 목록에서 빠져도 내 예약을 보여 줄 때 쓴다. */
  productName: string;
  status: WisReservationStatus;
  amount: number;
  auctionId: string;
}

/** 상점을 열 때 한 번: 예약 상품별 예약자 수와 경매 전환 여부. */
export const fetchWisReservationBoards = async (semesterId: string) => {
  const snapshot = await getDocs(
    query(collection(db, BOARDS), where("semesterId", "==", semesterId)),
  );
  return snapshot.docs.map(
    (item): WisReservationBoard => ({
      inventoryId: item.id,
      productId: String(item.data().productId || ""),
      count: Math.max(0, num(item.data().count)),
      status: item.data().status === "AUCTION" ? "AUCTION" : "OPEN",
      auctionId: String(item.data().auctionId || ""),
    }),
  );
};

/** 내 예약(규칙상 본인 문서만 읽힌다). */
export const fetchMyWisReservations = async (
  semesterId: string,
  uid: string,
) => {
  const snapshot = await getDocs(
    query(
      collection(db, RESERVATIONS),
      where("studentUid", "==", uid),
      where("semesterId", "==", semesterId),
    ),
  );
  return snapshot.docs.map(
    (item): WisMyReservation => ({
      id: item.id,
      inventoryId: String(item.data().inventoryId || ""),
      productId: String(item.data().productId || ""),
      productName: String(item.data().productName || ""),
      status: String(item.data().status || "CANCELLED") as WisReservationStatus,
      amount: num(item.data().amount),
      auctionId: String(item.data().auctionId || ""),
    }),
  );
};

const call = async <Result>(
  name: "manageWisShop" | "bidWisAuction",
  config: ScopeConfig,
  data: Record<string, unknown>,
) => {
  const send = await getHistoryDictionaryCallable<
    Record<string, unknown>,
    Result
  >(name, { reuseSessionProof: true });
  return (await send({ ...getYearSemester(config), ...data })).data;
};

export interface WisBidResult {
  auctionId: string;
  paddle: number;
  myStatus: WisAuctionBidderStatus | "";
  myAmount: number;
  balance: number;
  minimumBid: number;
  endAt: number;
  extended?: boolean;
  outbidPaddle?: number;
  duplicate?: boolean;
}

// 학생이 위스를 묶거나 돌려받는 동작(입찰·예약·예약 취소·경매 참여)은
// 위스 비밀번호 잠금 해제 토큰을 함께 보낸다.
const studentPinCall = <Result>(
  config: ScopeConfig,
  data: Record<string, unknown>,
) =>
  withStudentWisPin((pin) =>
    call<Result>("bidWisAuction", config, { ...data, _stockPin: pin }),
  );

export const placeWisAuctionBid = (
  config: ScopeConfig,
  data: { auctionId: string; amount: number; requestId: string },
) => studentPinCall<WisBidResult>(config, { action: "bid", ...data });

/** 마감 시각이 지난 경매를 앞당겨 정산한다(서버가 시각을 다시 확인한다). */
export const settleDueWisAuction = (config: ScopeConfig, auctionId: string) =>
  call<{ settled: boolean; status: string }>("bidWisAuction", config, {
    action: "settleDue",
    auctionId,
  });

export interface WisReserveResult {
  reservationId: string;
  status: WisReservationStatus | "";
  auctionId: string;
  reservationCount?: number;
  balance: number;
  duplicate?: boolean;
}
/** 예약: 정가를 보증금으로 맡긴다. 예약자가 5명을 넘으면 서버가 경매 모집으로 넘긴다. */
export const reserveWisProduct = (
  config: ScopeConfig,
  data: { inventoryId: string; requestId: string },
) => studentPinCall<WisReserveResult>(config, { action: "reserve", ...data });

export const cancelWisReservation = (
  config: ScopeConfig,
  inventoryId: string,
) =>
  studentPinCall<{ status: string; changed: boolean; balance: number }>(
    config,
    { action: "cancelReservation", inventoryId },
  );

/** 경매 참여 신청(모집 중이거나 진행 중일 때). 이미 참여했으면 그대로 성공한다. */
export const joinWisAuction = (config: ScopeConfig, auctionId: string) =>
  studentPinCall<{ joined: boolean; paddle: number; duplicate: boolean }>(
    config,
    { action: "joinAuction", auctionId },
  );

/** 교사: 경매 모집 열기. 시작은 startWisAuction으로 교사가 누른다. */
export const openWisAuction = (
  config: ScopeConfig,
  data: {
    requestId: string;
    inventoryId: string;
    startPrice: number;
    quantity: number;
    stopSale: boolean;
    note: string;
  },
) =>
  call<{ auctionId: string; created: boolean; refunded: number }>(
    "manageWisShop",
    config,
    { action: "openAuction", ...data },
  );

/** 교사: 모집 중인 경매를 지금 시작한다. */
export const startWisAuction = (
  config: ScopeConfig,
  data: { auctionId: string; startPrice: number; endAtMs: number },
) =>
  call<{ started: boolean; endAt: number }>("manageWisShop", config, {
    action: "startAuction",
    ...data,
  });

export interface WisReservationRow {
  reservationId: string;
  inventoryId: string;
  productId: string;
  productName: string;
  studentName: string;
  grade: string;
  class: string;
  number: string;
  amount: number;
  reservedAt: number;
}
export const listWisReservations = (config: ScopeConfig) =>
  call<{ reservations: WisReservationRow[] }>("manageWisShop", config, {
    action: "listReservations",
  });

/** 교사: 고른 예약을 판매 확정(승인된 주문)하고, releaseRest면 나머지 보증금을 돌려준다. */
export const resolveWisReservations = (
  config: ScopeConfig,
  data: { inventoryId: string; confirmIds: string[]; releaseRest: boolean },
) =>
  call<{ confirmed: number; released: number; remaining: number }>(
    "manageWisShop",
    config,
    { action: "resolveReservations", ...data },
  );

export const createWisAuction = (
  config: ScopeConfig,
  data: {
    requestId: string;
    inventoryId: string;
    startPrice: number;
    quantity: number;
    startAtMs: number | null;
    endAtMs: number;
    stopSale: boolean;
    note: string;
  },
) =>
  call<{ auctionId: string; created: boolean }>("manageWisShop", config, {
    action: "createAuction",
    ...data,
  });

export const updateWisAuction = (
  config: ScopeConfig,
  data: {
    auctionId: string;
    expectedRevision: number;
    startAtMs?: number;
    endAtMs: number;
    startPrice?: number;
    note?: string;
  },
) =>
  call<{ revision: number }>("manageWisShop", config, {
    action: "updateAuction",
    ...data,
  });

export const cancelWisAuction = (
  config: ScopeConfig,
  data: { auctionId: string; expectedRevision: number; reason: string },
) =>
  call<{ refunded: number }>("manageWisShop", config, {
    action: "cancelAuction",
    ...data,
  });

export const closeWisAuctionNow = (config: ScopeConfig, auctionId: string) =>
  call<{ settled: boolean; winnerCount: number }>("manageWisShop", config, {
    action: "closeAuction",
    auctionId,
  });

export interface WisAuctionBidderRow {
  bidderId: string;
  paddle: number;
  studentName: string;
  grade: string;
  class: string;
  number: string;
  status: WisAuctionBidderStatus;
  amount: number;
  bids: number;
  lastBidAt: number;
  orderId: string;
}
export const listWisAuctionBidders = (config: ScopeConfig, auctionId: string) =>
  call<{ bidders: WisAuctionBidderRow[] }>("manageWisShop", config, {
    action: "listBidders",
    auctionId,
  });

export const saveWisShopOptionGroups = (
  config: ScopeConfig,
  data: { expectedRevision: number; groups: WisShopOptionGroup[] },
) =>
  call<WisShopLayout>("manageWisShop", config, {
    action: "saveOptionGroups",
    ...data,
  });

export const newWisRequestId = () =>
  `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;

export const wisAuctionErrorMessage = (error: unknown, fallback: string) => {
  const failure = error as {
    code?: string;
    message?: string;
    details?: { reason?: string };
  };
  const reason = failure?.details?.reason || "";
  if (reason === "WIS_STOCK_PIN_REQUIRED")
    return "위스 비밀번호를 다시 입력해 주세요.";
  if (failure?.code === "wis-pin/cancelled")
    return "위스 비밀번호를 입력해야 진행할 수 있어요.";
  if (reason.startsWith("SESSION_"))
    return "로그인 세션을 확인하지 못했습니다. 새로고침한 뒤 다시 시도해 주세요.";
  // 서버가 돌려준 한국어 안내는 그대로 보여 준다(최소 입찰가·잔액 부족 등).
  if (reason && failure?.message && /[가-힣]/.test(failure.message))
    return failure.message;
  if (failure?.code === "functions/unauthenticated")
    return "로그인 세션을 확인하지 못했습니다. 새로고침한 뒤 다시 시도해 주세요.";
  if (failure?.code === "functions/aborted")
    return "동시에 입찰이 몰렸습니다. 잠시 뒤 다시 시도해 주세요.";
  return fallback;
};
