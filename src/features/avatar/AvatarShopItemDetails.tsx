import type { AvatarItem } from "./catalog";
import { avatarItemPurchaseTier, avatarPurchaseTierLabel } from "./catalog";
import { avatarGenderLabel } from "./AvatarShopItemCard";
import { avatarItemTypeLabel } from "./itemPresentation";
import WisIcon from "../../components/common/WisIcon";
import { avatarItemEffects, describeAvatarEffect } from "./effects";
import "./avatarShopItem.css";

export default function AvatarShopItemDetails({
  item,
  hidePrice = false,
}: {
  item: AvatarItem;
  hidePrice?: boolean;
}) {
  return (
    <div className="avatar-shop-item-details">
      <strong>{item.label}</strong>
      <span className="avatar-shop-item-meta">
        {avatarItemTypeLabel(item)}
        {item.slot === "yut" ? "" : ` · ${avatarGenderLabel(item)}`}
        {" · "}
        {item.price === 0
          ? "전 등급"
          : `${avatarPurchaseTierLabel(avatarItemPurchaseTier(item))} 구매 가능`}
      </span>
      {item.description && <p>{item.description}</p>}
      {avatarItemEffects(item.id).length > 0 && (
        <span className="avatar-shop-item-effects">
          {item.slot === "yut" ? "효과" : "착용 효과"} ·{" "}
          {avatarItemEffects(item.id).map(describeAvatarEffect).join(", ")}
        </span>
      )}
      {!hidePrice && (
        <span className="avatar-shop-item-price">
          {item.price === 0 ? (
            "무료"
          ) : (
            <>
              {item.price.toLocaleString("ko-KR")} <WisIcon />
            </>
          )}
        </span>
      )}
    </div>
  );
}
