/**
 * Animated pixel backdrops drawn behind the avatar on the studio stage.
 * Coordinates are avatar sprite pixels: the avatar's feet rest on row 104,
 * so every scene puts its ground under row 105 and extends to whatever the
 * stage shows on either side. `frame` advances every MINIMI_BACKGROUND_FRAME_MS.
 */
export const MINIMI_BACKGROUND_FRAME_MS = 125;

export type BackgroundBounds = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

type Painter = {
  rect(x: number, y: number, w: number, h: number, color: string): void;
  ellipse(cx: number, cy: number, rx: number, ry: number, color: string): void;
  band(y0: number, y1: number, color: string): void;
  clip(x: number, y: number, w: number, h: number, paint: () => void): void;
  bounds: BackgroundBounds;
};

const mod = (value: number, size: number) => ((value % size) + size) % size;
/** Deterministic 0..1 noise so scenes look the same on every visit. */
const noise = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function painter(
  ctx: CanvasRenderingContext2D,
  bounds: BackgroundBounds,
): Painter {
  let clipBox: [number, number, number, number] | null = null;
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    let x0 = Math.round(x),
      y0 = Math.round(y),
      x1 = x0 + Math.round(w),
      y1 = y0 + Math.round(h);
    if (clipBox) {
      x0 = Math.max(x0, clipBox[0]);
      y0 = Math.max(y0, clipBox[1]);
      x1 = Math.min(x1, clipBox[2]);
      y1 = Math.min(y1, clipBox[3]);
    }
    if (x1 <= x0 || y1 <= y0) return;
    ctx.fillStyle = color;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  };
  return {
    bounds,
    rect,
    ellipse(cx, cy, rx, ry, color) {
      for (let y = Math.ceil(cy - ry); y <= Math.floor(cy + ry); y++) {
        const t = (y - cy) / (ry + 0.35);
        const half = (rx + 0.35) * Math.sqrt(Math.max(0, 1 - t * t));
        const x0 = Math.round(cx - half),
          x1 = Math.round(cx + half);
        if (x1 > x0) rect(x0, y, x1 - x0, 1, color);
      }
    },
    band(y0, y1, color) {
      rect(bounds.left, y0, bounds.right - bounds.left, y1 - y0, color);
    },
    clip(x, y, w, h, paint) {
      const previous = clipBox;
      clipBox = [x, y, x + w, y + h];
      paint();
      clipBox = previous;
    },
  };
}

const sky = (p: Painter, colors: readonly string[], horizon: number) => {
  const { top } = p.bounds;
  const span = Math.max(1, horizon - top);
  colors.forEach((color, i) =>
    p.band(
      top + Math.floor((span * i) / colors.length),
      i === colors.length - 1
        ? horizon
        : top + Math.floor((span * (i + 1)) / colors.length),
      color,
    ),
  );
};

const cloud = (p: Painter, x: number, y: number, w: number) => {
  p.ellipse(x, y, w / 2, 2.4, "#ffffff");
  p.ellipse(x - w / 5, y - 2, w / 4, 2.2, "#ffffff");
  p.ellipse(x + w / 8, y - 2.6, w / 3.4, 2.8, "#ffffff");
  p.rect(x - w / 2 + 2, y + 2, w - 4, 1, "#dfeaf3");
};

/** Clouds drift right and wrap around the visible width. */
const driftingClouds = (
  p: Painter,
  frame: number,
  count: number,
  yRange: [number, number],
  speed = 0.12,
) => {
  const { left, right } = p.bounds;
  const span = right - left + 40;
  for (let i = 0; i < count; i++) {
    const x = left - 20 + mod(noise(i + 3) * span + frame * speed, span);
    const y = yRange[0] + noise(i + 17) * (yRange[1] - yRange[0]);
    cloud(p, x, y, 12 + Math.round(noise(i + 29) * 8));
  }
};

/** Particles fall and sway; each keeps its own column and speed. */
const falling = (
  p: Painter,
  frame: number,
  count: number,
  speed: number,
  draw: (x: number, y: number, i: number) => void,
) => {
  const { left, right, top, bottom } = p.bounds;
  const width = right - left,
    height = bottom - top + 6;
  for (let i = 0; i < count; i++) {
    const fall = speed * (0.6 + noise(i + 7) * 0.8);
    const y = top - 3 + mod(noise(i + 41) * height + frame * fall, height);
    const sway = Math.round(Math.sin(frame / 9 + i) * 1.5);
    const x = left + mod(noise(i + 5) * width + y * 0.15 + sway, width);
    draw(Math.round(x), Math.round(y), i);
  }
};

const tree = (
  p: Painter,
  x: number,
  ground: number,
  height: number,
  leaves: readonly string[],
  trunk = "#7a5236",
) => {
  p.rect(x - 1, ground - height + 6, 3, height - 6, trunk);
  p.rect(x - 3, ground - 4, 2, 1, trunk);
  p.rect(x + 2, ground - 3, 2, 1, trunk);
  const r = Math.max(5, Math.round(height / 2.6));
  const cy = ground - height + 2;
  p.ellipse(x, cy, r, r * 0.8, leaves[0]);
  p.ellipse(x - r * 0.55, cy + 2, r * 0.6, r * 0.55, leaves[0]);
  p.ellipse(x + r * 0.55, cy + 2, r * 0.6, r * 0.55, leaves[1] ?? leaves[0]);
  p.ellipse(x - 1, cy - 2, r * 0.5, r * 0.4, leaves[2] ?? leaves[0]);
};

