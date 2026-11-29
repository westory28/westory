/**
 * Original pixel drawings of Joseon hairdressing: 상투와 망건, 쪽진 머리, 가체
 * 얹은머리 and two hairpins (용잠, 민옥잠) through the bun at the nape.
 * Sources and simplifications: docs/reviews/avatar-effects-20261129.md.
 */
import type { PixelPen } from "./details";
import type { PixelPalette } from "./wardrobe";
import { paintRows } from "./pixelRows";
type Point = readonly [number, number];
const INK = "#262331";
/** Horsehair 망건: the woven strands and a sheen on the dense lower edge (편자). */
const MANGGEON = ["#30323b", "#4e535c"];
/** A small light 관자; its material followed rank, so none is claimed. */
const GWANJA = ["#efe5cc", "#b9a988"];
/** The rounded head of the 동곳 that holds the topknot. */
const DONGGOT = ["#f2f3f6", "#c3c7d1", "#8d93a2"];
const GOLD = ["#fbe9a6", "#e6c25f", "#a9832f"];
/** Red wax in the dragon's jaws and the pearl it holds. */
const WAX = "#c8473f",
  PEARL = "#fff8ea";
const JADE = ["#fbfcf5", "#dfe6d6", "#aab8a6"];

export const JOSEON_HAIR_STYLES = [
  "mm-joseon-sangtu",
  "mm-joseon-jjokjin",
  "mm-joseon-gache-hair",
];
export const HAIRPIN_ACCESSORIES = ["mm-joseon-yongjam", "mm-joseon-okbinyeo"];
export const isJoseonHair = (style: string) =>
  JOSEON_HAIR_STYLES.includes(style);
export const isMinimiHairpin = (value: string) =>
  HAIRPIN_ACCESSORIES.includes(value);

