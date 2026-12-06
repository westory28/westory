import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const evidence = await fs.mkdtemp(
  path.join(os.tmpdir(), "westory-asset-recovery-"),
);
const compiled = await build({
  entryPoints: [path.join(root, "src/lib/assetRecovery.ts")],
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
});
const { createAssetRecoveryController, isAssetLoadFailure } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`
);
const failure = Error(
  "Unable to preload CSS for /assets/GongsinmoongoWorkspace-old.css",
);
for (const message of [
  failure.message,
  "Failed to fetch dynamically imported module",
  "Importing a module script failed",
  "ChunkLoadError: Loading chunk 4 failed",
])
  assert(isAssetLoadFailure(Error(message)));
assert(!isAssetLoadFailure(Error("Permission denied")));
const unitChecks = [];
async function check(name, overrides, expected, counts) {
  let reads = 0,
    reloads = 0,
    reservations = 0;
  const env = {
    online: () => true,
    currentEntry: () => "https://fixture.invalid/assets/old.js",
    latestEntry: async () => {
      reads++;
      return "https://fixture.invalid/assets/new.js";
    },
    reserveReload: () => {
      reservations++;
      return true;
    },
    reload: () => {
      reloads++;
    },
    ...overrides,
  };
  const recover = createAssetRecoveryController(env);
  const [first, duplicate] = await Promise.all([
    recover(failure),
    recover(failure),
  ]);
  assert.equal(first, expected, name);
  assert.equal(duplicate, expected, `${name}: shared event/boundary outcome`);
  assert.deepEqual({ reads, reloads, reservations }, counts, name);
  unitChecks.push(name);
}
await check(
  "one check and reload for concurrent event/boundary",
  {},
  "reloading",
  { reads: 1, reloads: 1, reservations: 1 },
);
await check("offline performs no check", { online: () => false }, "offline", {
  reads: 0,
  reloads: 0,
  reservations: 0,
});
await check(
  "save failure prevents navigation",
  {
    prepare: async () => {
      throw Error("Save failed");
    },
  },
  "save-failed",
  {
    reads: 1,
    reloads: 0,
    reservations: 0,
  },
);
await check(
  "same build does not reload",
  { currentEntry: () => "https://fixture.invalid/assets/new.js" },
  "current-version",
  { reads: 1, reloads: 0, reservations: 0 },
);
await check(
  "retry reservation prevents navigation",
  { reserveReload: () => false },
  "retry-limit",
  { reads: 1, reloads: 0, reservations: 0 },
);
await check(
  "fetch rejection reaches error",
  {
    latestEntry: async () => {
      throw Error("Network failed");
    },
  },
  "unavailable",
  { reads: 0, reloads: 0, reservations: 0 },
);
let prepared = false;
await check(
  "owning screen prepares its data before reload",
  {
    prepare: async () => {
      prepared = true;
    },
  },
  "reloading",
  { reads: 1, reloads: 1, reservations: 1 },
);
assert.equal(prepared, true);
let online = true;
await check(
  "disconnect during check prevents reload",
  {
    online: () => online,
    latestEntry: async () => {
      online = false;
      return "new";
    },
  },
  "offline",
  { reads: 0, reloads: 0, reservations: 0 },
);

let refreshes = 0;
await check(
  "same build reloads once a cached failed file loads again",
  {
    currentEntry: () => "https://fixture.invalid/assets/new.js",
    refreshFailedAssets: async () => {
      refreshes++;
      return true;
    },
  },
  "reloading",
  { reads: 1, reloads: 1, reservations: 1 },
);
assert.equal(refreshes, 1, "one refresh for concurrent event/boundary");
refreshes = 0;
await check(
  "same build stays when no failed file loads",
  {
    currentEntry: () => "https://fixture.invalid/assets/new.js",
    refreshFailedAssets: async () => {
      refreshes++;
      return false;
    },
  },
  "current-version",
  { reads: 1, reloads: 0, reservations: 0 },
);
assert.equal(refreshes, 1);
await check(
  "refresh rejection keeps the same-build error",
  {
    currentEntry: () => "https://fixture.invalid/assets/new.js",
    refreshFailedAssets: async () => {
      throw Error("Refresh failed");
    },
  },
  "current-version",
  { reads: 1, reloads: 0, reservations: 0 },
);
refreshes = 0;
await check(
  "new build reloads without refetching old files",
  {
    refreshFailedAssets: async () => {
      refreshes++;
      return true;
    },
  },
  "reloading",
  { reads: 1, reloads: 1, reservations: 1 },
);
assert.equal(refreshes, 0);

const modulePath = (file) =>
  JSON.stringify(path.join(root, file).replaceAll("\\", "/"));
const bundle = await build({
  stdin: {
    contents: `import React,{useEffect,useState,lazy,Suspense} from "react";
