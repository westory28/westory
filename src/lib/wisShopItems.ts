import type { PointOrder } from "../types";
import type { WisShopOptionGroup } from "./wisAuction";

/**
 * 한 품목(상품 카드 하나, 옵션 묶음은 통째로 한 품목)은 학생당 1개만 산다.
 * 거절은 서버가 하고(functions/wisItemLimit.js), 화면은 같은 판정으로 미리 알려 준다.
 */
export const ownsWisShopItem = (
  orders: Pick<PointOrder, "productId" | "productName" | "status">[],
  groups: WisShopOptionGroup[],
  productId: string,
) => {
  const group = groups.find((entry) =>
    entry.items.some((item) => item.productId === productId),
  );
  return orders.some(
    (order) =>
      order.status !== "cancelled" &&
      order.status !== "rejected" &&
      (group
        ? group.items.some((item) => item.productId === order.productId) ||
          (Boolean(group.name) && order.productName === group.name)
        : order.productId === productId),
  );
};
