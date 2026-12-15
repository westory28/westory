import type { YutLandingTone } from "./yut/yutSkins";

/** The extra voice of a bought yut set, over the wooden knock. */
export type YutLandingCue = `yut-land-${YutLandingTone}`;
export type YutSoundCue =
  | "yut-throw"
  | "yut-impact"
  | "yut-step"
  | "yut-applause"
  | YutLandingCue;

type Voice = {
  seconds: number;
  /** Frequency, level and decay per second. */
  partials: readonly (readonly [number, number, number])[];
  /** Delays in seconds at which the partials ring again, a little higher. */
  echoes?: readonly number[];
  /** Filtered noise: cutoff, level and decay. */
  air?: readonly [number, number, number];
  /** Random short clicks: how many and how loud. */
  crackle?: readonly [number, number];
};
const LANDINGS: Readonly<Record<YutLandingTone, Voice>> = {
  bamboo: {
    seconds: 0.34,
    partials: [
      [520, 0.2, 24],
      [1310, 0.1, 38],
      [2080, 0.04, 60],
    ],
    air: [4200, 0.16, 14],
  },
  nut: {
    seconds: 0.4,
    partials: [
      [720, 0.16, 60],
      [1580, 0.08, 90],
    ],
    echoes: [0.1, 0.19, 0.25],
  },
  candy: {
    seconds: 0.5,
    partials: [
      [2093, 0.1, 16],
      [3136, 0.06, 20],
      [4186, 0.03, 26],
    ],
    echoes: [0.06, 0.13, 0.21],
  },
  crumb: {
    seconds: 0.34,
    partials: [[300, 0.1, 50]],
    air: [2600, 0.3, 26],
    crackle: [22, 0.2],
  },
  ice: {
    seconds: 0.62,
    partials: [
      [2637, 0.1, 12],
      [3951, 0.07, 15],
      [5274, 0.05, 18],
      [1480, 0.06, 22],
    ],
    echoes: [0.05, 0.12],
    crackle: [16, 0.12],
  },
  petal: {
    seconds: 0.6,
    partials: [
      [523, 0.11, 8],
      [784, 0.08, 9],
      [1046, 0.04, 12],
    ],
    air: [3200, 0.1, 9],
  },
  jade: {
    seconds: 0.85,
    partials: [
      [1174, 0.14, 6],
      [2960, 0.06, 10],
      [4750, 0.025, 16],
    ],
    air: [900, 0.12, 6],
  },
  shell: {
    seconds: 0.75,
    partials: [
      [1568, 0.08, 8],
      [2349, 0.06, 10],
      [3520, 0.04, 12],
    ],
    echoes: [0.07, 0.15, 0.24],
  },
  fire: {
    seconds: 0.75,
    partials: [[92, 0.2, 9]],
    air: [760, 0.95, 5.5],
    crackle: [30, 0.22],
  },
  star: {
    seconds: 0.9,
    partials: [
      [1318, 0.08, 6],
      [1976, 0.07, 7],
      [2637, 0.045, 8],
    ],
    echoes: [0.09, 0.18, 0.28],
  },
  thunder: {
    seconds: 1.1,
    partials: [
      [66, 0.3, 4.2],
      [98, 0.16, 5],
      [392, 0.05, 5],
      [1174, 0.035, 8],
    ],
    air: [420, 1.35, 4],
    crackle: [34, 0.26],
  },
};

