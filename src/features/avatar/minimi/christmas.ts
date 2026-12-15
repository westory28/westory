/** Original Westory Christmas outfits and props, fitted to the shared minimi rig. */
import type { PixelPen } from "./details";
import type { PixelPalette, TopCut } from "./wardrobe";
import { paintRows } from "./pixelRows";
import { limbFrame, shiftPoint, type MinimiArm } from "./rig";

type Point = readonly [number, number];
const INK = "#262331";
const FUR = ["#ffffff", "#f3efe9", "#cfd2dc"] as const;
const GOLD = ["#ffe9a3", "#f0c04e", "#b5822c"] as const;
const RED = ["#f5867c", "#d2352f", "#a0222b", "#6a1522"] as const;
const GREEN = ["#93cf7b", "#3f8f4e", "#2b6b3d", "#1b4729"] as const;
const ICE = ["#ffffff", "#d7ecfb", "#a3cbea", "#6591bd"] as const;
const WOOD = ["#c79a68", "#93643a", "#5f3d27"] as const;

/** Hats and head bands; the hat group is resized by fitHatPen. */
export const CHRISTMAS_ACCESSORIES = [
  "mm-xmas-santa-hat",
  "mm-xmas-elf-hat",
  "mm-xmas-tree-hat",
  "mm-xmas-beanie",
  "mm-xmas-antlers",
  "mm-xmas-red-nose",
  "mm-xmas-star-glasses",
  "mm-xmas-poinsettia",
];
/** Worn on the back, painted behind the body like the wings. */
export const CHRISTMAS_BACK_ACCESSORIES = [
  "mm-xmas-gift-sack",
  "mm-xmas-snow-wings",
];
export const isChristmasBack = (value: string) =>
  CHRISTMAS_BACK_ACCESSORIES.includes(value);
const HAT_HAIR_LINE: Readonly<Record<string, number>> = {
  "mm-xmas-santa-hat": 21,
  "mm-xmas-elf-hat": 21,
  "mm-xmas-tree-hat": 21,
  "mm-xmas-beanie": 21,
};
/** Hair above this row hides inside the hat; 0 when the value is no hat. */
export const christmasHatHairLine = (value: string) =>
  HAT_HAIR_LINE[value] ?? 0;
const isChristmasCut = (cut: TopCut) => cut.startsWith("xmas-");

const toward = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];
/** A band across a limb segment, `back` pixels before its far end. */
function band(
  p: PixelPen,
  from: Point,
  to: Point,
  back: number,
  half: number,
  color: string,
  size = 2,
) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const centre = toward(to, from, back / length);
  const { across } = limbFrame(from, to);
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
/**
 * Hat ornaments grow with the hat, so they are built from overlapping shapes:
 * single columns would leave gaps once scaled.
 */
function pompom(p: PixelPen, x: number, y: number) {
  p.poly(
    [
      [x - 2, y - 4],
      [x + 2, y - 4],
      [x + 4, y - 2],
      [x + 4, y + 2],
      [x + 2, y + 4],
      [x - 2, y + 4],
      [x - 4, y + 2],
      [x - 4, y - 2],
    ],
    FUR[0],
    INK,
  );
  p.rect(x - 2, y + 2, 5, 2, FUR[2]);
  p.rect(x + 2, y - 1, 2, 4, FUR[2]);
}
/** A jingle bell, five pixels across. */
function bell(p: PixelPen, x: number, y: number) {
  p.rect(x - 2, y - 3, 5, 7, INK);
  p.rect(x - 3, y - 2, 7, 5, INK);
  p.rect(x - 2, y - 2, 5, 5, GOLD[1]);
  p.rect(x - 2, y - 2, 3, 2, GOLD[0]);
  p.rect(x - 2, y + 1, 5, 1, "#6f4a1d");
  p.rect(x, y + 2, 1, 1, INK);
}
/** A six-armed snowflake, seven pixels across. */
function snowflake(p: PixelPen, x: number, y: number, color: string = FUR[0]) {
  paintRows(
    p,
    x - 3,
    y - 3,
    [
      "...s...",
      ".s.s.s.",
      "..sss..",
      "sss.sss",
      "..sss..",
      ".s.s.s.",
      "...s...",
    ],
    { s: color },
  );
}
/** A gold star, seven pixels across. */
function star(p: PixelPen, x: number, y: number) {
  paintRows(
    p,
    x - 4,
    y - 4,
    [
      "....o....",
      "...oho...",
      "ooohgoooo",
      "ohggggggo",
      ".oggggdo.",
      ".oggggdo.",
      ".ogdodgo.",
      "oddo.oddo",
      "ooo...ooo",
    ],
    { o: INK, h: GOLD[0], g: GOLD[1], d: GOLD[2] },
  );
}