const repeatAcross = (
  p: Painter,
  every: number,
  offset: number,
  paint: (x: number, i: number) => void,
) => {
  const first = Math.floor((p.bounds.left - offset) / every) - 1;
  const last = Math.ceil((p.bounds.right - offset) / every) + 1;
  for (let i = first; i <= last; i++) paint(offset + i * every, i);
};

const GROUND = 105;

function classroom(p: Painter, frame: number) {
  p.band(p.bounds.top, 86, "#f3ead8");
  p.band(80, 86, "#dcc7a1");
  p.band(80, 81, "#c4a97f");
  p.band(86, p.bounds.bottom, "#c98f5a");
  for (const [y, shift] of [
    [90, 0],
    [95, 7],
    [101, 3],
    [108, 10],
    [116, 5],
  ] as const) {
    p.band(y, y + 1, "#b57b48");
    repeatAcross(p, 22, shift, (x) => p.rect(x, y - 4, 1, 4, "#b57b48"));
  }
  // Windows on both sides with clouds passing by.
  repeatAcross(p, 34, 3, (x) => {
    if (x > -16 && x < 82) return;
    p.rect(x - 1, 22, 24, 40, "#ffffff");
    p.clip(x + 1, 24, 20, 36, () => {
      p.rect(x + 1, 24, 20, 36, "#bfe3f7");
      p.rect(x + 1, 46, 20, 14, "#d5eefb");
      const drift = mod(frame * 0.15 + x, 44) - 12;
      cloud(p, x + drift, 33, 12);
      p.ellipse(x + 6, 58, 7, 4, "#8cc07a");
      p.ellipse(x + 17, 59, 6, 3, "#78b06a");
    });
    p.rect(x + 10, 24, 2, 36, "#ffffff");
    p.rect(x + 1, 41, 20, 1, "#ffffff");
    p.rect(x - 2, 62, 26, 2, "#e2d5bd");
  });
  // Chalkboard with a wooden frame and tray.
  p.rect(6, 24, 68, 42, "#8a5a35");
  p.rect(8, 26, 64, 38, "#2f5d4a");
  p.rect(8, 26, 64, 2, "#284f3f");
  for (const [x, y, w] of [
    [12, 32, 16],
    [12, 38, 22],
    [12, 44, 12],
    [52, 34, 14],
    [54, 40, 10],
  ] as const) {
    for (let i = 0; i < w; i += 3) p.rect(x + i, y, 2, 1, "#cfe0d6");
  }
  p.rect(4, 66, 72, 2, "#a87445");
  p.rect(14, 65, 4, 1, "#ffffff");
  p.rect(20, 65, 3, 1, "#f6dd7a");
  // Clock above the board.
  p.ellipse(13, 15, 4, 4, "#4a4458");
  p.ellipse(13, 15, 3, 3, "#ffffff");
  p.rect(13, 13, 1, 3, "#262331");
  p.rect(13, 15, 2, 1, "#262331");
}

function playground(p: Painter, frame: number) {
  sky(p, ["#8fcdf2", "#a6d8f5", "#bfe3f8", "#d4ecfa"], 74);
  driftingClouds(p, frame, 5, [p.bounds.top + 8, 40]);
  // School building and a tree line on the horizon.
  p.rect(-46, 44, 60, 30, "#f1e3c6");
  p.rect(-48, 40, 64, 4, "#c76a4b");
  for (let x = -42; x < 12; x += 8)
    for (const y of [49, 60]) p.rect(x, y, 5, 6, "#8fc7e6");
  repeatAcross(p, 9, 2, (x, i) =>
    p.ellipse(x, 72, 6, 4 + (i & 1), i % 3 ? "#5fae6a" : "#4f9d5c"),
  );
  p.band(74, p.bounds.bottom, "#e2c48f");
  repeatAcross(p, 7, 1, (x, i) =>
    p.rect(x, 80 + ((i * 5) % 30), 1, 1, "#cfae76"),
  );
  p.band(88, 89, "#f7f1e3");
  p.band(112, 113, "#f7f1e3");
  // Soccer goal on the right.
  p.clip(66, 66, 34, 24, () => {
    for (let x = 68; x < 98; x += 3) p.rect(x, 68, 1, 20, "#d9e2ea");
    for (let y = 70; y < 88; y += 3) p.rect(68, y, 30, 1, "#d9e2ea");
  });
  p.rect(66, 66, 2, 23, "#ffffff");
  p.rect(98, 66, 2, 23, "#ffffff");
  p.rect(66, 66, 34, 2, "#ffffff");
  // Flagpole with a pennant flapping in the wind.
  p.rect(-6, 28, 2, 62, "#9aa3ad");
  p.rect(-7, 26, 4, 2, "#f6cf66");
  const flap = Math.floor(frame / 3) % 2;
  for (let i = 0; i < 12; i++) {
    const h = Math.max(1, 9 - Math.floor(i * 0.7));
    const y = 29 + Math.floor((9 - h) / 2) + (flap && i > 3 && i < 9 ? 1 : 0);
    p.rect(-4 + i, y, 1, h, i < 4 ? "#2f6fd1" : "#3d86e8");
  }
}

