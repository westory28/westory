import { doc, onSnapshot } from "firebase/firestore";
import { db } from "./firebase";
import { getHistoryDictionaryCallable } from "./historyDictionarySession";
import { getSemesterDocPath, getYearSemester } from "./semesterScope";
import type { WeplayConfig } from "./weplay";
import type {
  YongmoPace,
  YongmoPhase,
  YongmoPrivate,
  YongmoPublic,
  YongmoSpeechInput,
  YongmoTableRules,
} from "../../functions/yongmoCore.mjs";

/** A room as its participants read it: the public record only. */
export interface YongmoRoom {
  id: string;
  status: "waiting" | "playing" | "finished" | "closed";
  hostUid: string;
  size: number;
  round: number;
  participantUids: string[];
  members: { uid: string; name: string }[];
  seatOf: Record<string, number>;
  game: YongmoPublic | null;
  /** Server time at which the current phase ends; 0 when nothing is timed. */
  deadlineMs: number;
  /** Server time at which the current phase opened; 0 when nothing is timed. */
  phaseAtMs?: number;
  /**
   * Server times before the deadline at which a seat may have gone a minute
   * without movement. Each screen asks the server to look once at each.
   */
  awayChecks?: number[];
  /**
   * How many of those with a say have asked to move on from a day step, as it
   * was last counted. Only a count for the current round and step stands.
   */
  hurry?: { round: number; stage: string; count: number; of: number };
  /**
   * How many of the living people are done with the night (chosen or
   * resting), as it was last counted. Only a count for the current night stands.
   */
  slept?: { round: number; day: number; count: number; of: number };
  revision: number;
  updatedAtMs?: number;
}
/** A line whispered among the bandits' side at night. */
export interface YongmoWhisper {
  seat: number;
  day: number;
  text: string;
}
/** What one seat alone is told. */
export interface YongmoSeat {
  seat: number;
  round: number;
  rested: boolean;
  me: YongmoPrivate;
  /** Milliseconds this seat had already gone without movement when the phase opened. */
  idle?: number;
  /** At night, to the living of the bandits' side only: their whispers this game. */
  den?: YongmoWhisper[];
  /** While the game goes on, to the fallen only: what the fallen have said. */
  ghosts?: YongmoWhisper[];
  /** At the end, to a student of the winning side: the WIS paid for the win. */
  prize?: number;
  /** At the end, to a winner left unpaid: the wins a day that are paid for, all used today. */
  capped?: number;
}
/** One step of the week's reward: the ranks after the step before, through `throughRank`, each paid `wis`. */
export interface YongmoRewardTier {
  throughRank: number;
  wis: number;
}
/** WIS a teacher sets: each winner of a room game, and the week's ranks (paid or stopped, by steps up to the 50th). */
export interface YongmoRewards {
  win: number;
  weekly: { enabled: boolean; tiers: YongmoRewardTier[] };
}
export interface YongmoOpenRoom {
  id: string;
  host: string;
  count: number;
  size: number;
}
/** A room as a teacher's monitor lists it: names and progress, nothing secret. */
export interface YongmoManagedRoom {
  id: string;
  status: "waiting" | "playing";
  size: number;
  members: string[];
  phase: YongmoPhase | "";
  day: number;
  updatedAtMs: number;
}
/** One game's words, kept for teachers once it ends (or is closed). */
export interface YongmoTalkLog {
  roomId: string;
  round: number;
  size: number;
  winner: string;
  ended: boolean;
  endedAtMs: number;
  seats: { name: string; uid?: string; bot?: boolean; label?: string; classLabel?: string }[];
  lines: { kind: "den" | "day" | "plea" | "ghost"; day: number; seat: number; text: string }[];
}
export type YongmoCommand =
  | { action: "lobby" | "rooms" | "settings" | "talk" }
  | { action: "pace"; pace: YongmoPace }
  | { action: "rules"; guardSelf: boolean; guardSelfUntil: number }
  | ({ action: "rewards" } & YongmoRewards)
  | { action: "create"; size: number }
  | {
      action: "join" | "start" | "again" | "leave" | "close" | "here" | "back";
      roomId: string;
    }
  | { action: "size"; roomId: string; size: number }
  | { action: "pick"; roomId: string; slot: number }
  | { action: "act" | "vote"; roomId: string; target: number }
  | { action: "speak" | "plead"; roomId: string; speech: YongmoSpeechInput }
  | { action: "judge"; roomId: string; jail: boolean }
  | {
      action: "whisper" | "line" | "ghost" | "chat";
      roomId: string;
      text: string;
      /** The same for every send of one line, so the room keeps it once. */
      key: string;
    }
  | {
      action: "advance" | "hurry";
      roomId: string;
      phase: YongmoPhase;
      day: number;
    };
