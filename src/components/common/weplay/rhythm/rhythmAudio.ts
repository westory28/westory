import {
  createRhythmSoundRig,
  renderRhythmSpan,
  rhythmSoundEvents,
  rhythmSpans,
  type RhythmSoundRig,
} from "./rhythmArrangement";
import { COUNT_IN_SECONDS, type DrumKind } from "./rhythmCore";
import type { RhythmSong } from "./rhythmSongs";

const clampVolume = (value: number) =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.7;
const midiFrequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const DRUM_SECONDS = { center: 0.32, rim: 0.1 };
// A whole song at once keeps over a thousand nodes on the audio thread, which
// slow tablets cannot render in time: the sound breaks up and its clock stalls.
// Only the next seconds are scheduled; a hidden tab still wakes once a second.
const SCHEDULE_AHEAD_SECONDS = 4;
const CLOCK_TICK_MS = 16;
const CLOCK_WINDOW_MS = 1500;
const CLOCK_SETTLE_MS = 600;
const CLOCK_SLEW = 0.012;
const CLOCK_SNAP_MS = 60;
const RIM_STRIKE_OFFSET = 0.5;
// An arranged song renders its spans this far ahead, one span at a time.
const RENDER_AHEAD_SECONDS = 12;
// A span still rendering after this long is voiced live instead.
const RENDER_DEADLINE_MS = 8000;
// No speaker or headset is further behind than this; a larger value is a bad reading.
const MAX_OUTPUT_LAG_SECONDS = 0.5;
// A small scheduling lead keeps even the first cue out of the past.
const START_LEAD_SECONDS = 0.08;
// An input older than this was not held back by a busy page.
const MAX_INPUT_DELAY_MS = 1000;

/**
 * Beats clicked before the song, at the song's own tempo: two bars when they
 * fit the fixed three-second count-in, otherwise one bar, and never under three.
 */
export function rhythmCountInBeats(
  song: Pick<RhythmSong, "bpm" | "beatsPerBar">,
): number {
  const fits = Math.floor((COUNT_IN_SECONDS * song.bpm) / 60 + 1e-6);
  const bars = Math.min(2, Math.floor(fits / song.beatsPerBar));
  return Math.min(fits, Math.max(3, bars * song.beatsPerBar));
}

interface RhythmSpanState {
  from: number;
  to: number;
  state: "waiting" | "rendering" | "ready" | "failed" | "played";
  buffer?: AudioBuffer;
}

/**
 * Original oscillator/noise synthesis. No samples, third-party recordings,
 * microphone access or persistent data. A caller can supply server authorization
 * before any sound is scheduled. All events share the
 * AudioContext clock, so rendering speed cannot move music away from the chart.
 */
export class RhythmAudio {
  onStateChange?: () => void;
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private sources = new Set<AudioScheduledSourceNode>();
  private noise: AudioBuffer | null = null;
  private strikeBuffer: AudioBuffer | null = null;
  private pluckWave: PeriodicWave | null = null;
  private fluteWave: PeriodicWave | null = null;
  private bassWave: PeriodicWave | null = null;
  private origin = 0;
  private queue: { at: number; play: () => void }[] = [];
  private arranged: RhythmSong | null = null;
  private spans: RhythmSpanState[] = [];
  private spanRendering = false;
  private liveRig: RhythmSoundRig | null = null;
  private ticker: ReturnType<typeof setInterval> | undefined;
  private clock = {
    base: NaN,
    since: 0,
    at: 0,
    last: 0,
    lag: 0,
    measured: false,
    samples: [] as { at: number; base: number }[],
  };
  private generation = 0;
  private disposed = false;
  private volume = 0.7;

  /**
   * Seconds between the sound being made and it leaving the speaker: 30 to 50ms
   * on a laptop, over 100 on some tablets and Bluetooth. The browser names the
   * moment now being heard; older ones, and every one for the first half second,
   * give only the length of their buffers.
   */
  private outputLag(
    context: AudioContext,
    now: number,
  ): { lag: number; measured: boolean } {
    const valid = (lag: number | undefined): lag is number =>
      typeof lag === "number" && lag > 0 && lag <= MAX_OUTPUT_LAG_SECONDS;
    const heard = context.getOutputTimestamp?.();
    if (heard?.contextTime && heard.performanceTime) {
      const lag =
        context.currentTime -
        heard.contextTime -
        (now - heard.performanceTime) / 1000;
      if (valid(lag)) return { lag, measured: true };
    }
    const buffered = (context.outputLatency || 0) + (context.baseLatency || 0);
    return { lag: valid(buffered) ? buffered : 0, measured: false };
  }