export function drawChristmasSleeve(
  p: PixelPen,
  cut: TopCut,
  arm: MinimiArm,
  f: PixelPalette,
) {
  if (!isChristmasCut(cut)) return;
  const { shoulder: s, elbow: e, wrist: w } = arm;
  if (cut === "xmas-santa") {
    band(p, e, w, 1, 3, INK, 5);
    band(p, e, w, 1, 3, FUR[0], 3);
    band(p, e, w, 0, 3, FUR[2], 1);
  } else if (cut === "xmas-nordic") {
    band(p, e, w, 1, 3, f[2], 3);
    band(p, e, w, 4, 3, FUR[0], 1);
    band(p, e, w, 6, 2, FUR[0], 1);
    band(p, s, e, 3, 3, FUR[0], 1);
  } else if (cut === "xmas-reindeer") {
    band(p, e, w, 1, 3, f[2], 3);
    band(p, e, w, 0, 3, f[3], 1);
  } else if (cut === "xmas-elf") {
    // A white shirt with candy-red stripes under the green vest.
    p.line(s, e, FUR[0], 7);
    p.line(e, w, FUR[0], 6);
    for (const back of [1, 5]) band(p, s, e, back, 3, RED[1], 2);
    for (const back of [5, 9]) band(p, e, w, back, 3, RED[1], 2);
    band(p, e, w, 1, 3, GREEN[1], 3);
    band(p, e, w, 0, 3, GREEN[2], 1);
  } else {
    // A bell sleeve that ends in white fur.
    p.line(toward(e, w, 0.35), w, INK, 11);
    p.line(s, e, f[1], 7);
    p.line(toward(e, w, 0.35), w, f[1], 9);
    p.line(toward(e, w, 0.5), w, f[0], 3);
    band(p, e, w, 1, 4, FUR[0], 3);
    band(p, e, w, 0, 4, FUR[2], 1);
  }
}

