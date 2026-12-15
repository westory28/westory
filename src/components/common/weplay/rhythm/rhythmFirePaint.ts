/**
 * Every flame of the fever, painted once onto canvases while the song counts in.
 * A tier that ignites mid-song then only shows surfaces that already exist, so
 * the strike that reaches it costs the page no more than any other strike.
 */

export const FIRE_TIERS = [1, 2, 3, 4] as const;
export type FireTier = (typeof FIRE_TIERS)[number];

interface FirePalette {
  hot: string;
  core: string;
  mid: string;
  edge: string;
  glow: string;
  /** How far up a flame its core reaches. */
  coreStop: number;
  scale: number;
}
// The same colors as --rh-fire-* for each [data-fever] in rhythm.css, which
// tints the lane, the notes and the combo.
const PALETTES: Record<FireTier, FirePalette> = {
  1: {
    hot: "#fffbe8",
    core: "#fde68a",
    mid: "#facc15",
    edge: "#f59e0b",
    glow: "#fbbf2466",
    coreStop: 0.08,
    scale: 0.7,
  },
  2: {
    hot: "#fff4cc",
    core: "#fcd34d",
    mid: "#fb923c",
    edge: "#ea580c",
    glow: "#fb923c88",
    coreStop: 0.08,
    scale: 0.85,
  },
  3: {
    hot: "#fff1c2",
    core: "#fbbf24",
    mid: "#f97316",
    edge: "#dc2626",
    glow: "#ef4444a0",
    coreStop: 0.08,
    scale: 1,
  },
  4: {
    hot: "#ffffff",
    core: "#bfe8ff",
    mid: "#fde047",
    edge: "#f97316",
    glow: "#facc15b8",
    coreStop: 0.24,
    scale: 1.18,
  },
};

type FlameSpot = {
  tier: number;
  /** Base point: share of the drum square, or of the lane's width. */
  x: number;
  y: number;
  lean: number;
  size: number;
};
type Pose = "a" | "b";
// Each fire has two slightly different poses that cross-fade.
const POSE_B_SIZE = [1.14, 0.84, 1.1, 0.88, 1.12, 0.86, 1.06, 0.9];
const POSE_B_LEAN = [6, -5, 4, -6, 5, -4, 6, -5];

// Flames rise from just inside the drum outline (drum-normalized, like the hit
// spots), so the drum itself hides every base. Higher tiers light more of them.
// The drum top nearly touches the lane, so flames there stay short enough to
// end below it; the open sides take the tall ones.
const DRUM_FLAMES: FlameSpot[] = (
  [
    [-40, 1, 0.85],
    [40, 1, 0.85],
    [-62, 1, 1.15],
    [62, 1, 1.15],
    [-84, 2, 1.1],
    [84, 2, 1.1],
    [-18, 3, 0.5],
    [18, 3, 0.5],
  ] as const
).map(([angle, tier, size]) => {
  const radians = (angle * Math.PI) / 180;
  return {
    tier,
    x: 0.5 + 0.46 * Math.sin(radians),
    y: 0.5 - 0.46 * Math.cos(radians),
    lean: Math.round(angle * 0.6),
    size,
  };
});
// The lane rushes left, so its flames lean back to the right.
const BELT_FLAMES: FlameSpot[] = (
  [
    [0.18, 1],
    [0.5, 1],
    [0.82, 1],
    [0.34, 2],
    [0.66, 2],
  ] as const
).map(([x, tier]) => ({ tier, x, y: 0, lean: 14, size: 1 }));

// One flame in a 50 by 80 box, its base at the bottom middle.
const FLAME_PATH =
  "M25 80C10 80 2 70 3 57C4 46 11 41 13 31C14 24 12 17 9 10C17 15 22 22 23 30C25 21 26 12 24 0C33 10 40 22 41 34C44 31 45 27 45 22C50 34 49 48 47 58C45 72 38 80 25 80Z";
const clear = (color: string) => `${color.slice(0, 7)}00`;

function drawFlame(
  context: CanvasRenderingContext2D,
  palette: FirePalette,
  x: number,
  y: number,
  width: number,
  lean: number,
) {
  context.save();
  context.translate(x, y);
  context.rotate((lean * Math.PI) / 180);
  context.scale(width / 50, width / 50);
  context.translate(-25, -80);
  context.clip(new Path2D(FLAME_PATH));
  const body = context.createLinearGradient(0, 80, 0, 0);
  body.addColorStop(palette.coreStop, palette.core);
  body.addColorStop(0.42, palette.mid);
  body.addColorStop(0.72, palette.edge);
  body.addColorStop(1, clear(palette.edge));
  context.fillStyle = body;
  context.fillRect(0, 0, 50, 80);
  context.translate(25, 54.4);
  context.scale(18, 20.8);
  context.fillStyle = radial(context, 1, [
    [0.25, palette.hot],
    [1, clear(palette.hot)],
  ]);
  context.fillRect(-1, -1, 2, 2);
  context.restore();
}

function radial(
  context: CanvasRenderingContext2D,
  radius: number,
  stops: readonly (readonly [number, string])[],
) {
  const gradient = context.createRadialGradient(0, 0, 0, 0, 0, radius);
  for (const [at, color] of stops) gradient.addColorStop(at, color);
  return gradient;
}

/** Sizes a canvas for `width` by `height` CSS pixels and clears it. */
function surface(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  resolution = 1,
) {
  canvas.width = Math.max(1, Math.round(width * resolution));
  canvas.height = Math.max(1, Math.round(height * resolution));
  const context = canvas.getContext("2d");
  context?.scale(canvas.width / width, canvas.height / height);
  return context;
}

