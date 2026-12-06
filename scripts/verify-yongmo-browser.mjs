/** 용모파기 screens in a real browser: the actual lobby, table and solo bots; no account or network. */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { build } = require("esbuild");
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
const evidence = path.join(root, "output/yongmo-browser-20261206");
await fs.mkdir(evidence, { recursive: true });
const modulePath = (value) =>
  JSON.stringify(path.join(root, value).replaceAll("\\", "/"));
const harness = `
import React,{useState} from 'react';import{createRoot}from'react-dom/client';
import Game from ${modulePath("src/components/common/weplay/yongmo/YongmoGame.tsx")};
import {YongmoCover} from ${modulePath("src/components/common/weplay/yongmo/YongmoArt.tsx")};
import Opening from ${modulePath("src/components/common/weplay/yongmo/YongmoOpening.tsx")};
import ${modulePath("src/assets/index.css")};import ${modulePath("assets/css/style.css")};
import ${modulePath("src/components/common/portalPage.css")};
import ${modulePath("src/components/common/weplay/weplay-catalog.css")};
import ${modulePath("src/pages/teacher/components/YutManagement.css")};import ${modulePath("src/pages/teacher/ManageWeplay.css")};
const query=new URLSearchParams(location.search);
const qa=window.yongmoQA={calls:[]};
function Multi(){
  const [state,setState]=useState({status:'idle',rooms:[],waiting:null});
  const api={...state,error:'',busy:false,session:null,
    open(){qa.calls.push('open');setState(value=>({...value,status:'ready',rooms:[{id:'r1',host:'김하늘',count:3,size:7},{id:'r2',host:'선생님',count:1,size:10}]}))},
    create(size){qa.calls.push('create:'+size);setState(value=>({...value,waiting:{id:'mine',size,host:true,members:['나']}}))},
    join(id){qa.calls.push('join:'+id);setState(value=>({...value,waiting:{id,size:7,host:false,members:['김하늘','이바다','박산','나']}}))},
    resize(size){qa.calls.push('size:'+size);setState(value=>({...value,waiting:{...value.waiting,size}}))},
    start(){qa.calls.push('start')},
    leave(){qa.calls.push('leave');setState(value=>({...value,waiting:null}))}};
  return <Game playerName='나' multi={api}/>;
}
createRoot(document.getElementById('root')).render(
  query.has('opening')?<main className='ws-page weplay-game-page' tabIndex={-1}><header className='weplay-heading'><h1 tabIndex={-1}>용모파기</h1></header><Opening portal='student' onDenied={()=>{}}/></main>
  :query.has('cover')?<div style={{display:'flex',gap:16,alignItems:'flex-start',padding:8}}><section className='yut-management-preview' style={{width:420,flex:'none'}}><div className='teacher-weplay-preview-cover' data-preview=''><YongmoCover/></div></section>{[158,200,260].map(width=><section className='weplay-catalog' style={{width,flex:'none'}} key={width}><div className='weplay-game-card' data-poster={width}><YongmoCover/><div className='weplay-game-card-body'><h3>용모파기</h3><span className='weplay-game-card-kind'>추리 · 역할 · 1~10인</span></div></div></section>)}</div>
  :<main className='ws-page'>{query.has('multi')?<Multi/>:<Game playerName={query.get('name')||'나'} multi={null}/>}</main>);
`;
const bundled = await build({
  stdin: { contents: harness, loader: "tsx", resolveDir: root },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  target: "es2022",
  outfile: path.join(os.tmpdir(), "yongmo-browser.js"),
  metafile: true,
  loader: {
    ".svg": "dataurl",
    ".png": "dataurl",
    ".webp": "dataurl",
    ".woff2": "dataurl",
    ".woff": "dataurl",
  },
  define: {
    "process.env.NODE_ENV": '"production"',
    "import.meta.env.BASE_URL": '"/"',
  },
  plugins: [
    {
      name: "yongmo-public-assets",
      setup(plugin) {
        plugin.onResolve({ filter: /^\/assets\// }, (args) => ({
          path: args.path,
          external: true,
        }));
        // The opening is checked with a stand-in for the signed-in game: it
        // has the lobby's frame and records the moment it is mounted.
        plugin.onResolve({ filter: /^\.\/YongmoPlay$/ }, () => ({
          path: "yongmo-play",
          namespace: "qa-stub",
        }));
        plugin.onLoad({ filter: /.*/, namespace: "qa-stub" }, () => ({
          contents:
            "import React from 'react';export default function Play(){React.useLayoutEffect(()=>{window.yongmoQA.calls.push('play')},[]);return <div className='yongmo-shell'><div className='yongmo-lobby' data-qa-play=''>게임</div></div>}",
          loader: "tsx",
          resolveDir: root,
        }));
      },
    },
  ],
});
const inputs = Object.keys(bundled.metafile.inputs);
assert(
  !inputs.some((name) => /node_modules[\\/](@firebase|firebase)[\\/]/.test(name)),
  "The game screens must not pull in account or network code",
);
assert(
  !inputs.some((name) => /generative|genai|openai|anthropic/i.test(name)),
  "No model client may be bundled with the game",
);
const js = bundled.outputFiles.find((file) => file.path.endsWith(".js")).text;
const css = bundled.outputFiles
  .find((file) => file.path.endsWith(".css"))
  .text.replace(/^@import .*;$/gm, "");
