import { COUNT_IN_SECONDS, type DrumKind } from "./rhythmCore";

export interface MelodyEvent {
  beat: number;
  length: number;
  midi: number;
}
export type RhythmLeadVoice =
  | "piri"
  | "daegeum"
  | "brass"
  | "gayageum"
  | "celesta";
/** One drum stroke of the song. Level 1 is in every chart, 2 from 자진모리, 3 only in 휘모리. */
export interface RhythmHitMark {
  beat: number;
  kind: DrumKind;
  level: 1 | 2 | 3;
}
export interface RhythmChord {
  beat: number;
  length: number;
  /** Pitch class of the root, 0 = C. */
  root: number;
  /** Semitones above the root. */
  intervals: readonly number[];
}
export interface RhythmSection {
  beat: number;
  beats: number;
  /** 0 sparse, 1 verse, 2 chorus, 3 final chorus. */
  energy: 0 | 1 | 2 | 3;
  voice: RhythmLeadVoice;
}
/**
 * A full band arrangement. The song's own kick and snare play exactly these
 * strokes, so every note on the lane is a beat the player can hear.
 */
export interface RhythmArrangement {
  hits: readonly RhythmHitMark[];
  chords: readonly RhythmChord[];
  bass: readonly MelodyEvent[];
  harmony: readonly MelodyEvent[];
  sections: readonly RhythmSection[];
  /** Sub-beats of the steady hi-hat. Three keeps the 세마치 lilt. */
  pulse: 2 | 3 | 4;
}
export interface RhythmSong {
  id: string;
  title: string;
  subtitle: string;
  bpm: number;
  beatsPerBar: number;
  totalBeats: number;
  /** Total seconds, including count-in and release tail. */
  duration: number;
  melody: readonly MelodyEvent[];
  bassRoots: readonly number[];
  style: "arirang" | "rock" | "festival" | "anthem" | "carol";
  credit: string;
  /** Present on the current songs; the earlier versions derive charts from the melody. */
  arrangement?: RhythmArrangement;
}

type Tone = readonly [midi: number, beats: number];
type Bar = readonly Tone[];
const REST = 0;

function makeSong(
  meta: Omit<RhythmSong, "duration" | "melody" | "totalBeats">,
  bars: readonly Bar[],
  repeats = 2,
): RhythmSong {
  const melody: MelodyEvent[] = [];
  let beat = 0;
  for (let repeat = 0; repeat < repeats; repeat++) {
    for (const bar of bars) {
      for (const [midi, length] of bar) {
        if (midi !== REST) melody.push({ midi, length, beat });
        beat += length;
      }
    }
  }
  const totalBeats = Math.round(beat * 1000) / 1000;
  return {
    ...meta,
    melody,
    totalBeats,
    duration: COUNT_IN_SECONDS + (totalBeats * 60) / meta.bpm + 1.2,
  };
}

/**
 * Traditional Bonjo Arirang only. Melody checked against the National Gugak
 * Center's 교과서표준악보집, printed p.344 (단소 13. 아리랑):
 * https://www.gugak.go.kr/userfiles/files/textbook_final.pdf
 * The traditional pitches 仲/林/無/潢/汰/㳞 are transposed to G/A/C/D/E/G.
 * Three subdivisions per beat preserve its 세마치 lilt; ornaments are simplified.
 * The underlying Arirang is described as expired copyright by the Korea
 * Copyright Commission (wrtSn=13289671). No modern recording/arrangement copied.
 */
const ARIRANG_BARS: readonly Bar[] = [
  [
    [67, 5 / 3],
    [69, 1 / 3],
    [67, 2 / 3],
    [69, 1 / 3],
  ],
  [
    [72, 5 / 3],
    [74, 1 / 3],
    [72, 2 / 3],
    [74, 1 / 3],
  ],
  [
    [76, 1],
    [74, 1 / 3],
    [76, 1 / 3],
    [74, 1 / 3],
    [72, 2 / 3],
    [69, 1 / 3],
  ],
  [
    [67, 5 / 3],
    [69, 1 / 3],
    [67, 1 / 3],
    [69, 1 / 3],
    [REST, 1 / 3],
  ],
  [
    [72, 5 / 3],
    [74, 1 / 3],
    [72, 2 / 3],
    [74, 1 / 3],
  ],
  [
    [76, 2 / 3],
    [74, 1 / 3],
    [72, 2 / 3],
    [69, 1 / 3],
    [67, 2 / 3],
    [69, 1 / 3],
  ],
  [
    [72, 5 / 3],
    [74, 1 / 3],
    [72, 1],
  ],
  [
    [72, 2],
    [REST, 1],
  ],
  [
    [79, 2],
    [79, 1],
  ],
  [
    [79, 1],
    [76, 1],
    [74, 1],
  ],
  [
    [76, 1],
    [74, 1 / 3],
    [76, 1 / 3],
    [74, 1 / 3],
    [72, 2 / 3],
    [69, 1 / 3],
  ],
  [
    [67, 5 / 3],
    [69, 1 / 3],
    [67, 1 / 3],
    [69, 1 / 3],
    [REST, 1 / 3],
  ],
  [
    [72, 5 / 3],
    [74, 1 / 3],
    [72, 2 / 3],
    [74, 1 / 3],
  ],
  [
    [76, 2 / 3],
    [74, 1 / 3],
    [72, 2 / 3],
    [69, 1 / 3],
    [67, 2 / 3],
    [69, 1 / 3],
  ],
  [
    [72, 5 / 3],
    [74, 1 / 3],
    [72, 1],
  ],
  [
    [72, 2],
    [REST, 1],
  ],
];

/** Independently composed for Westory. These are not altered versions of the
 * requested copyrighted works 얼씨구야 / 풍년 / 아름다운 나라. Only broad styles
 * (folk rock, harvest festival, spacious anthem) inform these new melodies. */
