import type {
  YongmoPrivate,
  YongmoPublic,
  YongmoSpeechInput,
} from "../../../../../functions/yongmoCore.mjs";

/** The longest line written in a room, in characters (the server's DEN_TEXT). */
export const YONGMO_LINE_MAX = 40;
/** A line written in a room: a whisper of the bandits' side, a guess, or a word among the fallen. */
export interface YongmoNightLine {
  seat: number;
  day: number;
  text: string;
}
/**
 * Rooms only, for the living at night: everyone writes before the night's
 * choice, so nobody's typing gives them away at a shared table. The bandits'
 * side (a mole once it has found them) whispers to one another; everyone else
 * writes down a guess that never leaves this screen.
 */
export interface YongmoNightTalk {
  /** true: whispers the side reads; false: guesses for this screen alone. */
  den: boolean;
  lines: YongmoNightLine[];
  /** Something was written tonight: the night's choice is open. */
  said: boolean;
  /** Resolves true once the line is kept. */
  send(text: string): Promise<boolean>;
}

/**
 * What the table needs from a game, whether the browser runs it alone with
 * bots or a room on the server runs it. The table never sees more than the
 * public record and this seat's own view.
 */
export interface YongmoSession {
  pub: YongmoPublic;
  me: YongmoPrivate;
  /** This seat has finished tonight (acted, or chose to sleep). */
  rested: boolean;
  /** 0 when the phase has no time limit. */
  deadlineMs: number;
  /** When the timed phase began, on this device's clock; 0 when untimed. */
  phaseAtMs: number;
  /**
   * Set while a bot plays this seat because its player was away (rooms only).
   * `strikes` counts the times this game; the third keeps the bot for good.
   */
  away: { strikes: number; back(): void } | null;
  /** The seat is about to be handed to a bot for want of any movement. */
  nudge: boolean;
  /**
   * Rooms only, by day once this seat has made its choice: asks to move on.
   * More than half of the living people asking ends the step at once.
   */
  hurry?: { sent: boolean; send(): void } | null;
  /**
   * Rooms only, by day: how many of those with a say have asked to move on
   * from this step, out of how many. Absent until someone asks.
   */
  asked?: { count: number; of: number } | null;
  /**
   * Rooms only, at night: how many of the living people are done with it
   * (chosen or resting), out of how many.
   */
  slept?: { count: number; of: number } | null;
  /** Rooms only, at night for the living: write first, then choose. */
  night?: YongmoNightTalk | null;
  /**
   * Rooms only, for the fallen while the game goes on: lines among
   * themselves that the living never read.
   */
  ghost?: {
    lines: YongmoNightLine[];
    send(text: string): Promise<boolean>;
  } | null;
  /**
   * Rooms only, for the accused during their plea: lines in their own words
   * the whole table reads, before the plea is made.
   */
  plea?: { left: number; send(text: string): Promise<boolean> } | null;
  /**
   * Rooms of nine and twelve only, for the living by day: lines in their own
   * words the whole table reads. `left` is how many more may be written today.
   */
  chat?: { left: number; send(text: string): Promise<boolean> } | null;
  /** Rooms only: what is written stays on the server, and the table is told so. */
  recorded?: boolean;
  /** Rooms only, at the end, for a student of the winning side: WIS paid for the win. */
  prize?: number;
  /** Rooms only, at the end: a winner unpaid because today's paid wins (this many) were used. */
  capped?: number;
  busy: boolean;
  error: string;
  /** The seed every player of this game draws the same faces from. */
  seed: number;
  /**
   * The screen shows the strip as drawn at once. A room resolves false when the
   * server refused or never answered, so the screen can put the strip back.
   */
  pick(slot: number): void | Promise<boolean>;
  /** -1 lets the night pass without acting. */
  act(target: number): void;
  speak(speech: YongmoSpeechInput): void;
  /** -1 abstains. */
  vote(target: number): void;
  /** The accused's last word. */
  plead(speech: YongmoSpeechInput): void;
  /** true sends the accused to jail, false lets them go. */
  judge(jail: boolean): void;
  /** Label of the step this seat may take now to move the game on, or "". */
  nextLabel: string;
  next(): void;
  /** Solo only: play the rest out at once when this seat can only watch. */
  finish?: () => void;
  /** Bots wait while a notice covers the table. */
  hold(covered: boolean): void;
  /** Start again with the same seats, when that is this seat's to decide. */
  again?: () => void;
  leave(): void;
}

export const yongmoSeed = (text: string) => {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};