const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://127.0.0.1").pathname;
  if (pathname === "/qa.js") {
    res.setHeader("Content-Type", "text/javascript");
    return res.end(js);
  }
  if (pathname === "/qa.css") {
    res.setHeader("Content-Type", "text/css");
    return res.end(css);
  }
  if (pathname.startsWith("/assets/")) {
    const target = path.resolve(root, "public", "." + pathname);
    if (!target.startsWith(path.join(root, "public") + path.sep)) {
      res.statusCode = 403;
      return res.end();
    }
    try {
      return res.end(await fs.readFile(target));
    } catch {
      res.statusCode = 404;
      return res.end();
    }
  }
  res.setHeader("Content-Type", "text/html");
  res.end(
    '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/qa.css"><style>*,::before,::after{box-sizing:border-box}body{margin:0;background:#f3f4f6}#root{min-width:0}</style></head><body><div id="root"></div><script type="module" src="/qa.js"></script></body></html>',
  );
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await playwright.chromium.launch({
  channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL || "msedge",
  headless: true,
  // The page asks for music as it opens; the check listens for which recording.
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const errors = [],
  requests = [],
  checks = [];
// A fixed sequence, so every run deals the same game and draws the same faces.
const seededRandom = (seed) => `(() => { let s = ${seed};
  Math.random = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })()`;
const open = async (width, height, query = "", seed = 7) => {
  const page = await browser.newPage({
    viewport: { width, height },
    hasTouch: width < 800,
  });
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("request", (request) => {
    if (!request.url().startsWith(base) && !request.url().startsWith("data:"))
      requests.push(request.url());
  });
  await page.addInitScript(seededRandom(seed));
  // Every recording the game creates is kept, so the check can ask what plays.
  await page.addInitScript(() => {
    const Original = window.Audio;
    window.yongmoAudio = [];
    window.Audio = function (src) {
      const player = new Original(src);
      window.yongmoAudio.push(player);
      return player;
    };
  });
  await page.goto(`${base}/${query}`);
  await page.evaluate(() => document.fonts.ready);
  return page;
};
const shot = (page, name) =>
  page.screenshot({ path: path.join(evidence, `${name}.png`), fullPage: true });
/** The recordings sounding now, once a change of scene has finished fading. */
const sounding = async (page) => {
  await page.waitForTimeout(700);
  return page.evaluate(() =>
    window.yongmoAudio
      .filter((player) => !player.paused && !player.ended)
      .map((player) => player.src.split("/").pop().replace(".mp3", "")),
  );
};
// Leaving a game in progress is asked once more; "머문다" keeps the seat.
// A finished game is left at once.
const leave = async (page, finished = false) => {
  const press = async () => {
    const menu = page.locator(".yongmo-tool.is-menu");
    if (await menu.isVisible()) {
      await menu.click();
      await page
        .locator(".yongmo-menu")
        .getByRole("button", { name: "나가기" })
        .click();
    } else await page.locator(".yongmo-leave").click();
  };
  await press();
  if (finished) return;
  const asked = page.locator(".yongmo-parting");
  await asked.waitFor();
  assert.equal(await page.locator(".yongmo-menu").count(), 0);
  const rows = await asked.locator(".yongmo-buttons").evaluate((row) => {
    const tops = [...row.children].map((item) => item.getBoundingClientRect().top);
    return Math.max(...tops) - Math.min(...tops);
  });
  assert.ok(rows < 2, "the two answers share one row");
  const view = page.viewportSize();
  // The notice fades in over 240ms; the picture should show the settled question.
  await page.waitForTimeout(320);
  await shot(page, `leave-confirm-${view.width}x${view.height}`);
  await asked.getByRole("button", { name: "머문다" }).click();
  assert.equal(await asked.count(), 0);
  await page.locator(".yongmo-table").waitFor();
  await press();
  await asked.getByRole("button", { name: "나간다" }).click();
};
const fits = async (page, label) => {
  const overflow = await page.evaluate(() => {
    const limit = document.documentElement.clientWidth;
    return [...document.querySelectorAll(".yongmo-table *, .yongmo-lobby *")]
      .filter((node) => {
        // The scene is a cropped drawing; only page elements are measured.
        if (!(node instanceof HTMLElement)) return false;
        const box = node.getBoundingClientRect();
        return box.width > 0 && (box.right > limit + 1 || box.left < -1);
      })
      .map((node) => `${node.tagName}.${node.className}`)
      .slice(0, 5);
  });
  assert.deepEqual(overflow, [], `${label}: nothing may leave the viewport`);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll(".yongmo-table button, .yongmo-lobby button")]
      .filter((node) => {
        const box = node.getBoundingClientRect();
        return box.width > 0 && (box.height < 43.5 || box.width < 43.5);
      })
      .map((node) => `${node.className}:${node.textContent}`)
      .slice(0, 5),
  );
  assert.deepEqual(small, [], `${label}: every control is at least 44px`);
  // Short choices never break onto a second line, and no label is cut short.
  const rows = await page.evaluate(() => {
    const broken = [];
    for (const row of document.querySelectorAll(
      ".yongmo-sizes, .yongmo-roles, .yongmo-buttons, .yongmo-strips, .yongmo-top, .yongmo-top-actions, .yongmo-lobby-rooms li",
    )) {
      const boxes = [...row.children]
        .filter((child) => child.tagName !== "LEGEND")
        .map((child) => child.getBoundingClientRect())
        .filter((box) => box.width > 0);
      if (boxes.length < 2) continue;
      const middles = boxes.map((box) => box.top + box.height / 2);
      const least = Math.min(...boxes.map((box) => box.height));
      if (Math.max(...middles) - Math.min(...middles) > least / 2)
        broken.push(`wrapped: ${row.className}`);
    }
    for (const button of document.querySelectorAll(
      ".yongmo-buttons button, .yongmo-sizes button, .yongmo-leave, .yongmo-mine button",
    ))
      if (button.scrollWidth > button.clientWidth + 1)
        broken.push(`cut: ${button.textContent}`);
    return broken;
  });
  assert.deepEqual(rows, [], `${label}: choices stay whole on one line`);
  // On its side, or fullscreen, the game is one screen: the page never scrolls.
  const stage = await page.evaluate(() => {
    const side = innerWidth > innerHeight && innerHeight <= 560;
    const full = !!document.querySelector(".yongmo-shell.is-full");
    if (!side && !full) return null;
    const box = document
      .querySelector(".yongmo-table, .yongmo-lobby")
      .getBoundingClientRect();
    const cut = [...document.querySelectorAll(".yongmo-top, .yongmo-panel, .yongmo-log, .yongmo-lobby-card, .yongmo-notice-close")]
      .map((node) => [node.className, node.getBoundingClientRect()])
      .filter(([, part]) => part.height > 0 && (part.bottom > innerHeight + 1 || part.top < -1))
      .map(([name]) => name);
    return { tall: Math.round(box.height - innerHeight), cut };
  });
  if (stage) {
    assert.equal(stage.tall <= 0, true, `${label}: the stage is no taller than the screen (${stage.tall}px)`);
    assert.deepEqual(stage.cut, [], `${label}: the top row, record and choices are all on screen`);
  }
};
const panel = (page) => page.locator(".yongmo-panel");
const phase = (page) =>
  page.locator(".yongmo-table").getAttribute("data-phase");
