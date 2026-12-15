import { isWeplayAudioMuted } from "../weplayAudioPreference";

// Small synthesized effects; nothing is downloaded. Every sound respects the
// shared Weplay sound preference.
export type JumakSound =
  | "tap"
  | "pick"
  | "bump"
  | "clack"
  | "plop"
  | "pour"
  | "sizzle"
  | "flip"
  | "cue"
  | "hiss"
  | "wrong"
  | "fire"
  | "perfect"
  | "good"
  | "burnt"
  | "mix"
  | "serve"
  | "reject"
  | "count"
  | "go"
  | "end";

let context: AudioContext | null = null;

function audio() {
  if (isWeplayAudioMuted()) return null;
  try {
    const Context =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Context) return null;
    context ??= new Context();
    if (context.state === "suspended") void context.resume().catch(() => {});
    return context;
  } catch {
    return null;
  }
}

function tone(
  ctx: AudioContext,
  frequency: number,
  start: number,
  duration: number,
  { type = "sine", volume = 0.16, slide = 0 }: { type?: OscillatorType; volume?: number; slide?: number } = {},
) {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  if (slide)
    oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(40, frequency + slide),
      start + duration,
    );
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain).connect(ctx.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

let noiseBuffer: AudioBuffer | null = null;
/** Filtered white noise: pouring, sizzling, the fire catching. */
function noise(
  ctx: AudioContext,
  start: number,
  duration: number,
  {
    volume = 0.08,
    type = "bandpass",
    frequency = 1200,
    q = 0.8,
    sweep = 0,
  }: { volume?: number; type?: BiquadFilterType; frequency?: number; q?: number; sweep?: number } = {},
) {
  if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(frequency, start);
  if (sweep)
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, frequency + sweep), start + duration);
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.03, duration / 4));
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(start, Math.random() * 0.5);
  source.stop(start + duration + 0.02);
}

export function playJumakSound(sound: JumakSound) {
  const ctx = audio();
  if (!ctx) return;
  const now = ctx.currentTime;
  switch (sound) {
    case "tap":
      tone(ctx, 880, now, 0.07, { type: "triangle", volume: 0.12 });
      tone(ctx, 1320, now + 0.03, 0.06, { type: "sine", volume: 0.06 });
      break;
    case "pick":
      tone(ctx, 420, now, 0.06, { type: "triangle", volume: 0.07, slide: 160 });
      break;
    case "bump":
      tone(ctx, 260, now, 0.09, { type: "triangle", volume: 0.08, slide: -60 });
      break;
    case "clack":
      // Wood or earthenware set down on the counter.
      tone(ctx, 340, now, 0.05, { type: "square", volume: 0.05 });
      noise(ctx, now, 0.06, { volume: 0.06, frequency: 2400, q: 2 });
      break;
    case "plop":
      tone(ctx, 300, now, 0.12, { type: "sine", volume: 0.14, slide: 380 });
      noise(ctx, now + 0.02, 0.12, { volume: 0.03, frequency: 1800 });
      break;
    case "pour":
      noise(ctx, now, 0.42, { volume: 0.07, frequency: 900, q: 1.4, sweep: 700 });
      tone(ctx, 520, now + 0.05, 0.3, { type: "sine", volume: 0.03, slide: 240 });
      break;
    case "sizzle":
      noise(ctx, now, 0.7, { volume: 0.06, type: "highpass", frequency: 3500, q: 0.6 });
      break;
    case "flip":
      noise(ctx, now, 0.16, { volume: 0.06, frequency: 700, sweep: 1400 });
      tone(ctx, 240, now + 0.18, 0.08, { type: "triangle", volume: 0.1 });
      break;
    case "cue":
      // A soft wooden knock: the food is just right.
      tone(ctx, 784, now, 0.12, { type: "sine", volume: 0.1 });
      tone(ctx, 1176, now + 0.09, 0.14, { type: "sine", volume: 0.08 });
      break;
    case "hiss":
      noise(ctx, now, 0.6, { volume: 0.07, type: "highpass", frequency: 2600, sweep: -1800 });
      break;
    case "wrong":
      tone(ctx, 220, now, 0.18, { type: "square", volume: 0.07, slide: -80 });
      break;
    case "fire":
      // The wood catches: a whoosh, then a crackle.
      noise(ctx, now, 0.45, { volume: 0.08, type: "lowpass", frequency: 300, sweep: 1200 });
      [0.18, 0.27, 0.41].forEach((delay) =>
        noise(ctx, now + delay, 0.03, { volume: 0.06, frequency: 3000, q: 3 }),
      );
      break;
    case "mix":
      tone(ctx, 520 + Math.random() * 80, now, 0.06, { type: "triangle", volume: 0.08 });
      break;
    case "perfect":
      [784, 988, 1319].forEach((f, i) => tone(ctx, f, now + i * 0.07, 0.16, { type: "triangle", volume: 0.1 }));
      break;
    case "good":
      tone(ctx, 660, now, 0.12, { type: "triangle", volume: 0.1 });
      break;
    case "burnt":
      tone(ctx, 300, now, 0.3, { type: "sawtooth", volume: 0.05, slide: -180 });
      break;
    case "serve":
      [1047, 1319, 1568, 2093].forEach((f, i) => tone(ctx, f, now + i * 0.05, 0.12, { type: "sine", volume: 0.09 }));
      break;
    case "reject":
      // A grumble as the guest tastes it, the dish whooshing away, then a clatter.
      tone(ctx, 196, now + 0.3, 0.32, { type: "sawtooth", volume: 0.05, slide: -70 });
      noise(ctx, now + 0.62, 0.36, { volume: 0.06, frequency: 600, sweep: 1600 });
      noise(ctx, now + 1.05, 0.22, { volume: 0.09, type: "highpass", frequency: 2800, q: 1.2 });
      tone(ctx, 1480, now + 1.05, 0.18, { type: "triangle", volume: 0.05, slide: -300 });
      tone(ctx, 1900, now + 1.12, 0.14, { type: "triangle", volume: 0.04, slide: -400 });
      break;
    case "count":
      tone(ctx, 660, now, 0.12, { type: "sine", volume: 0.12 });
      break;
    case "go":
      tone(ctx, 990, now, 0.25, { type: "triangle", volume: 0.14 });
      break;
    case "end":
      [523, 392, 262].forEach((f, i) => tone(ctx, f, now + i * 0.12, 0.3, { type: "triangle", volume: 0.12 }));
      break;
  }
}