export function drawChristmasTop(p: PixelPen, cut: TopCut, f: PixelPalette) {
  if (!isChristmasCut(cut)) return false;
  if (cut === "xmas-santa") {
    // A red coat over the hips with a fur hem, a black belt and a fur placket.
    openOutline(
      p,
      [
        [30, 66],
        [28, 75],
        [26, 83],
        [54, 83],
        [52, 75],
        [50, 66],
      ],
      f[1],
    );
    p.poly(
      [
        [31, 56],
        [35, 56],
        [34, 81],
        [28, 81],
      ],
      f[0],
    );
    p.poly(
      [
        [46, 58],
        [49, 58],
        [52, 81],
        [47, 81],
      ],
      f[2],
    );
    p.rect(37, 54, 7, 29, INK);
    p.rect(38, 54, 5, 29, FUR[0]);
    p.rect(42, 54, 1, 29, FUR[2]);
    p.poly(
      [
        [25, 82],
        [55, 82],
        [56, 87],
        [24, 87],
      ],
      FUR[0],
      INK,
    );
    p.line([26, 86], [54, 86], FUR[2]);
    for (const x of [29, 35, 41, 47, 52]) p.rect(x, 84, 2, 1, FUR[2]);
    p.rect(28, 68, 25, 5, INK);
    p.rect(29, 69, 23, 1, "#4b4758");
    p.rect(36, 67, 9, 7, INK);
    p.rect(37, 68, 7, 5, GOLD[1]);
    p.rect(37, 68, 7, 1, GOLD[0]);
    p.rect(39, 70, 3, 2, "#3a3644");
    p.poly(
      [
        [33, 50],
        [47, 50],
        [51, 54],
        [45, 58],
        [40, 56],
        [35, 58],
        [29, 54],
      ],
      FUR[0],
      INK,
    );
    p.line([31, 55], [35, 57], FUR[2]);
    p.line([49, 55], [45, 57], FUR[2]);
    for (const [x, y] of [
      [34, 53],
      [38, 52],
      [43, 53],
      [47, 53],
    ])
      p.rect(x, y, 1, 1, FUR[2]);
  } else if (cut === "xmas-nordic") {
    // Knitted snow and trees around the chest, ribs at the neck and the hem.
    for (const y of [56, 70]) p.line([31, y], [49, y], f[0]);
    paintRows(
      p,
      31,
      57,
      ["w...w...w...w...w..", ".w.w.w.w.w.w.w.w.w.", "..w...w...w...w...w"],
      { w: FUR[0] },
    );
    snowflake(p, 34, 65);
    snowflake(p, 47, 65);
    paintRows(
      p,
      38,
      61,
      ["..r..", ".rrr.", "rrrrr", ".rrr.", "rrrrr", "..k.."],
      {
        r: RED[1],
        k: RED[2],
      },
    );
    p.rect(40, 61, 1, 1, GOLD[0]);
    p.rect(29, 71, 23, 4, f[2]);
    for (let x = 30; x < 52; x += 3) p.rect(x, 71, 1, 4, f[0]);
    p.line([29, 75], [51, 75], INK);
    p.poly(
      [
        [34, 49],
        [46, 49],
        [47, 53],
        [40, 55],
        [33, 53],
      ],
      f[2],
      INK,
    );
    for (const x of [36, 39, 42, 45]) p.rect(x, 51, 1, 2, f[0]);
  } else if (cut === "xmas-reindeer") {
    // A reindeer's face on the belly of a brown hoodie, antlers on the chest.
    p.poly(
      [
        [35, 61],
        [45, 61],
        [48, 65],
        [47, 70],
        [43, 73],
        [37, 73],
        [33, 70],
        [32, 65],
      ],
      "#f1d8ae",
      f[3],
    );
    for (const x of [36, 43]) {
      p.rect(x, 64, 2, 3, INK);
      p.rect(x, 64, 1, 1, FUR[0]);
    }
    p.rect(38, 67, 5, 4, RED[3]);
    p.rect(39, 67, 3, 4, RED[1]);
    p.rect(38, 68, 5, 2, RED[1]);
    p.rect(39, 68, 1, 1, "#ffc7bd");
    for (const side of [-1, 1]) {
      const x = (value: number) => 40 + side * value;
      p.line([x(4), 60], [x(6), 56], FUR[1], 2);
      p.line([x(5), 59], [x(8), 58], FUR[1]);
      p.line([x(6), 57], [x(4), 55], FUR[1]);
    }
    p.rect(30, 73, 21, 2, f[2]);
    // The hood lies open around the neck.
    p.poly(
      [
        [34, 49],
        [29, 51],
        [30, 55],
        [36, 57],
        [39, 54],
        [36, 52],
      ],
      f[1],
      INK,
    );
    p.poly(
      [
        [46, 49],
        [51, 51],
        [50, 55],
        [44, 57],
        [41, 54],
        [44, 52],
      ],
      f[2],
      INK,
    );
    p.line([32, 52], [35, 54], f[0]);
    p.line([38, 55], [37, 60], FUR[0]);
    p.line([42, 55], [43, 60], FUR[0]);
  } else if (cut === "xmas-elf") {
    // A green vest with a pointed red collar, bells and a zigzag hem.
    openOutline(
      p,
      [
        [29, 72],
        [28, 78],
        [31, 82],
        [34, 77],
        [37, 82],
        [40, 77],
        [43, 82],
        [46, 77],
        [49, 82],
        [52, 78],
        [51, 72],
      ],
      f[1],
    );
    p.line([31, 79], [31, 76], f[0]);
    p.line([49, 79], [49, 76], f[2]);
    p.line([40, 60], [40, 68], f[3]);
    for (const y of [61, 64, 67]) p.rect(39, y, 3, 1, GOLD[1]);
    p.rect(29, 69, 23, 4, "#4a2f22");
    p.rect(29, 69, 23, 1, "#7d5438");
    p.rect(37, 68, 7, 6, INK);
    p.rect(38, 69, 5, 4, GOLD[1]);
    p.rect(39, 70, 3, 2, "#4a2f22");
    p.poly(
      [
        [34, 50],
        [29, 53],
        [30, 61],
        [35, 56],
        [40, 62],
        [45, 56],
        [50, 61],
        [51, 53],
        [46, 50],
      ],
      RED[1],
      INK,
    );
    p.line([32, 53], [31, 58], RED[0]);
    p.line([37, 53], [40, 58], RED[0]);
    p.line([46, 53], [49, 58], RED[2]);
    for (const [x, y] of [
      [31, 62],
      [40, 63],
      [49, 62],
    ]) {
      p.rect(x - 1, y - 1, 3, 3, GOLD[1]);
      p.rect(x - 1, y - 1, 1, 1, GOLD[0]);
      p.rect(x, y + 1, 1, 1, GOLD[2]);
    }
  } else {
    // A long winter coat: paler toward the snow at its hem.
    openOutline(
      p,
      [
        [30, 66],
        [28, 78],
        [24, 91],
        [56, 91],
        [52, 78],
        [50, 66],
      ],
      f[1],
    );
    p.poly(
      [
        [31, 57],
        [35, 57],
        [33, 89],
        [27, 89],
      ],
      f[0],
    );
    p.poly(
      [
        [46, 60],
        [49, 60],
        [54, 89],
        [47, 89],
      ],
      f[2],
    );
    p.line([40, 60], [40, 88], f[3]);
    p.line([39, 60], [38, 88], f[0]);
    snowflake(p, 33, 76, ICE[3]);
    snowflake(p, 47, 82);
    snowflake(p, 34, 64, ICE[3]);
    p.rect(44, 71, 1, 1, FUR[0]);
    p.rect(37, 84, 1, 1, FUR[0]);
    p.poly(
      [
        [23, 89],
        [57, 89],
        [58, 93],
        [22, 93],
      ],
      FUR[0],
      INK,
    );
    p.line([24, 92], [56, 92], FUR[2]);
    // A deep fur collar over both shoulders with a sapphire clasp.
    p.poly(
      [
        [33, 50],
        [47, 50],
        [53, 55],
        [51, 60],
        [44, 60],
        [40, 57],
        [36, 60],
        [29, 60],
        [27, 55],
      ],
      FUR[0],
      INK,
    );
    p.line([30, 59], [36, 59], FUR[2]);
    p.line([44, 59], [50, 59], FUR[2]);
    for (const [x, y] of [
      [31, 55],
      [35, 54],
      [45, 54],
      [49, 55],
    ])
      p.rect(x, y, 2, 1, FUR[2]);
    paintRows(
      p,
      37,
      56,
      ["..ooo..", ".obcbo.", "obccbbo", ".obbdo.", "..ooo.."],
      {
        o: INK,
        b: "#4f9fe6",
        c: "#c8ecff",
        d: "#2c67ac",
      },
    );
  }
  return true;
}

