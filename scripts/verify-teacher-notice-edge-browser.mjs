/**
 * Teacher notice carousel: at rest, no neighbouring slide may show at the
 * viewport edges. Renders the real TeacherNoticeBoard with three solid-colour
 * slides at fractional widths and device scales, then reads the edge pixels.
 * Also checks the phone control rows: every page dot stays visible on the first
 * row and the compact buttons share the second. All data services are mocked; no
 * backend access.
 *
 * --layout runs only the control row check.
 * NOTICE_BOARD_PATH=<file> runs the same checks against another copy.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { tailwindFixtureRuntime } from "./lib/tailwind-build.mjs";

const require = createRequire(import.meta.url);
const { build } = require("esbuild");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const boardPath = path.resolve(
  process.env.NOTICE_BOARD_PATH ||
    path.join(root, "src/pages/teacher/components/TeacherNoticeBoard.tsx"),
);

const colors = { a: [255, 0, 0], b: [0, 255, 0], c: [0, 0, 255] };
const svg = ([r, g, b]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675"><rect width="1200" height="675" fill="rgb(${r},${g},${b})"/></svg>`;
const mocks = {
  state: `export const config={year:2026,semester:2};const search=new URLSearchParams(location.search);export const getNotices=()=>Array.from({length:Number(search.get('count')??3)},(_,i)=>'abc'[i%3]).map((n,i)=>({id:'n'+i,category:'normal',content:'',imageUrl:'/'+n+'.svg',imageWidth:1200,imageHeight:675,noticeOrder:i,developerLogPostId:search.get('linked')??'',createdAt:null}));`,
  auth: `import {config} from 'fixture:state';export const useAuth=()=>({config,configReady:true});`,
  firebase: `export const db={};`,
  firestore: `import {getNotices} from 'fixture:state';export const collection=()=>({}),limit=()=>({}),orderBy=()=>({}),query=()=>({});export const onSnapshot=(_,next)=>{next({docs:getNotices().map(n=>({id:n.id,data:()=>n}))});return()=>{}};`,
  semester: `export const getYearSemester=c=>c;`,
  images: `export const NOTICE_IMAGE_RECOMMENDED_WIDTH=1600;`,
  loading: `import React from 'react';export const InlineLoading=({message})=><p>{message}</p>;`,
  modal: `export default function Modal(){return null}`,
};
const bundle = await build({
  stdin: {
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {MemoryRouter} from 'react-router-dom';
import TeacherNoticeBoard from ${JSON.stringify(boardPath)};
createRoot(document.getElementById('root')).render(<MemoryRouter><section className="teacher-weekly-dashboard" id="box"><TeacherNoticeBoard/></section></MemoryRouter>);`,
    loader: "tsx",
    resolveDir: root,
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "silent",
  plugins: [
    {
      name: "fixture",
      setup(b) {
        b.onResolve({ filter: /^fixture:/ }, (a) => ({
          path: a.path.slice(8),
          namespace: "fixture",
        }));
        b.onResolve(
          {
            filter:
              /firebase\/firestore$|lib\/firebase$|contexts\/AuthContext$|lib\/semesterScope$|lib\/noticeImages$|common\/LoadingState$|\.\/NoticeManagerModal$/,
          },
          (a) => ({
            path:
              a.path === "firebase/firestore"
                ? "firestore"
                : a.path.endsWith("/firebase")
                  ? "firebase"
                  : a.path.endsWith("/AuthContext")
                    ? "auth"
                    : a.path.endsWith("/semesterScope")
                      ? "semester"
                      : a.path.endsWith("/noticeImages")
                        ? "images"
                        : a.path.endsWith("/LoadingState")
                          ? "loading"
                          : "modal",
            namespace: "fixture",
          }),
        );
        b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({
          contents: mocks[a.path],
          loader: "tsx",
          resolveDir: root,
        }));
      },
    },
  ],
});
const css = await fs.readFile(
  path.join(root, "src/pages/teacher/teacherDashboard.css"),
  "utf8",
);
const tailwind = await tailwindFixtureRuntime();
const html = `<!doctype html><meta charset="utf-8"><script>${tailwind}</script><style>${css}body{margin:0}#box{display:block;margin:20px}.fas{display:inline-block;width:1.1em}</style><div id="root"></div><script type="module" src="/app.js"></script>`;
const server = http.createServer((req, res) => {
  const name = req.url.slice(1).replace(".svg", "");
  if (colors[name]) {
    res.setHeader("Content-Type", "image/svg+xml");
    return res.end(svg(colors[name]));
  }
  res.setHeader(
    "Content-Type",
    req.url === "/app.js" ? "text/javascript" : "text/html",
  );
  res.end(req.url === "/app.js" ? bundle.outputFiles[0].text : html);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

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
const browser = await playwright.chromium.launch({
  channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL || "msedge",
  headless: true,
});

const visibleCount = (page) =>
  page.evaluate(
    () =>
      [...document.querySelectorAll(".teacher-notice-board__image")].filter(
        (image) => getComputedStyle(image).visibility === "visible",
      ).length,
  );
// Read the composited screenshot back through a canvas: centre colour and
// the two outermost columns on each side, at mid height.
const samplePixels = (page, png) =>
  page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(
      await (await fetch(`data:image/png;base64,${base64}`)).blob(),
    );
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    const y = Math.round(bitmap.height / 2);
    const at = (x) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)];
    const w = bitmap.width;
    return {
      center: at(Math.round(w / 2)),
      edges: [0, 1, w - 2, w - 1].map((x) => ({ x, rgb: at(x) })),
    };
  }, png.toString("base64"));

// 12 linked notices: the dots once shrank to nothing beside the two labels.
const checkControlRows = async () => {
  const page = await browser.newPage();
  for (const width of [320, 360, 390, 430, 767]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${origin}/?count=12&linked=post`);
    await page.addStyleTag({ content: "#box{margin:0!important}" });
    const controls = page.locator(".teacher-notice-board__controls");
    await controls.waitFor();
    const layout = await controls.evaluate((node) => {
      const box = (element) => element.getBoundingClientRect().toJSON();
      const pagination = node.querySelector(
        ".teacher-notice-board__pagination",
      );
      const named = (name) =>
        [...node.querySelectorAll("button")].find(
          (button) =>
            (button.getAttribute("aria-label") || button.textContent.trim()) ===
            name,
        );
      return {
        bounds: box(node),
        clip: box(pagination),
        dots: [...pagination.children].map(box),
        actions: [
          node.querySelector(".teacher-notice-board__playback"),
          ...["이미지 수정", "연동된 게시물 열기", "순서", "쓰기"].map(named),
        ].map(box),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    const label = `width=${width}`;
    if (process.env.NOTICE_SHOT_DIR) {
      await page.addStyleTag({
        url: "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css",
      });
      await page.evaluate(() =>
        document.fonts.load("900 14px 'Font Awesome 6 Free'"),
      );
      await page.screenshot({
        path: path.join(process.env.NOTICE_SHOT_DIR, `controls-${width}.png`),
      });
    }
    assert.equal(layout.dots.length, 12, label);
    for (const dot of layout.dots) {
      assert.ok(
        dot.width >= 10 &&
          dot.left >= layout.bounds.left - 0.5 &&
          dot.right <= Math.min(layout.clip.right, layout.bounds.right) + 0.5,
        `${label}: every dot is visible ${JSON.stringify(dot)}`,
      );
    }
    const firstRowBottom = Math.max(...layout.dots.map((dot) => dot.bottom));
    const middles = layout.actions.map(({ top, bottom }) => (top + bottom) / 2);
    assert.ok(
      layout.actions.every(({ top }) => top >= firstRowBottom - 0.5),
      `${label}: buttons sit below the dots`,
    );
    // The row needs about 305px; the narrowest phones may wrap once more.
    if (width >= 360)
      assert.ok(
        Math.max(...middles) - Math.min(...middles) <= 2,
        `${label}: buttons share one row ${JSON.stringify(middles)}`,
      );
    assert.ok(layout.overflow <= 0, `${label}: no horizontal overflow`);
  }
  await page.close();
  console.log("PASS teacher notice controls (12 dots visible, 320-767px)");
};

const failures = [];
let cases = 0;
const midSlide = new Set();
const resting = new Set();
const layoutOnly = process.argv.includes("--layout");
try {
  await checkControlRows();
  for (const dpr of layoutOnly ? [] : [1, 1.25, 1.5]) {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 900 },
      deviceScaleFactor: dpr,
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(origin);
    await page.waitForFunction(() => {
      const images = [
        ...document.querySelectorAll(".teacher-notice-board__image"),
      ];
      return (
        images.length === 3 &&
        images.every((image) => image.complete && image.naturalWidth)
      );
    });
    const next = page.getByRole("button", { name: "다음 알림" });
    for (const width of [640, 661.33, 661.5, 662.7, 693.25, 701.6]) {
      await page.evaluate((value) => {
        document.getElementById("box").style.width = `${value}px`;
      }, width);
      for (let step = 0; step < 3; step += 1) {
        if (step > 0) {
          await next.click();
          await page.waitForTimeout(200);
          midSlide.add(await visibleCount(page));
        }
        await page.waitForTimeout(900);
        cases += 1;
        resting.add(await visibleCount(page));
        const box = await page
          .locator(".teacher-notice-board__viewport")
          .boundingBox();
        const { center, edges } = await samplePixels(
          page,
          await page.screenshot({ clip: box }),
        );
        const shown = Object.values(colors).find(
          (rgb) =>
            rgb.reduce(
              (sum, value, i) => sum + Math.abs(value - center[i]),
              0,
            ) < 30,
        );
        assert(shown, `unexpected centre colour ${center}`);
        const own = shown.indexOf(255);
        // A neighbour lowers the slide's own channel and raises another one above
        // the third; edge anti-aliasing against the white page raises both equally.
        const bleed = edges.filter(({ rgb }) =>
          [0, 1, 2]
            .filter((channel) => channel !== own)
            .some(
              (channel) =>
                rgb[own] < 245 && rgb[channel] - rgb[3 - own - channel] > 10,
            ),
        );
        if (bleed.length)
          failures.push(
            `dpr=${dpr} width=${width} step=${step} ${bleed.map(({ x, rgb }) => `x${x}=${rgb}`).join(" ")}`,
          );
      }
      await next.click();
      await page.waitForTimeout(900);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (layoutOnly) process.exit();
for (const failure of failures) console.log(`BLEED ${failure}`);
assert.deepEqual([...resting], [1], "only the active slide is visible at rest");
assert.deepEqual(
  [...midSlide],
  [3],
  "every slide stays visible while the track moves",
);
assert.equal(
  failures.length,
  0,
  `${failures.length} of ${cases} resting frames show a neighbour`,
);
console.log(
  `PASS teacher notice edges (${cases} resting frames, slides visible while moving)`,
);
