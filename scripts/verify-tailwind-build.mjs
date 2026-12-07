/**
 * Tailwind is built into the stylesheet at build time; the Play CDN runtime
 * that used to generate it in the browser is gone. This check keeps the two
 * equal and catches the one thing a build can get wrong where the runtime
 * could not: a class name the scanner never saw.
 *
 *   node scripts/verify-tailwind-build.mjs            source checks (prebuild)
 *   node scripts/verify-tailwind-build.mjs --browser  adds the browser checks
 *
 * Browser checks compare against the Play CDN runtime 3.4.17 itself. Its file
 * is read from TAILWIND_CDN_RUNTIME_PATH or the temp folder and is downloaded
 * once when missing; pages under test never leave localhost.
 *   --dist=<folder>   compare a finished `vite build` output (default: dist)
 *   --evidence=<dir>  where screenshots of differing screens are written
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import {
  buildTailwindCss,
  classNamesOf,
  declarationsOf,
  loadTailwindConfig,
  root,
  tailwindFixtureScript,
} from "./lib/tailwind-build.mjs";
import {
  assembledClassNames,
  equalRankRivals,
  exactTokens,
  rivalry,
  rivalryTable,
  sameRank,
  sourceFiles,
} from "./lib/tailwind-source-scan.mjs";

const require = createRequire(import.meta.url);
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const option = (name) =>
  process.argv.find((value) => value.startsWith(`--${name}=`))?.split("=")[1];
const CDN_VERSION = "3.4.17";
const failures = [];
const fail = (title, lines = []) => failures.push([title, lines]);

// 1. The runtime is gone and the build is wired in one place.
const indexHtml = read("index.html");
assert(
  !/cdn\.tailwindcss\.com/.test(indexHtml),
  "index.html must not load or preconnect to the Tailwind CDN",
);
const packageJson = JSON.parse(read("package.json"));
assert.equal(
  packageJson.devDependencies.tailwindcss,
  CDN_VERSION,
  "tailwindcss stays pinned to the version the site was written against",
);
assert.equal(
  JSON.parse(read("package-lock.json")).packages["node_modules/tailwindcss"]
    .version,
  CDN_VERSION,
);
const mainImports = [...read("src/main.tsx").matchAll(/^import .*$/gm)].map(
  (match) => match[0],
);
assert.equal(
  mainImports.at(-1),
  'import "./assets/tailwind.css";',
  "main.tsx imports tailwind.css last so it follows every entry stylesheet",
);
const files = sourceFiles();
const stylesheets = [];
(function collect(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) collect(file);
    else if (entry.name.endsWith(".css")) stylesheets.push(file);
  }
})(path.join(root, "src"));
stylesheets.push(path.join(root, "assets/css/style.css"));
for (const file of stylesheets) {
  const directives = fs
    .readFileSync(file, "utf8")
    .match(/@(?:tailwind|apply|layer|screen)\b|theme\(/g);
  const isEntry = file.endsWith(path.join("src", "assets", "tailwind.css"));
  assert(
    isEntry ? directives?.length === 3 : !directives,
    `${path.relative(root, file)}: Tailwind directives live in src/assets/tailwind.css only`,
  );
}
const config = await loadTailwindConfig();
assert.deepEqual(config.theme, { extend: {} });
assert.deepEqual(config.plugins, []);

// 2. Every class name written out in the source has its rules in the build.
const css = await buildTailwindCss();
const built = classNamesOf(css);
const builtDeclarations = new Set(declarationsOf(css));
const tokens = exactTokens(files);
const exactCss = await buildTailwindCss({ exactTokens: tokens });
const missingDeclarations = declarationsOf(exactCss).filter(
  (line) => !builtDeclarations.has(line),
);
if (missingDeclarations.length)
  fail(
    "Rules the browser runtime would have produced are missing from the build",
    missingDeclarations,
  );

// 3. No class name is glued together at run time.
const safelisted = new Set(
  (config.safelist ?? []).filter((entry) => typeof entry === "string"),
);
for (const name of safelisted)
  assert(built.has(name), `safelist entry "${name}" produces no rule`);
const reviewed = JSON.parse(read("scripts/fixtures/tailwind-reviewed.json"));
const assembled = assembledClassNames(files, built).filter(
  (line) =>
    !reviewed.assembledNotClassNames.some((entry) =>
      line.replace(/:\d+:/, ":").startsWith(entry),
    ),
);
if (assembled.length)
  fail(
    "Class names assembled from pieces (write the full names, or add them to safelist in tailwind.config.js; if the string is not a class name, list it in scripts/fixtures/tailwind-reviewed.json)",
    assembled,
  );

// 4. Two classes of equal rank on one element: the alphabet picks the winner.
const table = rivalryTable(css);
const rivals = equalRankRivals(files, table);
const unreviewed = rivals.filter(
  (entry) =>
    !reviewed.equalRankRivals.some(
      (known) =>
        known.file === entry.file &&
        known.pair === entry.pair &&
        known.winner === entry.winner,
    ),
);
if (unreviewed.length)
  fail(
    "Two classes on one element set the same property with equal rank. The later name in the alphabet wins, whatever the order in className. Put them in separate branches of the condition, or, if the winner shown is the intended one, record it in scripts/fixtures/tailwind-reviewed.json",
    unreviewed.map(
      (entry) =>
        `${entry.file}:${entry.line}: ${entry.pair} [${entry.shared}] winner: ${entry.winner}`,
    ),
  );

const summary = {
  cssBytes: css.length,
  classNames: built.size,
  sourceTokens: tokens.size,
  reviewedRivals: rivals.length - unreviewed.length,
};

async function cdnRuntime() {
  const file =
    process.env.TAILWIND_CDN_RUNTIME_PATH ||
    path.join(os.tmpdir(), "westory-qa-tailwind.js");
  if (!fs.existsSync(file)) {
    const response = await fetch(`https://cdn.tailwindcss.com/${CDN_VERSION}`, {
      signal: AbortSignal.timeout(30000),
    });
    assert(response.ok, `Tailwind CDN returned HTTP ${response.status}`);
    assert.equal(new URL(response.url).origin, "https://cdn.tailwindcss.com");
    fs.writeFileSync(file, await response.text());
  }
  const text = fs.readFileSync(file, "utf8");
  assert(
    text.includes(`"${CDN_VERSION}"`) && text.includes("text/tailwindcss"),
    `${file} is not the Tailwind Play CDN runtime ${CDN_VERSION}`,
  );
  return text;
}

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

// Nothing may move while two pictures are compared.
const FREEZE =
  "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}video,canvas,iframe{visibility:hidden!important}";
// The browser scales a photograph from a copy whose size depends on the
// moment it was decoded, and the two variants reach that moment with
// different layouts, so the same file comes out a few pixels apart. Every
// <img> box is already compared through its computed styles; for the
// pictures taken of the page the photograph is moved out of its box, which
// keeps the box, its corners, border and shadow.
const EMPTY_IMAGES = "img{object-position:200vw 200vh!important}";

/** Read in the page: the stylesheet Tailwind supplied, and what came of it. */
const snapshot = () => {
  const styles = [...document.head.querySelectorAll("style")];
  const tailwind =
    styles.find((style) => style.dataset.westoryTailwind) ||
    styles.filter((style) => style.textContent.includes("--tw-")).at(-1);
  const names = [];
  const computed = [];
  const classLists = new Set();
  const describe = (element) =>
    `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""}${
      typeof element.className === "string" && element.className
        ? `.${element.className.trim().split(/\s+/).slice(0, 4).join(".")}`
        : ""
    }`;
  for (const element of document.querySelectorAll("body, body *")) {
    if (element.classList.length) classLists.add([...element.classList].join(" "));
    for (const pseudo of [null, "::before", "::after"]) {
      const style = getComputedStyle(element, pseudo);
      if (pseudo && style.content === "none") continue;
      let text = "";
      for (let index = 0; index < style.length; index += 1) {
        const name = style[index];
        // Custom properties are bookkeeping; only what they produce matters.
        if (!name.startsWith("--")) text += `${name}:${style.getPropertyValue(name)};`;
      }
      names.push(describe(element) + (pseudo ?? ""));
      computed.push(text);
    }
  }
  return {
    tailwindCss: tailwind?.textContent ?? "",
    names,
    computed,
    classLists: [...classLists],
    height: document.documentElement.scrollHeight,
  };
};

