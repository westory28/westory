import { useEffect, useState } from "react";
import {
  doc,
  runTransaction,
  serverTimestamp,
  type DocumentData,
} from "firebase/firestore";
import { useAuth } from "../../../contexts/AuthContext";
import { auth, db } from "../../../lib/firebase";
import { isDeveloperUser } from "../../../lib/permissions";
import { assertArchiveWritable } from "../../../lib/semesterArchive";
import { withRequestDeadline } from "../../../lib/requestDeadline";
import {
  invalidateSiteSettingDocCache,
  readSiteSettingDoc,
} from "../../../lib/siteSettings";
import type { WeplayCatalogGameId } from "../../../lib/weplay";
import { WEPLAY_UPDATES } from "./weplayUpdates";

/**
 * Banner wording the site administrator edited on the teacher game list.
 *
 * site_settings/weplay_news is one site-wide document: every signed-in user
 * reads the same text (firestore.rules: read canUseWestory, write isAdmin), so
 * the shared 30-second site_settings cache needs no account boundary. A save
 * clears that cache. An edit belongs to the code entry it was written for
 * (baseDate); when a newer entry for the game ships in weplayUpdates.ts, the
 * newer code text shows and the old edit is dropped at the next save.
 */
export const WEPLAY_NEWS_DOC = "weplay_news";
export const WEPLAY_NEWS_HEADLINE_MAX = 40;
export const WEPLAY_NEWS_SUMMARY_MAX = 120;
// The banner waits this long for the edited text before showing the code text.
const WEPLAY_NEWS_WAIT_MS = 4000;
// A stalled save gives the dialog back after this long.
const WEPLAY_NEWS_SAVE_MS = 15_000;

export type WeplayNewsText = {
  /** The code entry's date the edit replaces (YYYY-MM-DD). */
  baseDate: string;
  headline: string;
  summary: string;
};
export type WeplayNewsEntries = Partial<
  Record<WeplayCatalogGameId, WeplayNewsText>
>;
export type WeplayNews = { revision: number; entries: WeplayNewsEntries };

export const EMPTY_WEPLAY_NEWS: WeplayNews = { revision: 0, entries: {} };

const GAME_IDS = new Set<string>(WEPLAY_UPDATES.map((update) => update.gameId));

/** The newest code entry's date for each game. */
const latestCodeDate = (gameId: WeplayCatalogGameId) =>
  WEPLAY_UPDATES.filter((update) => update.gameId === gameId)
    .map((update) => update.date)
    .sort()
    .pop();

const cleanText = (value: unknown, max: number) =>
  typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, max)
    : "";

/** Reads leniently: a malformed entry is skipped, never shown. */
export function parseWeplayNews(data?: DocumentData | null): WeplayNews {
  if (!data || typeof data !== "object") return EMPTY_WEPLAY_NEWS;
  const revision =
    Number.isSafeInteger(data.revision) && data.revision > 0
      ? (data.revision as number)
      : 0;
  const entries: WeplayNewsEntries = {};
  const source = data.entries;
  if (source && typeof source === "object")
    for (const [gameId, value] of Object.entries(source as object)) {
      if (!GAME_IDS.has(gameId) || !value || typeof value !== "object")
        continue;
      const record = value as Record<string, unknown>;
      const headline = cleanText(record.headline, WEPLAY_NEWS_HEADLINE_MAX);
      const summary = cleanText(record.summary, WEPLAY_NEWS_SUMMARY_MAX);
      if (
        typeof record.baseDate !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(record.baseDate) ||
        !headline ||
        !summary
      )
        continue;
      entries[gameId as WeplayCatalogGameId] = {
        baseDate: record.baseDate,
        headline,
        summary,
      };
    }
  return { revision, entries };
}

const sameText = (left?: WeplayNewsText, right?: WeplayNewsText) =>
  left?.baseDate === right?.baseDate &&
  left?.headline === right?.headline &&
  left?.summary === right?.summary;

/**
 * Saves one game's wording, or with null returns it to the code text.
 * A revision conflict never overwrites a save made in another tab.
 */