const closeNotices = async (page) => {
  for (let step = 0; step < 4; step += 1) {
    const close = page.locator(".yongmo-notice-close");
    if (!(await close.count())) return;
    await close.click();
    await page.waitForTimeout(80);
  }
};

/** Plays one whole solo game the way a player would and returns what happened. */
async function playSolo(page, size, label, capture) {
  await page.getByRole("button", { name: `${size}명`, exact: true }).click();
  if (capture) {
    await shot(page, `${label}-1-lobby`);
    await fits(page, `${label} lobby`);
  }
  await page.getByRole("button", { name: "봇과 판을 벌인다" }).click();
  await page.locator(".yongmo-strips button:not(:disabled)").first().waitFor();
  assert.equal(await page.locator(".yongmo-strips li").count(), size);
  if (capture) {
    await page.waitForTimeout(1500);
    await shot(page, `${label}-2-draw`);
    await fits(page, `${label} draw`);
  }
  await page.locator(".yongmo-strips button:not(:disabled)").last().click();
  await page.locator(".yongmo-reveal").waitFor();
  const role = await page.locator(".yongmo-role-card strong").textContent();
  if (capture) {
    await page.waitForTimeout(600);
    await shot(page, `${label}-3-role`);
    await fits(page, `${label} role`);
  }
  await closeNotices(page);
  const seen = new Set();
  for (let step = 0; step < 80; step += 1) {
    await closeNotices(page);
    const now = await phase(page);
    if (now === "end") break;
    const first = !seen.has(now);
    seen.add(now);
    const main = panel(page).locator("button.is-main");
    if (now === "night") {
      const target = page.locator(".yongmo-seats button").first();
      if (await target.count()) await target.click();
      if (first && capture) {
        await shot(page, `${label}-4-night`);
        await fits(page, `${label} night`);
      }
      const watch = panel(page).getByRole("button", { name: "결과 바로 보기" });
      if (await watch.count()) await watch.click();
      else await main.click();
      if (first && capture) {
        await page.locator(".yongmo-news").waitFor();
        await page.waitForTimeout(500);
        await shot(page, `${label}-5-dawn`);
      }
    } else if (now === "talk") {
      const suspect = panel(page).getByRole("button", { name: "수상하오" });
      if (await suspect.count()) {
        if (first) {
          await page.waitForTimeout(3000);
          if (capture) {
            await shot(page, `${label}-6-talk`);
            await fits(page, `${label} talk`);
          }
          await panel(page).getByRole("button", { name: "밝히오" }).click();
          if (capture) {
            await shot(page, `${label}-7-claim`);
            await fits(page, `${label} claim`);
          }
          await panel(page).getByRole("button", { name: "돌아간다" }).click();
        }
        // The longest row of choices: a shaman telling what a fallen neighbour was.
        if (
          capture &&
          !seen.has("shaman") &&
          (await page.locator(".yongmo-seats .yongmo-stamp").count())
        ) {
          await panel(page).getByRole("button", { name: "밝히오" }).click();
          const shaman = panel(page).getByRole("button", { name: "무당", exact: true });
          if (await shaman.count()) {
            seen.add("shaman");
            await shaman.click();
            await page.locator(".yongmo-seats button").first().click();
            await shot(page, `${label}-7b-shaman`);
            await fits(page, `${label} shaman claim`);
          }
          await panel(page).getByRole("button", { name: "돌아간다" }).click();
        }
        await suspect.click();
        await page.locator(".yongmo-seats button").first().click();
        await main.click();
      }
      await panel(page).getByRole("button", { name: "지목으로" }).click();
    } else if (now === "vote") {
      const target = page.locator(".yongmo-seats button").first();
      if (await target.count()) {
        await target.click();
        if (first && capture) {
          await shot(page, `${label}-8-vote`);
          await fits(page, `${label} vote`);
        }
        await main.click();
      } else await main.click();
      if (first && capture) {
        await page.locator(".yongmo-news").waitFor();
        await page.waitForTimeout(500);
        await shot(page, `${label}-9-tally`);
        await fits(page, `${label} tally`);
      }
    } else if (now === "plea") {
      const mine = panel(page).getByRole("button", { name: "밝히오" });
      if (await mine.count()) {
        // This seat is the accused: its last word is a statement like any other.
        if (capture) {
          await shot(page, `${label}-10-my-plea`);
          await fits(page, `${label} my plea`);
        }
        await mine.click();
        await panel(page).getByRole("button", { name: "말한다" }).click();
        seen.add("pleaded");
      } else {
        await main.waitFor();
        if (first && capture) {
          assert.equal(await page.locator(".yongmo-seats .is-accused").count(), 1);
          assert.equal(await panel(page).locator(".yongmo-plea").count(), 1, "the plea is shown where the choice is made");
          await shot(page, `${label}-10-plea`);
          await fits(page, `${label} plea`);
        }
        await main.click();
      }
    } else if (now === "judge") {
      const jail = panel(page).getByRole("button", { name: "하옥", exact: true });
      if (await jail.count()) {
        if (first && capture) {
          await shot(page, `${label}-11-judge`);
          await fits(page, `${label} judge`);
        }
        await (step % 3 ? jail : panel(page).getByRole("button", { name: "석방", exact: true })).click();
        seen.add("judged");
      } else await main.click();
      if (!seen.has("verdict") && capture) {
        seen.add("verdict");
        await page.locator(".yongmo-news .yongmo-stamp").waitFor();
        await page.waitForTimeout(500);
        await shot(page, `${label}-12-verdict`);
        await fits(page, `${label} verdict`);
      }
    }
    await page.waitForTimeout(60);
  }
  await closeNotices(page);
  assert.equal(await phase(page), "end", `${label}: the game reaches an end`);
  const result = await panel(page).locator("h2").textContent();
  assert.match(result, /마을이 도적을 모두 잡았소|도적이 마을을 차지했소/);
  assert.equal(
    await page.locator(".yongmo-tags b").count() >= size,
    true,
    `${label}: every role is shown at the end`,
  );
  if (capture) {
    await shot(page, `${label}-13-end`);
    await fits(page, `${label} end`);
  }
  return { role, result, seen: [...seen].join(" ") };
}

