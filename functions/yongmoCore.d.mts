export type YongmoRole = 'bandit' | 'mole' | 'traitor' | 'constable' | 'physician' | 'shaman' | 'commoner';
export type YongmoTeam = 'bandits' | 'village' | 'traitor';
export type YongmoPhase = 'draw' | 'night' | 'talk' | 'vote' | 'plea' | 'judge' | 'end';
export type YongmoActionKind = 'raid' | 'spy' | 'probe' | 'guard' | 'divine' | 'ambush';
export type YongmoRoleSet = Record<YongmoRole, number>;

export const YONGMO_GAME_ID: 'yongmo-pagi';
/** The table sizes on offer: 5, 9 and 12. */
export const YONGMO_SIZES: number[];
/** The rules new games follow; a game keeps the version it began with. */
export const YONGMO_VERSION: number;
export const YONGMO_MIN_PLAYERS: number;
export const YONGMO_MAX_PLAYERS: number;
export const YONGMO_ROLES: YongmoRole[];
export const YONGMO_UNIQUE_ROLES: YongmoRole[];
export const YONGMO_ROLE_SETS: Record<number, YongmoRoleSet>;
export const YONGMO_RULES: { guardRepeat: boolean; guardSelf: boolean; moleCounts: boolean; firstNightRaid: boolean; moleFirstNight: boolean; moleFirstNightAlone: boolean; moleJoinedFrom: number; raidChanges: number; traitorEvery: number };
/** Whether a table of this size (a game of version `v`, the current one by default) has its mole joined with the bandits from the start. */
export function yongmoMoleJoined(size: number, v?: number): boolean;
/** What the constable's probe finds a role to be: the traitor, too, is taken for a bandit. */
export function yongmoLooksBandit(role: YongmoRole | ''): boolean;
export const YONGMO_BOT: { earlyClaim: number; lateClaim: number; judgeBar: number; pleaTrust: number; pleaBluff: number };
export const YONGMO_BOT_NAMES: string[];
export type YongmoPace = 'fast' | 'normal' | 'slow';
export type YongmoTimedPhase = Exclude<YongmoPhase, 'end'>;
export const YONGMO_PACES: Record<YongmoPace, Record<YongmoTimedPhase, number>>;
export const YONGMO_DEFAULT_PACE: YongmoPace;
export const YONGMO_AWAY_MS: number;
/** A room's rules a teacher may set. `guardSelfUntil`: the last night the physician may tend themself, 0 to the end. */
export interface YongmoTableRules { guardSelf: boolean; guardSelfUntil: number }
export const YONGMO_GUARD_SELF_UNTIL: number[];
export function yongmoTableRules(value: unknown): YongmoTableRules;
export function yongmoGuardsSelf(game: YongmoGame): boolean;

/**
 * A seat at the table. In a room, `away` counts the times a bot took over
 * because its player was away; `gone` means the bot keeps it for good.
 */
export interface YongmoSeat { name: string; bot: boolean; away?: number; gone?: boolean }
export interface YongmoOut { seat: number; day: number; by: 'night' | 'vote' }
/** What a seat said. `target` is -1 and `role`/`verdict` are '' when unused. */
export interface YongmoSpeech {
  day: number; seat: number; kind: 'suspect' | 'trust' | 'claim';
  target: number; role: YongmoRole | ''; verdict: YongmoRole | 'clear' | '';
  /** Said as the accused's last word rather than in the day's talk. */
  plea?: boolean;
}
export type YongmoSpeechInput =
  | { kind: 'pass' }
  | { kind: 'suspect' | 'trust'; target: number }
  | { kind: 'claim'; role: YongmoRole; target?: number; verdict?: YongmoRole | 'clear' };