function snowyDay(p: Painter, frame: number) {
  sky(p, ["#8396bd", "#93a6c9", "#a5b5d4", "#b8c6df"], 84);
  // Tiled roofs of a hanok alley, each capped with snow.
  repeatAcross(p, 38, 10, (x, i) => {
    const y = 62 + (i & 1) * 4;
    p.rect(x - 12, y + 6, 24, 84 - y - 6, "#e6dccb");
    p.rect(x - 12, y + 12, 24, 1, "#cbbfa9");
    p.rect(x - 4, y + 13, 7, 84 - y - 13, "#8a6a4d");
    p.rect(x - 16, y, 32, 6, "#4a4f63");
    p.rect(x - 18, y - 1, 3, 2, "#4a4f63");
    p.rect(x + 15, y - 1, 3, 2, "#4a4f63");
    p.rect(x - 15, y - 2, 30, 3, "#f8fbff");
    p.rect(x - 18, y - 2, 3, 1, "#f8fbff");
    p.rect(x + 15, y - 2, 3, 1, "#f8fbff");
  });
  p.band(84, p.bounds.bottom, "#f4f7fb");
  repeatAcross(p, 13, 4, (x, i) =>
    p.ellipse(x, 86 + (i % 3) * 9, 5, 1, "#dbe4f1"),
  );
  // Snowman on the right.
  p.ellipse(80, 98, 7, 6, "#c9d4e6");
  p.ellipse(80, 97, 6.4, 5.6, "#ffffff");
  p.ellipse(80, 87, 5, 4.4, "#c9d4e6");
  p.ellipse(80, 86.6, 4.4, 4, "#ffffff");
  p.rect(76, 80, 9, 2, "#2c2a36");
  p.rect(77, 77, 7, 3, "#2c2a36");
  p.rect(78, 85, 1, 1, "#262331");
  p.rect(82, 85, 1, 1, "#262331");
  p.rect(80, 87, 3, 1, "#ef8a3a");
  p.rect(76, 90, 9, 2, "#d4505c");
  p.rect(80, 95, 1, 1, "#262331");
  p.rect(80, 99, 1, 1, "#262331");
  p.rect(70, 91, 4, 1, "#7a5236");
  p.rect(87, 90, 4, 1, "#7a5236");
  falling(p, frame, 60, 0.7, (x, y, i) => {
    p.rect(x, y, 1, 1, "#ffffff");
    if (i % 4 === 0) p.rect(x - 1, y + 1, 3, 1, "#ffffff");
  });
}

function autumnPark(p: Painter, frame: number) {
  sky(p, ["#a9d6f0", "#bde0f3", "#d2e9f5"], 80);
  driftingClouds(p, frame, 3, [p.bounds.top + 8, 30], 0.08);
  const leaves = [
    ["#d9533c", "#c2412f", "#ec7a52"],
    ["#ef8f3a", "#d9752a", "#f6b45c"],
    ["#f2c14e", "#dba63a", "#f8d977"],
  ];
  repeatAcross(p, 24, 0, (x, i) =>
    tree(p, x, 84, 34 + (mod(i, 3) - 1) * 4, leaves[mod(i, 3)]),
  );
  p.band(82, p.bounds.bottom, "#9cb25a");
  p.band(82, 83, "#8aa04c");
  p.band(92, p.bounds.bottom, "#d8b98a");
  p.band(92, 93, "#c4a372");
  repeatAcross(p, 6, 2, (x, i) =>
    p.rect(x, 85 + (i % 3) * 2, 2, 1, leaves[mod(i, 3)][0]),
  );
  // Park bench on the right.
  p.rect(66, 84, 26, 2, "#a8673b");
  p.rect(66, 80, 26, 2, "#a8673b");
  p.rect(66, 88, 26, 2, "#8f5530");
  p.rect(68, 90, 2, 6, "#3d3a46");
  p.rect(88, 90, 2, 6, "#3d3a46");
  falling(p, frame, 22, 0.45, (x, y, i) => {
    const color = leaves[i % 3][i % 2 ? 0 : 2];
    const turn = Math.floor(frame / 4 + i) % 2;
    p.rect(x, y, turn ? 2 : 1, turn ? 1 : 2, color);
  });
}

