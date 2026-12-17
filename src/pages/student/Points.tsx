import { getStudentMenuLabel } from "../../constants/menus";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { cancelCanonicalPurchase } from "../../lib/pointEconomyAdapter";
import { latestWisWallet } from "../../lib/wisEconomyClient";
import { useAppDialog } from "../../components/common/AppDialogProvider";
import { useAppToast } from "../../components/common/AppToastProvider";
import {
  InlineLoading,
  LoadingOverlay,
} from "../../components/common/LoadingState";
import {
  POINT_HISTORY_FILTER_LABELS,
  STUDENT_POINT_TAB_LABELS,
} from "../../constants/pointLabels";
import { useAuth } from "../../contexts/AuthContext";
import { auth } from "../../lib/firebase";
import {
  notifyPointsUpdated,
  subscribePointsUpdated,
  subscribePointsForegroundRefresh,
} from "../../lib/appEvents";
import {
  createSecurePurchaseRequest,
  getPointPolicy,
  getPointRankManualAdjustEarnedPointsByUid,
  POINT_POLICY_FALLBACK,
} from "../../lib/points";
import {
  getStudentPointWallet as getPointWalletByUid,
  listStudentPointOrders as listPointOrders,
  listStudentPointProducts as listPointProducts,
  getStudentPointTransactionPage,
  getStudentPointHallOfFame as getWisHallOfFameSnapshot,
} from "../../lib/studentWis";
import {
  getPointRankDisplay,
  needsPointRankLegacyFallback,
} from "../../lib/pointRanks";
import { findWisHallOfFameEntryByUid } from "../../lib/wisHallOfFame";
import type {
  PointOrder,
  PointOrderStatus,
  PointProduct,
  PointTransaction,
  PointWallet,
  WisHallOfFameSnapshot,
} from "../../types";
import StudentPointHallOfFameTab from "./components/points/StudentPointHallOfFameTab";
import StudentPointOrdersTab from "./components/points/StudentPointOrdersTab";
import StudentPointShopTab from "./components/points/StudentPointShopTab";
import StudentWisAuctionView from "./components/points/StudentWisAuctionView";
import {
  cancelWisReservation,
  fetchActiveWisAuctions,
  fetchMyWisReservations,
  fetchWisReservationBoards,
  fetchWisShopLayout,
  newWisRequestId,
  reserveWisProduct,
  wisAuctionErrorMessage,
  wisSemesterIdOf,
  type WisAuction,
  type WisMyReservation,
  type WisReservationBoard,
  type WisShopOptionGroup,
} from "../../lib/wisAuction";
import StudentPointSummaryTab from "./components/points/StudentPointSummaryTab";
import StudentPointNavigation from "./components/points/StudentPointNavigation";
import StudentAvatarShopPage from "./components/points/StudentAvatarShopPage";
import { isStudentAvatarShop } from "../../lib/avatarRoutes";

type StudentPointTab = keyof typeof STUDENT_POINT_TAB_LABELS;
type HistoryFilter = keyof typeof POINT_HISTORY_FILTER_LABELS;
type OrderFilter = "all" | PointOrderStatus;
type DeferredLoadOptions = { force?: boolean; showLoading?: boolean };
type CoreLoadOptions = {
  showLoading?: boolean;
  setTransactionsFromCore?: boolean;
  force?: boolean;
};

const DEFAULT_WALLET: PointWallet = {
  uid: "",
  studentName: "",
  grade: "",
  class: "",
  number: "",
  balance: 0,
  earnedTotal: 0,
  rankEarnedTotal: 0,
  spentTotal: 0,
  adjustedTotal: 0,
  rankSnapshot: null,
  lastTransactionAt: null,
};

const isPurchaseTransaction = (type: PointTransaction["type"]) =>
  type === "purchase_hold" ||
  type === "purchase_confirm" ||
  type === "purchase_cancel";

const getTransactionCategory = (transaction: PointTransaction) => {
  if (transaction.delta > 0) return "earned";
  if (transaction.delta < 0) return "spent";
  return "all";
};

const normalizeSchoolField = (value: unknown) => {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const digits = raw.match(/\d+/)?.[0] || "";
  if (!digits) return raw;
  const parsed = Number(digits);
  return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : raw;
};

