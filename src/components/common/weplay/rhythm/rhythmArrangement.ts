import type { RhythmLeadVoice, RhythmSong } from "./rhythmSongs";

/**
 * Original synthesis of an arranged song: no samples or recordings. Spans of a
 * few bars are rendered ahead in an OfflineAudioContext, so the live audio
 * thread plays one buffer per span however full the band is. The same voices
 * can also be scheduled live if a device cannot render offline.
 */

type Hit =
  | "kick"
  | "snare"
  | "hat"
  | "open-hat"
  | "crash"
  | "tom"
  | "bell"
  | "jingle";
export type RhythmSoundEvent =
  | {
      type: "lead";
      at: number;
      midi: number;
      length: number;
      level: number;
      voice: RhythmLeadVoice;
      glide: boolean;
    }
  | {
      type: "bass" | "pluck";
      at: number;
      midi: number;
      length: number;
      level: number;
    }
  | {
      type: "pad" | "guitar";
      at: number;
      notes: readonly number[];
      length: number;
      level: number;
      /** Palm-muted strokes, seconds after `at`; empty keeps the chord ringing. */
      chugs: readonly number[];
    }
  | { type: Hit; at: number; level: number };

/** Reverb and release after the last event of a span. */
export const RHYTHM_SPAN_TAIL_SECONDS = 2.2;
const SPAN_TARGET_SECONDS = 3.6;

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const saw = Array.from({ length: 18 }, (_, i) => (i ? 1 / i : 0));
const WAVES = {
  piri: [0, 1, 0.78, 0.64, 0.52, 0.42, 0.33, 0.25, 0.19, 0.14, 0.1, 0.07, 0.05],
  daegeum: [0, 1, 0.24, 0.11, 0.05, 0.025],
  brass: saw.slice(0, 15),
  gayageum: [0, 1, 0.56, 0.4, 0.24, 0.17, 0.11, 0.07, 0.05],
  // A struck bar: the fourth partial rings two octaves up.
  celesta: [0, 1, 0.08, 0.04, 0.3, 0.02, 0.06],
  bass: [0, 1, 0.62, 0.4, 0.28, 0.18, 0.12, 0.08],
  pluck: [0, 1, 0.45, 0.25, 0.12, 0.06],
  saw,
} as const;
type WaveName = keyof typeof WAVES;
const LEAD: Record<
  RhythmLeadVoice,
  {
    attack: number;
    sustain: number;
    release: number;
    level: number;
    glide: number;
    vibrato: number;
    rate: number;
    pluck?: boolean;
  }
> = {
  // A slow attack is heard behind the beat the lane shows, so even the soft
  // voices speak within about 20ms.
  // 태평소-like reed: bright, scooped into notes, quick vibrato.
  piri: {
    attack: 0.016,
    sustain: 0.82,
    release: 0.09,
    level: 0.22,
    glide: -90,
    vibrato: 16,
    rate: 5.8,
  },
  daegeum: {
    attack: 0.02,
    sustain: 0.9,
    release: 0.12,
    level: 0.3,
    glide: -60,
    vibrato: 24,
    rate: 5,
  },
  brass: {
    attack: 0.022,
    sustain: 0.88,
    release: 0.1,
    level: 0.19,
    glide: -35,
    vibrato: 9,
    rate: 5.4,
  },
  // 농현: the slow, deep bend of a plucked 가야금 string.
  gayageum: {
    attack: 0.004,
    sustain: 0.1,
    release: 0.22,
    level: 0.36,
    glide: -25,
    vibrato: 30,
    rate: 4.5,
    pluck: true,
  },
  celesta: {
    attack: 0.003,
    sustain: 0.15,
    release: 0.35,
    level: 0.3,
    glide: 0,
    vibrato: 0,
    rate: 5,
    pluck: true,
  },
};

function sectionAt(song: RhythmSong, beat: number) {
  const sections = song.arrangement!.sections;
  let found = sections[0];
  for (const section of sections)
    if (section.beat <= beat + 1e-6) found = section;
  return found;
}