async function browserChecks() {
  const runtime = await cdnRuntime();
  const browser = await launch();
  const evidence =
    option("evidence") ||
    fs.mkdtempSync(path.join(os.tmpdir(), "westory-tailwind-build-"));
  fs.mkdirSync(evidence, { recursive: true });
  try {
    await sameRulesAsRuntime(browser, runtime);
    const compared = [];
    await compareScreens(browser, runtime, evidence, compared);
    summary.screens = compared.length;
    summary.evidence = evidence;
  } finally {
    await browser.close();
  }
}

/**
 * Hand the runtime every class name of the build at once and compare what it
 * writes with the build, declaration by declaration and in the same order.
 */
async function sameRulesAsRuntime(browser, runtime) {
  const context = await browser.newContext();
  await context.route("**/*", (route) =>
    new URL(route.request().url()).pathname === "/tailwind.js"
      ? route.fulfill({ contentType: "text/javascript", body: runtime })
      : route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html><head><script src="/tailwind.js"></script></head><body><div id="probe"></div></body></html>',
        }),
  );
  const page = await context.newPage();
  await page.goto("http://tailwind.test/");
  await page.evaluate((names) => {
    document.getElementById("probe").className = names;
  }, [...built].join(" "));
  await page.waitForFunction(
    () =>
      [...document.head.querySelectorAll("style")].some((style) =>
        style.textContent.includes("--tw-"),
      ),
    null,
    { timeout: 120000 },
  );
  let runtimeCss = "";
  for (let stable = 0; stable < 4; ) {
    await page.waitForTimeout(250);
    const now = await page.evaluate(
      () => [...document.head.querySelectorAll("style")].at(-1).textContent,
    );
    stable = now === runtimeCss ? stable + 1 : 0;
    runtimeCss = now;
  }
  await context.close();
  const ours = declarationsOf(css);
  const theirs = declarationsOf(runtimeCss);
  // The build may add vendor-prefixed fallbacks; it may not lose or reorder.
  let cursor = 0;
  const lost = [];
  for (const line of theirs) {
    const found = ours.indexOf(line, cursor);
    if (found === -1) lost.push(line);
    else cursor = found + 1;
  }
  if (lost.length)
    fail(
      "The build differs from the Play CDN runtime for the same class names (missing or out of order)",
      lost,
    );
  summary.runtimeDeclarations = theirs.length;
  summary.buildDeclarations = ours.length;
  summary.buildOnlyDeclarations = ours.length - theirs.length + lost.length;
}

