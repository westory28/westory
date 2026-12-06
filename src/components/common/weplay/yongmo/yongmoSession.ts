import type {
  YongmoPrivate,
  YongmoPublic,
  YongmoSpeechInput,
} from "../../../../../functions/yongmoCore.mjs";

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
  busy: boolean;
  error: string;
  /** The seed every player of this game draws the same faces from. */
  seed: number;
  pick(slot: number): void;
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