const eventCache = new WeakMap<RhythmSong, RhythmSoundEvent[]>();
/** Every sound of the arrangement in seconds from the first beat, in time order. */
export function rhythmSoundEvents(song: RhythmSong): RhythmSoundEvent[] {
  const cached = eventCache.get(song);
  if (cached) return cached;
  const arrangement = song.arrangement;
  if (!arrangement) return [];
  const spb = 60 / song.bpm;
  const events: RhythmSoundEvent[] = [];
  const lead = (
    beat: number,
    length: number,
    midi: number,
    level: number,
    glide: boolean,
  ) =>
    events.push({
      type: "lead",
      at: beat * spb,
      // A short gap before the next note keeps every onset crisp.
      length: length * spb * 0.92,
      midi,
      level,
      voice: sectionAt(song, beat).voice,
      glide,
    });

  let previousEnd = -Infinity;
  let previousMidi = NaN;
  for (const note of song.melody) {
    const glide =
      note.beat - previousEnd > 0.05 || Math.abs(note.midi - previousMidi) >= 5;
    lead(note.beat, note.length, note.midi, 1, glide);
    if (sectionAt(song, note.beat).energy >= 3)
      lead(note.beat, note.length, note.midi - 12, 0.4, false);
    previousEnd = note.beat + note.length;
    previousMidi = note.midi;
  }
  for (const note of arrangement.harmony)
    lead(note.beat, note.length, note.midi, 0.42, false);
  for (const note of arrangement.bass)
    events.push({
      type: "bass",
      at: note.beat * spb,
      midi: note.midi,
      length: note.length * spb * 0.9,
      level: sectionAt(song, note.beat).energy ? 1 : 0.8,
    });

  const triplet = arrangement.pulse === 3;
  for (const chord of arrangement.chords) {
    const { energy } = sectionAt(song, chord.beat);
    const at = chord.beat * spb;
    const length = chord.length * spb;
    const padRoot = 48 + chord.root;
    events.push({
      type: "pad",
      at,
      length,
      notes: [...chord.intervals.map((step) => padRoot + step), padRoot + 12],
      level:
        song.style === "anthem"
          ? [1, 0.75, 1.05, 1.2][energy]
          : [0.85, 0.5, 0.7, 0.8][energy],
      chugs: [],
    });
    // A 가야금 arpeggio on the pulse carries verses; choruses add guitar.
    if (energy >= 1 && (song.style !== "anthem" || energy === 1)) {
      const step = triplet ? 1 / 3 : 0.5;
      const base = 60 + chord.root;
      const tones = [
        base,
        base + (chord.intervals[1] ?? 7),
        base + (chord.intervals[2] ?? 12),
        base + 12,
      ];
      const order = [0, 1, 2, 3, 2, 1];
      for (let i = 0; i * step < chord.length - 1e-6; i++)
        events.push({
          type: "pluck",
          at: (chord.beat + i * step) * spb,
          midi: tones[order[i % order.length]],
          length: step * spb,
          level: energy === 1 ? 1 : 0.7,
        });
    }
    if (energy >= 2 && song.style !== "anthem") {
      const guitarRoot = 40 + ((chord.root + 8) % 12);
      const chugs: number[] = [];
      if (energy >= 3)
        for (let beat = 0; beat < chord.length - 1e-6; beat += 1)
          for (const part of triplet ? [0, 2 / 3] : [0, 0.5])
            chugs.push((beat + part) * spb);
      events.push({
        type: "guitar",
        at,
        length,
        notes: [guitarRoot, guitarRoot + 7, guitarRoot + 12],
        level: 1,
        chugs,
      });
    }
  }

  // The kick and snare play the chart itself: every lane note is audible.
  for (const hit of arrangement.hits) {
    const at = hit.beat * spb;
    if (hit.kind === "center") {
      events.push({ type: "kick", at, level: [0, 1, 0.82, 0.66][hit.level] });
      if (hit.level === 1)
        events.push({
          type: "tom",
          at,
          level: song.style === "anthem" ? 1 : 0.5,
        });
    } else
      events.push({ type: "snare", at, level: [0, 1, 0.8, 0.58][hit.level] });
  }

  arrangement.sections.forEach((section, index) => {
    const previous = arrangement.sections[index - 1];
    if (section.energy >= 2 || (previous && section.energy > previous.energy))
      events.push({ type: "crash", at: section.beat * spb, level: 1 });
    if (!section.energy) return;
    const perBeat = section.energy >= 3 ? arrangement.pulse : triplet ? 3 : 2;
    for (let i = 0; i < section.beats * perBeat; i++) {
      const beat = section.beat + i / perBeat;
      const inBar = (beat - section.beat) % song.beatsPerBar;
      const open =
        section.energy >= 2 &&
        !triplet &&
        Math.abs(inBar - (song.beatsPerBar - 0.5)) < 1e-6;
      events.push({
        type: open ? "open-hat" : "hat",
        at: beat * spb,
        level: (i % perBeat ? 0.6 : 1) * (section.energy >= 3 ? 1.1 : 1),
      });
      // Sleigh bells shake through every carol section, louder off the beat.
      if (song.style === "carol")
        events.push({
          type: "jingle",
          at: beat * spb,
          level: i % perBeat ? 1 : 0.7,
        });
      // 꽹과리 answers between the beats of the festival.
      if (song.style === "festival" && section.energy >= 2 && !triplet) {
        const offbeat = Math.abs(((i / perBeat) % 1) - 0.5) < 1e-6;
        const onbeat = i % perBeat === 0;
        if (offbeat || (onbeat && section.energy >= 3))
          events.push({
            type: "bell",
            at: beat * spb,
            level: offbeat ? 1 : 0.55,
          });
      }
    }
  });
  const last = arrangement.hits[arrangement.hits.length - 1];
  if (last) events.push({ type: "crash", at: last.beat * spb, level: 1.15 });

  events.sort((left, right) => left.at - right.at);
  eventCache.set(song, events);
  return events;
}