/** Trim added over the shared trouser, shorts and skirt shapes. */
export function drawChristmasBottomTrim(
  p: PixelPen,
  detail: string,
  f: PixelPalette,
) {
  if (detail === "xmas-fur") {
    for (const x of [29, 42]) {
      p.rect(x, 92, 10, 5, INK);
      p.rect(x + 1, 93, 8, 3, FUR[0]);
      p.rect(x + 1, 95, 8, 1, FUR[2]);
    }
  } else if (detail === "xmas-tartan") {
    for (const y of [75, 80]) {
      p.line([30, y], [50, y], GREEN[2], 2);
      p.line([30, y + 2], [50, y + 2], GOLD[1]);
    }
    for (const x of [33, 41, 48]) {
      p.line([x, 73], [x + (x < 40 ? -2 : x > 45 ? 2 : 0), 83], GREEN[2]);
      p.line([x + 1, 73], [x + 1 + (x < 40 ? -2 : x > 45 ? 2 : 0), 83], f[0]);
    }
    p.poly(
      [
        [26, 83],
        [54, 83],
        [55, 87],
        [25, 87],
      ],
      FUR[0],
      INK,
    );
    p.line([27, 86], [53, 86], FUR[2]);
  } else if (detail === "xmas-candy") {
    // Candy-striped stockings continue below the zigzag hem.
    for (const x of [32, 43]) {
      p.rect(x, 85, 7, 13, INK);
      for (let y = 85; y < 98; y++)
        p.rect(x + 1, y, 5, 1, Math.floor(y / 2) % 2 ? RED[1] : FUR[0]);
    }
    for (const x of [30, 42]) {
      p.rect(x, 82, 8, 2, RED[1]);
      for (const dx of [0, 3, 6]) p.rect(x + dx, 84, 2, 2, RED[1]);
    }
  }
}

