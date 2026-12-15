import { useState } from "react";
import type { AvatarCharacter, AvatarItem } from "./catalog";
import { avatarItemPreviewPath } from "./itemPresentation";
import "./avatarItemPreview.css";

/** Static captures of the same pixel painter used in the studio. */
export default function AvatarItemPreview({
  item,
  character,
  className = "",
}: {
  item: AvatarItem;
  character?: AvatarCharacter;
  className?: string;
}) {
  const previewVersion =
    item.slot === "hairStyle" &&
    ["mm-royal-ash", "mm-royal-choco-bob"].includes(item.value)
      ? "20261114-royal-flow"
      : "20261114-royal-hair";
  const src = `${import.meta.env.BASE_URL}${avatarItemPreviewPath(item, character)}?v=${previewVersion}`;
  const [failedSource, setFailedSource] = useState("");
  return (
    <span
      className={`avatar-item-preview ${className}`}
      data-slot={item.slot}
      aria-hidden="true"
    >
      {failedSource === src ? (
        <span className="avatar-item-preview-unavailable">미리보기 없음</span>
      ) : (
        <img
          src={src}
          alt=""
          width={256}
          height={256}
          loading="lazy"
          decoding="async"
          onError={() => setFailedSource(src)}
        />
      )}
    </span>
  );
}