/** Bar-aligned spans of about 3.6 seconds, in seconds from the first beat. */
export function rhythmSpans(song: RhythmSong): { from: number; to: number }[] {
  const spb = 60 / song.bpm;
  const barSeconds = song.beatsPerBar * spb;
  const bars = Math.round(song.totalBeats / song.beatsPerBar);
  const perSpan = Math.max(1, Math.round(SPAN_TARGET_SECONDS / barSeconds));
  const spans: { from: number; to: number }[] = [];
  for (let bar = 0; bar < bars; bar += perSpan)
    spans.push({
      from: bar * barSeconds,
      to: Math.min(bars, bar + perSpan) * barSeconds,
    });
  return spans;
}

export interface RhythmSoundRig {
  context: BaseAudioContext;
  start(event: RhythmSoundEvent, at: number): void;
  dispose(): void;
}

const noiseCache = new Map<number, Float32Array>();
const reverbCache = new Map<number, Float32Array>();
function noiseSamples(sampleRate: number) {
  let samples = noiseCache.get(sampleRate);
  if (samples) return samples;
  samples = new Float32Array(sampleRate);
  let seed = 0x5eed;
  for (let i = 0; i < samples.length; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    samples[i] = ((seed >>> 0) / 4294967296) * 2 - 1;
  }
  noiseCache.set(sampleRate, samples);
  return samples;
}
function reverbSamples(sampleRate: number) {
  let samples = reverbCache.get(sampleRate);
  if (samples) return samples;
  const noise = noiseSamples(sampleRate);
  samples = new Float32Array(Math.round(sampleRate * 1.5));
  let smooth = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate;
    // A darkened, exponentially fading hall; the first 8ms stay clear.
    smooth += 0.32 * (noise[(i * 7) % noise.length] - smooth);
    samples[i] = t < 0.008 ? 0 : smooth * Math.exp(-t / 0.38);
  }
  reverbCache.set(sampleRate, samples);
  return samples;
}
const SHAPER = (() => {
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(3.2 * x) / Math.tanh(3.2);
  }
  return curve;
})();

function bufferOf(context: BaseAudioContext, samples: Float32Array) {
  const buffer = context.createBuffer(1, samples.length, context.sampleRate);
  buffer.getChannelData(0).set(samples);
  return buffer;
}

/**
 * Shared filters and the hall for one context. `keep` receives each source with
 * the time it ends; the live player registers them so a stop silences them.
 */