export interface YongmoAnswer<Room = YongmoRoom> {
  room: YongmoRoom | null;
  serverNowMs: number;
  rooms?: Room[];
  name?: string;
  /** Server time until which this account may not enter rooms. */
  keptOutUntilMs?: number;
  /** A bot now keeps this account's seat for good; it is out of the room. */
  dismissed?: boolean;
  /** A "move on" ask was counted (or had been already). */
  hurried?: boolean;
  /** A whisper was kept for the bandits' side. */
  whispered?: boolean;
  /** The accused's line was kept for the table. */
  lined?: boolean;
  /** A line was kept for the fallen. */
  ghosted?: boolean;
  /** A day's line was kept for the table. */
  chatted?: boolean;
  /** Teachers only: what players wrote in the semester's games, newest first. */
  talk?: YongmoTalkLog[];
  pace?: YongmoPace;
  /** The semester's room rules a teacher set (의관 자힐). */
  rules?: YongmoTableRules;
  /** The semester's WIS rewards a teacher set. */
  rewards?: YongmoRewards;
}

/** Every room request goes through the one command beside the database. */
export async function commandYongmoRoom<Room = YongmoOpenRoom>(
  config: WeplayConfig,
  data: YongmoCommand,
): Promise<YongmoAnswer<Room>> {
  if (!config?.year || !config?.semester)
    throw new Error("현재 학기를 확인하지 못했습니다. 새로고침해 주세요.");
  const send = await getHistoryDictionaryCallable<object, YongmoAnswer<Room>>(
    "commandYongmoRoom",
    { reuseSessionProof: true },
  );
  return (await send({ ...getYearSemester(config), ...data })).data;
}

type Listener<Value> = (value: Value | null) => void;
const subscribe = <Value>(
  path: string,
  read: (data: Record<string, unknown>, id: string) => Value,
  onValue: Listener<Value>,
  onError: (error: unknown) => void,
) =>
  onSnapshot(
    doc(db, path),
    { includeMetadataChanges: true },
    (snapshot) => {
      // A cached copy says nothing about the room as it is now.
      if (snapshot.metadata.fromCache) return;
      onValue(snapshot.exists() ? read(snapshot.data(), snapshot.id) : null);
    },
    onError,
  );

/** The room's public record. Only its participants may read it. */
export const subscribeYongmoRoom = (
  config: WeplayConfig,
  roomId: string,
  onRoom: Listener<YongmoRoom>,
  onError: (error: unknown) => void,
) =>
  subscribe(
    getSemesterDocPath(config, "yongmo_rooms", roomId),
    (data, id) => ({ ...data, id }) as YongmoRoom,
    onRoom,
    onError,
  );

/** This account's own seat: its role and what it alone has learned. */
export const subscribeYongmoSeat = (
  config: WeplayConfig,
  roomId: string,
  uid: string,
  onSeat: Listener<YongmoSeat>,
  onError: (error: unknown) => void,
) =>
  subscribe(
    `${getSemesterDocPath(config, "yongmo_rooms", roomId)}/seats/${uid}`,
    (data) => data as unknown as YongmoSeat,
    onSeat,
    onError,
  );

export function yongmoErrorMessage(error: unknown): string {
  const failure = error as { code?: string; message?: string };
  const code = failure?.code || "";
  if (/unauthenticated/.test(code))
    return "로그인 상태를 확인한 뒤 다시 들어와 주세요.";
  if (/unavailable|deadline|network|internal/.test(code))
    return "연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요.";
  // The server's own refusals are written for the player; show them as they are.
  return code.startsWith("functions/") &&
    failure.message &&
    !/permission|insufficient|internal/i.test(failure.message)
    ? failure.message
    : "지금은 할 수 없습니다. 잠시 후 다시 시도해 주세요.";
}
export const yongmoDenied = (error: unknown) =>
  /permission-denied/.test((error as { code?: string })?.code || "");