function serve(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }),
    ),
  );
}

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

/** The same build twice: as built, and with Tailwind handed back to the runtime. */
async function distVariants(runtime) {
  const dist = path.resolve(root, option("dist") || "dist");
  if (!fs.existsSync(path.join(dist, "index.html"))) return null;
  const html = fs.readFileSync(path.join(dist, "index.html"), "utf8");
  const sheet = html.match(/href="(\/assets\/main-[^"]+\.css)"/)?.[1];
  assert(sheet, "the build has one entry stylesheet");
  const sheetText = fs.readFileSync(path.join(dist, sheet), "utf8");
  const start = sheetText.search(
    /\*,\s*:{1,2}before,\s*:{1,2}after\s*\{\s*--tw-border-spacing-x/,
  );
  assert(start > 0, "the entry stylesheet contains Tailwind's reset");
  // Nothing but Tailwind may follow Tailwind's first rule.
  const tail = classNamesOf(sheetText.slice(start));
  const foreign = [...tail].filter((name) => !built.has(name));
  assert.deepEqual(
    foreign,
    [],
    "Tailwind must be the last block of the entry stylesheet",
  );
  const variant = (useRuntime) =>
    serve((request, response) => {
      const pathname = decodeURIComponent(
        new URL(request.url, "http://localhost").pathname,
      );
      const send = (type, body) => {
        response.setHeader("Content-Type", type);
        response.end(body);
      };
      if (pathname === "/__tailwind-runtime.js")
        return send("text/javascript", runtime);
      if (pathname === "/" || pathname === "/index.html")
        return send(
          "text/html",
          useRuntime
            ? html.replace(
                "<title>",
                '<script defer src="/__tailwind-runtime.js"></script><title>',
              )
            : html,
        );
      if (useRuntime && pathname === sheet)
        return send("text/css", sheetText.slice(0, start));
      const file = path.join(dist, pathname);
      if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        response.statusCode = 404;
        return response.end();
      }
      send(
        TYPES[path.extname(file)] || "application/octet-stream",
        fs.readFileSync(file),
      );
    });
  return { build: await variant(false), runtime: await variant(true) };
}