function blossomPath(p: Painter, frame: number) {
  sky(p, ["#c7e6f7", "#d7ecf6", "#ecebf2", "#f7e6ee"], 80);
  driftingClouds(p, frame, 3, [p.bounds.top + 8, 30], 0.08);
  const pink = ["#f6b7c9", "#ef9fb8", "#fbd3e0"];
  repeatAcross(p, 26, 6, (x, i) =>
    tree(p, x, 84, 36 + (mod(i, 2) ? 4 : 0), pink, "#6b4a4a"),
  );
  p.band(82, p.bounds.bottom, "#a9cf7a");
  p.band(82, 83, "#93bb66");
  p.band(92, p.bounds.bottom, "#efe2cf");
  p.band(92, 93, "#dccbb2");
  repeatAcross(p, 5, 1, (x, i) =>
    p.rect(x, 94 + (i % 5) * 4, 1, 1, i % 2 ? "#f6b7c9" : "#fbd3e0"),
  );
  falling(p, frame, 34, 0.4, (x, y, i) => {
    p.rect(x, y, 1, 1, pink[i % 3]);
    if (i % 3 === 0) p.rect(x + 1, y, 1, 1, pink[(i + 1) % 3]);
  });
}

function starryNight(p: Painter, frame: number) {
  sky(p, ["#141a3a", "#18204a", "#1f2a5c", "#28346c", "#33407c"], 86);
  const { left, right, top } = p.bounds;
  const width = right - left;
  for (let i = 0; i < 46; i++) {
    const x = left + Math.floor(noise(i + 101) * width);
    const y = top + Math.floor(noise(i + 211) * (80 - top));
    const lit = (frame + i * 5) % 20;
    if (lit < 3) {
      p.rect(x - 1, y, 3, 1, "#fff6c8");
      p.rect(x, y - 1, 1, 3, "#fff6c8");
    } else p.rect(x, y, 1, 1, lit < 12 ? "#f2f0ff" : "#9fa8d8");
  }
  // Full moon with soft craters.
  p.ellipse(right - 18, top + 16, 7, 7, "#fff3c4");
  p.ellipse(right - 20, top + 14, 1.6, 1.4, "#f0dd9a");
  p.ellipse(right - 15, top + 19, 1.2, 1, "#f0dd9a");
  // A shooting star crosses every few seconds.
  const t = frame % 64;
  if (t < 10) {
    const x = left + 20 + t * 4,
      y = top + 6 + t * 2;
    for (let k = 0; k < 6; k++)
      p.rect(x - k * 2, y - k, 2, 1, k < 2 ? "#ffffff" : "#b9c3f0");
  }
  repeatAcross(p, 30, 8, (x, i) =>
    p.ellipse(x, 86, 18, 6 + (i & 1) * 2, "#1c2748"),
  );
  p.band(86, p.bounds.bottom, "#23365a");
  p.band(86, 87, "#2e4670");
  repeatAcross(p, 11, 3, (x, i) =>
    p.rect(x, 90 + (i % 4) * 5, 2, 1, "#2e4670"),
  );
}

function palaceYard(p: Painter, frame: number) {
  sky(p, ["#9fd3f2", "#b3dcf5", "#c9e6f8", "#dcf0fa"], 76);
  driftingClouds(p, frame, 4, [p.bounds.top + 6, 22]);
  const { left, right } = p.bounds;
  const x0 = Math.min(left, -40),
    x1 = Math.max(right, 120);
  // Stone terrace, red columns, painted brackets and a curved tiled roof.
  p.rect(x0, 70, x1 - x0, 8, "#c9c3b5");
  p.rect(x0, 70, x1 - x0, 1, "#ddd8cc");
  p.rect(x0, 77, x1 - x0, 1, "#a9a292");
  p.rect(x0, 42, x1 - x0, 28, "#efe6d2");
  repeatAcross(p, 18, 4, (x) => {
    p.rect(x, 42, 3, 28, "#b8433a");
    p.rect(x + 5, 48, 9, 14, "#c9584a");
    for (let y = 50; y < 60; y += 3) p.rect(x + 6, y, 7, 1, "#e9b04f");
  });
  p.rect(x0, 36, x1 - x0, 6, "#3f8f74");
  repeatAcross(p, 6, 1, (x, i) =>
    p.rect(x, 37, 3, 3, i % 2 ? "#5fb39a" : "#d65b4a"),
  );
  p.rect(x0, 40, x1 - x0, 2, "#2f6f5a");
  p.rect(x0, 26, x1 - x0, 10, "#5a5f6b");
  repeatAcross(p, 4, 0, (x) => p.rect(x, 27, 1, 9, "#4a4f5b"));
  p.rect(x0, 22, x1 - x0, 4, "#454a56");
  p.rect(x0, 34, x1 - x0, 2, "#6b7080");
  // Wind chime under the eave, swaying.
  for (const x of [-14, 92]) {
    const sway = Math.floor(frame / 4) % 2 ? 1 : 0;
    p.rect(x, 42, 1, 4, "#8a6a3a");
    p.rect(x - 1 + sway, 46, 3, 3, "#c9a44c");
    p.rect(x - 1 + sway * 2, 50, 3, 2, "#3f8f74");
  }
  // Courtyard paved with uneven stone slabs (박석).
  p.band(78, p.bounds.bottom, "#d3ccbc");
  for (let row = 0; row * 6 + 78 < p.bounds.bottom; row++) {
    const y = 78 + row * 6;
    p.band(y, y + 1, "#b8b09f");
    repeatAcross(p, 11, (row * 5) % 11, (x, i) =>
      p.rect(x + (i % 3), y + 1, 1, 5, "#b8b09f"),
    );
  }
}

