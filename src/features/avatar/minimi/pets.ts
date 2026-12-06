import { MINIMI_HEIGHT } from "./draw";

/**
 * Guardian pets: original front-view pixel art of Korean guardian figures.
 * "." is clear; every other character names a colour of that pet.
 * Generated from hand-tuned drawings; edit the rows directly.
 */
type PetArt = {
  /** bob: hops gently; float: hovers higher; still: a carved figure that sparkles. */
  motion: "bob" | "float" | "still";
  colors: Readonly<Record<string, string>>;
  rows: readonly string[];
};

const PETS: Readonly<Record<string, PetArt>> = Object.freeze({
  // 장승
  "mm-jangseung": {
    motion: "still",
    colors: {
      o: "#262331",
      c: "#c98f5a",
      s: "#a46c41",
      d: "#7f512f",
      b: "#2c2a36",
      h: "#5f5d70",
      k: "#4a4458",
      w: "#fff8e6",
      p: "#efe3c8",
      r: "#d4504a",
    },
    rows: [
      "....oobbbboo....",
      "...obhhbbbbbo...",
      "...obbbbbbbbo...",
      ".oobbbbbbbbbboo.",
      "obbbbbbbbbbbbbbo",
      "obkkkkkkkkkkkkbo",
      ".occcccccccccso.",
      ".ocooccccccooso.",
      ".occcoccccoccso.",
      ".ocswwsccswwsso.",
      ".ocwoowsswoowso.",
      ".ocswwsssswwsso.",
      ".occccsrrscccso.",
      ".ocrccsrrsccrso.",
      ".ococcccccccoso.",
      ".occoooooooocso.",
      ".occowpwpwpocso.",
      ".occcccccccccso.",
      "..occcppppccso..",
      "...ocdpoopcso...",
      "...ocdpoppcso...",
      "...occppopcso...",
      "...occpoppcso...",
      "...occpoopdso...",
      "...occppppdso...",
      "...occppopcso...",
      "...ocdpoopcso...",
      "...occppppcso...",
      "...occcccccso...",
      "....oooooooo....",
    ],
  },
  // 돌하르방
  "mm-dolhareubang": {
    motion: "still",
    colors: {
      o: "#262331",
      g: "#7d8691",
      d: "#5c636d",
      l: "#a5adb6",
      p: "#4b515a",
    },
    rows: [
      "....ooogggdooo....",
      "...ogggggggggdo...",
      "..oggllggpggggdo..",
      "..oglgggggpgggdo..",
      ".odgggggggggpggdo.",
      "..ogggpgggggggdo..",
      ".ogggggggggggggdo.",
      "ogggggggggggggggdo",
      "oddddddddddddddddo",
      ".ooogggggggggdooo.",
      "..oglllglllllgdo..",
      "..oglolglllolgdo..",
      "..oglllglllllgdo..",
      "..opggggllggggdo..",
      "..odgggddddggpdo..",
      "...ogggggggggdo...",
      "...oggoooooogdo...",
      "...ogggggggggdo...",
      "..ogggggggggggdo..",
      ".odlllllllggggpdo.",
      ".odldldldlgggggdo.",
      ".oggpggggggggggdo.",
      ".oggggggllllllldo.",
      ".odggggglldldlddo.",
      "..odggggggggggdo..",
      "...odggpgggggdo...",
      "....oddddddddo....",
    ],
  },
  // 삽살개
  "mm-sapsal": {
    motion: "bob",
    colors: {
      o: "#262331",
      c: "#f2d49b",
      e: "#d9a65a",
      s: "#c89552",
      l: "#fff1cf",
      w: "#ffffff",
      t: "#ec8a97",
    },
    rows: [
      ".........oooooo.........",
      "......oooccccccooo......",
      ".....occclcccclccco.....",
      "....oclcccccccccclco....",
      "....occcccccccccccco....",
      "...osllllllllllllllso...",
      "..oeoslslslsslslslsoeo..",
      ".oeeelclclcllclclcleeeo.",
      ".oeeelcowlcllclwocleeeo.",
      "oeeseosccccccccccsoeseeo",
      "oeeeleocclloollccoeleeeo",
      "oeelesoccllllllccoseleeo",
      "oseesocccloooolcccoseeso",
      ".oeseocccccttcccccoeseo.",
      ".osssoscclcccclccsossso.",
      "..ooocclcccccccclccooo..",
      "..oscsccsccccccsccscso..",
      "...occcccccccccccccco...",
      "...occcsccccccccsccco...",
      "...ossccccccccccccsso...",
      "....oocscscsscscscoo....",
      "....ossssssoosssssso....",
    ],
  },
  // 해태
  "mm-haetae": {
    motion: "bob",
    colors: {
      o: "#262331",
      c: "#fbf0d6",
      s: "#e3c48f",
      d: "#6b4a3a",
      m: "#3b9c8e",
      n: "#9ae6cf",
      k: "#22625b",
      h: "#f6cf66",
      g: "#b8862f",
      w: "#ffffff",
      r: "#d4505c",
      p: "#f4a7a8",
    },
    rows: [
      ".......oooomoomoooo.......",
      "......ommmmohgommmmo......",
      "....oommnmmohgommmmmoo....",
      "...ommmnmmmmmmmnmnmmmmo...",
      "..ommnmmmkkkkkkkkmnmmmmo..",
      "..omnmmmkcccccccckmmnmmo..",
      ".ommmmmkcccccccccckmmnmmo.",
      "ommmnmmccccccccccccmmmmmmo",
      "okmnmmkcwoccccccwocknmmmko",
      ".ommnmccooccccccooccmnmmo.",
      "ommnmmccooccccccooccmmmmmo",
      "okmmmmspccccooccccpsnmmmko",
      ".okmmnmscccoddocccsmmnmko.",
      "..omnmmmscocsscocsmmmmmo..",
      "..okmmmmnssoooossmnmmmko..",
      "...okkmnmmmwrrwnmmmmkko...",
      "....ookmmmmnmmmmmmmkoo....",
      ".....orkkkmmmmmmkkkro.....",
      "....occccckkhhkkccccco....",
      "....occcccccggccccccco....",
      "....occcccccccccccccco....",
      "....oscccccsccscccccso....",
      ".....osccccsccsccccso.....",
      "......occccsccscccco......",
      ".....osscscsccscscsso.....",
      "......osssssssssssso......",
    ],
  },
  // 불가사리
  "mm-bulgasari": {
    motion: "bob",
    colors: {
      o: "#262331",
      i: "#7486a0",
      j: "#55647a",
      h: "#a9c0d3",
      n: "#c7d4e0",
      k: "#3a3d4a",
      y: "#e7a248",
      t: "#7a8da1",
      w: "#f4f1e6",
    },
    rows: [
      ".......o.onno.o.........",
      "......onoonnoono........",
      "....o.onoonnoono.o......",
      "...onoonoonnoonoono.....",
      "...onoononnnnonoono.....",
      "...ononnnoooonnnono.....",
      "..oiiiiiiiiiiiiiiijo....",
      ".oiiiiihiiiiiihiiiijo...",
      ".ojiiihiiiiiiiihiiijo.oo",
      "..oiihiiiiiiiiiiiijo.okk",
      ".oiiiioooiiiioooiiijokkk",
      ".oiiiijowottojowiiijokkk",
      ".oiiiiiiiottoiiiiiijookk",
      "ojiiiiiiiohtoiiiiiiijijo",
      ".oiiiiiiiottoiiiiiijoijo",
      ".oiiiiiiwtttowiiiiiiijo.",
      ".ojiiiiiottttoiiiiijjo..",
      "..ojjjjjiooooijjjjjoo...",
      "...oyyyyiiiiijyyyyo.....",
      "...oyoyyiiiiijoyyyo.....",
      "...oyyoyjjjjjjyoyyo.....",
      "...oyyyyooooooyyyyo.....",
      "..oyyyyyyo..oyyyyyyo....",
    ],
  },
  // 청룡
  "mm-cheongnyong": {
    motion: "float",
    colors: {
      o: "#262331",
      b: "#3d8fd6",
      d: "#2a63a6",
      y: "#f3d77e",
      g: "#d9b453",
      h: "#f7e2a8",
      m: "#7fd0e8",
      c: "#f4f8ff",
      s: "#c9d6ea",
      p: "#ff9e5e",
      w: "#ffffff",
    },
    rows: [
      ".....ohoo............ooho.....",
      "......ohho..........ohho......",
      "......ohho..........ohho......",
      ".....ohhhho.oooooo.ohhhho.....",
      "......oohhoobbbbbboohhoo......",
      "........ohhbbbbbbbbhho........",
      "..oooooobbbbbbbbbbbbbboooooo..",
      ".ommmmmmbbobbbbbbobbbbmmmmmmo.",
      "..oommmmoobbbbbbbboobbmmmmmo..",
      "...oommmbwobbbbbbowbbbmmmmmoo.",
      ".oommmmmbwobbbbbbowbbbmmmmmmmo",
      "ommmmmmmbbbbbbbbbbbbbbmmmmmmmo",
      ".oooommmdbbobbbbobbbbdmmmmmoo.",
      "...ommmmmybbmmmmbbybbmmmmbo...",
      "...yyooyydboooooobbyyooyydo...",
      ".....yy..obwyyyywbbboyyobo....",
      "........obbbggggbbbbbo.odo....",
      ".......obbbbyyyybbbbbbmbo.....",
      ".......obbbbggggbbbbbbbdo.....",
      ".......obbbbyyyybbbbbbdo......",
      ".......odbybpwppbybbbdo.......",
      "........odybppppbybbdo........",
      "...ooooo.odbppppbdddoooo......",
      "..occcccoccdccccdccooccco.....",
      "..occcccccccccccccccccccco....",
      "..occcccccccccccccccccccco....",
      "..osssssccccssssccccsscsso....",
      "...ooooossssoooossssoosoo.....",
    ],
  },
  // 백호
  "mm-baekho": {
    motion: "bob",
    colors: {
      o: "#262331",
      w: "#fbfbff",
      g: "#c5cbe0",
      l: "#ffffff",
      p: "#f3b5c0",
      b: "#4a9be0",
      n: "#e88d9c",
    },
    rows: [
      ".....oo............oo.....",
      "...oowwo..........owwoo...",
      "..owwwwwoooooooooowwwwwo..",
      "..owwpwwowwwoowwwowwpwwo..",
      "..ogwpwwwoowoowoowwwpwgo..",
      "...ogwwwwwowoowowwwwwgo...",
      "....owwwwwwwwwwwwwwwwo....",
      "....owwoowwwwwwwwoowwo....",
      "...owwwwlbwwwwwwblwwwwooo.",
      ".oowwwwwbowwwwwwobwwwwwwwo",
      "ogoowwwwwwwwwwwwwwwwwwooow",
      ".oooowwwwwllnnllwwwwwowwwg",
      "..oggwwwwglloollgwwwwgwwwo",
      "..ooowwwwglollolgwwwwooowo",
      "...oggowwwwwwwwwwwwogwwwwo",
      "....oooowwwwwwwwwwooogwwwo",
      "....owwwwwwwwwwwwwwwwoowwo",
      "....owwwwwwwwwwwwwwwwowogo",
      "....ogwwwwwwwwwwwwwwgoggo.",
      ".....ogoowwwwwwwwoogo.oo..",
      "......owwwwwwwwwwwwo......",
      ".....owwgwgwwwwgwgwwo.....",
      ".....oggggggggggggggo.....",
    ],
  },
  // 주작
  "mm-jujak": {
    motion: "float",
    colors: {
      o: "#262331",
      r: "#e0483c",
      d: "#a42d33",
      a: "#f58b3c",
      y: "#ffd45c",
      f: "#f06a3a",
      w: "#ffffff",
      b: "#f6c65a",
    },
    rows: [
      ".........oyooyyooyo.........",
      "..........oyyyyyyo..........",
      "...........orrrro...........",
      ".....o....owrrrrwo....o.....",
      "...ooro..ororrrroro..oroo...",
      ".oorryro.orrrrrrrro.oryrroo.",
      "odrryryroodrrbbrrdooryryrrdo",
      ".odrrrryroorobborooryrrrrdo.",
      "..oarrrrrrorrrrrrorrrrrrao..",
      ".orrarrrrrrrrrrrrrrrrrrarro.",
      "orrrrarrrrrrraarrrrrrrarrrro",
      "ddarrrarrrrraaaarrrrrarrradd",
      "oooarrrarrrraaaarrrrarrraooo",
      "..orarrrarrraaaarrrarrraro..",
      ".odddarrrrrraaaarrrrrradddo.",
      "..ooodrrrrdraaaardrrrrdooo..",
      ".....oddddodraardoddddo.....",
      "......ooooofaddafooooo......",
      ".........offffffffo.........",
      ".........ofaffffafo.........",
      ".........offfyyfffo.........",
      "........ofyffyyffyfo........",
      "........offffffffffo........",
      "........ofoofyyfoofo........",
      ".........o..offo..o.........",
      ".............oo.............",
    ],
  },
  // 현무
  "mm-hyeonmu": {
    motion: "bob",
    colors: {
      o: "#262331",
      k: "#2f4a4a",
      m: "#4f7a6d",
      g: "#6fa08a",
      e: "#c7b37a",
      b: "#8fae86",
      n: "#7a4fa0",
      v: "#5a3578",
      t: "#e0506a",
      w: "#ffffff",
    },
    rows: [
      "...................oooo....",
      "...........oooooo.onnnno...",
      "........ooonnnnnnoonnono...",
      "......oonnnvvvvvvnnnnnno...",
      ".....onnvvvoooooovvnnnto...",
      "....onvvmmmmmmmmmmovvnot...",
      "...onvmkkkkkggkkkkmmono....",
      "...onkkggkkkgkkkkggknvo....",
      "..onvkkgkkkkkkkkkgkkvmo....",
      "..onkkkkkkkkkkkkkkkkkkooo..",
      ".omnkggkkkggkkkggkkkkkmbbo.",
      ".oknkgkkkkgkkkkgkkkkggkowbo",
      ".okvkkkkkkkkkkkkkkkkgkkbbbb",
      "obeeeeeeeeeeeeeeeeeeeeebooo",
      "obeeeeeeeeeeeeeeeeeeeeebbo.",
      "obbbooooooooooooooooooooo..",
      ".ooo.oo...........oo.......",
      "....obooo........oboo......",
      ".....oo...........oo.......",
    ],
  },
});

