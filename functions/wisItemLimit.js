// 위스 상점은 한 품목을 학생당 1개만 판다(사용자 지시, 2026-12-17).
//
// 품목은 상점의 상품 카드 하나다. 옵션 묶음(semester_wis_shop_layouts)으로 한
// 카드에 모은 색·구성은 모두 같은 품목으로 본다. 일반 주문(placeWisOrder)과
// 예약·경매 입찰(bidWisAuction)이 같은 판정을 쓴다. 취소·반려된 주문, 돌려받은
// 예약, 밀려난 입찰은 세지 않으므로 다시 살 수 있다.
const ITEM_LIMIT_REASON = 'WIS_ITEM_LIMIT_REACHED';
const ITEM_LIMIT_MESSAGES = Object.freeze({
  QUANTITY: '한 품목은 1개만 살 수 있어요.',
  ORDER: '이미 구매한 품목이에요. 한 품목은 1개만 살 수 있어요.',
  PENDING: '이미 예약했거나 경매 낙찰권 안에 있는 품목이에요. 한 품목은 1개만 살 수 있어요.',
});
const RETURNED_ORDERS = new Set(['CANCELLED', 'REJECTED']);

const sameItem = (layout, productId) => {
  const groups = Array.isArray(layout?.optionGroups) ? layout.optionGroups : [];
  const group = groups.find((entry) => Array.isArray(entry?.items)
    && entry.items.some((item) => item?.productId === productId));
  if (!group) return (row) => row.productId === productId;
  const productIds = new Set(group.items.map((item) => item.productId));
  // 옵션으로 나누기 전에 묶음과 같은 이름으로 산 상품도 같은 품목이다.
  return (row) => productIds.has(row.productId) || (Boolean(group.name) && row.productName === group.name);
};

// 이미 가진 품목이면 이유('ORDER' | 'PENDING'), 아니면 ''. 같은 거래 안에서 부른다.
// 구매마다 학생 계좌 문서를 함께 고치므로 동시에 온 두 구매가 모두 통과하지 못한다.
//   reader.rows(collection, { field: value }) → 조건이 모두 같은 문서 값 배열
//   reader.docs(paths) → 문서 값 배열(없으면 {})
const findHeldItem = async (reader, { semesterId, accountId, productId, auctionId = '' }) => {
  const [[layout], orders, reservations, leading] = await Promise.all([
    reader.docs([`semester_wis_shop_layouts/${semesterId}`]),
    reader.rows('semester_wis_orders', { accountId }),
    reader.rows('semester_wis_reservations', { accountId, status: 'ACTIVE' }),
    reader.rows('semester_wis_auction_bidders', { accountId, status: 'LEADING' }),
  ]);
  const matches = sameItem(layout, productId);
  if (orders.some((order) => !RETURNED_ORDERS.has(order.status) && matches(order))) return 'ORDER';
  if (reservations.some(matches)) return 'PENDING';
  const auctionIds = leading.map((bidder) => bidder.auctionId).filter((id) => id && id !== auctionId);
  const auctions = auctionIds.length
    ? await reader.docs(auctionIds.map((id) => `semester_wis_auctions/${id}`)) : [];
  return auctions.some(matches) ? 'PENDING' : '';
};

module.exports = { ITEM_LIMIT_REASON, ITEM_LIMIT_MESSAGES, findHeldItem };
