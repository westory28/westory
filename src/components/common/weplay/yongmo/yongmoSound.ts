import { isWeplayAudioMuted } from "../weplayAudioPreference";

/**
 * The end's strips strike the ground one by one, each with its own sound: a
 * crack like a 투전 card slapped down, a short thud under it, and for the
 * winning side a small bright ring that climbs as the strips go outward.
 * Synthesized here, so nothing is downloaded. The shared 위플레이 sound
 * choice turns it off with the music.
 */
let context: AudioContext | null = null;
let output: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let idle = 0;

/** The ring of the winners' strips, outward from the middle: a pentatonic climb. */
const RING = [659, 784, 880, 1047, 1175, 1319, 1568, 1760];

function audio() {
  if (isWeplayAudioMuted() || document.hidden) return null;
  try {
    if (!context) {
      const Context =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Context) return null;
      context = new Context({ latencyHint: "interactive" });
      output = context.createGain();
      output.gain.value = 0.6;
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.12;
      output.connect(limiter).connect(context.destination);
    }
    if (context.state === "suspended") void context.resume().catch(() => {});
    // Nothing plays for long: the device is let go of soon after.
    window.clearTimeout(idle);
    idle = window.setTimeout(() => {
      if (context?.state === "running") void context.suspend().catch(() => {});
    }, 3000);
    return context;
  } catch {
    return null;
  }
}

/**
 * Called on a press anywhere at the table, so the browser lets the sound start
 * later without one (Safari asks for a press first).
 */
export function unlockYongmoSound() {
  audio();
}

function envelope(
  ctx: AudioContext,
  start: number,
  peak: number,
  decay: number,
) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + decay);
  gain.connect(output!);
  return gain;
}

function tone(
  ctx: AudioContext,
  start: number,
  type: OscillatorType,
  from: number,
  to: number,
  peak: number,
  decay: number,
) {
  const oscillator = ctx.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, start);
  if (to !== from)
    oscillator.frequency.exponentialRampToValueAtTime(to, start + decay * 0.8);
  oscillator.connect(envelope(ctx, start, peak, decay));
  oscillator.start(start);
  oscillator.stop(start + decay + 0.02);
}

/**
 * One strip lands `after` seconds from now. `won` gives it the ring; `order`
 * is its place in the line of landings, so the ring climbs.
 */
export function playYongmoStrike(won: boolean, order: number, after = 0) {
  const ctx = audio();
  if (!ctx || !output) return;
  const start = ctx.currentTime + Math.max(0, after);
  if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate / 4, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  // The crack: a burst of bright noise.
  const crack = ctx.createBufferSource();
  crack.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = won ? 3400 : 2300;
  filter.Q.value = 0.9;
  crack.connect(filter).connect(envelope(ctx, start, won ? 0.75 : 0.6, 0.05));
  crack.start(start, Math.random() * 0.15);
  crack.stop(start + 0.08);
  // The weight of it: a thud falling away, and a dry wooden knock.
  tone(ctx, start, "sine", won ? 180 : 150, 48, 0.8, 0.16);
  tone(ctx, start, "triangle", won ? 640 : 440, won ? 600 : 400, 0.22, 0.07);
  if (!won) return;
  // The winners ring once, each a step above the last.
  const pitch = RING[Math.min(Math.max(0, order), RING.length - 1)];
  tone(ctx, start + 0.01, "sine", pitch, pitch, 0.12, 0.6);
  tone(ctx, start + 0.01, "sine", pitch * 2.76, pitch * 2.76, 0.04, 0.28);
}
