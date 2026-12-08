/**
 * A screen must look the same whichever screens were visited before it.
 *
 * Vite copies a stylesheet into every stylesheet that `@import`s it, so a
 * shared file that is included from more than one place lands in several
 * built files. A screen's stylesheet is appended to <head> the first time the
 * screen is opened; a second copy of the shared rules arriving later
 * overrides every screen rule of the same specificity loaded before it, and
 * the page then depends on the order of visits.
 *
 *   node scripts/verify-css-load-order.mjs            the sources (prebuild)
 *   node scripts/verify-css-load-order.mjs --dist     + the build in dist/
 *   node scripts/verify-css-load-order.mjs --browser  + computed styles with
 *       the built stylesheets appended in several visit orders
 *   --dist-dir=<folder>  checks another build instead of dist/
 *   --browser-only       the browser comparison without the build check, to
 *       show what it reports for a build the earlier checks already reject
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const postcss = require("postcss");
const posix = (file) => file.replaceAll("\\", "/");
const relative = (file) => posix(path.relative(root, file));

/**
 * Shared files that are still included from more than one place, each with
 * the reason it is left alone. An entry that no longer applies fails the
 * check, so the list cannot go stale.
 */
const KNOWN_REPEATED_SOURCES = new Map([
  [
    "src/components/common/weplay/weplay.css",
    "student Weplay imports it through its own stylesheet and the game entries import it directly; each portal always loads its copies in one order",
  ],
]);
/** Built files that may share rules: [first prefix, second prefix, source]. */
const KNOWN_REPEATED_BUILT = [
  ["Weplay-", "yongmoHelp-", "src/components/common/weplay/weplay.css"],
];
/**
 * Probe elements (marked data-known-order="<key>") whose styles still depend
 * on the visit order for a reason other than a repeated shared stylesheet.
 * They are reported, not failed, for the listed properties only; a key or a
 * listed property that no longer differs fails the check.
 */
const KNOWN_ORDER_DEPENDENT = new Map([
  [
    "teacher-settings-vs-gsm",
    {
      reason:
        "teacherSettings.css holds teacher-wide sub navigation rules (.teacher-layout …) but loads only with the settings, lesson, quiz and Wis management screens; appended after the question board's stylesheet it wins the ties and narrows that sidebar (docs/reviews/css-load-order-20261208.md, '남은 것')",
      // The sidebar's width and side padding, and the sizes that follow from
      // them. Any other property that differs there still fails.
      properties: [
        "width",
        "inline-size",
        "padding-left",
        "padding-right",
        "padding-inline-start",
        "padding-inline-end",
        "perspective-origin",
        "transform-origin",
      ],
    },
  ],
]);
/** Fewer identical rules than this between two built files is coincidence. */
const SHARED_RULE_LIMIT = 4;

// ---------------------------------------------------------------- sources

function sourceFiles(folder, out = []) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) sourceFiles(file, out);
    else if (/\.(?:css|tsx?|jsx?|mjs)$/.test(entry.name)) out.push(file);
  }
  return out;
}