export function drawChristmasShoe(
  p: PixelPen,
  cut: string,
  x: number,
  f: PixelPalette,
) {
  if (cut === "xmasSantaBoot" || cut === "xmasFurBoot") {
    // A thick fur cuff folds over the top of the boot.
    // The right shaft sits two columns outside its leg, so it is filled in.
    const cuff = x < 40 ? x + 1 : x;
    if (x > 40) {
      p.rect(x, 92, 3, 7, INK);
      p.rect(x + 1, 93, 3, 6, f[1]);
    }
    p.rect(cuff, 90, 10, 4, INK);
    p.rect(cuff + 1, 90, 8, 3, FUR[0]);
    p.rect(cuff + 1, 92, 8, 1, FUR[2]);
    if (cut === "xmasSantaBoot") {
      p.rect(x + 2, 97, 8, 2, "#15141b");
      p.rect(x + 4, 96, 4, 4, GOLD[1]);
      p.rect(x + 5, 97, 2, 2, "#34313f");
      p.rect(x + 4, 96, 4, 1, GOLD[0]);
    } else {
      p.rect(x + 5, 95, 1, 5, FUR[0]);
      p.rect(x + 3, 97, 5, 1, FUR[0]);
      p.rect(x + 4, 96, 1, 1, FUR[0]);
      p.rect(x + 6, 96, 1, 1, FUR[0]);
      p.rect(x + 4, 98, 1, 1, FUR[0]);
      p.rect(x + 6, 98, 1, 1, FUR[0]);
    }
  } else if (cut === "xmasElf") {
    // Curled toes point outward and carry a bell.
    const left = x < 40;
    const toe = left ? x - 1 : x + 11;
    const out = left ? -1 : 1;
    p.line([toe, 102], [toe + out, 98], INK, 3);
    p.line([toe, 102], [toe + out, 99], GREEN[1]);
    p.rect(toe + out * 2 - 1, 94, 4, 4, INK);
    p.rect(toe + out * 2, 95, 2, 2, GOLD[1]);
    p.rect(toe + out * 2, 95, 1, 1, GOLD[0]);
    p.poly(
      [
        [x + 2, 95],
        [x + 4, 98],
        [x + 6, 95],
        [x + 8, 98],
        [x + 10, 95],
        [x + 9, 100],
        [x + 2, 100],
      ],
      RED[1],
      INK,
    );
  }
}

function santaHat(p: PixelPen) {
  p.poly(
    [
      [23, 21],
      [25, 14],
      [31, 8],
      [40, 5],
      [50, 7],
      [57, 12],
      [61, 19],
      [62, 27],
      [58, 28],
      [55, 21],
    ],
    RED[1],
    INK,
  );
  p.poly(
    [
      [26, 18],
      [29, 12],
      [35, 8],
      [38, 8],
      [33, 14],
      [31, 19],
    ],
    RED[0],
  );
  p.line([50, 10], [56, 17], RED[2], 2);
  p.line([56, 17], [59, 25], RED[2], 2);
  p.line([45, 11], [49, 18], RED[2]);
  p.poly(
    [
      [22, 18],
      [57, 18],
      [60, 21],
      [58, 25],
      [22, 25],
      [20, 21],
    ],
    FUR[0],
    INK,
  );
  p.line([23, 24], [57, 24], FUR[2]);
  for (const [x, y] of [
    [26, 20],
    [32, 22],
    [38, 20],
    [44, 22],
    [50, 20],
    [55, 22],
  ])
    p.rect(x, y, 2, 1, FUR[2]);
  pompom(p, 61, 30);
}