/** The logged-in portal fixture twice, differing only in who supplies Tailwind. */
async function fixtureVariants(runtime) {
  const { buildPortalDesignFixture } = await import(
    "./fixtures/portal-design-bundle.mjs"
  );
  const bundle = await buildPortalDesignFixture();
  const variant = (tailwindScript) =>
    serve((request, response) => {
      const pathname = new URL(request.url, "http://localhost").pathname;
      const table = {
        "/fixture.js": ["text/javascript", bundle.js],
        "/fixture.css": ["text/css", bundle.css],
        "/tailwind.js": ["text/javascript", tailwindScript],
      };
      const [type, data] = bundle.assets.has(pathname)
        ? ["application/json", bundle.assets.get(pathname)]
        : table[pathname] || ["text/html", bundle.html];
      response.setHeader("Content-Type", `${type};charset=utf-8`);
      response.end(data);
    });
  return {
    build: await variant(tailwindFixtureScript(css)),
    runtime: await variant(runtime),
  };
}

/**
 * Decodes both pictures in the browser and counts the pixels that differ:
 * `rounding` for those within one step of 255 on every channel, which the
 * same page rasterized twice also shows along antialiased edges, and
 * `visible` for the rest.
 */
async function differingPixels(page, shots) {
  const helper = await page.context().newPage();
  try {
    return await helper.evaluate(async (sources) => {
      const [first, second] = await Promise.all(
        sources.map(async (source) => {
          const image = new Image();
          image.src = `data:image/png;base64,${source}`;
          await image.decode();
          return image;
        }),
      );
      if (first.width !== second.width || first.height !== second.height)
        return {
          sizes: `${first.width}x${first.height} and ${second.width}x${second.height}`,
        };
      let visible = 0;
      let rounding = 0;
      const box = [Infinity, Infinity, -1, -1];
      for (let top = 0; top < first.height; top += 2000) {
        const height = Math.min(2000, first.height - top);
        const canvas = new OffscreenCanvas(first.width, height);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        const read = (image) => {
          context.clearRect(0, 0, first.width, height);
          context.drawImage(image, 0, -top);
          return context.getImageData(0, 0, first.width, height).data;
        };
        const a = read(first);
        const b = read(second);
        for (let index = 0; index < a.length; index += 4) {
          const step = Math.max(
            Math.abs(a[index] - b[index]),
            Math.abs(a[index + 1] - b[index + 1]),
            Math.abs(a[index + 2] - b[index + 2]),
            Math.abs(a[index + 3] - b[index + 3]),
          );
          if (!step) continue;
          if (step === 1) {
            rounding += 1;
            continue;
          }
          visible += 1;
          const x = (index / 4) % first.width;
          const y = top + Math.floor(index / 4 / first.width);
          box[0] = Math.min(box[0], x);
          box[1] = Math.min(box[1], y);
          box[2] = Math.max(box[2], x);
          box[3] = Math.max(box[3], y);
        }
      }
      return { visible, rounding, box: box.join(","), pixels: first.width * first.height };
    }, shots.map((shot) => shot.toString("base64")));
  } finally {
    await helper.close();
  }
}

