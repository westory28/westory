import { useCallback, useEffect, useMemo, useState } from "react";
import type { AvatarLook } from "../../../../features/avatar/catalog";
import { getAvatarRevision } from "../../../../features/avatar/events";
// Read through the namespace: a service without the cast view (an earlier
// bundle, a test double) then simply fails like any other cast failure.
import * as yutService from "../../../../lib/yut";
import type { WeplayConfig } from "../../../../lib/weplay";
import type {
  YutAvatarSheet,
  YutAvatarSheets,
  YutCastLooks,
  YutPieceChoice,
} from "./yutAvatar";

type CastAnswer = { looks: YutCastLooks; piece?: YutPieceChoice };
const NOBODY: CastAnswer = { looks: {} };
const NO_SHEETS: YutAvatarSheets = {};
const NO_ONE: ReadonlySet<string> = new Set();

/** An earlier deployment has no cast view: animal pieces for this page load. */
let unsupported = false;
/** One answer per room, or per account without a room, while it covers the players shown. */
type Asked = {
  covers: ReadonlySet<string>;
  answer: Promise<CastAnswer | null>;
};
const answers = new Map<string, Asked>();
/** Baked frames by look, shared by every place and room that shows that look. */
type BakedSheet = {
  users: number;
  sheet: Promise<YutAvatarSheet>;
  url?: string;
};
const baked = new Map<string, BakedSheet>();
const KEPT_ANSWERS = 8;
const KEPT_SHEETS = 12;
/** An answer slower than this has failed: its seats stop loading as animals. */
const ANSWER_LIMIT_MS = 10000;
/** Players arriving one after another are asked about together. */
const ARRIVALS_MS = 200;

const savesData = () =>
  Boolean(
    (navigator as Navigator & { connection?: { saveData?: boolean } })
      .connection?.saveData,
  );
/** The signed-in account and semester, as every caller of this file names it. */
export const yutAccountScope = (
  uid: string | undefined,
  config: { year?: string; semester?: string } | null | undefined,
) => `${uid || ""}:${config?.year || ""}:${config?.semester || ""}`;
const answerKey = (scope: string, roomId?: string) =>
  `${scope}|${getAvatarRevision()}|${roomId || ""}`;
type CastRoom = { id: string; players: { uid: string; active: boolean }[] };
const activeUids = (room: CastRoom) =>
  room.players
    .filter((player) => player.active)
    .map((player) => player.uid)
    .sort();
const lookKey = (look: AvatarLook) =>
  JSON.stringify(
    Object.keys(look)
      .sort()
      .map((slot) => [slot, look[slot as keyof AvatarLook]]),
  );

/** Any failure answers null; the caller keeps the animal pieces. */
async function ask(
  config: WeplayConfig,
  roomId: string | undefined,
): Promise<CastAnswer | null> {
  if (unsupported) return null;
  try {
    const response = await Promise.race([
      yutService.getYutCast(config, roomId),
      new Promise<null>((resolve) => {
        window.setTimeout(resolve, ANSWER_LIMIT_MS, null);
      }),
    ]);
    if (!response) return null;
    const looks: Record<string, AvatarLook> = {};
    for (const [uid, entry] of Object.entries(response?.cast || {}))
      if (entry?.look && typeof entry.look === "object")
        looks[uid] = entry.look;
    return {
      looks,
      ...(response?.piece === "avatar" || response?.piece === "classic"
        ? { piece: response.piece }
        : {}),
    };
  } catch (error) {
    if (
      String((error as { code?: string })?.code || "").replace(
        /^functions\//,
        "",
      ) === "invalid-argument"
    )
      unsupported = true;
    return null;
  }
}

/** The remembered answer while it covers everybody shown, or a new question. */
function lookUp(
  config: WeplayConfig,
  key: string,
  roomId: string | undefined,
  shown: string[],
): Asked {
  const known = answers.get(key);
  if (known && shown.every((player) => known.covers.has(player))) return known;
  const created: Asked = {
    covers: new Set(shown),
    answer: ask(config, roomId),
  };
  // A failure is not remembered: the next change of players asks again.
  void created.answer.then((answer) => {
    if (!answer && answers.get(key) === created) answers.delete(key);
  });
  answers.delete(key);
  answers.set(key, created);
  for (const other of answers.keys()) {
    if (answers.size <= KEPT_ANSWERS) break;
    answers.delete(other);
  }
  return created;
}

