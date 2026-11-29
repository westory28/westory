/**
 * Original pixel drawings of Goguryeo, late-Joseon and Korean Empire dress.
 * Sources and simplifications: docs/reviews/avatar-effects-20261129.md.
 */
import type { PixelPen } from "./details";
import type { PixelPalette, TopCut } from "./wardrobe";
import { paintRows } from "./pixelRows";
import { limbFrame, shiftPoint } from "./rig";
type Point = readonly [number, number];
const INK = "#262331";
/** Goguryeo band trims (선), dots and a purple cloth belt. */
const SEON = "#4b302b",
  DOT = "#b04a33",
  BELT = ["#a05f8c", "#6e3a5e"];
/** Gugunbok: 다홍 sleeves, orange 별포 and 동달이 body, indigo 남전대. */
const RED = ["#ee6d5f", "#c8323a", "#922430"],
  ORANGE = ["#f6b066", "#e8873c", "#b5612a"],
  INDIGO = ["#7f9de0", "#3d5fae", "#2a4586"];
/** Hwarot: yellow, red and blue 색동, white 한삼, red 대대 and embroidery. */
const SAEKDONG = ["#f3c94e", "#f47c6e", "#3f63b8"],
  HANSAM = ["#ffffff", "#dfe3ea"],
  SASH = ["#f58a8f", "#e44b57"],
  LEAF = "#4f9a68";
/** Daeryebok: gold rose-of-Sharon embroidery, black vest and white collar insert. */
const GOLD = ["#f3d77e", "#ddb24f", "#9c7a35"],
  VEST = "#3d4150",
  INSERT = "#f4f1e6";

export const HERITAGE_ACCESSORIES = [
  "mm-goguryeo-jougwan",
  "mm-joseon-jeollip",
  "mm-joseon-chilbo-hwagwan",
];
/** The felt 전립 covers the crown like the Joseon hats; the small 절풍 and the
 * bridal crown sit on top of the hair. */
export const heritageHatHairLine = (value: string) =>
  value === "mm-joseon-jeollip" ? 16 : 0;
export const isHeritageCut = (cut: TopCut) => cut.startsWith("heritage-");

const toward = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];
/** A band `size` rows deep across the forearm, `back` pixels before the wrist. */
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
function dot(p: PixelPen, [x, y]: Point, color = DOT) {
  p.rect(Math.round(x), Math.round(y), 2, 2, color);
}
/** A five-petal blossom five pixels across: embroidery and gold flowers. */
function blossom(
  p: PixelPen,
  x: number,
  y: number,
  petals: string,
  tips: string,
  centre: string,
) {
  paintRows(p, x - 2, y - 2, [".tpt.", "tpppt", "ppcpp", ".ppp.", ".t.t."], {
    p: petals,
    t: tips,
    c: centre,
  });
}
/** A filled shape outlined on every edge but the closing one (last to first). */
function openOutline(p: PixelPen, points: readonly Point[], fill: string) {
  p.poly(points, fill);
  for (let i = 0; i + 1 < points.length; i++)
    p.line(points[i], points[i + 1], INK);
}