const mix = (a: string, b: string, ratio: number) =>
  "#" +
  [1, 3, 5]
    .map((i) =>
      Math.round(
        parseInt(a.slice(i, i + 2), 16) * (1 - ratio) +
          parseInt(b.slice(i, i + 2), 16) * ratio,
      )
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
/** A filled shape outlined on every edge but the closing one (last to first). */
function openOutline(p: PixelPen, points: readonly Point[], fill: string) {
  p.poly(points, fill);
  for (let i = 0; i + 1 < points.length; i++)
    p.line(points[i], points[i + 1], INK);
}
const mirror = (points: readonly Point[]): Point[] =>
  points.map(([x, y]) => [80 - x, y] as Point);

/**
 * The 망건 runs from the forehead round the back of the head: higher in front,
 * a little lower at the sides. Rows: the 망건당 at the top, the looser front
 * mesh, then the dense 편자 two rows deep just above the eyebrows.
 */
function manggeon(p: PixelPen, skin: PixelPalette) {
  const seen = mix(skin[0], MANGGEON[0], 0.68);
  for (let x = 22; x <= 58; x++) {
    const side = ((x - 40) / 18) ** 2;
    const top = 16 + Math.round(side * 5),
      bottom = 26 + Math.round(side * 2),
      hairline = 21 + Math.round(side * 4);
    if (x === 22 || x === 58) {
      p.rect(x, top, 1, bottom - top + 1, INK);
      continue;
    }
    p.rect(x, top, 1, 1, MANGGEON[0]);
    // A diagonal net; between its strands the forehead shows darkened.
    for (let y = top + 1; y < bottom - 1; y++) {
      const strand = (x + y) % 3 === 0 || (x - y + 60) % 3 === 0;
      const open = x >= 26 && x <= 54 && y >= hairline;
      p.rect(x, y, 1, 1, open && !strand ? seen : MANGGEON[0]);
    }
    p.rect(x, bottom - 1, 1, 2, MANGGEON[0]);
    if (x % 3 === 0) p.rect(x, bottom - 1, 1, 1, MANGGEON[1]);
  }
  // 관자 rings on both ends of the 편자, at the temples between eye and ear.
  for (const x of [23, 55])
    paintRows(p, x, 26, ["sbs", "b.b", "sbs"], { b: GWANJA[0], s: GWANJA[1] });
}

/** Hair combed up from every side into the topknot; nothing falls below the band. */
function sangtu(
  p: PixelPen,
  hair: PixelPalette,
  skin: PixelPalette,
  hatted: boolean,
) {
  const [shine, light, body, deep] = hair;
  const crown: Point[] = [
    [22, 24],
    [22, 19],
    [23, 15],
    [26, 12],
    [31, 10],
    [49, 10],
    [54, 12],
    [57, 15],
    [58, 19],
    [58, 24],
  ];
  // The hairline under the mesh is left unoutlined; the band covers it.
  p.poly([...crown, [52, 20], [40, 19], [28, 20]], body);
  for (let i = 0; i + 1 < crown.length; i++)
    p.line(crown[i], crown[i + 1], INK);
  // Comb lines run up to the crown, where the hair is twisted together.
  p.line([24, 19], [33, 12], light, 2);
  p.line([29, 17], [36, 12], deep);
  p.line([46, 12], [53, 17], deep);
  p.line([51, 19], [45, 12], light);
  p.line([31, 12], [35, 11], shine);
  manggeon(p, skin);
  // Under any headwear the topknot sits inside its crown.
  if (hatted) return;
  // An upright twisted knob standing on the crown.
  paintRows(
    p,
    36,
    2,
    [
      "...ooo...",
      "..olsmo..",
      ".olmmmdo.",
      ".olmmddo.",
      ".olmddmo.",
      ".oddmmdo.",
      ".olmmmdo.",
      ".odddddo.",
      "ommmmmmmo",
    ],
    { o: INK, l: light, m: body, d: deep, s: shine },
  );
  // The rounded head of the 동곳 pressed into the front of the topknot.
  paintRows(p, 39, 4, ["ab", "bc"], {
    a: DONGGOT[0],
    b: DONGGOT[1],
    c: DONGGOT[2],
  });
}

/** Centre parting, both sides combed flat and glossy over the tops of the ears. */
function smoothParted(
  p: PixelPen,
  hair: PixelPalette,
  skin: PixelPalette,
  crownTop: number,
) {
  const [shine, light, body, deep] = hair;
  const half: Point[] = [
    [40, crownTop],
    [33, crownTop],
    [28, crownTop + 2],
    [24, crownTop + 5],
    [22, 21],
    [21, 27],
    [21, 32],
    [23, 34],
    [26, 33],
    [26, 28],
    [28, 23],
    [32, 20],
    [37, 19],
    [40, 19],
  ];
  for (const side of [half, mirror(half)]) openOutline(p, side, body);
  // Broad gloss on each side and fine comb lines following the head.
  for (const side of [-1, 1]) {
    const x = (value: number) => 40 + side * (40 - value);
    p.poly(
      [
        [x(38), crownTop + 2],
        [x(32), crownTop + 2],
        [x(28), crownTop + 4],
        [x(25), 19],
        [x(26), 21],
        [x(29), 16],
        [x(34), 14],
        [x(38), 14],
      ],
      light,
    );
    p.line([x(32), crownTop + 3], [x(28), crownTop + 5], shine);
    p.line([x(37), 17], [x(29), 20], deep);
    p.line([x(23), 23], [x(22), 31], light);
  }
  // The 가르마: scalp shows in one line from the crown to the forehead.
  p.line([40, crownTop + 1], [40, 18], skin[1]);
}

/**
 * The 쪽, a low bun at the nape. Seen from the front it stays behind the head;
 * a hairpin through it shows only at both ends.
 */
function jjok(p: PixelPen, hair: PixelPalette) {
  p.poly(
    [
      [33, 37],
      [47, 37],
      [50, 40],
      [50, 44],
      [48, 46],
      [32, 46],
      [30, 44],
      [30, 40],
    ],
    hair[2],
    INK,
  );
}

/**
 * 18th-century 얹은머리 enlarged with 가체: thick braids coiled round and above
 * the head into a broad cushion. Braid segments alternate in direction on the
 * outer and inner coil so each strand reads.
 */
function gacheHair(p: PixelPen, hair: PixelPalette, skin: PixelPalette) {
  const [shine, light, body, deep] = hair;
  smoothParted(p, hair, skin, 11);
  p.poly(
    [
      [13, 22],
      [13, 16],
      [16, 10],
      [22, 6],
      [30, 3],
      [40, 2],
      [50, 3],
      [58, 6],
      [64, 10],
      [67, 16],
      [67, 22],
      [64, 27],
      [60, 28],
      [57, 24],
      [53, 18],
      [46, 15],
      [40, 14],
      [34, 15],
      [27, 18],
      [23, 24],
      [20, 28],
      [16, 27],
    ],
    body,
    INK,
  );
  // The groove between the outer and the inner coil.
  const groove: Point[] = [
    [19, 23],
    [20, 16],
    [24, 12],
    [31, 9],
    [40, 8],
    [49, 9],
    [56, 12],
    [60, 16],
    [61, 23],
  ];
  for (let i = 0; i + 1 < groove.length; i++)
    p.line(groove[i], groove[i + 1], deep);
  // Outer coil: one braid round the rim; inner coil just above the forehead.
  const outer: Point[] = [
    [16, 22],
    [16, 16],
    [19, 11],
    [24, 8],
    [30, 6],
    [36, 5],
    [42, 5],
    [48, 6],
    [54, 8],
    [59, 11],
    [62, 15],
    [63, 21],
  ];
  for (const [x, y] of outer) {
    p.line([x - 2, y + 1], [x + 1, y - 2], light, 2);
    p.rect(x - 1, y - 1, 1, 1, shine);
    p.line([x + 1, y], [x + 2, y + 1], deep);
  }
  const inner: Point[] = [
    [22, 21],
    [26, 16],
    [31, 13],
    [37, 11],
    [43, 11],
    [49, 13],
    [54, 16],
    [58, 21],
  ];
  for (const [x, y] of inner) {
    p.line([x - 1, y - 2], [x + 2, y + 1], light, 2);
    p.rect(x, y - 1, 1, 1, shine);
    p.line([x - 2, y + 1], [x - 1, y + 2], deep);
  }
}

/**
 * `hatted`: an item of the hat group is worn, so the topknot stays hidden.
 * Front strokes follow the face; back strokes come before the body.
 */
export function drawJoseonHair(
  p: PixelPen,
  style: string,
  hair: PixelPalette,
  skin: PixelPalette,
  front: boolean,
  hatted: boolean,
) {
  if (!isJoseonHair(style)) return;
  if (!front) {
    if (style === "mm-joseon-jjokjin") jjok(p, hair);
    return;
  }
  if (style === "mm-joseon-sangtu") sangtu(p, hair, skin, hatted);
  else if (style === "mm-joseon-jjokjin") smoothParted(p, hair, skin, 10);
  else gacheHair(p, hair, skin);
}

/**
 * A long pin passes level through the bun behind the head. The whole pin is
 * painted behind the head, so only its two ends show beside the neck.
 */
export function drawMinimiHairpin(p: PixelPen, value: string) {
  if (!isMinimiHairpin(value)) return;
  const dragon = value === "mm-joseon-yongjam";
  const [light, mid, dark] = dragon ? GOLD : JADE;
  const left = dragon ? 17 : 15,
    right = dragon ? 71 : 64;
  // Shaft at the level of the ear lobes, then a tapered plain end.
  p.rect(left, 41, right - left - 2, 1, INK);
  p.rect(left, 42, right - left - 2, 1, light);
  p.rect(left, 43, right - left - 2, 1, mid);
  p.rect(left, 44, right - left - 2, 1, INK);
  paintRows(p, right - 2, 41, ["oo.", "lmo", "mo.", "o.."], {
    o: INK,
    l: light,
    m: mid,
  });
  if (dragon)
    // Dragon head facing outward with a pearl in its open jaws, the horn and
    // mane swept back along the shaft.
    paintRows(
      p,
      5,
      34,
      [
        "................",
        ".............ooo",
        "...........oolmo",
        "..........olmoo.",
        "......ooooolmo..",
        "....oollllmmmmoo",
        "..oolllkmmmmdddo",
        ".owolmmmmmmmdmo.",
        "owwwrrommmmddmm.",
        "owwwooommmmddmm.",
        ".owoddddmmmdoo..",
        "...oooddddo.....",
        "......oooo......",
      ],
      { o: INK, l: light, m: mid, d: dark, k: INK, r: WAX, w: PEARL },
    );
  // Plain rounded jade head.
  else
    paintRows(
      p,
      12,
      40,
      [".oooo.", "ollmmo", "olmmmo", "ommmdo", "ommddo", ".oooo."],
      { o: INK, l: light, m: mid, d: dark },
    );
}
