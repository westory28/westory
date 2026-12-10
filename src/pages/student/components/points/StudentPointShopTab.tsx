import React, { useEffect, useMemo, useState } from "react";
import InfoHelp from "../../../../components/common/InfoHelp";
import WisProductDetailModal from "../../../../components/common/WisProductDetailModal";
import WisProductCard, {
  getWisProductCardStatus,
  WIS_PRODUCT_CARD_GRID_CLASSNAME,
} from "../../../../components/common/WisProductCard";
import { formatWisAmount } from "../../../../lib/pointFormatters";
import type {
  WisAuction,
  WisMyReservation,
  WisReservationBoard,
  WisShopOptionGroup,
} from "../../../../lib/wisAuction";
import type { PointProduct, PointWallet } from "../../../../types";

// 예약 상품은 이름에 [예약]이 들어간 상품이다(교사 화면·서버와 같은 판정).
const RESERVED_PRODUCT = /\[예약\]/;
const isReservedProduct = (product: PointProduct) =>
  RESERVED_PRODUCT.test(product.name || "");

type ShopEntry =
  | { kind: "product"; key: string; product: PointProduct }
  | {
      kind: "group";
      key: string;
      group: WisShopOptionGroup;
      options: { label: string; product: PointProduct }[];
    };

/** 같은 상품의 색·구성 옵션을 한 카드로 묶는다. 옵션마다 재고·가격은 따로다. */
const buildShopEntries = (
  products: PointProduct[],
  groups: WisShopOptionGroup[],
): ShopEntry[] => {
  const byId = new Map(products.map((product) => [product.id, product]));
  const groupOf = new Map<string, WisShopOptionGroup>();
  for (const group of groups)
    for (const item of group.items) groupOf.set(item.productId, group);
  const emitted = new Set<string>();
  const entries: ShopEntry[] = [];
  for (const product of products) {
    const group = groupOf.get(product.id);
    if (!group) {
      entries.push({ kind: "product", key: product.id, product });
      continue;
    }
    if (emitted.has(group.groupId)) continue;
    emitted.add(group.groupId);
    const options = group.items.flatMap((item) => {
      const option = byId.get(item.productId);
      return option ? [{ label: item.label, product: option }] : [];
    });
    if (options.length === 1)
      entries.push({
        kind: "product",
        key: product.id,
        product: options[0].product,
      });
    else if (options.length > 1)
      entries.push({
        kind: "group",
        key: `group:${group.groupId}`,
        group,
        options,
      });
  }
  return entries;
};
const entryOptions = (entry: ShopEntry) =>
  entry.kind === "group"
    ? entry.options.map((option) => option.product)
    : [entry.product];
const entryMinPrice = (entry: ShopEntry) =>
  Math.min(...entryOptions(entry).map((product) => Number(product.price || 0)));