export function drawHeritageSleeve(
  p: PixelPen,
  cut: TopCut,
  s: Point,
  e: Point,
  w: Point,
  f: PixelPalette,
) {
  if (!isHeritageCut(cut)) return;
  const upper = limbFrame(s, e).across;
  if (cut === "heritage-goguryeo") {
    // Long narrow sleeve, scattered dots and a dark band at the cuff.
    for (const [a, b, t, side] of [
      [s, e, 0.45, -1],
      [s, e, 0.9, 1],
      [e, w, 0.45, -1],
    ] as const)
      dot(p, shiftPoint(toward(a, b, t), limbFrame(a, b).across, side - 0.5));
    cuffBand(p, e, w, 1, 3, SEON, 3);
  } else if (cut === "heritage-gugunbok") {
    // 다홍 동달이 sleeves; the 전복 shoulder ends in a narrow orange 별포.
    p.line(s, e, RED[1], 7);
    p.line(e, w, RED[1], 6);
    p.line(shiftPoint(s, upper, -2), shiftPoint(e, upper, -2), RED[0], 2);
    p.line(s, toward(s, e, 0.12), f[1], 7);
    const band = toward(s, e, 0.32);
    p.line(
      shiftPoint(band, upper, -3),
      shiftPoint(band, upper, 3),
      ORANGE[1],
      2,
    );
  } else if (cut === "heritage-hwarot") {
    // Wide red sleeves, 황·홍·남 색동 and a white 한삼 over the hand.
    const length = Math.hypot(w[0] - e[0], w[1] - e[1]) || 1;
    const end = toward(e, w, 1 + 5 / length);
    const start = toward(e, w, 1 + 4 / length);
    const lower = limbFrame(e, w).across;
    p.line(s, e, INK, 11);
    p.line(e, w, INK, 11);
    p.line(w, end, INK, 11);
    p.line(s, e, f[1], 9);
    p.line(e, w, f[1], 9);
    p.line(shiftPoint(s, upper, -3), shiftPoint(e, upper, -3), f[0], 2);
    SAEKDONG.forEach((color, index) =>
      cuffBand(p, e, w, 5 - index * 2, 4, color),
    );
    p.line(start, end, HANSAM[0], 9);
    p.line(
      shiftPoint(start, lower, 3),
      shiftPoint(end, lower, 3),
      HANSAM[1],
      1,
    );
  } else if (cut === "heritage-daeryebok") {
    // Rose-of-Sharon embroidery at the cuff of the 1900 coat.
    cuffBand(p, e, w, 3, 3, GOLD[1]);
    cuffBand(p, e, w, 1, 3, GOLD[2], 1);
  }
}

/** Hands stay inside the white 한삼 of the bridal robe. */
export const heritageCoversHands = (cut: TopCut | undefined) =>
  cut === "heritage-hwarot";

function goguryeoJeogori(p: PixelPen, f: PixelPalette) {
  // Slightly below the waist, belted, with 선 on collar, front edge and hem.
  p.poly(
    [
      [30, 66],
      [50, 66],
      [52, 74],
      [53, 82],
      [27, 82],
      [28, 74],
    ],
    f[1],
    INK,
  );
  p.poly(
    [
      [31, 70],
      [35, 70],
      [34, 80],
      [29, 80],
    ],
    f[0],
  );
  p.poly(
    [
      [46, 70],
      [50, 72],
      [51, 80],
      [47, 80],
    ],
    f[2],
  );
  for (const at of [
    [32, 56],
    [37, 60],
    [43, 63],
    [32, 63],
    [47, 58],
    [37, 72],
    [31, 76],
    [43, 76],
    [49, 73],
  ] as const)
    dot(p, at);
  p.line([45, 51], [41, 55], SEON, 2);
  p.line([35, 51], [45, 61], SEON, 2);
  p.line([45, 61], [46, 79], SEON, 2);
  p.line([29, 81], [53, 81], SEON, 2);
  p.poly(
    [
      [29, 66],
      [51, 66],
      [51, 69],
      [29, 69],
    ],
    BELT[1],
    INK,
  );
  p.line([30, 67], [50, 67], BELT[0]);
  p.poly(
    [
      [33, 65],
      [37, 65],
      [37, 70],
      [33, 70],
    ],
    BELT[1],
    INK,
  );
  p.line([34, 71], [33, 76], BELT[1], 2);
  p.line([36, 71], [37, 75], BELT[1], 2);
}

