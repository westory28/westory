// 위스피 대회 발표용 소리: 점점 빨라지는 스네어 드럼롤, 심벌 한 번, 짧은 팡파르.
// 파일을 내려받지 않고 Web Audio로 그린다. 컨텍스트는 교사의 클릭(대회 시작,
// 결과 발표, 결과 보기)에서 만들어 두고, 시간이 다 되어 자동 발표할 때도 쓴다.

type Stop = () => void;

export interface WisStockContestSound {
  /** Create or resume the context inside a click handler. */
  prime: () => void;
  /** Starts the roll; the returned function ends it at once. */
  drumroll: () => Stop;
  /** Cymbal crash and a rising three-note fanfare. */
  fanfare: () => void;
  close: () => void;
}

export function createWisStockContestSound(): WisStockContestSound {
  let context: AudioContext | null = null;
  let noise: AudioBuffer | null = null;
  const nodes = new Set<AudioScheduledSourceNode>();

  const audio = () => {
    if (typeof window.AudioContext === "undefined") return null;
    try {
      context ??= new AudioContext();
    } catch {
      return null;
    }
    if (context.state === "suspended") void context.resume().catch(() => {});
    return context;
  };
  const noiseBuffer = (ctx: AudioContext) => {
    if (noise) return noise;
    noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 2), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return noise;
  };
  const track = (node: AudioScheduledSourceNode, ...chain: AudioNode[]) => {
    nodes.add(node);
    node.onended = () => {
      nodes.delete(node);
      node.disconnect();
      for (const item of chain) item.disconnect();
    };
  };

  const snare = (ctx: AudioContext, at: number, level: number) => {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx);
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 1900;
    band.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + 0.11);
    source.connect(band).connect(gain).connect(ctx.destination);
    source.start(at, Math.random() * 1.5, 0.13);
    track(source, band, gain);
    // A short drum body under every second stroke: "두구 두구".
    const body = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = "sine";
    body.frequency.setValueAtTime(210, at);
    body.frequency.exponentialRampToValueAtTime(120, at + 0.09);
    bodyGain.gain.setValueAtTime(level * 0.9, at);
    bodyGain.gain.exponentialRampToValueAtTime(0.0008, at + 0.1);
    body.connect(bodyGain).connect(ctx.destination);
    body.start(at);
    body.stop(at + 0.11);
    track(body, bodyGain);
  };

  return {
    prime: () => void audio(),
    drumroll: () => {
      const ctx = audio();
      if (!ctx) return () => {};
      const begin = ctx.currentTime + 0.05;
      let next = begin;
      let stroke = 0;
      let stopped = false;
      // Schedule a little ahead so a busy main thread does not stutter the roll.
      const schedule = () => {
        while (!stopped && next < ctx.currentTime + 0.2) {
          const elapsed = next - begin;
          const rate = Math.min(24, 8 + elapsed * 5.5);
          const swell = Math.min(1, 0.45 + elapsed * 0.2);
          snare(ctx, next, (stroke % 2 ? 0.09 : 0.14) * swell);
          stroke++;
          next += 1 / rate;
        }
      };
      schedule();
      const timer = window.setInterval(schedule, 50);
      return () => {
        stopped = true;
        window.clearInterval(timer);
      };
    },
    fanfare: () => {
      const ctx = audio();
      if (!ctx) return;
      const at = ctx.currentTime + 0.02;
      const crash = ctx.createBufferSource();
      crash.buffer = noiseBuffer(ctx);
      const high = ctx.createBiquadFilter();
      high.type = "highpass";
      high.frequency.value = 4200;
      const crashGain = ctx.createGain();
      crashGain.gain.setValueAtTime(0.16, at);
      crashGain.gain.exponentialRampToValueAtTime(0.0008, at + 1.8);
      crash.connect(high).connect(crashGain).connect(ctx.destination);
      crash.start(at, 0, 1.9);
      track(crash, high, crashGain);
      // C5 → E5 → G5 → C6, brass-like through a soft low-pass.
      const notes: Array<[number, number, number]> = [
        [0.05, 523.25, 0.16],
        [0.21, 659.25, 0.16],
        [0.37, 783.99, 0.16],
        [0.53, 1046.5, 0.9],
      ];
      for (const [offset, frequency, length] of notes) {
        const start = at + offset;
        const tone = ctx.createOscillator();
        const soft = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        tone.type = "sawtooth";
        tone.frequency.value = frequency;
        soft.type = "lowpass";
        soft.frequency.value = 2600;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.055, start + 0.03);
        gain.gain.setValueAtTime(0.055, start + length * 0.7);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + length);
        tone.connect(soft).connect(gain).connect(ctx.destination);
        tone.start(start);
        tone.stop(start + length + 0.02);
        track(tone, soft, gain);
      }
    },
    close: () => {
      for (const node of nodes) {
        try {
          node.stop();
        } catch {
          /* Already ended. */
        }
      }
      nodes.clear();
      void context?.close().catch(() => {});
      context = null;
      noise = null;
    },
  };
}
