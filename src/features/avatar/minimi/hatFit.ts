/** Hats are painted larger than they are drawn: they grow up and out from the
 * row where they meet the head, so they sit on the full-size chibi head, and a
 * hat that wraps the head reaches past the widest hair under it. The size
 * depends on the hat alone, so a worn hat matches its thumbnail exactly. */
import type { PixelPen } from "./details";

type Point = readonly [number, number];
type PixelRect = (
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
) => void;
type HatFit = {
  /** Row where the hat meets the head; it grows upward and outward from here. */
  band: number;
  /** The band wraps the head, so it must reach past the hair at its sides. */
  wraps?: boolean;
  /** Rows the whole hat moves down onto the forehead, making room above. */
  drop?: number;
  /** Widening cap for a hat whose height cannot grow, to keep it tall. */
  maxWidth?: number;
};

const GROWTH = 1.15;
const CENTRE = 40;
/** Widest hair beside a hat band (rows 16–30), measured from x = 40: the
 * 애쉬 몽실 and 로열 애쉬 styles. Most styles reach 19. Side tails, twin bunches
 * and braids hang below a hat and are not counted. */
export const WIDEST_HAIR_HALF_WIDTH = 23;
/** The sprite's outer pixels stay empty, also when the head moves 3 columns
 * sideways and 1 row up (verify-minimi-renderer, verify-avatar-rig). */
const TOP = 2,
  LEFT = 4,
  RIGHT = 75;

export const HAT_FIT: Readonly<Record<string, HatFit>> = {
  "mm-cap": { band: 22, wraps: true },
  "mm-hanbok-gat": { band: 25 },
  "mm-hanbok-baekrip": { band: 25 },
  "mm-hanbok-jokduri": { band: 16 },
  "mm-hanbok-satgat": { band: 25 },
  "mm-hanbok-ayam": { band: 21, wraps: true },
  "mm-hanbok-samo": { band: 23 },
  // Drawn as tall as the sprite allows, so it only moves down a row; widening
  // it fully would flatten the tall two-step crown again.
  "mm-hanbok-ikseongwan": { band: 24, wraps: true, maxWidth: 1.1 },
  "mm-hanbok-waryonggwan": { band: 22, wraps: true },
  "mm-hanbok-gache": { band: 24 },
  "mm-hanbok-wide-gat": { band: 21 },
  "mm-hanbok-narrow-gat": { band: 21 },
  "mm-hanbok-tanggeon": { band: 22, wraps: true },
  "mm-hanbok-headcloth": { band: 22, wraps: true },
  "mm-goguryeo-jougwan": { band: 20 },
  "mm-joseon-jeollip": { band: 23 },
  "mm-joseon-chilbo-hwagwan": { band: 14 },
  "mm-xmas-santa-hat": { band: 25, wraps: true },
  "mm-xmas-elf-hat": { band: 22, wraps: true },
  "mm-xmas-tree-hat": { band: 24, wraps: true },
  "mm-xmas-beanie": { band: 24, wraps: true },
};

/** Equal steps on both sides of the centre column keep a hat symmetric. */
const grow = (offset: number, scale: number) =>
  Math.sign(offset) * Math.round(Math.abs(offset) * scale);

/** A pen that paints the hat `value` at its fitted size. `draw` paints the hat
 * with a given pen; a dry run with it measures the hat first. */
export function fitHatPen(
  pen: PixelPen,
  penOver: (rect: PixelRect) => PixelPen,
  value: string,
  draw: (pen: PixelPen) => unknown,
): PixelPen {
  const fit = HAT_FIT[value];
  if (!fit) return pen;
  const { band, drop = 1 } = fit;
  let top = Infinity,
    left = Infinity,
    right = -Infinity,
    bandLeft = 0,
    bandRight = 0;
  draw(
    penOver((x, y, w, h) => {
      top = Math.min(top, y);
      left = Math.min(left, x);
      right = Math.max(right, x + w - 1);
      if (y <= band && y + h > band - 4) {
        bandLeft = Math.max(bandLeft, CENTRE - x);
        bandRight = Math.max(bandRight, x + w - 1 - CENTRE);
      }
    }),
  );
  // Hats are not all symmetric: the shorter side of the band must clear the hair.
  const half = Math.min(bandLeft, bandRight);
  if (!Number.isFinite(top)) return pen;
  // Taller only as far as the top of the sprite allows.
  const sy =
    top < band ? Math.min(GROWTH, (band + drop - TOP) / (band - top)) : GROWTH;
  let sx = sy;
  // One column past the hair; the scaled outline may land a column short.
  if (fit.wraps && half) sx = Math.max(sx, (WIDEST_HAIR_HALF_WIDTH + 1) / half);
  sx = Math.min(
    sx,
    fit.maxWidth ?? Infinity,
    (CENTRE - LEFT) / (CENTRE - left),
    (RIGHT - CENTRE) / (right - CENTRE),
  );
  const px = (x: number) => CENTRE + grow(x - CENTRE, sx);
  const py = (y: number) =>
    y < band ? band + drop - Math.round((band - y) * sy) : y + drop;
  const point = ([x, y]: Point): Point => [px(x), py(y)];
  return {
    rect: (x, y, w, h, color) => {
      const x0 = px(x),
        y0 = py(y);
      pen.rect(x0, y0, px(x + w - 1) - x0 + 1, py(y + h - 1) - y0 + 1, color);
    },
    line: (a, b, color, width) => pen.line(point(a), point(b), color, width),
    poly: (points, color, outline) =>
      pen.poly(points.map(point), color, outline),
  };
}
