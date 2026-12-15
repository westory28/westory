/**
 * The yut sets sold in the avatar shop: shape, painted faces, landing effect and
 * sound. Everything here is cosmetic. Values are the catalog's `yut` items; an
 * unknown value throws the plain wooden set, so an earlier client stays playable.
 *
 * Rules every set keeps, because players read 도·개·걸·윷·모 from the faces:
 * the flat belly is always pale and nearly unmarked, the rounded back always
 * patterned and clearly darker or busier.
 */
export type YutStickShape =
  | "round"
  | "bamboo"
  | "stubby"
  | "cane"
  | "wavy"
  | "crystal"
  | "flared"
  | "barrel"
  | "rimmed";
export type YutLandingTone =
  | "bamboo"
  | "nut"
  | "candy"
  | "crumb"
  | "ice"
  | "petal"
  | "jade"
  | "shell"
  | "fire"
  | "star"
  | "thunder";
export type YutPiece =
  | "leaf"
  | "nut"
  | "konpeito"
  | "crumb"
  | "shard"
  | "petal"
  | "drop"
  | "chip"
  | "flame"
  | "sparkle";
export interface YutPieces {
  piece: YutPiece;
  colors: readonly string[];
  /** Pieces per stick. */
  count: number;
  /** Thrown and bouncing, drifting down, or climbing and burning out. */
  motion: "scatter" | "flutter" | "rise";
  /** World units; a stick is 1.72 long. */
  size: readonly [number, number];
  speed: number;
  lift: number;
  life: number;
  /** Unlit: keeps its pure colour, as light does. */
  shine?: boolean;
}
export interface YutDecal {
  art: "ring" | "ripple" | "frost" | "glow" | "stars";
  color: string;
  size: number;
  life: number;
  opacity?: number;
  delay?: number;
}
export interface YutLanding {
  pieces: readonly YutPieces[];
  decals?: readonly YutDecal[];
  /** Lightning down to every landed stick. */
  bolts?: boolean;
  /** Once, in the middle, as the last stick lands. */
  finale?: readonly YutDecal[];
}
type Paint = (
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  random: () => number,
) => void;
export interface YutSkin {
  value: string;
  shape: YutStickShape;
  /** Painted upright in undistorted units: 256 wide, `h` along the stick. */
  back: Paint;
  belly: Paint;
  /** Light of its own on the back, on black. */
  glow?: Paint;
  /** End grain: middle and rim. */
  end: readonly [string, string];
  roughness: number;
  bump: number;
  landing: YutLanding;
  tone: YutLandingTone;
  /** Plain colours for the fallback without WebGL. */
  plain: { back: string; belly: string; edge: string; sign: string };
}

const TAU = Math.PI * 2;
/** Where a bamboo joint sits along the stick, from -1 (far) to 1 (near). */
export const BAMBOO_JOINTS = [-0.56, 0.02, 0.58] as const;
/** The gold rims of the dragon set start here. */
export const RIM_START = 0.8;