function gugunbok(p: PixelPen, f: PixelPalette) {
  // The sleeveless, collarless 전복 meets edge to edge over the orange 동달이.
  p.poly(
    [
      [30, 66],
      [50, 66],
      [52, 78],
      [54, 90],
      [26, 90],
      [28, 78],
    ],
    f[1],
    INK,
  );
  p.poly(
    [
      [31, 70],
      [35, 70],
      [33, 88],
      [28, 88],
    ],
    f[0],
  );
  p.poly(
    [
      [46, 70],
      [49, 72],
      [52, 88],
      [47, 88],
    ],
    f[2],
  );
  p.poly(
    [
      [34, 51],
      [46, 51],
      [40, 60],
    ],
    ORANGE[1],
  );
  p.line([34, 51], [40, 59], f[3]);
  p.line([46, 51], [40, 59], f[3]);
  p.line([37, 52], [42, 58], ORANGE[2]);
  p.line([40, 60], [40, 66], f[3]);
  p.poly(
    [
      [39, 68],
      [41, 68],
      [43, 89],
      [37, 89],
    ],
    ORANGE[1],
    f[3],
  );
  p.line([40, 70], [40, 88], ORANGE[0]);
  // 남전대 tied at the front; both ends hang down. It stays within the torso.
  p.poly(
    [
      [30, 63],
      [50, 63],
      [50, 67],
      [30, 67],
    ],
    INDIGO[1],
    INK,
  );
  p.line([31, 64], [49, 64], INDIGO[0]);
  p.poly(
    [
      [35, 62],
      [40, 62],
      [41, 68],
      [34, 68],
    ],
    INDIGO[1],
    INK,
  );
  p.line([36, 64], [38, 64], INDIGO[0]);
  p.line([36, 69], [34, 82], INDIGO[2], 2);
  p.line([39, 69], [41, 80], INDIGO[2], 2);
  p.line([35, 70], [34, 79], INDIGO[0]);
}

function hwarot(p: PixelPen, f: PixelPalette) {
  // The longer back panel shows at the open sides of the knee-length front.
  openOutline(
    p,
    [
      [29, 66],
      [25, 79],
      [23, 93],
      [57, 93],
      [55, 79],
      [51, 66],
    ],
    f[2],
  );
  openOutline(
    p,
    [
      [31, 70],
      [29, 79],
      [30, 86],
      [34, 89],
      [46, 89],
      [50, 86],
      [51, 79],
      [49, 70],
    ],
    f[1],
  );
  p.poly(
    [
      [30, 66],
      [50, 66],
      [49, 71],
      [31, 71],
    ],
    f[1],
  );
  p.poly(
    [
      [32, 70],
      [36, 70],
      [35, 86],
      [31, 84],
    ],
    f[0],
  );
  p.line([40, 57], [40, 88], f[3]);
  p.line([35, 51], [40, 57], f[3], 2);
  p.line([45, 51], [40, 57], f[3], 2);
  for (const [x, y, petals] of [
    [34, 74, SAEKDONG[0]],
    [46, 75, HANSAM[0]],
    [38, 83, HANSAM[0]],
    [26, 89, SAEKDONG[0]],
    [54, 89, SAEKDONG[0]],
  ] as const) {
    p.rect(x + 2, y + 2, 2, 1, LEAF);
    blossom(p, x, y, petals, SASH[0], f[2]);
  }
  // 대대 tied across the chest.
  p.poly(
    [
      [30, 59],
      [50, 59],
      [50, 62],
      [30, 62],
    ],
    SASH[1],
    INK,
  );
  p.line([31, 60], [49, 60], SASH[0]);
  p.line([42, 63], [43, 76], SASH[1], 2);
  p.line([44, 63], [46, 73], SASH[1], 2);
}