function elfHat(p: PixelPen) {
  p.poly(
    [
      [23, 20],
      [27, 12],
      [34, 6],
      [43, 3],
      [53, 4],
      [59, 8],
      [58, 11],
      [52, 9],
      [49, 11],
      [54, 15],
      [57, 20],
    ],
    GREEN[1],
    INK,
  );
  p.poly(
    [
      [27, 18],
      [30, 12],
      [36, 7],
      [42, 5],
      [36, 11],
      [33, 18],
    ],
    GREEN[0],
  );
  p.line([49, 12], [54, 18], GREEN[2], 2);
  p.line([44, 6], [51, 7], GREEN[2]);
  p.poly(
    [
      [22, 17],
      [58, 17],
      [60, 21],
      [56, 25],
      [52, 21],
      [48, 26],
      [44, 21],
      [40, 26],
      [36, 21],
      [32, 26],
      [28, 21],
      [24, 25],
      [20, 21],
    ],
    RED[1],
    INK,
  );
  p.line([24, 18], [56, 18], RED[0]);
  bell(p, 60, 12);
}

function treeHat(p: PixelPen) {
  const tier = (points: readonly Point[], shade: readonly Point[]) => {
    p.poly(points, GREEN[1], INK);
    p.poly(shade, GREEN[2]);
  };
  tier(
    [
      [29, 14],
      [51, 14],
      [60, 24],
      [51, 22],
      [46, 25],
      [40, 22],
      [34, 25],
      [29, 22],
      [20, 24],
    ],
    [
      [45, 16],
      [51, 16],
      [57, 22],
      [50, 20],
    ],
  );
  tier(
    [
      [32, 9],
      [48, 9],
      [55, 17],
      [47, 15],
      [40, 18],
      [33, 15],
      [25, 17],
    ],
    [
      [44, 10],
      [48, 10],
      [52, 15],
      [46, 13],
    ],
  );
  tier(
    [
      [40, 4],
      [49, 11],
      [44, 10],
      [40, 12],
      [36, 10],
      [31, 11],
    ],
    [
      [41, 6],
      [46, 10],
      [42, 9],
    ],
  );
  p.line([24, 21], [33, 19], GOLD[1]);
  p.line([33, 19], [46, 21], GOLD[1]);
  p.line([46, 21], [56, 21], GOLD[1]);
  p.line([29, 14], [40, 14], GOLD[1]);
  p.line([40, 14], [51, 13], GOLD[1]);
  for (const [x, y, color] of [
    [27, 21, RED[1]],
    [36, 21, "#f6d04f"],
    [44, 22, RED[1]],
    [53, 21, "#5aa7ea"],
    [32, 13, "#5aa7ea"],
    [47, 14, RED[1]],
    [39, 16, "#ff9fc0"],
  ] as const) {
    p.rect(x, y, 2, 2, color);
    p.rect(x, y, 1, 1, "#fff3dd");
  }
  paintRows(
    p,
    35,
    1,
    [
      ".....o.....",
      "....oho....",
      ".oooohoooo.",
      ".ohhhggggo.",
      "..ohgggdo..",
      "..ogdogdo..",
      "..ooo.ooo..",
    ],
    { o: INK, h: GOLD[0], g: GOLD[1], d: GOLD[2] },
  );
}

function beanie(p: PixelPen) {
  const knit = ["#8fb8e8", "#4b7fc4", "#355f9c"] as const;
  // Ear flaps with tassels hang beside the face.
  for (const side of [-1, 1]) {
    const x = (value: number) => 40 + side * value;
    p.poly(
      [
        [x(19), 21],
        [x(14), 22],
        [x(15), 28],
        [x(18), 31],
        [x(20), 27],
      ],
      knit[side < 0 ? 1 : 2],
      INK,
    );
    p.line([x(18), 31], [x(18), 36], FUR[2], 1);
    p.rect(Math.min(x(17), x(19)), 36, 3, 4, FUR[0]);
    p.rect(Math.min(x(17), x(19)), 39, 3, 1, FUR[2]);
  }
  p.poly(
    [
      [22, 20],
      [24, 13],
      [30, 8],
      [40, 6],
      [50, 8],
      [56, 13],
      [58, 20],
    ],
    knit[1],
    INK,
  );
  p.poly(
    [
      [25, 17],
      [28, 11],
      [34, 8],
      [32, 17],
    ],
    knit[0],
  );
  p.line([50, 10], [55, 17], knit[2], 2);
  for (let x = 25; x <= 55; x += 4) {
    p.rect(x, 15, 1, 1, FUR[0]);
    p.rect(x + 2, 14, 1, 1, FUR[0]);
  }
  snowflake(p, 40, 11);
  p.poly(
    [
      [21, 17],
      [59, 17],
      [60, 24],
      [20, 24],
    ],
    FUR[0],
    INK,
  );
  for (let x = 23; x < 59; x += 3) p.rect(x, 18, 1, 5, FUR[2]);
  pompom(p, 40, 5);
}

