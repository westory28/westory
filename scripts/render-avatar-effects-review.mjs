/** Review sheets for the 2026-11-29 wardrobe and wings, 4x nearest-neighbour; no server access. */
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { createRequire } from "node:module";
import { build } from "esbuild";
const root = process.cwd(),
  require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require("playwright");
} catch {
  playwright = require(
    process.env.PLAYWRIGHT_MODULE_PATH ||
      path.join(
        os.homedir(),
        ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright",
      ),
  );
}
const output =
  process.env.AVATAR_ART_EVIDENCE_DIR ||
  path.join(root, "output/avatar-effects-20261129/review");
const catalog = JSON.parse(
  await fs.readFile(path.join(root, "functions/avatarCatalog.json"), "utf8"),
);
const added = catalog.items.filter((item) => Array.isArray(item.effects));
const poses = [
  ["mm-idle", null, "기본"],
  ["mm-wave", null, "인사"],
  ["mm-cheer", null, "응원"],
  ["mm-idle", { crouch: 3, body: [1, 2], head: [2, 2] }, "웅크림"],
  ["mm-cheer", { body: [-1, 0], head: [-2, -1], feet: [0, 3] }, "점프"],
];
// Context garments so each item is seen in a plausible outfit.
const context = {
  girl: {
    hairStyle: "mm-bob",
    top: "mm-hanbok-plain-jeogori",
    bottom: "mm-hanbok-silk-chima",
    shoes: "mm-hanbok-flower-red",
  },
  boy: {
    hairStyle: "mm-parted",
    top: "mm-hanbok-plain-jeogori",
    bottom: "mm-hanbok-plain-baji",
    shoes: "mm-hanbok-jipsin",
  },
};
const modern = {
  girl: { top: "mm-school-white", bottom: "mm-skirt-navy", shoes: "mm-loafers" },
  boy: {
    top: "mm-school-white",
    bottom: "mm-school-shorts",
    shoes: "mm-sneakers-white",
  },
};
const sheets = [];
for (const item of added) {
  const cells = [];
  for (const character of ["girl", "boy"]) {
    const fantasy = !/^mm-(goguryeo|joseon|daehan)-/.test(item.value);
    const base = { ...(fantasy ? modern : context)[character] };
    for (const [pose, motion, label] of poses)
      cells.push({
        look: { character, ...base, pose, [item.slot]: item.value },
        motion,
        label: `${character === "girl" ? "여" : "남"} · ${label}`,
      });
  }
  sheets.push({
    file: `item-${item.slot}-${item.value.replace(/^mm-/, "")}.png`,
    title: item.label,
    columns: poses.length,
    cells,
  });
}
// Wings with raised arms, long rear hair and every motion extreme.
const wingCells = [];
for (const item of added.filter((entry) => entry.accessoryGroup === "wings"))
  for (const [character, hairStyle] of [
    ["girl", "mm-long"],
    ["boy", "mm-crop"],
  ])
    for (const [pose, motion, label] of [
      ["mm-cheer", null, "응원"],
      ["mm-wave", null, "인사"],
      ["mm-cheer", { crouch: 3, body: [1, 2] }, "응원 웅크림"],
    ])
      wingCells.push({
        look: {
          character,
          ...modern[character],
          hairStyle,
          pose,
          accessory: item.value,
        },
        motion,
        label: `${item.label} · ${label}`,
      });
sheets.push({
  file: "wings-raised-arms.png",
  title: "날개 · 팔 올린 자세",
  columns: 6,
  cells: wingCells,
});
const set = (file, title, looks) =>
  sheets.push({
    file,
    title,
    columns: 6,
    cells: looks.flatMap(([character, look]) =>
      poses.slice(0, 3).map(([pose, motion, label]) => ({
        look: { character, ...context[character], ...look, pose },
        motion,
        label: `${character === "girl" ? "여" : "남"} · ${label}`,
      })),
    ),
  });