/** stylesheet -> [{ from, how }] for every include inside src/. */
function stylesheetIncludes() {
  const includes = new Map();
  const add = (from, specifier, how) => {
    const [name, query = ""] = specifier.split(/(?=[?#])/);
    // These hand the text or a URL to the module; nothing is appended.
    if (/[?&](?:inline|raw|url)\b/.test(query)) return;
    // Another host's stylesheet stays a link; nothing is built in.
    if (name.startsWith("//") || name.includes("://")) return;
    let file;
    if (name.startsWith(".")) file = path.resolve(path.dirname(from), name);
    // Vite reads a path that starts with "/" from the project root, and
    // vite.config.ts maps "@" to the same folder.
    else if (name.startsWith("/")) file = path.join(root, name);
    else if (name.startsWith("@/")) file = path.join(root, name.slice(2));
    else {
      // A bare name is a package, except that an @import looks beside the
      // stylesheet first: `@import "portalPage.css"` is the file next to it.
      file = path.resolve(path.dirname(from), name);
      if (how !== "@import" || !fs.existsSync(file)) return;
    }
    const target = relative(file);
    if (!includes.has(target)) includes.set(target, []);
    includes.get(target).push({ from: relative(from), how });
  };
  for (const file of sourceFiles(path.join(root, "src"))) {
    const text = fs.readFileSync(file, "utf8");
    if (file.endsWith(".css")) {
      // A comment can quote an include without making one. CSS at-rule
      // names are case-insensitive.
      for (const match of text
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .matchAll(/@import\s*(?:url\(\s*)?["']?([^"')\s;]+)/gi))
        add(file, match[1], "@import");
    } else {
      // Whole-line comments only: a string may hold "//" or "/*".
      const code = text
        .replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, "")
        .replace(/^[ \t]*\/\/.*$/gm, "");
      assert(
        !/\bimport\.meta\.glob\w*\s*\([^)]*\.css/.test(code),
        `${relative(file)} imports stylesheets with import.meta.glob, which this check does not follow; import them by name`,
      );
      for (const match of code.matchAll(
        /\bimport\s*(?:[\w$*{},\s]+?\bfrom\s*)?(?:\(\s*(?:\/\*[\s\S]*?\*\/\s*)?)?["']([^"'?]+\.css(?:\?[^"']*)?)["']/g,
      ))
        add(file, match[1], "import");
    }
  }
  return includes;
}

function checkSources() {
  const every = stylesheetIncludes();
  // Only stylesheets a module imports, directly or through @import, are
  // built; an @import inside a stylesheet nothing imports copies nothing.
  const built = new Set();
  for (let grew = true; grew; ) {
    grew = false;
    for (const [target, from] of every) {
      if (built.has(target)) continue;
      if (
        from.some((entry) => entry.how === "import" || built.has(entry.from))
      ) {
        built.add(target);
        grew = true;
      }
    }
  }
  const includes = new Map();
  for (const target of built)
    includes.set(
      target,
      every
        .get(target)
        .filter((entry) => entry.how === "import" || built.has(entry.from)),
    );
  const repeated = [];
  for (const [target, from] of includes) {
    if (from.length < 2 || !from.some((entry) => entry.how === "@import"))
      continue;
    repeated.push(target);
    assert(
      KNOWN_REPEATED_SOURCES.has(target),
      `${target} is included from ${from.length} places and at least one is a CSS @import, so the build copies it into several stylesheets:\n` +
        from.map((entry) => `  ${entry.how} in ${entry.from}`).join("\n") +
        "\nKeep a single include (see docs/reviews/css-load-order-20261208.md).",
    );
  }
  for (const target of KNOWN_REPEATED_SOURCES.keys())
    assert(
      repeated.includes(target),
      `${target} is no longer included from several places; remove it from KNOWN_REPEATED_SOURCES`,
    );
  const portalPage = includes.get("src/components/common/portalPage.css") || [];
  assert.deepEqual(
    portalPage.map((entry) => `${entry.how} in ${entry.from}`),
    ["@import in src/assets/index.css"],
    "portalPage.css must be included once, by src/assets/index.css",
  );
  console.log(
    `PASS stylesheet includes: ${includes.size} stylesheets, each built once (${KNOWN_REPEATED_SOURCES.size} documented exception)`,
  );
}

// ------------------------------------------------------------------ build

/** Every rule of a built stylesheet as "at-rules|selector{declarations}". */
function ruleKeys(text) {
  const keys = [];
  postcss.parse(text).walkRules((rule) => {
    const chain = [];
    for (
      let node = rule.parent;
      node && node.type !== "root";
      node = node.parent
    )
      chain.unshift(`@${node.name} ${node.params}`);
    if (chain.some((entry) => /keyframes|font-face/.test(entry))) return;
    const declarations = [];
    rule.each((node) => {
      if (node.type === "decl")
        declarations.push(
          `${node.prop}:${node.value}${node.important ? "!important" : ""}`,
        );
    });
    if (declarations.length)
      keys.push(
        `${chain.join("|")}|${rule.selector}{${declarations.join(";")}}`,
      );
  });
  return keys;
}

function readBuild(dist) {
  const assets = path.join(dist, "assets");
  assert(
    fs.existsSync(path.join(dist, "index.html")),
    `${dist} has no build; run npm run build first`,
  );
  const html = fs.readFileSync(path.join(dist, "index.html"), "utf8");
  const entry = [...html.matchAll(/href="([^"]+\.css)"/g)]
    .map((match) => match[1])
    .filter((href) => !/^https?:/.test(href))
    .map((href) => path.basename(href));
  const styles = fs.readdirSync(assets).filter((name) => name.endsWith(".css"));
  // What each dynamic import appends, in the order the page appends it.
  const visits = [];
  for (const file of fs
    .readdirSync(assets)
    .filter((name) => name.endsWith(".js"))) {
    const text = fs.readFileSync(path.join(assets, file), "utf8");
    const table = text.match(/m\.f\|\|\(m\.f=(\[[^\]]*\])\)/);
    if (!table) continue;
    const deps = JSON.parse(table[1]);
    for (const match of text.matchAll(
      /import\("\.\/([^"]+)"\)(?:\.then\([^)]*\))?,__vite__mapDeps\(\[([\d,]*)\]\)/g,
    )) {
      const css = match[2]
        .split(",")
        .filter(Boolean)
        .map((index) => path.basename(deps[Number(index)]))
        .filter((name) => name.endsWith(".css"));
      if (css.length) visits.push({ from: file, target: match[1], css });
    }
  }
  return { assets, entry, styles, visits };
}

function checkBuild(build) {
  const where = new Map();
  for (const file of build.styles)
    for (const key of new Set(
      ruleKeys(fs.readFileSync(path.join(build.assets, file), "utf8")),
    )) {
      if (!where.has(key)) where.set(key, []);
      where.get(key).push(file);
    }
  const shared = new Map();
  for (const [key, files] of where)
    for (let a = 0; a < files.length; a += 1)
      for (let b = a + 1; b < files.length; b += 1) {
        const pair = [files[a], files[b]].sort().join(" + ");
        if (!shared.has(pair)) shared.set(pair, []);
        shared.get(pair).push(key);
      }
  const failures = [];
  const seenKnown = new Set();
  for (const [pair, keys] of shared) {
    if (keys.length < SHARED_RULE_LIMIT) continue;
    const [first, second] = pair.split(" + ");
    const known = KNOWN_REPEATED_BUILT.find(
      ([a, b]) =>
        (first.startsWith(a) && second.startsWith(b)) ||
        (first.startsWith(b) && second.startsWith(a)),
    );
    if (known) seenKnown.add(known);
    else
      failures.push(
        `${pair}: ${keys.length} identical rules, e.g. ${keys[0].slice(0, 120)}`,
      );
  }
  assert.equal(
    failures.length,
    0,
    `Shared rules were built into more than one stylesheet:\n  ${failures.join("\n  ")}`,
  );
  for (const known of KNOWN_REPEATED_BUILT)
    assert(
      seenKnown.has(known),
      `${known[0]}*.css and ${known[1]}*.css no longer share rules; remove the KNOWN_REPEATED_BUILT entry`,
    );
  // The shared page rules themselves: one built file, the entry stylesheet.
  const holders = [...where]
    .filter(([key]) => key.startsWith("|.ws-page--reading{"))
    .flatMap(([, files]) => files);
  assert.deepEqual(
    holders,
    build.entry,
    "portalPage.css must be built into the entry stylesheet only",
  );
  // Screen stylesheets override the sub navigation too, so it stays in the
  // entry stylesheet: loaded later, it would win or lose by visit order.
  assert.deepEqual(
    [...where]
      .filter(([key]) =>
        key.startsWith("|.teacher-settings-workspace{display:grid;"),
      )
      .flatMap(([, files]) => files),
    build.entry,
    "portalSubNavigation.css must be built into the entry stylesheet only",
  );
  console.log(
    `PASS build: ${build.styles.length} stylesheets, shared page rules only in ${build.entry.join(", ")}, ${build.visits.length} lazy imports read`,
  );
}

// ---------------------------------------------------------------- browser

/**
 * The stylesheet order after opening the lazy imports in `sequence`. An
 * import made by a lazy chunk can only happen once that chunk was loaded, and
 * a stylesheet already in the page is not appended again.
 */
function orderOfVisits(build, sequence) {
  const order = [...build.entry];
  const loaded = new Set();
  const waiting = [...sequence];
  for (let progress = true; waiting.length && progress; ) {
    progress = false;
    for (let index = 0; index < waiting.length; index += 1) {
      const visit = waiting[index];
      const fromEntry = !build.visits.some(
        (other) => other.target === visit.from,
      );
      if (!fromEntry && !loaded.has(visit.from)) continue;
      for (const file of visit.css) if (!order.includes(file)) order.push(file);
      loaded.add(visit.target);
      waiting.splice(index, 1);
      progress = true;
      break;
    }
  }
  return order;
}

function shuffled(list, seed) {
  // mulberry32: the same orders on every run.
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [out[index], out[other]] = [out[other], out[index]];
  }
  return out;
}

/**
 * Elements that carry a shared `ws-*` class next to a screen's own class or
 * a utility: the places where a late copy of the shared rules used to win.
 */
const PROBES = `
<div class="teacher-layout">
  <main class="history-atlas-page">
    <div class="history-atlas">
      <div class="ws-page-tabs history-atlas__subjects"><button aria-pressed="true">한국사</button><button aria-pressed="false">세계사</button></div>
    </div>
    <div class="teacher-sub-workspace-footer">footer</div>
  </main>
  <section class="teacher-sub-workspace teacher-sub-workspace--page gsm-workspace gsm-teacher">
    <aside class="teacher-settings-navigation teacher-sub-navigation gsm-sidebar" data-known-order="teacher-settings-vs-gsm"><div class="teacher-settings-navigation-inner"><div class="teacher-settings-heading"><h2>질문함</h2></div><button type="button" class="teacher-settings-menu-toggle" aria-expanded="true">질문 목록</button><nav class="teacher-settings-sections is-open"><div class="gsm-question-list">질문</div></nav></div></aside>
    <div class="teacher-sub-content gsm-content">
      <header class="ws-page-header gsm-page-header"><div class="gsm-title-line"><h1>문고</h1></div><div class="gsm-tabs-row"><nav class="ws-page-tabs"><button aria-pressed="true">질문함</button><button aria-pressed="false">운영 설정</button></nav></div></header>
    </div>
  </section>
  <section class="wis-stocks">
    <aside class="teacher-settings-navigation teacher-sub-navigation teacher-sub-navigation--tabs"><div class="teacher-settings-navigation-inner"><div class="teacher-settings-heading"><h1>위스피</h1></div><nav class="teacher-settings-sections ws-page-tabs"><button class="teacher-settings-section is-active" aria-pressed="true">종목 관리</button><button class="teacher-settings-section" aria-pressed="false">환전소</button></nav></div></aside>
    <div class="wispi-price-chart__controls"><div class="ws-page-tabs"><button aria-pressed="true">일</button><button aria-pressed="false">주</button></div></div>
    <div class="wis-investment-board__chart-controls"><div class="ws-page-tabs"><button aria-pressed="true">1주</button><button aria-pressed="false">1달</button></div></div>
  </section>
  <section class="teacher-wis-shop"><header class="ws-page-header teacher-wis-shop__heading"><div><span class="teacher-wis-shop__eyebrow">위스 상점</span><h2>상품과 재고</h2></div></header></section>
  <section class="written-exam-analysis">
    <div class="ws-page-header"><h2>정기시험 점수 관리</h2></div>
    <aside class="teacher-settings-navigation teacher-sub-navigation teacher-sub-navigation--tabs written-exam-navigation"><div class="teacher-settings-navigation-inner"><div class="teacher-settings-heading"><h1>정기시험</h1></div><nav class="teacher-settings-sections ws-page-tabs"><button>점수 등록 및 확인</button><button class="is-active" aria-current="page">평가 분석</button></nav></div></aside>
    <div class="written-exam-tab-toolbar"><div class="ws-page-tabs written-exam-kind-tabs"><button aria-selected="true">선택형</button><button>논술형</button></div></div>
    <h2>보고서</h2>
  </section>
  <div class="ws-page-tabs written-score-upload-modes"><div class="written-score-upload-choice"><button role="tab">서답형</button></div></div>
  <section class="quiz-class-analysis"><div class="qca-detail-dialog"><div class="qca-detail-body"><nav class="ws-page-tabs qaa-detail-tabs"><button class="is-active" aria-pressed="true">문항</button><button aria-pressed="false">성취기준</button></nav></div></div></section>
  <div class="avatar-pricing">
    <aside class="teacher-settings-navigation teacher-sub-navigation teacher-sub-navigation--tabs"><div class="teacher-settings-navigation-inner"><div class="teacher-settings-heading"><h1>아바타</h1></div><nav class="teacher-settings-sections ws-page-tabs"><button class="teacher-settings-section is-active">가격</button><button class="teacher-settings-section">상품</button></nav></div></aside>
    <div class="ws-filter-bar avatar-pricing-filters"><label>분류<select><option>전체</option></select></label></div>
  </div>
  <div class="ws-filter-bar teacher-think-filters"><label>학급<select><option>1반</option></select></label></div>
  <div class="ws-page"><div class="mb-4"><div class="ws-page-header"><h1>역사 사전</h1></div><div class="ws-page-tabs" role="group"><button aria-pressed="true">기본 사전</button><button aria-pressed="false">교사 등록</button></div></div></div>
  <div class="history-dictionary-workspace">
    <div class="ws-filter-bar history-dictionary-search-row"><input aria-label="검색"><button>찾기</button></div>
  </div>
  <div class="teacher-floating-action-space teacher-sitemap"><div role="tablist" class="ws-page-tabs"><button role="tab" aria-selected="true">학생</button><button role="tab" aria-selected="false">교사</button></div></div>
  <main class="ws-page ws-page--reading">
    <header class="ws-page-header mb-5"><h1>제목</h1></header>
    <div class="ws-filter-bar mb-4 flex flex-col items-center gap-3"><p>안내</p><div>도구</div></div>
    <div class="ws-page-tabs mt-4"><button aria-pressed="true">하나</button><button>둘</button></div>
    <section class="ws-flat-section mb-6"><h2>구역</h2></section>
    <section class="ws-surface p-4"><h2>표면</h2></section>
  </main>
</div>
<div class="student-layout">
  <main class="history-atlas-page">
    <div class="history-atlas">
      <div class="ws-page-tabs history-atlas__subjects"><button aria-pressed="true">한국사</button><button aria-pressed="false">세계사</button></div>
    </div>
    <div class="teacher-sub-workspace-footer">footer</div>
  </main>
  <section class="teacher-sub-workspace teacher-sub-workspace--page gsm-workspace gsm-student">
    <aside class="teacher-settings-navigation teacher-sub-navigation gsm-sidebar"><div class="teacher-settings-navigation-inner"><div class="teacher-settings-heading"><h2>질문함</h2></div><button type="button" class="teacher-settings-menu-toggle" aria-expanded="true">질문 목록</button><nav class="teacher-settings-sections is-open"><div class="gsm-question-list">질문</div></nav></div></aside>
    <div class="teacher-sub-content gsm-content">
      <header class="ws-page-header gsm-page-header"><div class="gsm-title-line"><h1>문고</h1></div><div class="gsm-tabs-row"><nav class="ws-page-tabs"><button aria-pressed="true">질문함</button><button aria-pressed="false">운영 설정</button></nav></div></header>
    </div>
  </section>
  <section class="student-wispi">
    <header class="ws-page-header student-wispi-header"><h1>위스피</h1></header>
    <nav class="ws-page-tabs"><button aria-pressed="true" aria-current="page">시세</button><button aria-pressed="false">계좌</button></nav>
    <nav class="ws-page-tabs" hidden><button>숨김</button></nav>
    <div class="wispi-price-chart__controls"><div class="ws-page-tabs"><button aria-pressed="true">일</button><button aria-pressed="false">주</button></div></div>
  </section>
  <section class="wis-shop"><header class="ws-page-header wis-shop-header"><h2>주문 내역</h2><button class="wis-shop-button">상점</button></header><div class="ws-page-tabs"><button aria-pressed="true">전체</button><button aria-pressed="false">대기</button></div></section>
  <main class="weplay-page">
    <div class="ws-page-header jumak-entry-heading"><h1>주막</h1></div>
    <div class="ws-page-header rhythm-entry-heading"><div><h1>덩기덕</h1></div></div>
  </main>
  <div class="history-dictionary-workspace"><div class="ws-page-tabs" role="group"><button aria-pressed="true">기본 사전</button><button aria-pressed="false">내 사전</button></div><div class="ws-filter-bar history-dictionary-search-row"><input aria-label="검색"><button>찾기</button></div></div>
  <main class="ws-page ws-page--reading">
    <header class="ws-page-header mb-5"><h1>제목</h1></header>
    <div class="ws-page-header mb-6"><h1>제목</h1></div>
    <div class="ws-filter-bar mb-6"><label>필터<select><option>전체</option></select></label></div>
  </main>
</div>`;

const FREEZE =
  "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}";

function launch() {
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
  return playwright.chromium.launch({
    channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL || "msedge",
    headless: true,
  });
}

async function checkBrowser(build) {
  const { buildPortalDesignFixture } =
    await import("./fixtures/portal-design-bundle.mjs");
  const bundle = await buildPortalDesignFixture();
  const text = new Map(
    build.styles.map((file) => [
      file,
      fs.readFileSync(path.join(build.assets, file), "utf8"),
    ]),
  );
  const forward = build.visits;
  assert(
    forward.length > 20,
    `read only ${forward.length} lazy imports from the build; the chunk format may have changed`,
  );
  const sequences = [
    ["route table order", forward],
    ["reverse order", [...forward].reverse()],
    ...[11, 23, 37, 59].map((seed) => [
      `shuffle ${seed}`,
      shuffled(forward, seed),
    ]),
  ];
  const orders = sequences.map(([name, sequence]) => {
    const order = orderOfVisits(build, sequence);
    for (const file of build.styles)
      if (!order.includes(file)) order.push(file);
    return { name, order };
  });
  assert(
    new Set(orders.map(({ order }) => order.join())).size > 3,
    "the visit sequences did not produce different stylesheet orders",
  );

  const screens = [
    ["probes", "/probes"],
    ["teacher maps", "/?kind=map#/teacher/lesson/maps"],
    ["student maps", "/?kind=map#/student/lesson/maps"],
    ["teacher tabs", "/?kind=tabs#/teacher/settings"],
    ["teacher tree", "/?kind=tree#/teacher/lesson"],
    ["teacher settings", "/?kind=settings#/teacher/settings"],
    ["student note", "/?kind=learning#/student/lesson/note"],
    ["student think cloud", "/?kind=learning#/student/lesson/think-cloud"],
    ["teacher points", "/?kind=wis-management#/teacher/points"],
  ];
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const send = (type, data) => {
      response.setHeader("Content-Type", `${type};charset=utf-8`);
      response.end(data);
    };
    if (pathname === "/probes")
      return send(
        "text/html",
        `<!doctype html><html lang="ko"><meta charset="utf-8"><body><div id="root">${PROBES}</div></body></html>`,
      );
    if (pathname === "/fixture.js") return send("text/javascript", bundle.js);
    // The page gets the built stylesheets below, not the fixture's own.
    if (pathname === "/fixture.css") return send("text/css", "");
    if (pathname === "/tailwind.js") return send("text/javascript", "");
    if (bundle.assets.has(pathname))
      return send("application/json", bundle.assets.get(pathname));
    const asset = path.join(build.assets, path.basename(pathname));
    if (pathname.startsWith("/assets/") && fs.existsSync(asset)) {
      response.end(fs.readFileSync(asset));
      return undefined;
    }
    return send("text/html", bundle.html);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await launch();
  const failures = [];
  /** key -> the properties seen to differ in the places marked with it. */
  const knownSeen = new Map();
  let compared = 0;
  try {
    for (const width of [1280, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        locale: "ko-KR",
        timezoneId: "Asia/Seoul",
        reducedMotion: "reduce",
      });
      await context.route(
        (url) => url.origin !== origin,
        (route) => route.abort(),
      );
      for (const [name, url] of screens) {
        const page = await context.newPage();
        // Applies one stylesheet order to the page as it stands.
        const apply = (order) =>
          page.evaluate(
            ({ sheets, freeze }) => {
              document
                .querySelectorAll("style[data-load-order]")
                .forEach((node) => node.remove());
              for (const css of [...sheets, freeze]) {
                const style = document.createElement("style");
                style.dataset.loadOrder = "";
                style.textContent = css;
                document.head.append(style);
              }
            },
            { sheets: order.map((file) => text.get(file)), freeze: FREEZE },
          );
        await page.addInitScript(
          ({ sheets, freeze }) => {
            const add = () => {
              for (const css of [...sheets, freeze]) {
                const style = document.createElement("style");
                style.dataset.loadOrder = "";
                style.textContent = css;
                document.head.append(style);
              }
            };
            if (document.head) add();
            else
              document.addEventListener("DOMContentLoaded", add, {
                once: true,
              });
          },
          {
            sheets: orders[0].order.map((file) => text.get(file)),
            freeze: FREEZE,
          },
        );
        await page.goto(origin + url, { waitUntil: "load" });
        await page.waitForFunction(
          () => document.querySelector("#root > :not(.ws-boot)"),
          null,
          { timeout: 60000 },
        );
        // Until the page stops changing: lazy panels have settled.
        for (
          let last = "", stable = 0, tries = 0;
          stable < 3 && tries < 60;
          tries += 1
        ) {
          await page.waitForTimeout(200);
          const now = await page.evaluate(() => document.body.innerHTML.length);
          stable = String(now) === last ? stable + 1 : 0;
          last = String(now);
        }
        const read = (baseline) =>
          page.evaluate(
            ({ keep, allowed }) => {
              const nodes = [...document.body.querySelectorAll("*")].filter(
                (node) => !["SCRIPT", "STYLE", "LINK"].includes(node.tagName),
              );
              const snapshot = [];
              for (const node of nodes) {
                for (const pseudo of [null, "::before", "::after"]) {
                  const style = getComputedStyle(node, pseudo);
                  if (pseudo && style.content === "none") continue;
                  const values = [];
                  for (let index = 0; index < style.length; index += 1)
                    values.push(style.getPropertyValue(style[index]));
                  snapshot.push({ node, pseudo, style, values });
                }
              }
              if (keep) {
                window.__loadOrderBaseline = snapshot.map((entry) => ({
                  node: entry.node,
                  pseudo: entry.pseudo,
                  values: entry.values,
                }));
                return { count: snapshot.length, differences: [], known: [] };
              }
              const first = window.__loadOrderBaseline;
              const differences = [];
              const known = [];
              if (first.length !== snapshot.length)
                differences.push(
                  `the page has ${snapshot.length} styled boxes, the first order had ${first.length}`,
                );
              else
                snapshot.forEach((entry, index) => {
                  const before = first[index];
                  if (
                    before.node !== entry.node ||
                    before.pseudo !== entry.pseudo
                  ) {
                    differences.push("the page changed between two orders");
                    return;
                  }
                  const host = entry.node.closest("[data-known-order]");
                  const key = host && host.dataset.knownOrder;
                  const expected = (key && allowed[key]) || [];
                  const changed = [];
                  entry.values.forEach((value, at) => {
                    if (value === before.values[at]) return;
                    if (key) known.push([key, entry.style[at]]);
                    if (!expected.includes(entry.style[at]))
                      changed.push(
                        `${entry.style[at]}: ${before.values[at]} -> ${value}`,
                      );
                  });
                  if (changed.length)
                    differences.push(
                      `<${entry.node.tagName.toLowerCase()} class="${entry.node.getAttribute("class") || ""}">${entry.pseudo || ""} ${changed.slice(0, 4).join("; ")}${changed.length > 4 ? ` (+${changed.length - 4})` : ""}`,
                    );
                });
              return { count: snapshot.length, differences, known };
            },
            {
              keep: baseline,
              allowed: Object.fromEntries(
                [...KNOWN_ORDER_DEPENDENT].map(([key, { properties }]) => [
                  key,
                  properties,
                ]),
              ),
            },
          );
        const first = await read(true);
        assert(first.count > 20, `${name} at ${width}px did not render`);
        for (const { name: orderName, order } of orders.slice(1)) {
          await apply(order);
          await page.waitForTimeout(50);
          const { differences, known } = await read(false);
          for (const [key, property] of known) {
            if (!knownSeen.has(key)) knownSeen.set(key, new Set());
            knownSeen.get(key).add(property);
          }
          compared += 1;
          if (differences.length)
            failures.push(
              `${name} at ${width}px, ${orderName}: ${differences.length} boxes differ\n    ${differences.slice(0, 6).join("\n    ")}`,
            );
        }
        await page.close();
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  assert.equal(
    failures.length,
    0,
    `Computed styles depend on the order the stylesheets were appended:\n  ${failures.join("\n  ")}`,
  );
  for (const key of knownSeen.keys())
    assert(
      KNOWN_ORDER_DEPENDENT.has(key),
      `a probe is marked data-known-order="${key}" without a KNOWN_ORDER_DEPENDENT entry`,
    );
  for (const [key, { reason, properties }] of KNOWN_ORDER_DEPENDENT) {
    assert(
      knownSeen.has(key),
      `the probes marked "${key}" no longer depend on the visit order; remove the KNOWN_ORDER_DEPENDENT entry and the mark`,
    );
    const stale = properties.filter(
      (property) => !knownSeen.get(key).has(property),
    );
    assert.equal(
      stale.length,
      0,
      `the probes marked "${key}" no longer differ in ${stale.join(", ")}; take them off its list`,
    );
    console.log(
      `KNOWN order dependence, not from a repeated stylesheet (${properties.join(", ")}): ${reason}`,
    );
  }
  console.log(
    `PASS load order: ${screens.length} screens at 2 widths, ${orders.length} stylesheet orders, ${compared} comparisons without a difference outside the ${KNOWN_ORDER_DEPENDENT.size} known place`,
  );
}

// -------------------------------------------------------------------- run

const flag = (name) => process.argv.includes(name);
const distArgument = process.argv.find((value) =>
  value.startsWith("--dist-dir="),
);
const dist = path.resolve(root, distArgument ? distArgument.slice(11) : "dist");

if (flag("--browser-only")) {
  await checkBrowser(readBuild(dist));
} else {
  checkSources();
  if (flag("--dist") || flag("--browser") || distArgument) {
    const build = readBuild(dist);
    checkBuild(build);
    if (flag("--browser")) await checkBrowser(build);
  }
}
