// Real NoticeModal with synthetic Firestore/Storage stand-ins: deleting or
// replacing a notice must keep a banner file that a developer-log post shows.
// No backend access; every remote request is blocked.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import os from "node:os";
import http from "node:http";

const require = createRequire(import.meta.url);
const { build } = require("esbuild");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const modalPath = path.resolve(
  process.env.NOTICE_MODAL_PATH ||
    path.join(root, "src/pages/teacher/components/NoticeModal.tsx"),
);

const NOTICE_PATH =
  "years/2026/semesters/2/notice_images/notice-a/notice-0f4d6208-cf51-43a2-85b0-e1152ca82b5c.webp";
const NOTICE_URL = `https://firebasestorage.googleapis.com/v0/b/fixture.appspot.com/o/${encodeURIComponent(NOTICE_PATH)}?alt=media&token=fixture`;

const mocks = {
  state: `
const params=new URLSearchParams(location.search);
export const scenario=params.get('scenario')||'unreferenced';
export const calls={getDocs:0,setDoc:0,deleteDoc:0,upload:0,released:[],toasts:[]};
window.__calls=calls;
const NOTICE_PATH=${JSON.stringify(NOTICE_PATH)};
const NOTICE_URL=${JSON.stringify(NOTICE_URL)};
const post=(id,extra={})=>({id,data:()=>({title:'일지 '+id,category:'notice',bodyHtml:'<p>본문</p>',images:[],publishedAt:null,...extra})});
export const posts=()=>{
  if(scenario.endsWith('-body')) return [post('linked',{bodyHtml:'<article class="westory-event-article"><img src="'+NOTICE_URL.replaceAll('&','&amp;')+'"></article>'})];
  if(scenario.endsWith('-images')) return [post('linked',{images:[{imageUrl:'https://example.invalid/card.webp',imageStoragePath:NOTICE_PATH,order:0}]})];
  if(scenario==='limit-reached') return Array.from({length:80},(_,i)=>post('other-'+i));
  return [post('linked'),post('other',{bodyHtml:'<img src="/notice-guides/other.webp">'})];
};
export const notice={id:'notice-a',category:'event',content:'',targetType:'common',developerLogPostId:'linked',publishAt:null,expiresAt:null,imageUrl:NOTICE_URL,imageStoragePath:NOTICE_PATH,imageWidth:1200,imageHeight:675,imageByteSize:1,imageMimeType:'image/webp'};`,
  firestore: `
import {calls,posts,scenario} from 'fixture:state';
export const collection=(...args)=>({args}),doc=(_db,...parts)=>({id:parts.at(-1)||'new-notice'}),limit=n=>({limit:n}),orderBy=()=>({}),query=()=>({}),serverTimestamp=()=>'now';
export const Timestamp={fromDate:d=>d};
export const getDocs=async()=>{calls.getDocs++;if(scenario==='load-failed')throw new Error('fixture offline');if(scenario==='delete-while-loading')return new Promise(()=>{});const docs=posts();return {docs,size:docs.length}};
export const setDoc=async()=>{calls.setDoc++};
export const deleteDoc=async()=>{calls.deleteDoc++};`,
  firebase: `export const db={};`,
  auth: `export const useAuth=()=>({config:{year:2026,semester:2}});`,
  toast: `import {calls} from 'fixture:state';export const useAppToast=()=>({showToast:t=>calls.toasts.push(t.title)});`,
  images: `
import {calls} from 'fixture:state';
export const NOTICE_IMAGE_RECOMMENDED_WIDTH=1200,NOTICE_IMAGE_RECOMMENDED_HEIGHT=675;
export const uploadNoticeImage=async()=>{calls.upload++;return {imageUrl:'https://example.invalid/new.webp',imageStoragePath:'years/2026/semesters/2/notice_images/notice-a/notice-11111111-1111-4111-8111-111111111111.webp',imageWidth:1200,imageHeight:675,imageByteSize:1,imageMimeType:'image/webp'}};
export const tryDeleteNoticeImage=async p=>{calls.released.push(p);return true};`,
};
const fixturePlugin = {
  name: "notice-retention-fixture",
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^fixture:/ }, (args) => ({
      path: args.path.slice(8),
      namespace: "fixture",
    }));
    pluginBuild.onResolve(
      {
        filter:
          /^firebase\/firestore$|lib\/firebase$|contexts\/AuthContext$|common\/AppToastProvider$|lib\/noticeImages$/,
      },
      (args) => ({
        path:
          args.path === "firebase/firestore"
            ? "firestore"
            : args.path.endsWith("/firebase")
              ? "firebase"
              : args.path.endsWith("/AuthContext")
                ? "auth"
                : args.path.endsWith("/AppToastProvider")
                  ? "toast"
                  : "images",
        namespace: "fixture",
      }),
    );
    pluginBuild.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
      contents: mocks[args.path],
      loader: "tsx",
      resolveDir: root,
    }));
  },
};
const entry = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import NoticeModal from ${JSON.stringify(modalPath.replaceAll("\\", "/"))};
import {notice} from 'fixture:state';
createRoot(document.getElementById('root')).render(<NoticeModal isOpen noticeData={notice} onClose={()=>{window.__closed=true}} onSave={()=>{}} embedded/>);`;
const bundle = await build({
  stdin: { contents: entry, loader: "tsx", resolveDir: root },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  plugins: [fixturePlugin],
  nodePaths: [path.join(root, "node_modules")],
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "silent",
});
const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>알림장 이미지 보존 검사</title><div id="root"></div><script type="module" src="/fixture.js"></script></html>`;
const server = http.createServer((request, response) => {
  const isScript = request.url === "/fixture.js";
  response.setHeader(
    "Content-Type",
    isScript ? "text/javascript;charset=utf-8" : "text/html;charset=utf-8",
  );
  response.end(isScript ? bundle.outputFiles[0].text : html);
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

// expected: released = paths handed to the Storage delete call.
const scenarios = [
  { name: "referenced-body", action: "delete", released: [] },
  { name: "referenced-images", action: "delete", released: [] },
  { name: "unreferenced", action: "delete", released: [NOTICE_PATH] },
  { name: "load-failed", action: "delete", released: [] },
  { name: "limit-reached", action: "delete", released: [] },
  { name: "delete-while-loading", action: "delete", released: [] },
  { name: "replace-body", action: "replace", released: [] },
  { name: "replace-unreferenced", action: "replace", released: [NOTICE_PATH] },
];
const failures = [];
try {
  for (const scenario of scenarios) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => dialog.accept());
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort(),
    );
    await page.goto(`${origin}/?scenario=${scenario.name}`);
    if (scenario.name !== "delete-while-loading") {
      await page.waitForFunction(
        () =>
          !document
            .querySelector("select[aria-describedby$='-post-help']")
            ?.hasAttribute("disabled"),
      );
    }
    if (scenario.action === "delete") {
      await page.getByRole("button", { name: "삭제" }).click();
    } else {
      await page.locator("input[type=file]").setInputFiles({
        name: "new.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
          "base64",
        ),
      });
      await page.getByRole("button", { name: "수정 저장" }).click();
    }
    await page.waitForFunction(() => window.__closed === true);
    await page.waitForTimeout(50);
    const calls = await page.evaluate(() => window.__calls);
    try {
      assert.deepEqual(errors, []);
      assert.equal(calls.getDocs, 1, "one developer-log list read per open");
      assert.equal(
        calls.deleteDoc,
        scenario.action === "delete" ? 1 : 0,
        "notice document delete",
      );
      assert.equal(
        calls.setDoc,
        scenario.action === "replace" ? 1 : 0,
        "notice save",
      );
      assert.deepEqual(calls.released, scenario.released, "Storage delete");
      console.log(
        `PASS ${scenario.name}: reads=${calls.getDocs} deleteDoc=${calls.deleteDoc} setDoc=${calls.setDoc} storageDeletes=${calls.released.length}`,
      );
    } catch (error) {
      failures.push(scenario.name);
      console.log(`FAIL ${scenario.name}: ${error.message}`);
    }
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.error(
    `${failures.length} scenario(s) failed: ${failures.join(", ")}`,
  );
  process.exit(1);
}
console.log(`PASS notice image retention (${scenarios.length} scenarios)`);
