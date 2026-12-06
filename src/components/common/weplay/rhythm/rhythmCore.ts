import type { RhythmSong } from "./rhythmSongs";

export type DrumKind = "center" | "rim";
export type DrumHand = "left" | "right";
export type RhythmDifficulty = "easy" | "normal" | "hard";
export type RhythmJudgement = "perfect" | "good" | "ok" | "miss";
export interface RhythmNote {
  id: string;
  /** Seconds on the audio clock, including the count-in. */
  time: number;
  kind: DrumKind;
  hand: DrumHand;
}

export const COUNT_IN_SECONDS = 3;
export const HIT_WINDOW_SECONDS = 0.16;
export const INPUT_RECOVERY_SECONDS = 0.22;
const TIMING_EPSILON = 1e-8;

/** Largest avatar bonus to the 지화자 좋다! window, in percent (78ms at most). */
export const RHYTHM_EFFECT_LIMIT = 20;
/** A saved avatar's bonus, cut to a whole percent within the cap. */
export function rhythmPerfectBonus(percent: unknown): number {
  return Number.isSafeInteger(percent) && (percent as number) > 0
    ? Math.min(RHYTHM_EFFECT_LIMIT, percent as number)
    : 0;
}

/** Most 어이쿠 a saved avatar's pet forgives in one play. */
export const RHYTHM_SHIELD_LIMIT = 3;
/** A saved avatar's forgiven 어이쿠 count, cut to a whole number within the cap. */
export function rhythmMissShield(count: unknown): number {
  return Number.isSafeInteger(count) && (count as number) > 0
    ? Math.min(RHYTHM_SHIELD_LIMIT, count as number)
    : 0;
}

/** perfectBonus widens only the 지화자 좋다! window; 얼씨구 and 좋다 keep theirs. */
export function getJudgement(delta: number, perfectBonus = 0): RhythmJudgement {
  const distance = Math.abs(delta);
  if (!Number.isFinite(distance)) return "miss";
  const perfect = 0.065 * (1 + rhythmPerfectBonus(perfectBonus) / 100);
  if (distance <= perfect + TIMING_EPSILON) return "perfect";
  if (distance <= 0.13 + TIMING_EPSILON) return "good";
  if (distance <= HIT_WINDOW_SECONDS + TIMING_EPSILON) return "ok";
  return "miss";
}

/** Match the earliest eligible note in the ordered chart; the caller consumes it. */
export function findHit(
  notes: readonly RhythmNote[],
  judged: ReadonlySet<string>,
  kind: DrumKind,
  elapsed: number,
  hand?: DrumHand,
): RhythmNote | null {
  if (!Number.isFinite(elapsed)) return null;
  for (const note of notes) {
    if (note.time > elapsed + HIT_WINDOW_SECONDS + TIMING_EPSILON) break;
    if (
      note.kind !== kind ||
      (hand !== undefined && note.hand !== hand) ||
      judged.has(note.id)
    )
      continue;
    const delta = Math.abs(note.time - elapsed);
    // A late valid strike belongs to this note, even if the next is nearer.
    if (delta <= HIT_WINDOW_SECONDS + TIMING_EPSILON) return note;
  }
  return null;
}

export interface RhythmInputResult {
  note: RhythmNote | null;
  judgement: RhythmJudgement | "ignored";
  blockedUntil: number;
}

/** Wrong inputs extend recovery; successful fast phrases have no input cooldown. */
export function judgeInput(
  notes: readonly RhythmNote[],
  judged: ReadonlySet<string>,
  kind: DrumKind,
  hand: DrumHand,
  elapsed: number,
  blockedUntil: number,
  perfectBonus = 0,
): RhythmInputResult {
  if (
    !Number.isFinite(elapsed) ||
    notes.length === 0 ||
    elapsed < notes[0].time - HIT_WINDOW_SECONDS - TIMING_EPSILON ||
    elapsed > notes[notes.length - 1].time + HIT_WINDOW_SECONDS + TIMING_EPSILON
  )
    return { note: null, judgement: "ignored", blockedUntil };

  const note =
    elapsed + TIMING_EPSILON < blockedUntil
      ? null
      : findHit(notes, judged, kind, elapsed, hand);
  if (!note)
    return {
      note: null,
      judgement: "miss",
      blockedUntil: elapsed + INPUT_RECOVERY_SECONDS,
    };

  // The caller consumes successful notes; wrong inputs never consume future ones.
  return {
    note,
    judgement: getJudgement(elapsed - note.time, perfectBonus),
    blockedUntil,
  };
}

/** Normalized coordinates within the square drum surface (not the page). */
export function classifyDrumHit(x: number, y: number): DrumKind | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const radius = Math.hypot(x - 0.5, y - 0.5);
  if (radius > 0.5 + TIMING_EPSILON) return null;
  return radius <= 0.36 + TIMING_EPSILON ? "center" : "rim";
}

export interface RhythmScore {
  score: number;
  combo: number;
  maxCombo: number;
  perfect: number;
  good: number;
  ok: number;
  miss: number;
  /** 어이쿠 forgiven by the avatar's pet: no miss, no lost combo, no points. */
  shielded?: number;
}

export const FEVER_BONUSES = [0, 0.05, 0.1, 0.25, 0.5] as const;
export function getFeverTier(combo: number): 0 | 1 | 2 | 3 | 4 {
  return combo >= 100
    ? 4
    : combo >= 50
      ? 3
      : combo >= 20
        ? 2
        : combo >= 10
          ? 1
          : 0;
}