  /**
   * Seconds of the song as the player hears it, including the three-second
   * count-in. Notes and judgement read this one clock. A device advances its
   * audio clock in uneven steps (a few milliseconds, or 40 to 100 on Bluetooth
   * and some tablets), so the middle of recent readings is followed and time
   * never moves backwards.
   */
  get currentTime(): number {
    if (!this.context || !this.master) return 0;
    const made = this.context.currentTime - this.origin;
    const clock = this.clock;
    if (this.context.state !== "running") {
      clock.base = NaN;
      return (clock.last = Math.max(clock.last, made - clock.lag, 0));
    }
    // A device can take a second to open: the song waits for its first sound.
    if (made <= 1e-4 - START_LEAD_SECONDS) return clock.last;
    const now = performance.now();
    const { lag, measured } = this.outputLag(this.context, now);
    clock.lag = lag;
    const base = now - (made - clock.lag) * 1000;
    // A pause, a held device or a jump of the clock starts the reading afresh.
    if (!Number.isFinite(clock.base) || Math.abs(base - clock.base) > 250) {
      clock.base = base;
      clock.since = now;
      clock.at = now;
      clock.measured = measured;
      clock.samples = [];
    } else if (measured && !clock.measured) {
      // The first true reading replaces the estimate at once, in the count-in.
      clock.measured = true;
      clock.since = now;
      clock.samples = [];
    }
    const samples = clock.samples;
    if (!samples.length || now - samples[samples.length - 1].at >= 4)
      samples.push({ at: now, base });
    while (now - samples[0].at > CLOCK_WINDOW_MS) samples.shift();
    const sorted = samples.map((item) => item.base).sort((a, b) => a - b);
    const middle = sorted[sorted.length >> 1];
    const error = middle - clock.base;
    if (now - clock.since < CLOCK_SETTLE_MS || Math.abs(error) > CLOCK_SNAP_MS)
      clock.base = middle;
    else {
      const step = (now - clock.at) * CLOCK_SLEW;
      clock.base += Math.max(-step, Math.min(step, error));
    }
    clock.at = now;
    return (clock.last = Math.max(clock.last, (now - clock.base) / 1000, 0));
  }

  /**
   * The song time at which an input was made. A page busy drawing handles a key
   * or touch late; the event's own time keeps the judgement where it was struck.
   */
  timeOf(event?: Pick<Event, "timeStamp">): number {
    const time = this.currentTime;
    const delay = event ? performance.now() - event.timeStamp : 0;
    return delay > 0 && delay <= MAX_INPUT_DELAY_MS
      ? Math.max(0, time - delay / 1000)
      : time;
  }

  get state(): string {
    return this.context?.state ?? (this.disposed ? "closed" : "idle");
  }

  async start(
    song: RhythmSong,
    volume = 0.7,
    authorize?: () => Promise<boolean>,
  ): Promise<void> {
    if (this.disposed)
      throw new Error("종료된 연주입니다. 곡을 다시 선택해 주세요.");
    this.stop();
    this.volume = clampVolume(volume);
    const generation = this.generation;
    const AudioContextConstructor =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioContextConstructor)
      throw new Error("이 브라우저는 소리 재생을 지원하지 않습니다.");