async function compareScreens(browser, runtime, evidence, compared) {
  const dist = await distVariants(runtime);
  const fixture = await fixtureVariants(runtime);
  const screens = [];
  if (dist)
    for (const size of [
      [390, 844],
      [820, 1180],
      [1366, 768],
    ])
      screens.push({ pair: dist, url: "/", size, name: `public-entry-${size[0]}` });
  else
    console.warn(
      "No build output to compare; run `npm run build` first or pass --dist=<folder>. Only fixture screens are compared.",
    );
  for (const [kind, hash] of [
    ["map", "#/teacher/lesson/maps"],
    ["map", "#/student/lesson/maps"],
    ["tabs", "#/teacher/settings"],
    ["tree", "#/teacher/lesson"],
    ["settings", "#/teacher/settings"],
    ["learning", "#/student/lesson/note"],
    ["learning", "#/student/lesson/think-cloud"],
    ["wis-management", "#/teacher/points"],
  ])
    for (const size of [
      [390, 844],
      [1366, 768],
    ])
      screens.push({
        pair: fixture,
        url: `/?kind=${kind}${hash}`,
        size,
        name: `${kind}-${hash.split("/")[1]}-${size[0]}`,
      });

  const open = async (origin, screen, runtimeSuppliesTailwind) => {
    const context = await browser.newContext({
      viewport: { width: screen.size[0], height: screen.size[1] },
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    // Nothing outside this machine: both variants lose the same requests.
    await context.route(
      (url) => url.origin !== origin,
      (route) => route.abort(),
    );
    // Demo recordings start playing at their own pace; neither variant gets them.
    await context.route(
      (url) => /\.(?:mp4|webm)$/.test(url.pathname),
      (route) => route.abort(),
    );
    const page = await context.newPage();
    await page.goto(origin + screen.url, { waitUntil: "load" });
    try {
      await page.waitForFunction(
        (needsRuntimeStyle) =>
          document.querySelector("#root > :not(.ws-boot)") &&
          (!needsRuntimeStyle ||
            [...document.head.querySelectorAll("style")].some((style) =>
              style.textContent.includes("--tw-"),
            )),
        runtimeSuppliesTailwind,
        { timeout: 60000 },
      );
    } catch (cause) {
      throw new Error(
        `${screen.name}: the ${runtimeSuppliesTailwind ? "runtime" : "build"} variant did not render`,
        { cause },
      );
    }
    await page.addStyleTag({ content: FREEZE });
    // Until readings in a row agree: lazy panels and the runtime's rebuilds
    // have settled.
    const settle = async () => {
      let last = "";
      for (let stable = 0, tries = 0; stable < 3 && tries < 60; tries += 1) {
        await page.waitForTimeout(250);
        const now = await page.evaluate(
          () =>
            document.body.innerHTML.length +
            ":" +
            [...document.head.querySelectorAll("style")]
              .map((style) => style.textContent.length)
              .join(","),
        );
        stable = now === last ? stable + 1 : 0;
        last = now;
      }
    };
    await settle();
    // Walk down the page once so everything that appears on scroll has
    // appeared in both variants before they are compared.
    await page.evaluate(async () => {
      for (
        let y = 0;
        y < document.documentElement.scrollHeight;
        y += innerHeight * 0.8
      ) {
        scrollTo(0, y);
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      scrollTo(0, 0);
      // Lazy pictures load, and decode, at their own pace; make every one
      // of them part of the picture that is taken.
      await Promise.all(
        [...document.images].map((image) => {
          image.loading = "eager";
          image.decoding = "sync";
          return image.decode().catch(() => {});
        }),
      );
    });
    await settle();
    return { context, page };
  };

  for (const screen of screens) {
    const a = await open(screen.pair.runtime.origin, screen, true);
    const b = await open(screen.pair.build.origin, screen, false);
    const [before, after] = await Promise.all([
      a.page.evaluate(snapshot),
      b.page.evaluate(snapshot),
    ]);
    const problems = [];
    // (a) every rule the runtime wrote for this screen exists in the build
    const lost = declarationsOf(before.tailwindCss).filter(
      (line) => !builtDeclarations.has(line),
    );
    for (const line of lost) problems.push(`missing rule: ${line}`);
    // (b) every element resolves to the same styles
    if (before.names.join("\n") !== after.names.join("\n"))
      problems.push("the two variants rendered different elements");
    else
      before.computed.forEach((text, index) => {
        if (text === after.computed[index]) return;
        const theirs = new Map(text.split(";").map((part) => part.split(/:(.*)/s)));
        const changed = after.computed[index]
          .split(";")
          .map((part) => part.split(/:(.*)/s))
          .filter(([name, value]) => name && theirs.get(name) !== value)
          .map(([name, value]) => `${name}: ${theirs.get(name)} -> ${value}`);
        problems.push(`${before.names[index]}: ${changed.slice(0, 6).join("; ")}`);
      });
    // (c) and the picture is the same. One picture of the whole page, drawn
    // afresh for the purpose: pictures of the window as it stood came out
    // two shades apart on five border-corner pixels of a screen whose every
    // style was equal. A differing pair is taken again: a real difference
    // shows every time.
    if (before.height !== after.height)
      problems.push(`page heights differ: ${before.height} and ${after.height}`);
    await Promise.all(
      [a, b].map(({ page }) => page.addStyleTag({ content: EMPTY_IMAGES })),
    );
    let difference;
    let shots;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (attempt) await a.page.waitForTimeout(700);
      shots = await Promise.all(
        [a, b].map(({ page }) => page.screenshot({ fullPage: true })),
      );
      difference = shots[0].equals(shots[1])
        ? { visible: 0, rounding: 0, pixels: 1 }
        : await differingPixels(b.page, shots);
      // Rounding along a few edges is the rasterizer's; anything a person
      // could see, or rounding over a whole area, is a difference.
      difference.failed = Boolean(
        difference.sizes ||
          difference.visible ||
          difference.rounding > difference.pixels / 10000,
      );
      if (!difference.failed) break;
    }
    if (difference.failed) {
      problems.push(
        difference.sizes
          ? `screenshots differ in size: ${difference.sizes}`
          : `screenshots differ: ${difference.visible} pixels within ${difference.box}, and ${difference.rounding} more by one step`,
      );
      fs.writeFileSync(path.join(evidence, `${screen.name}-runtime.png`), shots[0]);
      fs.writeFileSync(path.join(evidence, `${screen.name}-build.png`), shots[1]);
    } else if (difference.rounding)
      (summary.roundingPixels ??= {})[screen.name] = difference.rounding;
    // Equal-rank rivals that really met on an element of this screen.
    for (const list of after.classLists) {
      const names = list.split(" ").filter((name) => table.has(name));
      for (let i = 0; i < names.length; i += 1)
        for (let j = i + 1; j < names.length; j += 1) {
          const result = rivalry(table, names[i], names[j]);
          if (!result || !sameRank(names[i], names[j])) continue;
          const pair = [names[i], names[j]].sort().join(" ~ ");
          if (
            !reviewed.equalRankRivals.some(
              (known) => known.pair === pair && known.winner === result.winner,
            )
          )
            problems.push(
              `equal-rank rivals on one element: ${pair} (winner: ${result.winner}) in "${list}"`,
            );
        }
    }
    await a.context.close();
    await b.context.close();
    compared.push(screen.name);
    if (problems.length) fail(`Screen ${screen.name} (${screen.url})`, problems);
  }
  for (const pair of [dist, fixture])
    for (const side of pair ? [pair.build, pair.runtime] : [])
      await new Promise((resolve) => side.server.close(resolve));
}

if (process.argv.includes("--browser")) await browserChecks();

if (failures.length) {
  for (const [title, lines] of failures) {
    console.error(`\n${title}:`);
    for (const line of lines.slice(0, 60)) console.error(`  ${line}`);
    if (lines.length > 60) console.error(`  … ${lines.length - 60} more`);
  }
  process.exit(1);
}
console.log(JSON.stringify({ ok: true, ...summary }));