interface StudentPointShopTabProps {
  wallet: PointWallet;
  products: PointProduct[];
  optionGroups?: WisShopOptionGroup[];
  activeAuctions?: WisAuction[];
  reservationBoards?: WisReservationBoard[];
  myReservations?: WisMyReservation[];
  reservationSubmitting?: boolean;
  onReserve?: () => void;
  /** inventoryId를 주면 목록에서 빠진 상품의 예약을, 없으면 열어 둔 상품의 예약을 취소한다. */
  onCancelReservation?: (inventoryId?: string) => void;
  onOpenAuction?: () => void;
  selectedProduct: PointProduct | null;
  purchaseMemo: string;
  purchaseSubmitting: boolean;
  purchaseFeedback: string;
  purchaseQuantity?: number;
  onPurchaseQuantityChange?: (quantity: number) => void;
  onSelectProduct: (productId: string) => void;
  onPurchaseMemoChange: (value: string) => void;
  onCloseRequest: () => void;
  onSubmitPurchaseRequest: () => void;
  onOpenOrders: () => void;
}
const StudentPointShopTab: React.FC<StudentPointShopTabProps> = ({
  wallet,
  products,
  selectedProduct,
  purchaseMemo,
  purchaseSubmitting,
  purchaseFeedback,
  purchaseQuantity = 1,
  onPurchaseQuantityChange,
  onSelectProduct,
  onPurchaseMemoChange,
  onCloseRequest,
  onSubmitPurchaseRequest,
  onOpenOrders,
  optionGroups = [],
  activeAuctions = [],
  reservationBoards = [],
  myReservations = [],
  reservationSubmitting = false,
  onReserve,
  onCancelReservation,
  onOpenAuction,
}) => {
  const [search, setSearch] = useState(""),
    [availableOnly, setAvailableOnly] = useState(false);
  const [sort, setSort] = useState("default");
  const balance = Number(wallet.balance || 0);
  const status = selectedProduct
    ? getWisProductCardStatus(selectedProduct, balance)
    : null;
  const total = Number(selectedProduct?.price || 0) * purchaseQuantity;
  const maxQuantity = Math.min(99, status?.stock || 0);
  const canOrder =
    status?.canRequest &&
    purchaseQuantity >= 1 &&
    purchaseQuantity <= maxQuantity &&
    balance >= total;
  const entries = useMemo(
    () => buildShopEntries(products, optionGroups),
    [products, optionGroups],
  );
  const selectedEntry = useMemo(
    () =>
      selectedProduct
        ? entries.find(
            (entry) =>
              entry.kind === "group" &&
              entry.options.some(
                (option) => option.product.id === selectedProduct.id,
              ),
          ) || null
        : null,
    [entries, selectedProduct],
  );
  const selectedGroup = selectedEntry?.kind === "group" ? selectedEntry : null;
  // 옵션 묶음은 처음에 아무 옵션도 고르지 않은 상태로 연다. 학생이 고르기 전에는 주문·예약 버튼을 막는다.
  const [chosenOptionId, setChosenOptionId] = useState("");
  const selectedGroupKey = selectedGroup?.key || "";
  useEffect(() => {
    setChosenOptionId("");
  }, [selectedGroupKey]);
  const optionPending =
    Boolean(selectedGroup) && chosenOptionId !== selectedProduct?.id;
  const optionPricesDiffer =
    new Set(
      (selectedGroup?.options || []).map((option) =>
        Number(option.product.price || 0),
      ),
    ).size > 1;
  // 같은 상품에 경매가 둘 보이면 진행 중인 쪽을 앞세운다.
  const auctionByProduct = useMemo(() => {
    const map = new Map<string, WisAuction>();
    for (const auction of activeAuctions) {
      const current = map.get(auction.productId);
      if (!current || current.status !== "ACTIVE")
        map.set(auction.productId, auction);
    }
    return map;
  }, [activeAuctions]);
  const reservationCountOf = useMemo(() => {
    const counts = new Map(
      reservationBoards.map((board) => [board.inventoryId, board.count]),
    );
    return (product: PointProduct) =>
      counts.get(product.inventoryId || "") || 0;
  }, [reservationBoards]);
  const myReservationOf = useMemo(() => {
    const mine = new Map(
      myReservations
        .filter((reservation) => reservation.status === "ACTIVE")
        .map((reservation) => [reservation.inventoryId, reservation]),
    );
    return (product: PointProduct) =>
      product.inventoryId ? mine.get(product.inventoryId) : undefined;
  }, [myReservations]);
  // 판매가 멈춰 목록에서 빠진 상품의 예약: 상품 카드가 없으므로 따로 보여 취소할 수 있게 한다.
  const hiddenReservations = useMemo(() => {
    const listed = new Set(products.map((product) => product.inventoryId));
    return myReservations.filter(
      (reservation) =>
        reservation.status === "ACTIVE" &&
        Boolean(reservation.inventoryId) &&
        !listed.has(reservation.inventoryId),
    );
  }, [products, myReservations]);
  const badgeFor = (options: PointProduct[]) => {
    const auctions = options.flatMap((product) => {
      const auction = auctionByProduct.get(product.id);
      return auction ? [auction] : [];
    });
    if (auctions.some((auction) => auction.status === "ACTIVE"))
      return "경매 중";
    if (auctions.length) return "경매 모집 중";
    const reserved = options.filter(isReservedProduct);
    if (reserved.some((product) => myReservationOf(product))) return "예약함";
    const count = reserved.reduce(
      (sum, product) => sum + reservationCountOf(product),
      0,
    );
    return count > 0 ? `예약 ${count}명` : "";
  };
  const visible = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const list = entries.filter((entry) => {
      const options = entryOptions(entry);
      const haystack = [
        entry.kind === "group" ? entry.group.name : "",
        ...(entry.kind === "group"
          ? entry.options.map((option) => option.label)
          : []),
        ...options.map((product) => product.name + " " + product.description),
      ]
        .join(" ")
        .toLocaleLowerCase();
      return (
        (!query || haystack.includes(query)) &&
        (!availableOnly ||
          options.some(
            (product) => getWisProductCardStatus(product, balance).canRequest,
          ))
      );
    });
    if (sort === "price-low")
      list.sort((a, b) => entryMinPrice(a) - entryMinPrice(b));
    if (sort === "price-high")
      list.sort((a, b) => entryMinPrice(b) - entryMinPrice(a));
    return list;
  }, [entries, search, availableOnly, sort, balance]);
  const liveAuctions = activeAuctions.filter(
    (auction) => auction.status === "ACTIVE",
  ).length;
  const recruitingAuctions = activeAuctions.length - liveAuctions;
  const selectedReserved = selectedProduct
    ? isReservedProduct(selectedProduct)
    : false;
  const selectedAuction = selectedProduct
    ? auctionByProduct.get(selectedProduct.id)
    : undefined;
  const selectedReservation = selectedProduct
    ? myReservationOf(selectedProduct)
    : undefined;
  const selectedReservationCount = selectedProduct
    ? reservationCountOf(selectedProduct)
    : 0;
  const deposit = Number(selectedProduct?.price || 0);
  const canReserve =
    Boolean(status?.canRequest) &&
    Boolean(selectedProduct?.inventoryId) &&
    balance >= deposit;
  const busy = purchaseSubmitting || reservationSubmitting;
  return (
    <section className="wis-shop" aria-label="위스 상점">
      <header className="ws-page-header wis-shop-header">
        <div className="wis-shop-header-actions">
          <div className="wis-shop-balance">
            <span>보유 위스</span>
            <strong>{formatWisAmount(balance)}</strong>
          </div>
          <button
            type="button"
            className="wis-shop-button"
            onClick={onOpenOrders}
          >
            주문 내역
          </button>
        </div>
      </header>
      <div className="wis-shop-toolbar">
        <label className="wis-shop-search">
          <span className="sr-only">상품 검색</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="어떤 상품을 찾으세요?"
          />
        </label>
        <label className="wis-shop-toggle">
          <input
            type="checkbox"
            checked={availableOnly}
            onChange={(event) => setAvailableOnly(event.target.checked)}
          />
          지금 구매 가능
        </label>
        <select
          aria-label="상품 정렬"
          value={sort}
          onChange={(event) => setSort(event.target.value)}
        >
          <option value="default">기본순</option>
          <option value="price-low">낮은 가격순</option>
          <option value="price-high">높은 가격순</option>
        </select>
      </div>
      {activeAuctions.length > 0 && onOpenAuction && (
        <button
          type="button"
          className="wis-shop-auction-banner"
          onClick={onOpenAuction}
        >
          <span className="wis-shop-auction-banner__dot" aria-hidden="true" />
          <i className="fas fa-gavel" aria-hidden="true" />
          <strong>
            {[
              liveAuctions > 0 ? `경매 ${liveAuctions}건 진행 중` : "",
              recruitingAuctions > 0
                ? `${liveAuctions > 0 ? "" : "경매 "}${recruitingAuctions}건 모집 중`
                : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </strong>
          <span className="wis-shop-auction-banner__go">
            {liveAuctions > 0 ? "입찰하러 가기 ›" : "참여하러 가기 ›"}
          </span>
        </button>
      )}
      {hiddenReservations.length > 0 && (
        <ul className="mb-4 flex flex-col gap-2" aria-label="내 예약">
          {hiddenReservations.map((reservation) => (
            <li key={reservation.id} className="wis-shop-quantity">
              <strong className="min-w-0 flex-1 truncate text-sm">
                {reservation.productName || "예약 상품"}
              </strong>
              <span className="shrink-0 text-sm">
                맡긴 보증금 {formatWisAmount(reservation.amount)}
              </span>
              <button
                type="button"
                className="wis-shop-button shrink-0"
                onClick={() => onCancelReservation?.(reservation.inventoryId)}
                disabled={busy || !onCancelReservation}
              >
                예약 취소
              </button>
            </li>
          ))}
        </ul>
      )}
      {purchaseFeedback && !selectedProduct && (
        <p className="wis-shop-feedback" role="status">
          {purchaseFeedback}
        </p>
      )}
      <p className="wis-shop-count" aria-live="polite">
        상품 {visible.length}개
      </p>
      {visible.length === 0 ? (
        <div className="wis-shop-empty">
          {products.length
            ? "조건에 맞는 상품이 없습니다."
            : "아직 등록된 상품이 없습니다."}
        </div>
      ) : (
        <div className="wis-shop-grid-frame">
          <div className={WIS_PRODUCT_CARD_GRID_CLASSNAME}>
            {visible.map((entry) => {
              if (entry.kind === "product") {
                const product = entry.product;
                return (
                  <WisProductCard
                    key={entry.key}
                    product={product}
                    walletBalance={balance}
                    actionLabel="상품 선택"
                    actionRequiresEligibility={false}
                    badge={badgeFor([product])}
                    onCardClick={() => onSelectProduct(product.id)}
                    onAction={() => onSelectProduct(product.id)}
                  />
                );
              }
              const optionProducts = entry.options.map(
                (option) => option.product,
              );
              const lead =
                optionProducts.find(
                  (product) =>
                    getWisProductCardStatus(product, balance).hasStock,
                ) || optionProducts[0];
              const prices = optionProducts.map((product) =>
                Number(product.price || 0),
              );
              const stock = optionProducts.reduce(
                (sum, product) =>
                  sum + getWisProductCardStatus(product, balance).stock,
                0,
              );
              return (
                <WisProductCard
                  key={entry.key}
                  product={{
                    ...lead,
                    name: entry.group.name,
                    price: Math.min(...prices),
                    stock,
                    availableStock: stock,
                  }}
                  walletBalance={balance}
                  actionLabel="옵션 선택"
                  actionRequiresEligibility={false}
                  priceSuffix={
                    Math.min(...prices) !== Math.max(...prices) ? "~" : ""
                  }
                  optionSummary={`옵션 ${entry.options.length} · ${entry.options
                    .map((option) => option.label)
                    .join(" · ")}`}
                  badge={badgeFor(optionProducts)}
                  onCardClick={() => onSelectProduct(lead.id)}
                  onAction={() => onSelectProduct(lead.id)}
                />
              );
            })}
          </div>
        </div>
      )}
      <WisProductDetailModal
        open={Boolean(selectedProduct)}
        product={selectedProduct}
        walletBalance={balance}
        onClose={onCloseRequest}
        busy={busy}
        footer={
          selectedProduct && (
            <div className="wis-shop-checkout">
              {selectedGroup && (
                <label className="wis-shop-option-field">
                  옵션
                  <select
                    value={optionPending ? "" : selectedProduct.id}
                    disabled={busy}
                    onChange={(event) => {
                      const productId = event.target.value;
                      if (!productId) return;
                      setChosenOptionId(productId);
                      if (productId !== selectedProduct.id)
                        onSelectProduct(productId);
                    }}
                  >
                    <option value="" disabled>
                      옵션을 선택하세요
                    </option>
                    {selectedGroup.options.map((option) => {
                      const soldOut = !getWisProductCardStatus(
                        option.product,
                        balance,
                      ).hasStock;
                      return (
                        <option
                          key={option.product.id}
                          value={option.product.id}
                          // 품절이어도 내가 예약한 옵션은 골라서 취소할 수 있어야 한다.
                          disabled={soldOut && !myReservationOf(option.product)}
                        >
                          {option.label +
                            (optionPricesDiffer
                              ? " · " + formatWisAmount(option.product.price)
                              : "") +
                            (soldOut ? " (품절)" : "")}
                        </option>
                      );
                    })}
                  </select>
                </label>
              )}
              {selectedReserved ? (
                selectedAuction ? (
                  <>
                    <div className="wis-shop-quantity">
                      <span>
                        {selectedAuction.status === "ACTIVE"
                          ? "경매 중"
                          : "경매 모집 중"}
                      </span>
                      <strong>
                        {selectedAuction.participantsOnly
                          ? `참여 ${selectedAuction.participantCount}명`
                          : `입찰 ${selectedAuction.bidderCount}명`}
                      </strong>
                    </div>
                    <button
                      type="button"
                      className="wis-shop-button wis-shop-button--primary"
                      onClick={onOpenAuction}
                      disabled={busy || !onOpenAuction}
                    >
                      경매장으로 가기
                    </button>
                  </>
                ) : (
                  <>
                    <div className="wis-shop-quantity">
                      <span>예약 인원</span>
                      <strong>{selectedReservationCount}명</strong>
                    </div>
                    <div className="wis-shop-total">
                      <span className="inline-flex items-center gap-1">
                        {selectedReservation ? "맡긴 보증금" : "보증금"}
                        <InfoHelp
                          label="예약 방법"
                          sections={[
                            {
                              rows: [
                                {
                                  label: "예약",
                                  content:
                                    "가격만큼 위스를 보증금으로 맡겨요. 재고는 줄지 않아 여러 명이 예약할 수 있어요.",
                                },
                                {
                                  label: "판매 확정",
                                  content:
                                    "선생님이 판매를 확정하면 맡긴 위스로 결제되고 구매 내역에 들어가요. 판매되지 않은 예약은 돌려받아요.",
                                },
                                {
                                  label: "취소",
                                  content:
                                    "확정 전에는 예약을 취소하고 맡긴 위스를 바로 돌려받을 수 있어요.",
                                },
                                {
                                  label: "경매 전환",
                                  content:
                                    "예약자가 5명을 넘으면 경매로 넘어가요. 맡긴 위스는 모두 돌려받고, 경매 참여 여부를 알림으로 물어봐요.",
                                },
                              ],
                            },
                          ]}
                        />
                      </span>
                      <strong>
                        {formatWisAmount(
                          selectedReservation
                            ? selectedReservation.amount
                            : deposit,
                        )}
                      </strong>
                    </div>
                    {!selectedReservation && (
                      <p className="wis-shop-note">
                        {balance >= deposit
                          ? "예약 후 잔액 " + formatWisAmount(balance - deposit)
                          : formatWisAmount(deposit - balance) +
                            "가 부족합니다."}
                      </p>
                    )}
                    {selectedReservation ? (
                      <button
                        type="button"
                        className="wis-shop-button"
                        onClick={() => onCancelReservation?.()}
                        disabled={
                          busy ||
                          optionPending ||
                          !onCancelReservation ||
                          Boolean(selectedProduct.readOnly)
                        }
                      >
                        {reservationSubmitting ? "취소 중…" : "예약 취소"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="wis-shop-button wis-shop-button--primary"
                        onClick={onReserve}
                        disabled={
                          busy || optionPending || !canReserve || !onReserve
                        }
                      >
                        {reservationSubmitting ? "예약 중…" : "예약하기"}
                      </button>
                    )}
                  </>
                )
              ) : (
                <>
                  <div className="wis-shop-quantity">
                    <span>수량</span>
                    <div className="wis-shop-quantity-control">
                      <button
                        type="button"
                        className="wis-shop-icon-button"
                        aria-label="수량 줄이기"
                        onClick={() =>
                          onPurchaseQuantityChange?.(purchaseQuantity - 1)
                        }
                        disabled={purchaseSubmitting || purchaseQuantity <= 1}
                      >
                        −
                      </button>
                      <input
                        aria-label="구매 수량"
                        type="number"
                        min={1}
                        max={Math.max(1, maxQuantity)}
                        value={purchaseQuantity}
                        disabled={purchaseSubmitting || maxQuantity < 1}
                        onChange={(event) =>
                          onPurchaseQuantityChange?.(
                            Math.max(
                              1,
                              Math.min(
                                Math.max(1, maxQuantity),
                                Math.floor(Number(event.target.value) || 1),
                              ),
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        className="wis-shop-icon-button"
                        aria-label="수량 늘리기"
                        onClick={() =>
                          onPurchaseQuantityChange?.(purchaseQuantity + 1)
                        }
                        disabled={
                          purchaseSubmitting || purchaseQuantity >= maxQuantity
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <label>
                    요청 메모 <span className="sr-only">(선택)</span>
                    <textarea
                      value={purchaseMemo}
                      onChange={(event) =>
                        onPurchaseMemoChange(event.target.value)
                      }
                      rows={2}
                      maxLength={500}
                      disabled={purchaseSubmitting}
                      placeholder="요청 사항 (선택)"
                    />
                  </label>
                  <div className="wis-shop-total">
                    <span>총 주문 금액</span>
                    <strong>{formatWisAmount(total)}</strong>
                  </div>
                  <p className="wis-shop-note">
                    {balance >= total
                      ? "주문 후 잔액 " + formatWisAmount(balance - total)
                      : formatWisAmount(total - balance) + "가 부족합니다."}
                    <br />
                    주문 시 위스가 차감되며, 취소·반려 시 돌려받습니다.
                  </p>
                  {purchaseFeedback && (
                    <p className="wis-shop-feedback" role="alert">
                      {purchaseFeedback}
                    </p>
                  )}
                  <button
                    type="button"
                    className="wis-shop-button wis-shop-button--primary"
                    onClick={onSubmitPurchaseRequest}
                    disabled={purchaseSubmitting || optionPending || !canOrder}
                  >
                    {purchaseSubmitting ? "주문 처리 중…" : "주문하기"}
                  </button>
                </>
              )}
            </div>
          )
        }
      />
    </section>
  );
};
export default StudentPointShopTab;
