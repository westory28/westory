import type { WeplayCatalogGameId } from "../../../lib/weplay";

/**
 * Update banners shown above the WePlay game list, newest first.
 *
 * When a game ships a change students can see, add one entry here. The banner
 * shows only the newest entry of each game, and only for games the viewer can
 * open in the list below (a private game never appears to students).
 * An administrator's wording edit (weplayNews.ts) is tied to an entry's date:
 * give a new entry a later date than the game's last one, or the edit stays.
 * Banner art reuses the list's cover pictures so it costs no extra download.
 */
export type WeplayUpdate = {
  gameId: WeplayCatalogGameId;
  /** YYYY-MM-DD */
  date: string;
  kind: "new" | "update";
  headline: string;
  summary: string;
};

export const WEPLAY_UPDATES: readonly WeplayUpdate[] = [
  {
    gameId: "joseon-yut",
    date: "2026-12-15",
    kind: "update",
    headline: "새 윷 11종",
    summary:
      "아바타 상점 게임 탭에서 윷을 골라 던져요. 윷마다 무늬도, 바닥에 떨어질 때 효과도 달라요.",
  },
  {
    gameId: "yongmo-pagi",
    date: "2026-12-06",
    kind: "new",
    headline: "용모파기 방이 붙다",
    summary:
      "투전으로 역할을 뽑고, 마을에 숨어든 도적을 밤과 낮의 추리로 가려내요.",
  },
  {
    gameId: "bbang-jumak",
    date: "2026-12-06",
    kind: "new",
    headline: "빵주모의 주막 개업",
    summary:
      "손님 주문표대로 그릇과 재료를 골라 3분 동안 전통 음식을 차려 내요.",
  },
  {
    gameId: "gungdeok-rock",
    date: "2026-12-06",
    kind: "update",
    headline: "민요·캐럴 7곡 추가",
    summary:
      "도라지 타령·밀양 아리랑 같은 민요 4곡과 징글벨 등 캐럴 3곡을 연주해요.",
  },
  {
    gameId: "joseon-yut",
    date: "2026-11-25",
    kind: "update",
    headline: "빽도 등장, 아바타 말",
    summary:
      "말 하나가 완주하면 빽도가 나올 수 있어요. 꾸민 아바타가 말이 되어 판을 달려요.",
  },
  {
    gameId: "history-rain",
    date: "2026-11-25",
    kind: "update",
    headline: "전투 화면 새단장",
    summary: "새 상태 표시와 입력창, 명중 효과로 해전이 더 실감 나요.",
  },
];

/** A new game wears the 신규 flag and leads the game list for two weeks. */
export const WEPLAY_NEW_GAME_DAYS = 14;

/** Games whose "new" entry is under two weeks old (Korean time), newest first. */
export const newWeplayGameIds = (now = Date.now()) =>
  WEPLAY_UPDATES.filter(
    (update) =>
      update.kind === "new" &&
      now - Date.parse(`${update.date}T00:00:00+09:00`) <
        WEPLAY_NEW_GAME_DAYS * 86_400_000,
  )
    .sort((left, right) => right.date.localeCompare(left.date))
    .map((update) => update.gameId);

/**
 * Newest entry per game, newest first, limited to the given games. An edit
 * made on the teacher list (weplayNews.ts) replaces the wording of the entry
 * it was written for, never a newer one.
 */
export const latestWeplayUpdates = (
  gameIds: readonly WeplayCatalogGameId[],
  edits: Partial<
    Record<
      WeplayCatalogGameId,
      { baseDate: string; headline: string; summary: string }
    >
  > = {},
) => {
  const seen = new Set<WeplayCatalogGameId>();
  return [...WEPLAY_UPDATES]
    .sort((left, right) => right.date.localeCompare(left.date))
    .filter((update) => {
      if (!gameIds.includes(update.gameId) || seen.has(update.gameId))
        return false;
      seen.add(update.gameId);
      return true;
    })
    .map((update): WeplayUpdate & { edited: boolean } => {
      const edit = edits[update.gameId];
      return edit?.baseDate === update.date
        ? {
            ...update,
            headline: edit.headline,
            summary: edit.summary,
            edited: true,
          }
        : { ...update, edited: false };
    });
};
