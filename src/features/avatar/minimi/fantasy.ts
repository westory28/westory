/** Original Westory fantasy outfits, fitted to the shared minimi rig. */
import type { PixelPen } from "./details";
import type { PixelPalette, TopCut } from "./wardrobe";
import { paintRows } from "./pixelRows";
import { limbFrame, shiftPoint, upperArmPoint, type MinimiArm } from "./rig";
type Point = readonly [number, number];
const INK = "#262331";
const GOLD = ["#fbe39a", "#efc455", "#b58a30"];
const BLUE = ["#6f92ea", "#2f56b8", "#22408c"];
const SILVER = ["#ffffff", "#e3e8f2", "#a9b3c6"];
const WHITE = ["#fffafc", "#efdce5"];
const BLOSSOM = ["#fff4f8", "#e0679a"];

export const FANTASY_ACCESSORIES = ["mm-starlight-tiara", "mm-cat-ear-band"];
export const isFantasyCut = (cut: TopCut) => cut.startsWith("fantasy-");

const toward = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];
function cuffBand(
  p: PixelPen,
  e: Point,
  w: Point,
  back: number,
  half: number,
  color: string,
  size = 2,
) {
  const length = Math.hypot(w[0] - e[0], w[1] - e[1]) || 1;
  const centre = toward(w, e, back / length);
  const { across } = limbFrame(e, w);
  p.line(
    shiftPoint(centre, across, -half),
    shiftPoint(centre, across, half),
    color,
    size,
  );
}
/** A filled shape outlined on every edge but the closing one (last to first). */
function openOutline(p: PixelPen, points: readonly Point[], fill: string) {
  p.poly(points, fill);
  for (let i = 0; i + 1 < points.length; i++)
    p.line(points[i], points[i + 1], INK);
}
/** Scalloped hem row: two-pixel bumps between one-pixel notches. */
function scallops(
  p: PixelPen,
  left: number,
  right: number,
  y: number,
  fill: string,
) {
  for (let x = left; x <= right; x += 3) {
    p.rect(x, y, 1, 1, INK);
    const width = Math.min(2, right - x);
    if (width > 0) {
      p.rect(x + 1, y, width, 1, fill);
      p.rect(x + 1, y + 1, width, 1, INK);
    }
  }
}
/** A small five-point star, five pixels wide and four tall. */
function star(p: PixelPen, x: number, y: number, color = GOLD[0]) {
  paintRows(p, x - 2, y - 1, ["..s..", "sssss", ".sss.", ".s.s."], {
    s: color,
  });
}
/** A five-petal cherry blossom with a gold centre, five pixels across. */
function sakura(p: PixelPen, x: number, y: number) {
  paintRows(p, x - 2, y - 2, [".lpl.", "lpppl", "ppcpp", ".ppp.", ".l.l."], {
    p: BLOSSOM[0],
    l: BLOSSOM[1],
    c: GOLD[1],
  });
}

export function drawFantasySleeve(
  p: PixelPen,
  cut: TopCut,
  arm: MinimiArm,
  f: PixelPalette,
) {
  if (!isFantasyCut(cut)) return;
  const { shoulder: s, elbow: e, wrist: w } = arm;
  if (cut === "fantasy-mage") {
    // A bell sleeve widens toward a gold cuff.
    p.line(toward(e, w, 0.35), w, INK, 11);
    p.line(s, e, f[1], 7);
    p.line(toward(e, w, 0.35), w, f[1], 9);
    cuffBand(p, e, w, 1, 4, GOLD[1]);
    const [x, y] = toward(s, e, 0.6);
    p.rect(Math.round(x), Math.round(y), 1, 1, GOLD[0]);
  } else if (cut === "fantasy-knight") {
    cuffBand(p, e, w, 2, 3, BLUE[1], 3);
    cuffBand(p, e, w, 3, 3, GOLD[1], 1);
  } else {
    // White frilled cuffs on the pink stage jacket.
    cuffBand(p, e, w, 2, 3, WHITE[0], 3);
    cuffBand(p, e, w, 0, 4, WHITE[1], 1);
  }
}

