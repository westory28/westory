import { isWeplayAudioMuted } from "../weplayAudioPreference";

// Small synthesized effects; nothing is downloaded. Every sound respects the
// shared Weplay sound preference.
export type JumakSound =
  | "tap"
  | "wrong"
  | "fire"
  | "perfect"
  | "good"
  | "burnt"
  | "mix"
  | "serve"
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

export function playJumakSound(sound: JumakSound) {
  const ctx = audio();
  if (!ctx) return;
  const now = ctx.currentTime;
  switch (sound) {
    case "tap":
      tone(ctx, 880, now, 0.07, { type: "triangle", volume: 0.12 });
      tone(ctx, 1320, now + 0.03, 0.06, { type: "sine", volume: 0.06 });
      break;
    case "wrong":
      tone(ctx, 220, now, 0.18, { type: "square", volume: 0.07, slide: -80 });
      break;
    case "fire":
      tone(ctx, 180, now, 0.25, { type: "sawtooth", volume: 0.05, slide: 260 });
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