export function createScore(): RhythmScore {
  return {
    score: 0,
    combo: 0,
    maxCombo: 0,
    perfect: 0,
    good: 0,
    ok: 0,
    miss: 0,
  };
}

export function applyJudgement(
  score: RhythmScore,
  judgement: RhythmJudgement,
  missShield = 0,
): RhythmScore {
  if (judgement === "miss" && (score.shielded ?? 0) < missShield)
    return { ...score, shielded: (score.shielded ?? 0) + 1 };
  const combo = judgement === "miss" ? 0 : score.combo + 1;
  const points = Math.round(
    { perfect: 1000, good: 650, ok: 300, miss: 0 }[judgement] *
      (1 + FEVER_BONUSES[getFeverTier(combo)]),
  );
  return {
    ...score,
    score: score.score + points,
    combo,
    maxCombo: Math.max(score.maxCombo, combo),
    [judgement]: score[judgement] + 1,
  };
}

/** Consume expired notes in chart order, stopping on the exact challenge limit. */
export function advanceMissedNotes(
  notes: readonly RhythmNote[],
  judged: Set<string>,
  initial: RhythmScore,
  elapsed: number,
  missLimit = Infinity,
  missShield = 0,
) {
  let score = initial;
  for (const note of notes) {
    const deadline = note.time + HIT_WINDOW_SECONDS;
    if (deadline + TIMING_EPSILON >= elapsed) break;
    if (judged.has(note.id)) continue;
    judged.add(note.id);
    score = applyJudgement(score, "miss", missShield);
    if (score.miss >= missLimit)
      return {
        score,
        terminated: true,
        endedAt: deadline + TIMING_EPSILON * 2,
      };
  }
  return { score, terminated: false, endedAt: elapsed };
}

/** The server and browser share scoring and chronological challenge termination. */
export function replayRhythmPerformance(
  notes: readonly RhythmNote[],
  events: readonly { time: number; kind: DrumKind; hand: DrumHand }[],
  endTime: number,
  missLimit = Infinity,
  perfectBonus = 0,
  missShield = 0,
) {
  const judged = new Set<string>();
  let score = createScore();
  let recovery = 0;
  let processedEvents = 0;
  for (const event of events) {
    if (event.time > endTime + TIMING_EPSILON) break;
    const advanced = advanceMissedNotes(
      notes,
      judged,
      score,
      event.time,
      missLimit,
      missShield,
    );
    score = advanced.score;
    if (advanced.terminated) return { ...advanced, processedEvents };
    const input = judgeInput(
      notes,
      judged,
      event.kind,
      event.hand,
      event.time,
      recovery,
      perfectBonus,
    );
    recovery = input.blockedUntil;
    processedEvents++;
    if (input.judgement === "ignored") continue;
    if (input.note) judged.add(input.note.id);
    score = applyJudgement(score, input.judgement, missShield);
    if (score.miss >= missLimit)
      return { score, terminated: true, endedAt: event.time, processedEvents };
  }
  return {
    ...advanceMissedNotes(notes, judged, score, endTime, missLimit, missShield),
    processedEvents,
  };
}

const CHART_LEVEL: Record<RhythmDifficulty, number> = {
  easy: 1,
  normal: 2,
  hard: 3,
};

/**
 * An arranged song's own kick and snare play every stroke of the 휘모리 chart;
 * easier charts keep its stronger strokes. Earlier song versions derive charts
 * from melody onsets: easier charts retain accented onsets and hard adds audible
 * accompaniment beats. No randomness or frame-based timing.
 */
export function createChart(
  song: RhythmSong,
  difficulty: RhythmDifficulty,
): RhythmNote[] {
  const secondsPerBeat = 60 / song.bpm;
  if (song.arrangement)
    return song.arrangement.hits
      .filter((hit) => hit.level <= CHART_LEVEL[difficulty])
      .map((hit, i) => ({
        id: `${song.id}-${difficulty}-${i}`,
        time: COUNT_IN_SECONDS + hit.beat * secondsPerBeat,
        kind: hit.kind,
        hand: i % 2 === 0 ? "left" : "right",
      }));
  const candidates = new Map<number, DrumKind>();
  let lastEasyBeat = -Infinity;
  let lastNormalBeat = -Infinity;
  for (let i = 0; i < song.melody.length; i++) {
    const event = song.melody[i];
    const accented = Math.abs(event.beat % song.beatsPerBar) < 0.001;
    const kind: DrumKind = accented || i % 3 !== 2 ? "center" : "rim";
    const minGap = difficulty === "easy" ? 1.5 : 0.5;
    const lastBeat = difficulty === "easy" ? lastEasyBeat : lastNormalBeat;
    if (difficulty === "hard" || event.beat - lastBeat >= minGap - 0.001) {
      candidates.set(Math.round(event.beat * 1000), kind);
      lastEasyBeat = event.beat;
      lastNormalBeat = event.beat;
    }
  }
  if (difficulty === "hard") {
    for (let beat = 0; beat < song.totalBeats; beat += 1) {
      const key = Math.round(beat * 1000);
      // Avoid two different targets inside one hit window at fast ornaments.
      if ([...candidates.keys()].every((k) => Math.abs(k - key) >= 320)) {
        candidates.set(key, beat % song.beatsPerBar === 0 ? "center" : "rim");
      }
    }
  }
  return [...candidates.entries()]
    .sort(([a], [b]) => a - b)
    .map(([beat, kind], i) => ({
      id: `${song.id}-${difficulty}-${i}`,
      time: COUNT_IN_SECONDS + (beat / 1000) * secondsPerBeat,
      kind,
      hand: i % 2 === 0 ? "left" : "right",
    }));
}
