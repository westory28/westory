import React, { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { acquirePageScrollLock } from "../../../../lib/pageScrollLock";

interface WisSheetDialogProps {
  open: boolean;
  title: string;
  closeLabel: string;
  onClose: () => void;
  /** Wide screens show the dialog as a full-height drawer on the right. */
  drawer?: boolean;
  busy?: boolean;
  children: React.ReactNode;
}

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]';

// A bottom sheet on phones; centered (or a drawer) on larger screens.
const WisSheetDialog: React.FC<WisSheetDialogProps> = ({
  open,
  title,
  closeLabel,
  onClose,
  drawer = false,
  busy = false,
  children,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  closeRef.current = onClose;
  busyRef.current = busy;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const release = acquirePageScrollLock();
    dialogRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyRef.current) {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) || [],
      ).filter((element) => element.getClientRects().length > 0);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first) {
        event.preventDefault();
        return;
      }
      const active = document.activeElement;
      if (
        event.shiftKey &&
        (active === first || active === dialogRef.current)
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (active === last || active === dialogRef.current)
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      release();
      document.removeEventListener("keydown", handleKey);
      if (previous?.isConnected) previous.focus();
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div
      className={`wis-dialog-overlay${drawer ? " is-drawer" : ""}`}
      onClick={() => {
        if (!busyRef.current) closeRef.current();
      }}
    >
      <div
        ref={dialogRef}
        className="wis-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy || undefined}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="wis-dialog-header">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="wis-dialog-close"
            aria-label={closeLabel}
            onClick={onClose}
            disabled={busy}
          >
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path
                d="M5 5l10 10M15 5L5 15"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
        <div className="wis-dialog-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
};

export default WisSheetDialog;