const Points: React.FC = () => {
  const {
    config,
    configReady,
    currentUser,
    authGeneration,
    userData,
    interfaceConfig,
    menuConfig,
  } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const activeTab: StudentPointTab =
    requestedTab === "hall-of-fame" ||
    requestedTab === "shop" ||
    requestedTab === "orders"
      ? requestedTab
      : "overview";
  // 경매장은 위스 상점 메뉴 안의 화면이다(메뉴 숨김·권한을 상점과 함께 따른다).
  const shopView =
    activeTab === "shop" && searchParams.get("view") === "auction"
      ? "auction"
      : "products";
  const titleTab = activeTab === "orders" ? "shop" : activeTab;
  const pageTitle = getStudentMenuLabel(
    menuConfig,
    titleTab === "overview"
      ? "/student/points"
      : `/student/points?tab=${titleTab}`,
    STUDENT_POINT_TAB_LABELS[titleTab],
  );
  const [wallet, setWallet] = useState<PointWallet | null>(null);
  const [transactions, setTransactions] = useState<PointTransaction[]>([]);
  const [historyCursor, setHistoryCursor] = useState("");
  const walletRevisionRef = useRef(0);
  const [products, setProducts] = useState<PointProduct[]>([]);
  const [optionGroups, setOptionGroups] = useState<WisShopOptionGroup[]>([]);
  const [activeAuctions, setActiveAuctions] = useState<WisAuction[]>([]);
  const [reservationBoards, setReservationBoards] = useState<
    WisReservationBoard[]
  >([]);
  const [myReservations, setMyReservations] = useState<WisMyReservation[]>([]);
  const [orders, setOrders] = useState<PointOrder[]>([]);
  const [policy, setPolicy] = useState(POINT_POLICY_FALLBACK);
  const [hallOfFame, setHallOfFame] = useState<WisHallOfFameSnapshot | null>(
    null,
  );
  const [rankManualAdjustPoints, setRankManualAdjustPoints] = useState(0);
  const [coreLoading, setLoading] = useState(true);
  const [coreOwner, setCoreOwner] = useState<object | null>(null);
  const [hallOwner, setHallOwner] = useState<object | null>(null);
  const [hallLoading, setHallLoading] = useState(false);
  const [hallErrorMessage, setHallErrorMessage] = useState("");
  const [hallLoadMs, setHallLoadMs] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [shopLoading, setShopLoading] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [shopLoaded, setShopLoaded] = useState(false);
  const [historyErrorMessage, setHistoryErrorMessage] = useState("");
  const [ordersErrorMessage, setOrdersErrorMessage] = useState("");
  const [shopErrorMessage, setShopErrorMessage] = useState("");
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");
  const [orderFilter, setOrderFilter] = useState<OrderFilter>("all");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [cancellingOrderId, setCancellingOrderId] = useState("");
  const { confirm } = useAppDialog();
  const [purchaseMemo, setPurchaseMemo] = useState("");
  const [purchaseSubmitting, setPurchaseSubmitting] = useState(false);
  const [purchaseRequestKey, setPurchaseRequestKey] = useState("");
  const [reservationSubmitting, setReservationSubmitting] = useState(false);
  // 한 번의 예약 시도 동안 같은 요청 번호를 쓴다(연결이 끊겨 다시 눌러도 한 번만 예약).
  const reservationRequestKeyRef = useRef("");
  const { showToast } = useAppToast();
  const coreLoadInFlightRef = useRef<object | null>(null);
  const hallLoadInFlightRef = useRef<object | null>(null);
  const historyLoadInFlightRef = useRef<object | null>(null);
  const ordersLoadInFlightRef = useRef<object | null>(null);
  const shopLoadInFlightRef = useRef<object | null>(null);

  const uid = currentUser?.uid || "";
  const scopeReady = Boolean(
    currentUser && configReady && config?.year && config?.semester,
  );
  const requestScope = useMemo(
    () => ({}),
    [currentUser, authGeneration, configReady, config?.year, config?.semester],
  );
  const currentScopeRef = useRef(requestScope);
  currentScopeRef.current = requestScope;
  const isCurrentScope = () => currentScopeRef.current === requestScope;

  useEffect(() => {
    if (requestedTab === "history") {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("tab");
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const loadCorePointData = async (includeTransactions: boolean) => {
    const [page, loadedPolicy] = await Promise.all([
      includeTransactions
        ? getStudentPointTransactionPage(config, uid)
        : getPointWalletByUid(config, uid).then((wallet) => ({
            wallet,
            transactions: [] as PointTransaction[],
            nextCursor: "",
          })),
      getPointPolicy(config),
    ]);
    const loadedWallet = page.wallet;
    const loadedRankManualAdjustPoints =
      isCurrentScope() &&
      loadedWallet &&
      needsPointRankLegacyFallback(loadedWallet)
        ? await getPointRankManualAdjustEarnedPointsByUid(config, uid)
        : 0;

    return {
      loadedWallet,
      loadedTransactions: page.transactions,
      nextCursor: page.nextCursor,
      loadedPolicy,
      loadedRankManualAdjustPoints,
    };
  };

  const loadHallOfFameData = async ({
    showLoading = true,
  }: DeferredLoadOptions = {}) => {
    if (
      !scopeReady ||
      !isCurrentScope() ||
      hallLoadInFlightRef.current === requestScope
    )
      return;
    hallLoadInFlightRef.current = requestScope;
    if (showLoading) setHallLoading(true);
    setHallErrorMessage("");
    setHallLoadMs(null);
    const started = performance.now();
    try {
      const snapshot = await getWisHallOfFameSnapshot(config);
      if (!isCurrentScope()) return;
      setHallOfFame(snapshot);
      setHallLoadMs(Math.round(performance.now() - started));
    } catch (error) {
      console.warn("Failed to load wis hall of fame snapshot:", error);
      if (isCurrentScope()) {
        setHallOfFame(null);
        setHallErrorMessage(
          "명예의 전당을 불러오지 못했습니다. 다시 시도해 주세요.",
        );
      }
    } finally {
      if (hallLoadInFlightRef.current === requestScope)
        hallLoadInFlightRef.current = null;
      if (isCurrentScope()) {
        setHallOwner(requestScope);
        setHallLoading(false);
      }
    }
  };

  const loadPointData = async ({
    showLoading = true,
    setTransactionsFromCore = true,
    force = false,
  }: CoreLoadOptions = {}) => {
    if (
      !scopeReady ||
      !isCurrentScope() ||
      (!force && coreLoadInFlightRef.current !== null)
    )
      return;

    const request = {};
    coreLoadInFlightRef.current = request;
    if (setTransactionsFromCore) historyLoadInFlightRef.current = null;
    if (showLoading) setLoading(true);
    setErrorMessage("");
    try {
      const {
        loadedWallet,
        loadedTransactions,
        loadedPolicy,
        loadedRankManualAdjustPoints,
        nextCursor,
      } = await loadCorePointData(setTransactionsFromCore);
      if (!isCurrentScope() || coreLoadInFlightRef.current !== request) return;
      if (Number(loadedWallet?.revision || 0) < walletRevisionRef.current)
        return;
      walletRevisionRef.current = Number(loadedWallet?.revision || 0);
      setWallet((previous) => latestWisWallet(previous, loadedWallet));
      if (setTransactionsFromCore) {
        setTransactions(loadedTransactions);
        setHistoryCursor(nextCursor);
        setHistoryLoading(false);
        setHistoryLoaded(true);
        setHistoryErrorMessage("");
      }
      setPolicy(loadedPolicy);
      setRankManualAdjustPoints(loadedRankManualAdjustPoints);
    } catch (error) {
      console.error("Failed to load student point data:", error);
      if (isCurrentScope() && coreLoadInFlightRef.current === request)
        setErrorMessage(
          "위스 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
        );
    } finally {
      if (isCurrentScope() && coreLoadInFlightRef.current === request) {
        coreLoadInFlightRef.current = null;
        setCoreOwner(requestScope);
        setLoading(false);
        if (setTransactionsFromCore) setHistoryLoading(false);
      }
    }
  };

  const loadHistoryData = async ({
    force = false,
    append = false,
  }: DeferredLoadOptions & { append?: boolean } = {}) => {
    if (
      !scopeReady ||
      !isCurrentScope() ||
      (!force && !append && historyLoaded) ||
      (append && !historyCursor) ||
      (!force && historyLoadInFlightRef.current !== null)
    )
      return;

    const request = {};
    historyLoadInFlightRef.current = request;
    setHistoryLoading(true);
    setHistoryErrorMessage("");
    try {
      const page = await getStudentPointTransactionPage(
        config,
        uid,
        append ? historyCursor : "",
      );
      if (!isCurrentScope() || historyLoadInFlightRef.current !== request)
        return;
      if (Number(page.wallet?.revision || 0) < walletRevisionRef.current)
        return;
      if (append && page.wallet?.revision !== wallet?.revision) {
        void loadPointData({ showLoading: false, force: true });
        return;
      }
      setTransactions((previous) =>
        append
          ? [
              ...new Map(
                [...previous, ...page.transactions].map((entry) => [
                  entry.id,
                  entry,
                ]),
              ).values(),
            ]
          : page.transactions,
      );
      setHistoryCursor(page.nextCursor);
      if (!append) {
        walletRevisionRef.current = Number(page.wallet?.revision || 0);
        setWallet((previous) => latestWisWallet(previous, page.wallet));
      }
      setHistoryLoaded(true);
    } catch (error) {
      console.error("Failed to load student point history:", error);
      if (isCurrentScope() && historyLoadInFlightRef.current === request)
        setHistoryErrorMessage(
          "위스 기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
        );
    } finally {
      if (isCurrentScope() && historyLoadInFlightRef.current === request) {
        historyLoadInFlightRef.current = null;
        setHistoryLoading(false);
      }
    }
  };

  const loadOrdersData = async ({
    force = false,
    showLoading = true,
  }: DeferredLoadOptions = {}) => {
    if (
      !scopeReady ||
      !isCurrentScope() ||
      (!force && ordersLoaded) ||
      ordersLoadInFlightRef.current === requestScope
    )
      return;

    ordersLoadInFlightRef.current = requestScope;
    if (showLoading) setOrdersLoading(true);
    setOrdersErrorMessage("");
    try {
      const loadedOrders = await listPointOrders(config, {
        uid,
        limitCount: 100,
      });
      if (!isCurrentScope()) return;
      setOrders(loadedOrders);
      setOrdersLoaded(true);
    } catch (error) {
      console.error("Failed to load student point orders:", error);
      if (isCurrentScope())
        setOrdersErrorMessage(
          "구매 내역을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
        );
    } finally {
      if (ordersLoadInFlightRef.current === requestScope)
        ordersLoadInFlightRef.current = null;
      if (isCurrentScope()) setOrdersLoading(false);
    }
  };

  const loadShopData = async ({
    force = false,
    showLoading = true,
  }: DeferredLoadOptions = {}) => {
    if (
      !scopeReady ||
      !isCurrentScope() ||
      (!force && shopLoaded) ||
      shopLoadInFlightRef.current === requestScope
    )
      return;

    shopLoadInFlightRef.current = requestScope;
    if (showLoading) setShopLoading(true);
    setShopErrorMessage("");
    try {
      const semesterId = wisSemesterIdOf(config);
      // 옵션 묶음·경매·예약 표시는 부가 정보라 실패해도 상품 목록은 보여 준다.
      const [loadedProducts, layout, auctions, boards, reservations] =
        await Promise.all([
          listPointProducts(config, true),
          fetchWisShopLayout(semesterId).catch((error) => {
            console.warn("Failed to load wis shop layout:", error);
            return null;
          }),
          fetchActiveWisAuctions(semesterId).catch((error) => {
            console.warn("Failed to load wis auctions:", error);
            return [] as WisAuction[];
          }),
          fetchWisReservationBoards(semesterId).catch((error) => {
            console.warn("Failed to load wis reservation boards:", error);
            return null;
          }),
          fetchMyWisReservations(semesterId, uid).catch((error) => {
            console.warn("Failed to load my wis reservations:", error);
            return null;
          }),
        ]);
      if (!isCurrentScope()) return;
      setProducts(loadedProducts);
      if (layout) setOptionGroups(layout.optionGroups);
      setActiveAuctions(auctions);
      if (boards) setReservationBoards(boards);
      if (reservations) setMyReservations(reservations);
      setShopLoaded(true);
    } catch (error) {
      console.error("Failed to load student point products:", error);
      if (isCurrentScope())
        setShopErrorMessage(
          "상품 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
        );
    } finally {
      if (shopLoadInFlightRef.current === requestScope)
        shopLoadInFlightRef.current = null;
      if (isCurrentScope()) setShopLoading(false);
    }
  };

  const refreshLoadedPointData = async () => {
    await Promise.all([
      loadPointData({
        showLoading: false,
        setTransactionsFromCore: true,
        force: true,
      }),
      ordersLoaded
        ? loadOrdersData({ force: true, showLoading: false })
        : Promise.resolve(),
      shopLoaded
        ? loadShopData({ force: true, showLoading: false })
        : Promise.resolve(),
    ]);
  };

  useEffect(() => {
    setWallet(null);
    setPolicy(POINT_POLICY_FALLBACK);
    setRankManualAdjustPoints(0);
    setHallOfFame(null);
    setCoreOwner(null);
    setHallOwner(null);
    setHallErrorMessage("");
    setHallLoadMs(null);
    setErrorMessage("");
    setHistoryLoading(false);
    setOrdersLoading(false);
    setShopLoading(false);
    setTransactions([]);
    setHistoryCursor("");
    walletRevisionRef.current = 0;
    coreLoadInFlightRef.current = null;
    historyLoadInFlightRef.current = null;
    setProducts([]);
    setOptionGroups([]);
    setActiveAuctions([]);
    setReservationBoards([]);
    setMyReservations([]);
    setOrders([]);
    setHistoryLoaded(false);
    setOrdersLoaded(false);
    setShopLoaded(false);
    setHistoryErrorMessage("");
    setOrdersErrorMessage("");
    setShopErrorMessage("");
    setSelectedProductId("");
    setPurchaseMemo("");
    setPurchaseRequestKey("");
    setCancellingOrderId("");
    setReservationSubmitting(false);
    reservationRequestKeyRef.current = "";

    setLoading(false);
  }, [requestScope]);

  useEffect(() => {
    if (!scopeReady) return;
    if (activeTab === "hall-of-fame") {
      void loadHallOfFameData();
      return;
    }
    if (coreOwner !== requestScope)
      void loadPointData({ setTransactionsFromCore: true });
    if (activeTab === "orders") {
      void loadOrdersData({ force: true });
    } else if (activeTab === "shop" && shopView === "products") {
      void loadShopData({ force: true });
      // 이미 산 품목 표시. 읽지 못해도 상점은 열리고 서버가 구매 때 거절한다.
      void loadOrdersData({ force: true });
    }
  }, [activeTab, shopView, requestScope]);

  useEffect(() => {
    if (!scopeReady) return undefined;
    return subscribePointsUpdated(() => {
      if (activeTab === "hall-of-fame")
        void loadHallOfFameData({ showLoading: false });
      else void refreshLoadedPointData();
    });
  }, [requestScope, activeTab, historyLoaded, ordersLoaded, shopLoaded]);

  useEffect(() => {
    if (!scopeReady || userData?.role !== "student") return;
    return subscribePointsForegroundRefresh(
      () => isCurrentScope() && auth.currentUser === currentUser,
    );
  }, [requestScope, userData?.role]);

  const safeWallet = wallet || DEFAULT_WALLET;
  const legacyUserData = (userData || null) as Record<string, unknown> | null;
  const currentHallOfFameEntry = useMemo(
    () =>
      currentUser?.uid
        ? findWisHallOfFameEntryByUid(hallOfFame, currentUser.uid)
        : null,
    [currentUser?.uid, hallOfFame],
  );
  const canonicalHallGradeKeys = Object.keys(
    hallOfFame?.gradeLeaderboardByGrade || {},
  );
  const canonicalHallClassKeys = Object.keys(
    hallOfFame?.classLeaderboardByClassKey || {},
  );
  const canonicalHallClassParts =
    canonicalHallClassKeys.length === 1
      ? canonicalHallClassKeys[0].split("-")
      : [];
  const [canonicalClassGrade, canonicalClass] =
    canonicalHallClassParts.length === 2 ? canonicalHallClassParts : [];
  const currentHallGrade = normalizeSchoolField(
    canonicalClassGrade ||
      (canonicalHallGradeKeys.length === 1 ? canonicalHallGradeKeys[0] : "") ||
      userData?.grade ||
      legacyUserData?.studentGrade ||
      safeWallet.grade ||
      currentHallOfFameEntry?.grade,
  );
  const currentHallClass = normalizeSchoolField(
    canonicalClass ||
      userData?.class ||
      legacyUserData?.studentClass ||
      safeWallet.class ||
      currentHallOfFameEntry?.class,
  );
  const rank = getPointRankDisplay({
    rankPolicy: policy.rankPolicy,
    wallet: safeWallet,
    earnedPointsFromTransactions: rankManualAdjustPoints,
  });
  const selectedProduct =
    products.find((item) => item.id === selectedProductId) || null;

  const filteredTransactions = useMemo(
    () =>
      transactions.filter((transaction) => {
        const typeKey = transaction.activityType || transaction.type;
        if (historyFilter === "all") return true;
        if (historyFilter === "earned")
          return getTransactionCategory(transaction) === "earned";
        if (historyFilter === "spent")
          return getTransactionCategory(transaction) === "spent";
        if (historyFilter === "purchase")
          return isPurchaseTransaction(transaction.type);
        return transaction.type === historyFilter || typeKey === historyFilter;
      }),
    [historyFilter, transactions],
  );

  const filteredOrders = useMemo(
    () =>
      orderFilter === "all"
        ? orders
        : orders.filter((order) => order.status === orderFilter),
    [orderFilter, orders],
  );

  const handleTabChange = (tab: StudentPointTab) => {
    setSearchParams(tab === "overview" ? {} : { tab });
  };

  const handleSelectProduct = (productId: string) => {
    setSelectedProductId(productId);
    setPurchaseMemo("");
    setPurchaseRequestKey(
      `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
    );
    reservationRequestKeyRef.current = "";
  };

  // 예약 상품: 정가를 보증금으로 맡기고 재고는 줄지 않는다. 6번째 예약이면 서버가 경매 모집으로 넘긴다.
  const handleReserveProduct = async () => {
    const inventoryId = selectedProduct?.inventoryId || "";
    if (!selectedProduct || !inventoryId || !uid || reservationSubmitting)
      return;
    const requestId = reservationRequestKeyRef.current || newWisRequestId();
    reservationRequestKeyRef.current = requestId;
    setReservationSubmitting(true);
    try {
      const result = await reserveWisProduct(config, {
        inventoryId,
        requestId,
      });
      if (!isCurrentScope()) return;
      reservationRequestKeyRef.current = "";
      if (result.status === "MOVED_TO_AUCTION") {
        // 경매로 넘어간 상품은 판매가 멈춰 목록에서 빠지므로 상세를 닫는다.
        setSelectedProductId("");
        setPurchaseMemo("");
        setPurchaseRequestKey("");
        showToast({
          tone: "info",
          title: "예약자가 5명을 넘어 경매로 넘어갔어요",
          message: "위스는 빠지지 않았어요. 위의 경매 탭에서 참여할 수 있어요.",
        });
      } else if (result.status === "ACTIVE") {
        // 상점을 다시 읽기 전에도 '예약 취소'가 보이도록 응답으로 먼저 바꿔 둔다.
        setMyReservations((current) => [
          ...current.filter((row) => row.inventoryId !== inventoryId),
          {
            id: result.reservationId,
            inventoryId,
            productId: selectedProduct.id,
            productName: selectedProduct.name,
            status: "ACTIVE",
            amount: Number(selectedProduct.price || 0),
            auctionId: "",
          },
        ]);
        if (typeof result.reservationCount === "number") {
          const count = result.reservationCount;
          setReservationBoards((current) => [
            ...current.filter((board) => board.inventoryId !== inventoryId),
            {
              inventoryId,
              productId: selectedProduct.id,
              count,
              status: "OPEN",
              auctionId: "",
            },
          ]);
        }
        showToast({
          tone: "success",
          title: "예약했어요",
          message: `${selectedProduct.name} 보증금을 맡겼어요. 예약을 취소하면 돌려받아요.`,
        });
      }
      notifyPointsUpdated();
    } catch (error) {
      console.error("Failed to reserve wis product:", error);
      if (!isCurrentScope()) return;
      const reason =
        (error as { details?: { reason?: string } })?.details?.reason || "";
      // 서버가 거절한 예약은 같은 요청 번호를 다시 쓸 이유가 없다.
      if (reason) reservationRequestKeyRef.current = "";
      showToast({
        tone: "warning",
        title: "예약하지 못했습니다.",
        message: wisAuctionErrorMessage(
          error,
          "연결 상태를 확인한 뒤 다시 시도해 주세요.",
        ),
      });
      // 화면이 서버와 달랐던 거절(이미 예약·경매 전환·판매 중지·재고 없음)만 상점을 다시 읽는다.
      if (
        [
          "WIS_RESERVATION_EXISTS",
          "WIS_RESERVATION_MOVED",
          "WIS_PRODUCT_INACTIVE",
          "WIS_INSUFFICIENT_STOCK",
        ].includes(reason)
      )
        void loadShopData({ force: true, showLoading: false });
      if (reason === "WIS_ITEM_LIMIT_REACHED")
        void loadOrdersData({ force: true, showLoading: false });
    } finally {
      if (isCurrentScope()) setReservationSubmitting(false);
    }
  };

  // hiddenInventoryId: 목록에서 빠진 상품의 예약을 상점 목록 위의 줄에서 취소할 때 넘어온다.
  const handleCancelReservation = async (hiddenInventoryId?: string) => {
    const inventoryId = hiddenInventoryId || selectedProduct?.inventoryId || "";
    if (!inventoryId || !uid || reservationSubmitting) return;
    if (hiddenInventoryId) {
      // 목록에서 빠진 상품은 다시 예약할 수 없으므로 한 번 더 묻는다.
      const reservation = myReservations.find(
        (row) => row.inventoryId === hiddenInventoryId,
      );
      if (
        !(await confirm({
          title: "예약을 취소할까요?",
          message:
            (reservation?.productName || "예약 상품") +
            " 예약을 취소하면 " +
            Number(reservation?.amount || 0).toLocaleString() +
            " 위스를 돌려받습니다.",
          confirmLabel: "취소하고 환불받기",
          tone: "warning",
        })) ||
        !isCurrentScope()
      )
        return;
    }
    setReservationSubmitting(true);
    try {
      const result = await cancelWisReservation(config, inventoryId);
      if (!isCurrentScope()) return;
      // 응답이 왔으면 서버에 묶인 예약이 없다. 상점을 다시 읽기 전에 줄을 먼저 지운다.
      if (hiddenInventoryId)
        setMyReservations((current) =>
          current.filter((row) => row.inventoryId !== hiddenInventoryId),
        );
      // 바뀐 것이 없으면 그사이 선생님 처리·경매 전환으로 예약 상태가 달라진 것이다.
      showToast(
        result.changed
          ? {
              tone: "success",
              title: "예약을 취소했어요",
              message: "맡긴 위스를 돌려받았어요.",
            }
          : result.status === "MOVED_TO_AUCTION"
            ? {
                tone: "info",
                title: "이미 경매로 넘어간 예약이에요",
                message:
                  "맡긴 위스는 돌려받았어요. 위의 경매 탭에서 참여할 수 있어요.",
              }
            : result.status === "CONFIRMED"
              ? {
                  tone: "info",
                  title: "이미 판매가 확정된 예약이에요",
                  message: "구매 내역에서 확인할 수 있어요.",
                }
              : result.status === "RELEASED"
                ? {
                    tone: "info",
                    title: "이미 돌려받은 예약이에요",
                    message: "맡긴 위스는 돌려받았어요.",
                  }
                : { tone: "info", title: "취소할 예약이 없어요" },
      );
      notifyPointsUpdated();
    } catch (error) {
      console.error("Failed to cancel wis reservation:", error);
      if (!isCurrentScope()) return;
      showToast({
        tone: "warning",
        title: "예약을 취소하지 못했습니다.",
        message: wisAuctionErrorMessage(
          error,
          "연결 상태를 확인한 뒤 다시 시도해 주세요.",
        ),
      });
    } finally {
      if (isCurrentScope()) setReservationSubmitting(false);
    }
  };

  const handlePurchaseRequest = async () => {
    if (!selectedProduct || !uid || purchaseSubmitting) return;

    setPurchaseSubmitting(true);
    try {
      const requestKey =
        purchaseRequestKey ||
        `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      setPurchaseRequestKey(requestKey);
      await createSecurePurchaseRequest({
        config,
        productId: selectedProduct.id,
        expectedPrice: selectedProduct.price,
        memo: purchaseMemo,
        requestKey,
      });
      if (!isCurrentScope()) return;
      setPurchaseMemo("");
      setSelectedProductId("");
      setPurchaseRequestKey("");
      showToast({
        tone: "success",
        title: "주문이 접수되었습니다.",
        message: `${selectedProduct.name} 주문이 접수되었습니다.`,
      });
      notifyPointsUpdated();
      setSearchParams({ tab: "orders" });
    } catch (error: any) {
      console.error("Failed to create point purchase request:", error);
      if (!isCurrentScope()) return;
      if (error?.details?.reason === "WIS_ITEM_LIMIT_REACHED")
        void loadOrdersData({ force: true, showLoading: false });
      if (error?.message?.includes("Insufficient point balance")) {
        showToast({
          tone: "warning",
          title: "구매 요청을 보낼 수 없습니다.",
          message: "보유 위스가 부족합니다.",
        });
      } else if (error?.message?.includes("out of stock")) {
        showToast({
          tone: "warning",
          title: "구매 요청을 보낼 수 없습니다.",
          message: "선택한 상품의 재고가 없습니다.",
        });
      } else {
        showToast({
          tone: "error",
          title: "구매 요청에 실패했습니다.",
          message:
            error?.message || "주문을 처리하지 못했습니다. 다시 시도해 주세요.",
        });
      }
    } finally {
      if (isCurrentScope()) setPurchaseSubmitting(false);
    }
  };

  const handleCancelOrder = async (order: PointOrder) => {
    if (cancellingOrderId) return;
    if (
      !(await confirm({
        title: "주문을 취소할까요?",
        message:
          order.productName +
          " 주문을 취소하면 " +
          order.priceSnapshot.toLocaleString() +
          " 위스를 돌려받습니다.",
        confirmLabel: "취소하고 환불받기",
        tone: "warning",
      }))
    )
      return;
    setCancellingOrderId(order.id);
    try {
      await cancelCanonicalPurchase(config, order.id);
      if (!isCurrentScope()) return;
      showToast({
        tone: "success",
        title: "주문 취소 완료",
        message: "주문을 취소하고 위스를 돌려받았습니다.",
      });
      notifyPointsUpdated();
    } catch (error: any) {
      if (!isCurrentScope()) return;
      showToast({
        tone: "error",
        title: "주문 취소 실패",
        message:
          error?.message || "주문을 취소하지 못했습니다. 다시 시도해 주세요.",
      });
    } finally {
      if (isCurrentScope()) setCancellingOrderId("");
    }
  };

  const isHallOfFameTab = activeTab === "hall-of-fame";
  const loading = coreLoading || coreOwner !== requestScope;
  const activeTabLoading =
    (activeTab === "orders" && ordersLoading) ||
    (activeTab === "shop" && shopView === "products" && shopLoading);
  const activeTabErrorMessage =
    activeTab === "orders"
      ? ordersErrorMessage
      : activeTab === "shop" && shopView === "products"
        ? shopErrorMessage
        : "";
  const activeTabLoadingMessage =
    activeTab === "orders"
      ? "구매 내역을 불러오는 중입니다."
      : activeTab === "shop"
        ? "상품 목록을 불러오는 중입니다."
        : "";

  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      {(purchaseSubmitting || reservationSubmitting || !!cancellingOrderId) && (
        <LoadingOverlay />
      )}
      <main
        data-hall-load-ms={
          isHallOfFameTab && hallOwner === requestScope
            ? (hallLoadMs ?? undefined)
            : undefined
        }
        className={`ws-page flex-1 ${
          isHallOfFameTab ? "" : "ws-page--reading"
        }`}
      >
        {activeTab === "shop" || activeTab === "orders" ? (
          <StudentPointNavigation
            activeTab={
              activeTab === "shop" && shopView === "auction"
                ? "auction"
                : activeTab
            }
            pageTitle={pageTitle}
            liveAuctions={activeAuctions.length}
          />
        ) : (
          <header className="ws-page-header mb-4">
            <h1>{pageTitle}</h1>
          </header>
        )}

        <div className="min-w-0">
          {!isHallOfFameTab && loading && (
            <InlineLoading
              message="위스 정보를 불러오는 중입니다."
              showWarning
            />
          )}

          {!isHallOfFameTab && !loading && !!errorMessage && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-5 py-4 text-sm font-bold text-red-700">
              {errorMessage}
              <button
                type="button"
                className="ml-3 min-h-11 underline"
                onClick={() => void loadPointData({ force: true })}
              >
                다시 불러오기
              </button>
            </div>
          )}

          {!loading && !errorMessage && activeTabLoading && (
            <InlineLoading message={activeTabLoadingMessage} showWarning />
          )}

          {!loading &&
            !errorMessage &&
            !activeTabLoading &&
            !!activeTabErrorMessage && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-5 py-4 text-sm font-bold text-red-700">
                {activeTabErrorMessage}
              </div>
            )}

          {!loading &&
            !errorMessage &&
            !activeTabLoading &&
            !activeTabErrorMessage &&
            activeTab === "overview" && (
              <StudentPointSummaryTab
                wallet={safeWallet}
                rank={rank}
                historyFilter={historyFilter}
                transactions={filteredTransactions}
                historyLoading={historyLoading}
                historyErrorMessage={historyErrorMessage}
                historyHasMore={!!historyCursor}
                onLoadMoreHistory={() => void loadHistoryData({ append: true })}
                onRetryHistory={() => void loadHistoryData({ force: true })}
                onHistoryFilterChange={setHistoryFilter}
              />
            )}

          {isHallOfFameTab &&
            (!scopeReady || hallLoading || hallOwner !== requestScope ? (
              <InlineLoading
                message="명예의 전당을 불러오는 중입니다."
                showWarning
              />
            ) : hallErrorMessage ? (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-5 py-4 text-sm font-bold text-red-700"
              >
                {hallErrorMessage}{" "}
                <button
                  type="button"
                  className="min-h-11 underline"
                  onClick={() => void loadHallOfFameData()}
                >
                  다시 불러오기
                </button>
              </div>
            ) : (
              <StudentPointHallOfFameTab
                key={`${uid}:${authGeneration}:${config?.year}:${config?.semester}`}
                snapshot={hallOfFame}
                hallOfFameConfig={interfaceConfig?.hallOfFame}
                currentGrade={currentHallGrade}
                currentClass={currentHallClass}
              />
            ))}

          {!loading &&
            !errorMessage &&
            !activeTabLoading &&
            !activeTabErrorMessage &&
            activeTab === "shop" &&
            shopView === "auction" && (
              <StudentWisAuctionView
                key={`${uid}:${authGeneration}:${config?.year}:${config?.semester}`}
                config={config}
                semesterId={wisSemesterIdOf(config)}
                uid={uid}
                balance={Number(safeWallet.balance || 0)}
                onWalletChanged={() =>
                  void loadPointData({
                    showLoading: false,
                    setTransactionsFromCore: true,
                    force: true,
                  })
                }
                onOpenOrders={() => handleTabChange("orders")}
              />
            )}

          {!loading &&
            !errorMessage &&
            !activeTabLoading &&
            !activeTabErrorMessage &&
            activeTab === "shop" &&
            shopView === "products" && (
              <StudentPointShopTab
                wallet={safeWallet}
                products={products}
                optionGroups={optionGroups}
                activeAuctions={activeAuctions}
                reservationBoards={reservationBoards}
                myReservations={myReservations}
                myOrders={orders}
                reservationSubmitting={reservationSubmitting}
                onReserve={() => void handleReserveProduct()}
                onCancelReservation={(inventoryId) =>
                  void handleCancelReservation(inventoryId)
                }
                onOpenAuction={() => {
                  setSelectedProductId("");
                  setPurchaseMemo("");
                  setPurchaseRequestKey("");
                  reservationRequestKeyRef.current = "";
                  setSearchParams({ tab: "shop", view: "auction" });
                }}
                selectedProduct={selectedProduct}
                purchaseMemo={purchaseMemo}
                purchaseSubmitting={purchaseSubmitting}
                purchaseFeedback=""
                onSelectProduct={handleSelectProduct}
                onPurchaseMemoChange={setPurchaseMemo}
                onCloseRequest={() => {
                  setSelectedProductId("");
                  setPurchaseMemo("");
                  setPurchaseRequestKey("");
                  reservationRequestKeyRef.current = "";
                }}
                onSubmitPurchaseRequest={() => void handlePurchaseRequest()}
                onOpenOrders={() => handleTabChange("orders")}
              />
            )}

          {!loading &&
            !errorMessage &&
            !activeTabLoading &&
            !activeTabErrorMessage &&
            activeTab === "orders" && (
              <StudentPointOrdersTab
                orderFilter={orderFilter}
                orders={filteredOrders}
                onOrderFilterChange={setOrderFilter}
                onCancelOrder={(order) => void handleCancelOrder(order)}
                cancellingOrderId={cancellingOrderId}
                feedback=""
                onOpenShop={() => handleTabChange("shop")}
                onRefresh={() => loadOrdersData({ force: true })}
              />
            )}
        </div>
      </main>
    </div>
  );
};

export default function StudentPointsRoute() {
  const [params] = useSearchParams();
  // The avatar shop owns its single studio read; do not mount the regular wallet/order loaders.
  return isStudentAvatarShop(params) ? <StudentAvatarShopPage /> : <Points />;
}