export function createRhythmSoundRig(
  context: BaseAudioContext,
  destination: AudioNode,
  keep: (
    source: AudioScheduledSourceNode,
    end: number,
    chain: AudioNode[],
  ) => void,
): RhythmSoundRig {
  const nodes: AudioNode[] = [];
  const node = <T extends AudioNode>(value: T) => {
    nodes.push(value);
    return value;
  };
  const gain = (value: number) => {
    const result = node(context.createGain());
    result.gain.value = value;
    return result;
  };
  const filter = (
    type: BiquadFilterType,
    frequency: number,
    q = 0.7,
    boost = 0,
  ) => {
    const result = node(context.createBiquadFilter());
    result.type = type;
    result.frequency.value = frequency;
    result.Q.value = q;
    result.gain.value = boost;
    return result;
  };
  const chain = (...parts: AudioNode[]) => {
    for (let i = 1; i < parts.length; i++) parts[i - 1].connect(parts[i]);
    return parts[0];
  };
  // Peaks like the earlier versions, so the player's own strikes stay clear.
  const out = gain(0.4);
  out.connect(destination);
  const hall = node(context.createConvolver());
  hall.buffer = bufferOf(context, reverbSamples(context.sampleRate));
  chain(hall, gain(0.3), out);
  const leadSend = chain(gain(0.2), hall);
  const padSend = chain(gain(0.28), hall);
  const drumSend = chain(gain(0.08), hall);
  const withSend = (bus: AudioNode, send: AudioNode) => {
    bus.connect(send);
    return bus;
  };
  const buses = {
    piri: withSend(
      chain(filter("lowpass", 4300), filter("peaking", 1450, 1.1, 5), out),
      leadSend,
    ),
    daegeum: withSend(chain(filter("lowpass", 3100), out), leadSend),
    brass: withSend(chain(filter("lowpass", 2500, 0.9), out), leadSend),
    gayageum: withSend(chain(filter("lowpass", 3600), out), leadSend),
    celesta: withSend(chain(filter("lowpass", 6000), out), leadSend),
    bass: chain(filter("lowpass", 1250, 0.8), out),
    pluck: withSend(chain(filter("lowpass", 3000), out), padSend),
    pad: withSend(chain(filter("lowpass", 1500, 0.6), out), padSend),
    guitar: chain(
      gain(1),
      (() => {
        const shaper = node(context.createWaveShaper());
        shaper.curve = SHAPER;
        shaper.oversample = "2x";
        return shaper;
      })(),
      filter("lowpass", 2700),
      filter("highpass", 100),
      gain(0.11),
      out,
    ),
    snare: withSend(chain(filter("bandpass", 1850, 0.85), out), drumSend),
    sizzle: chain(filter("highpass", 5200), out),
    hat: chain(filter("highpass", 7800), out),
    crash: chain(filter("highpass", 4300), out),
    bell: chain(filter("bandpass", 2300, 1.6), out),
    jingle: chain(filter("bandpass", 7200, 0.9), out),
  };
  const waves = new Map<WaveName, PeriodicWave>();
  const wave = (name: WaveName) => {
    let value = waves.get(name);
    if (!value) {
      const terms = WAVES[name];
      value = context.createPeriodicWave(
        new Float32Array(terms.length),
        new Float32Array(terms),
      );
      waves.set(name, value);
    }
    return value;
  };
  const noise = bufferOf(context, noiseSamples(context.sampleRate));

  const osc = (
    frequency: number,
    at: number,
    shape: WaveName | OscillatorType,
  ) => {
    const source = context.createOscillator();
    if (shape in WAVES) source.setPeriodicWave(wave(shape as WaveName));
    else source.type = shape as OscillatorType;
    source.frequency.setValueAtTime(frequency, at);
    return source;
  };
  /** A decaying burst; ramps never reach zero, so it is set after the fall. */
  const burst = (
    source: AudioScheduledSourceNode,
    to: AudioNode,
    at: number,
    peak: number,
    decay: number,
    /** Where a noise burst starts reading its buffer. */
    offset?: number,
  ) => {
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(peak, at + 0.002);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    envelope.gain.setValueAtTime(0, at + decay + 0.002);
    source.connect(envelope);
    envelope.connect(to);
    if (offset === undefined) source.start(at);
    else (source as AudioBufferSourceNode).start(at, offset);
    keep(source, at + decay + 0.01, [envelope]);
  };
  const noiseAt = () => {
    const source = context.createBufferSource();
    source.buffer = noise;
    // A long cymbal decay outlasts one second of noise.
    source.loop = true;
    return source;
  };
  // Different grains of the same noise keep repeated strokes alive.
  const grain = (at: number) => (Math.max(0, at) * 7.919) % 0.8;

  const start = (event: RhythmSoundEvent, at: number) => {
    const level = event.level;
    switch (event.type) {
      case "lead": {
        const voice = LEAD[event.voice];
        const source = osc(hz(event.midi), at, event.voice);
        const hold = Math.max(event.length, voice.attack + 0.03);
        const end = at + hold + voice.release;
        const peak = voice.level * level;
        const envelope = context.createGain();
        envelope.gain.setValueAtTime(0, at);
        envelope.gain.linearRampToValueAtTime(peak, at + voice.attack);
        if (voice.pluck)
          envelope.gain.exponentialRampToValueAtTime(
            Math.max(0.0001, peak * voice.sustain),
            at + hold,
          );
        else {
          envelope.gain.linearRampToValueAtTime(
            peak * voice.sustain,
            at + Math.min(hold, voice.attack + 0.12),
          );
          envelope.gain.setValueAtTime(peak * voice.sustain, at + hold);
        }
        envelope.gain.linearRampToValueAtTime(0, end);
        if (event.glide && voice.glide) {
          source.detune.setValueAtTime(voice.glide, at);
          source.detune.linearRampToValueAtTime(0, at + 0.075);
        }
        if (voice.vibrato && hold > 0.4) {
          const lfo = osc(voice.rate, at, "sine");
          const depth = context.createGain();
          depth.gain.setValueAtTime(0, at);
          depth.gain.setValueAtTime(0, at + 0.18);
          depth.gain.linearRampToValueAtTime(voice.vibrato, at + 0.42);
          lfo.connect(depth);
          depth.connect(source.detune);
          lfo.start(at);
          keep(lfo, end, [depth]);
        }
        source.connect(envelope);
        envelope.connect(buses[event.voice]);
        source.start(at);
        keep(source, end, [envelope]);
        return;
      }
      case "bass": {
        const source = osc(hz(event.midi), at, "bass");
        const end = at + Math.max(event.length, 0.06) + 0.05;
        const envelope = context.createGain();
        const peak = 0.24 * level;
        envelope.gain.setValueAtTime(0, at);
        envelope.gain.linearRampToValueAtTime(peak, at + 0.006);
        envelope.gain.exponentialRampToValueAtTime(
          peak * 0.65,
          at + Math.min(0.2, Math.max(event.length, 0.06)),
        );
        envelope.gain.setValueAtTime(peak * 0.65, end - 0.05);
        envelope.gain.linearRampToValueAtTime(0, end);
        source.connect(envelope);
        envelope.connect(buses.bass);
        source.start(at);
        keep(source, end, [envelope]);
        return;
      }
      case "pluck": {
        const source = osc(hz(event.midi), at, "pluck");
        burst(source, buses.pluck, at, 0.075 * level, 0.42);
        return;
      }
      case "pad":
      case "guitar": {
        const guitar = event.type === "guitar";
        const envelope = context.createGain();
        const end = at + event.length + (guitar ? 0.08 : 0.45);
        const peak = guitar ? 0.9 * level : 0.03 * level;
        envelope.gain.setValueAtTime(0, at);
        if (guitar && event.chugs.length) {
          for (const offset of event.chugs) {
            envelope.gain.setValueAtTime(peak, at + offset);
            envelope.gain.setTargetAtTime(
              peak * 0.12,
              at + offset + 0.01,
              0.035,
            );
          }
          envelope.gain.setValueAtTime(peak * 0.12, at + event.length);
        } else {
          envelope.gain.linearRampToValueAtTime(
            peak,
            at + (guitar ? 0.008 : 0.3),
          );
          envelope.gain.linearRampToValueAtTime(
            peak * (guitar ? 0.72 : 0.9),
            at + Math.min(event.length, guitar ? 0.3 : 0.6),
          );
          envelope.gain.setValueAtTime(
            peak * (guitar ? 0.72 : 0.9),
            at + event.length,
          );
        }
        envelope.gain.linearRampToValueAtTime(0, end);
        envelope.connect(guitar ? buses.guitar : buses.pad);
        const detunes = guitar ? [-5, 4, -3] : [-7, 7];
        const sources: OscillatorNode[] = [];
        event.notes.forEach((midi, index) => {
          for (const cents of guitar ? [detunes[index % 3]] : detunes) {
            const source = osc(hz(midi), at, "saw");
            source.detune.value = cents;
            source.connect(envelope);
            source.start(at);
            sources.push(source);
          }
        });
        // The shared envelope is released with the last of its oscillators.
        sources.forEach((source, index) =>
          keep(source, end, index === sources.length - 1 ? [envelope] : []),
        );
        return;
      }
      case "kick": {
        const body = osc(150, at, "sine");
        body.frequency.exponentialRampToValueAtTime(48, at + 0.12);
        burst(body, out, at, 0.85 * level, 0.36);
        burst(osc(2400, at, "triangle"), out, at, 0.16 * level, 0.016);
        return;
      }
      case "tom": {
        const body = osc(122, at, "sine");
        body.frequency.exponentialRampToValueAtTime(74, at + 0.22);
        burst(body, out, at, 0.42 * level, 0.45);
        return;
      }
      case "snare": {
        // 덕: a crack of the stick on the rim over the snare. It must carry over
        // the melody as 쿵 does, or a rim note passes with no beat to hear; the
        // light strokes of 휘모리 keep most of it.
        const crack = 0.4 + 0.6 * level;
        burst(noiseAt(), buses.snare, at, 1.15 * crack, 0.15, grain(at));
        burst(noiseAt(), buses.sizzle, at, 0.5 * crack, 0.08, grain(at + 0.31));
        const tone = osc(420, at, "triangle");
        tone.frequency.exponentialRampToValueAtTime(300, at + 0.04);
        burst(tone, out, at, 0.62 * crack, 0.075);
        return;
      }
      case "hat":
      case "open-hat":
        burst(
          noiseAt(),
          buses.hat,
          at,
          0.13 * level,
          event.type === "hat" ? 0.045 : 0.26,
          grain(at),
        );
        return;
      case "crash":
        burst(noiseAt(), buses.crash, at, 0.3 * level, 1.5, grain(at));
        return;
      case "bell":
        for (const frequency of [1040, 1572])
          burst(
            osc(frequency, at, "square"),
            buses.bell,
            at,
            0.045 * level,
            0.13,
          );
        return;
      case "jingle":
        // Two shakes a moment apart, like a strap of small bells.
        burst(noiseAt(), buses.jingle, at, 0.11 * level, 0.07, grain(at));
        burst(
          noiseAt(),
          buses.jingle,
          at + 0.028,
          0.07 * level,
          0.09,
          grain(at + 0.17),
        );
        return;
    }
  };
  return {
    context,
    start,
    dispose: () => {
      for (const item of nodes) item.disconnect();
    },
  };
}