function retainSheet(look: AvatarLook) {
  const key = lookKey(look);
  let entry = baked.get(key);
  if (!entry) {
    const created: BakedSheet = {
      users: 0,
      // The drawing code is its own chunk: only a match that shows an avatar loads it.
      sheet: import("./yutAvatarSheet").then((module) =>
        // Dense screens enlarge sprite pixels as they are; others get a doubled
        // sheet so large portraits scale down smoothly.
        module.bakeYutAvatarSheet(look, window.devicePixelRatio >= 2 ? 1 : 2),
      ),
    };
    created.sheet.then(
      (sheet) => {
        created.url = sheet.url;
      },
      () => {
        if (baked.get(key) === created) baked.delete(key);
      },
    );
    baked.set(key, created);
    entry = created;
  }
  entry.users += 1;
  return { key, sheet: entry.sheet };
}
function releaseSheet(key: string) {
  const entry = baked.get(key);
  if (entry) entry.users -= 1;
}
/** Frames nobody shows any more give their memory back, oldest first. */
function trimSheets() {
  for (const [key, unused] of baked) {
    if (baked.size <= KEPT_SHEETS) break;
    if (unused.users || !unused.url) continue;
    URL.revokeObjectURL(unused.url);
    baked.delete(key);
  }
}

/**
 * Asks for my own avatar and bakes it ahead of the game, while the opening
 * plays, so my first seat already shows it. The game then finds the same
 * answer and the same frames.
 */
export function prepareYutCast(
  config: WeplayConfig | null | undefined,
  uid: string,
) {
  if (!config?.year || !config.semester || !uid || savesData()) return;
  void lookUp(
    { year: config.year, semester: config.semester },
    answerKey(yutAccountScope(uid, config)),
    undefined,
    [uid],
  ).answer.then((answer) => {
    const look = answer?.looks[uid];
    if (look) releaseSheet(retainSheet(look).key);
  });
}

/**
 * Who is drawn as their avatar, asked once whenever the players of a room
 * change (never per command, never polled) and baked off the critical path.
 * Whatever is missing, refused, unsupported or switched off by data saving
 * stays an animal piece; nothing here can hold up play. `waiting` names the
 * players whose piece is not decided yet, so a portrait can show that it is
 * loading instead of an animal that would turn into the avatar.
 */