export function yutSkinRandom(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

type Canvas = CanvasRenderingContext2D;
function wash(
  c: Canvas,
  w: number,
  h: number,
  stops: readonly string[],
  along = false,
) {
  const gradient = along
    ? c.createLinearGradient(0, 0, 0, h)
    : c.createLinearGradient(0, 0, w, 0);
  stops.forEach((color, i) =>
    gradient.addColorStop(stops.length > 1 ? i / (stops.length - 1) : 0, color),
  );
  c.fillStyle = gradient;
  c.fillRect(0, 0, w, h);
}
/** Fine fibres along the stick. */
function fibres(
  c: Canvas,
  w: number,
  h: number,
  random: () => number,
  colors: readonly string[],
  count: number,
) {
  for (let i = 0; i < count; i++) {
    const x = random() * w;
    const y = random() * h;
    c.strokeStyle = colors[i % colors.length];
    c.lineWidth = i % 6 ? 0.8 : 1.8;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + (random() - 0.5) * 5, y + 60 + random() * 260);
    c.stroke();
  }
}
/** Both long edges, inside the belly's outline. */
function edges(c: Canvas, w: number, h: number, color: string, width: number) {
  c.fillStyle = color;
  c.fillRect(0, 0, width, h);
  c.fillRect(w - width, 0, width, h);
}
function flower(
  c: Canvas,
  x: number,
  y: number,
  radius: number,
  petals: number,
  fill: string | CanvasGradient,
  line?: string,
  turn = 0,
) {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.fillStyle = fill;
  for (let i = 0; i < petals; i++) {
    c.beginPath();
    c.ellipse(
      0,
      -radius * 0.62,
      (radius * 2.05) / petals + radius * 0.06,
      radius * 0.42,
      0,
      0,
      TAU,
    );
    c.fill();
    if (line) {
      c.strokeStyle = line;
      c.lineWidth = Math.max(1.5, radius * 0.045);
      c.stroke();
    }
    c.rotate(TAU / petals);
  }
  c.restore();
}
function disc(c: Canvas, x: number, y: number, radius: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, radius, 0, TAU);
  c.fill();
}
function leaf(
  c: Canvas,
  x: number,
  y: number,
  length: number,
  width: number,
  turn: number,
  fill: string | CanvasGradient,
  vein?: string,
) {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.fillStyle = fill;
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(width, -length * 0.4, 0, -length);
  c.quadraticCurveTo(-width, -length * 0.4, 0, 0);
  c.fill();
  if (vein) {
    c.strokeStyle = vein;
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(0, -length * 0.08);
    c.lineTo(0, -length * 0.86);
    c.stroke();
  }
  c.restore();
}
/** A six-armed frost crystal. */
export function frostCrystal(
  c: Canvas,
  x: number,
  y: number,
  radius: number,
  color: string,
  width = radius * 0.075,
) {
  c.save();
  c.translate(x, y);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.lineCap = "round";
  for (let arm = 0; arm < 6; arm++) {
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(0, -radius);
    for (const [at, reach] of [
      [0.38, 0.22],
      [0.6, 0.28],
      [0.8, 0.17],
    ])
      for (const side of [-1, 1]) {
        c.moveTo(0, -radius * at);
        c.lineTo(side * radius * reach, -radius * (at + reach * 0.75));
      }
    c.stroke();
    c.rotate(TAU / 6);
  }
  c.restore();
}
/** Branching cracks from side to side; the same seed repeats the same net. */
function cracks(
  c: Canvas,
  w: number,
  h: number,
  random: () => number,
  color: string,
  width: number,
) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.lineCap = c.lineJoin = "round";
  for (let i = 0; i < 9; i++) {
    let x = i % 2 ? -8 : w + 8;
    let y = ((i + 0.35 + random() * 0.4) / 9) * h;
    const direction = i % 2 ? 1 : -1;
    c.beginPath();
    c.moveTo(x, y);
    for (let step = 0; step < 6; step++) {
      x += direction * (30 + random() * 24);
      y += (random() - 0.5) * 74;
      c.lineTo(x, y);
      if (step % 2) {
        const bx = x + (random() - 0.5) * 40;
        c.lineTo(bx, y + (random() > 0.5 ? 1 : -1) * (34 + random() * 46));
        c.moveTo(x, y);
      }
    }
    c.stroke();
  }
}
const nacre = (c: Canvas, w: number, h: number) => {
  const gradient = c.createLinearGradient(0, 0, w, h);
  const colors = ["#7ff5e0", "#c9a6ff", "#ffb3da", "#b4ffd8", "#8fd2ff"];
  for (let i = 0; i <= 44; i++)
    gradient.addColorStop(i / 44, colors[(i * 2) % colors.length]);
  return gradient;
};
/** 북두칠성, as fractions of the back. */
const DIPPER: readonly (readonly [number, number])[] = [
  [0.34, 0.2],
  [0.64, 0.24],
  [0.6, 0.35],
  [0.36, 0.36],
  [0.46, 0.5],
  [0.42, 0.63],
  [0.62, 0.76],
];
function starlight(c: Canvas, w: number, h: number, random: () => number) {
  for (let i = 0; i < 170; i++) {
    const size = random();
    c.globalAlpha = 0.35 + random() * 0.65;
    disc(
      c,
      random() * w,
      random() * h,
      0.8 + size * size * 2.4,
      ["#ffffff", "#ffe9b8", "#bfe1ff"][i % 3],
    );
  }
  c.globalAlpha = 1;
  c.strokeStyle = "rgba(255,229,160,.8)";
  c.lineWidth = 3;
  c.beginPath();
  DIPPER.forEach(([x, y], i) =>
    i ? c.lineTo(x * w, y * h) : c.moveTo(x * w, y * h),
  );
  c.lineTo(DIPPER[3][0] * w, DIPPER[3][1] * h);
  c.stroke();
  for (const [x, y] of DIPPER) {
    disc(c, x * w, y * h, 11, "rgba(255,220,130,.35)");
    disc(c, x * w, y * h, 6.5, "#fff6d0");
  }
}

