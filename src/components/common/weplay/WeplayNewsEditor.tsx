import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useAppToast } from "../AppToastProvider";
import type { WeplayCatalogGameId } from "../../../lib/weplay";
import {
  WEPLAY_NEWS_HEADLINE_MAX,
  WEPLAY_NEWS_SUMMARY_MAX,
  saveWeplayNewsText,
  type WeplayNews,
} from "./weplayNews";

type Text = { headline: string; summary: string };

const clean = (value: string) => value.replace(/\s+/g, " ").trim();

/** Administrator-only dialog for one game's banner wording. */
export default function WeplayNewsEditor({
  gameId,
  gameName,
  defaults,
  current,
  revision,
  onSaved,
  onClose,
}: {
  gameId: WeplayCatalogGameId;
  gameName: string;
  /** The code text in weplayUpdates.ts. */
  defaults: Text;
  /** The text shown now. */
  current: Text;
  revision: number;
  onSaved: (news: WeplayNews) => void;
  onClose: () => void;
}) {
  const { showToast } = useAppToast();
  const dialog = useRef<HTMLDialogElement>(null);
  const headlineInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const titleId = useId();
  const headlineId = useId();
  const summaryId = useId();
  const errorId = useId();
  const [draft, setDraft] = useState<Text>(current);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    mounted.current = true;
    const opener = document.activeElement as HTMLElement | null;
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    headlineInput.current?.focus();
    return () => {
      mounted.current = false;
      if (element?.open) element.close();
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  const next = {
    headline: clean(draft.headline),
    summary: clean(draft.summary),
  };
  const unchanged =
    next.headline === current.headline && next.summary === current.summary;
  const isDefault =
    next.headline === defaults.headline && next.summary === defaults.summary;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || unchanged) return;
    if (!next.headline || !next.summary) {
      setError("제목과 설명을 모두 입력해 주세요.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      // The code text is the default, so saving it removes the edit.
      const news = await saveWeplayNewsText(
        gameId,
        isDefault ? null : next,
        revision,
      );
      if (!mounted.current) return;
      onSaved(news);
      showToast({
        tone: "success",
        title: "저장 완료",
        message: `${gameName} 소식 문구를 저장했습니다.`,
      });
      onClose();
    } catch (caught) {
      if (!mounted.current) return;
      const code =
        caught && typeof caught === "object" && "code" in caught
          ? String((caught as { code: unknown }).code)
          : "";
      setError(
        caught instanceof Error &&
          (!code ||
            code === "archive/read-only" ||
            code === "functions/deadline-exceeded")
          ? caught.message
          : "문구를 저장하지 못했습니다. 다시 시도해 주세요.",
      );
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="weplay-news-editor"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
      onClose={() => {
        // The browser can close a modal on a repeated Escape without a
        // cancelable cancel event. Keep it open during a save, else tell the
        // list so the banner's autoplay and the edit button come back.
        if (!mounted.current) return;
        if (saving) dialog.current?.showModal();
        else onClose();
      }}
    >
      <form onSubmit={save} aria-busy={saving}>
        <h2 id={titleId}>{gameName} 소식 문구</h2>
        <div className="weplay-news-editor-field">
          <label htmlFor={headlineId}>제목</label>
          <span aria-hidden="true">
            {draft.headline.length}/{WEPLAY_NEWS_HEADLINE_MAX}
          </span>
          <input
            ref={headlineInput}
            id={headlineId}
            value={draft.headline}
            maxLength={WEPLAY_NEWS_HEADLINE_MAX}
            required
            disabled={saving}
            aria-invalid={!!error && !next.headline}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              setDraft((value) => ({ ...value, headline: event.target.value }));
              setError("");
            }}
          />
        </div>
        <div className="weplay-news-editor-field">
          <label htmlFor={summaryId}>설명</label>
          <span aria-hidden="true">
            {draft.summary.length}/{WEPLAY_NEWS_SUMMARY_MAX}
          </span>
          <textarea
            id={summaryId}
            value={draft.summary}
            maxLength={WEPLAY_NEWS_SUMMARY_MAX}
            rows={3}
            required
            disabled={saving}
            aria-invalid={!!error && !next.summary}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              setDraft((value) => ({ ...value, summary: event.target.value }));
              setError("");
            }}
          />
        </div>
        {error && (
          <p id={errorId} className="weplay-news-editor-error" role="alert">
            {error}
          </p>
        )}
        <div className="weplay-news-editor-actions">
          {!isDefault && (
            <button
              type="button"
              className="weplay-news-editor-reset"
              disabled={saving}
              onClick={() => {
                setDraft(defaults);
                setError("");
                // This button leaves with the edit; keep focus in the dialog.
                headlineInput.current?.focus();
              }}
            >
              기본 문구로
            </button>
          )}
          <button type="button" disabled={saving} onClick={onClose}>
            취소
          </button>
          <button
            type="submit"
            className="weplay-news-editor-save"
            disabled={saving || unchanged}
          >
            {saving ? "저장 중…" : "저장"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