    const context = new AudioContextConstructor({ latencyHint: "interactive" });
    this.context = context;
    context.onstatechange = () => {
      if (this.context === context) this.onStateChange?.();
    };
    // Called before the first await so browsers retain the user's start gesture.
    const resumed = context.resume();
    try {
      await this.withDeadline(resumed);
      if (this.generation !== generation || this.context !== context) return;
      if (context.state !== "running")
        throw new Error(
          "소리를 켜지 못했습니다. 시작 버튼을 다시 눌러 주세요.",
        );
      if (authorize) {
        const allowed = await this.withDeadline(
          authorize(),
          10000,
          "공개 상태를 확인하지 못했습니다. 다시 시도해 주세요.",
        );
        if (this.generation !== generation || this.context !== context) return;
        if (allowed !== true)
          throw new Error("지금은 이용할 수 없는 게임입니다.");
        if (context.state !== "running")
          throw new Error(
            "소리 재생이 중단되었습니다. 시작 버튼을 다시 눌러 주세요.",
          );
      }
      this.master = context.createGain();
      this.master.gain.value = this.volume * 0.68;
      this.compressor = context.createDynamicsCompressor();
      this.compressor.threshold.value = -12;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 3;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.15;
      this.master.connect(this.compressor);
      this.compressor.connect(context.destination);
      this.pluckWave = this.wave([0, 1, 0.35, 0.17, 0.08, 0.04]);
      this.fluteWave = this.wave([0, 1, 0.13, 0.08, 0.025]);
      this.bassWave = this.wave([0, 1, 0.2, 0.07]);
      this.noise = this.makeNoise(context);
      void this.prepareStrikeBuffer(context);
      this.origin = context.currentTime + START_LEAD_SECONDS;
      if (song.arrangement) this.scheduleArrangement(song);
      else this.scheduleSong(song);
      this.pump();
      this.ticker = setInterval(() => {
        // Regular readings keep the clock even between a player's inputs.
        void this.currentTime;
        this.pump();
      }, CLOCK_TICK_MS);
      this.onStateChange?.();
    } catch (error) {
      if (this.context === context) this.stop();
      throw error;
    }
  }

  async pause(): Promise<void> {
    const context = this.context;
    if (context?.state === "running") await context.suspend();
  }

  /**
   * A challenge cannot be paused. After the browser itself held the sound, ask
   * it to continue; unlike resume(), a refusal keeps the song for another try.
   */
  async recover(): Promise<boolean> {
    const context = this.context;
    if (!context || context.state === "closed") return false;
    try {
      await this.withDeadline(context.resume());
    } catch {
      // Still held by the browser or the device.
    }
    return this.context === context && context.state === "running";
  }

  /** Resume from the player's action or the practice pause limit; never in a hidden tab. */
  async resume(): Promise<void> {
    const context = this.context;
    if (!context || context.state === "closed")
      throw new Error("연주가 종료되었습니다. 다시 시작해 주세요.");
    const generation = this.generation;
    try {
      const resumed = context.resume().then(() => {
        // A timed-out resume can settle after stop/dispose or a new song starts.
        if (
          this.disposed ||
          this.context !== context ||
          this.generation !== generation
        ) {
          context.onstatechange = null;
          if (context.state !== "closed") void context.close().catch(() => {});
        }
      });
      await this.withDeadline(resumed);
      if (
        this.disposed ||
        this.context !== context ||
        this.generation !== generation
      )
        return;
      if (context.state !== "running")
        throw new Error(
          "소리를 다시 켜지 못했습니다. 계속하기를 다시 눌러 주세요.",
        );
    } catch (error) {
      if (this.context === context) this.stop();
      throw error;
    }
  }

  setVolume(volume: number): void {
    // Authorization/resume may still be pending and the graph may not exist.
    // Apply the latest choice when it is connected, not the stale start value.
    this.volume = clampVolume(volume);
    if (this.master && this.context)
      this.master.gain.setTargetAtTime(
        this.volume * 0.68,
        this.context.currentTime,
        0.015,
      );
  }

  hit(kind: DrumKind): void {
    if (this.context?.state !== "running" || !this.master || !this.noise)
      return;
    const at = this.context.currentTime + 0.002;
    if (!this.strikeBuffer) {
      this.drum(kind, at, 0.65);
      return;
    }
    const source = this.context.createBufferSource();
    source.buffer = this.strikeBuffer;
    source.connect(this.master);
    source.start(at, kind === "center" ? 0 : RIM_STRIKE_OFFSET);
    this.register(source, at + DRUM_SECONDS[kind] + 0.01, []);
  }

  private async prepareStrikeBuffer(context: AudioContext): Promise<void> {
    // Render the two original voices once at this device's sample rate.
    // The count-in and live synthesis can already play while this is pending.
    const Offline = window.OfflineAudioContext;
    if (!Offline) return;
    try {
      const offline = new Offline(
        1,
        Math.ceil(
          (RIM_STRIKE_OFFSET + DRUM_SECONDS.rim + 0.01) * context.sampleRate,
        ),
        context.sampleRate,
      );
      this.drum("center", 0, 0.65, offline);
      this.drum("rim", RIM_STRIKE_OFFSET, 0.65, offline);
      const buffer = await offline.startRendering();
      if (this.context === context) this.strikeBuffer = buffer;
    } catch {
      // A device that cannot render offline keeps using the same live voices.
    }
  }

  stop(): void {
    this.generation += 1;
    clearInterval(this.ticker);
    this.queue = [];
    this.clock = {
      base: NaN,
      since: 0,
      at: 0,
      last: 0,
      lag: 0,
      measured: false,
      samples: [],
    };
    const context = this.context;
    this.context = null;
    if (context) context.onstatechange = null;
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        // Already-ended sources can remain here until their ended event arrives.
      }
      source.disconnect();
    }
    this.sources.clear();
    this.arranged = null;
    this.spans = [];
    this.spanRendering = false;
    this.liveRig?.dispose();
    this.liveRig = null;
    this.master?.disconnect();
    this.compressor?.disconnect();
    this.master = null;
    this.compressor = null;
    this.noise = null;
    this.strikeBuffer = null;
    this.pluckWave = null;
    this.fluteWave = null;
    this.bassWave = null;
    this.origin = 0;
    if (context && context.state !== "closed")
      void context.close().catch(() => {});
    this.onStateChange?.();
  }

  dispose(): void {
    this.onStateChange = undefined;
    this.disposed = true;
    this.stop();
  }

  private async withDeadline<T>(
    operation: Promise<T>,
    milliseconds = 4000,
    message = "소리 재생이 지연됩니다. 버튼을 다시 눌러 주세요.",
  ): Promise<T> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error(message)), milliseconds);
        }),
      ]);
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
    }
  }

  private wave(harmonics: number[]): PeriodicWave {
    return this.context!.createPeriodicWave(
      new Float32Array(harmonics.length),
      new Float32Array(harmonics),
    );
  }

  private makeNoise(context: AudioContext): AudioBuffer {
    const buffer = context.createBuffer(
      1,
      context.sampleRate,
      context.sampleRate,
    );
    const samples = buffer.getChannelData(0);
    let seed = 0x7259;
    for (let i = 0; i < samples.length; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      samples[i] = ((seed >>> 0) / 4294967296) * 2 - 1;
    }
    return buffer;
  }

  private register(
    source: AudioScheduledSourceNode,
    end: number,
    chain: AudioNode[],
  ): void {
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      source.disconnect();
      for (const node of chain) node.disconnect();
    };
    source.stop(end);
  }

  private tone(
    midi: number,
    at: number,
    duration: number,
    level: number,
    voice: "pluck" | "flute" | "bass",
  ): void {
    const context = this.context!;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.setPeriodicWave(
      (voice === "pluck"
        ? this.pluckWave
        : voice === "bass"
          ? this.bassWave
          : this.fluteWave)!,
    );
    oscillator.frequency.setValueAtTime(midiFrequency(midi), at);
    const attack = voice === "flute" ? 0.025 : 0.006;
    const release = voice === "bass" ? 0.07 : 0.12;
    const hold = Math.max(attack + 0.01, duration);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(level, at + attack);
    envelope.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, level * (voice === "pluck" ? 0.2 : 0.65)),
      at + hold,
    );
    envelope.gain.linearRampToValueAtTime(0, at + hold + release);
    oscillator.connect(envelope);
    envelope.connect(this.master!);
    oscillator.start(at);
    this.register(oscillator, at + hold + release + 0.01, [envelope]);
  }

  private drum(
    kind: DrumKind,
    at: number,
    level: number,
    offline?: OfflineAudioContext,
  ): void {
    const context = offline ?? this.context!;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    const center = kind === "center";
    const duration = DRUM_SECONDS[kind];
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(center ? 150 : 510, at);
    oscillator.frequency.exponentialRampToValueAtTime(
      center ? 57 : 235,
      at + duration,
    );
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(
      level * (center ? 0.42 : 0.2),
      at + 0.002,
    );
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    envelope.gain.setValueAtTime(0, at + duration + 0.005);
    oscillator.connect(envelope);
    envelope.connect(offline?.destination ?? this.master!);
    oscillator.start(at);
    const end = at + duration + 0.01;
    if (offline) oscillator.stop(end);
    else this.register(oscillator, end, [envelope]);
    this.noiseHit(
      at,
      center ? 0.045 : 0.07,
      level * (center ? 0.035 : 0.105),
      center ? 1000 : 2300,
      offline,
    );
  }

  private noiseHit(
    at: number,
    duration: number,
    level: number,
    frequency: number,
    offline?: OfflineAudioContext,
  ): void {
    const context = offline ?? this.context!;
    const source = context.createBufferSource();
    source.buffer = this.noise;
    const filter = context.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = frequency;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(level, at + 0.002);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    envelope.gain.setValueAtTime(0, at + duration + 0.003);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(offline?.destination ?? this.master!);
    source.start(at);
    const end = at + duration + 0.005;
    if (offline) source.stop(end);
    else this.register(source, end, [filter, envelope]);
  }

  /** Hand the due part of the song to the audio thread, a few seconds ahead. */
  private pump(): void {
    const context = this.context;
    if (!context || !this.master) return;
    const now = context.currentTime;
    let due = 0;
    while (
      due < this.queue.length &&
      this.queue[due].at <= now + SCHEDULE_AHEAD_SECONDS
    ) {
      // After a long stall, missed sounds are dropped rather than piled up.
      const item = this.queue[due++];
      if (item.at >= now - 0.02) item.play();
    }
    if (due) this.queue.splice(0, due);
    if (this.spans.length) this.pumpSpans(context, now);
  }

  /** Clicks on the beats before the song, higher on the first beat of a bar. */
  private countIn(song: RhythmSong): { at: number; play: () => void }[] {
    const beatSeconds = 60 / song.bpm;
    return Array.from({ length: rhythmCountInBeats(song) }, (_, index) => {
      const left = rhythmCountInBeats(song) - index;
      const at = this.origin + COUNT_IN_SECONDS - left * beatSeconds;
      const midi = left % song.beatsPerBar ? 79 : 84;
      return { at, play: () => this.tone(midi, at, 0.065, 0.12, "pluck") };
    });
  }

  private scheduleArrangement(song: RhythmSong): void {
    this.queue = this.countIn(song);
    this.arranged = song;
    this.spans = rhythmSpans(song).map((span) => ({
      ...span,
      state: "waiting",
    }));
  }

  /**
   * Render spans in order ahead of time and start each rendered buffer on the
   * song clock. A late buffer starts part-way through, so it stays on the beat.
   */
  private pumpSpans(context: AudioContext, now: number): void {
    const song = this.arranged;
    if (!song) return;
    const songStart = this.origin + COUNT_IN_SECONDS;
    // After a long stall, spans already past are skipped, not rendered late.
    for (const span of this.spans)
      if (span.state === "waiting" && songStart + span.to < now)
        span.state = "played";
    if (!this.spanRendering) {
      const next = this.spans.find((span) => span.state === "waiting");
      if (next && songStart + next.from - now < RENDER_AHEAD_SECONDS) {
        const generation = this.generation;
        this.spanRendering = true;
        next.state = "rendering";
        this.withDeadline(
          renderRhythmSpan(song, next.from, next.to, context.sampleRate),
          RENDER_DEADLINE_MS,
        )
          .then(
            (buffer) => {
              if (this.generation !== generation) return;
              next.buffer = buffer;
              next.state = "ready";
            },
            () => {
              if (this.generation === generation) next.state = "failed";
            },
          )
          .finally(() => {
            if (this.generation !== generation) return;
            this.spanRendering = false;
            this.pump();
          });
      }
    }
    for (const span of this.spans) {
      const at = songStart + span.from;
      if (at > now + SCHEDULE_AHEAD_SECONDS) break;
      if (span.state === "ready") this.playSpan(context, span, at, now);
      else if (span.state === "failed") this.playSpanLive(context, span, now);
    }
  }

  private playSpan(
    context: AudioContext,
    span: RhythmSpanState,
    at: number,
    now: number,
  ): void {
    const buffer = span.buffer!;
    span.buffer = undefined;
    span.state = "played";
    const when = Math.max(at, now + 0.01);
    const offset = when - at;
    if (offset >= buffer.duration) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.master!);
    source.start(when, offset);
    this.register(source, when + buffer.duration - offset, []);
  }

  /** Only when this device cannot render offline: the same voices, live. */
  private playSpanLive(
    context: AudioContext,
    span: RhythmSpanState,
    now: number,
  ): void {
    span.state = "played";
    const songStart = this.origin + COUNT_IN_SECONDS;
    try {
      this.liveRig ??= createRhythmSoundRig(
        context,
        this.master!,
        (source, end, chain) => this.register(source, end, chain),
      );
      for (const event of rhythmSoundEvents(this.arranged!)) {
        if (event.at < span.from - 1e-6 || event.at >= span.to - 1e-6) continue;
        const at = songStart + event.at;
        if (at >= now + 0.01) this.liveRig.start(event, at);
      }
    } catch {
      // The chart, clock and judgement continue without this span's music.
    }
  }

  private scheduleSong(song: RhythmSong): void {
    const queue = this.countIn(song);
    const tone = (...args: Parameters<RhythmAudio["tone"]>) =>
      queue.push({ at: args[1], play: () => this.tone(...args) });
    const drum = (...args: Parameters<RhythmAudio["drum"]>) =>
      queue.push({ at: args[1], play: () => this.drum(...args) });
    const noise = (...args: Parameters<RhythmAudio["noiseHit"]>) =>
      queue.push({ at: args[0], play: () => this.noiseHit(...args) });
    const beatSeconds = 60 / song.bpm;
    const start = this.origin + COUNT_IN_SECONDS;
    for (const event of song.melody) {
      const voice = song.style === "festival" ? "pluck" : "flute";
      tone(
        event.midi,
        start + event.beat * beatSeconds,
        Math.max(0.055, event.length * beatSeconds * 0.88),
        0.22,
        voice,
      );
      // Quiet octave reinforcement opens up the second half without a sample.
      if (song.style === "anthem" && event.beat >= song.totalBeats / 2)
        tone(
          event.midi - 12,
          start + event.beat * beatSeconds,
          event.length * beatSeconds * 0.8,
          0.065,
          "flute",
        );
    }
    const bars = Math.ceil(song.totalBeats / song.beatsPerBar);
    for (let bar = 0; bar < bars; bar++) {
      const root = song.bassRoots[bar % song.bassRoots.length];
      const at = start + bar * song.beatsPerBar * beatSeconds;
      const barSeconds = song.beatsPerBar * beatSeconds;
      if (song.style === "anthem") {
        tone(root + 12, at, barSeconds * 0.9, 0.045, "flute");
        tone(root + 19, at, barSeconds * 0.9, 0.035, "flute");
      }
      for (let beat = 0; beat < song.beatsPerBar; beat++) {
        const time = at + beat * beatSeconds;
        const downbeat = beat === 0;
        tone(
          root + (beat === 2 ? 7 : 0),
          time,
          beatSeconds * 0.58,
          downbeat ? 0.15 : 0.095,
          "bass",
        );
        drum(
          downbeat || (song.style === "rock" && beat === 2) ? "center" : "rim",
          time,
          downbeat ? 0.52 : 0.32,
        );
        const offbeat = song.style === "arirang" ? 2 / 3 : 0.5;
        noise(time + beatSeconds * offbeat, 0.045, 0.035, 5500);
        if (song.style === "rock" && beat % 2 === 1)
          tone(root + 19, time, beatSeconds * 0.4, 0.045, "pluck");
      }
      // Two compound accents per 6/8 bar give the harvest track its own gait.
      if (song.style === "festival")
        drum("center", at + beatSeconds * 1.5, 0.3);
    }
    this.queue = queue.sort((left, right) => left.at - right.at);
  }
}