export function useYutCast({
  config,
  scope,
  uid,
  room,
  self = false,
}: {
  config: WeplayConfig | null | undefined;
  /** The signed-in account and semester. */
  scope: string;
  uid: string;
  /** The room whose players are shown, if any. */
  room: CastRoom | null;
  /** Without a room, ask for the caller's own piece (a match played alone). */
  self?: boolean;
}) {
  const roomId = room?.id;
  const players = room ? activeUids(room).join(",") : self ? uid : "";
  // An avatar saved since the last answer is asked about again.
  const key = roomId || self ? answerKey(scope, roomId) : "";
  const ownKey = answerKey(scope);
  const [refresh, setRefresh] = useState(0);
  const [answered, setAnswered] = useState<{
    key: string;
    answer: CastAnswer;
    /** Everybody the answer decides, an avatar or not. */
    covers: ReadonlySet<string>;
  } | null>(null);
  /** No sheet: this look cannot be drawn here. */
  const [ready, setReady] = useState<
    Record<string, { look: string; sheet: YutAvatarSheet | null }>
  >({});
  const year = config?.year,
    semester = config?.semester;

  useEffect(() => {
    if (!key || !year || !semester || !uid || savesData()) return;
    let active = true;
    let timer: number | undefined;
    const shown = players ? players.split(",") : [];
    const known = answers.get(key);
    const read = () => {
      const entry = lookUp({ year, semester }, key, roomId, shown);
      void entry.answer.then((answer) => {
        if (!active) return;
        setAnswered((previous) => {
          if (answer) return { key, answer, covers: entry.covers };
          // A failed look-up for a newcomer takes nobody's avatar away.
          const same = previous?.key === key ? previous : null;
          return {
            key,
            answer: same?.answer || NOBODY,
            covers: new Set([...(same?.covers || []), ...shown]),
          };
        });
      });
    };
    // What is known about some of the players is shown while the rest is asked.
    const adopt = (entry: Asked | undefined) =>
      void entry?.answer.then((answer) => {
        if (!active || !answer) return;
        setAnswered((previous) =>
          previous?.key === key &&
          [...entry.covers].every((player) => previous.covers.has(player))
            ? previous
            : { key, answer, covers: entry.covers },
        );
      });
    // My own piece is known from the entry screen and walks into the room with me.
    if (roomId && shown.includes(uid)) adopt(answers.get(ownKey));
    if (known && shown.some((player) => !known.covers.has(player))) {
      adopt(known);
      timer = window.setTimeout(read, ARRIVALS_MS);
    } else read();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [key, ownKey, players, roomId, year, semester, uid, refresh]);

  const answer = answered?.key === key ? answered.answer : NOBODY;
  const covers = answered?.key === key ? answered.covers : NO_ONE;
  useEffect(() => {
    const looks = Object.entries(answer.looks);
    if (!looks.length) return;
    let active = true;
    const held: string[] = [];
    for (const [player, look] of looks) {
      const { key: look_, sheet } = retainSheet(look);
      held.push(look_);
      const settle = (value: YutAvatarSheet | null) => {
        if (active)
          setReady((previous) =>
            previous[player]?.look === look_ && previous[player].sheet === value
              ? previous
              : { ...previous, [player]: { look: look_, sheet: value } },
          );
      };
      // A refused look keeps the animal piece.
      sheet.then(settle, () => settle(null));
    }
    // Only after every look of this answer is held: a player's own frames must
    // never be given back while a newcomer's are added.
    trimSheets();
    return () => {
      active = false;
      held.forEach(releaseSheet);
    };
  }, [answer]);

  const sheets = useMemo(() => {
    const result: Record<string, YutAvatarSheet> = {};
    for (const [player, look] of Object.entries(answer.looks)) {
      const entry = ready[player];
      // Frames given back since the player was last met are baked again first.
      if (
        entry?.sheet &&
        entry.look === lookKey(look) &&
        baked.get(entry.look)?.url === entry.sheet.url
      )
        result[player] = entry.sheet;
    }
    return Object.keys(result).length ? result : NO_SHEETS;
  }, [answer, ready]);

  const asking = Boolean(key && year && semester && uid) && !savesData();
  const waiting = useMemo(() => {
    if (!asking || !players) return NO_ONE;
    return new Set(
      players.split(",").filter((player) => {
        if (!covers.has(player)) return true;
        const look = answer.looks[player];
        if (!look || sheets[player]) return false;
        const entry = ready[player];
        return !(entry && !entry.sheet && entry.look === lookKey(look));
      }),
    );
  }, [asking, players, covers, answer, sheets, ready]);

  /** Saves the caller's own choice, then asks again. Rejects with the server's reason. */
  const choose = useCallback(
    async (piece: YutPieceChoice) => {
      if (!year || !semester) return;
      await yutService.setYutPiece({ year, semester }, piece);
      for (const other of [...answers.keys()])
        if (other.startsWith(`${scope}|`)) answers.delete(other);
      // Shown at once; the look itself arrives with the next answer.
      setAnswered((previous) => {
        if (!previous) return previous;
        const looks = { ...previous.answer.looks };
        const covers = new Set(previous.covers);
        if (piece === "classic") delete looks[uid];
        else if (!looks[uid]) covers.delete(uid);
        return { key: previous.key, answer: { looks, piece }, covers };
      });
      setRefresh((value) => value + 1);
    },
    [scope, uid, year, semester],
  );
  return { sheets, waiting, piece: answer.piece, choose };
}