/** Votes are kept as counts only: who chose what is never recorded or shown. */
export interface YongmoTally {
  /** Votes each named seat received, by seat. */
  votes: Record<string, number>;
  /** Living seats that named nobody, or let the time run out. */
  abstain: number;
}
export interface YongmoVerdict { jail: number; free: number }
export interface YongmoDay {
  /** `victim` is the first of `victims` (-1 when none). */
  day: number; victim: number; saved: boolean;
  /** Who fell that night, in seat order. Always given in the public record; absent in a game's own record before 2026-12-15. */
  victims?: number[];
  /** null until the day's vote is counted. */
  tally: YongmoTally | null;
  /** Whom the vote accused, or -1 (a tie, or nobody named). */
  accused: number;
  /** null until judged. */
  verdict: YongmoVerdict | null;
  /** The seat jailed that day, or -1 (nobody accused, or released). */
  voted: number;
}
/** A line the accused wrote in their own words during a room's plea. */
export interface YongmoLine { day: number; seat: number; text: string }
/**
 * A line a living person wrote by day at a table of nine or more (rooms only).
 * `at`: how many of the day's statements had been made, so it keeps its place among them.
 */
export interface YongmoChatLine { day: number; seat: number; phase: 'talk' | 'vote' | 'judge'; at: number; text: string }
export type YongmoFact =
  | { kind: 'probe' | 'spy'; day: number; target: number; bandit: boolean }
  | { kind: 'guard'; day: number; target: number; saved: boolean }
  | { kind: 'divine'; day: number; target: number; role: YongmoRole };

/** The full game. Held only by a solo browser or by the server. */
export interface YongmoGame {
  v: number; size: number; seats: YongmoSeat[]; deck: YongmoRole[]; picks: number[]; slots: number[];
  roles: YongmoRole[]; alive: boolean[]; out: YongmoOut[]; phase: YongmoPhase; day: number;
  acts: Record<string, number>; facts: Record<string, YongmoFact[]>; contact: number; lastGuard: number;
  speeches: YongmoSpeech[]; spoke: Record<string, number>; order: number[]; votes: Record<string, number>;
  accused: number; pleaded: boolean; judges: Record<string, boolean>;
  /** Absent in games begun before the accused could write. */
  lines?: YongmoLine[];
  /** Absent in games begun before tables talked by day. */
  chat?: YongmoChatLine[];
  /** Lines each seat has written today, counted apart from those kept. */
  chatSaid?: Record<string, { day: number; count: number }>;
  history: YongmoDay[]; winner: YongmoTeam | '';
  /** Set in rooms; absent means the defaults of YONGMO_RULES. */
  rules?: YongmoTableRules;
}
export interface YongmoPublic {
  v: number; size: number; seats: YongmoSeat[]; alive: boolean[]; phase: YongmoPhase; day: number;
  /** Strip `n` was drawn by seat `slots[n]`, or -1. */
  slots: number[]; counts: Partial<Record<YongmoRole, number>>; out: YongmoOut[]; speeches: YongmoSpeech[];
  spoke: number[];
  /** The seat answering for itself during 'plea' and 'judge', else -1. */
  accused: number; pleaded: boolean;
  /** What accused people wrote in their own words (rooms only). Absent in a room's record from before. */
  lines?: YongmoLine[];
  /** What the living said by day in their own words (tables of nine and more). Absent in a room's record from before. */
  chat?: YongmoChatLine[];
  history: (YongmoDay & { victims: number[] })[]; winner: YongmoTeam | ''; roles: YongmoRole[];
  rules?: YongmoTableRules;
}
export interface YongmoPrivate {
  seat: number; role: YongmoRole | ''; pick: number; mates: { seat: number; role: YongmoRole }[];
  contact: number; facts: YongmoFact[]; action: { kind: YongmoActionKind; targets: number[] } | null;
  /** -1 until chosen. */
  act: number; mateActs: Record<string, number>;
  /** How many more times a bandit may change tonight's choice (0 for everyone else). */
  changes: number;
  /** -2 until cast, -1 abstained. */
  vote: number;
  /** -1 until decided, 1 jail, 0 release. */
  judge: number; spoke: boolean;
}
export type YongmoRandom = () => number;