const RUN_BARS: readonly Bar[] = [
  [
    [74, 0.5],
    [69, 0.5],
    [74, 1],
    [76, 0.5],
    [81, 0.5],
    [78, 1],
  ],
  [
    [76, 1],
    [69, 0.5],
    [71, 0.5],
    [74, 1],
    [REST, 1],
  ],
  [
    [78, 0.5],
    [81, 0.5],
    [83, 1],
    [81, 0.5],
    [78, 0.5],
    [76, 1],
  ],
  [
    [74, 1.5],
    [71, 0.5],
    [69, 1],
    [REST, 1],
  ],
  [
    [71, 0.5],
    [74, 1],
    [78, 0.5],
    [76, 0.5],
    [74, 0.5],
    [69, 1],
  ],
  [
    [71, 1],
    [76, 1],
    [78, 0.5],
    [81, 0.5],
    [83, 1],
  ],
  [
    [81, 0.5],
    [76, 0.5],
    [78, 1],
    [74, 0.5],
    [71, 0.5],
    [76, 1],
  ],
  [
    [74, 3],
    [REST, 1],
  ],
  [
    [86, 1],
    [81, 0.5],
    [83, 0.5],
    [78, 1],
    [76, 1],
  ],
  [
    [81, 0.5],
    [78, 0.5],
    [74, 1],
    [71, 1],
    [69, 1],
  ],
  [
    [74, 0.5],
    [78, 0.5],
    [76, 1],
    [81, 0.5],
    [83, 0.5],
    [81, 1],
  ],
  [
    [74, 3],
    [REST, 1],
  ],
];
const HARVEST_BARS: readonly Bar[] = [
  [
    [69, 0.5],
    [72, 0.5],
    [76, 0.5],
    [74, 1],
    [72, 0.5],
  ],
  [
    [67, 1.5],
    [69, 0.5],
    [72, 1],
  ],
  [
    [74, 0.5],
    [79, 1],
    [76, 0.5],
    [74, 0.5],
    [72, 0.5],
  ],
  [
    [69, 2.5],
    [REST, 0.5],
  ],
  [
    [76, 0.5],
    [72, 0.5],
    [69, 0.5],
    [67, 1],
    [64, 0.5],
  ],
  [
    [67, 1],
    [72, 0.5],
    [74, 1],
    [76, 0.5],
  ],
  [
    [79, 0.5],
    [76, 0.5],
    [72, 0.5],
    [74, 1],
    [69, 0.5],
  ],
  [
    [72, 2],
    [REST, 1],
  ],
  [
    [81, 1],
    [79, 0.5],
    [76, 0.5],
    [72, 1],
  ],
  [
    [74, 0.5],
    [69, 1],
    [67, 0.5],
    [72, 1],
  ],
  [
    [76, 1.5],
    [79, 0.5],
    [81, 1],
  ],
  [
    [79, 0.5],
    [74, 0.5],
    [72, 1.5],
    [REST, 0.5],
  ],
  [
    [69, 0.5],
    [74, 0.5],
    [76, 1],
    [72, 1],
  ],
  [
    [67, 0.5],
    [69, 0.5],
    [72, 0.5],
    [76, 1],
    [74, 0.5],
  ],
  [
    [72, 1],
    [69, 0.5],
    [67, 0.5],
    [64, 1],
  ],
  [
    [69, 2.5],
    [REST, 0.5],
  ],
];
const LANDSCAPE_BARS: readonly Bar[] = [
  [
    [62, 1],
    [69, 1.5],
    [66, 0.5],
    [64, 1],
  ],
  [
    [71, 2],
    [69, 1],
    [66, 1],
  ],
  [
    [74, 1.5],
    [73, 0.5],
    [69, 1],
    [71, 1],
  ],
  [
    [66, 3],
    [REST, 1],
  ],
  [
    [64, 1],
    [66, 1],
    [71, 1.5],
    [69, 0.5],
  ],
  [
    [73, 2],
    [76, 1],
    [74, 1],
  ],
  [
    [71, 1],
    [66, 0.5],
    [69, 0.5],
    [64, 1],
    [62, 1],
  ],
  [
    [69, 3],
    [REST, 1],
  ],
  [
    [74, 1],
    [81, 1],
    [78, 1.5],
    [76, 0.5],
  ],
  [
    [73, 2],
    [74, 1],
    [69, 1],
  ],
  [
    [71, 1],
    [76, 1.5],
    [78, 0.5],
    [74, 1],
  ],
  [
    [69, 3],
    [REST, 1],
  ],
  [
    [66, 1.5],
    [71, 0.5],
    [69, 1],
    [64, 1],
  ],
  [
    [62, 1],
    [66, 1],
    [69, 1],
    [73, 1],
  ],
  [
    [74, 2],
    [69, 1],
    [66, 1],
  ],
  [
    [62, 3],
    [REST, 1],
  ],
];

/**
 * The versions played until the week of 2026-11-30. A challenge of that week,
 * its ranking and its replay keep these charts; practice uses RHYTHM_SONGS.
 */
export const LEGACY_RHYTHM_SONGS: readonly RhythmSong[] = [
  makeSong(
    {
      id: "arirang",
      title: "아리랑",
      subtitle: "전통 선율 · 세마치 록",
      bpm: 126,
      beatsPerBar: 3,
      style: "arirang",
      bassRoots: [
        48, 48, 53, 55, 48, 55, 48, 48, 53, 53, 55, 55, 48, 55, 48, 48,
      ],
      credit: "전통 민요 아리랑 · 위스토리 자체 합성 편곡",
    },
    ARIRANG_BARS,
  ),
  makeSong(
    {
      id: "eolssu-run",
      title: "얼쑤, 달려라",
      subtitle: "창작곡 · 경쾌한 국악 록",
      bpm: 132,
      beatsPerBar: 4,
      style: "rock",
      bassRoots: [50, 50, 47, 45, 43, 45, 47, 50, 43, 47, 45, 50],
      credit: "위스토리 자체 창작곡 · 외부 음원 미사용",
    },
    RUN_BARS,
  ),
  makeSong(
    {
      id: "harvest-yard",
      title: "풍년 마당",
      subtitle: "창작곡 · 여섯 박의 잔치",
      bpm: 120,
      beatsPerBar: 3,
      style: "festival",
      bassRoots: [
        45, 48, 43, 45, 41, 43, 48, 45, 41, 43, 45, 48, 41, 43, 45, 45,
      ],
      credit: "위스토리 자체 창작곡 · 외부 음원 미사용",
    },
    HARVEST_BARS,
  ),
  makeSong(
    {
      id: "our-landscape",
      title: "우리의 강산",
      subtitle: "창작곡 · 웅장한 행진",
      bpm: 84,
      beatsPerBar: 4,
      style: "anthem",
      bassRoots: [
        38, 43, 47, 45, 40, 45, 43, 45, 38, 47, 43, 45, 43, 45, 38, 38,
      ],
      credit: "위스토리 자체 창작곡 · 외부 음원 미사용",
    },
    LANDSCAPE_BARS,
    1,
  ),
];

/**
 * A bar is written as [melody, chords, strokes].
 * Melody: "A4:.5 D5:1 r:1" (note:beats, r rests). Chords: "Dm" or "C:2 A:2".
 * Strokes: one character per grid step, D/d/o 쿵 and K/k/x 덕 for levels 1/2/3.
 */
type ArrangedBar = readonly [melody: string, chords: string, strokes: string];
interface ArrangedSection {
  energy: RhythmSection["energy"];
  voice: RhythmLeadVoice;
  /** One bar of bass on its own grid: R root, F fifth, O octave, - hold, . rest. */
  bass: string;
  harmony?: boolean;
  bars: readonly ArrangedBar[];
}

const PITCH: Readonly<Record<string, number>> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};
const QUALITY: Readonly<Record<string, readonly number[]>> = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  "5": [0, 7],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  "7": [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
};
const STROKES: Readonly<Record<string, Pick<RhythmHitMark, "kind" | "level">>> =
  {
    D: { kind: "center", level: 1 },
    d: { kind: "center", level: 2 },
    o: { kind: "center", level: 3 },
    K: { kind: "rim", level: 1 },
    k: { kind: "rim", level: 2 },
    x: { kind: "rim", level: 3 },
  };
const pitchClass = (name: string) =>
  (PITCH[name[0]] ?? NaN) + (name[1] === "#" ? 1 : name[1] === "b" ? -1 : 0);