const SKINS: readonly YutSkin[] = [
  {
    value: "mm-yut-bamboo",
    shape: "bamboo",
    back(c, w, h, random) {
      wash(c, w, h, ["#3f7d33", "#79b84f", "#94cf63", "#6fae49", "#3b7531"]);
      fibres(
        c,
        w,
        h,
        random,
        ["rgba(24,66,24,.3)", "rgba(236,250,196,.28)"],
        190,
      );
      leaf(c, 122, h * 0.43, 128, 26, 0.5, "#2c6430", "#8fc46a");
      leaf(c, 126, h * 0.43, 118, 22, -0.55, "#245728", "#8fc46a");
      leaf(c, 130, h * 0.72, 120, 24, 0.95, "#2c6430", "#8fc46a");
      leaf(c, 122, h * 0.72, 110, 22, -0.2, "#245728", "#8fc46a");
      for (const joint of BAMBOO_JOINTS) {
        const y = ((joint + 1) / 2) * h;
        c.fillStyle = "rgba(244,250,222,.7)";
        c.fillRect(0, y + 5, w, 12);
        c.fillStyle = "#24532a";
        c.fillRect(0, y - 4, w, 9);
        c.fillStyle = "#b7dc83";
        c.fillRect(0, y - 11, w, 7);
      }
    },
    belly(c, w, h, random) {
      wash(c, w, h, ["#e6e8bb", "#f7f5da", "#e6e8bb"]);
      fibres(
        c,
        w,
        h,
        random,
        ["rgba(120,138,70,.16)", "rgba(255,255,240,.5)"],
        120,
      );
      for (const joint of BAMBOO_JOINTS) {
        c.fillStyle = "#b5c684";
        c.fillRect(0, ((joint + 1) / 2) * h - 4, w, 8);
      }
      edges(c, w, h, "#7fae55", 12);
    },
    end: ["#f2f0cf", "#5d963f"],
    roughness: 0.55,
    bump: 0.012,
    landing: {
      pieces: [
        {
          piece: "leaf",
          colors: ["#55a843", "#86cc60", "#3a863c", "#b2e282"],
          count: 17,
          motion: "flutter",
          size: [0.16, 0.28],
          speed: 1.15,
          lift: 0.75,
          life: 1.55,
          shine: true,
        },
      ],
    },
    tone: "bamboo",
    plain: {
      back: "#5f9f42",
      belly: "#f2f1cf",
      edge: "#2f662f",
      sign: "#1f4a24",
    },
  },
  {
    value: "mm-yut-chestnut",
    shape: "stubby",
    back(c, w, h, random) {
      wash(c, w, h, ["#4c210c", "#8a4519", "#b1622a", "#83401a", "#471e0b"]);
      fibres(
        c,
        w,
        h,
        random,
        ["rgba(52,18,4,.34)", "rgba(236,160,92,.2)"],
        150,
      );
      // The pale scar a chestnut keeps where it sat in the burr.
      c.fillStyle = "#d9b27c";
      c.beginPath();
      c.moveTo(0, h);
      c.lineTo(0, h * 0.8);
      for (let i = 0; i <= 12; i++)
        c.lineTo((i / 12) * w, h * (0.78 + (i % 2 ? 0.018 : -0.008)));
      c.lineTo(w, h);
      c.fill();
      for (let i = 0; i < 90; i++)
        disc(
          c,
          random() * w,
          h * (0.83 + random() * 0.17),
          1 + random() * 1.8,
          "rgba(128,84,40,.45)",
        );
      c.fillStyle = "rgba(255,214,160,.28)";
      c.beginPath();
      c.ellipse(w * 0.4, h * 0.4, 17, h * 0.24, 0.06, 0, TAU);
      c.fill();
      c.strokeStyle = "#f0d6a8";
      c.lineWidth = 4;
      for (let i = -3; i <= 3; i++) {
        c.beginPath();
        c.moveTo(w / 2 + i * 5, h * 0.06);
        c.lineTo(w / 2 + i * 13, 0);
        c.stroke();
      }
    },
    belly(c, w, h, random) {
      wash(c, w, h, ["#f3d995", "#fbecbd", "#f3d995"]);
      fibres(c, w, h, random, ["rgba(190,140,70,.14)"], 46);
      edges(c, w, h, "#9a5a28", 13);
    },
    end: ["#f2d591", "#70371a"],
    roughness: 0.34,
    bump: 0.008,
    landing: {
      pieces: [
        {
          piece: "nut",
          colors: ["#8a4519", "#a4571f", "#6d3211"],
          count: 8,
          motion: "scatter",
          size: [0.1, 0.16],
          speed: 1.25,
          lift: 2.5,
          life: 1.5,
        },
      ],
    },
    tone: "nut",
    plain: {
      back: "#7c3d18",
      belly: "#f8e5ae",
      edge: "#4c210c",
      sign: "#f0d6a8",
    },
  },
  {
    value: "mm-yut-candy",
    shape: "cane",
    back(c, w, h) {
      c.fillStyle = "#fff9f2";
      c.fillRect(0, 0, w, h);
      c.save();
      c.translate(w / 2, h / 2);
      c.rotate(-0.62);
      const reach = h;
      for (let y = -reach; y < reach; y += 128) {
        c.fillStyle = "#df1f2d";
        c.fillRect(-reach, y, reach * 2, 62);
        c.fillStyle = "#f04a50";
        c.fillRect(-reach, y + 6, reach * 2, 8);
        c.fillStyle = "#2f9e57";
        c.fillRect(-reach, y + 88, reach * 2, 12);
      }
      c.restore();
      c.fillStyle = "rgba(255,255,255,.34)";
      c.fillRect(w * 0.34, 0, 13, h);
    },
    belly(c, w, h) {
      wash(c, w, h, ["#ffeee7", "#fffaf3", "#ffeee7"]);
      edges(c, w, h, "#f3a9ae", 13);
    },
    end: ["#fffaf3", "#e2444d"],
    roughness: 0.26,
    bump: 0,
    landing: {
      pieces: [
        {
          piece: "konpeito",
          colors: [
            "#ff94bf",
            "#ffdf6b",
            "#8fdcff",
            "#aeeb9a",
            "#ffffff",
            "#cfaaff",
          ],
          count: 18,
          motion: "scatter",
          size: [0.07, 0.13],
          speed: 1.35,
          lift: 2.9,
          life: 1.45,
        },
      ],
    },
    tone: "candy",
    plain: {
      back: "repeating-linear-gradient(-32deg, #df1f2d 0 10px, #fff9f2 10px 20px)",
      belly: "#fff4ec",
      edge: "#b3202a",
      sign: "transparent",
    },
  },
  {
    value: "mm-yut-cookie",
    shape: "wavy",
    back(c, w, h, random) {
      wash(c, w, h, ["#8f5222", "#bd7836", "#c98642", "#b87232", "#8a4d1f"]);
      for (let i = 0; i < 420; i++)
        disc(
          c,
          random() * w,
          random() * h,
          0.8 + random() * 2,
          i % 3 ? "rgba(94,48,16,.35)" : "rgba(246,200,138,.32)",
        );
      c.strokeStyle = "#fffdf8";
      c.lineWidth = 11;
      c.lineCap = c.lineJoin = "round";
      for (const side of [-1, 1]) {
        c.beginPath();
        for (let i = 0; i <= 22; i++) {
          const y = (i / 22) * h;
          const x = w / 2 + side * (74 + (i % 2 ? 15 : -7));
          if (i) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
        c.stroke();
      }
      const button = ["#d8343a", "#fffdf8", "#37995a"];
      for (let i = 0; i < 7; i++) {
        const y = ((i + 0.5) / 7) * h;
        disc(c, w / 2, y + 3, 21, "rgba(72,34,10,.35)");
        disc(c, w / 2, y, 20, button[i % 3]);
        disc(c, w / 2 - 6, y - 6, 5, "rgba(255,255,255,.75)");
      }
    },
    belly(c, w, h, random) {
      wash(c, w, h, ["#eec488", "#f9dca9", "#eec488"]);
      for (let i = 0; i < 160; i++)
        disc(
          c,
          random() * w,
          random() * h,
          0.8 + random() * 1.5,
          "rgba(176,118,56,.28)",
        );
      for (let i = 0; i < 9; i++)
        for (const x of [w * 0.34, w * 0.66])
          disc(c, x, ((i + 0.5) / 9) * h, 4.5, "rgba(160,100,44,.5)");
      edges(c, w, h, "#b87636", 11);
    },
    end: ["#e7b97c", "#94561f"],
    roughness: 0.92,
    bump: 0.02,
    landing: {
      pieces: [
        {
          piece: "crumb",
          colors: ["#b06a30", "#8f5223", "#d59a58"],
          count: 13,
          motion: "scatter",
          size: [0.05, 0.11],
          speed: 1.2,
          lift: 2.2,
          life: 1.35,
        },
        {
          piece: "drop",
          colors: ["#ffffff", "#fff3e0", "#ffd9dd"],
          count: 16,
          motion: "scatter",
          size: [0.02, 0.042],
          speed: 1.6,
          lift: 2.8,
          life: 1.3,
          shine: true,
        },
      ],
    },
    tone: "crumb",
    plain: {
      back: "#b06d31",
      belly: "#f6d6a0",
      edge: "#7b431a",
      sign: "#fffdf8",
    },
  },
  {
    value: "mm-yut-frost",
    shape: "crystal",
    back(c, w, h, random) {
      wash(c, w, h, ["#0d4a90", "#1f74bd", "#4ba0dc", "#1d6eb6", "#0c4485"]);
      for (let i = 0; i < 34; i++) {
        c.fillStyle = i % 2 ? "rgba(255,255,255,.17)" : "rgba(14,74,142,.16)";
        const x = random() * w,
          y = random() * h;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + 40 + random() * 70, y + 30 + random() * 80);
        c.lineTo(x - 30 - random() * 50, y + 60 + random() * 110);
        c.fill();
      }
      frostCrystal(c, w * 0.5, h * 0.5, 80, "#ffffff", 6);
      frostCrystal(c, w * 0.44, h * 0.2, 54, "#e4f6ff", 4.5);
      frostCrystal(c, w * 0.56, h * 0.81, 56, "#e4f6ff", 4.5);
      for (let i = 0; i < 46; i++)
        disc(
          c,
          random() * w,
          random() * h,
          1.4 + random() * 2.6,
          "rgba(255,255,255,.8)",
        );
    },
    belly(c, w, h, random) {
      wash(c, w, h, ["#dff3fd", "#fbfeff", "#dff3fd"]);
      cracks(c, w, h, random, "rgba(150,206,236,.3)", 2);
      edges(c, w, h, "#86cdf2", 11);
    },
    end: ["#eefaff", "#5cb2e6"],
    roughness: 0.16,
    bump: 0,
    landing: {
      pieces: [
        {
          piece: "shard",
          colors: ["#f4fcff", "#bfe8ff", "#86cdf8"],
          count: 17,
          motion: "scatter",
          size: [0.09, 0.19],
          speed: 1.4,
          lift: 2.5,
          life: 1.35,
          shine: true,
        },
      ],
      decals: [
        { art: "frost", color: "#bfe9ff", size: 1.9, life: 1.5, opacity: 0.95 },
        { art: "ring", color: "#7cc8f4", size: 2.1, life: 0.8, opacity: 0.7 },
      ],
    },
    tone: "ice",
    plain: {
      back: "#2a7fc6",
      belly: "#f3fbff",
      edge: "#1f6cb2",
      sign: "#ffffff",
    },
  },
  {
    value: "mm-yut-dancheong",
    shape: "flared",
    back(c, w, h) {
      const green = "#1f8270";
      c.fillStyle = green;
      c.fillRect(0, 0, w, h);
      const bands = ["#c62f27", "#fff6e2", "#f2b02c", "#1f4fa3", "#fff6e2"];
      for (const flip of [false, true]) {
        let at = 0;
        bands.forEach((color, i) => {
          const size = [30, 5, 18, 26, 5][i];
          c.fillStyle = color;
          c.fillRect(0, flip ? h - at - size : at, w, size);
          at += size;
        });
        // Half-round 휘 rows grow from the bands toward the middle.
        const rows = ["#c62f27", "#f2b02c", "#1f4fa3"];
        rows.forEach((color, row) => {
          for (let x = 0; x <= 4; x++) {
            const y = flip ? h - at - row * 18 : at + row * 18;
            const radius = 36 - row * 4;
            disc(c, (x + (row % 2) * 0.5) * (w / 4), y, radius, "#fff6e2");
            disc(c, (x + (row % 2) * 0.5) * (w / 4), y, radius - 4, color);
          }
        });
        c.fillStyle = bands[0];
        c.fillRect(0, flip ? h - 30 : 0, w, 30);
        let trim = 30;
        for (const [color, size] of [
          ["#fff6e2", 5],
          ["#f2b02c", 18],
          ["#1f4fa3", 26],
          ["#fff6e2", 5],
        ] as const) {
          c.fillStyle = color;
          c.fillRect(0, flip ? h - trim - size : trim, w, size);
          trim += size;
        }
      }
      // A lotus in the middle, framed by leaves.
      const x = w / 2,
        y = h / 2;
      for (const turn of [0, TAU / 4, TAU / 2, (TAU * 3) / 4]) {
        c.save();
        c.translate(x, y);
        c.rotate(turn);
        leaf(c, 0, -52, 74, 30, 0, "#0f5a4e", "#8fd3bd");
        c.restore();
      }
      flower(c, x, y, 92, 8, "#fff6e2");
      flower(c, x, y, 84, 8, "#d8382d", "#fff6e2");
      flower(c, x, y, 58, 8, "#f3a59a", "#fff6e2", TAU / 16);
      disc(c, x, y, 25, "#1f4fa3");
      disc(c, x, y, 20, "#f2b02c");
      for (let i = 0; i < 6; i++)
        disc(
          c,
          x + Math.cos((i / 6) * TAU) * 11,
          y + Math.sin((i / 6) * TAU) * 11,
          3,
          "#c62f27",
        );
    },
    belly(c, w, h, random) {
      wash(c, w, h, ["#f2dfae", "#fbf0cf", "#f2dfae"]);
      fibres(c, w, h, random, ["rgba(170,124,58,.16)"], 90);
      edges(c, w, h, "#1f8270", 14);
      c.fillStyle = "#c62f27";
      c.fillRect(17, 0, 5, h);
      c.fillRect(w - 22, 0, 5, h);
    },
    end: ["#f6e6bb", "#c62f27"],
    roughness: 0.7,
    bump: 0,
    landing: {
      pieces: [
        {
          piece: "petal",
          colors: ["#2f6fd0", "#e23a30", "#ffc233", "#fffaf0", "#3a3846"],
          count: 20,
          motion: "flutter",
          size: [0.12, 0.2],
          speed: 1.2,
          lift: 0.95,
          life: 1.6,
          shine: true,
        },
      ],
      decals: [
        { art: "ring", color: "#e8a22c", size: 1.8, life: 0.7, opacity: 0.6 },
      ],
    },
    tone: "petal",
    plain: {
      back: "#1f8270",
      belly: "#f8eac2",
      edge: "#a3251f",
      sign: "#f2b02c",
    },
  },
  {
    value: "mm-yut-celadon",
    shape: "barrel",
    back(c, w, h, random) {
      wash(c, w, h, ["#2c6a5c", "#4b8f7c", "#66a892", "#468974", "#286355"]);
      cracks(c, w, h, random, "rgba(38,86,74,.22)", 1.6);
      for (const y of [h * 0.045, h * 0.955]) {
        c.strokeStyle = "#f6fbf2";
        c.lineWidth = 5;
        for (const offset of [-13, 13]) {
          c.beginPath();
          c.moveTo(0, y + offset);
          c.lineTo(w, y + offset);
          c.stroke();
        }
        for (let i = 0; i < 8; i++)
          disc(c, (i + 0.5) * (w / 8), y, 6, i % 2 ? "#22332f" : "#f6fbf2");
      }
      const cloud = (x: number, y: number, scale: number) => {
        for (const [color, grow] of [
          ["#26403a", 3],
          ["#e2f0de", 0],
        ] as const) {
          disc(c, x - 20 * scale, y, 15 * scale + grow, color);
          disc(c, x, y - 11 * scale, 18 * scale + grow, color);
          disc(c, x + 21 * scale, y, 14 * scale + grow, color);
          c.fillStyle = color;
          c.beginPath();
          c.ellipse(
            x,
            y + 6 * scale,
            34 * scale + grow,
            10 * scale + grow,
            0,
            0,
            TAU,
          );
          c.fill();
        }
        c.strokeStyle = "#3f8170";
        c.lineWidth = 3;
        for (const dx of [-18, 2, 20]) {
          c.beginPath();
          c.arc(x + dx * scale, y - 1, 7 * scale, 0.3, TAU * 0.72);
          c.stroke();
        }
      };
      cloud(w * 0.38, h * 0.18, 1.05);
      cloud(w * 0.64, h * 0.27, 0.8);
      cloud(w * 0.62, h * 0.81, 1.05);
      cloud(w * 0.36, h * 0.73, 0.8);
      // 상감: a crane inside the double ring.
      const x = w / 2,
        y = h / 2;
      c.strokeStyle = "#f6fbf2";
      c.lineWidth = 7;
      c.beginPath();
      c.arc(x, y, 92, 0, TAU);
      c.stroke();
      c.strokeStyle = "#22332f";
      c.lineWidth = 3;
      c.beginPath();
      c.arc(x, y, 82, 0, TAU);
      c.stroke();
      c.fillStyle = "#fbfff8";
      c.beginPath();
      c.moveTo(x - 8, y + 4);
      c.quadraticCurveTo(x - 62, y - 10, x - 66, y - 50);
      c.quadraticCurveTo(x - 30, y - 38, x + 4, y - 16);
      c.quadraticCurveTo(x + 34, y - 46, x + 64, y - 46);
      c.quadraticCurveTo(x + 54, y - 6, x + 14, y + 8);
      c.quadraticCurveTo(x + 12, y + 30, x - 6, y + 38);
      c.quadraticCurveTo(x - 16, y + 20, x - 8, y + 4);
      c.fill();
      c.strokeStyle = "#22332f";
      c.lineWidth = 5;
      for (const [x1, y1, x2, y2] of [
        [-66, -50, -44, -20],
        [-56, -48, -30, -16],
        [64, -46, 44, -14],
        [54, -46, 30, -12],
      ]) {
        c.beginPath();
        c.moveTo(x + x1, y + y1);
        c.lineTo(x + x2, y + y2);
        c.stroke();
      }
      c.strokeStyle = "#fbfff8";
      c.lineWidth = 6;
      c.beginPath();
      c.moveTo(x + 2, y - 12);
      c.quadraticCurveTo(x - 8, y - 44, x + 2, y - 64);
      c.stroke();
      disc(c, x + 2, y - 65, 6, "#d2543f");
      c.strokeStyle = "#22332f";
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(x - 4, y + 34);
      c.lineTo(x - 10, y + 68);
      c.moveTo(x + 2, y + 34);
      c.lineTo(x + 4, y + 68);
      c.stroke();
    },
    belly(c, w, h, random) {
      wash(c, w, h, ["#e3eadb", "#f8faef", "#e3eadb"]);
      cracks(c, w, h, random, "rgba(122,164,148,.22)", 1.6);
      edges(c, w, h, "#7cb39f", 13);
    },
    end: ["#eef3e4", "#69a48f"],
    roughness: 0.2,
    bump: 0,
    landing: {
      pieces: [
        {
          piece: "drop",
          colors: ["#7fd1cc", "#c5f3ea", "#4ea4ab"],
          count: 12,
          motion: "scatter",
          size: [0.035, 0.075],
          speed: 1.05,
          lift: 2.6,
          life: 1.1,
        },
      ],
      decals: [
        { art: "ripple", color: "#3fa6b4", size: 2.5, life: 1.5, opacity: 0.9 },
        {
          art: "ring",
          color: "#8ee0dc",
          size: 1.7,
          life: 1.1,
          delay: 0.18,
          opacity: 0.85,
        },
      ],
    },
    tone: "jade",
    plain: {
      back: "#72ad99",
      belly: "#f3f6e8",
      edge: "#3f7a6a",
      sign: "#f6fbf2",
    },
  },
  {
    value: "mm-yut-najeon",
    shape: "barrel",
    back(c, w, h, random) {
      wash(c, w, h, ["#0d0a12", "#221a28", "#2c2232", "#1f1826", "#0c0911"]);
      const shell = nacre(c, w, h);
      for (let i = 0; i < 120; i++)
        disc(
          c,
          random() * w,
          random() * h,
          0.7 + random() * 1.1,
          "rgba(236,196,110,.55)",
        );
      c.strokeStyle = shell;
      c.lineWidth = 5;
      c.lineCap = "round";
      c.beginPath();
      for (let i = 0; i <= 60; i++) {
        const y = h * (0.05 + (i / 60) * 0.9);
        const x = w / 2 + Math.sin((i / 60) * TAU * 1.5) * 50;
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.stroke();
      for (let i = 0; i < 14; i++) {
        const t = (i + 0.5) / 14;
        const x = w / 2 + Math.sin(t * TAU * 1.5) * 50;
        const side = i % 2 ? 1 : -1;
        leaf(c, x, h * (0.05 + t * 0.9), 44, 15, side * 1.15, shell);
      }
      for (const [x, y, radius] of [
        [0.5, 0.5, 70],
        [0.6, 0.2, 48],
        [0.4, 0.8, 48],
      ]) {
        disc(c, x * w, y * h, radius * 1.04, "#17111d");
        flower(c, x * w, y * h, radius, 12, shell, "#17111d");
        disc(c, x * w, y * h, radius * 0.24, "#f3cf72");
      }
      c.fillStyle = shell;
      for (const y of [8, h - 18]) c.fillRect(0, y, w, 10);
    },
    belly(c, w, h, random) {
      wash(c, w, h, ["#f0dfbf", "#fbf1da", "#f0dfbf"]);
      fibres(c, w, h, random, ["rgba(150,106,60,.13)"], 70);
      edges(c, w, h, "#2a2030", 13);
      c.fillStyle = nacre(c, w, h);
      c.fillRect(16, 0, 5, h);
      c.fillRect(w - 21, 0, 5, h);
    },
    glow(c, w, h) {
      c.fillStyle = "#000000";
      c.fillRect(0, 0, w, h);
      const shell = nacre(c, w, h);
      for (const [x, y, radius] of [
        [0.5, 0.5, 70],
        [0.6, 0.2, 48],
        [0.4, 0.8, 48],
      ])
        flower(c, x * w, y * h, radius, 12, shell, "#000000");
    },
    end: ["#f2e3c6", "#1c1522"],
    roughness: 0.18,
    bump: 0,
    landing: {
      pieces: [
        {
          piece: "chip",
          colors: [
            "#6fe9d4",
            "#b98bff",
            "#ff9ad0",
            "#8ff0b9",
            "#74c2ff",
            "#ffe69a",
          ],
          count: 20,
          motion: "scatter",
          size: [0.06, 0.13],
          speed: 1.3,
          lift: 2.6,
          life: 1.5,
          shine: true,
        },
      ],
      decals: [
        { art: "glow", color: "#c7a6ff", size: 1.9, life: 1, opacity: 0.55 },
        { art: "ring", color: "#6fe9d4", size: 2, life: 0.9, opacity: 0.6 },
      ],
    },
    tone: "shell",
    plain: {
      back: "#1f1726",
      belly: "#f7ebd0",
      edge: "#0d0a12",
      sign: "#9fe9e0",
    },
  },
  {
    value: "mm-yut-ember",
    shape: "round",
    back(c, w, h, random) {
      wash(c, w, h, ["#171012", "#35231f", "#402a24", "#2f1f1c", "#140e10"]);
      for (let i = 0; i < 260; i++) {
        c.fillStyle = i % 2 ? "rgba(0,0,0,.28)" : "rgba(150,112,98,.14)";
        c.fillRect(
          random() * w,
          random() * h,
          6 + random() * 26,
          3 + random() * 9,
        );
      }
      const seed = Math.floor(random() * 1e9);
      for (const [color, width] of [
        ["rgba(214,44,8,.75)", 19],
        ["#ff6a14", 10],
        ["#ffd35a", 4],
      ] as const)
        cracks(c, w, h, yutSkinRandom(seed), color, width);
    },
    belly(c, w, h, random) {
      wash(c, w, h, ["#eec79c", "#fbe8cd", "#eec79c"]);
      fibres(c, w, h, random, ["rgba(150,86,40,.16)"], 80);
      edges(c, w, h, "#4a2a20", 13);
      c.fillStyle = "#f07a26";
      c.fillRect(14, 0, 5, h);
      c.fillRect(w - 19, 0, 5, h);
    },
    glow(c, w, h, random) {
      c.fillStyle = "#000000";
      c.fillRect(0, 0, w, h);
      // Draw the same seed the back drew after its 260 cinders.
      for (let i = 0; i < 260 * 4; i++) random();
      const seed = Math.floor(random() * 1e9);
      for (const [color, width] of [
        ["#5a1200", 19],
        ["#e04a08", 10],
        ["#ffb338", 4],
      ] as const)
        cracks(c, w, h, yutSkinRandom(seed), color, width);
    },
    end: ["#f08a34", "#241817"],
    roughness: 0.86,
    bump: 0.018,
    landing: {
      pieces: [
        {
          piece: "flame",
          colors: ["#ff3d0a", "#ff6a12", "#ff9420"],
          count: 11,
          motion: "rise",
          size: [0.24, 0.5],
          speed: 0.36,
          lift: 0.55,
          life: 0.85,
          shine: true,
        },
        {
          piece: "sparkle",
          colors: ["#ffb02e", "#ff6a1a", "#ffe08a"],
          count: 18,
          motion: "rise",
          size: [0.035, 0.075],
          speed: 0.95,
          lift: 1.5,
          life: 1.4,
          shine: true,
        },
      ],
      decals: [
        { art: "glow", color: "#ff7424", size: 2.1, life: 1.25, opacity: 0.8 },
      ],
    },
    tone: "fire",
    plain: {
      back: "#33211e",
      belly: "#f8e1c2",
      edge: "#120c0d",
      sign: "#ff8a2a",
    },
  },
  {
    value: "mm-yut-galaxy",
    shape: "round",
    back(c, w, h, random) {
      wash(
        c,
        w,
        h,
        ["#151040", "#2b1d74", "#4a2a93", "#1f3c86", "#101c4a"],
        true,
      );
      for (const [x, y, radius, color] of [
        [0.3, 0.26, 120, "255,110,190"],
        [0.7, 0.48, 130, "80,190,255"],
        [0.35, 0.7, 125, "170,110,255"],
        [0.7, 0.88, 100, "90,230,220"],
      ] as const) {
        const cloud = c.createRadialGradient(
          x * w,
          y * h,
          0,
          x * w,
          y * h,
          radius,
        );
        cloud.addColorStop(0, `rgba(${color},.5)`);
        cloud.addColorStop(1, `rgba(${color},0)`);
        c.fillStyle = cloud;
        c.fillRect(0, 0, w, h);
      }
      starlight(c, w, h, random);
    },
    belly(c, w, h) {
      wash(c, w, h, ["#dcd8fa", "#f8f6ff", "#dcd8fa"]);
      edges(c, w, h, "#3a2a86", 13);
      c.fillStyle = "#e7bf5a";
      c.fillRect(15, 0, 4, h);
      c.fillRect(w - 19, 0, 4, h);
    },
    glow(c, w, h, random) {
      c.fillStyle = "#000000";
      c.fillRect(0, 0, w, h);
      starlight(c, w, h, random);
    },
    end: ["#cfc7ff", "#241a66"],
    roughness: 0.3,
    bump: 0,
    landing: {
      pieces: [
        {
          piece: "sparkle",
          colors: ["#ffe17a", "#b59bff", "#7fd6ff", "#ff9fd6"],
          count: 18,
          motion: "scatter",
          size: [0.07, 0.15],
          speed: 1.35,
          lift: 3.1,
          life: 1.6,
          shine: true,
        },
      ],
      decals: [
        { art: "stars", color: "#8f78ff", size: 2.5, life: 1.5, opacity: 0.95 },
        { art: "glow", color: "#6a58e8", size: 1.8, life: 0.9, opacity: 0.55 },
      ],
    },
    tone: "star",
    plain: {
      back: "#2e2078",
      belly: "#f1efff",
      edge: "#151040",
      sign: "#ffe17a",
    },
  },
  {
    value: "mm-yut-dragon",
    shape: "rimmed",
    back(c, w, h) {
      wash(c, w, h, ["#06433f", "#0f7466", "#17917c", "#0d6c60", "#053b38"]);
      const size = 43;
      for (let row = 0; row * size * 0.62 < h + size; row++)
        for (let column = -1; column < 8; column++) {
          const x = (column + (row % 2) / 2) * size;
          const y = h - row * size * 0.62;
          const scale = c.createRadialGradient(x, y - 6, 2, x, y, size * 0.6);
          scale.addColorStop(0, "#37c7a6");
          scale.addColorStop(0.65, "#0f7c6c");
          scale.addColorStop(1, "#06433f");
          c.fillStyle = scale;
          c.beginPath();
          c.arc(x, y, size * 0.56, 0, TAU);
          c.fill();
          c.strokeStyle = "#f6cd60";
          c.lineWidth = 3.5;
          c.beginPath();
          c.arc(x, y, size * 0.56, Math.PI, TAU);
          c.stroke();
        }
      const rim = ((1 - RIM_START) / 2) * h;
      for (const top of [0, h - rim]) {
        const gold = c.createLinearGradient(0, top, 0, top + rim);
        gold.addColorStop(0, "#fff0ad");
        gold.addColorStop(0.35, "#f3bf3e");
        gold.addColorStop(0.75, "#c98718");
        gold.addColorStop(1, "#f7d873");
        c.fillStyle = gold;
        c.fillRect(0, top, w, rim);
        c.strokeStyle = "#8a560c";
        c.lineWidth = 4;
        c.beginPath();
        for (let i = 0; i <= 12; i++) {
          const x = (i / 12) * w;
          const y = top + rim * (i % 2 ? 0.34 : 0.66);
          if (i) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
        c.stroke();
      }
    },
    belly(c, w, h, random) {
      wash(c, w, h, ["#f5e0a0", "#fdf4d2", "#f5e0a0"]);
      fibres(c, w, h, random, ["rgba(180,130,40,.15)"], 70);
      edges(c, w, h, "#e0a52e", 15);
      const rim = ((1 - RIM_START) / 2) * h;
      c.fillStyle = "#e9b440";
      c.fillRect(0, 0, w, rim * 0.6);
      c.fillRect(0, h - rim * 0.6, w, rim * 0.6);
    },
    end: ["#ffe9a0", "#c98718"],
    roughness: 0.3,
    bump: 0.012,
    landing: {
      pieces: [
        {
          piece: "chip",
          colors: ["#ffd347", "#f2a51f", "#fff1b0"],
          count: 16,
          motion: "scatter",
          size: [0.06, 0.12],
          speed: 1.6,
          lift: 2.9,
          life: 1.4,
          shine: true,
        },
      ],
      decals: [
        { art: "ring", color: "#ffbf2b", size: 2.5, life: 0.75, opacity: 1 },
        { art: "glow", color: "#ffc94a", size: 1.8, life: 0.8, opacity: 0.75 },
      ],
      bolts: true,
      finale: [
        { art: "ring", color: "#ffab14", size: 5.6, life: 0.9, opacity: 0.95 },
        { art: "glow", color: "#ffd257", size: 4.4, life: 0.7, opacity: 0.55 },
      ],
    },
    tone: "thunder",
    plain: {
      back: "#0f7466",
      belly: "#fbeec2",
      edge: "#c98718",
      sign: "#f6cd60",
    },
  },
];

const BY_VALUE = new Map(SKINS.map((skin) => [skin.value, skin]));
export const YUT_SKIN_VALUES = SKINS.map((skin) => skin.value);
/** The set for a saved or snapshotted value; undefined throws the wooden set. */
export const yutSkin = (value: unknown) =>
  typeof value === "string" ? BY_VALUE.get(value) : undefined;