set("set-goguryeo.png", "고구려 저고리 + 주름치마 + 조우관", [
  [
    "girl",
    {
      hairStyle: "mm-parted",
      top: "mm-goguryeo-dot-jeogori",
      bottom: "mm-goguryeo-pleated-chima",
    },
  ],
  [
    "boy",
    {
      top: "mm-goguryeo-dot-jeogori",
      bottom: "mm-hanbok-plain-baji",
      accessory: "mm-goguryeo-jougwan",
    },
  ],
]);
set("set-gugunbok.png", "구군복 + 전립", [
  [
    "boy",
    {
      top: "mm-joseon-gugunbok",
      accessory: "mm-joseon-jeollip",
      bottom: "mm-hanbok-baji-indigo",
      shoes: "mm-hanbok-mokhwa",
    },
  ],
  [
    "boy",
    {
      hairStyle: "mm-ash-cloud",
      skinTone: "mm-tan",
      top: "mm-joseon-gugunbok",
      accessory: "mm-joseon-jeollip",
      bottom: "mm-hanbok-plain-baji",
      shoes: "mm-hanbok-mokhwa",
    },
  ],
]);
set("set-hwarot.png", "활옷 + 칠보 화관", [
  [
    "girl",
    {
      hairStyle: "mm-parted",
      top: "mm-joseon-hwarot",
      accessory: "mm-joseon-chilbo-hwagwan",
      bottom: "mm-hanbok-silk-chima",
    },
  ],
  [
    "girl",
    {
      hairStyle: "mm-high-bun",
      skinTone: "mm-peach",
      top: "mm-joseon-hwarot",
      accessory: "mm-joseon-chilbo-hwagwan",
      bottom: "mm-hanbok-chima-red",
    },
  ],
]);
set("set-daeryebok.png", "대한제국 문관 대례복", [
  [
    "boy",
    {
      top: "mm-daehan-daeryebok",
      bottom: "mm-trousers-cocoa",
      shoes: "mm-loafers",
    },
  ],
  [
    "boy",
    {
      hairStyle: "mm-side-sweep",
      skinTone: "mm-deep",
      top: "mm-daehan-daeryebok",
      bottom: "mm-school-joggers",
      shoes: "mm-loafers",
    },
  ],
]);
const { outputFiles } = await build({
  stdin: {
    contents: `
import {drawMinimi} from './src/features/avatar/minimi/draw';
import {defaultAvatarLook} from './src/features/avatar/catalog';
window.sheet=({title,columns,cells})=>{
 const S=4,W=80*S,H=112*S,cw=W+16,ch=H+40,top=44;
 const c=document.createElement('canvas');c.width=columns*cw;c.height=top+Math.ceil(cells.length/columns)*ch;
 const ctx=c.getContext('2d');ctx.imageSmoothingEnabled=false;ctx.fillStyle='#eef1f4';ctx.fillRect(0,0,c.width,c.height);
 ctx.fillStyle='#172b3a';ctx.font='bold 22px "Malgun Gothic",sans-serif';ctx.fillText(title,12,30);
 const s=document.createElement('canvas');s.width=80;s.height=112;const p=s.getContext('2d');
 cells.forEach(({look,motion,label},i)=>{
  drawMinimi(p,{...defaultAvatarLook(look.character),...look},motion?{motion}:{});
  const x=(i%columns)*cw+8,y=top+Math.floor(i/columns)*ch;
  ctx.fillStyle='#ffffff';ctx.fillRect(x,y,W,H);ctx.drawImage(s,x,y,W,H);
  ctx.fillStyle='#334155';ctx.font='15px "Malgun Gothic",sans-serif';ctx.fillText(label,x+4,y+H+24);
 });
 return c.toDataURL('image/png');
};`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  write: false,
  platform: "browser",
  format: "esm",
});
const server = http.createServer((req, res) =>
  req.url === "/bundle.js"
    ? res
        .writeHead(200, { "Content-Type": "text/javascript" })
        .end(outputFiles[0].contents)
    : res
        .writeHead(200, { "Content-Type": "text/html" })
        .end('<meta charset="utf-8"><script type="module" src="/bundle.js"></script>'),
);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await playwright.chromium.launch({
  headless: true,
  channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL || "msedge",
});
try {
  const page = await browser.newPage();
  await page.route("**/*", (r) =>
    r.request().url().startsWith(origin) ? r.continue() : r.abort(),
  );
  await page.goto(origin);
  await page.waitForFunction(() => typeof window.sheet === "function");
  await fs.mkdir(output, { recursive: true });
  const only = process.argv.slice(2);
  for (const spec of sheets) {
    if (only.length && !only.some((name) => spec.file.includes(name))) continue;
    const data = await page.evaluate((value) => window.sheet(value), spec);
    await fs.writeFile(
      path.join(output, spec.file),
      Buffer.from(data.split(",")[1], "base64"),
    );
  }
  console.log(`Rendered ${sheets.length} review sheets into ${output}`);
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