export function yongmoTeam(role: YongmoRole | ''): YongmoTeam;
export function yongmoRoleList(size: number): YongmoRole[];
export function createYongmoGame(options: { seats: { name: string; bot?: boolean }[]; rng: YongmoRandom; roles?: YongmoRole[]; rules?: Partial<YongmoTableRules> }): YongmoGame;
export function pickYongmoCard(game: YongmoGame, seat: number, slot: number): YongmoGame;
export function yongmoDealAnother(game: YongmoGame, slot: number, role: string | null | undefined, rng: () => number): boolean;
export function yongmoBotDraw(game: YongmoGame, rng: YongmoRandom): number;
export function yongmoDrawReady(game: YongmoGame): boolean;
export function finishYongmoDraw(game: YongmoGame, rng: YongmoRandom): YongmoGame;
export function yongmoNightAction(game: YongmoGame, seat: number): { kind: YongmoActionKind; targets: number[] } | null;
export function yongmoAct(game: YongmoGame, seat: number, target: number): YongmoGame;
export function yongmoNightReady(game: YongmoGame): boolean;
export function resolveYongmoNight(game: YongmoGame, rng: YongmoRandom): YongmoGame;
export function yongmoSpeak(game: YongmoGame, seat: number, speech: YongmoSpeechInput): YongmoGame;
export function yongmoBotSpeak(game: YongmoGame, rng: YongmoRandom): number;
export function yongmoTalkReady(game: YongmoGame): boolean;
export function endYongmoTalk(game: YongmoGame, rng: YongmoRandom): YongmoGame;
export function yongmoVote(game: YongmoGame, seat: number, target: number): YongmoGame;
export function yongmoVoteReady(game: YongmoGame): boolean;
export function resolveYongmoVote(game: YongmoGame, rng: YongmoRandom): YongmoGame;
export function yongmoPlead(game: YongmoGame, seat: number, speech: YongmoSpeechInput): YongmoGame;
export const YONGMO_PLEA_LINES: number;
export const YONGMO_PLEA_TEXT: number;
/** One line in the accused's own words; `text` must already be cleaned. */
export function yongmoPleaLine(game: YongmoGame, seat: number, text: string): YongmoGame;
export const YONGMO_CHAT_FROM: number;
export const YONGMO_CHAT_TEXT: number;
export const YONGMO_CHAT_DAY: number;
export const YONGMO_CHAT_KEEP: number;
/** Whether this game's table talks in its own words by day at all. */
export function yongmoChats(game: Pick<YongmoGame, 'v' | 'size'>): boolean;
/** Whether the living may write now. */
export function yongmoChatOpen(game: Pick<YongmoGame, 'v' | 'size' | 'phase'>): boolean;
/** Lines this seat may still write today. */
export function yongmoChatLeft(game: YongmoGame, seat: number): number;
/** One line by day; `text` must already be cleaned. */
export function yongmoChatLine(game: YongmoGame, seat: number, text: string): YongmoGame;
export function yongmoBotPlea(game: YongmoGame, rng: YongmoRandom): number;
export function yongmoPleaReady(game: YongmoGame): boolean;
export function endYongmoPlea(game: YongmoGame, rng: YongmoRandom): YongmoGame;
export function yongmoJudge(game: YongmoGame, seat: number, jail: boolean): YongmoGame;
export function yongmoJudgeReady(game: YongmoGame): boolean;
export function resolveYongmoJudge(game: YongmoGame, rng: YongmoRandom): YongmoGame;
export function yongmoPublicView(game: YongmoGame): YongmoPublic;
export function yongmoPrivateView(game: YongmoGame, seat: number): YongmoPrivate;
export function yongmoRead(view: YongmoPublic, me: YongmoPrivate | null): {
  score: number[]; sure: string[]; liar: boolean[]; claim: Record<string, YongmoRole>;
  claimants: (role: YongmoRole) => number[]; deadRole: Record<string, { role: YongmoRole; weight: number }>;
};
export function playYongmoToEnd(game: YongmoGame, rng: YongmoRandom, limit?: number): YongmoGame;