// The part of the drum square its fire can show in: the flames and the flare
// reach past the outline, and the zone cuts the drum off below its top 36%.
export const DRUM_FIRE_BOX = {
  left: -0.14,
  top: -0.1,
  right: 1.14,
  bottom: 0.42,
};
export function paintDrumFire(
  canvas: HTMLCanvasElement,
  tier: FireTier,
  layer: "glow" | "flare" | Pose,
  drum: number,
) {
  const box = DRUM_FIRE_BOX;
  const palette = PALETTES[tier];
  // Soft light needs no more than half the pixels.
  const soft = layer === "glow" || layer === "flare";
  const context = surface(
    canvas,
    (box.right - box.left) * drum,
    (box.bottom - box.top) * drum,
    soft ? 0.5 : 1,
  );
  if (!context) return;
  context.translate(-box.left * drum, -box.top * drum);
  if (soft) {
    context.translate(drum / 2, drum / 2);
    // Wider than tall: the glow spreads over the open sides and has faded out
    // before the lane above. The flare is a ring of fire around the drum.
    if (layer === "glow") context.scale(0.61 * drum, 0.52 * drum);
    else context.scale(0.59 * drum, 0.59 * drum);
    context.fillStyle = radial(
      context,
      1,
      layer === "glow"
        ? [
            [0.76, palette.glow],
            [1, clear(palette.glow)],
          ]
        : [
            [0.45, palette.hot],
            [0.72, palette.mid],
            [1, clear(palette.mid)],
          ],
    );
    context.fillRect(-1, -1, 2, 2);
    return;
  }
  drawFlames(context, DRUM_FLAMES, tier, layer, drum, drum, 0.09 * drum);
}

function drawFlames(
  context: CanvasRenderingContext2D,
  spots: readonly FlameSpot[],
  tier: FireTier,
  pose: Pose,
  width: number,
  height: number,
  flame: number,
) {
  const palette = PALETTES[tier];
  spots.forEach((spot, index) => {
    if (spot.tier > tier) return;
    const size = spot.size * (pose === "b" ? POSE_B_SIZE[index] : 1);
    const lean = spot.lean + (pose === "b" ? POSE_B_LEAN[index] : 0);
    drawFlame(
      context,
      palette,
      spot.x * width,
      spot.y * height,
      flame * size * palette.scale,
      lean,
    );
  });
}

/** The burning outline on the drum itself. */
export const RIM_FIRE_HEIGHT = 0.42;
export function paintRimFire(
  canvas: HTMLCanvasElement,
  tier: FireTier,
  drum: number,
) {
  const palette = PALETTES[tier];
  const context = surface(canvas, drum, RIM_FIRE_HEIGHT * drum);
  if (!context) return;
  context.translate(drum / 2, drum / 2);
  context.scale(drum / 2, drum / 2);
  context.fillStyle = radial(context, 1, [
    [0.89, clear(palette.mid)],
    [0.93, palette.mid],
    [0.96, palette.hot],
    [0.985, palette.edge],
    [1, clear(palette.edge)],
  ]);
  context.fillRect(-1, -1, 2, 2);
}

/** Pixels around the lane that its flames and light reach into. */
export const BELT_FIRE_EDGE = { side: 40, top: 84, bottom: 40 };
export function paintBeltFire(
  canvas: HTMLCanvasElement,
  tier: FireTier,
  layer: "glow" | "flare" | Pose,
  width: number,
  height: number,
  flame: number,
) {
  const palette = PALETTES[tier];
  const edge = BELT_FIRE_EDGE;
  const soft = layer === "glow" || layer === "flare";
  const resolution = soft ? 0.5 : 1;
  const context = surface(
    canvas,
    width + edge.side * 2,
    height + edge.top + edge.bottom,
    resolution,
  );
  if (!context) return;
  context.translate(edge.side, edge.top);
  if (!soft) {
    context.translate(0, 12);
    drawFlames(context, BELT_FLAMES, tier, layer, width, 0, flame);
    return;
  }
  const bar = (spread: number, offsetX = 0) => {
    const left = offsetX - spread;
    const right = offsetX + width + spread;
    const bottom = height + spread;
    const radius = Math.min(48 + spread, (height + spread * 2) / 2);
    context.beginPath();
    context.moveTo(left + radius, -spread);
    context.arcTo(right, -spread, right, bottom, radius);
    context.arcTo(right, bottom, left, bottom, radius);
    context.arcTo(left, bottom, left, -spread, radius);
    context.arcTo(left, -spread, right, -spread, radius);
    context.closePath();
    context.fill();
  };
  // A blurred bar is the shadow of one drawn outside the canvas. Shadow sizes
  // ignore the canvas scale, so they are given in its own pixels.
  const light = (color: string, blur: number, spread: number, y = 0) => {
    const away = width + 400;
    context.save();
    context.shadowColor = color;
    context.shadowBlur = blur * resolution;
    context.shadowOffsetX = away * resolution;
    context.shadowOffsetY = y * resolution;
    context.fillStyle = "#000";
    bar(spread, -away);
    context.restore();
  };
  if (layer === "glow") {
    light(palette.mid, 20, -2, -9);
    light(palette.glow, 16, 5);
  } else {
    light(palette.mid, 26, 10);
    context.fillStyle = palette.hot;
    bar(4);
  }
  context.fillStyle = palette.mid;
  bar(0);
}

/** One flame that stretches behind the combo number. */
export function paintComboFire(canvas: HTMLCanvasElement, tier: FireTier) {
  const context = surface(canvas, 50, 80, 1.5);
  if (context) drawFlame(context, PALETTES[tier], 25, 80, 50, 0);
}