const noteOf = (name: string) =>
  12 * (Number(name.replace(/^[A-G][#b]?/, "")) + 1) + pitchClass(name);
const lengthOf = (value = "") => {
  const [top, bottom = "1"] = value.split("/");
  return Number(top) / Number(bottom);
};
const FLAT_NAMES = [
  "C",
  "Db",
  "D",
  "Eb",
  "E",
  "F",
  "Gb",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
];
/** Moves the melody of bars written as printed, in the score's own key. */
const shifted = (
  semitones: number,
  bars: readonly ArrangedBar[],
): ArrangedBar[] =>
  bars.map(([tones, chords, strokes]) => [
    tones.replace(
      /\b([A-G][#b]?)(\d)\b/g,
      (_, name: string, octave: string) => {
        const midi = noteOf(name + octave) + semitones;
        return FLAT_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
      },
    ),
    chords,
    strokes,
  ]);

/** Authoring mistakes found while building; the song checks require none. */
export const RHYTHM_ARRANGEMENT_ISSUES: string[] = [];

function makeArrangedSong(
  meta: Omit<
    RhythmSong,
    "duration" | "melody" | "totalBeats" | "bassRoots" | "arrangement"
  >,
  scale: readonly number[],
  pulse: RhythmArrangement["pulse"],
  sections: readonly ArrangedSection[],
): RhythmSong {
  const melody: MelodyEvent[] = [];
  const harmony: MelodyEvent[] = [];
  const bass: MelodyEvent[] = [];
  const hits: RhythmHitMark[] = [];
  const chords: RhythmChord[] = [];
  const parts: RhythmSection[] = [];
  const bassRoots: number[] = [];
  const issue = (bar: number, text: string) =>
    RHYTHM_ARRANGEMENT_ISSUES.push(`${meta.id} bar ${bar + 1}: ${text}`);
  // Two scale steps below: open fourths and thirds, the colour of 국악 ensembles.
  const below = (midi: number) => {
    let note = midi;
    for (let steps = 0; steps < 2; )
      if (scale.includes((((--note % 12) + 12) % 12) as number)) steps++;
    return note;
  };
  const per = meta.beatsPerBar;
  let bar = 0;
  for (const section of sections) {
    parts.push({
      beat: bar * per,
      beats: section.bars.length * per,
      energy: section.energy,
      voice: section.voice,
    });
    for (const [tones, symbols, strokes] of section.bars) {
      const start = bar * per;
      let beat = start;
      for (const token of tones.split(" ")) {
        const [name, value] = token.split(":");
        const length = lengthOf(value);
        if (name !== "r") {
          const midi = noteOf(name);
          if (!Number.isFinite(midi) || !(length > 0)) issue(bar, token);
          melody.push({ beat, length, midi });
          if (section.harmony)
            harmony.push({ beat, length, midi: below(midi) });
        }
        beat += length;
      }
      if (Math.abs(beat - start - per) > 1e-6)
        issue(bar, `melody lasts ${beat - start} beats`);

      const names = symbols.split(" ");
      const first = chords.length;
      let chordBeat = start;
      for (const symbol of names) {
        const [name, value] = symbol.split(":");
        const length =
          value === undefined ? per / names.length : lengthOf(value);
        const match = /^([A-G][#b]?)(.*)$/.exec(name);
        const intervals = match ? QUALITY[match[2]] : undefined;
        if (!match || !intervals) issue(bar, `chord ${symbol}`);
        chords.push({
          beat: chordBeat,
          length,
          root: match ? (pitchClass(match[1]) + 12) % 12 : 0,
          intervals: intervals ?? QUALITY[""],
        });
        chordBeat += length;
      }
      if (Math.abs(chordBeat - start - per) > 1e-6)
        issue(bar, `chords last ${chordBeat - start} beats`);
      bassRoots.push(36 + chords[first].root);

      if (strokes.length % per) issue(bar, `strokes ${strokes}`);
      for (let i = 0; i < strokes.length; i++) {
        const stroke = STROKES[strokes[i]];
        if (stroke)
          hits.push({ beat: start + (i * per) / strokes.length, ...stroke });
        else if (strokes[i] !== "-") issue(bar, `stroke ${strokes[i]}`);
      }

      const step = per / section.bass.length;
      let held: MelodyEvent | null = null;
      for (let i = 0; i < section.bass.length; i++) {
        const symbol = section.bass[i];
        if (symbol === "-") {
          if (held) held.length += step;
          continue;
        }
        held = null;
        if (symbol === ".") continue;
        const at = start + i * step;
        let chord = chords[first];
        for (let c = chords.length - 1; c >= first; c--)
          if (chords[c].beat <= at + 1e-6) {
            chord = chords[c];
            break;
          }
        const offset = { R: 0, F: 7, O: 12 }[symbol];
        if (offset === undefined) issue(bar, `bass ${symbol}`);
        held = {
          beat: at,
          length: step,
          midi: 36 + chord.root + (offset ?? 0),
        };
        bass.push(held);
      }
      bar++;
    }
  }
  const totalBeats = bar * per;
  return {
    ...meta,
    melody,
    bassRoots,
    totalBeats,
    duration: COUNT_IN_SECONDS + (totalBeats * 60) / meta.bpm + 1.2,
    arrangement: { hits, chords, bass, harmony, sections: parts, pulse },
  };
}

// 본조 아리랑 phrases (see ARIRANG_BARS above), re-arranged on a 세마치 grid.
const A1 = "G4:5/3 A4:1/3 G4:2/3 A4:1/3";
const A2 = "C5:5/3 D5:1/3 C5:2/3 D5:1/3";
const A3 = "E5:1 D5:1/3 E5:1/3 D5:1/3 C5:2/3 A4:1/3";
const A4 = "G4:5/3 A4:1/3 G4:1/3 A4:1/3 r:1/3";
const A6 = "E5:2/3 D5:1/3 C5:2/3 A4:1/3 G4:2/3 A4:1/3";
const A7 = "C5:5/3 D5:1/3 C5:1";
const ARIRANG_VERSE: readonly ArrangedBar[] = [
  [A1, "C", "D--d-xK--"],
  [A2, "F", "D--d-xK--"],
  [A3, "C:2 Am:1", "D--dx-K--"],
  [A4, "G", "D--d-xK--"],
  [A2, "F", "D--d-xK--"],
  [A6, "C:2 G:1", "D-xd-xK-x"],
  [A7, "F:2 G:1", "D--d-xK--"],
  ["C5:2 r:1", "C", "D--d--K-x"],
  ["G5:2 G5:1", "C", "D--d--K--"],
  ["G5:1 E5:1 D5:1", "C:2 G:1", "D--d--K--"],
  [A3, "C:2 Am:1", "D--dx-K--"],
  [A4, "G", "D--d-xK--"],
  [A2, "F", "D--d-xK--"],
  [A6, "C:2 G:1", "D-xd-xK-x"],
  [A7, "F:2 G:1", "D--d-xK--"],
  ["C5:2 r:1", "C", "D--d--K--"],
];
// In the chorus the drum follows the sung rhythm itself.
const ARIRANG_CHORUS: readonly ArrangedBar[] = [
  [A1, "C", "D--k-xD-x"],
  [A2, "F", "D--k-xD-x"],
  [A3, "C:2 Am:1", "D--kxxD-x"],
  [A4, "G", "D--k-xDx-"],
  [A2, "F", "D--k-xD-x"],
  [A6, "C:2 G:1", "D-xk-xD-x"],
  [A7, "F:2 G:1", "D--k-xD--"],
  ["C5:2 r:1", "C", "D--k--K-x"],
  ["G5:2 G5:1", "C", "D--K--D--"],
  ["G5:1 E5:1 D5:1", "C:2 G:1", "D--K--D--"],
  [A3, "C:2 Am:1", "D--kxxD-x"],
  [A4, "G", "D--k-xDx-"],
  [A2, "F", "D--k-xD-x"],
  [A6, "C:2 G:1", "D-xk-xD-x"],
  [A7, "F:2 G:1", "D--k-xD--"],
  ["C5:2 r:1", "C", "D--k--K--"],
];

// 얼쑤, 달려라: an original hook in D minor pentatonic (계면조 colour).
const RUN_HOOK = "A4:.5 D5:1 C5:.5 D5:1 F5:1";
const RUN_CHORUS: readonly ArrangedBar[] = [
  [RUN_HOOK, "Dm", "Dk-xD-K-"],
  ["F5:.5 D5:.5 C5:1 D5:2", "Bb", "Dxk-D-x-"],
  ["C5:1 A4:.5 C5:1 D5:.5 C5:1", "F", "D-kxdxK-"],
  ["G4:1.5 A4:.5 C5:1 r:1", "C", "D--xD-kx"],
  [RUN_HOOK, "Dm", "Dk-xD-K-"],
  ["G5:.5 F5:.5 D5:1 F5:1 G5:1", "Bb", "Dxk-D-K-"],
  ["G5:1.5 F5:.5 D5:1 C5:1", "C", "D-kxD-K-"],
];

// 풍년 마당: an original festival tune in G major pentatonic.
const YARD_HOOK = "E5:.5 G5:1 A5:.5 G5:1 E5:1";
const YARD_CHORUS: readonly ArrangedBar[] = [
  [YARD_HOOK, "C", "Dk-xD-K-"],
  ["D5:.5 E5:1 D5:.5 A4:2", "D", "Dk-xD-k-"],
  ["B4:.5 D5:1 B4:.5 G4:1 A4:1", "G", "Dk-xD-K-"],
  ["B4:1.5 G4:.5 E4:2", "Em", "D-kxD-kx"],
  [YARD_HOOK, "C", "Dk-xD-K-"],
  ["D5:.5 E5:1 G5:.5 A5:2", "D", "Dk-xD-k-"],
  ["B5:1 A5:.5 G5:.5 E5:1 D5:1", "G", "D-kxD-K-"],
];

// 우리의 강산: an original anthem in D major pentatonic.
const LAND_CHORUS: readonly ArrangedBar[] = [
  ["F#5:1.5 E5:.5 D5:1 A4:1", "D", "D-kxD-K-"],
  ["E5:1.5 D5:.5 E5:1 A5:1", "A", "D-kxD-K-"],
  ["F#5:1.5 E5:.5 D5:1 B4:1", "Bm", "D-kxD-K-"],
  ["B4:1.5 D5:.5 E5:2", "G", "D-kxK-kx"],
  ["F#5:1.5 E5:.5 D5:1 A4:1", "D", "D-kxD-K-"],
  ["E5:1.5 D5:.5 E5:1 F#5:.5 A5:.5", "A", "D-kxD-Kx"],
  ["B5:2 A5:1 F#5:1", "G", "D-k-D-K-"],
  ["E5:1 F#5:1 D5:2", "A:2 D:2", "D-K-D-k-"],
];

// The folk songs follow the 국립국악원 교과서 국악 표준악보 melodies. Melodies
// are written as printed and moved by `shifted`; chords are written as played.
// 9/8 and 12/8 bars count dotted beats.
// 도라지 타령 (경기 민요), printed in F: 세마치 three beats a bar.
const DJ_M2 = "A4:5/3 G4:1/3 F4:1";
const DJ_M6 = "G4:2/3 A4:1/3 G4:2/3 F4:1/3 D4:1/3 C4:2/3";
const DJ_M7 = "D4:1 F4:5/3 D4:1/3";
const DJ_M8 = "C4:2 r:1";
const DJ_R1 = "D4:1 D4:2/3 F4:1/3 C4:1";
const DORAJI_VERSE = shifted(7, [
  ["A4:1 A4:1 A4:1", "C", "D--d-xK--"],
  [DJ_M2, "Am", "D--d-xK--"],
  ["C5:2 D5:2/3 C5:1/3", "C", "D--d--K-x"],
  [DJ_M2, "Am", "D--d-xK--"],
  ["G4:2/3 A4:1/3 A4:2", "G:1 C:2", "D-xd--K--"],
  [DJ_M6, "G:1 C:1 Am:1", "D-xd-xKx-"],
  [DJ_M7, "F", "D--d--K-x"],
  [DJ_M8, "G", "D--d--K--"],
]);
const DORAJI_CHORUS = shifted(7, [
  [DJ_R1, "Am:2 G:1", "D--k-xD--"],
  [DJ_R1, "Am:2 G:1", "D--k-xD-x"],
  ["F4:1 F4:5/3 G4:1/3", "C:2 G:1", "D--k--K-x"],
  ["F4:2 G4:1", "F:2 G:1", "D--k-xK-x"],
  ["A4:1 A4:1 A4:1", "C", "D--K--D-x"],
  [DJ_M2, "Am", "D--k-xD--"],
  ["C5:2/3 C5:1/3 C5:1 D5:2/3 C5:1/3", "C:2 F:1", "D-xK--D-x"],
  [DJ_M2, "Am", "D--k-xD--"],
  ["G4:2/3 A4:1/3 A4:1 A4:1", "G:1 C:2", "D-xK--D--"],
  [DJ_M6, "G:1 C:1 Am:1", "D-xk-xDx-"],
  ["D4:1 F4:1 D4:1", "F", "D--K--D--"],
  [DJ_M8, "G", "D--k--K--"],
]);

// 태평가 (정사인 곡, 신민요), printed in E♭: 굿거리 12/8, four beats a bar.
const TP_T1 =
  "G4:1/3 G4:1/3 G4:1/6 F4:1/6 Eb4:1/3 F4:1/6 Eb4:1/6 F4:1/6 G4:1/6 F4:1/6 Eb4:1/6 C4:1/6 Bb3:1/6 C4:1/3 Bb3:2/3 r:1/3";
const TAEPYEONG_VERSE = shifted(7, [
  [TP_T1, "Bb:2 Gm:1 F:1", "D-kd--K-kD-x"],
  [
    "G4:1/3 Bb4:1/3 G4:1/6 F4:1/6 Eb4:1/3 F4:1/6 Eb4:1/6 F4:1/6 G4:1/6 F4:1/6 Eb4:1/6 C4:1/6 Bb3:1/6 C4:1/3 Bb3:2/3 r:1/3",
    "Bb:2 Gm:1 F:1",
    "D-kd--K-kD--",
  ],
  [
    "Bb3:1/6 C4:1/6 Eb4:2/3 Eb4:1 G4:1/3 F4:1/6 Bb4:1/6 G4:1/6 F4:1/6 Eb4:1/3 F4:1/6 Eb4:1/6 C4:1/6 Bb3:1/6",
    "Bb:1 Eb:1 Bb:1 F:1",
    "D-kd-xK-kD-x",
  ],
  [
    "Eb4:1/3 F4:1/3 F4:1/6 Eb4:1/6 C4:1/3 Bb3:1/3 G4:1/6 F4:1/6 Eb4:1/3 F4:1/6 Eb4:1/6 C4:1/3 Bb3:2/3 r:1/3",
    "Bb:1 F:1 Gm:1 F:1",
    "D-kd--K-kDkx",
  ],
]);
const TAEPYEONG_CHORUS = shifted(7, [
  ["G4:1/6 F4:1/6 G4:1/6 Bb4:19/6 r:1/3", "Bb:2 Gm:1 F:1", "D--K--D-kd-x"],
  [
    "C5:1/3 C5:1/6 C5:1/6 Bb4:1/3 C5:1/3 C5:1/6 C5:1/6 Bb4:1/3 C5:1/6 Bb4:1/6 C5:1/6 Eb5:3/2",
    "Gm:2 Eb:1 Bb:1",
    "DkxDkxDx-K--",
  ],
  [
    "C5:1/3 Bb4:1/3 G4:1/6 F4:1/6 Bb4:1/3 Bb4:2/3 C5:1/3 Bb4:1/6 Eb5:1/6 C5:1/6 Bb4:1/6 G4:1/3 G4:2/3",
    "Gm:1 Bb:1 Eb:1 Gm:1",
    "Dk-Kd-DkxK-d",
  ],
  [
    "F4:1/2 G4:1/6 Bb4:2/3 C5:1/6 Eb5:1/6 C5:1/6 Bb4:1/6 G4:1/6 F4:1/6 Bb4:1/3 F4:1/6 Eb4:1/6 Eb4:1/3 F4:1/6 Eb4:1/6 C4:1/6 Bb3:1/6",
    "F:1 Gm:1 Bb:1 F:1",
    "D-kKd-DxkKdx",
  ],
  [
    "Eb4:1/3 Eb4:2/3 Eb4:1/3 F4:1/6 Eb4:1/6 F4:1/6 G4:1/6 F4:1/6 Eb4:1/6 C4:1/6 Bb3:1/6 C4:1/3 Bb3:2/3 r:1/3",
    "Bb:2 Gm:1 F:1",
    "Dk-KkxDk-D--",
  ],
]);

// 밀양 아리랑 (경상도 민요), printed in F: 세마치 three beats a bar.
const MY_1 = "D5:1/3 D5:2/3 C5:2/3 C5:1/3 A4:1";
const MY_4 = "C5:4/3 D5:1/3 C5:1/3 A4:1";
const MY_7 = "F4:1 F4:1/3 G4:1/3 F4:1/3 D4:1/3 C4:1/3 A3:1/3";
const MY_8 = "D4:5/3 F4:1/3 D4:1";
const MR_1 = "D4:2/3 A3:1/3 D4:2/3 F4:1/3 D4:1";
const MIRYANG_VERSE = shifted(7, [
  [MY_1, "Am:1 G:1 Am:1", "Dx-d-xK--"],
  [MY_1, "Am:1 G:1 Em:1", "Dx-d-xK-x"],
  [
    "D5:1 C5:1/3 D5:1/3 C5:1/3 A4:1/3 G4:1/3 A4:1/3",
    "Am:1 G:1 Em:1",
    "D--dxxKx-",
  ],
  [MY_4, "C:2 Am:1", "D--dxxK--"],
  ["A4:1/3 A4:2/3 G4:2/3 F4:1/3 D4:1/3 F4:2/3", "C:1 G:1 Am:1", "Dx-d-xKx-"],
  ["A4:1/3 A4:2/3 G4:2/3 C5:1/3 A4:2/3 G4:1/3", "Am:1 G:1 Em:1", "Dx-d-xK-x"],
  [MY_7, "F:1 C:1 Am:1", "D--dxxKxx"],
  [MY_8, "Am", "D--d-xK--"],
]);
const MIRYANG_CHORUS = shifted(7, [
  [MR_1, "Am", "D-xk-xD--"],
  [MR_1, "Am", "D-xk-xK--"],
  [
    "D5:1/3 D5:2/3 C5:1/3 D5:1/3 C5:1/3 A4:1/3 G4:1/3 A4:1/3",
    "Am:1 G:1 Em:1",
    "Dx-kx-Kx-",
  ],
  [MY_4, "C:2 Am:1", "D--kxxD--"],
  ["A4:1 G4:2/3 F4:1/3 D4:1/3 F4:2/3", "Am:1 G:1 F:1", "D--K-xDx-"],
  ["A4:1 G4:2/3 C5:1/3 A4:2/3 G4:1/3", "Am:1 G:1 Em:1", "D--K-xD-x"],
  [MY_7, "F:1 C:1 Am:1", "D--kxxDxx"],
  [MY_8, "Am", "D--k-xK--"],
]);

// 진도 아리랑 (전라도 민요), printed an octave lower: 세마치 three beats a bar.
const JR_1 = "A3:2/3 D4:1/3 A3:2/3 D4:1/3 D4:1";
const JR_7 = "D4:2/3 F4:1/3 A4:2/3 F4:1/6 E4:1/6 A3:1";
const JD_END = "D4:1 D4:2";
const JINDO_CHORUS = shifted(12, [
  [JR_1, "Dm", "D-xk-xD--"],
  [JR_1, "Dm", "D-xk-xK--"],
  ["D4:1/3 D4:2/3 D4:1/3 F4:1/6 E4:1/2 F4:1/6 E4:5/6", "Dm:2 C:1", "Dx-kx-D--"],
  ["D4:5/3 A4:1/3 F4:1/3 A4:2/3", "Dm:2 F:1", "D--k-xKx-"],
  ["A3:5/3 D4:1/3 D4:1", "Dm", "D--k-xD--"],
  ["D4:1 D4:1 F4:1/6 E4:5/6", "Dm:1 Bb:1 C:1", "D--K--Dx-"],
  [JR_7, "Dm:1 F:1 Am:1", "D-xk-xK--"],
  [JD_END, "Dm", "D--K--k-x"],
]);
const JINDO_VERSE = shifted(12, [
  ["D4:1/3 F4:2/3 F4:2", "Dm:1 F:2", "Dx-d--K--"],
  ["F4:1 F4:2/3 A4:1/3 F4:1/6 E4:5/6", "F:2 C:1", "D--d-xK--"],
  ["D4:1 F4:2/3 A4:1/3 F4:1/6 E4:5/6", "Dm:2 C:1", "D--d-xK--"],
  ["D4:1 A3:2", "Dm:1 Am:2", "D--d--K-x"],
  ["D4:1/3 D4:2/3 D4:1 F4:1/6 E4:5/6", "Dm:2 C:1", "Dx-d--K--"],
  ["A4:1/3 F4:2/3 F4:1/3 E4:2/3 D4:1", "F:1 C:1 Dm:1", "Dx-dx-K--"],
  ["D4:2/3 F4:1/3 F4:1/6 E4:1/2 D4:1/3 A3:1", "Dm:1 C:1 Am:1", "D-xd-xK--"],
  [JD_END, "Dm", "D--d--K-x"],
]);

// 징글벨 (J. 피어폰트, 1857), written in G as usually printed.
const JB_1 = "D4:1 B4:1 A4:1 G4:1";
const JB_5 = "E4:1 C5:1 B4:1 A4:1";
const JINGLE_VERSE = shifted(5, [
  [JB_1, "C", "D-k-K-kx"],
  ["D4:3 D4:.5 D4:.5", "C", "D---K-kk"],
  [JB_1, "C", "D-k-K-kx"],
  ["E4:4", "F", "D---K-x-"],
  [JB_5, "F", "D-k-K-kx"],
  ["F#4:4", "G", "D---K-x-"],
  ["D5:1 D5:1 C5:1 A4:1", "G7", "D-k-K-kx"],
  ["B4:4", "C", "D---K-x-"],
  [JB_1, "C", "D-k-K-kx"],
  ["D4:4", "C", "D---K-x-"],
  [JB_1, "C", "D-k-K-kx"],
  ["E4:3 E4:1", "F", "D---K-k-"],
  [JB_5, "F", "D-k-K-kx"],
  ["D5:1 D5:1 D5:1 D5:1", "G", "D-k-K-kx"],
  ["E5:1 D5:1 C5:1 A4:1", "G7", "D-k-K-kx"],
  ["G4:2 r:2", "C", "D---K-x-"],
]);
const JINGLE_HOOK = shifted(5, [
  ["B4:1 B4:1 B4:2", "C", "D-K-D-kx"],
  ["B4:1 B4:1 B4:2", "C", "D-K-D-kx"],
  ["B4:1 D5:1 G4:1.5 A4:.5", "C", "D-K-D-xk"],
  ["B4:4", "C", "D-k-K-kx"],
  ["C5:1 C5:1 C5:1.5 C5:.5", "F", "D-K-D-xk"],
  ["C5:1 B4:1 B4:1 B4:.5 B4:.5", "C", "D-K-D-kk"],
]);
const JINGLE_CADENCE = shifted(5, [["D5:1 D5:1 C5:1 A4:1", "G7", "D-K-D-K-"]]);

// 고요한 밤 거룩한 밤 (F. 그루버, 1818), written in C: 6/8 counted in two.
const SN_1 = "G4:1 A4:1/3 G4:2/3";
const SN_9 = "A4:4/3 A4:2/3";
const SN_10 = "C5:1 B4:1/3 A4:2/3";
const SILENT_OPEN = shifted(5, [
  [SN_1, "F", "D-xKk-"],
  ["E4:2", "F", "D-dK-x"],
  [SN_1, "F", "D-xKk-"],
  ["E4:2", "F", "D-dK-x"],
  ["D5:4/3 D5:2/3", "C7", "D-xKk-"],
  ["B4:2", "C7", "D-dK-x"],
  ["C5:4/3 C5:2/3", "F", "D-xKk-"],
  ["G4:2", "F", "D-dK-x"],
]);
const SILENT_MIDDLE = shifted(5, [
  [SN_9, "Bb", "D-xKk-"],
  [SN_10, "Bb", "D-xKk-"],
  [SN_1, "F", "D-xKk-"],
  ["E4:2", "F", "D-dK-x"],
  [SN_9, "Bb", "D-xKk-"],
  [SN_10, "Bb", "D-xKk-"],
  [SN_1, "F", "D-xKk-"],
  ["E4:2", "F", "D-dK-x"],
]);
const SILENT_CLOSE = (final: boolean) =>
  shifted(5, [
    ["D5:4/3 D5:2/3", "C7", final ? "DxxKkx" : "D-xKk-"],
    ["F5:1 D5:1/3 B4:2/3", "C7", final ? "DxxKkx" : "D-xKk-"],
    ["C5:2", "F", final ? "DxdK-x" : "D-dK-x"],
    ["E5:2", "F", final ? "DxdK-x" : "D-dK-x"],
    ["C5:1 G4:1/3 E4:2/3", "F", final ? "DxxKkx" : "D-xKk-"],
    ["G4:1 F4:1/3 D4:2/3", "C7", final ? "DxxKkx" : "D-xKk-"],
    ["C4:2", "F", final ? "DxdK-x" : "D-dK-x"],
    ["r:2", "F", final ? "D-----" : "D--K-x"],
  ]);

// We Wish You a Merry Christmas (영국 전래 캐럴), written in G: three beats a bar.
const WW_VERSE = shifted(5, [
  ["G4:1 G4:.5 A4:.5 G4:.5 F#4:.5", "C", "D-kxKx"],
  ["E4:1 E4:1 E4:1", "F", "D-k-K-"],
  ["A4:1 A4:.5 B4:.5 A4:.5 G4:.5", "D7", "D-kxKx"],
  ["F#4:1 D4:1 D4:1", "G", "D-k-K-"],
  ["B4:1 B4:.5 C5:.5 B4:.5 A4:.5", "E7", "D-kxKx"],
  ["G4:1 E4:1 D4:.5 D4:.5", "Am", "D-k-Kx"],
  ["E4:1 A4:1 F#4:1", "F:1 G:2", "D-k-K-"],
]);
const WW_CHORUS = shifted(5, [
  ["G4:1 G4:1 G4:1", "C", "D-K-D-"],
  ["F#4:2 F#4:1", "G", "D-k-K-"],
  ["G4:1 F#4:1 E4:1", "Am", "D-K-D-"],
  ["D4:2 A4:1", "G", "D-k-Kx"],
  ["B4:1 A4:1 G4:1", "C", "D-K-D-"],
  ["D5:1 D4:1 D4:.5 D4:.5", "G", "D-K-Dk"],
  ["E4:1 A4:1 F#4:1", "F:1 G:2", "D-K-D-"],
  ["G4:2 D4:1", "C", "D-k-K-"],
]);

/** The current arrangements. Ids and titles stay, so rankings and rewards carry over. */
export const RHYTHM_SONGS: readonly RhythmSong[] = [
  makeArrangedSong(
    {
      id: "arirang",
      title: "아리랑",
      subtitle: "전통 선율 · 세마치 록",
      bpm: 132,
      beatsPerBar: 3,
      style: "arirang",
      credit: "전통 민요 아리랑 · 위스토리 자체 합성 편곡",
    },
    [0, 2, 4, 7, 9],
    3,
    [
      {
        energy: 1,
        voice: "piri",
        bass: "R--------",
        bars: [
          ["r:3", "C", "D--d--K--"],
          ["r:3", "C", "D--d--K-x"],
          [A3, "C:2 Am:1", "D--dx-K--"],
          [A4, "G", "D--d-xK--"],
        ],
      },
      { energy: 1, voice: "daegeum", bass: "R--R--F--", bars: ARIRANG_VERSE },
      {
        energy: 1,
        voice: "piri",
        bass: "R--------",
        bars: [
          ["G5:3", "C", "D--d-Kox-"],
          ["E5:3", "Am", "D--d-Kox-"],
          ["D5:3", "G", "D--d-Kox-"],
          ["C5:2 r:1", "G", "D--d-Kxxx"],
        ],
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R-RF-O",
        harmony: true,
        bars: ARIRANG_CHORUS,
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R--F--",
        harmony: true,
        bars: [
          [A3, "C:2 Am:1", "D--kx-D--"],
          [A4, "G", "D--k-xDx-"],
          [A7, "F:2 G:1", "D--K--D-x"],
          ["C5:3", "C", "D--------"],
        ],
      },
    ],
  ),
  makeArrangedSong(
    {
      id: "eolssu-run",
      title: "얼쑤, 달려라",
      subtitle: "창작곡 · 경쾌한 국악 록",
      bpm: 140,
      beatsPerBar: 4,
      style: "rock",
      credit: "위스토리 자체 창작곡 · 외부 음원 미사용",
    },
    [2, 5, 7, 9, 0],
    4,
    [
      {
        energy: 1,
        voice: "piri",
        bass: "R---R---",
        bars: [
          ["r:4", "Dm", "D---D---"],
          ["r:4", "Bb", "D---D-k-"],
          [RUN_HOOK, "Dm", "Dk-xD-K-"],
          ["D5:2 r:1 A4:.5 C5:.5", "C", "D---K-xx"],
        ],
      },
      {
        energy: 1,
        voice: "daegeum",
        bass: "R--R--R-",
        bars: [
          ["D4:1 F4:.5 G4:.5 A4:1 r:1", "Dm", "D-xxK-k-"],
          ["G4:.5 A4:.5 G4:.5 F4:.5 D4:1 r:1", "Dm", "D-x-K-k-"],
          ["G4:1 A4:.5 C5:.5 A4:1 r:1", "C", "D-xxK-k-"],
          ["G4:.5 F4:.5 D4:1 C4:1 r:1", "C", "D-x-K-ko"],
          ["F4:1 G4:.5 A4:.5 F4:1 D4:1", "Bb", "D-xxK-k-"],
          ["F4:.5 G4:.5 F4:.5 D4:.5 F4:2", "Bb", "D-x-K-k-"],
          ["G4:1 A4:.5 C5:1.5 D5:1", "C", "D-xxK-k-"],
          ["C5:2 r:1 A4:.5 C5:.5", "C", "D---K-xx"],
        ],
      },
      {
        energy: 2,
        voice: "piri",
        bass: "RRRRRRRR",
        bars: [
          ["D5:1 D5:.5 C5:.5 D5:1 F5:1", "Bb", "D-dxD-K-"],
          ["G5:1 G5:.5 F5:.5 D5:1 C5:1", "C", "D-dxD-K-"],
          ["D5:.5 F5:.5 G5:.5 A5:.5 G5:.5 F5:.5 D5:1", "Dm", "DxdxdxK-"],
          ["C5:.5 D5:.5 F5:.5 G5:.5 A5:2", "C:2 A:2", "DxdxK-kk"],
        ],
      },
      {
        energy: 2,
        voice: "piri",
        bass: "RRRRRRRR",
        harmony: true,
        bars: [...RUN_CHORUS, ["D5:2.5 r:.5 A4:.5 C5:.5", "Dm", "D---K-xx"]],
      },
      {
        energy: 1,
        voice: "piri",
        bass: "R--R--R-",
        bars: [
          ["D5:.5 F5:.5 D5:1 r:2", "Dm", "DkD-K---"],
          ["r:4", "Dm", "D-d-kxk-"],
          ["G5:.5 F5:.5 D5:1 r:2", "C", "DkD-K---"],
          ["r:4", "C:2 A:2", "D-d-KkKk"],
        ],
      },
      {
        energy: 3,
        voice: "piri",
        bass: "RRRRRRRR",
        harmony: true,
        bars: [...RUN_CHORUS, ["D5:3 r:1", "Dm", "D---K-k-"]],
      },
      {
        energy: 3,
        voice: "piri",
        bass: "R-R-R-R-",
        harmony: true,
        bars: [
          ["F5:1 G5:1 A5:2", "Bb:2 C:2", "D-D-K-Kk"],
          ["D5:4", "Dm", "D-------"],
        ],
      },
    ],
  ),
  makeArrangedSong(
    {
      id: "harvest-yard",
      title: "풍년 마당",
      subtitle: "창작곡 · 신명 나는 풍물 잔치",
      bpm: 128,
      beatsPerBar: 4,
      style: "festival",
      credit: "위스토리 자체 창작곡 · 외부 음원 미사용",
    },
    [7, 9, 11, 2, 4],
    4,
    [
      {
        energy: 1,
        voice: "gayageum",
        bass: "R---R---",
        bars: [
          ["r:4", "G", "D-k-D-k-"],
          ["r:4", "Em", "D-k-D-kx"],
          ["B4:.5 D5:1 B4:.5 G4:1 A4:1", "G", "Dx-kD-k-"],
          ["A4:2 r:2", "D", "D---K-kk"],
        ],
      },
      {
        energy: 1,
        voice: "gayageum",
        bass: "R.F.R.F.",
        bars: [
          ["G4:.5 A4:.5 B4:1 D5:1 B4:1", "G", "Dxk-D-k-"],
          ["A4:.5 G4:.5 E4:1 G4:2", "Em", "Dxk-D-k-"],
          ["E4:.5 G4:.5 A4:1 G4:.5 E4:.5 G4:1", "C", "Dxk-Dxk-"],
          ["A4:2 r:1 D4:.5 E4:.5", "D", "D-k-D-xx"],
          ["G4:.5 A4:.5 B4:1 D5:1 E5:1", "G", "Dxk-D-k-"],
          ["D5:.5 B4:.5 G4:1 E4:1 G4:1", "Em", "Dxk-D-k-"],
          ["A4:1 B4:.5 A4:.5 G4:1 E4:1", "C", "D-kxD-k-"],
          ["D4:1 r:1 G4:.5 A4:.5 B4:.5 D5:.5", "D", "D-k-DxKx"],
        ],
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R.FRR.FO",
        harmony: true,
        bars: [...YARD_CHORUS, ["G5:3 r:1", "G", "D-k-K-kk"]],
      },
      {
        energy: 1,
        voice: "piri",
        bass: "R---R---",
        bars: [
          ["r:2 D5:.5 E5:.5 G5:1", "G", "D-d-KxK-"],
          ["r:2 G5:.5 E5:.5 D5:1", "G", "D-d-KxK-"],
          ["r:2 E5:.5 G5:.5 A5:1", "C", "D-d-KxK-"],
          ["A5:1 G5:1 E5:1 D5:1", "D", "D-DoK-Kx"],
        ],
      },
      {
        energy: 3,
        voice: "piri",
        bass: "R.FRR.FO",
        harmony: true,
        bars: [...YARD_CHORUS, ["G5:3 r:1", "G", "D-k-K-k-"]],
      },
      {
        energy: 3,
        voice: "piri",
        bass: "R---R---",
        harmony: true,
        bars: [
          ["E5:.5 G5:1 A5:.5 G5:2", "C", "Dk-xD-K-"],
          ["G5:4", "G", "D-------"],
        ],
      },
    ],
  ),
  makeArrangedSong(
    {
      id: "our-landscape",
      title: "우리의 강산",
      subtitle: "창작곡 · 웅장한 행진",
      bpm: 108,
      beatsPerBar: 4,
      style: "anthem",
      credit: "위스토리 자체 창작곡 · 외부 음원 미사용",
    },
    [2, 4, 6, 9, 11],
    4,
    [
      {
        energy: 0,
        voice: "brass",
        bass: "R-------",
        bars: [
          ["r:4", "D", "D---D---"],
          ["r:4", "A", "D---D-Kk"],
        ],
      },
      {
        energy: 1,
        voice: "daegeum",
        bass: "R---F---",
        bars: [
          ["D5:1.5 A4:.5 F#4:1 A4:1", "D", "D--xK-k-"],
          ["B4:1.5 A4:.5 F#4:1 D4:1", "Bm", "D--xK-k-"],
          ["D4:1 E4:.5 F#4:.5 B4:1 A4:1", "G", "D-kxK-k-"],
          ["A4:3 r:1", "A", "D---K-kx"],
          ["D5:1.5 A4:.5 F#4:1 A4:1", "D", "D--xK-k-"],
          ["B4:1.5 A4:.5 D5:1 B4:1", "Bm", "D--xK-k-"],
          ["E5:1 D5:.5 B4:.5 D5:1 E5:1", "G", "D-kxK-k-"],
          ["E5:2 r:1 A4:.5 B4:.5", "A", "D---K-xx"],
        ],
      },
      {
        energy: 2,
        voice: "brass",
        bass: "R-R-R-R-",
        harmony: true,
        bars: LAND_CHORUS,
      },
      {
        energy: 1,
        voice: "daegeum",
        bass: "R---R---",
        bars: [
          ["B4:2 D5:1 E5:1", "Bm", "D---K-k-"],
          ["D5:2 B4:1 A4:1", "G", "D---K-k-"],
          ["A4:1 B4:1 D5:1 E5:1", "D", "D-d-K-k-"],
          ["E5:2 F#5:1 A5:1", "A", "D-dxKxKx"],
        ],
      },
      {
        energy: 3,
        voice: "brass",
        bass: "RRRRRRRR",
        harmony: true,
        bars: LAND_CHORUS,
      },
      {
        energy: 3,
        voice: "brass",
        bass: "R---R---",
        harmony: true,
        bars: [
          ["B4:1 D5:1 E5:1 F#5:1", "G:2 A:2", "D-D-K-K-"],
          ["D5:3 r:1", "D", "D-------"],
        ],
      },
    ],
  ),
  makeArrangedSong(
    {
      id: "doraji",
      title: "도라지 타령",
      subtitle: "경기 민요 · 세마치",
      bpm: 126,
      beatsPerBar: 3,
      style: "arirang",
      credit:
        "경기 민요 · 국립국악원 교과서 국악 표준악보 선율 · 위스토리 자체 합성 편곡",
    },
    [0, 2, 4, 7, 9],
    3,
    [
      {
        energy: 1,
        voice: "piri",
        bass: "R--------",
        bars: [
          ["r:3", "C", "D--d--K--"],
          ["r:3", "G", "D--d--K-x"],
          ...shifted(7, [
            [DJ_M7, "F", "D--d--K-x"],
            [DJ_M8, "G", "D--d--K--"],
          ]),
        ],
      },
      { energy: 1, voice: "gayageum", bass: "R--R--F--", bars: DORAJI_VERSE },
      { energy: 1, voice: "daegeum", bass: "R--R--F--", bars: DORAJI_VERSE },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R-RF-O",
        harmony: true,
        bars: DORAJI_CHORUS,
      },
      {
        energy: 1,
        voice: "piri",
        bass: "R--------",
        bars: shifted(7, [
          ["C5:3", "C", "D--d-Kox-"],
          ["A4:3", "Am", "D--d-Kox-"],
          ["G4:3", "G", "D--d-Kox-"],
          ["F4:2 r:1", "C:2 G:1", "D--d-Kxxx"],
        ]),
      },
      {
        energy: 3,
        voice: "piri",
        bass: "R--R-RF-O",
        harmony: true,
        bars: DORAJI_CHORUS,
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R--F--",
        harmony: true,
        bars: shifted(7, [
          ["D4:1 F4:1 D4:1", "F", "D--K--D--"],
          ["C4:3", "G", "D--------"],
        ]),
      },
    ],
  ),
  makeArrangedSong(
    {
      id: "taepyeongga",
      title: "태평가",
      subtitle: "경기 신민요 · 굿거리",
      bpm: 88,
      beatsPerBar: 4,
      style: "arirang",
      credit:
        "정사인 곡(1881~1958) · 국립국악원 교과서 국악 표준악보 선율 · 위스토리 자체 합성 편곡",
    },
    [10, 0, 2, 5, 7],
    3,
    [
      {
        energy: 1,
        voice: "daegeum",
        bass: "R-----------",
        bars: [
          ["r:4", "Bb", "D-----K-----"],
          ["r:4", "F", "D-----K--k-x"],
        ],
      },
      {
        energy: 1,
        voice: "daegeum",
        bass: "R-----F-----",
        bars: TAEPYEONG_VERSE,
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R--F--R--",
        harmony: true,
        bars: TAEPYEONG_CHORUS,
      },
      {
        energy: 1,
        voice: "gayageum",
        bass: "R-----F-----",
        bars: TAEPYEONG_VERSE,
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R--F--R--",
        harmony: true,
        bars: TAEPYEONG_CHORUS,
      },
      {
        energy: 3,
        voice: "piri",
        bass: "R--R-RF--O--",
        harmony: true,
        bars: TAEPYEONG_CHORUS,
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R--F-----",
        harmony: true,
        bars: shifted(7, [["Bb3:3 r:1", "F", "D--K--D-----"]]),
      },
    ],
  ),
  makeArrangedSong(
    {
      id: "miryang-arirang",
      title: "밀양 아리랑",
      subtitle: "경상도 민요 · 세마치",
      bpm: 132,
      beatsPerBar: 3,
      style: "arirang",
      credit:
        "경상도 민요 · 국립국악원 교과서 국악 표준악보 선율 · 위스토리 자체 합성 편곡",
    },
    [9, 0, 2, 4, 7],
    3,
    [
      {
        energy: 1,
        voice: "piri",
        bass: "R--------",
        bars: [
          ["r:3", "Am", "D--d--K--"],
          ["r:3", "G", "D--d--K-x"],
          ...shifted(7, [
            [MY_7, "F:1 C:1 Am:1", "D--dxxK--"],
            [MY_8, "Am", "D--d-xK--"],
          ]),
        ],
      },
      {
        energy: 1,
        voice: "daegeum",
        bass: "R--R--F--",
        bars: MIRYANG_VERSE,
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R-RF-O",
        harmony: true,
        bars: MIRYANG_CHORUS,
      },
      {
        energy: 1,
        voice: "piri",
        bass: "R--------",
        bars: shifted(7, [
          ["D5:3", "Am", "D--d-Kox-"],
          ["C5:3", "G", "D--d-Kox-"],
          ["A4:3", "Am", "D--d-Kox-"],
          ["G4:2 r:1", "G", "D--d-Kxxx"],
        ]),
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R--F--",
        harmony: true,
        bars: MIRYANG_VERSE,
      },
      {
        energy: 3,
        voice: "piri",
        bass: "R--R-RF-O",
        harmony: true,
        bars: MIRYANG_CHORUS,
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R--F--",
        harmony: true,
        bars: shifted(7, [
          [MY_7, "F:1 C:1 Am:1", "D--kxxD--"],
          ["D4:3", "Am", "D--------"],
        ]),
      },
    ],
  ),
  makeArrangedSong(
    {
      id: "jindo-arirang",
      title: "진도 아리랑",
      subtitle: "전라도 민요 · 세마치",
      bpm: 120,
      beatsPerBar: 3,
      style: "arirang",
      credit:
        "전라도 민요 · 국립국악원 교과서 국악 표준악보 선율 · 위스토리 자체 합성 편곡",
    },
    [0, 2, 4, 5, 7, 9],
    3,
    [
      {
        energy: 1,
        voice: "daegeum",
        bass: "R--------",
        bars: [
          ["r:3", "Dm", "D--d--K--"],
          ["r:3", "Dm", "D--d--K-x"],
          ...shifted(12, [
            [JR_7, "Dm:1 F:1 Am:1", "D-xd-xK--"],
            [JD_END, "Dm", "D--d--K-x"],
          ]),
        ],
      },
      {
        energy: 1,
        voice: "daegeum",
        bass: "R--R--F--",
        bars: JINDO_CHORUS,
      },
      {
        energy: 1,
        voice: "gayageum",
        bass: "R--R--F--",
        bars: JINDO_VERSE,
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R-RF-O",
        harmony: true,
        bars: JINDO_CHORUS,
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R--F--",
        harmony: true,
        bars: JINDO_VERSE,
      },
      {
        energy: 3,
        voice: "piri",
        bass: "R--R-RF-O",
        harmony: true,
        bars: JINDO_CHORUS,
      },
      {
        energy: 2,
        voice: "piri",
        bass: "R--R--F--",
        harmony: true,
        bars: shifted(12, [
          [JR_7, "Dm:1 F:1 Am:1", "D-xk-xD--"],
          ["D4:3", "Dm", "D--------"],
        ]),
      },
    ],
  ),
  makeArrangedSong(
    {
      id: "jingle-bells",
      title: "징글벨",
      subtitle: "크리스마스 캐럴",
      bpm: 140,
      beatsPerBar: 4,
      style: "carol",
      credit: "J. 피어폰트 곡(1857) · 공유 저작물 · 위스토리 자체 합성 편곡",
    },
    [0, 2, 4, 5, 7, 9, 11],
    2,
    [
      {
        energy: 1,
        voice: "celesta",
        bass: "R-------",
        bars: [
          ["r:4", "C", "D---K---"],
          ["r:4", "G7", "D---K-kx"],
        ],
      },
      {
        energy: 1,
        voice: "celesta",
        bass: "R---F---",
        bars: JINGLE_VERSE,
      },
      {
        energy: 2,
        voice: "brass",
        bass: "R-F-R-F-",
        harmony: true,
        bars: [
          ...JINGLE_HOOK,
          ...shifted(5, [
            ["B4:1 A4:1 A4:1 B4:1", "D7", "D-K-D-K-"],
            ["A4:2 D5:2", "G7", "D-x-K---"],
          ]),
          ...JINGLE_HOOK,
          ...JINGLE_CADENCE,
          ...shifted(5, [["G4:4", "C", "D---K-kx"]]),
        ],
      },
      {
        energy: 3,
        voice: "brass",
        bass: "R-F-O-F-",
        harmony: true,
        bars: [
          ...JINGLE_HOOK,
          ...JINGLE_CADENCE,
          ...shifted(5, [
            ["G4:4", "C", "D---K---"],
            ["G4:1 D4:1 G4:2", "C", "D-K-D---"],
          ]),
        ],
      },
    ],
  ),
  makeArrangedSong(
    {
      id: "silent-night",
      title: "고요한 밤 거룩한 밤",
      subtitle: "크리스마스 캐럴",
      bpm: 66,
      beatsPerBar: 2,
      style: "anthem",
      credit: "F. 그루버 곡(1818) · 공유 저작물 · 위스토리 자체 합성 편곡",
    },
    [0, 2, 4, 5, 7, 9, 10],
    3,
    [
      {
        energy: 0,
        voice: "celesta",
        bass: "R-----",
        bars: [
          ["r:2", "F", "D-----"],
          ["r:2", "C7", "D--K--"],
        ],
      },
      { energy: 1, voice: "celesta", bass: "R--F--", bars: SILENT_OPEN },
      { energy: 1, voice: "daegeum", bass: "R--F--", bars: SILENT_MIDDLE },
      {
        energy: 2,
        voice: "brass",
        bass: "R--F--",
        harmony: true,
        bars: SILENT_CLOSE(false),
      },
      {
        energy: 3,
        voice: "brass",
        bass: "R--F-O",
        harmony: true,
        bars: SILENT_CLOSE(true),
      },
    ],
  ),
  makeArrangedSong(
    {
      id: "merry-christmas",
      title: "We Wish You a Merry Christmas",
      subtitle: "크리스마스 캐럴",
      bpm: 138,
      beatsPerBar: 3,
      style: "carol",
      credit: "영국 전래 캐럴 · 공유 저작물 · 위스토리 자체 합성 편곡",
    },
    [0, 2, 4, 5, 7, 9, 11],
    2,
    [
      {
        energy: 1,
        voice: "celesta",
        bass: "R-----",
        bars: [
          ["r:3", "C", "D---K-"],
          ["r:3", "F", "D---K-"],
          ["r:3", "G", "D---K-"],
          ...shifted(5, [["r:2 D4:1", "G7", "D-k-K-"]]),
        ],
      },
      {
        energy: 1,
        voice: "celesta",
        bass: "R---F-",
        bars: [...WW_VERSE, ...shifted(5, [["G4:2 D4:1", "C", "D-x-K-"]])],
      },
      {
        energy: 2,
        voice: "brass",
        bass: "R-R-F-",
        harmony: true,
        bars: WW_CHORUS,
      },
      {
        energy: 2,
        voice: "daegeum",
        bass: "R-R-F-",
        bars: [...WW_VERSE, ...shifted(5, [["G4:2 D4:1", "C", "D-x-K-"]])],
      },
      {
        energy: 3,
        voice: "brass",
        bass: "R-F-O-",
        harmony: true,
        bars: WW_CHORUS,
      },
      {
        energy: 3,
        voice: "brass",
        bass: "R-F-O-",
        harmony: true,
        bars: [...WW_VERSE, ...shifted(5, [["G4:3", "C", "D-----"]])],
      },
    ],
  ),
];

/** Challenges of earlier weeks are replayed with the versions they were played on. */
export const RHYTHM_SONG_UPDATE_WEEK = "2026-12-07";
/** 1 for the earlier versions, 2 for the arranged ones; a challenge start names it. */
export function rhythmChartVersion(weekId?: string): 1 | 2 {
  return typeof weekId === "string" && weekId < RHYTHM_SONG_UPDATE_WEEK ? 1 : 2;
}
export function rhythmSongForWeek(
  songId: string,
  weekId?: string,
): RhythmSong | undefined {
  const current = RHYTHM_SONGS.find((song) => song.id === songId);
  if (rhythmChartVersion(weekId) === 2) return current;
  // Songs added later have no earlier version.
  return LEGACY_RHYTHM_SONGS.find((song) => song.id === songId) ?? current;
}
/** The automatic weekly challenge rotates through the first four songs only. */
export const RHYTHM_ROTATION_SONG_IDS: readonly string[] = [
  "arirang",
  "eolssu-run",
  "harvest-yard",
  "our-landscape",
];