export function drawFantasyTop(
  p: PixelPen,
  cut: TopCut,
  f: PixelPalette,
  arms: readonly [MinimiArm, MinimiArm],
) {
  if (!isFantasyCut(cut)) return false;
  if (cut === "fantasy-mage") {
    // The robe continues the torso without a seam at the waist.
    openOutline(
      p,
      [
        [30, 66],
        [28, 79],
        [25, 92],
        [55, 92],
        [52, 79],
        [50, 66],
      ],
      f[1],
    );
    p.poly(
      [
        [31, 70],
        [36, 71],
        [34, 90],
        [28, 90],
      ],
      f[0],
    );
    p.poly(
      [
        [45, 70],
        [49, 72],
        [52, 90],
        [46, 90],
      ],
      f[2],
    );
    p.line([39, 60], [39, 90], GOLD[1]);
    p.line([41, 60], [41, 90], GOLD[1]);
    p.line([40, 60], [40, 90], f[3]);
    p.line([26, 91], [54, 91], GOLD[1]);
    for (const [x, y] of [
      [33, 81],
      [47, 86],
    ])
      star(p, x, y);
    p.rect(46, 71, 1, 1, GOLD[0]);
    p.rect(34, 70, 1, 1, GOLD[0]);
    // A short, darker cape collar rests on both upper arms.
    const [left, right] = arms.map((arm) => ({
      top: upperArmPoint(arm, 0.1, 1),
      hem: upperArmPoint(arm, 0.55, 0),
    }));
    p.poly(
      [
        [34, 50],
        left.top,
        left.hem,
        [34, 61],
        [40, 63],
        [46, 61],
        right.hem,
        right.top,
        [46, 50],
        [40, 53],
      ],
      f[3],
      INK,
    );
    p.line(left.hem, [34, 61], GOLD[1]);
    p.line([34, 61], [40, 63], GOLD[1]);
    p.line([40, 63], [46, 61], GOLD[1]);
    p.line([46, 61], right.hem, GOLD[1]);
    p.rect(35, 57, 1, 1, GOLD[0]);
    p.rect(45, 57, 1, 1, GOLD[0]);
    paintRows(p, 38, 53, ["..s..", ".sss.", "sswss", ".sss.", ".s.s."], {
      s: GOLD[1],
      w: GOLD[0],
    });
  } else if (cut === "fantasy-knight") {
    openOutline(
      p,
      [
        [29, 66],
        [27, 79],
        [25, 90],
        [55, 90],
        [53, 79],
        [51, 66],
      ],
      f[1],
    );
    p.poly(
      [
        [30, 70],
        [35, 70],
        [33, 88],
        [27, 88],
      ],
      f[0],
    );
    p.poly(
      [
        [46, 70],
        [50, 72],
        [53, 88],
        [47, 88],
      ],
      f[2],
    );
    // Royal-blue front panel with gold trim and buttons.
    p.poly(
      [
        [37, 55],
        [43, 55],
        [44, 74],
        [47, 89],
        [33, 89],
        [36, 74],
      ],
      BLUE[1],
      INK,
    );
    p.line([37, 57], [34, 88], GOLD[1]);
    p.line([43, 57], [46, 88], GOLD[1]);
    p.line([39, 75], [38, 88], BLUE[0]);
    for (const y of [59, 63, 67, 71]) {
      p.rect(38, y, 1, 1, GOLD[0]);
      p.rect(42, y, 1, 1, GOLD[0]);
    }
    p.line([26, 89], [54, 89], GOLD[1]);
    // Standing collar.
    p.poly(
      [
        [35, 50],
        [45, 50],
        [46, 53],
        [40, 56],
        [34, 53],
      ],
      BLUE[1],
      INK,
    );
    p.line([36, 52], [44, 52], GOLD[1]);
    // A small blue shoulder plate rests on each upper arm and turns with it.
    for (const arm of arms) {
      const plate = [
        upperArmPoint(arm, -0.12, -1),
        upperArmPoint(arm, -0.1, 3),
        upperArmPoint(arm, 0.2, 4.5),
        upperArmPoint(arm, 0.38, 3),
        upperArmPoint(arm, 0.38, -1),
      ];
      p.poly(plate, BLUE[1], INK);
      p.line(plate[3], plate[4], GOLD[1]);
      p.line(upperArmPoint(arm, 0, 1), upperArmPoint(arm, 0.12, 3), BLUE[0]);
    }
  } else {
    // Short idol jacket: white inner, ruffled collar, frilled hem and a brooch.
    p.poly(
      [
        [37, 54],
        [43, 54],
        [44, 74],
        [36, 74],
      ],
      WHITE[0],
      f[3],
    );
    for (const y of [58, 62, 66]) {
      p.line([38, y], [42, y], WHITE[1]);
      p.rect(40, y + 1, 1, 1, f[2]);
    }
    p.line([37, 55], [36, 73], f[3]);
    p.line([43, 55], [44, 73], f[3]);
    p.poly(
      [
        [33, 50],
        [47, 50],
        [49, 53],
        [44, 56],
        [40, 54],
        [36, 56],
        [31, 53],
      ],
      WHITE[0],
      INK,
    );
    p.line([34, 52], [37, 54], WHITE[1]);
    p.line([46, 52], [43, 54], WHITE[1]);
    p.rect(28, 76, 25, 1, INK);
    p.rect(29, 76, 23, 1, WHITE[0]);
    scallops(p, 28, 52, 77, WHITE[1]);
    sakura(p, 47, 60);
  }
  return true;
}