function daeryebok(p: PixelPen, f: PixelPalette) {
  // Tails of the tailcoat behind the legs; the front ends at the waist.
  for (const side of [-1, 1]) {
    const x = (value: number) => (side < 0 ? value : 80 - value);
    p.poly(
      [
        [x(28), 71],
        [x(33), 71],
        [x(32), 88],
        [x(28), 87],
      ],
      f[2],
      INK,
    );
    p.line([x(29), 74], [x(29), 86], f[1]);
  }
  // 1900 form: laid-down collar and a V-shaped front over the black vest.
  p.poly(
    [
      [35, 51],
      [45, 51],
      [40, 62],
    ],
    VEST,
  );
  p.line([37, 51], [43, 51], INSERT);
  p.line([38, 52], [42, 52], INSERT);
  for (const side of [-1, 1]) {
    const x = (value: number) => (side < 0 ? value : 80 - value);
    p.poly(
      [
        [x(34), 50],
        [x(37), 51],
        [x(40), 62],
        [x(37), 60],
        [x(32), 53],
      ],
      f[1],
      INK,
    );
    p.line([x(35), 52], [x(38), 58], GOLD[1]);
    p.rect(Math.min(x(35), x(36)), 54, 2, 2, GOLD[1]);
  }
  // Rose-of-Sharon flowers and stems across the front, as on 칙임관 coats.
  for (const side of [-1, 1]) {
    const x = (value: number) => (side < 0 ? value : 80 - value);
    p.line([x(37), 62], [x(34), 73], GOLD[2]);
    for (const [fx, fy] of [
      [35, 65],
      [35, 71],
    ])
      blossom(p, x(fx), fy, GOLD[1], GOLD[0], GOLD[2]);
  }
  p.line([32, 74], [48, 74], f[3]);
}

export function drawHeritageTop(p: PixelPen, cut: TopCut, f: PixelPalette) {
  if (!isHeritageCut(cut)) return false;
  if (cut === "heritage-goguryeo") goguryeoJeogori(p, f);
  else if (cut === "heritage-gugunbok") gugunbok(p, f);
  else if (cut === "heritage-hwarot") hwarot(p, f);
  else daeryebok(p, f);
  return true;
}

/** Goguryeo pleated skirt with a band (선) at the hem, no 색동. */
export function drawHeritageBottom(
  p: PixelPen,
  cut: string,
  detail: string,
  f: PixelPalette,
) {
  if (cut !== "chima" || detail !== "goguryeo-pleat") return false;
  p.poly(
    [
      [31, 69],
      [49, 69],
      [52, 79],
      [56, 94],
      [56, 96],
      [24, 96],
      [24, 94],
      [28, 79],
    ],
    f[1],
    INK,
  );
  for (const [top, bottom] of [
    [33, 28],
    [36, 33],
    [39, 38],
    [42, 43],
    [45, 48],
    [48, 53],
  ])
    p.line([top, 72], [bottom, 92], f[2]);
  for (const [top, bottom] of [
    [34, 30],
    [40, 40],
    [46, 50],
  ])
    p.line([top, 73], [bottom, 92], f[0]);
  p.line([25, 95], [56, 95], SEON, 2);
  return true;
}