type OfflineConstructor = new (
  channels: number,
  length: number,
  sampleRate: number,
) => OfflineAudioContext;
const offlineConstructor = (): OfflineConstructor | undefined =>
  typeof window === "undefined"
    ? undefined
    : (window.OfflineAudioContext ??
      (window as Window & { webkitOfflineAudioContext?: OfflineConstructor })
        .webkitOfflineAudioContext);

/** Render the sounds that start within [from, to) seconds, plus their tail. */
export async function renderRhythmSpan(
  song: RhythmSong,
  from: number,
  to: number,
  sampleRate: number,
): Promise<AudioBuffer> {
  const Offline = offlineConstructor();
  if (!Offline) throw new Error("offline rendering unavailable");
  const context = new Offline(
    1,
    Math.ceil((to - from + RHYTHM_SPAN_TAIL_SECONDS) * sampleRate),
    sampleRate,
  );
  const rig = createRhythmSoundRig(
    context,
    context.destination,
    (source, end) => source.stop(end),
  );
  for (const event of rhythmSoundEvents(song))
    if (event.at >= from - 1e-6 && event.at < to - 1e-6)
      rig.start(event, Math.max(0, event.at - from));
  return new Promise<AudioBuffer>((resolve, reject) => {
    context.oncomplete = (event) => resolve(event.renderedBuffer);
    const rendering = context.startRendering() as
      | Promise<AudioBuffer>
      | undefined;
    rendering?.then(resolve, reject);
  });
}