import {createRoot} from "react-dom/client";
import ErrorBoundary from ${modulePath("src/components/common/ErrorBoundary.tsx")};
import {LoadingProvider} from ${modulePath("src/components/common/LoadingState.tsx")};
import {installAssetRecovery,registerAssetRecoveryPreparation} from ${modulePath("src/lib/assetRecovery.ts")};
installAssetRecovery();
const mode=new URLSearchParams(location.search).get('case');
const current=document.querySelector('script[type="module"]').src;
const StaleChunk=lazy(()=>import(location.origin+'/assets/stale-chunk-Ab12Cd34.js'));
const PreloadedChunk=lazy(()=>{
 // Like Vite's preload helper, and with Safari's error text that names no file.
 for(const href of ['/assets/preload-chunk-Ij90Kl12.js','/assets/preload-dep-Mn34Op56.js']){const link=document.createElement('link');link.rel='modulepreload';link.href=href;document.head.append(link);}
 return import(location.origin+'/assets/preload-chunk-Ij90Kl12.js').catch(()=>{throw new Error('Importing a module script failed.');});
});
function Fixture(){
 const [failed,setFailed]=useState(false);
 const [draft,setDraft]=useState('');
 useEffect(()=>registerAssetRecoveryPreparation(async()=>{
  if(mode==='save-failed'&&window.fixtureSaveFail!==false)throw Error('Synthetic answer save failure');
  if(mode==='slow-save')await new Promise(resolve=>window.releaseSave=resolve);
  if(draft)sessionStorage.setItem('fixture-scoped-answer',draft);
 }),[draft]);
 if(mode==='cached-404')return <Suspense fallback={null}><StaleChunk/></Suspense>;
 if(mode==='cached-404-preload')return <Suspense fallback={null}><PreloadedChunk/></Suspense>;
 const fail=()=>{const error=new Error('Unable to preload CSS for /assets/GongsinmoongoWorkspace-old.css');const event=new Event('vite:preloadError',{cancelable:true});event.payload=error;window.dispatchEvent(event);if(mode!=='background')setFailed(true);};
 if(failed)throw new Error('Unable to preload CSS for /assets/GongsinmoongoWorkspace-old.css');
 if((current.endsWith('/new.js')||document.querySelector('link[href="/fixture-new.css"]'))&&mode!=='repeat')return <><p>새 버전 화면</p><p>{sessionStorage.getItem('fixture-scoped-answer')}</p></>;
 return <div><select aria-label="검색 필터"><option>전체</option><option>3반</option></select><textarea aria-label="초안" value={draft} onChange={e=>setDraft(e.target.value)}/><button onClick={()=>setDraft('선택한 답안')}>답안 선택</button><button onClick={fail}>파일 오류 발생</button></div>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode><LoadingProvider><ErrorBoundary><Fixture/></ErrorBoundary></LoadingProvider></React.StrictMode>);`,
    resolveDir: root,
    loader: "tsx",
  },
  bundle: true,
  write: false,
  outfile: "fixture.js",
  format: "esm",
  platform: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".png": "dataurl", ".webp": "dataurl", ".svg": "dataurl" },
  plugins: [
    {
      name: "cancelled-navigation-fixture",
      setup(plugin) {
        plugin.onLoad({ filter: /assetRecovery\.ts$/ }, async (args) => ({
          contents: (await fs.readFile(args.path, "utf8")).replace(
            "reload: () => window.location.reload(),",
            "reload: () => { if(new URLSearchParams(location.search).get('case')!=='cancelled') window.location.reload(); },",
          ),
          loader: "ts",
          resolveDir: path.dirname(args.path),
        }));
      },
    },
  ],
});
const js = bundle.outputFiles.find((file) => file.path.endsWith(".js")).text;
const css =
  bundle.outputFiles.find((file) => file.path.endsWith(".css"))?.text || "";
const counts = new Map();
// failFirst answers with the kind of 404 Vercel let browsers cache for a day.
const staleFiles = new Map([
  [
    "/assets/stale-chunk-Ab12Cd34.js",
    { failFirst: true, body: 'export default () => "복구된 청크";' },
  ],
  [
    "/assets/preload-chunk-Ij90Kl12.js",
    {
      failFirst: false,
      body: 'import "./preload-dep-Mn34Op56.js";\nexport default () => "복구된 청크";',
    },
  ],
  ["/assets/preload-dep-Mn34Op56.js", { failFirst: true, body: "export {};" }],
]);
const staleRequests = new Map();
const unavailableModes = new Set(["network", "manual"]);
const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, "http://fixture.invalid");
  const stale = staleFiles.get(url.pathname);
  if (stale) {
    const seen = (staleRequests.get(url.pathname) || 0) + 1;
    staleRequests.set(url.pathname, seen);
    const cacheControl = "public, max-age=86400, immutable";
    if (stale.failFirst && seen === 1)
      response
        .writeHead(404, {
          "Cache-Control": cacheControl,
          "Content-Type": "text/plain",
        })
        .end("Not Found");
    else
      response
        .writeHead(200, {
          "Cache-Control": cacheControl,
          "Content-Type": "text/javascript; charset=utf-8",
        })
        .end(stale.body);
    return;
  }
  if (url.pathname.endsWith(".js")) {
    response.setHeader("Content-Type", "text/javascript");
    response.end(js);
    return;
  }
  if (
    ["/fixture.css", "/fixture-new.css", "/route.css"].includes(url.pathname)
  ) {
    response.setHeader("Content-Type", "text/css");
    response.end(css);
    return;
  }
  if (url.pathname !== "/") {
    response.writeHead(404).end();
    return;
  }
  const mode = url.searchParams.get("case");
  const state = counts.get(mode) || { documents: 0, checks: 0 };
  counts.set(mode, state);
  const documentRequest = request.headers["sec-fetch-dest"] === "document";
  if (documentRequest) state.documents++;
  else state.checks++;
  if (!documentRequest && unavailableModes.has(mode)) {
    response
      .writeHead(503, { "Content-Type": "text/plain" })
      .end("unavailable");
    return;
  }
  if (!documentRequest)
    await new Promise((resolve) => setTimeout(resolve, 180));
  const latest =
    ![
      "unchanged",
      "route-style",
      "cached-404",
      "cached-404-preload",
    ].includes(mode) &&
    (!documentRequest || state.documents > 1);
  const entry =
    mode === "css-update"
      ? "old"
      : mode === "repeat" && !documentRequest && state.checks > 1
        ? "next"
        : latest
          ? "new"
          : "old";
  response.setHeader("Content-Type", "text/html");
  response.setHeader("Cache-Control", "no-store");
  response.end(
    `<!doctype html><html><head><link rel="stylesheet" href="${mode === "css-update" && latest ? "/fixture-new.css" : "/fixture.css"}"></head><body><div id="root"></div><script type="module" src="/assets/${entry}.js"></script></body></html>`,
  );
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
  channel: "msedge",
  headless: true,
});
const browserChecks = [];
try {
  for (const mode of [
    "updated",
    "css-update",
    "background",
    "route-style",
    "unchanged",
    "offline",
    "draft",
    "choice-draft",
    "filter",
    "slow-save",
    "save-failed",
    "online",
    "storage",
    "network",
    "repeat",
    "cancelled",
    "manual",
    "cached-404",
    "cached-404-preload",
  ]) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    const cachedFailure = mode.startsWith("cached-404");
    // Request interception turns off the HTTP cache these scenarios depend on.
    if (!cachedFailure)
      await page.route("**/*", (route) =>
        route.request().url().startsWith(origin)
          ? route.continue()
          : route.abort(),
      );
    if (["offline", "online"].includes(mode))
      await page.addInitScript(() => {
        window.fixtureOnline = false;
        Object.defineProperty(navigator, "onLine", {
          get: () => window.fixtureOnline,
        });
      });
    if (mode === "storage")
      await page.addInitScript(() =>
        Object.defineProperty(window, "sessionStorage", {
          get: () => {
            throw Error("Storage denied");
          },
        }),
      );
    await page.goto(`${origin}/?case=${mode}#/teacher/gongsinmoongo`);
    if (mode === "draft")
      await page
        .getByRole("textbox", { name: "초안" })
        .fill("기기에만 남겨야 하는 초안");
    if (mode === "choice-draft")
      await page.getByRole("button", { name: "답안 선택" }).click();
    if (mode === "filter")
      await page
        .getByRole("combobox", { name: "검색 필터" })
        .selectOption({ label: "3반" });
    if (["slow-save", "save-failed"].includes(mode))
      await page.getByRole("textbox", { name: "초안" }).fill("보존할 답안");
    if (mode === "route-style")
      await page.evaluate(
        () =>
          new Promise((resolve) => {
            const style = document.createElement("link");
            style.rel = "stylesheet";
            style.href = "/route.css";
            style.onload = resolve;
            document.head.append(style);
          }),
      );
    if (!cachedFailure)
      await page.getByRole("button", { name: "파일 오류 발생" }).click();
    if (cachedFailure) {
      // Same build: recovery refetches the cached 404 past the cache, and the
      // reload then reuses that fresh entry instead of the stale failure.
      // The preload case learns the file only from the <link> error event.
      await page.getByText("복구된 청크").waitFor();
      assert.equal(new URL(page.url()).hash, "#/teacher/gongsinmoongo");
      assert.deepEqual(counts.get(mode), { documents: 2, checks: 1 });
      assert.deepEqual(
        mode === "cached-404"
          ? [staleRequests.get("/assets/stale-chunk-Ab12Cd34.js")]
          : [
              staleRequests.get("/assets/preload-chunk-Ij90Kl12.js"),
              staleRequests.get("/assets/preload-dep-Mn34Op56.js"),
            ],
        mode === "cached-404" ? [2] : [1, 2],
        `${mode}: one 404, one refetch, then the reload reuses the cache`,
      );
    } else if (
      [
        "updated",
        "css-update",
        "background",
        "draft",
        "choice-draft",
        "filter",
        "slow-save",
      ].includes(mode)
    ) {
      await page.locator('[data-loading-scope="screen"]').waitFor();
      if (mode === "slow-save") {
        await page.waitForFunction(
          () => typeof window.releaseSave === "function",
        );
        assert.deepEqual(
          counts.get(mode),
          { documents: 1, checks: 1 },
          "navigation waits for answer save",
        );
        await page.evaluate(() => window.releaseSave());
      }
      await page.getByText("새 버전 화면").waitFor();
      assert.equal(new URL(page.url()).hash, "#/teacher/gongsinmoongo");
      assert.deepEqual(counts.get(mode), { documents: 2, checks: 1 });
      if (mode === "draft")
        await page
          .getByText("기기에만 남겨야 하는 초안", { exact: true })
          .waitFor();
      if (mode === "choice-draft")
        await page.getByText("선택한 답안", { exact: true }).waitFor();
      if (mode === "slow-save")
        await page.getByText("보존할 답안", { exact: true }).waitFor();
    } else {
      if (mode === "repeat")
        await page.getByRole("button", { name: "파일 오류 발생" }).click();
      await page
        .getByRole("heading", { name: "페이지를 불러오지 못했습니다." })
        .waitFor();
      await page
        .locator('[data-loading-scope="screen"]')
        .waitFor({ state: "hidden" });
      assert.equal(
        await page.locator('[data-loading-scope="screen"]').count(),
        0,
        `${mode}: no permanent loading`,
      );
      assert.equal(
        await page.locator("details").getAttribute("open"),
        null,
        `${mode}: technical error collapsed`,
      );
      const expected = ["offline", "online"].includes(mode)
        ? 0
        : mode === "repeat"
          ? 2
          : 1;
      assert.deepEqual(counts.get(mode), {
        documents: mode === "repeat" ? 2 : 1,
        checks: expected,
      });
      if (["offline", "online"].includes(mode))
        await page.getByText(/인터넷 연결이 끊겨/).waitFor();
      if (mode === "online") {
        await page.evaluate(() => {
          window.fixtureOnline = true;
          window.dispatchEvent(new Event("online"));
        });
        await page.getByText("새 버전 화면").waitFor();
        assert.deepEqual(counts.get(mode), { documents: 2, checks: 1 });
      }
      if (mode === "save-failed") {
        await page.getByText(/입력 내용을 아직 저장하지 못했습니다/).waitFor();
        assert.equal(counts.get(mode).documents, 1);
        await page.evaluate(() => (window.fixtureSaveFail = false));
        await page.getByRole("button", { name: "다시 불러오기" }).click();
        await page.getByText("새 버전 화면").waitFor();
        await page.getByText("보존할 답안", { exact: true }).waitFor();
        assert.deepEqual(counts.get(mode), { documents: 2, checks: 2 });
      }
      if (["storage", "cancelled", "repeat"].includes(mode))
        await page.getByText(/새 버전으로 자동 복구하지 못했습니다/).waitFor();
      if (mode === "manual") {
        unavailableModes.delete(mode);
        await page.getByRole("button", { name: "다시 불러오기" }).click();
        await page.getByText("새 버전 화면").waitFor();
        assert.deepEqual(counts.get(mode), { documents: 2, checks: 2 });
      }
    }
    await page.screenshot({
      path: path.join(evidence, `${mode}.png`),
      fullPage: true,
    });
    browserChecks.push({ mode, ...counts.get(mode) });
    await context.close();
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  await fs.writeFile(
    path.join(evidence, "result.json"),
    JSON.stringify({ unitChecks, browserChecks }, null, 2),
  );
}
console.log(
  `Asset recovery: ${unitChecks.length} isolated checks and ${browserChecks.length} browser scenarios passed. Evidence: ${evidence}`,
);