/** A lit string of bulbs sagging between two points; bulbs take turns. */
const BULBS = ["#ff5d55", "#ffd45c", "#5ad08a", "#6bb8ff", "#ff9fd0"];
const bulbString = (
  p: Painter,
  frame: number,
  x0: number,
  x1: number,
  y: number,
  sag: number,
  every = 5,
) => {
  for (let x = x0; x <= x1; x++) {
    const t = (x - x0) / Math.max(1, x1 - x0);
    const wire = y + Math.round(4 * sag * t * (1 - t));
    p.rect(x, wire, 1, 1, "#3a4154");
    const i = Math.round((x - x0) / every);
    if ((x - x0) % every) continue;
    const lit = (Math.floor(frame / 4) + i) % 3 !== 0;
    const color = BULBS[mod(i, BULBS.length)];
    p.rect(x, wire + 1, 2, 2, lit ? color : "#7c8092");
    if (lit) p.rect(x, wire + 1, 1, 1, "#fff8e0");
  }
};

const snowflakes = (p: Painter, frame: number, count: number, speed = 0.6) =>
  falling(p, frame, count, speed, (x, y, i) => {
    p.rect(x, y, 1, 1, "#ffffff");
    if (i % 5 === 0) {
      p.rect(x - 1, y, 3, 1, "#ffffff");
      p.rect(x, y - 1, 1, 3, "#ffffff");
    }
  });

/** A snow-topped fir drawn in stacked tiers. */
const firTree = (
  p: Painter,
  x: number,
  ground: number,
  height: number,
  colors: readonly [string, string, string],
  snow = true,
) => {
  p.rect(x - 2, ground - 6, 4, 6, "#6b4630");
  const tiers = Math.max(3, Math.round(height / 13));
  const body = height - 5;
  for (let tier = 0; tier < tiers; tier++) {
    const y1 = ground - 5 - Math.round((body * tier) / tiers) * 0.94;
    const tall = Math.round(body / tiers) + 5;
    const wide = Math.round((height / 2.5) * (1 - tier / (tiers + 0.6)));
    for (let row = 0; row < tall; row++) {
      const half = Math.max(1, Math.round((wide * (row + 1)) / tall));
      const y = y1 - tall + row;
      p.rect(x - half, y, half * 2, 1, colors[1]);
      p.rect(x - half, y, Math.ceil(half * 0.7), 1, colors[0]);
      p.rect(
        x + Math.ceil(half * 0.5),
        y,
        Math.floor(half * 0.5),
        1,
        colors[2],
      );
      if (snow && row >= tall - 2)
        for (let k = -half; k < half; k += 5)
          p.rect(x + k + (row % 2), y, 3, 1, "#f5faff");
    }
  }
};

function christmasTreeSquare(p: Painter, frame: number) {
  sky(p, ["#1b2147", "#232c5a", "#2e3a70", "#3d4c86", "#55659c"], 82);
  const { left, right, top } = p.bounds;
  for (let i = 0; i < 26; i++) {
    const x = left + Math.floor(noise(i + 61) * (right - left));
    const y = top + Math.floor(noise(i + 73) * (48 - top));
    p.rect(x, y, 1, 1, (frame + i * 7) % 18 < 3 ? "#ffffff" : "#b7c2ee");
  }
  // Shops around the square, their windows lit.
  repeatAcross(p, 32, -4, (x, i) => {
    const tall = 30 + mod(i * 7, 3) * 5;
    const wall = ["#8a4f4a", "#6d5a86", "#4f6e8d"][mod(i, 3)];
    const y = 84 - tall;
    p.rect(x, y, 28, tall, wall);
    p.rect(x - 2, y - 3, 32, 4, "#f1f6ff");
    p.rect(x, y + 1, 28, 1, "#c7d3ea");
    for (let row = 0; row < 2; row++)
      for (const dx of [4, 16]) {
        const lit = mod(i * 3 + row + dx, 4) !== 0;
        p.rect(x + dx, y + 6 + row * 11, 8, 7, lit ? "#ffd98a" : "#39405e");
        p.rect(x + dx + 4, y + 6 + row * 11, 1, 7, "#4b3b42");
        p.rect(x + dx, y + 9 + row * 11, 8, 1, "#4b3b42");
      }
  });
  p.band(84, p.bounds.bottom, "#e8effa");
  p.band(84, 85, "#cdd9ec");
  repeatAcross(p, 15, 3, (x, i) =>
    p.ellipse(x, 88 + (i % 3) * 8, 6, 1, "#d3deef"),
  );
  // The great tree behind the avatar with a star, garlands and baubles.
  firTree(p, 40, 92, 88, ["#3f9a5a", "#2c7a48", "#1f5c38"]);
  const trim = [
    [30, 34],
    [47, 41],
    [36, 48],
    [52, 56],
    [26, 57],
    [43, 63],
    [20, 73],
    [58, 73],
    [33, 72],
    [48, 79],
    [15, 84],
    [64, 85],
  ] as const;
  trim.forEach(([x, y], i) => {
    const lit = (Math.floor(frame / 4) + i) % 3 !== 0;
    p.ellipse(x, y, 1.6, 1.6, BULBS[i % BULBS.length]);
    if (lit) p.rect(x - 1, y - 1, 1, 1, "#ffffff");
  });
  const glow = Math.floor(frame / 5) % 2;
  p.rect(39, 0, 2, 9, "#ffe98a");
  p.rect(36, 3, 8, 2, "#ffe98a");
  p.rect(37, 2, 6, 5, "#ffd24a");
  if (glow) {
    p.rect(39, -4, 2, 2, "#fff6c8");
    p.rect(31, 3, 2, 2, "#fff6c8");
    p.rect(47, 3, 2, 2, "#fff6c8");
  }
  // Presents at the foot of the tree.
  for (const [x, w, h, box, ribbon] of [
    [8, 10, 9, "#d2443e", "#ffe08a"],
    [66, 9, 11, "#3f7fc4", "#fff3dd"],
    [76, 11, 7, "#8d5bb5", "#ffd0e4"],
    [-4, 10, 7, "#3f9a55", "#ffe08a"],
  ] as const) {
    p.rect(x, 100 - h, w, h, box);
    p.rect(x + Math.floor(w / 2) - 1, 100 - h, 2, h, ribbon);
    p.rect(x, 100 - Math.ceil(h / 2) - 1, w, 1, ribbon);
    p.rect(x + Math.floor(w / 2) - 3, 98 - h, 2, 2, ribbon);
    p.rect(x + Math.floor(w / 2) + 1, 98 - h, 2, 2, ribbon);
  }
  bulbString(p, frame, left, right, top + 8, 5);
  snowflakes(p, frame, 46);
}

