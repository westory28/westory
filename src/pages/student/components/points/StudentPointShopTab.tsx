import React, { useMemo, useState } from "react";
import WisProductDetailModal from "../../../../components/common/WisProductDetailModal";
import WisProductCard, {
  getWisProductCardStatus,
  WIS_PRODUCT_CARD_GRID_CLASSNAME,
} from "../../../../components/common/WisProductCard";
import { formatWisAmount } from "../../../../lib/pointFormatters";
import type {
  WisAuction,
  WisShopOptionGroup,
} from "../../../../lib/wisAuction";
import type { PointProduct, PointWallet } from "../../../../types";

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
  const auctionProductIds = useMemo(
    () => new Set(activeAuctions.map((auction) => auction.productId)),
    [activeAuctions],
  );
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
  const liveAuctions = activeAuctions.length;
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
      {liveAuctions > 0 && onOpenAuction && (
        <button
          type="button"
          className="wis-shop-auction-banner"
          onClick={onOpenAuction}
        >
          <span className="wis-shop-auction-banner__dot" aria-hidden="true" />
          <i className="fas fa-gavel" aria-hidden="true" />
          <strong>경매 {liveAuctions}건 진행 중</strong>
          <span className="wis-shop-auction-banner__go">입찰하러 가기 ›</span>
        </button>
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
                    badge={auctionProductIds.has(product.id) ? "경매 중" : ""}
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
                  badge={
                    optionProducts.some((product) =>
                      auctionProductIds.has(product.id),
                    )
                      ? "경매 중"
                      : ""
                  }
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
        busy={purchaseSubmitting}
        footer={
          selectedProduct && (
            <div className="wis-shop-checkout">
              {selectedEntry?.kind === "group" && (
                <div className="wis-shop-option-field">
                  <span id="wis-shop-option-label">
                    {selectedEntry.group.name} 옵션
                  </span>
                  <div
                    className="wis-shop-options"
                    role="radiogroup"
                    aria-labelledby="wis-shop-option-label"
                  >
                    {selectedEntry.options.map((option) => {
                      const optionStatus = getWisProductCardStatus(
                        option.product,
                        balance,
                      );
                      const selected = option.product.id === selectedProduct.id;
                      return (
                        <button
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          key={option.product.id}
                          className="wis-shop-option"
                          disabled={purchaseSubmitting}
                          onClick={() =>
                            !selected && onSelectProduct(option.product.id)
                          }
                        >
                          <span>{option.label}</span>
                          <small>
                            {optionStatus.hasStock
                              ? option.product.price !== selectedProduct.price
                                ? formatWisAmount(option.product.price)
                                : `${optionStatus.stock}개`
                              : "품절"}
                          </small>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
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
                  onChange={(event) => onPurchaseMemoChange(event.target.value)}
                  rows={2}
                  maxLength={500}
                  disabled={purchaseSubmitting}
                  placeholder={
                    selectedEntry
                      ? "필요한 요청을 남겨 주세요. (선택)"
                      : "색상 등 필요한 요청을 남겨 주세요. (선택)"
                  }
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
                disabled={purchaseSubmitting || !canOrder}
              >
                {purchaseSubmitting ? "주문 처리 중…" : "주문하기"}
              </button>
            </div>
          )
        }
      />
    </section>
  );
};
export default StudentPointShopTab;