/** Layered pink frill skirt that matches the stage jacket. */
export function drawFantasyBottom(
  p: PixelPen,
  cut: string,
  detail: string,
  f: PixelPalette,
) {
  if (cut !== "skirt" || detail !== "sakura-frill") return false;
  // Each tier's hem is its row of scallops, not a separate outline.
  openOutline(
    p,
    [
      [25, 86],
      [29, 76],
      [51, 76],
      [55, 86],
    ],
    f[0],
  );
  scallops(p, 25, 55, 86, f[0]);
  p.line([28, 84], [52, 84], WHITE[1]);
  openOutline(
    p,
    [
      [28, 79],
      [31, 70],
      [49, 70],
      [52, 79],
    ],
    f[1],
  );
  scallops(p, 28, 52, 79, f[1]);
  for (const x of [33, 39, 45])
    p.line([x, 72], [x - (x < 40 ? 1 : x > 40 ? -1 : 0), 77], f[2]);
  sakura(p, 34, 83);
  sakura(p, 46, 83);
  return true;
}

/** The gold star on the front of the starlight boots. */
export function drawFantasyShoe(p: PixelPen, cut: string, x: number) {
  if (cut === "starBoot") star(p, x + 7, 99, GOLD[1]);
}

export function drawFantasyAccessory(p: PixelPen, value: string) {
  if (!FANTASY_ACCESSORIES.includes(value)) return false;
  if (value === "mm-starlight-tiara") {
    // A slim silver band on the crown with one star; nothing reaches the face.
    p.poly(
      [
        [29, 16],
        [33, 13],
        [40, 12],
        [47, 13],
        [51, 16],
        [50, 17],
        [47, 15],
        [40, 14],
        [33, 15],
        [30, 17],
      ],
      SILVER[1],
      INK,
    );
    p.line([34, 14], [46, 14], SILVER[0]);
    for (const x of [33, 47]) p.rect(x, 14, 1, 1, "#a8d4ff");
    paintRows(
      p,
      36,
      3,
      [
        "....o....",
        "...oso...",
        ".ooosooo.",
        "osssgsszo",
        ".ossgszo.",
        "..osszo..",
        ".oszozzo.",
        ".ozo.ozo.",
        "..o...o..",
      ],
      { o: INK, s: SILVER[1], z: SILVER[2], g: "#8cc8ff" },
    );
  } else {
    // Black headband over the crown with two small cat ears, pink inside.
    for (const side of [-1, 1]) {
      const x = (value: number) => (side < 0 ? value : 80 - value);
      p.poly(
        [
          [x(24), 15],
          [x(26), 4],
          [x(35), 10],
        ],
        "#2c2a36",
        INK,
      );
      p.poly(
        [
          [x(27), 12],
          [x(27), 8],
          [x(31), 11],
        ],
        "#f2a7be",
      );
    }
    const band: Point[] = [
      [22, 23],
      [24, 16],
      [29, 12],
      [35, 10],
      [45, 10],
      [51, 12],
      [56, 16],
      [58, 23],
    ];
    for (let i = 1; i < band.length; i++)
      p.line(band[i - 1], band[i], "#2c2a36", 2);
    for (let i = 2; i < band.length - 2; i++)
      p.line(band[i - 1], band[i], "#4d4a5c");
  }
  return true;
}