function santaVillage(p: Painter, frame: number) {
  sky(p, ["#10183a", "#17224f", "#203063", "#2d4379", "#42609a"], 84);
  const { left, right, top } = p.bounds;
  for (let i = 0; i < 40; i++) {
    const x = left + Math.floor(noise(i + 301) * (right - left));
    const y = top + Math.floor(noise(i + 317) * (56 - top));
    p.rect(x, y, 1, 1, (frame + i * 5) % 20 < 4 ? "#ffffff" : "#a9b7ea");
  }
  p.ellipse(right - 20, top + 18, 9, 9, "#fff4cf");
  p.ellipse(right - 23, top + 15, 2, 1.6, "#eedfa6");
  p.ellipse(right - 17, top + 21, 1.4, 1.2, "#eedfa6");
  // A sleigh and two reindeer cross in front of the moon.
  const span = right - left + 70;
  const sx = right + 20 - mod(frame * 0.6, span);
  const sy = top + 22 + Math.round(Math.sin(frame / 10) * 2);
  const dark = "#0b1230";
  for (const dx of [0, 9]) {
    p.rect(sx + dx, sy + 2, 6, 2, dark);
    p.rect(sx + dx - 2, sy, 2, 3, dark);
    p.rect(sx + dx - 2, sy - 2, 1, 2, dark);
    p.rect(sx + dx, sy + 4, 1, 2, dark);
    p.rect(sx + dx + 5, sy + 4, 1, 2, dark);
  }
  p.rect(sx - 3, sy + 1, 1, 1, "#ff5d55");
  p.rect(sx + 15, sy + 2, 5, 1, "#5d6a9a");
  p.rect(sx + 20, sy + 1, 11, 4, dark);
  p.rect(sx + 29, sy - 2, 2, 4, dark);
  p.rect(sx + 22, sy - 2, 3, 3, "#c03a38");
  p.rect(sx + 26, sy - 1, 3, 2, "#7a5236");
  p.rect(sx + 19, sy + 6, 13, 1, dark);
  // Snowy hills, then cottages with smoking chimneys.
  repeatAcross(p, 54, 12, (x, i) =>
    p.ellipse(x, 88, 34, 18 + mod(i, 2) * 6, "#6f88bd"),
  );
  repeatAcross(p, 40, -12, (x, i) => {
    const y = 64 + mod(i, 2) * 4;
    p.rect(
      x,
      y + 10,
      26,
      84 - y - 8,
      ["#a2624d", "#8f6a52", "#7d5a74"][mod(i, 3)],
    );
    for (let row = 0; row < 12; row++)
      p.rect(x + 12 - row - 2, y + row - 2, (row + 2) * 2 + 1, 1, "#f2f7ff");
    p.rect(x - 2, y + 10, 30, 1, "#c4d2ea");
    p.rect(x + 18, y - 4, 4, 8, "#7a4b40");
    p.rect(x + 17, y - 5, 6, 2, "#f2f7ff");
    for (let k = 0; k < 4; k++) {
      const rise = mod(frame * 0.25 + k * 5 + i * 3, 20);
      p.ellipse(
        x + 20 + Math.sin((rise + i) / 3) * 2,
        y - 7 - rise,
        1 + rise / 9,
        1 + rise / 12,
        "#8fa2cc",
      );
    }
    const warm = (Math.floor(frame / 6) + i) % 5 ? "#ffd27a" : "#ffbf5a";
    p.rect(x + 4, y + 13, 6, 6, warm);
    p.rect(x + 6, y + 13, 1, 6, "#4b3b42");
    p.rect(x + 4, y + 16, 6, 1, "#4b3b42");
    p.rect(x + 15, y + 12, 6, 84 - y - 10, "#5a3a2c");
    p.ellipse(x + 18, y + 14.5, 1.6, 1.6, "#3f9a55");
    p.rect(x + 18, y + 16, 1, 1, "#e0443e");
  });
  for (const [x, h] of [
    [-6, 34],
    [86, 38],
    [-34, 30],
    [112, 32],
  ] as const)
    firTree(p, x, 92, h, ["#3b7d63", "#2b6350", "#1f4b3e"]);
  p.band(88, p.bounds.bottom, "#eaf1fc");
  p.band(88, 89, "#c9d7ee");
  repeatAcross(p, 17, 5, (x, i) =>
    p.ellipse(x, 93 + (i % 3) * 8, 7, 1, "#d2def1"),
  );
  // Lanterns along the path.
  for (const x of [8, 72]) {
    p.rect(x, 80, 2, 20, "#3a3346");
    p.rect(x - 2, 75, 6, 7, "#3a3346");
    p.rect(x - 1, 76, 4, 5, Math.floor(frame / 5) % 2 ? "#ffe08a" : "#ffd066");
    p.rect(x - 2, 74, 6, 1, "#f2f7ff");
  }
  snowflakes(p, frame, 40, 0.5);
}