// The catalogue card and the teacher preview, inside the cards that host them.
const covers = async () => {
  const page = await open(1120, 420, "?cover");
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".yongmo-key-art")].every(
      (image) => image.complete && image.naturalWidth > 0,
    ),
  );
  const posters = await page.evaluate(() =>
    [...document.querySelectorAll("[data-poster] .yongmo-cover")].map(
      (cover) => {
        const box = cover.getBoundingClientRect();
        const title = cover
          .querySelector(".yongmo-title")
          .getBoundingClientRect();
        return {
          ratio: box.width / box.height,
          inside:
            title.left >= box.left + 8 &&
            title.right <= box.right - 8 &&
            title.bottom <= box.bottom - 8 &&
            title.top >= box.top + box.height / 2,
        };
      },
    ),
  );
  assert.equal(posters.length, 3);
  for (const poster of posters) {
    assert.ok(Math.abs(poster.ratio - 0.8) < 0.01, "poster cover is 4:5");
    assert.ok(poster.inside, "poster title stays inside the lower half");
  }
  const covers = await page.evaluate(() =>
    [...document.querySelectorAll(".yongmo-cover")].map((cover) => {
      const box = cover.getBoundingClientRect();
      const art = cover.querySelector("img.yongmo-key-art");
      const picture = art.getBoundingClientRect();
      const ink = cover
        .querySelector(".yongmo-title-ink")
        .getBoundingClientRect();
      const style = getComputedStyle(art);
      return {
        ratio: box.width / box.height,
        filled:
          Math.abs(picture.left - box.left) < 1 &&
          Math.abs(picture.top - box.top) < 1 &&
          Math.abs(picture.width - box.width) < 1 &&
          Math.abs(picture.height - box.height) < 1 &&
          style.objectFit === "cover",
        ink: ink.width,
        inkInside: ink.left >= box.left && ink.right <= box.right,
      };
    }),
  );
  assert.equal(covers.length, 4);
  assert.ok(Math.abs(covers[0].ratio - 4 / 3) < 0.01, "preview cover is 4:3");
  for (const cover of covers) {
    assert.ok(cover.filled, "the cover picture fills its frame");
    assert.ok(cover.ink >= 84 && cover.inkInside, "the brushed title shows");
  }
  checks.push(
    "covers: teacher preview 4:3 and catalogue posters 4:5 at 158/200/260px, picture fills, title shows",
  );
  await shot(page, "cover");
  await page.close();
};
// The Weplay intro comes first on every screen: nothing of the game is mounted
// behind it, it keeps the lobby's outer size, and skipping it or letting it run
// out both lead to the game with the heading focused.
const opening = async () => {
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
    [320, 640],
    [844, 390],
    [568, 320],
  ]) {
    const page = await open(width, height, "?opening");
    const intro = page.locator(".yongmo-opening .weplay-studio-intro");
    await intro.waitFor();
    const skip = intro.getByRole("button", { name: /건너뛰기/ });
    await page.waitForTimeout(1500);
    const before = await page.evaluate(() => {
      const box = (selector) => {
        const rect = document.querySelector(selector).getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
      };
      return {
        intro: box(".weplay-studio-intro"),
        skip: box(".weplay-studio-intro__skip"),
        sound: box(".yongmo-opening > .weplay-music-button"),
        art: box(".weplay-studio-intro__art"),
        words: box(".weplay-studio-intro__wordmarks"),
        played: document.querySelectorAll("[data-qa-play]").length,
        calls: window.yongmoQA.calls.slice(),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollY: window.scrollY,
      };
    });
    const label = `opening ${width}x${height}`;
    assert.equal(before.played, 0, `${label}: the game is not mounted behind the intro`);
    assert.deepEqual(before.calls, [], `${label}: nothing of the game has started`);
    assert.ok(before.scrollWidth <= before.innerWidth, `${label}: no sideways scroll`);
    const inside = (inner, outer) =>
      inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5 &&
      inner.top >= outer.top - 0.5 && inner.bottom <= outer.bottom + 0.5;
    for (const part of ["skip", "sound", "art", "words"])
      assert.ok(inside(before[part], before.intro), `${label}: ${part} stays inside the intro`);
    assert.ok(before.art.width >= 72, `${label}: the emblem is drawn (${before.art.width}px)`);
    assert.ok(before.words.bottom <= before.skip.top || before.words.right <= before.skip.left,
      `${label}: the skip button does not cover the wordmark`);
    assert.ok(before.sound.bottom <= before.skip.top, `${label}: sound and skip buttons are apart`);
    assert.ok(before.skip.height >= 44 && before.sound.height >= 40, `${label}: touch-sized buttons`);
    // A phone on its side shows the whole intro without scrolling.
    if (height <= 560)
      assert.ok(before.intro.bottom <= before.innerHeight + 0.5 || before.intro.height <= before.innerHeight,
        `${label}: the intro is no taller than the screen`);
    await shot(page, `opening-${width}x${height}`);
    await skip.focus();
    await page.keyboard.press("Enter");
    await page.locator("[data-qa-play]").waitFor();
    const after = await page.evaluate(() => {
      const rect = document.querySelector("[data-qa-play]").getBoundingClientRect();
      return {
        width: rect.width,
        height: rect.height,
        intro: document.querySelectorAll(".weplay-studio-intro").length,
        calls: window.yongmoQA.calls.slice(),
      };
    });
    await page.waitForFunction(() => document.activeElement?.tagName === "H1");
    assert.equal(after.intro, 0, `${label}: the intro is gone after skipping`);
    assert.deepEqual(after.calls, ["play"], `${label}: the game is mounted once`);
    assert.ok(Math.abs(after.width - before.intro.width) < 1, `${label}: the game keeps the intro's width`);
    assert.ok(Math.abs(after.height - before.intro.height) < 1,
      `${label}: the game keeps the intro's height (${before.intro.height} → ${after.height})`);
    await page.close();
  }
  // Left alone, the intro ends by itself.
  const page = await open(390, 844, "?opening");
  await page.locator(".weplay-studio-intro").waitFor();
  await page.locator("[data-qa-play]").waitFor({ timeout: 8000 });
  assert.deepEqual(await page.evaluate(() => window.yongmoQA.calls), ["play"]);
  // Escape skips it as well.
  const keyed = await open(1280, 900, "?opening");
  await keyed.locator(".weplay-studio-intro__skip").focus();
  await keyed.keyboard.press("Escape");
  await keyed.locator("[data-qa-play]").waitFor({ timeout: 1500 });
  await page.close();
  await keyed.close();
  checks.push(
    "opening: Weplay intro first at 1280x900/390x844/320x640/844x390/568x320, game not mounted behind it, same outer size, skip·Escape·time-out lead to the game with the heading focused",
  );
};
// YONGMO_ONLY=320x640,568x320 plays just those screens, for a quick look;
// YONGMO_ONLY=cover checks only the covers, YONGMO_ONLY=opening only the intro.
const only = (process.env.YONGMO_ONLY || "").split(",").filter(Boolean);
try {
  const phases = new Set();
  for (const [width, height, size] of [
    [1280, 900, 8],
    [768, 1024, 10],
    [390, 844, 10],
    [390, 844, 5],
    [320, 640, 10],
    [320, 640, 6],
    // Phones on their side.
    [844, 390, 10],
    [667, 375, 8],
    [568, 320, 6],
  ]) {
    if (only.length && !only.includes(`${width}x${height}`)) continue;
    const label = `${width}x${height}-${size}p`;
    const page = await open(width, height, "", width + size);
    const played = await playSolo(page, size, label, true);
    for (const name of played.seen.split(" ")) phases.add(name);
    checks.push(`${label}: ${played.role} → ${played.result} (${played.seen})`);
    // "한 판 더" deals a new game on the same table.
    await panel(page).getByRole("button", { name: "한 판 더" }).click();
    await page.locator(".yongmo-strips button:not(:disabled)").first().waitFor();
    await leave(page);
    await page.locator(".yongmo-lobby").waitFor();
    await page.close();
  }
  if (only.length) {
    if (only.includes("cover")) await covers();
    if (only.includes("opening")) await opening();
    console.log(checks.join("\n"));
    console.log("일부 화면만 검사했습니다 (YONGMO_ONLY).");
    await browser.close();
    server.close();
    process.exit(0);
  }
  for (const name of ["night", "talk", "vote", "plea", "judge", "judged"])
    assert.equal(phases.has(name), true, `a played game reached "${name}"`);

  // The menu of a narrow screen, and fullscreen on a phone and on a desk.
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [1280, 800],
  ]) {
    const label = `full-${width}x${height}`;
    const page = await open(width, height, "", 99);
    await page.locator(".yongmo-lobby .yongmo-tool.is-full").click();
    await page.locator(".yongmo-shell.is-full").waitFor();
    await shot(page, `${label}-1-lobby`);
    await fits(page, `${label} lobby`);
    await page.getByRole("button", { name: "10명", exact: true }).click();
    await page.getByRole("button", { name: "봇과 판을 벌인다" }).click();
    await page.locator(".yongmo-strips button:not(:disabled)").first().waitFor();
    await page.waitForTimeout(1200);
    await shot(page, `${label}-2-draw`);
    await fits(page, `${label} draw`);
    await page.locator(".yongmo-strips button:not(:disabled)").last().click();
    await page.locator(".yongmo-reveal").waitFor();
    await page.waitForTimeout(700);
    await shot(page, `${label}-3-role`);
    await fits(page, `${label} role`);
    await closeNotices(page);
    assert.equal(await page.locator(".yongmo-shell.is-full .yongmo-table").count(), 1, "the game stays fullscreen from lobby to table");
    await shot(page, `${label}-4-night`);
    await fits(page, `${label} night`);
    const menu = page.locator(".yongmo-tool.is-menu");
    if (await menu.isVisible()) {
      await menu.click();
      await page.locator(".yongmo-menu").waitFor();
      await shot(page, `${label}-5-menu`);
      await fits(page, `${label} menu`);
      await page.keyboard.press("Escape");
      assert.equal(await page.locator(".yongmo-menu").count(), 0, "Escape closes the menu");
    }
    await page.locator(".yongmo-table .yongmo-tool.is-full").click();
    await page.waitForFunction(() => !document.querySelector(".yongmo-shell.is-full"));
    await page.close();
  }

  // The music follows the scene, one recording at a time, and can be turned off.
  {
    const page = await open(1100, 800, "", 5);
    assert.deepEqual(await sounding(page), ["draw"], "the lobby plays the draw music");
    await page.getByRole("button", { name: "8명", exact: true }).click();
    await page.getByRole("button", { name: "봇과 판을 벌인다" }).click();
    await page.locator(".yongmo-strips button:not(:disabled)").last().click();
    await page.locator(".yongmo-reveal").waitFor();
    assert.deepEqual(await sounding(page), ["night"], "the role is shown under the night music");
    const heard = new Set(["draw", "night"]);
    for (let step = 0; step < 60; step += 1) {
      const notice = await page.locator(".yongmo-notice").getAttribute("aria-label").catch(() => null);
      const now = await phase(page);
      const playing = await sounding(page);
      assert.equal(playing.length <= 1, true, `one recording at a time: ${playing}`);
      const stamp = (await page.locator(".yongmo-news .yongmo-stamp").count())
        ? await page.locator(".yongmo-news .yongmo-stamp").textContent()
        : "";
      const expected =
        notice === "판결" ? (stamp === "하옥" ? "jail" : "free")
        : notice === "아침 소식" ? "day"
        : notice === "지목 결과" ? null
        : notice ? null
        : now === "night" ? "night" : now === "talk" ? "day" : now === "vote" ? "vote"
        : now === "plea" || now === "judge" ? "plea" : null;
      if (expected) {
        assert.deepEqual(playing, [expected], `${notice || now} plays ${expected}`);
        heard.add(expected);
      }
      if (now === "end" && !notice) break;
      if (notice) {
        await page.locator(".yongmo-notice-close").click();
        continue;
      }
      const main = panel(page).locator("button.is-main");
      const seat = page.locator(".yongmo-seats button").first();
      if (now === "talk") {
        const pass = panel(page).getByRole("button", { name: "넘기오" });
        if (await pass.count()) await pass.click();
        await panel(page).getByRole("button", { name: "지목으로" }).click();
      } else if (now === "plea" && (await panel(page).getByRole("button", { name: "침묵" }).count()))
        await panel(page).getByRole("button", { name: "침묵" }).click();
      else {
        if ((now === "night" || now === "vote") && (await seat.count())) await seat.click();
        await main.first().waitFor();
        await main.first().click();
      }
      await page.waitForTimeout(60);
    }
    for (const name of ["draw", "night", "day", "vote", "plea"])
      assert.equal(heard.has(name), true, `the ${name} music was heard`);
    assert.equal(heard.has("jail") || heard.has("free"), true, "a verdict cue was heard");
    const ending = await sounding(page);
    assert.equal(ending.length <= 1 && ["jail", "free"].includes(ending[0] ?? "jail"), true, `the end plays a closing cue: ${ending}`);
    // Off is off at once, stays off in a new scene, and is remembered.
    await page.locator(".yongmo-top-actions .yongmo-tool.is-sound").click();
    assert.deepEqual(await sounding(page), [], "sound off stops the music");
    assert.equal(await page.evaluate(() => localStorage.getItem("westory.weplay.musicMuted")), "true");
    await leave(page, true);
    await page.locator(".yongmo-lobby").waitFor();
    assert.deepEqual(await sounding(page), [], "sound stays off in the lobby");
    await page.locator(".yongmo-lobby .yongmo-tool.is-sound").click();
    assert.deepEqual(await sounding(page), ["draw"], "sound on brings the lobby music back");
    checks.push(`music: ${[...heard].join(" ")}`);
    await page.close();
  }
  // Every size plays through from several deals without an error.
  for (const size of [5, 6, 7, 8, 9, 10]) {
    for (const seed of [11, 23]) {
      const page = await open(1100, 800, "", seed * size);
      const played = await playSolo(page, size, `quick-${size}-${seed}`, false);
      checks.push(`${size}명/${seed}: ${played.role} → ${played.result}`);
      await page.close();
    }
  }
  {
    const page = await open(390, 844, "?multi");
    await page.getByRole("button", { name: "여럿이 하기" }).click();
    await page.locator(".yongmo-lobby-rooms li").first().waitFor();
    await shot(page, "multi-1-rooms");
    await fits(page, "rooms");
    await page.getByRole("button", { name: "들어간다" }).first().click();
    await page.locator(".yongmo-members").waitFor();
    await shot(page, "multi-2-waiting-guest");
    await fits(page, "waiting guest");
    await page.getByRole("button", { name: "방에서 나간다" }).click();
    await page.getByRole("button", { name: "방을 만든다" }).click();
    await shot(page, "multi-3-waiting-host");
    await fits(page, "waiting host");
    assert.deepEqual(await page.evaluate(() => window.yongmoQA.calls), [
      "open",
      "join:r1",
      "leave",
      "create:7",
    ]);
    await page.close();
  }
  await covers();
  await opening();
  assert.deepEqual(requests, [], "The solo game makes no request");
  assert.deepEqual(errors, [], "No page or console error");
  await fs.writeFile(
    path.join(evidence, "checks.txt"),
    checks.join("\n") + "\n",
  );
  console.log(checks.join("\n"));
  console.log(`용모파기 화면 검사 통과 · 증거: ${evidence}`);
} finally {
  await browser.close();
  server.close();
}
