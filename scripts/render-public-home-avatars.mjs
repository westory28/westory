/**
 * Snapshot a few minimi looks for the public home with the exact runtime painter.
 *
 * The login page must not load the avatar engine/catalog chunks (~130 KB) or extra
 * image files. Each look is painted once in a headless browser, reduced to an
 * indexed PNG and embedded as a data URL, so the page makes no avatar requests.
 *
 *   node scripts/render-public-home-avatars.mjs          regenerate
 *   node scripts/render-public-home-avatars.mjs --check  verify the file is current
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const target = path.join(
  root,
  "src/components/public-home/publicHomeAvatars.ts",
);

// Coherent outfits only: school uniforms, a Joseon look with matching hair
// ornament, and the newer wing accessory. Values must exist in the catalog.
const LOOKS = [
  {
    id: "school-girl",
    label: "동복 후드를 입고 손 인사하는 미니미",
    look: {
      character: "girl",
      expression: "mm-bright",
      hairStyle: "mm-ponytail",
      hairTone: "mm-chestnut",
      pose: "mm-wave",
      top: "mm-school-hoodie",
      bottom: "mm-school-joggers",
      shoes: "mm-sneakers-white",
      accessory: "mm-ribbon",
    },
  },
  {
    id: "school-boy",
    label: "안경을 쓰고 응원하는 미니미",
    look: {
      character: "boy",
      skinTone: "mm-peach",
      expression: "mm-determined",
      hairStyle: "mm-crop",
      hairTone: "mm-ink",
      pose: "mm-cheer",
      top: "mm-school-halfzip",
      bottom: "mm-school-joggers",
      shoes: "mm-sneakers-navy",
      accessory: "mm-glasses",
    },
  },
  {
    id: "joseon-girl",
    label: "쪽진 머리에 비녀를 꽂은 한복 미니미",
    look: {
      character: "girl",
      skinTone: "mm-peach",
      expression: "mm-smile",
      hairStyle: "mm-joseon-jjokjin",
      hairTone: "mm-ink",
      pose: "mm-idle",
      top: "mm-hanbok-plum",
      bottom: "mm-hanbok-chima-jade",
      shoes: "mm-hanbok-flower-red",
      accessory: "mm-joseon-okbinyeo",
    },
  },
  {
    id: "wing-boy",
    label: "깃털 날개를 단 미니미",
    look: {
      character: "boy",
      skinTone: "mm-tan",
      expression: "mm-sparkle",
      hairStyle: "mm-cloud-crop",
      hairTone: "mm-brown",
      pose: "mm-wave",
      top: "mm-star-hoodie",
      bottom: "mm-jeans",
      shoes: "mm-running-mint",
      accessory: "mm-wings-angel",
    },
  },
];

const hash = (value) => createHash("sha256").update(value).digest("hex");
const sourceNames = [
  "scripts/render-public-home-avatars.mjs",
  "functions/avatarCatalog.json",
  "src/features/avatar/catalog.ts",
  ...(await fs.readdir(path.join(root, "src/features/avatar/minimi")))
    .filter((name) => name.endsWith(".ts"))
    .sort()
    .map((name) => "src/features/avatar/minimi/" + name),
];
const sourceHash = hash(
  (
    await Promise.all(
      sourceNames.map(async (file) =>
        (await fs.readFile(path.join(root, file), "utf8")).replaceAll(
          "\r\n",
          "\n",
        ),
      ),
    )
  ).join("\n\u0000\n"),
);

const catalog = JSON.parse(
  await fs.readFile(path.join(root, "functions/avatarCatalog.json"), "utf8"),
);
for (const { id, look } of LOOKS) {
  for (const [slot, value] of Object.entries(look)) {
    if (slot === "character") continue;
    const item = catalog.items.find(
      (entry) => entry.slot === slot && entry.value === value,
    );
    assert(item, `${id}: unknown ${slot} ${value}`);
    assert(
      item.characters.includes(look.character),
      `${id}: ${value} does not fit ${look.character}`,
    );
  }
}

if (process.argv.includes("--check")) {
  const current = await fs.readFile(target, "utf8");
  assert(
    current.includes(`sources sha256 ${sourceHash}`),
    "Regenerate public home avatars after minimi renderer/catalog changes: node scripts/render-public-home-avatars.mjs",
  );
  console.log(`PASS public home avatars match the renderer (${LOOKS.length})`);
  process.exit(0);
}

const sharp = createRequire(path.join(root, "functions/package.json"))("sharp");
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

const bundle = await build({
  stdin: {
    contents: `
import {drawMinimi,MINIMI_WIDTH,MINIMI_HEIGHT} from './src/features/avatar/minimi/engine';
import {defaultAvatarLook} from './src/features/avatar/catalog';
window.paint=(look)=>{
 const canvas=document.createElement('canvas');canvas.width=MINIMI_WIDTH;canvas.height=MINIMI_HEIGHT;
 drawMinimi(canvas.getContext('2d'),{...defaultAvatarLook(look.character),...look});
 return {width:MINIMI_WIDTH,height:MINIMI_HEIGHT,png:canvas.toDataURL('image/png')};
};`,
    loader: "ts",
    resolveDir: root,
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  define: { "import.meta.env.BASE_URL": '"/"' },
});
const server = http.createServer((req, res) => {
  if (req.url === "/stage.js")
    return res
      .writeHead(200, { "Content-Type": "text/javascript" })
      .end(bundle.outputFiles[0].contents);
  res
    .writeHead(200, { "Content-Type": "text/html" })
    .end(
      '<!doctype html><meta charset="utf-8"><script type="module" src="/stage.js"></script>',
    );
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await playwright.chromium.launch({
  headless: true,
  channel:
    process.env.PLAYWRIGHT_BROWSER_CHANNEL ||
    (process.platform === "win32" ? "msedge" : undefined),
});
const rendered = [];
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    route.request().url().startsWith(origin) ? route.continue() : route.abort(),
  );
  await page.goto(origin);
  await page.waitForFunction(() => typeof window.paint === "function");
  for (const entry of LOOKS) {
    const { width, height, png } = await page.evaluate(
      (look) => window.paint(look),
      entry.look,
    );
    const source = Buffer.from(png.split(",")[1], "base64");
    // Pixel art has few colours: a palette PNG keeps every pixel exact and tiny.
    const indexed = await sharp(source)
      .png({ palette: true, colours: 256, dither: 0, effort: 10 })
      .toBuffer();
    const [a, b] = await Promise.all(
      [source, indexed].map((bytes) =>
        sharp(bytes).raw().ensureAlpha().toBuffer(),
      ),
    );
    const bytes = a.equals(b) ? indexed : source;
    rendered.push({ ...entry, width, height, bytes });
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
}

const body = rendered
  .map(
    ({ id, label, width, height, bytes }) => `  {
    id: ${JSON.stringify(id)},
    label: ${JSON.stringify(label)},
    width: ${width},
    height: ${height},
    src: "data:image/png;base64,${bytes.toString("base64")}",
  },`,
  )
  .join("\n");
await fs.mkdir(path.dirname(target), { recursive: true });
await fs.writeFile(
  target,
  `/* Generated by scripts/render-public-home-avatars.mjs — do not edit by hand.
 * Exact snapshots of the runtime minimi painter, embedded so the public home
 * loads no avatar engine, catalog or image file. sources sha256 ${sourceHash}
 */
export type PublicHomeAvatar = {
  id: string;
  label: string;
  width: number;
  height: number;
  src: string;
};

export const PUBLIC_HOME_AVATARS: readonly PublicHomeAvatar[] = [
${body}
];
`,
);
console.log(
  rendered.map(({ id, bytes }) => `${id}: ${bytes.length} bytes`).join("\n"),
);