function fireplaceRoom(p: Painter, frame: number) {
  p.band(p.bounds.top, 88, "#7a3f3c");
  repeatAcross(p, 10, 0, (x, i) =>
    p.rect(
      x,
      p.bounds.top,
      5,
      88 - p.bounds.top,
      i % 2 ? "#84474a" : "#7f4341",
    ),
  );
  p.band(80, 88, "#5b3428");
  p.band(80, 81, "#8a5740");
  p.band(88, p.bounds.bottom, "#9c6a42");
  for (const y of [93, 99, 106, 114]) p.band(y, y + 1, "#85573a");
  // Snow falls past the windows on both sides.
  repeatAcross(p, 120, -34, (x) => {
    p.rect(x - 2, 22, 26, 36, "#e7d6bd");
    p.clip(x, 24, 22, 32, () => {
      p.rect(x, 24, 22, 32, "#26376b");
      p.rect(x, 48, 22, 8, "#dfe9f8");
      for (let i = 0; i < 12; i++)
        p.rect(
          x + Math.floor(noise(i + 11) * 22),
          24 + mod(noise(i + 23) * 32 + frame * (0.3 + noise(i) * 0.3), 32),
          1,
          1,
          "#ffffff",
        );
    });
    p.rect(x + 10, 24, 2, 32, "#e7d6bd");
    p.rect(x, 39, 22, 2, "#e7d6bd");
    p.rect(x - 4, 58, 30, 3, "#c9b493");
  });
  // Brick hearth.
  p.rect(6, 34, 68, 54, "#a8584a");
  for (let y = 36, row = 0; y < 88; y += 4, row++)
    for (let x = 6 + (row % 2) * 4; x < 74; x += 8) {
      p.rect(x, y, 1, 3, "#8a4238");
      if (x === 6 + (row % 2) * 4) p.rect(6, y + 3, 68, 1, "#8a4238");
    }
  p.rect(2, 29, 76, 5, "#6b4330");
  p.rect(2, 29, 76, 1, "#95644a");
  p.rect(18, 50, 44, 38, "#2a1a1c");
  p.rect(20, 52, 40, 36, "#3a2022");
  p.ellipse(40, 84, 17, 9, "#5c2a22");
  // Logs and a dancing fire.
  p.rect(26, 83, 28, 4, "#6b4630");
  p.rect(30, 80, 20, 3, "#83583c");
  for (let i = 0; i < 9; i++) {
    const x = 28 + i * 3;
    const flick =
      Math.sin(frame * 0.9 + i * 1.7) + Math.sin(frame * 0.5 + i * 2.9);
    const tall = 9 + (4 - Math.abs(i - 4)) * 2.4 + flick * 2.2;
    p.rect(x - 1, 82 - tall, 4, tall, "#f2682c");
    p.rect(x, 82 - tall * 0.7, 2, tall * 0.7, "#ffab3d");
    if (i > 1 && i < 7) p.rect(x, 82 - tall * 0.36, 2, tall * 0.36, "#ffe58a");
  }
  // Stockings under the mantel.
  for (const [x, color] of [
    [10, "#d2352f"],
    [66, "#3f8f4e"],
  ] as const) {
    p.rect(x, 36, 6, 3, "#fffaf2");
    p.rect(x + 1, 39, 5, 8, color);
    p.rect(x - 2, 45, 8, 4, color);
    p.rect(x - 2, 47, 2, 2, "#fffaf2");
  }
  // Garland, candles and a wreath on the mantel.
  repeatAcross(p, 4, 0, (x, i) => {
    if (x < 3 || x > 74) return;
    p.ellipse(x, 30 + (i % 2), 2.4, 1.8, i % 2 ? "#2f7d48" : "#3f9a55");
    const lit = (Math.floor(frame / 4) + i) % 3 !== 0;
    if (i % 2 === 0)
      p.rect(x, 31, 2, 2, lit ? BULBS[mod(i / 2, BULBS.length)] : "#7c8092");
  });
  for (const x of [8, 70]) {
    p.rect(x, 21, 3, 8, "#fff3dd");
    p.rect(x + 1, 18 - (Math.floor(frame / 3) % 2), 1, 3, "#ffcf5c");
  }
  p.ellipse(40, 17, 9, 9, "#2f7d48");
  p.ellipse(40, 17, 7, 7, "#3f9a55");
  p.ellipse(40, 17, 4, 4, "#7f4341");
  for (const [x, y] of [
    [33, 13],
    [46, 12],
    [47, 20],
    [34, 21],
  ])
    p.rect(x, y, 2, 2, "#e0443e");
  p.rect(37, 23, 6, 3, "#d2352f");
  p.rect(39, 25, 2, 4, "#a0222b");
  // A rug under the avatar.
  p.ellipse(40, 106, 44, 8, "#b43c3a");
  p.ellipse(40, 106, 38, 6, "#f0dcc0");
  p.ellipse(40, 106, 33, 5, "#3f8f4e");
}

