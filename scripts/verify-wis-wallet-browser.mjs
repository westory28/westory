/** Actual wallet pages with synthetic services; every non-local request is blocked. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { tailwindFixtureRuntime } from "./lib/tailwind-build.mjs";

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
const evidence =
  process.env.WIS_WALLET_QA_EVIDENCE_DIR ||
  path.join(os.tmpdir(), "westory-wis-wallet-qa");
await fs.mkdir(evidence, { recursive: true });
const imp = (file) =>
  JSON.stringify(path.join(root, file).replaceAll("\\", "/"));
const service = `
const teacher=new URLSearchParams(location.search).has('teacher');
export const qa=window.wisWalletQa={calls:[],toasts:[],balance:100,revision:4,failRead:false,failCoreRead:false,holdNext:false,grantCount:0,products:[],orders:[],...(window.__wisSeed||{})};
const user={uid:teacher?'teacher':'student-a',email:'fixture@example.invalid',getIdTokenResult:async()=>({claims:{auth_time:1}})};
let config={year:'2026',semester:'2'};
qa.setSemester=semester=>{config={...config,semester};window.renderWalletFixture()};
const profile={uid:user.uid,role:teacher?'teacher':'student',name:'합성학생',grade:'3',class:'1',number:'7'};
export const useAuth=()=>({currentUser:auth.currentUser,userData:profile,config,configReady:true,authGeneration:qa.authGeneration||1,interfaceConfig:{},refreshInterfaceConfig:async()=>{}});
export const useAppToast=()=>({showToast:value=>qa.toasts.push(value)});
export const useAppDialog=()=>({confirm:async()=>true});
export const isSemesterArchive=false;
export const archiveScope=null;
export const auth={currentUser:user};
qa.setAuthenticated=value=>{auth.currentUser=value?user:null};
qa.switchIdentity=()=>{auth.currentUser={...user,uid:'other-teacher'};qa.authGeneration=(qa.authGeneration||1)+1;window.renderWalletFixture()};
export const db={};
export const getHttpsCallable=async()=>{throw Error('Unexpected callable')};
export const getFirebaseStorage=async()=>{throw Error('Unexpected storage')};
export const canManagePoints=()=>true,canReadPoints=()=>true;
// Wallet scenarios use an ordinary teacher, without avatar settings privileges.
export const canManageSettings=()=>false,isAdminUser=()=>false;
export const ensureSensitiveOperation=async()=>{};
export const POINT_POLICY_FALLBACK={manualAdjustEnabled:true,allowNegativeBalance:false,rankPolicy:{enabled:false},rewardPolicy:{},controlPolicy:{}};
export const getPointPolicy=async()=>{qa.calls.push({kind:'policy'});return qa.enableRank?{...POINT_POLICY_FALLBACK,rankPolicy:{enabled:true}}:POINT_POLICY_FALLBACK};
export const getPointRankManualAdjustEarnedPointsMap=async()=>({});
export const getPointRankManualAdjustEarnedPointsByUid=async()=>0;
const wallet=()=>({uid:'student-a',studentName:'합성학생',grade:'3',class:'1',number:'7',balance:qa.balance,revision:qa.revision,earnedTotal:qa.earnedTotal??630,rankEarnedTotal:qa.rankEarnedTotal??130,spentTotal:30,adjustedTotal:0});
const entry=(id,type,delta,balanceAfter,sourceLabel)=>({id,uid:'student-a',type,activityType:type,delta,balanceAfter,sourceLabel,createdAt:{seconds:1793050000+Number(id.slice(1))},canReverse:false});
const page=async(scope,uid,cursor='')=>{
qa.calls.push({kind:'page',uid,cursor});
const result={wallet:qa.pageRows?.find(row=>row.uid===uid)||wallet(),transactions:cursor?[entry('l1','manual_adjust',110,110,'시작 지급')]:qa.revision>=6?[entry('l6','manual_adjust',80,qa.balance,'최신 지급 내역')]:qa.editable?[{...entry('l4','manual_adjust',10,qa.balance,'수정할 지급'),canReverse:true}]:[entry('l3','weplay_cost',-30,100,'충무공 도전 비용'),entry('l2','weplay_reward',20,130,'충무공 도전 보상')],nextCursor:cursor?'':'older'};
if(qa.holdNext){qa.holdNext=false;await new Promise(resolve=>qa.release=resolve)}
if(qa.failRead||(!cursor&&qa.failCoreRead))throw Error('synthetic read failed');return result;
};
export const getStudentPointTransactionPage=page,getCanonicalPointTransactionPage=page;
export const getStudentPointWallet=async()=>wallet();
export const getCanonicalPointWallet=async()=>{qa.calls.push({kind:'wallet'});const result=wallet();if(qa.holdNext){qa.holdNext=false;await new Promise(resolve=>qa.release=resolve)}if(qa.failRead)throw Error('synthetic wallet failed');return result};
export const listPointWallets=async()=>{qa.calls.push({kind:'roster',semester:config.semester});const result=[wallet()];if(qa.holdRosterNext){qa.holdRosterNext=false;await new Promise(resolve=>qa.releaseRoster=resolve)}return result};
export const getCanonicalPointWalletPage=async(scope,selection,cursor='',limit=20)=>{qa.calls.push({kind:'roster',semester:scope.semester,selection,cursor,limit});
if(cursor&&qa.changedRosterPage){qa.changedRosterPage=false;throw Object.assign(Error('changed roster generation'),{details:{reason:'WIS_OVERVIEW_PAGE_CHANGED'}})}
let rows=(qa.pageRows||[wallet()]).filter(row=>(!selection.grade||row.grade===selection.grade)&&(!selection.classNumber||row.class===selection.classNumber)&&(!selection.studentNumber||row.number===selection.studentNumber)&&(!selection.namePrefix||row.studentName.startsWith(selection.namePrefix)));
rows.sort((a,b)=>selection.namePrefix?a.studentName.localeCompare(b.studentName):(selection.direction==='asc'?1:-1)*(a[selection.sortField]-b[selection.sortField])||a.uid.localeCompare(b.uid));
const start=cursor?rows.findIndex(row=>row.uid===cursor)+1:0,chunk=rows.slice(start,start+limit);const result={wallets:chunk.map(row=>({...row})),nextCursor:rows.length>start+limit?chunk.at(-1).uid:'',adjustScope:qa.fixtureScope,accountIds:Object.fromEntries(chunk.map(row=>[row.uid,'acct-'+row.uid]))};
if(qa.holdRosterNext){qa.holdRosterNext=false;await new Promise(resolve=>qa.releaseRoster=resolve)}if(qa.failRoster)throw Error('synthetic roster failed');return result};
export const listPointStudentTargets=async()=>[wallet()],listPointStudentTargetsByClass=async()=>[wallet()];
export const getPointSchoolOptions=async()=>{qa.calls.push({kind:'school'});return{grades:[{value:'3',label:'3학년'}],classes:[{value:'1',label:'1반'},{value:'2',label:'2반'}]}};
export const listStudentPointOrders=async()=>{qa.calls.push({kind:'orders'});return[]},listStudentPointProducts=async()=>{qa.calls.push({kind:'products'});return[]};
export const listPointProducts=async()=>{qa.calls.push({kind:'products'});return qa.products.map(row=>({...row}))},listPointOrders=async()=>{qa.calls.push({kind:'orders'});return qa.orders.map(row=>({...row}))},listPointTransactionsByUid=async()=>[];
export const getStudentPointHallOfFame=async()=>null;
export const getPendingCanonicalPointAdjustment=()=>null;
export const latestWisWallet=(current,next)=>current&&next&&current.uid===next.uid&&current.revision>next.revision?current:next;
qa.fixtureScope={semesterId:'2026-2',expectedSemesterRevision:3,expectedEconomyRevision:5};
export const adjustCanonicalPointsBatch=async(input)=>{qa.calls.push({kind:'batch',targets:input.targets.map(target=>({...target})),delta:input.delta,reason:input.reason,scope:input.scope});
const outcome={succeeded:[],failed:[],stopped:null,pending:[],scope:input.scope||null},total=input.targets.length;
for(let index=0;index<total;index++){const target=input.targets[index];
if(input.shouldStop?.()){outcome.pending=input.targets.slice(index).map(item=>item.uid);break}
await new Promise(resolve=>setTimeout(resolve,qa.grantDelay||0));
if(qa.failGrantUid===target.uid){outcome.failed.push({uid:target.uid,error:Object.assign(Error('보유 위스가 부족합니다.'),{details:{reason:'WIS_INSUFFICIENT_BALANCE'}})});input.onProgress?.(index+1,total);continue}
qa.grantCount++;let balance,revision;
if(target.uid==='student-a'){qa.balance+=input.delta;qa.revision++;balance=qa.balance;revision=qa.revision}
else{const row=qa.pageRows.find(item=>item.uid===target.uid);row.balance+=input.delta;row.revision++;balance=row.balance;revision=row.revision}
const result={uid:target.uid,balance,accountRevision:revision,transactionId:'grant-'+qa.grantCount};outcome.succeeded.push(result);input.onResult?.(result);input.onProgress?.(index+1,total)}
return outcome};
export const reviewCanonicalPointOrders=async()=>{throw Error('Unexpected order review')};
export const createSecurePurchaseRequest=async()=>{throw Error('Unexpected purchase')};
export const cancelCanonicalPurchase=async()=>{throw Error('Unexpected cancel')};
export const deletePointProduct=async()=>{},reviewPointOrder=async()=>{},updatePointAdjustment=async()=>{},upsertPointPolicy=async()=>{},upsertPointProduct=async()=>{};
export const readArchivedShopProducts=async()=>[],readArchivedShopOrders=async()=>[];
`;
const entry = `
import React from 'react';import {createRoot} from 'react-dom/client';import {HashRouter} from 'react-router-dom';
import Points from ${imp("src/pages/student/Points.tsx")};
import ManagePoints from ${imp("src/pages/teacher/ManagePoints.tsx")};
import {notifyPointsUpdated,subscribePointsForegroundRefresh,getPointsRevision} from ${imp("src/lib/appEvents.ts")};
import {auth} from ${imp("src/lib/firebase")};
import ${imp("src/assets/index.css")};
window.refreshWis=notifyPointsUpdated;
window.getWisRevision=getPointsRevision;
window.addForegroundSubscriber=()=>subscribePointsForegroundRefresh(()=>!!auth.currentUser);
const teacher=new URLSearchParams(location.search).has('teacher');
const reactRoot=createRoot(document.getElementById('root'));
window.renderWalletFixture=()=>reactRoot.render(<HashRouter>{teacher?<ManagePoints/>:<Points/>}</HashRouter>);
window.unmountWalletFixture=()=>reactRoot.unmount();
window.renderWalletFixture();
`;
const bundle = await build({
  stdin: { contents: entry, loader: "tsx", resolveDir: root },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  target: "es2022",
  outfile: path.join(os.tmpdir(), "westory-wallet-qa.js"),
  loader: { ".svg": "dataurl", ".webp": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "synthetic-wallet-services",
      setup(plugin) {
        plugin.onResolve(
          {
            filter:
              /(?:^|\/)contexts\/AuthContext$|(?:^|\/)(?:common\/)?AppToastProvider$|(?:^|\/)(?:common\/)?AppDialogProvider$|(?:^|\/)(?:lib\/)?(points|studentWis|pointEconomyAdapter|wisEconomyClient|firebase|sensitiveOperation|semesterArchive|pointShopArchive|permissions)$/,
          },
          () => ({ path: "service", namespace: "fixture" }),
        );
        plugin.onResolve(
          {
            filter:
              /(?:^|\/)(StudentPointHallOfFameTab|PointPolicyTab|PointRanksTab|HallOfFameManagementTab|TeacherWisStocks)$/,
          },
          () => ({ path: "empty", namespace: "fixture" }),
        );
        plugin.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
          contents:
            args.path === "service"
              ? service
              : "export default function Empty(){return null}",
          loader: "tsx",
          resolveDir: root,
        }));
      },
    },
  ],
});
const js = bundle.outputFiles.find((file) => file.path.endsWith(".js")).text;
const css = bundle.outputFiles.find((file) => file.path.endsWith(".css")).text;
const tailwind = await tailwindFixtureRuntime();
const html =
  '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/tailwind.js"></script><link rel="stylesheet" href="/qa.css"><div id="root"></div><script type="module" src="/qa.js"></script></html>';
const server = http.createServer((req, res) => {
  const files = {
    "/qa.js": ["text/javascript", js],
    "/qa.css": ["text/css", css],
    "/tailwind.js": ["text/javascript", tailwind],
  };
  const [type, data] = files[new URL(req.url, "http://localhost").pathname] || [
    "text/html",
    html,
  ];
  res.setHeader("Content-Type", type + ";charset=utf-8");
  res.end(data);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await playwright.chromium.launch({
  channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL || "msedge",
  headless: true,
});
const errors = [],
  checks = [],
  layouts = [];
let failure;
async function open(width = 1280, teacher = false, tab = "overview", seed = null) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  if (seed) await page.addInitScript((value) => { window.__wisSeed = value; }, seed);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    route.request().url().startsWith(origin) ? route.continue() : route.abort(),
  );
  await page.goto(
    `${origin}/${teacher ? "?teacher=1" : ""}#/${teacher ? "teacher/manage-points" : "student/points"}?tab=${tab}`,
  );
  return page;
}
const openDetail = (page, name = "합성학생") =>
  page.getByRole("button", { name: `${name} 위스 내역`, exact: true }).click();
const listReady = (page, name = "합성학생") =>
  page.getByRole("checkbox", { name: `${name} 선택`, exact: true }).waitFor();
try {
  for (const width of [390, 768, 1280])
    for (const teacher of [false, true]) {
      const page = await open(width, teacher);
      if (teacher) await openDetail(page);
      await page.getByText("충무공 도전 비용", { exact: true }).waitFor();
      assert(
        (await page.getByText("630 ₩s", { exact: true }).count()) >= 1,
        "Both wallet views include the initial 500 in cumulative earnings",
      );
      const more = page.getByRole("button", {
        name: "이전 기록 더 보기",
        exact: true,
      });
      await more.press("Enter");
      await page.getByText("시작 지급", { exact: true }).waitFor();
      assert.equal(await more.count(), 0);
      assert.equal(await page.getByText("-30 ₩s", { exact: true }).count(), 1);
      const layout = await page.evaluate(() => ({
        width: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      assert(
        layout.scrollWidth <= width,
        `${teacher ? "teacher" : "student"} overflow at ${width}`,
      );
      layouts.push({ teacher, ...layout });
      await page.screenshot({
        path: path.join(
          evidence,
          `${teacher ? "teacher" : "student"}-${width}.png`,
        ),
        fullPage: true,
      });
      await page.close();
    }
  checks.push(
    "390/768/1280 student and teacher: negative game entries, keyboard pagination, older records, no overflow.",
  );
  for (const teacher of [false, true]) {
    const total = await open(1280, teacher);
    if (teacher) await openDetail(total);
    await total.getByText("충무공 도전 비용", { exact: true }).waitFor();
    await total.evaluate(() => {
      Object.assign(window.wisWalletQa, {
        balance: 7910,
        earnedTotal: 8100,
        rankEarnedTotal: 7600,
        revision: 5,
        enableRank: true,
      });
      window.refreshWis();
    });
    if (teacher)
      await total
        .getByRole("button", { name: "거래 내역 새로고침", exact: true })
        .click();
    await total.getByText("8,100 ₩s", { exact: true }).first().waitFor();
    await total.getByText("7,910 ₩s", { exact: true }).first().waitFor();
    if (teacher) {
      assert.equal(
        await total.evaluate(
          () =>
            window.wisWalletQa.calls
              .filter((call) => call.kind === "roster")
              .at(-1).selection.sortField,
        ),
        "earnedTotal",
      );
    } else {
      await total.getByText("등급 기준 8,100 ₩s", { exact: true }).waitFor();
      assert.equal(
        await total.getByText("누적 기준 7,600 ₩s", { exact: true }).count(),
        0,
      );
    }
    const help = total.getByRole("button", {
      name: "누적 획득 위스 기준",
      exact: true,
    });
    await help.press("Enter");
    await total
      .getByRole("tooltip")
      .filter({
        hasText: teacher
          ? "초기 지급 위스도 포함합니다."
          : "처음 받은 위스도 포함합니다.",
      })
      .waitFor();
    await total.keyboard.press("Escape");
    await total.screenshot({
      path: path.join(
        evidence,
        `${teacher ? "teacher" : "student"}-total-includes-initial.png`,
      ),
      fullPage: true,
    });
    await total.close();
  }
  checks.push(
    "Student and teacher cumulative earnings and rank metric show 8,100 with current 7,910 and the retained activity counter 7,600; overview orders by earnedTotal and keyboard help explains initial-grant inclusion.",
  );
  const student = await open();
  await student.getByText("충무공 도전 비용", { exact: true }).waitFor();
  await student.getByRole("button", { name: "사용", exact: true }).click();
  assert.equal(
    await student.getByText("충무공 도전 보상", { exact: true }).count(),
    0,
  );
  await student.getByLabel("위스 상세 유형").selectOption("weplay_cost");
  assert.equal(
    await student.getByText("충무공 도전 비용", { exact: true }).count(),
    1,
  );
  await student.evaluate(() => {
    window.wisWalletQa.holdNext = true;
  });
  await student
    .getByRole("button", { name: "이전 기록 더 보기", exact: true })
    .click();
  await student.waitForFunction(
    () => typeof window.wisWalletQa.release === "function",
  );
  await student.evaluate(() => {
    window.wisWalletQa.balance = 180;
    window.wisWalletQa.revision = 5;
    window.refreshWis();
  });
  await student.getByText("180 ₩s", { exact: true }).waitFor();
  await student.evaluate(() => window.wisWalletQa.release());
  await student.waitForTimeout(75);
  assert.equal(await student.getByText("180 ₩s", { exact: true }).count(), 1);
  assert.equal(
    await student.getByText("시작 지급", { exact: true }).count(),
    0,
  );
  await student.evaluate(() => {
    window.wisWalletQa.failRead = true;
  });
  await student
    .getByRole("button", { name: "이전 기록 더 보기", exact: true })
    .click();
  await student
    .getByRole("button", { name: "다시 불러오기", exact: true })
    .waitFor();
  await student.evaluate(() => {
    window.wisWalletQa.failRead = false;
  });
  await student
    .getByRole("button", { name: "다시 불러오기", exact: true })
    .click();
  await student
    .getByRole("button", { name: "이전 기록 더 보기", exact: true })
    .waitFor();
  checks.push(
    "Student game filtering, late pre-update page response rejected, failure and retry preserve the committed balance.",
  );
  await student.close();
  const revisionRefresh = await open();
  await revisionRefresh
    .getByText("충무공 도전 비용", { exact: true })
    .waitFor();
  await revisionRefresh.evaluate(() => {
    window.wisWalletQa.balance = 180;
    window.wisWalletQa.revision = 5;
    // The older-page read succeeds with a new account revision. Only the
    // required replacement first-page read fails, exercising the handoff.
    window.wisWalletQa.failCoreRead = true;
  });
  await revisionRefresh
    .getByRole("button", { name: "이전 기록 더 보기", exact: true })
    .click();
  const coreRetry = revisionRefresh.getByRole("button", {
    name: "다시 불러오기",
    exact: true,
  });
  await coreRetry.waitFor();
  assert.equal(await coreRetry.isEnabled(), true);
  assert.deepEqual(
    await revisionRefresh.evaluate(() =>
      window.wisWalletQa.calls
        .filter((row) => row.kind === "page")
        .map((row) => row.cursor),
    ),
    ["", "older", ""],
  );
  assert.equal(
    await revisionRefresh.getByText("불러오는 중…", { exact: true }).count(),
    0,
  );
  await revisionRefresh.screenshot({
    path: path.join(evidence, "student-revision-refresh-failed.png"),
    fullPage: true,
  });
  // Repeated failure remains retryable, then a successful read restores both
  // the current balance and the older-page control without a page reload.
  await coreRetry.click();
  await revisionRefresh.waitForFunction(
    () =>
      window.wisWalletQa.calls.filter((row) => row.kind === "page").length ===
      4,
  );
  await coreRetry.waitFor();
  assert.equal(await coreRetry.isEnabled(), true);
  await revisionRefresh.evaluate(() => {
    window.wisWalletQa.failCoreRead = false;
  });
  await coreRetry.click();
  await revisionRefresh.getByText("180 ₩s", { exact: true }).waitFor();
  const recoveredMore = revisionRefresh.getByRole("button", {
    name: "이전 기록 더 보기",
    exact: true,
  });
  await recoveredMore.waitFor();
  assert.equal(await recoveredMore.isEnabled(), true);
  assert.equal(
    await revisionRefresh.getByText("업데이트 중", { exact: true }).count(),
    0,
  );
  await recoveredMore.press("Enter");
  await revisionRefresh.getByText("시작 지급", { exact: true }).waitFor();
  assert.equal(await recoveredMore.count(), 0);
  checks.push(
    "A changed revision during older-page loading triggers a first-page refresh; failed refresh and repeated failure remain retryable, then balance and enabled pagination recover without reloading the page.",
  );
  await revisionRefresh.close();
  const teacher = await open(1280, true);
  const pick = teacher.getByRole("checkbox", { name: "합성학생 선택", exact: true });
  await pick.waitFor();
  await teacher.waitForTimeout(80);
  assert.deepEqual(
    await teacher.evaluate(() => window.wisWalletQa.calls.map((call) => call.kind).sort()),
    ["policy", "roster", "school"],
    "The merged overview reads no ledger until a history is opened",
  );
  await pick.check();
  const panel = teacher.getByRole("complementary", { name: "위스 지급·환수", exact: true });
  await panel.getByPlaceholder("지급할 위스 수량").fill("10");
  await panel.getByLabel("지급 사유", { exact: true }).fill("수업 참여");
  await panel.getByRole("button", { name: "1명에게 10위스 지급", exact: true }).click();
  await teacher.waitForFunction(() =>
    window.wisWalletQa.toasts.some((row) => row.tone === "success" && row.title === "1명에게 10위스를 지급했습니다."),
  );
  const grantCalls = await teacher.evaluate(() =>
    window.wisWalletQa.calls.filter((call) => !["policy", "roster", "school"].includes(call.kind)),
  );
  assert.deepEqual(grantCalls.map((call) => call.kind), ["batch"], "One batch command, no follow-up reads");
  assert.deepEqual(grantCalls[0].targets, [{ uid: "student-a", accountId: "acct-student-a", revision: 4 }]);
  assert.deepEqual(grantCalls[0].scope, await teacher.evaluate(() => window.wisWalletQa.fixtureScope));
  assert.equal(grantCalls[0].delta, 10);
  assert.equal(grantCalls[0].reason, "수업 참여");
  await teacher.getByText("110 ₩s", { exact: true }).waitFor();
  await teacher.getByText("640 ₩s", { exact: true }).waitFor();
  assert.equal(await pick.isChecked(), false, "Granted students leave the selection");
  await panel.getByRole("group", { name: "최근 사유", exact: true })
    .getByRole("button", { name: "수업 참여", exact: true }).waitFor();
  assert.equal(await panel.getByPlaceholder("지급할 위스 수량").inputValue(), "10", "Amount stays for the next class");
  await teacher.screenshot({ path: path.join(evidence, "teacher-grant-1280.png"), fullPage: true });
  await teacher.close();
  checks.push(
    "Merged overview: one checked student, one batch command carrying the list's account revision and scope; balance and cumulative total update locally without any follow-up read; amount and recent reason stay.",
  );
  const race = await open(1280, true);
  const racePick = race.getByRole("checkbox", { name: "합성학생 선택", exact: true });
  await racePick.check();
  await race.evaluate(() => {
    // Another change reached the account after the list read.
    window.wisWalletQa.revision = 6;
    window.wisWalletQa.holdNext = true;
  });
  const racePanel = race.getByRole("complementary", { name: "위스 지급·환수", exact: true });
  await racePanel.getByPlaceholder("지급할 위스 수량").fill("10");
  await racePanel.getByLabel("지급 사유", { exact: true }).fill("수업 참여");
  await racePanel.getByRole("button", { name: "1명에게 10위스 지급", exact: true }).click();
  await race.waitForFunction(() => typeof window.wisWalletQa.release === "function");
  await race.getByText("110 ₩s", { exact: true }).waitFor();
  assert.equal(await race.getByText("630 ₩s", { exact: true }).count(), 1, "Totals wait for the follow-up read");
  await race.evaluate(() => {
    window.wisWalletQa.revision = 5;
    window.wisWalletQa.balance = 95;
    window.wisWalletQa.release();
  });
  await race.waitForTimeout(80);
  assert.equal(await race.getByText("110 ₩s", { exact: true }).count(), 1, "An older follow-up cannot replace the committed balance");
  await racePick.check();
  await race.evaluate(() => {
    window.wisWalletQa.revision = 20;
    window.wisWalletQa.failRead = true;
  });
  await racePanel.getByRole("button", { name: "1명에게 10위스 지급", exact: true }).click();
  await race.waitForFunction(() => window.wisWalletQa.grantCount === 2);
  await race.waitForTimeout(80);
  assert.equal(await race.evaluate(() => window.wisWalletQa.toasts.filter((row) => row.tone === "error").length), 0);
  assert.equal(await race.evaluate(() => window.wisWalletQa.calls.filter((call) => call.kind === "batch").length), 2);
  assert.equal(await race.evaluate(() => window.wisWalletQa.calls.filter((call) => call.kind === "roster").length), 1);
  await race.close();
  checks.push(
    "A grant on an account changed since the list read reads that one wallet afterwards; an older held reply cannot replace the committed balance and a failed follow-up reports no failure, re-sends nothing and rereads no roster.",
  );
  for (const width of [390, 768]) {
    const narrow = await open(width, true);
    const narrowPick = narrow.getByRole("checkbox", { name: "합성학생 선택", exact: true });
    await narrowPick.check();
    const box = await narrow.locator(".wis-row-pick").first().boundingBox();
    assert(box.height >= 44, `${width}: a row is at least 44px tall`);
    const side = narrow.getByRole("complementary", { name: "위스 지급·환수", exact: true });
    let form = side;
    if (!(await side.count())) {
      const dock = narrow.getByRole("region", { name: "위스 지급·환수 선택", exact: true });
      await dock.getByText("1명 선택", { exact: true }).waitFor();
      await dock.getByRole("button", { name: "지급·환수", exact: true }).click();
      form = narrow.getByRole("dialog", { name: "위스 지급·환수", exact: true });
      await form.waitFor();
    }
    assert.equal(width === 390 ? form !== side : true, true, "Phones use the selection bar and sheet");
    await form.getByPlaceholder("지급할 위스 수량").fill("5");
    await form.getByLabel("지급 사유", { exact: true }).fill("발표");
    const overflow = await narrow.evaluate(() => document.documentElement.scrollWidth);
    assert(overflow <= width, `${width}: no horizontal overflow with the grant form open`);
    await narrow.screenshot({ path: path.join(evidence, `teacher-grant-form-${width}.png`), fullPage: false });
    await form.getByRole("button", { name: "1명에게 5위스 지급", exact: true }).click();
    await narrow.waitForFunction(() => window.wisWalletQa.toasts.some((row) => row.tone === "success"));
    await narrow.getByText("105 ₩s", { exact: true }).waitFor();
    assert.equal(await narrow.getByRole("dialog").count(), 0, "The sheet closes once everyone is granted");
    layouts.push({ teacher: true, width, grantForm: form === side ? "side" : "sheet" });
    await narrow.screenshot({ path: path.join(evidence, `teacher-grant-done-${width}.png`), fullPage: true });
    await narrow.close();
  }
  checks.push("390/768: rows are at least 44px, phones grant from the selection bar's sheet, no horizontal overflow, and the sheet closes after a full grant.");
  const overview = await open(1280, true);
  await openDetail(overview);
  await overview.getByText("충무공 도전 비용", { exact: true }).waitFor();
  await overview.evaluate(() => {
    window.wisWalletQa.editable = true;
  });
  await overview
    .getByRole("button", { name: "거래 내역 새로고침", exact: true })
    .click();
  await overview.getByText("수정할 지급", { exact: true }).click();
  await overview.evaluate(() => {
    window.wisWalletQa.holdRosterNext = true;
  });
  await overview
    .getByRole("button", { name: "내역 취소", exact: true })
    .click();
  await overview.waitForFunction(
    () => typeof window.wisWalletQa.releaseRoster === "function",
  );
  await overview.evaluate(() => {
    window.wisWalletQa.balance = 180;
    window.wisWalletQa.revision = 6;
  });
  await overview
    .getByRole("button", { name: "거래 내역 새로고침", exact: true })
    .click();
  await overview.getByText("최신 지급 내역", { exact: true }).waitFor();
  await overview.evaluate(() => {
    window.wisWalletQa.holdNext = true;
    window.wisWalletQa.releaseRoster();
  });
  await overview.waitForFunction(
    () => typeof window.wisWalletQa.release === "function",
  );
  assert((await overview.getByText("180 ₩s", { exact: true }).count()) > 0);
  assert.equal(await overview.getByText("100 ₩s", { exact: true }).count(), 0);
  await overview.evaluate(() => window.wisWalletQa.release());
  await overview.getByText("최신 지급 내역", { exact: true }).waitFor();
  await overview.close();
  checks.push(
    "A delayed overview roster at revision 4 cannot replace the already displayed revision 6 balance, including while its follow-up ledger is pending.",
  );

  const scope = await open(1280, true);
  await openDetail(scope);
  await scope.getByText("충무공 도전 비용", { exact: true }).waitFor();
  await scope.evaluate(() => {
    window.wisWalletQa.editable = true;
  });
  await scope
    .getByRole("button", { name: "거래 내역 새로고침", exact: true })
    .click();
  await scope.getByText("수정할 지급", { exact: true }).click();
  await scope.evaluate(() => {
    window.wisWalletQa.holdRosterNext = true;
  });
  await scope.getByRole("button", { name: "내역 취소", exact: true }).click();
  await scope.waitForFunction(
    () => typeof window.wisWalletQa.releaseRoster === "function",
  );
  await scope.evaluate(() => {
    window.wisWalletQa.balance = 70;
    window.wisWalletQa.revision = 2;
    window.wisWalletQa.setSemester("1");
  });
  await scope.getByText("70 ₩s", { exact: true }).first().waitFor();
  const readsAfterSwitch = await scope.evaluate(
    () => window.wisWalletQa.calls.filter((row) => row.kind === "page").length,
  );
  await scope.evaluate(() => window.wisWalletQa.releaseRoster());
  await scope.waitForTimeout(80);
  assert.equal(
    await scope.evaluate(
      () =>
        window.wisWalletQa.calls.filter((row) => row.kind === "page").length,
    ),
    readsAfterSwitch,
  );
  assert((await scope.getByText("70 ₩s", { exact: true }).count()) > 0);
  assert.equal(await scope.getByText("100 ₩s", { exact: true }).count(), 0);
  await scope.close();
  checks.push(
    "Semester switch resets revision guards; an old overview response cannot overwrite the new semester balance or start another old-scope ledger read.",
  );

  const foreground = await open();
  await foreground.getByText("충무공 도전 비용", { exact: true }).waitFor();
  const initialReads = await foreground.evaluate(
    () => window.wisWalletQa.calls.filter((row) => row.kind === "page").length,
  );
  await foreground.evaluate(() => {
    window.removeExtraForeground = window.addForegroundSubscriber();
    window.wisWalletQa.balance = 180;
    window.wisWalletQa.revision = 6;
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("online"));
  });
  await foreground.waitForTimeout(260);
  assert.equal(
    await foreground.evaluate(
      () =>
        window.wisWalletQa.calls.filter((row) => row.kind === "page").length,
    ),
    initialReads,
  );
  await foreground.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("online"));
  });
  await foreground.getByText("180 ₩s", { exact: true }).waitFor();
  assert.equal(
    await foreground.evaluate(
      () =>
        window.wisWalletQa.calls.filter((row) => row.kind === "page").length,
    ),
    initialReads + 1,
  );
  await foreground.evaluate(() => {
    window.wisWalletQa.setAuthenticated(false);
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("online"));
  });
  await foreground.waitForTimeout(260);
  assert.equal(
    await foreground.evaluate(
      () =>
        window.wisWalletQa.calls.filter((row) => row.kind === "page").length,
    ),
    initialReads + 1,
  );
  const beforeUnmountRevision = await foreground.evaluate(() =>
    window.getWisRevision(),
  );
  await foreground.evaluate(() => {
    window.wisWalletQa.setAuthenticated(true);
    window.dispatchEvent(new Event("focus"));
    window.removeExtraForeground();
    window.unmountWalletFixture();
  });
  await foreground.waitForTimeout(260);
  assert.equal(
    await foreground.evaluate(() => window.getWisRevision()),
    beforeUnmountRevision,
  );
  await foreground.close();
  const teacherForeground = await open(1280, true);
  await openDetail(teacherForeground);
  await teacherForeground
    .getByText("충무공 도전 비용", { exact: true })
    .waitFor();
  const teacherReads = await teacherForeground.evaluate(
    () => window.wisWalletQa.calls.length,
  );
  await teacherForeground.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("online"));
  });
  await teacherForeground.waitForTimeout(260);
  assert.equal(
    await teacherForeground.evaluate(() => window.wisWalletQa.calls.length),
    teacherReads,
  );
  await teacherForeground.close();
  checks.push(
    "Visible student focus/visibility/online bursts refresh once across shared subscribers; hidden, signed-out and teacher sessions do not read; unmount cancels the pending foreground event.",
  );
  for (const [tab, expected] of [
    ["policy", ["policy"]],
    ["ranks", ["policy"]],
    ["products", ["products"]],
    ["requests", ["orders"]],
    ["grant", ["policy", "roster", "school"]],
  ]) {
    const scoped = await open(1280, true, tab);
    if (tab === "grant")
      await scoped.waitForFunction(() => location.hash === "#/teacher/points");
    if (expected.length)
      await scoped.waitForFunction(() => window.wisWalletQa.calls.length > 0);
    await scoped.waitForTimeout(120);
    assert.deepEqual(
      await scoped.evaluate(() =>
        window.wisWalletQa.calls.map((call) => call.kind).sort(),
      ),
      [...expected].sort(),
      `${tab} only reads its own dependencies`,
    );
    await scoped.close();
  }
  checks.push(
    "Teacher policy/ranks read only policy; products only catalog; requests only orders; the former grant tab opens the merged overview (one roster page, no ledger).",
  );
  // The fixture renders this page for every route, so only the redirect is checked.
  const stocks = await open(1280, true, "stocks");
  await stocks.waitForFunction(() => location.hash === "#/teacher/wispi");
  await stocks.close();
  checks.push("The former WsPI tab redirects to its own menu.");
  for (const width of [320, 390, 768, 1440]) {
    const shop = await open(width, true, "products");
    const tabs = shop.getByRole("navigation", { name: "위스 상점 메뉴", exact: true });
    await tabs.waitFor();
    assert.deepEqual(await tabs.getByRole("link").allTextContents(), ["상품 관리", "구매 요청 관리", "경매 관리"]);
    assert.equal(await tabs.getByRole("link", { name: "상품 관리", exact: true }).getAttribute("aria-current"), "page");
    assert.equal(await shop.locator('.wis-village-navigation').count(), 0, "Shop siblings live in the primary sidebar");
    await tabs.getByRole("link", { name: "구매 요청 관리", exact: true }).press("Enter");
    await shop.waitForFunction(() => window.wisWalletQa.calls.some(call => call.kind === "orders"));
    assert.equal(await tabs.getByRole("link", { name: "구매 요청 관리", exact: true }).getAttribute("aria-current"), "page");
    assert.deepEqual(await shop.evaluate(() => window.wisWalletQa.calls.map(call => call.kind).sort()), ["orders", "products"]);
    const layout = await shop.evaluate(() => {
      const header = document.querySelector('.teacher-sub-navigation--tabs');
      const style = getComputedStyle(header);
      return { scrollWidth: document.documentElement.scrollWidth, background: style.backgroundColor, shadow: style.boxShadow };
    });
    assert(layout.scrollWidth <= width, `Shop tabs overflow at ${width}`);
    assert.equal(layout.background, "rgba(0, 0, 0, 0)");
    assert.equal(layout.shadow, "none");
    await shop.screenshot({ path: path.join(evidence, `teacher-shop-tabs-${width}.png`), fullPage: true });
    await shop.close();
  }
  checks.push("Actual ManagePoints shop tabs at 320/390/768/1440: three internal destinations, keyboard navigation, unchanged catalog/order reads, transparent header, no overflow.");
  for (const width of [320, 390, 768, 1280, 1440]) {
    const shop = await open(width, false, "shop");
    const tabs = shop.getByRole("navigation", { name: "위스 상점 메뉴", exact: true });
    await tabs.waitFor();
    await shop.waitForFunction(() => window.wisWalletQa.calls.some(call => call.kind === "products"));
    assert.deepEqual(await tabs.getByRole("link").allTextContents(), ["위스 상점", "경매", "구매 내역"]);
    assert.equal(await shop.getByRole("heading", { name: "위스 상점", exact: true }).count(), 1);
    assert.equal(await shop.getByRole("navigation").count(), 1, "Only the shop's own destinations are repeated inside the page");
    const before = await shop.evaluate(() => window.wisWalletQa.calls.length);
    await tabs.getByRole("link", { name: "구매 내역", exact: true }).press("Enter");
    await shop.waitForFunction(() => window.wisWalletQa.calls.some(call => call.kind === "orders"));
    assert.deepEqual(await shop.evaluate(start => window.wisWalletQa.calls.slice(start).map(call => call.kind), before), ["orders"]);
    assert.equal(await tabs.getByRole("link", { name: "구매 내역", exact: true }).getAttribute("aria-current"), "page");
    await shop.goBack();
    await shop.waitForFunction(() => location.hash.endsWith("tab=shop"));
    assert.equal(await tabs.getByRole("link", { name: "위스 상점", exact: true }).getAttribute("aria-current"), "page");
    await shop.goForward();
    await shop.waitForFunction(() => location.hash.endsWith("tab=orders"));
    const layout = await shop.evaluate(() => {
      const style = getComputedStyle(document.querySelector('.teacher-sub-navigation--tabs'));
      return { scroll: document.documentElement.scrollWidth, background: style.backgroundColor, shadow: style.boxShadow };
    });
    assert(layout.scroll <= width, `Student shop overflows at ${width}`);
    assert.equal(layout.background, "rgba(0, 0, 0, 0)");
    assert.equal(layout.shadow, "none");
    await shop.screenshot({ path: path.join(evidence, `student-shop-tabs-${width}.png`), fullPage: true });
    await shop.close();
  }
  checks.push("Student shop at 320/390/768/1280/1440: one title and one tab row, purchase history keyboard/back/forward navigation, only one deferred order read, transparent header and no overflow.");
  const paging = await open(1280, true);
  await listReady(paging);
  await paging.evaluate(() => {
    window.wisWalletQa.pageRows = Array.from({ length: 45 }, (_, index) => ({
      uid: "fixture-" + String(index).padStart(2, "0"),
      studentName: "가학생" + String(index + 1).padStart(2, "0"),
      grade: "3",
      class: index < 22 ? "1" : "2",
      number: String((index % 22) + 1),
      balance: 100 - index,
      revision: 4,
      earnedTotal: 200 - index,
      rankEarnedTotal: 200 - index,
      spentTotal: index,
      adjustedTotal: 0,
    }));
  });
  await paging.getByRole("button", { name: "보유 위스", exact: true }).click();
  await paging.getByText("현재 페이지 20명", { exact: true }).waitFor();
  const list = paging.getByRole("region", {
    name: "학생별 위스 목록",
    exact: true,
  });
  await list.getByRole("button", { name: "다음", exact: true }).press("Enter");
  await paging.getByText("2페이지", { exact: true }).waitFor();
  await paging.waitForFunction(
    () =>
      window.wisWalletQa.calls.filter((call) => call.kind === "roster").at(-1)
        ?.cursor === "fixture-19",
  );
  await list.getByRole("button", { name: "이전", exact: true }).click();
  await paging.getByText("1페이지", { exact: true }).waitFor();
  await paging.evaluate(() => {
    window.wisWalletQa.failRoster = true;
  });
  await list.getByRole("button", { name: "다음", exact: true }).click();
  await paging
    .getByRole("alert")
    .filter({ hasText: "synthetic roster failed" })
    .waitFor();
  await paging.evaluate(() => {
    window.wisWalletQa.failRoster = false;
  });
  await paging
    .getByRole("button", { name: "다시 불러오기", exact: true })
    .click();
  await paging.getByText("현재 페이지 20명", { exact: true }).waitFor();
  await list.getByRole("button", { name: "이전", exact: true }).click();
  await paging.getByText("현재 페이지 20명", { exact: true }).waitFor();
  await paging.evaluate(() => {
    window.wisWalletQa.changedRosterPage = true;
  });
  await list.getByRole("button", { name: "다음", exact: true }).click();
  await paging.waitForFunction(
    () =>
      !window.wisWalletQa.changedRosterPage &&
      window.wisWalletQa.calls.filter((call) => call.kind === "roster").at(-1)
        ?.cursor === "",
  );
  await paging.getByText("1페이지", { exact: true }).waitFor();
  await paging.getByText("현재 페이지 20명", { exact: true }).waitFor();
  await paging.getByLabel("학년 필터", { exact: true }).selectOption("3");
  await paging.getByLabel("반 필터", { exact: true }).selectOption("2");
  await paging.getByText("현재 페이지 23명", { exact: true }).waitFor();
  await paging.getByLabel("번호 필터", { exact: true }).fill("1");
  await paging.getByText("현재 페이지 2명", { exact: true }).waitFor();
  await paging
    .getByLabel("학생 이름 앞부분 검색", { exact: true })
    .fill("가학생23");
  await paging.getByText("현재 페이지 1명 · 이름순", { exact: true }).waitFor();
  assert.equal(
    await paging
      .getByRole("button", { name: "보유 위스", exact: true })
      .isDisabled(),
    true,
  );
  assert.equal(
    await paging
      .getByLabel("학생 이름 앞부분 검색", { exact: true })
      .evaluate((element) => element === document.activeElement),
    true,
  );
  const queries = await paging.evaluate(() =>
    window.wisWalletQa.calls.filter((call) => call.kind === "roster"),
  );
  assert(
    queries.every((call) => call.limit === (call.selection.classNumber ? 50 : 20)),
    "A chosen class is read as one page of up to 50",
  );
  assert.deepEqual(queries.at(-1).selection, {
    grade: "3",
    classNumber: "2",
    studentNumber: "1",
    namePrefix: "가학생23",
    sortField: "balance",
    direction: "desc",
  });
  await paging.screenshot({
    path: path.join(evidence, "teacher-server-filtered-page.png"),
    fullPage: true,
  });
  await paging.close();
  checks.push(
    "Overview sends 20-row cursor queries (one 50-row page for a chosen class); keyboard next/previous, failed next-page retry, changed-generation first-page recovery, grade/class/number/prefix filters and search focus retention pass. Search uses name order and disables conflicting numeric sort.",
  );
  const group = await open(1280, true);
  await listReady(group);
  await group.evaluate(() => {
    window.wisWalletQa.pageRows = Array.from({ length: 50 }, (_, index) => ({
      uid: "group-" + String(index).padStart(2, "0"),
      studentName: "나학생" + String(index + 1).padStart(2, "0"),
      grade: "3",
      class: index < 25 ? "1" : "2",
      number: String((index % 25) + 1),
      balance: 100 - index,
      revision: 4,
      earnedTotal: 200,
      rankEarnedTotal: 200,
      spentTotal: 0,
      adjustedTotal: 0,
    }));
    window.wisWalletQa.failGrantUid = "group-03";
  });
  await group.getByLabel("학년 필터", { exact: true }).selectOption("3");
  await group.getByLabel("반 필터", { exact: true }).selectOption("1");
  await group.getByText("현재 페이지 25명", { exact: true }).waitFor();
  await group.getByRole("checkbox", { name: "현재 페이지 전체 선택", exact: true }).check();
  await group.getByLabel("반 필터", { exact: true }).selectOption("2");
  await group.getByText("현재 페이지 25명", { exact: true }).waitFor();
  await group.getByRole("checkbox", { name: "나학생26 선택", exact: true }).check();
  await group.getByRole("checkbox", { name: "나학생27 선택", exact: true }).check();
  const groupPanel = group.getByRole("complementary", { name: "위스 지급·환수", exact: true });
  await groupPanel.getByText("27명", { exact: true }).waitFor();
  await groupPanel.getByPlaceholder("지급할 위스 수량").fill("3");
  await groupPanel.getByText("총 81위스", { exact: true }).waitFor();
  await groupPanel.getByLabel("지급 사유", { exact: true }).fill("모둠 활동");
  const rosterBefore = await group.evaluate(() => window.wisWalletQa.calls.filter((call) => call.kind === "roster").length);
  await group.evaluate(() => { window.wisWalletQa.grantDelay = 15; });
  await groupPanel.getByRole("button", { name: "27명에게 3위스 지급", exact: true }).click();
  await groupPanel.getByRole("status").getByText(/\/27명 지급 중$/).waitFor();
  await group.waitForFunction(() => window.wisWalletQa.toasts.some((row) => row.title === "26명만 지급했습니다."));
  const batch = await group.evaluate(() => window.wisWalletQa.calls.filter((call) => call.kind === "batch"));
  assert.equal(batch.length, 1);
  assert.equal(batch[0].targets.length, 27);
  assert(batch[0].targets.every((target) => target.accountId === "acct-" + target.uid && target.revision === 4), "Every target reuses its list revision");
  assert.equal(await group.evaluate(() => window.wisWalletQa.calls.filter((call) => ["page", "wallet"].includes(call.kind)).length), 0);
  assert.equal(await group.evaluate(() => window.wisWalletQa.calls.filter((call) => call.kind === "roster").length), rosterBefore);
  const issues = groupPanel.getByRole("alert");
  await issues.getByText("처리하지 못한 학생 1명", { exact: true }).waitFor();
  await issues.getByText("나학생04 · 보유 위스가 부족합니다.", { exact: true }).waitFor();
  await groupPanel.getByText("1명", { exact: true }).waitFor();
  await groupPanel.getByRole("button", { name: "나학생04 선택 해제", exact: true }).waitFor();
  await group.getByText("78 ₩s", { exact: true }).waitFor();
  await group.screenshot({ path: path.join(evidence, "teacher-group-grant-1280.png"), fullPage: true });
  await groupPanel.getByRole("button", { name: "환수", exact: true }).click();
  await groupPanel.getByPlaceholder("환수할 위스 수량").fill("500");
  await groupPanel.getByText("보유 위스가 500보다 적은 학생 1명은 환수되지 않습니다.", { exact: true }).waitFor();
  await group.close();
  checks.push(
    "Group grant: a whole class (one 50-row read) plus two students of another class in one batch of 27 commands with list revisions and no reads; progress is shown, a refused student stays selected with its reason, the others update locally, and reclaim warns about short balances.",
  );
  const abandoned = await open(1280, true);
  await listReady(abandoned);
  await abandoned.evaluate(() => {
    window.wisWalletQa.holdRosterNext = true;
  });
  await abandoned
    .getByRole("button", { name: "보유 위스", exact: true })
    .click();
  await abandoned.waitForFunction(
    () => typeof window.wisWalletQa.releaseRoster === "function",
  );
  await abandoned.evaluate(() => {
    location.hash = "/teacher/manage-points?tab=products";
  });
  await abandoned.waitForFunction(() =>
    window.wisWalletQa.calls.some((call) => call.kind === "products"),
  );
  const beforeRelease = await abandoned.evaluate(
    () =>
      window.wisWalletQa.calls.filter((call) => call.kind === "page").length,
  );
  await abandoned.evaluate(() => window.wisWalletQa.releaseRoster());
  await abandoned.waitForTimeout(100);
  assert.equal(
    await abandoned.evaluate(
      () =>
        window.wisWalletQa.calls.filter((call) => call.kind === "page").length,
    ),
    beforeRelease,
  );
  await abandoned.evaluate(() => {
    location.hash = "/teacher/manage-points?tab=overview";
  });
  await listReady(abandoned);
  await abandoned.evaluate(() => {
    window.wisWalletQa.holdRosterNext = true;
  });
  await abandoned
    .getByRole("button", { name: "상점 사용", exact: true })
    .click();
  await abandoned.waitForFunction(
    () => typeof window.wisWalletQa.releaseRoster === "function",
  );
  await abandoned.evaluate(() => {
    window.wisWalletQa.balance = 70;
    window.wisWalletQa.revision = 1;
    window.wisWalletQa.switchIdentity();
  });
  await abandoned.getByText("70 ₩s", { exact: true }).first().waitFor();
  await abandoned.evaluate(() => window.wisWalletQa.releaseRoster());
  await abandoned.waitForTimeout(100);
  assert.equal(await abandoned.getByText("100 ₩s", { exact: true }).count(), 0);
  await abandoned.close();
  checks.push(
    "A completed abandoned tab request cannot block re-entry or launch hidden ledger reads; an account switch resets cached revisions and rejects a held prior-account overview response.",
  );
  // Shared seed: products for the grid, one order per step for the tables.
  const at = (minute) => ({ seconds: 1796860800 + minute * 60, nanoseconds: 0 });
  const shopSeed = {
    products: Array.from({ length: 7 }, (_, index) => ({
      id: "product-" + index,
      name: index === 2 ? "아주 긴 이름의 합성 상품 세트 두 줄 확인" : "합성 상품 " + (index + 1),
      description: "합성 설명 " + (index + 1),
      price: 120 * (index + 1),
      stock: 12,
      // The hidden sold-out product without orders shows three buttons (edit, resume, archive).
      availableStock: index === 4 || index === 6 ? 0 : 9 - index,
      reservedStock: index === 6 ? 0 : 1,
      soldStock: 2,
      isActive: index !== 6,
      sortOrder: index,
      imageUrl: "",
    })),
    orders: [
      ["order-1", "student-a", "합성학생", "3", "1", "7", "requested", "색동 공기", 300, "빨강으로 주세요"],
      ["order-2", "student-b", "나학생", "2", "4", "21", "requested", "역사 연필", 150, ""],
      ["order-3", "student-c", "다학생", "1", "2", "3", "approved", "색동 공기", 300, ""],
      ["order-4", "student-d", "라학생", "3", "1", "12", "approved", "색동 공기", 600, "경매 낙찰 · 패들 3"],
      ["order-5", "student-e", "마학생", "3", "3", "5", "ready", "역사 연필", 150, ""],
      ["order-6", "student-f", "바학생", "2", "1", "9", "fulfilled", "역사 연필", 150, ""],
      ["order-7", "student-g", "사학생", "1", "5", "30", "rejected", "색동 공기", 300, ""],
    ].map(([id, uid, studentName, grade, classNumber, number, status, productName, price, memo], index) => ({
      id, uid, studentName, grade, class: classNumber, number, status, productName,
      productId: productName, priceSnapshot: price, quantity: price === 600 ? 2 : 1, memo,
      reviewedBy: "", reviewReason: status === "rejected" ? "재고 부족" : "",
      requestedAt: at(index), reviewedAt: status === "requested" ? null : at(index + 10),
      fulfilledAt: status === "fulfilled" ? at(index + 20) : null,
    })),
  };
  for (const [width, columns] of [[1280, 5], [768, 4], [390, 2]]) {
    const products = await open(width, true, "products", shopSeed);
    await products.getByRole("heading", { name: "합성 상품 1", exact: true }).waitFor();
    const grid = await products.evaluate(() => {
      const element = document.querySelector(".teacher-wis-shop__products");
      return {
        columns: getComputedStyle(element).gridTemplateColumns.split(" ").length,
        scroll: document.documentElement.scrollWidth,
        firstRow: [...element.children].filter((card) => card.offsetTop === element.children[0].offsetTop).length,
      };
    });
    assert.equal(grid.columns, columns, `${width}: product grid has ${columns} columns`);
    assert.equal(grid.firstRow, columns, `${width}: the first row holds ${columns} cards`);
    assert(grid.scroll <= width, `${width}: product grid does not overflow`);
    const wrapped = await products.evaluate(() =>
      [...document.querySelectorAll(".teacher-wis-shop__product-actions .teacher-wis-shop__button")]
        .filter((button) => button.getBoundingClientRect().height > 48 || button.scrollWidth > button.clientWidth + 1)
        .map((button) => button.textContent));
    assert.deepEqual(wrapped, [], `${width}: product buttons keep one line of text`);
    assert.equal(await products.locator(".teacher-wis-shop__product-actions").filter({ hasText: "보관" }).locator("button").count(), 3, `${width}: the archive case has three buttons`);
    // Two buttons share one row whenever they fit (wide 5 columns); phones and tablets stack the edit button.
    const twoRow = await products.evaluate(() => {
      const actions = [...document.querySelectorAll(".teacher-wis-shop__product-actions")].find((row) => row.children.length === 2);
      return actions ? new Set([...actions.children].map((button) => Math.round(button.getBoundingClientRect().top))).size : 0;
    });
    assert.equal(twoRow, width >= 1024 ? 1 : 2, `${width}: two product buttons ${width >= 1024 ? "share one row" : "stack"}`);
    await products.screenshot({ path: path.join(evidence, `teacher-products-${width}.png`), fullPage: true });
    await products.close();
  }
  checks.push("Teacher product management uses the student shop's columns: 5 at 1280, 4 at 768, 2 at 390, without overflow.");
  for (const width of [1280, 390]) {
    const orders = await open(width, true, "requests", shopSeed);
    const panel = orders.locator("#wis-orders-panel");
    await panel.getByText("합성학생", { exact: true }).waitFor();
    const wide = width >= 1024;
    for (const [step, name] of [["requested", "합성학생"], ["approved", "다학생"], ["ready", "마학생"], ["history", "바학생"]]) {
      if (step !== "requested")
        await orders.locator(".teacher-wis-orders__steps button").filter({ hasText: step === "approved" ? "상품 준비" : step === "ready" ? "전달" : "완료·취소 내역" }).first().click();
      await panel.getByText(name, { exact: true }).waitFor();
      const row = panel.locator(".teacher-wis-orders__row").filter({ hasText: name }).first();
      const cells = await row.locator(".wis-student-cells > span").allInnerTexts();
      assert.equal(cells.length, 4, `${width} ${step}: four student cells`);
      const head = await panel.locator(".teacher-wis-orders__columns .wis-student-cells.is-head").first().innerText();
      assert.equal(head.replace(/\s+/g, " ").trim(), "학년 반 번호 이름", `${width} ${step}: student column titles`);
      const xs = await panel.evaluate(() => {
        const headCells = [...document.querySelectorAll("#wis-orders-panel .wis-student-cells.is-head > span")].slice(0, 4);
        const rowCells = [...document.querySelector("#wis-orders-panel .teacher-wis-orders__row .wis-student-cells").children];
        return headCells.map((cell, index) => Math.round(cell.getBoundingClientRect().left - rowCells[index].getBoundingClientRect().left));
      });
      assert.deepEqual(xs, [0, 0, 0, 0], `${width} ${step}: titles line up with the cells`);
      if (step === "requested" || step === "history") {
        const info = row.locator(".teacher-wis-orders__info button");
        const time = row.locator(".teacher-wis-orders__time");
        assert.equal(await info.isVisible(), !wide, `${width} ${step}: the i holds the time only when narrow`);
        assert.equal(await time.isVisible(), wide, `${width} ${step}: the time column shows only when wide`);
      }
      assert((await orders.evaluate(() => document.documentElement.scrollWidth)) <= width, `${width} ${step}: no overflow`);
      await orders.screenshot({ path: path.join(evidence, `teacher-orders-${step}-${width}.png`), fullPage: true });
    }
    if (!wide) {
      await orders.locator(".teacher-wis-orders__steps button").filter({ hasText: "새 주문" }).first().click();
      const info = panel.locator(".teacher-wis-orders__row").filter({ hasText: "합성학생" }).locator(".teacher-wis-orders__info button");
      await info.click();
      await orders.getByRole("tooltip").filter({ hasText: "주문 시각" }).waitFor();
      await orders.screenshot({ path: path.join(evidence, `teacher-orders-info-${width}.png`) });
    }
    await orders.close();
  }
  checks.push("Purchase requests at 1280 and 390: every step shows grade/class/number/name cells aligned under their titles; narrow rows move the time into an i popover, wide rows show it as a column; no overflow.");
  for (const width of [1280, 390]) {
    const roster = await open(width, true);
    await listReady(roster);
    const row = roster.locator(".wis-row").first();
    assert.equal(
      (await row.locator(".wis-student-cells > span").allInnerTexts()).map((text) => text.split("\n")[0]).join("|"),
      "3|1|7|합성학생",
    );
    const xs = await roster.evaluate(() => {
      const head = [...document.querySelectorAll(".wis-list-head .wis-student-cells > span")];
      const cells = [...document.querySelector(".wis-row .wis-student-cells").children];
      return head.map((cell, index) => Math.round(cell.getBoundingClientRect().left - cells[index].getBoundingClientRect().left));
    });
    assert.deepEqual(xs, [0, 0, 0, 0], `${width}: overview titles line up with the cells`);
    assert.equal(await row.locator(".wis-row-earned").isVisible(), width >= 1024, `${width}: cumulative column only when wide`);
    const detail = roster.getByRole("button", { name: "합성학생 위스 내역", exact: true });
    assert((await detail.boundingBox()).height >= 44, `${width}: the detail control stays 44px`);
    await roster.screenshot({ path: path.join(evidence, `teacher-roster-table-${width}.png`), fullPage: true });
    await roster.close();
  }
  checks.push("Overview rows use the same grade/class/number/name cells aligned with the header; phones keep balance and move the rest behind the i detail button.");
  assert.deepEqual(errors, []);
} catch (error) {
  failure = error;
} finally {
  await fs.writeFile(
    path.join(evidence, "result.json"),
    JSON.stringify(
      {
        status: failure ? "FAIL" : "PASS",
        checks,
        layouts,
        errors,
        failure: failure?.stack,
      },
      null,
      2,
    ),
  );
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
if (failure) throw failure;
console.log(JSON.stringify({ status: "PASS", checks, evidence }, null, 2));