export const MINIMI_PET_VALUES = Object.freeze([
  "mm-none",
  ...Object.keys(PETS),
]) as readonly string[];

/** The pet stands on the avatar's ground line, in front of its left side. */
const GROUND = 105;
export const MINIMI_PET_FRAME_MS = 125;

export function minimiPetSize(value: string | undefined) {
  const art = value ? PETS[value] : undefined;
  return art ? { width: art.rows[0].length, height: art.rows.length } : null;
}

/** A pet ends by column 28; one wider than 27 starts left of the avatar's box. */
const petLeft = (width: number) => Math.min(1, 28 - width);

/** The sprite column a pet starts at when it stands beside the avatar. */
export function minimiPetLeft(value: string | undefined) {
  const size = minimiPetSize(value);
  return size ? petLeft(size.width) : null;
}

/**
 * Paints the pet onto an avatar-sized (80×112) canvas. `frame` advances every
 * MINIMI_PET_FRAME_MS; frame 0 is the resting pose used for saved images.
 */
export function drawMinimiPet(
  ctx: CanvasRenderingContext2D,
  value: string | undefined,
  frame = 0,
  origin?: { x: number; y: number },
) {
  const art = value ? PETS[value] : undefined;
  if (!art) return false;
  const width = art.rows[0].length,
    height = art.rows.length;
  const step = Math.floor(frame / 5) % 2;
  const lift =
    art.motion === "still" ? 0 : art.motion === "float" ? 2 + step : step;
  const x = origin?.x ?? petLeft(width);
  const y = origin?.y ?? Math.min(MINIMI_HEIGHT, GROUND) - height - lift;
  art.rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; ) {
      const key = row[dx];
      let run = 1;
      while (row[dx + run] === key) run++;
      if (key !== ".") {
        ctx.fillStyle = art.colors[key];
        ctx.fillRect(x + dx, y + dy, run, 1);
      }
      dx += run;
    }
  });
  const glint = (frame % 24) - 18;
  if (art.motion === "still" && glint >= 0) {
    // A carved guardian glints instead of moving; frame 0 stays plain.
    const spots = [
      [width - 2, 3],
      [-1, Math.floor(height / 2)],
      [width, height - 7],
    ];
    const [sx, sy] = spots[Math.floor(frame / 24) % spots.length];
    const arm = glint === 2 || glint === 3 ? 2 : 1;
    ctx.fillStyle = "#fff4c2";
    ctx.fillRect(x + sx - arm, y + sy, arm * 2 + 1, 1);
    ctx.fillRect(x + sx, y + sy - arm, 1, arm * 2 + 1);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x + sx, y + sy, 1, 1);
  }
  return true;
}