const SCENES: Readonly<Record<string, (p: Painter, frame: number) => void>> =
  Object.freeze({
    "mm-bg-classroom": classroom,
    "mm-bg-playground": playground,
    "mm-bg-snow": snowyDay,
    "mm-bg-autumn": autumnPark,
    "mm-bg-blossom": blossomPath,
    "mm-bg-starry": starryNight,
    "mm-bg-palace": palaceYard,
    "mm-bg-xmas-tree": christmasTreeSquare,
    "mm-bg-xmas-village": santaVillage,
    "mm-bg-xmas-fireplace": fireplaceRoom,
  });

export const MINIMI_BACKGROUND_VALUES = Object.freeze([
  "mm-none",
  ...Object.keys(SCENES),
]) as readonly string[];

export const hasMinimiBackground = (value: string | undefined) =>
  Boolean(value && SCENES[value]);

/**
 * Paints the scene into `ctx`, whose pixel (0, 0) is sprite pixel
 * (bounds.left, bounds.top). Returns false when there is no backdrop.
 */
export function drawMinimiBackground(
  ctx: CanvasRenderingContext2D,
  value: string | undefined,
  bounds: BackgroundBounds,
  frame = 0,
) {
  const scene = value ? SCENES[value] : undefined;
  if (!scene) return false;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(-bounds.left, -bounds.top);
  ctx.clearRect(
    bounds.left,
    bounds.top,
    bounds.right - bounds.left,
    bounds.bottom - bounds.top,
  );
  scene(painter(ctx, bounds), frame);
  ctx.restore();
  return true;
}

export const MINIMI_BACKGROUND_GROUND = GROUND;

/** Night keeps its depth and a fainter glow; daytime scenes fade further back. */
const SCENE_FOCUS: Readonly<Record<string, { veil: string; glow: string }>> =
  Object.freeze({
    "mm-bg-starry": {
      veil: "rgba(255, 255, 255, 0.05)",
      glow: "rgba(255, 255, 255, 0.05)",
    },
    "mm-bg-xmas-tree": {
      veil: "rgba(255, 255, 255, 0.05)",
      glow: "rgba(255, 255, 255, 0.05)",
    },
    "mm-bg-xmas-village": {
      veil: "rgba(255, 255, 255, 0.05)",
      glow: "rgba(255, 255, 255, 0.05)",
    },
    "mm-bg-xmas-fireplace": {
      veil: "rgba(255, 255, 255, 0.05)",
      glow: "rgba(255, 255, 255, 0.05)",
    },
  });
const DAY_FOCUS = {
  veil: "rgba(255, 255, 255, 0.22)",
  glow: "rgba(255, 255, 255, 0.11)",
};

/**
 * Pushes the scene behind the avatar: a light veil over it, a soft pool of
 * light behind the figure (centred on sprite column 40) and a shadow under
 * its feet. Same coordinates as drawMinimiBackground; call it right after.
 */
export function drawMinimiBackdropFocus(
  ctx: CanvasRenderingContext2D,
  value: string | undefined,
  bounds: BackgroundBounds,
) {
  if (!value || !SCENES[value]) return;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(-bounds.left, -bounds.top);
  const p = painter(ctx, bounds);
  const focus = SCENE_FOCUS[value] ?? DAY_FOCUS;
  p.rect(
    bounds.left,
    bounds.top,
    bounds.right - bounds.left,
    bounds.bottom - bounds.top,
    focus.veil,
  );
  for (const [rx, ry] of [
    [42, 50],
    [34, 43],
    [26, 36],
  ])
    p.ellipse(40, 60, rx, ry, focus.glow);
  p.ellipse(40, GROUND, 16, 2, "rgba(22, 28, 54, 0.3)");
  ctx.restore();
}