export async function saveWeplayNewsText(
  gameId: WeplayCatalogGameId,
  text: { headline: string; summary: string } | null,
  expectedRevision: number,
): Promise<WeplayNews> {
  assertArchiveWritable();
  const user = auth.currentUser;
  if (!user || !isDeveloperUser(user.email))
    throw new Error("관리자 계정으로 다시 로그인한 뒤 저장해 주세요.");
  const baseDate = latestCodeDate(gameId);
  if (!baseDate) throw new Error("소식이 없는 게임입니다.");
  const next = text && {
    baseDate,
    headline: cleanText(text.headline, WEPLAY_NEWS_HEADLINE_MAX),
    summary: cleanText(text.summary, WEPLAY_NEWS_SUMMARY_MAX),
  };
  if (next && (!next.headline || !next.summary))
    throw new Error("제목과 설명을 모두 입력해 주세요.");
  const reference = doc(db, "site_settings", WEPLAY_NEWS_DOC);
  const request = runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (auth.currentUser?.uid !== user.uid)
      throw new Error("로그인 상태가 바뀌었습니다. 다시 로그인해 주세요.");
    const data = snapshot.data();
    const current = parseWeplayNews(data);
    // Also makes a retry after a lost or timed-out response a no-op.
    if (sameText(current.entries[gameId], next ?? undefined)) return current;
    if (current.revision !== expectedRevision)
      throw new Error(
        "다른 곳에서 문구가 바뀌었습니다. 새로고침한 뒤 다시 수정해 주세요.",
      );
    // Drop only edits older than this page's newest code entry of their game.
    // Edits for games or entries this page does not know yet (a newer release
    // open in another tab) are kept as they are.
    const stored: Record<string, unknown> = {};
    const raw = data?.entries;
    if (raw && typeof raw === "object")
      for (const [id, value] of Object.entries(raw as object)) {
        if (id === gameId) continue;
        if (!GAME_IDS.has(id)) {
          if (value && typeof value === "object") stored[id] = value;
          continue;
        }
        const entry = current.entries[id as WeplayCatalogGameId];
        const latest = latestCodeDate(id as WeplayCatalogGameId);
        if (entry && latest && entry.baseDate >= latest) stored[id] = entry;
      }
    if (next) stored[gameId] = next;
    transaction.set(reference, {
      revision: current.revision + 1,
      entries: stored,
      schemaVersion: 1,
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    });
    return parseWeplayNews({ revision: current.revision + 1, entries: stored });
  });
  const saved = await withRequestDeadline(
    request,
    WEPLAY_NEWS_SAVE_MS,
    "저장 결과를 확인하지 못했습니다. 연결을 확인한 뒤 다시 저장해 주세요.",
  );
  invalidateSiteSettingDocCache(WEPLAY_NEWS_DOC);
  return saved;
}

/**
 * One cached read per list visit. "loading" holds the banner's place so the
 * code text never flashes before the edited text; after WEPLAY_NEWS_WAIT_MS or
 * on an error the banner shows the code text.
 */
export function useWeplayNews() {
  const { currentUser } = useAuth();
  const uid = currentUser?.uid ?? "";
  const [state, setState] = useState<{
    uid: string;
    status: "loading" | "ready" | "error";
    news: WeplayNews;
  }>({ uid: "", status: "loading", news: EMPTY_WEPLAY_NEWS });
  useEffect(() => {
    if (!uid) return;
    let active = true;
    setState({ uid, status: "loading", news: EMPTY_WEPLAY_NEWS });
    const timer = window.setTimeout(() => {
      if (active)
        setState((value) =>
          value.uid === uid && value.status === "loading"
            ? { ...value, status: "error" }
            : value,
        );
    }, WEPLAY_NEWS_WAIT_MS);
    readSiteSettingDoc<DocumentData>(WEPLAY_NEWS_DOC)
      .then((data) => {
        // A late read (after the fallback) still brings the edited text, but
        // never replaces a result this page already saved.
        if (active)
          setState((value) =>
            value.uid === uid && value.status === "ready"
              ? value
              : { uid, status: "ready", news: parseWeplayNews(data) },
          );
      })
      .catch(() => {
        if (active)
          setState((value) =>
            value.uid === uid && value.status !== "ready"
              ? { uid, status: "error", news: EMPTY_WEPLAY_NEWS }
              : value,
          );
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [uid]);
  const current = state.uid === uid ? state : null;
  return {
    // Signed out, the list is not shown; nothing to wait for.
    status: !uid ? "ready" : (current?.status ?? "loading"),
    news: current?.news ?? EMPTY_WEPLAY_NEWS,
    /** Shows a saved result without reading it back. */
    replace: (news: WeplayNews) => setState({ uid, status: "ready", news }),
  };
}