function antlers(p: PixelPen) {
  for (const side of [-1, 1]) {
    const x = (value: number) => 40 + side * value;
    const strokes: [Point, Point][] = [
      [
        [x(9), 12],
        [x(12), 8],
      ],
      [
        [x(12), 8],
        [x(13), 5],
      ],
      [
        [x(12), 8],
        [x(17), 7],
      ],
      [
        [x(17), 7],
        [x(19), 5],
      ],
      [
        [x(11), 9],
        [x(8), 5],
      ],
    ];
    for (const [a, b] of strokes) p.line(a, b, INK, 4);
    for (const [a, b] of strokes) p.line(a, b, WOOD[1], 2);
    p.line([x(12), 7], [x(13), 5], WOOD[0]);
    p.line([x(13), 7], [x(17), 6], WOOD[0]);
    // A leaf-shaped ear beside each antler.
    p.poly(
      [
        [x(13), 14],
        [x(19), 10],
        [x(23), 13],
        [x(18), 18],
      ],
      "#b17c49",
      INK,
    );
    p.line([x(16), 14], [x(20), 13], "#f3c4a6", 2);
  }
  const bandPoints: Point[] = [
    [22, 23],
    [24, 16],
    [29, 12],
    [35, 10],
    [45, 10],
    [51, 12],
    [56, 16],
    [58, 23],
  ];
  for (let i = 1; i < bandPoints.length; i++)
    p.line(bandPoints[i - 1], bandPoints[i], RED[1], 3);
  for (let i = 2; i < bandPoints.length - 2; i++)
    p.line(bandPoints[i - 1], bandPoints[i], RED[0]);
  // Holly and a bell in the middle of the band.
  p.rect(34, 8, 4, 3, GREEN[2]);
  p.rect(43, 8, 4, 3, GREEN[2]);
  p.rect(35, 8, 2, 1, GREEN[0]);
  p.rect(44, 8, 2, 1, GREEN[0]);
  bell(p, 40, 10);
}

function starGlasses(p: PixelPen) {
  for (const x of [25, 42]) {
    paintRows(
      p,
      x,
      28,
      [
        "......d......",
        ".....dgd.....",
        ".....g.g.....",
        "dddddg.gddddd",
        ".dggg...gggd.",
        "..dg.....gd..",
        "...dg...gd...",
        "...dg...gd...",
        "..dg.....gd..",
        "..dg..g..gd..",
        ".dg.ggdgg.gd.",
        ".dggdd.ddggd.",
        ".ddd.....ddd.",
      ],
      { g: GOLD[1], d: GOLD[2] },
    );
    p.rect(x + 6, 29, 1, 1, GOLD[0]);
  }
  p.line([37, 34], [43, 34], GOLD[2]);
  p.rect(23, 33, 2, 1, GOLD[2]);
  p.rect(56, 33, 2, 1, GOLD[2]);
}

function poinsettia(p: PixelPen) {
  paintRows(
    p,
    45,
    9,
    [
      "......oo.......",
      ".....orroo.....",
      ".ooo.orrro.ooo.",
      "orrrooprrooprro",
      "orprrorproprrro",
      ".orprropporprro",
      "gggorrpyyprrooo",
      "gjjgoppyzyppggg",
      "ggjgorrpyprrojg",
      ".oorrprpporproo",
      "orrrproorprorro",
      "orrroogoprroorr",
      ".ooogjgorro.oo.",
      "...ggjgoroo....",
      "....ggg.o......",
    ],
    {
      o: RED[3],
      r: RED[1],
      p: RED[0],
      y: GOLD[1],
      z: GOLD[0],
      g: GREEN[2],
      j: GREEN[0],
    },
  );
}