function renderLanding(tone: YutLandingTone, sampleRate: number) {
  const voice = LANDINGS[tone];
  const samples = new Float32Array(Math.round(sampleRate * voice.seconds));
  let seed = 5119 + voice.partials[0][0];
  const noise = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) / 4294967296) * 2 - 1;
  };
  const [cutoff, level, decay] = voice.air || [1000, 0, 1];
  const alpha = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);
  const rings = [0, ...(voice.echoes || [])];
  let low = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate;
    low += alpha * (noise() - low);
    samples[i] = low * level * Math.exp(-t * decay) * Math.min(1, t / 0.004);
    rings.forEach((offset, ring) => {
      const age = t - offset;
      if (age < 0) return;
      const attack = Math.min(1, age / 0.002);
      for (const [frequency, loud, fall] of voice.partials)
        samples[i] +=
          Math.sin(2 * Math.PI * frequency * (1 + ring * 0.122) * age) *
          Math.exp(-age * fall) *
          loud *
          attack *
          0.74 ** ring;
    });
  }
  const [clicks, loud] = voice.crackle || [0, 0];
  for (let n = 0; n < clicks; n++) {
    const at = Math.floor(((noise() + 1) / 2) ** 1.6 * samples.length * 0.8);
    const size = loud * (0.4 + ((noise() + 1) / 2) * 0.6);
    for (let i = 0; i < sampleRate * 0.006 && at + i < samples.length; i++)
      samples[at + i] += noise() * size * Math.exp(-i / (sampleRate * 0.0012));
  }
  // A crackle may fall on the first sample; both ends start from silence.
  const head = sampleRate * 0.002,
    tail = sampleRate * 0.05;
  for (let i = 0; i < samples.length; i++)
    samples[i] =
      Math.tanh(samples[i]) *
      Math.min(1, i / head, (samples.length - i - 1) / tail);
  return { samples, sampleRate };
}

/** Original short wood and cloth sounds, synthesized without borrowed samples. */
export function renderYutSound(cue: YutSoundCue, sampleRate = 24000) {
  if (cue.startsWith("yut-land-"))
    return renderLanding(
      cue.slice("yut-land-".length) as YutLandingTone,
      sampleRate,
    );
  const duration =
    cue === "yut-applause"
      ? 1.65
      : cue === "yut-throw"
        ? 0.28
        : cue === "yut-impact"
          ? 0.17
          : 0.14;
  const samples = new Float32Array(Math.round(sampleRate * duration));
  let seed = cue === "yut-throw" ? 7321 : cue === "yut-impact" ? 8467 : 9413;
  let low = 0;
  const alpha = 1 - Math.exp((-2 * Math.PI * 1350) / sampleRate);
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate;
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const noise = ((seed >>> 0) / 4294967296) * 2 - 1;
    low += alpha * (noise - low);
    if (cue === "yut-applause") {
      // Three quiet pairs of hands, staggered and slightly uneven. Short
      // band-limited noise attacks sound like palms rather than wood or shots.
      for (const offset of [
        0.04, 0.11, 0.19, 0.31, 0.39, 0.52, 0.61, 0.69, 0.82, 0.91, 1.03, 1.14,
        1.23, 1.34,
      ]) {
        const age = t - offset;
        if (age < 0 || age > 0.16) continue;
        const attack = Math.min(1, age / 0.0015);
        const tail = Math.exp(-age * 50);
        const envelope = attack * tail * (1 - offset / 2.3);
        samples[i] +=
          ((noise - low) * 0.12 +
            low * 0.2 +
            Math.sin(2 * Math.PI * 1050 * age) * 0.035) *
          envelope;
      }
    } else if (cue === "yut-throw") {
      // A sleeve/air swish plus the sticks briefly touching as they leave the hand.
      const envelope = Math.sin((Math.PI * t) / duration) ** 2;
      samples[i] = low * envelope * 0.36;
      for (const offset of [0.012, 0.038, 0.066]) {
        const local = t - offset;
        if (local < 0) continue;
        samples[i] +=
          Math.sin(2 * Math.PI * 680 * local) *
          Math.exp(-local * 110) *
          Math.min(1, local / 0.002) *
          0.08;
      }
    } else {
      const step = cue === "yut-step";
      const base = step ? 380 : 255;
      const attack = Math.min(1, t / 0.002);
      const body = Math.sin(2 * Math.PI * base * t) * Math.exp(-t * 38);
      const wood = Math.sin(2 * Math.PI * base * 2.73 * t) * Math.exp(-t * 76);
      samples[i] =
        (body * (step ? 0.2 : 0.28) +
          wood * 0.1 +
          low * Math.exp(-t * 95) * 0.32) *
        attack;
    }
    samples[i] *= Math.min(1, (samples.length - i - 1) / (sampleRate * 0.025));
  }
  return { samples, sampleRate };
}
