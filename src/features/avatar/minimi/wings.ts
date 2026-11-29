/**
 * Small wings worn on the back. They are painted behind the body, after the
 * rear hair and before the legs, attached to the torso (rig.body) so they
 * follow every sway and crouch without ever covering the arms, hands or face.
 * Each design is one hand-placed pixel grid for the left wing; the right wing
 * is the same grid through a mirrored pen, so both sides always match.
 */
import type { PixelPen } from "./details";
import { paintRows } from "./pixelRows";

export const WING_ACCESSORIES = [
  "mm-wings-angel",
  "mm-wings-butterfly",
  "mm-wings-crane",
  "mm-wings-bat",
];
export const isMinimiWings = (value: string) =>
  WING_ACCESSORIES.includes(value);

const INK = "#262331";
type WingArt = {
  /** Sprite position of the grid's first column and row (left wing). */
  x: number;
  y: number;
  rows: readonly string[];
  colors: Readonly<Record<string, string>>;
};

/* Grid keys: "." clear, "o" outline; the other letters name the design's colours. */
const WINGS: Readonly<Record<string, WingArt>> = {
  "mm-wings-angel": {
    x: 15,
    y: 44,
    rows: [
      "...oooo...........",
      "..owwwwoo.........",
      ".owwwwwwwo........",
      ".owwwwwwwwo.......",
      "owwwwwwwwwwo......",
      "owwwwwwwwwwwoo....",
      "owwwwwwwwwwwwwooo.",
      "ollllllllllllllllo",
      "owwwswwwswwwswwwwo",
      "owwwswwwswwwswwwwo",
      "owwwswwwswwwswwwwo",
      "owwwswwwswwwswwwwo",
      "olllswwwswwwswwwwo",
      ".oooowwwswwwswwwwo",
      "....owwwswwwswwwwo",
      "....owwwswwwswwwwo",
      "....olllswwwswwwwo",
      ".....oooowwwswwwwo",
      "........owwwswwwwo",
      "........owwwswwwwo",
      "........olllswwwwo",
      ".........oooowwwwo",
      "............owwwwo",
      "............ollllo",
      ".............oooo.",
    ],
    colors: { o: INK, w: "#fbfcff", l: "#dfe6f0", s: "#aab6c8" },
  },
  "mm-wings-crane": {
    x: 15,
    y: 44,
    rows: [
      "...oooo...........",
      "..owwwwoo.........",
      ".owwwwwwwo........",
      ".owwwwwwwwo.......",
      "owwwwwwwwwwo......",
      "owwwwwwwwwwwoo....",
      "owwwwwwwwwwwwwooo.",
      "ollllllllllllllllo",
      "owwwswwwswwwswwwwo",
      "owwwswwwswwwswwwwo",
      "okkkgwwwswwwswwwwo",
      "okkkgwwwswwwswwwwo",
      "okkkgwwwswwwswwwwo",
      ".oooowwwswwwswwwwo",
      "....okkkgwwwswwwwo",
      "....okkkgwwwswwwwo",
      "....okkkgwwwswwwwo",
      ".....oooowwwswwwwo",
      "........okkkgwwwwo",
      "........okkkgwwwwo",
      "........okkkgwwwwo",
      ".........ooookkkko",
      "............okkkko",
      "............okkkko",
      ".............oooo.",
    ],
    colors: {
      o: INK,
      w: "#ffffff",
      l: "#dde3ea",
      s: "#b3bcc8",
      k: "#383842",
      g: "#646470",
    },
  },
  "mm-wings-butterfly": {
    x: 15,
    y: 42,
    rows: [
      "...o..............",
      ".oopo.............",
      "oppppo............",
      "opyyyyoo..........",
      "opyyyyppo.........",
      ".oyyyyyppo........",
      ".oppppppppoo......",
      "..opppppppppo.....",
      "..oppppppppppoo...",
      "...oppppqqqqpppoo.",
      "....orrrrrppqqqqpo",
      ".....opppprrrrrrro",
      "......ooooooooooo.",
      ".....oommmmmmmmmmo",
      "...oommmnnnnnnnmmo",
      "..ommmmmmmmmmmmmmo",
      "..omyyymmmmmmmmmmo",
      "..omyyymmmmmmmmmmo",
      ".ommmmmmmmmmmmmmmo",
      "..ommmmmmmmmmmmmmo",
      "...ommmmmmmmmmttmo",
      "...ommmmmmmmttmoo.",
      "....oottttttmoo...",
      "......ooooooo.....",
    ],
    colors: {
      o: INK,
      p: "#f6c5de",
      q: "#fde8f2",
      r: "#e2a1c6",
      y: "#fff2a8",
      m: "#c4e4f5",
      n: "#e7f5fd",
      t: "#93bfdf",
    },
  },
  "mm-wings-bat": {
    x: 15,
    y: 43,
    rows: [
      "......o...........",
      ".....obo..........",
      ".....obo..........",
      "....obbloo........",
      "...obllblloo......",
      "..oblbllbbllo.....",
      ".oblbbllbbbbloo...",
      "obblblblbbbbbbloo.",
      "oblbblblbbbbbbbbbo",
      ".oooblblbbbbbbbbbo",
      "...oblblbbbbbbbbbo",
      "...oblblbbbbbbbbbo",
      "...olbblbbbbbbbbbo",
      "...olbbblbbbbbbbbo",
      "..oblbbblbbbbbbbbo",
      "..obbbbblbbbbbbbbo",
      "...ooooblbbbbbbbbo",
      "......oblbbbbbbbbo",
      "......oblbbbbbbbbo",
      "......oblbbbbbbbbo",
      "......oblbddddddbo",
      ".......olbbbbbbbbo",
      ".......obbooooooo.",
      "........oo........",
    ],
    colors: { o: INK, b: "#5b3a63", l: "#80608a", d: "#43294b" },
  },
};

/** Paints the left wing with `pens[0]` and its mirror image with `pens[1]`. */
export function drawMinimiWings(pens: readonly PixelPen[], value: string) {
  const art = WINGS[value];
  if (!art) return false;
  for (const pen of pens) paintRows(pen, art.x, art.y, art.rows, art.colors);
  return true;
}