export function drawChristmasAccessory(p: PixelPen, value: string) {
  switch (value) {
    case "mm-xmas-santa-hat":
      santaHat(p);
      return true;
    case "mm-xmas-elf-hat":
      elfHat(p);
      return true;
    case "mm-xmas-tree-hat":
      treeHat(p);
      return true;
    case "mm-xmas-beanie":
      beanie(p);
      return true;
    case "mm-xmas-antlers":
      antlers(p);
      return true;
    case "mm-xmas-red-nose":
      paintRows(p, 38, 36, [".ooo.", "ohrro", "orrro", "orrdo", ".ooo."], {
        o: RED[3],
        h: "#ffd0c6",
        r: "#ea3f39",
        d: RED[2],
      });
      return true;
    case "mm-xmas-star-glasses":
      starGlasses(p);
      return true;
    case "mm-xmas-poinsettia":
      poinsettia(p);
      return true;
    default:
      return false;
  }
}

/** Painted behind the body: `pens` are the sprite and its mirror image. */
export function drawChristmasBack(
  pens: readonly [PixelPen, PixelPen],
  value: string,
) {
  const [p] = pens;
  if (value === "mm-xmas-gift-sack") {
    // Presents look out of a sack slung over the right shoulder.
    p.rect(64, 34, 11, 12, INK);
    p.rect(65, 35, 9, 10, "#5aa7ea");
    p.rect(69, 35, 2, 10, "#fff3dd");
    p.rect(65, 38, 9, 2, "#fff3dd");
    p.rect(66, 32, 3, 3, RED[1]);
    p.rect(71, 32, 3, 3, RED[1]);
    const cane: readonly Point[] = [
      [60, 46],
      [60, 31],
      [62, 29],
      [65, 30],
    ];
    for (let i = 1; i < cane.length; i++) p.line(cane[i - 1], cane[i], INK, 4);
    for (let i = 1; i < cane.length; i++)
      p.line(cane[i - 1], cane[i], FUR[0], 2);
    for (const y of [42, 38, 34, 30]) p.rect(59, y, 2, 2, RED[1]);
    p.rect(62, 28, 2, 2, RED[1]);
    p.poly(
      [
        [50, 47],
        [56, 43],
        [66, 42],
        [71, 46],
        [70, 50],
        [74, 57],
        [75, 67],
        [72, 76],
        [65, 81],
        [54, 81],
        [47, 76],
      ],
      "#b8444a",
      INK,
    );
    p.poly(
      [
        [66, 50],
        [70, 53],
        [73, 62],
        [72, 72],
        [66, 79],
        [58, 79],
        [66, 70],
      ],
      "#8d2f3b",
    );
    p.line([56, 52], [54, 68], "#da7473", 2);
    p.line([51, 49], [70, 49], GOLD[1], 2);
    p.line([52, 51], [69, 51], GOLD[2]);
    star(p, 64, 65);
    return true;
  }
  if (value === "mm-xmas-snow-wings") {
    // Three ice feathers a side, outlined and as small as the other wings.
    const shards: readonly (readonly Point[])[] = [
      [
        [34, 62],
        [27, 51],
        [19, 43],
        [14, 42],
        [15, 48],
        [24, 60],
      ],
      [
        [34, 66],
        [25, 58],
        [17, 54],
        [12, 55],
        [15, 60],
        [24, 66],
      ],
      [
        [34, 70],
        [26, 65],
        [18, 66],
        [14, 70],
        [19, 72],
        [28, 72],
      ],
    ];
    for (const pen of pens)
      for (const shard of shards) {
        pen.poly(shard, ICE[1]);
        pen.line(
          shiftPoint(shard[4], [1, -1], 1),
          shiftPoint(shard[5], [1, -1], 1),
          ICE[2],
        );
        pen.line(shard[0], shard[3], ICE[0]);
        shard.forEach((point, i) =>
          pen.line(point, shard[(i + 1) % shard.length], INK),
        );
      }
    return true;
  }
  return false;
}
