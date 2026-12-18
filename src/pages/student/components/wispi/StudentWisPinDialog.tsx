import { useEffect, useRef } from "react";
import { StudentWisStockPinPad } from "./StudentWisStockPinGate";

/** 위스 상점·아바타·경매에서 위스를 쓰기 직전에 뜨는 비밀번호 창. */
export default function StudentWisPinDialog({
  onClose,
}: {
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="wispi-pin-dialog" role="presentation">
      <div
        ref={panel}
        className="wispi-pin-dialog__panel"
        role="dialog"
        aria-modal="true"
        aria-label="위스 비밀번호"
        tabIndex={-1}
      >
        <StudentWisStockPinPad purpose="wis" onClose={onClose} />
      </div>
    </div>
  );
}