const HAT = ["#30323b", "#4e535c", "#737985"];
export function drawHeritageAccessory(p: PixelPen, value: string) {
  if (!HERITAGE_ACCESSORIES.includes(value)) return false;
  if (value === "mm-goguryeo-jougwan") {
    // A triangular 절풍 shaped like a 고깔 sits on the crown; two bird
    // feathers are pushed into its sides and stand above it.
    const feather = [
      "..o.....",
      ".owo....",
      "owqwo...",
      ".owqwo..",
      ".owqwo..",
      "..owqwo.",
      "..owqwo.",
      "..owqlo.",
      "...owqlo",
      "...owqlo",
      ".....oqo",
      ".....oqo",
    ];
    const colors = { o: INK, w: "#f6f1e4", l: "#d9cdb2", q: "#a8957a" };
    paintRows(p, 25, 2, feather, colors);
    paintRows(
      p,
      48,
      2,
      feather.map((row) => [...row].reverse().join("")),
      colors,
    );
    p.poly(
      [
        [26, 20],
        [29, 15],
        [33, 10],
        [37, 6],
        [40, 4],
        [43, 6],
        [47, 10],
        [51, 15],
        [54, 20],
      ],
      "#7c5638",
      INK,
    );
    p.line([30, 17], [38, 7], "#a7805a", 2);
    p.line([46, 10], [51, 17], "#56392a", 2);
    p.line([27, 19], [53, 19], "#56392a");
  } else if (value === "mm-joseon-jeollip") {
    // Felt dome and round brim, 정자 finial, red 상모, peacock feather, amber string.
    const cord: Point[] = [
      [20, 23],
      [20, 40],
      [23, 47],
      [30, 54],
      [40, 57],
      [50, 54],
      [57, 47],
      [60, 40],
      [60, 23],
    ];
    for (let i = 1; i < cord.length; i++)
      p.line(cord[i - 1], cord[i], "#d9a441");
    p.poly(
      [
        [16, 21],
        [20, 17],
        [28, 15],
        [52, 15],
        [60, 17],
        [64, 21],
        [61, 23],
        [52, 23],
        [28, 23],
        [19, 23],
      ],
      HAT[0],
      INK,
    );
    p.line([21, 19], [59, 19], HAT[1]);
    p.line([28, 22], [52, 22], "#3b5aa0");
    p.poly(
      [
        [28, 16],
        [28, 11],
        [30, 8],
        [34, 6],
        [40, 5],
        [46, 6],
        [50, 8],
        [52, 11],
        [52, 16],
      ],
      HAT[0],
      INK,
    );
    p.line([30, 12], [33, 8], HAT[2]);
    p.line([46, 7], [50, 11], HAT[1]);
    p.line([45, 6], [56, 11], "#2f8f6f", 2);
    p.poly(
      [
        [56, 10],
        [60, 10],
        [61, 13],
        [58, 15],
        [55, 13],
      ],
      "#2f5fa8",
      INK,
    );
    p.rect(57, 12, 2, 1, "#e7c45a");
    p.poly(
      [
        [37, 5],
        [43, 5],
        [46, 8],
        [46, 11],
        [43, 9],
        [40, 11],
        [37, 9],
        [34, 11],
        [34, 8],
      ],
      "#d23a3a",
      "#9e2430",
    );
    p.line([38, 6], [42, 6], "#f06a5e");
    p.rect(39, 2, 3, 3, "#e0b85a");
    p.rect(39, 4, 3, 1, "#a07a30");
  } else {
    // Small bridal crown on the crown of the hair, enamel dots and dangles.
    for (const [x, end] of [
      [33, 30],
      [47, 50],
    ] as const) {
      p.line([x, 14], [end, 19], GOLD[2]);
      p.rect(end - 1, 19, 2, 2, x < 40 ? "#e05468" : "#fffaf0");
    }
    // Rounded flower-like plates, not the pointed tines of a western crown.
    for (const side of [-1, 1]) {
      const x = (value: number) => (side < 0 ? value : 80 - value);
      p.poly(
        [
          [x(31), 12],
          [x(31), 10],
          [x(32), 8],
          [x(34), 7],
          [x(36), 8],
          [x(37), 10],
          [x(37), 12],
        ],
        GOLD[1],
        INK,
      );
    }
    p.poly(
      [
        [37, 12],
        [37, 8],
        [38, 6],
        [40, 5],
        [42, 6],
        [43, 8],
        [43, 12],
      ],
      GOLD[1],
      INK,
    );
    p.rect(40, 3, 1, 2, "#fffaf0");
    p.poly(
      [
        [32, 11],
        [48, 11],
        [48, 14],
        [32, 14],
      ],
      GOLD[1],
      INK,
    );
    p.line([33, 12], [47, 12], GOLD[0]);
    p.rect(39, 7, 3, 3, "#4f7fd6");
    p.rect(40, 7, 1, 1, "#a9c4f2");
    p.rect(33, 9, 2, 2, "#4fae7d");
    p.rect(46, 9, 2, 2, "#4fae7d");
    for (const [x, color] of [
      [34, "#e05468"],
      [37, "#4f7fd6"],
      [40, "#fffaf0"],
      [43, "#4f7fd6"],
      [46, "#e05468"],
    ] as const)
      p.rect(x, 13, 1, 1, color);
  }
  return true;
}
