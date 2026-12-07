/** Actual live workspace/source helpers with a deterministic in-memory server. No production access. */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { tailwindFixtureRuntime } from "./lib/tailwind-build.mjs";

const require = createRequire(import.meta.url);
const root = process.cwd();
const entryOnly = process.argv.includes("--entry-only");
const playwright = require(
  process.env.PLAYWRIGHT_MODULE_PATH ||
    path.join(
      os.homedir(),
      ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright",
    ),
);
const evidence =
  process.env.GONGSINMOONGO_LIVE_EVIDENCE_DIR ||
  path.join(root, "output/gongsinmoongo-live-browser-20261110");
await fs.mkdir(evidence, { recursive: true });
const manifest = JSON.parse(
  await fs.readFile(
    path.join(root, "scripts/content/gongsinmoongo-launch.json"),
    "utf8",
  ),
);
const imageTags = [manifest.cover, ...manifest.panels].map(
  (asset) =>
    `<figure><img src="/assets/${asset.file}" alt="${asset.alt}" width="${asset.file === "hero.webp" ? 1200 : 1024}" height="${asset.file === "hero.webp" ? 675 : 1536}"></figure>`,
);
const avatarThumbnail = `data:image/webp;base64,${await fs.readFile(path.join(root, "public/avatar/minimi-v2/previews/boy/character-boy.webp"), "base64")}`;
const article = `<article class="westory-event-article we-notice-images we-notice-images--reopen"><div class="we-notice-images__cover">${imageTags[0]}</div><section class="we-notice-images__details">${imageTags.slice(1).join("")}</section></article>`;
// DeveloperLog selects its single-column event/image renderer only for notice posts.
// A direct NoticeImageArticle fixture alone cannot catch an incorrect post category.
const developerLogSource = await fs.readFile(
  path.join(root, "src/pages/DeveloperLog.tsx"),
  "utf8",
);
assert.equal(
  manifest.category,
  "notice",
  "Image announcement must select DeveloperLog's notice/event layout instead of the empty card-news column",
);
assert.match(
  developerLogSource,
  /post\.category === "notice"\s*&&\s*hasEventArticleMarkup\(post\.bodyHtml\)/,
);
assert.match(
  developerLogSource,
  /eventArticle\s*&&\s*hasNoticeImageArticleMarkup\(post\.bodyHtml\)/,
);
assert.match(
  article,
  /<article[^>]*class="[^"]*westory-event-article[^"]*we-notice-images/,
);
assert.match(article, /we-notice-images__cover/);
assert.match(article, /we-notice-images__details/);
const service = `
import {useSyncExternalStore} from 'react';
const params=new URLSearchParams(location.search), teacher=params.get('role')!=='student';
const authListeners=new Set(), gates=new Set(), clone=value=>JSON.parse(JSON.stringify(value));
let authVersion=1;
const settings={enabled:!params.has('closed'),revision:1,acceptingQuestions:true,storiesVisible:true,teacherQuestionNotifications:true,studentReplyNotifications:true,warning:{enabled:true,title:'질문 전 약속',body:'학습 내용만 질문해 주세요. 사담과 도배는 질문 제한 사유가 됩니다.',revision:1},allowedSources:['lesson','dictionary','mock','formative','diagnostic'],defaultRestrictionMs:3600000};
const row=(id,studentId,label,question,reply='',emoji='book')=>({id,studentId,studentLabel:label,profileEmojiId:emoji,source:{kind:'lesson',title:'조선 전기의 대외 관계',unitId:'unit-a'},question,reply,publicQuestion:'교린은 어떤 관계인가요?',publicReply:'이웃 나라와의 관계를 살펴보세요.',selected:!!reply,createdAt:1794300000000+Number(id.replace(/\\D/g,''))*1000,updatedAt:1794300000000,revision:1});
export const qa=window.gongsinLiveQa={teacher,user:{uid:teacher?'teacher-a':'student-a',email:'fixture@example.invalid'},config:{year:'2026',semester:'2'},reads:[],writes:[],toasts:[],listenerCount:0,listenerStopped:0,settings,ack:params.has('ack')?1:0,restriction:params.has('restricted')?{until:Date.now()+3600000,reason:'학습과 관계없는 대화 반복'}:null,rows:[row('q1','student-a','예시 학생 A','4군 6진의 위치가 궁금해요.','압록강과 두만강을 먼저 찾아보세요.'),row('q2','student-a','예시 학생 A','교린 관계의 근거를 어떻게 찾아요?'),row('q3','student-b','다른 학생 B','다른 학생의 비공개 질문이므로 학생 A에게 보이면 안 됩니다.')],receipts:new Map(),failRead:params.has('read-error')?'state':'',failAction:'',holdAction:'',holdRead:'',commitThenFail:false};
if(params.has('many')||params.has('count')){const count=Number(params.get('count')??61);qa.rows.push(...Array.from({length:Math.max(0,count-3)},(_,i)=>row('q'+(i+4),'student-a','예시 학생 A','합성 질문 '+(i+4))));qa.rows=qa.rows.slice(0,count);}
qa.rewardTransactions=0;
if(params.has('avatar-event')){
 const event=(id,studentId,label)=>({...row(id,studentId,label,'아바타 이벤트 참여'),source:{kind:'avatar',title:'아바타 자랑'},publicQuestion:'',publicReply:'',selected:false,avatarEvent:{questionId:id,semesterId:'2026-2',thumbnailUrl:${JSON.stringify(avatarThumbnail)},look:{character:'boy'},avatarRevision:1,description:studentId==='student-a'?'파란 교복과 은빛 머리로 꾸민 나의 아바타입니다.':'다른 학생의 비공개 아바타 소개',rewardWis:100,submittedAt:1794300000000,rewardedAt:null,ledgerEntryId:null}});
 qa.rows.push(event('q4','student-a','예시 학생 A'),event('q5','student-b','다른 학생 B'));
 settings.avatarEvent={enabled:true,rewardWis:500};
}
qa.setGate=enabled=>{settings.enabled=enabled;settings.revision++;gates.forEach(cb=>cb({data:()=>({enabled,revision:settings.revision})}));};
qa.switchAccount=uid=>{qa.user={uid,email:'fixture@example.invalid'};auth.currentUser=qa.user;authListeners.forEach(cb=>cb());};
qa.renewSession=()=>{qa.authGeneration++;authVersion++;authListeners.forEach(cb=>cb());};
qa.switchSemester=semester=>{qa.config={year:'2026',semester};authVersion++;authListeners.forEach(cb=>cb());};
qa.authGeneration=1;
if(qa.failRead&&!teacher)qa.failRead='bootstrap';
export const auth={currentUser:qa.user},db={};
export const useAuth=()=>{useSyncExternalStore(cb=>{authListeners.add(cb);return()=>authListeners.delete(cb)},()=>qa.user);useSyncExternalStore(cb=>{authListeners.add(cb);return()=>authListeners.delete(cb)},()=>authVersion);return {currentUser:qa.user,user:qa.user,authGeneration:qa.authGeneration,userData:{uid:qa.user.uid,role:teacher?'teacher':'student'},config:qa.config,configReady:true,interfaceConfig:{footerText:'Westory'},menuConfig:null};};
export const useAppToast=()=>({showToast:value=>qa.toasts.push(value)});
export const doc=(_db,...segments)=>({path:segments.join('/')});
export const getDoc=async()=>{throw Error('Unexpected Firestore get in offline fixture')};
export const onSnapshot=(ref,success,error)=>{qa.listenerCount++;gates.add(success);queueMicrotask(()=>params.has('gate-error')&&!qa.gateRecovered?error(new Error('Synthetic listener failure')):success({data:()=>({enabled:settings.enabled,revision:settings.revision})}));return()=>{qa.listenerStopped++;gates.delete(success)};};
const waitRead=async mode=>{if(qa.holdRead===mode){qa.holdRead='';await new Promise(resolve=>qa.releaseRead=resolve)}};
export const getHttpsCallable=async name=>async input=>{
 if(name==='getGongsinmoongo'){
  qa.reads.push(clone(input));const uid=qa.user.uid;
  if(qa.failRead===input.mode){qa.failRead='';throw Error('합성 읽기 실패. 다시 시도해 주세요.');}
  let result;
  if(input.mode==='bootstrap'){if(teacher||!settings.enabled)throw Error('지금은 질문함을 이용할 수 없습니다.');const rows=qa.rows.filter(q=>q.studentId===uid);result={state:{role:'student',settings:clone(settings),canManageSettings:false,restriction:clone(qa.restriction),acknowledgedWarningRevision:qa.ack},questions:{items:clone(rows.slice(0,20)),nextCursor:rows.length>20?'20':null}};}
  else if(input.mode==='state')result={role:teacher?'teacher':'student',settings:clone(settings),canManageSettings:teacher,restriction:clone(qa.restriction),acknowledgedWarningRevision:qa.ack};
  else if(input.mode==='questions'){let rows=qa.rows.filter(q=>teacher?(!input.studentId||q.studentId===input.studentId):q.studentId===uid);if(input.filter==='waiting')rows=rows.filter(q=>!q.reply);if(input.filter==='selected')rows=rows.filter(q=>q.selected);const start=Number(input.cursor||0),size=teacher&&!input.studentId?30:20;result={items:clone(rows.slice(start,start+size)),nextCursor:start+size<rows.length?String(start+size):null};}
  else if(input.mode==='detail'){const question=qa.rows.find(q=>q.id===input.questionId&&(teacher||q.studentId===uid));if(!question)throw Error('이 질문을 볼 수 없습니다.');result={question:clone(question)};}
  else if(input.mode==='stories')result={items:[{id:'public-1',question:'교린은 어떤 관계인가요?',answer:'이웃 나라와의 관계를 살펴보세요.',source:{kind:'lesson',unitId:'unit-a',title:'조선 전기의 대외 관계'}}],nextCursor:null};
  else if(input.mode==='restrictions')result={items:qa.restriction?[{...qa.restriction,studentId:'student-a',studentLabel:'예시 학생 A'}]:[],nextCursor:null};
  else throw Error('Unexpected read '+input.mode);
  await waitRead(input.mode);return {data:result};
 }
 if(name!=='manageGongsinmoongo')throw Error('Unexpected callable '+name);
 qa.writes.push(clone(input));let result;
 if(qa.receipts.has(input.requestId))return {data:{...clone(qa.receipts.get(input.requestId)),replayed:true}};
 if(qa.failAction===input.action&&!qa.commitThenFail){qa.failAction='';throw Error('합성 저장 실패. 다시 시도해 주세요.');}
 if(input.action==='ack'){qa.ack=input.warningRevision;result={acknowledgedWarningRevision:qa.ack,replayed:false};}
 else if(input.action==='submit'){if(!settings.enabled||qa.restriction?.until>Date.now())throw Error('지금은 질문을 보낼 수 없습니다.');const q=row('q'+(qa.rows.length+1),qa.user.uid,'예시 학생 A',input.question);q.source=input.source;qa.rows.push(q);result={question:clone(q),replayed:false};}
 else if(input.action==='answer'||input.action==='story'){const q=qa.rows.find(q=>q.id===input.questionId);if(input.expectedRevision!==q.revision)throw Error('다른 변경이 있습니다.');if(input.action==='answer')q.reply=input.reply;else Object.assign(q,{publicQuestion:input.publicQuestion,publicReply:input.publicReply,selected:input.selected});q.revision++;result={question:clone(q),replayed:false};}
 else if(input.action==='rewardAvatar'){if(!teacher)throw Error('교사만 지급할 수 있습니다.');const q=qa.rows.find(q=>q.id===input.questionId);if(!q.avatarEvent.rewardedAt){if(input.expectedRevision!==q.revision)throw Error('다른 변경이 있습니다.');q.avatarEvent.rewardedAt=1794300060000;q.avatarEvent.ledgerEntryId='avatar-event-'+q.studentId;qa.rewardTransactions++;q.revision++;}result={question:clone(q),replayed:false};}
 else if(input.action==='settings'){Object.assign(settings,clone(input.settings),{revision:settings.revision+1});result={settings:clone(settings),replayed:false};}
 else if(input.action==='restrict'){qa.restriction=input.durationMs?{until:Date.now()+input.durationMs,reason:input.reason}:null;result={restriction:clone(qa.restriction),replayed:false};}
 else throw Error('Unexpected mutation '+input.action);
 qa.receipts.set(input.requestId,clone(result));
 if(qa.holdAction===input.action){qa.holdAction='';await new Promise(resolve=>qa.releaseMutation=resolve);}
 if(qa.failAction===input.action){qa.failAction='';qa.commitThenFail=false;throw Error('응답을 확인하지 못했습니다. 다시 시도해 주세요.');}
 return {data:result};
};
export const callWithApplicationSession=async(name,input)=>{const call=await getHttpsCallable(name);return call(input)};
export const loadMyQuizHistory=async input=>({semesterId:input.semesterId,rows:[],totalCount:0,nextCursor:null});
export const loadMyQuizHistoryDetail=async(semesterId,key)=>({semesterId,key,record:{id:'saved-paper',title:'합성 평가 결과',category:params.get('category')||'exam_prep',recordedAtMs:1794300000000,score:0,details:[{id:'saved-1',correct:false,u:'고려',questionSnapshot:{type:'choice',question:'한양을 도읍으로 삼은 나라는?',options:['고려','조선'],answer:'조선',explanation:'조선은 한양으로 도읍을 옮겼습니다.'}}]}});
export const saveMyQuizReviewNote=async()=>{throw Error('No saved-answer mutations in Q&A fixture')};
export const watchQuizResultCorrections=()=>()=>{};
export default function InertLessonPopup(){return null};
`;
const harness = `
import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter}from'react-router-dom';
import Workspace from './src/components/common/GongsinmoongoWorkspace';
import NoticeImageArticle from './src/components/common/NoticeImageArticle';
import MyQuizHistory from './src/pages/student/mypage/MyQuizHistory';
import{PortalWorkspaceFooterProvider,PortalFallbackFooter}from'./src/components/common/PortalWorkspace';
import{getGongsinQuestionUrl,parseGongsinSource}from'./src/lib/gongsinmoongo';
import{qa}from'fixture:service';import'./src/assets/index.css';import'./src/components/layout/teacherLayout.css';import'./src/pages/developerEventArticles.css';
window.gongsinSourceHelpers={getGongsinQuestionUrl,parseGongsinSource};
const params=new URLSearchParams(location.search),articleMode=params.has('article'),historyMode=params.has('history');
const url=(qa.teacher?'/teacher':'/student')+'/gongsinmoongo'+(params.get('question')?'?question='+params.get('question'):params.get('source')?'?source='+params.get('source'):'');
createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={[url]}><PortalWorkspaceFooterProvider>{articleMode?<main className="developer-log-rich-text developer-log-image-post"><NoticeImageArticle bodyHtml={${JSON.stringify(article)}} title={${JSON.stringify(manifest.title)}}/></main>:historyMode?<main className="ws-page"><MyQuizHistory semesterId={params.has('archive')?'2026-1':'2026-2'} active requestedAttemptId="saved-paper" onSelect={()=>{}} onClose={()=>{}} onStart={()=>{}}/></main>:<div className={'flex min-h-screen flex-col bg-gray-50 '+(qa.teacher?'teacher-layout':'student-layout')}><aside className="teacher-sidebar" aria-hidden="true"><div className="teacher-sidebar-brand-row">Westory</div></aside><header className="teacher-header teacher-account-header"><div className="header-container"><div className="teacher-header-start">Westory</div><div className="header-right"><span>{qa.teacher?'예시 교사':'예시 학생'}</span><button type="button" aria-label="기존 상단 알림">알림</button><button className="btn-logout" disabled>로그아웃</button></div></div></header><main className="min-h-0 w-full flex-1"><Workspace teacher={qa.teacher}/></main><PortalFallbackFooter teacher/></div>}</PortalWorkspaceFooterProvider></MemoryRouter>);
`;
const bundle = await build({
  stdin: { contents: harness, loader: "tsx", resolveDir: root },
  bundle: true,
  write: false,
  metafile: true,
  outdir: "fixture",
  format: "esm",
  platform: "browser",
  target: "es2022",
  loader: {
    ".svg": "dataurl",
    ".webp": "dataurl",
    ".woff": "dataurl",
    ".woff2": "dataurl",
  },
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "offline-services",
      setup(builder) {
        builder.onResolve(
          {
            filter:
              /^(?:fixture:service|firebase\/firestore)$|(?:^|\/)(?:firebase|applicationSession|AuthContext|AppToastProvider|myQuizHistory|quizReviewNotes|quizResultCorrections|QuizLessonPopup)$/,
          },
          () => ({ path: "service", namespace: "offline" }),
        );
        builder.onLoad({ filter: /.*/, namespace: "offline" }, () => ({
          contents: service,
          loader: "tsx",
          resolveDir: root,
        }));
      },
    },
  ],
});
assert(
  !Object.keys(bundle.metafile.inputs).some((file) =>
    /node_modules[\\/](?:firebase|@firebase)[\\/]/.test(file),
  ),
  "No live Firebase runtime in fixture",
);
const js = bundle.outputFiles.find((file) => file.path.endsWith(".js")).text;
const css = bundle.outputFiles
  .filter((file) => file.path.endsWith(".css"))
  .map((file) => file.text)
  .join("\n")
  .replace(/^@import[^\r\n]*;/gm, "");
const tailwind = await tailwindFixtureRuntime();
const html =
  '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/tailwind.js"></script><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script type="module" src="/fixture.js"></script></html>';
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname.startsWith("/assets/")) {
    const filename = path.basename(url.pathname);
    if (
      ![manifest.cover, ...manifest.panels].some(
        (item) => item.file === filename,
      )
    ) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader("content-type", "image/webp");
    res.end(
      await fs.readFile(
        path.join(root, "public", manifest.publicRoot, filename),
      ),
    );
    return;
  }
  const entry = {
    "/fixture.js": ["text/javascript", js],
    "/fixture.css": ["text/css", css],
    "/tailwind.js": ["text/javascript", tailwind],
  }[url.pathname] || ["text/html", html];
  res.setHeader("content-type", entry[0] + "; charset=utf-8");
  res.end(entry[1]);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await playwright.chromium.launch({
  channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL || "msedge",
  headless: true,
});
const errors = [],
  external = [],
  checks = [],
  bounds = [],
  requestCounts = [];
async function pageAt(query = "", width = 1280, height = 720) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith("data:"))
      return route.continue();
    external.push(url);
    return route.abort();
  });
  await page.goto(origin + "/" + query);
  return page;
}
async function acknowledge(page) {
  const dialog = page.getByRole("dialog", { name: "질문 전 약속" });
  await dialog.waitFor();
  assert.equal(
    await dialog.getByRole("button", { name: "확인하고 시작하기" }).isEnabled(),
    false,
  );
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "확인하고 시작하기" }).click();
  await dialog.waitFor({ state: "hidden" });
}
async function verifyEntryBoundaries() {
  const failed = await pageAt("?role=student&ack&read-error");
  await failed.getByRole("alert").waitFor();
  await failed
    .getByRole("button", { name: "다시 불러오기", exact: true })
    .click();
  await failed.locator(".gsm-thread").first().waitFor();
  assert.deepEqual(
    await failed.evaluate(() =>
      window.gongsinLiveQa.reads.map((row) => row.mode),
    ),
    ["bootstrap", "bootstrap"],
    "Initial failure and explicit retry issue exactly one bootstrap each",
  );
  assert.equal(
    await failed.evaluate(() => window.gongsinLiveQa.writes.length),
    0,
  );
  await failed.close();
  checks.push(
    "initial bootstrap failure recovers with one explicit retry and zero writes",
  );
  const closed = await pageAt("?role=student&ack&closed");
  await closed
    .getByText("지금은 질문함을 이용할 수 없습니다.", { exact: true })
    .waitFor();
  assert.equal(
    await closed.evaluate(() => window.gongsinLiveQa.reads.length),
    0,
    "Closed publication does not start a personal bootstrap",
  );
  assert.equal(await closed.locator(".gsm-thread").count(), 0);
  await closed.close();
  const gateFailed = await pageAt("?role=student&ack&gate-error");
  const gateRefresh = gateFailed.getByRole("button", {
    name: "질문함 새로고침",
    exact: true,
  });
  await gateFailed
    .getByText("질문함을 확인하지 못했습니다. 새로고침해 주세요.", {
      exact: true,
    })
    .waitFor();
  assert.equal(
    await gateFailed.evaluate(() => window.gongsinLiveQa.reads.length),
    0,
    "failed public gate blocks personal reads",
  );
  await gateFailed.evaluate(() => {
    window.gongsinLiveQa.gateRecovered = true;
    window.refreshMarker = true;
  });
  await gateRefresh.click();
  await gateFailed.locator(".gsm-thread").first().waitFor();
  assert.equal(
    await gateFailed.evaluate(() => window.refreshMarker),
    true,
    "gate retry does not reload the document",
  );
  assert.deepEqual(
    await gateFailed.evaluate(() =>
      window.gongsinLiveQa.reads.map((row) => row.mode),
    ),
    ["bootstrap"],
  );
  assert.equal(
    await gateFailed.evaluate(
      () =>
        window.gongsinLiveQa.listenerCount -
        window.gongsinLiveQa.listenerStopped,
    ),
    1,
    "retry restores one shared listener",
  );
  await gateFailed.close();
  const renewed = await pageAt("?role=student&ack&gate-error");
  await renewed
    .getByText("질문함을 확인하지 못했습니다. 새로고침해 주세요.", {
      exact: true,
    })
    .waitFor();
  assert.equal(
    await renewed.evaluate(() => window.gongsinLiveQa.reads.length),
    0,
  );
  await renewed.evaluate(() => {
    window.gongsinLiveQa.gateRecovered = true;
    window.gongsinLiveQa.renewSession();
  });
  await renewed.locator(".gsm-thread").first().waitFor();
  assert.deepEqual(
    await renewed.evaluate(() => ({
      reads: window.gongsinLiveQa.reads.map((row) => row.mode),
      active:
        window.gongsinLiveQa.listenerCount -
        window.gongsinLiveQa.listenerStopped,
      writes: window.gongsinLiveQa.writes.length,
    })),
    { reads: ["bootstrap"], active: 1, writes: 0 },
    "Same UID with renewed application session gets a fresh gate and one bootstrap",
  );
  await renewed.close();
  const semesterRace = await pageAt("?role=student&ack");
  await semesterRace.locator(".gsm-thread").first().waitFor();
  await semesterRace.evaluate(() => {
    window.gongsinLiveQa.holdRead = "bootstrap";
  });
  await semesterRace
    .getByRole("button", { name: "질문함 새로고침", exact: true })
    .click();
  await semesterRace.waitForFunction(
    () => typeof window.gongsinLiveQa.releaseRead === "function",
  );
  await semesterRace.evaluate(() => {
    const qa = window.gongsinLiveQa;
    qa.rows = [
      {
        ...qa.rows[0],
        id: "new-semester",
        question: "새 학기에만 보이는 질문",
      },
    ];
    qa.switchSemester("1");
  });
  await semesterRace
    .getByText("새 학기에만 보이는 질문", { exact: true })
    .waitFor();
  await semesterRace.evaluate(() => window.gongsinLiveQa.releaseRead());
  await semesterRace.waitForTimeout(100);
  assert.equal(
    await semesterRace
      .getByText("교린 관계의 근거를 어떻게 찾아요?", { exact: true })
      .count(),
    0,
    "Late bootstrap cannot restore old-semester questions",
  );
  assert.deepEqual(
    await semesterRace.evaluate(() =>
      window.gongsinLiveQa.reads.map((row) => ({
        mode: row.mode,
        semesterId: row.semesterId,
      })),
    ),
    [
      { mode: "bootstrap", semesterId: "2026-2" },
      { mode: "bootstrap", semesterId: "2026-2" },
      { mode: "bootstrap", semesterId: "2026-1" },
    ],
  );
  assert.equal(
    await semesterRace.evaluate(
      () =>
        window.gongsinLiveQa.listenerCount -
        window.gongsinLiveQa.listenerStopped,
    ),
    1,
  );
  await semesterRace.close();
  checks.push(
    "failed public listener retries in place; renewed same-UID session reconnects; one shared listener and one bootstrap; stale semester bootstrap is rejected",
  );
}
if (entryOnly) {
  try {
    await verifyEntryBoundaries();
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    await fs.writeFile(
      path.join(evidence, "report.json"),
      JSON.stringify({ pass: true, checks, errors, external }, null, 2),
    );
    console.log(JSON.stringify({ pass: true, evidence, checks }, null, 2));
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
  process.exit(0);
}
try {
  for (const role of ["teacher", "student"]) {
    for (const [width, height] of [
      [320, 800],
      [390, 844],
      [768, 900],
      [1280, 720],
      [1440, 900],
      [1920, 900],
    ]) {
      const page = await pageAt(`?role=${role}&ack`, width, height);
      await page.locator(".gsm-conversation .gsm-thread").first().waitFor();
      await page.waitForFunction(
        () => !document.querySelector(".ws-loading__logo"),
      );
      assert.equal(
        await page.locator('.gsm-workspace button[aria-label*="알림"]').count(),
        0,
        "No separate Q&A bell",
      );
      assert.equal(
        await page.locator('button[aria-label="기존 상단 알림"]').count(),
        1,
      );
      if (role === "student") {
        assert.equal(
          await page
            .getByText(
              "다른 학생의 비공개 질문이므로 학생 A에게 보이면 안 됩니다.",
              { exact: true },
            )
            .count(),
          0,
        );
        assert.equal(
          await page
            .getByRole("button", { name: "운영 설정", exact: true })
            .count(),
          0,
        );
      }
      const geometry = await page.evaluate(() => {
        const box = (selector) => {
          const r = document.querySelector(selector)?.getBoundingClientRect();
          return r
            ? {
                x: r.x,
                y: r.y,
                width: r.width,
                height: r.height,
                bottom: r.bottom,
              }
            : null;
        };
        return {
          width: innerWidth,
          height: innerHeight,
          pageWidth: document.documentElement.scrollWidth,
          pageHeight: document.documentElement.scrollHeight,
          conversation: box(".gsm-conversation"),
          composer: box(".gsm-composer"),
          header: box(".gsm-chat-header"),
          actions: box(".gsm-teacher-actions"),
          name: box(".gsm-chat-header h2"),
          sidebar: box(".gsm-sidebar"),
          grid: getComputedStyle(document.querySelector(".gsm-workspace"))
            .gridTemplateColumns,
          teacherLayout: !!document.querySelector(".teacher-layout"),
          sidebarScroll:
            document.querySelector(".gsm-question-list")?.scrollHeight >
            document.querySelector(".gsm-question-list")?.clientHeight + 1,
        };
      });
      bounds.push({ role, ...geometry });
      if (role === "student" && width === 768)
        assert(
          geometry.conversation.width >= width - 40,
          "Tablet student workspace fills the single column",
        );
      assert(
        geometry.pageWidth <= width + 1,
        `${role} horizontal overflow at ${width}`,
      );
      if (width >= 1280) {
        assert(
          geometry.pageHeight <= height + 1,
          `${role} page scroll at ${width}x${height}: ${geometry.pageHeight}`,
        );
        assert(geometry.composer.bottom <= height + 1);
        // Fractional font metrics can round the available height below 300px.
        assert(geometry.conversation.height + 1 >= 300);
        if (role === "student")
          assert(
            geometry.conversation.width >= width - 320,
            "Student chat uses the full workspace width",
          );
        if (role === "teacher") {
          assert.equal(
            Math.round(geometry.sidebar.width),
            320,
            "Desktop teacher question list is 320px",
          );
          assert.equal(geometry.sidebarScroll, false);
          assert(
            Math.abs(
              geometry.actions.y +
                geometry.actions.height / 2 -
                geometry.name.y -
                geometry.name.height / 2,
            ) <= 2,
            "One-row student/actions header",
          );
        }
      }
      assert.equal(
        await page.evaluate(() => window.gongsinLiveQa.listenerCount),
        1,
        "One shared public-state listener",
      );
      const readCounts = await page.evaluate(() => {
        const qa = window.gongsinLiveQa;
        return {
          bootstrap: qa.reads.filter((x) => x.mode === "bootstrap").length,
          state: qa.reads.filter((x) => x.mode === "state").length,
          questions: qa.reads.filter((x) => x.mode === "questions").length,
          writes: qa.writes.length,
        };
      });
      assert.deepEqual(readCounts, {
        bootstrap: role === "teacher" ? 0 : 1,
        state: role === "teacher" ? 1 : 0,
        questions: role === "teacher" ? 2 : 0,
        writes: 0,
      });
      requestCounts.push({ role, width, phase: "initial", ...readCounts });
      if (role === "teacher") {
        const headingLayout = await page.evaluate(() => {
          const rect = (selector) =>
            document.querySelector(selector).getBoundingClientRect();
          const title = rect(".gsm-page-header h1");
          const badge = rect(".gsm-status");
          const tabs = rect(".gsm-page-header .ws-page-tabs");
          const tabRow = document.querySelector(".gsm-tabs-row");
          const refresh = rect(".gsm-refresh");
          const composer = rect(".gsm-composer");
          const logout = rect(".teacher-account-header .btn-logout");
          const badgeStyle = getComputedStyle(
            document.querySelector(".gsm-status"),
          );
          return {
            titleBottom: title.bottom,
            badgeBottom: badge.bottom,
            badgeY: badge.y,
            titleY: title.y,
            tabsY: tabs.y,
            tabsRight: tabRow.getBoundingClientRect().right,
            headerRight: rect(".gsm-page-header").right,
            tabsRule: getComputedStyle(tabRow).boxShadow,
            refreshRight: refresh.right,
            composerRight: composer.right,
            logoutRight: logout.right,
            badgeBorder: badgeStyle.borderRadius,
            badgeBackground: badgeStyle.backgroundColor,
          };
        });
        assert(
          headingLayout.tabsY >=
            Math.max(headingLayout.titleBottom, headingLayout.badgeBottom),
        );
        assert(
          headingLayout.badgeY >= headingLayout.titleY - 1 &&
            headingLayout.badgeBottom <= headingLayout.titleBottom + 1,
        );
        assert.equal(headingLayout.badgeBorder, "999px");
        assert(headingLayout.tabsRule.includes("inset"));
        assert(
          Math.abs(headingLayout.tabsRight - headingLayout.headerRight) <= 1,
        );
        assert.notEqual(headingLayout.badgeBackground, "rgba(0, 0, 0, 0)");
        if (width >= 1280) {
          assert(
            headingLayout.refreshRight <= headingLayout.logoutRight - 11,
            "Refresh stays inside the account toolbar",
          );
          assert(
            Math.abs(
              headingLayout.composerRight - headingLayout.refreshRight,
            ) <= 1,
            "Composer and refresh share the right edge",
          );
        }
        for (const selector of [
          ".gsm-composer",
          ".gsm-compose-row",
          ".gsm-compose-row textarea",
        ])
          assert.equal(
            await page
              .locator(selector)
              .evaluate((el) => getComputedStyle(el).backgroundColor),
            "rgba(0, 0, 0, 0)",
          );
      }
      for (const selector of [".gsm-page-header", ".gsm-chat-header"]) {
        const headerStyle = await page.locator(selector).evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            background: style.backgroundColor,
            position: style.position,
            minHeight: style.minHeight,
            shadow: style.boxShadow,
          };
        });
        assert.equal(
          headerStyle.background,
          "rgba(0, 0, 0, 0)",
          `${role} ${selector}`,
        );
        assert.equal(headerStyle.position, "static", `${role} ${selector}`);
        assert.equal(headerStyle.minHeight, "0px", `${role} ${selector}`);
        assert.equal(headerStyle.shadow, "none", `${role} ${selector}`);
      }
      assert(
        await page.evaluate(() => {
          const title = document
            .querySelector(".gsm-page-header h1")
            .getBoundingClientRect();
          const tabs = document
            .querySelector(".gsm-page-header .ws-page-tabs")
            .getBoundingClientRect();
          return tabs.top >= title.bottom;
        }),
        `${role}: tabs follow the title`,
      );
      await page.screenshot({
        path: path.join(evidence, `${role}-${width}x${height}.png`),
        fullPage: true,
      });
      if (role === "teacher") {
        await page
          .getByRole("button", { name: "운영 설정", exact: true })
          .click();
        const controls = await page
          .locator('[aria-label="기본 운영"] .gsm-settings-options > label')
          .evaluateAll((labels) =>
            labels.map((label) => {
              const box = label.getBoundingClientRect();
              return { y: box.y, height: box.height };
            }),
          );
        assert.equal(controls.length, 4);
        assert.equal(
          await page.locator(".gsm-settings .ws-page-tabs").count(),
          0,
        );
        assert.equal(await page.locator(".gsm-settings-section").count(), 6);
        assert.equal(
          await page.getByLabel("지급 위스", { exact: true }).inputValue(),
          "100",
        );
        assert.equal(
          await page
            .getByRole("checkbox", { name: "이벤트 접수", exact: true })
            .isChecked(),
          false,
        );
        assert.equal(
          await page
            .getByRole("button", { name: "변경사항 저장", exact: true })
            .isEnabled(),
          false,
        );
        assert.equal(
          await page
            .locator('[aria-label="학습 연결 설정"] input[type="checkbox"]')
            .count(),
          5,
        );
        await page
          .getByText("현재 질문이 제한된 학생이 없습니다.", { exact: true })
          .waitFor();
        await page.waitForFunction(
          () => !document.querySelector(".ws-loading__logo"),
        );
        assert.equal(
          await page.evaluate(
            () =>
              window.gongsinLiveQa.reads.filter(
                (x) => x.mode === "restrictions",
              ).length,
          ),
          1,
        );
        assert(controls.every((control) => control.height >= 44));
        if (width >= 1280)
          assert(
            controls.every(
              (control) => Math.abs(control.y - controls[0].y) <= 1,
            ),
            "All four basic settings share one desktop row",
          );
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        if (width >= 1280) {
          const settingsFit = await page.evaluate(() => {
            const body = document.querySelector(".gsm-settings-body");
            const save = document
              .querySelector(".gsm-settings-actions")
              .getBoundingClientRect();
            return (
              body.scrollHeight <= body.clientHeight + 1 &&
              save.bottom <= innerHeight
            );
          });
          assert(
            settingsFit,
            "All six sections and save fit the desktop viewport",
          );
        }
        await page.screenshot({
          path: path.join(evidence, `settings-${width}x${height}.png`),
          fullPage: true,
        });
        const checkbox = page.getByRole("checkbox", {
          name: "학생 공개",
          exact: true,
        });
        await checkbox.focus();
        await page.keyboard.press("Space");
        assert.equal(await checkbox.isChecked(), false);
        await page
          .getByRole("button", { name: "되돌리기", exact: true })
          .click();
        assert.equal(await checkbox.isChecked(), true);
        assert.equal(
          await page.evaluate(() => window.gongsinLiveQa.writes.length),
          0,
        );
      }
      await page.close();
    }
  }
  const collapsed = await pageAt("?role=teacher&ack", 1920, 900);
  await collapsed.locator(".gsm-conversation .gsm-thread").first().waitFor();
  await collapsed.waitForFunction(
    () => !document.querySelector(".ws-loading__logo"),
  );
  await collapsed.evaluate(() =>
    document
      .querySelector(".teacher-layout")
      .classList.add("is-sidebar-collapsed"),
  );
  assert(
    await collapsed.evaluate(() => {
      const edge = (selector) =>
        document.querySelector(selector).getBoundingClientRect().right;
      return (
        edge(".gsm-refresh") <=
          edge(".teacher-account-header .btn-logout") - 11 &&
        Math.abs(edge(".gsm-refresh") - edge(".gsm-composer")) <= 1
      );
    }),
    "Collapsed sidebar preserves the account-aligned content edge",
  );
  await collapsed.screenshot({
    path: path.join(evidence, "teacher-collapsed-1920x900.png"),
    fullPage: true,
  });
  await collapsed.close();
  checks.push(
    "teacher/student responsive layout through 1920px, status badge, tabs below title, account-aligned content with expanded/collapsed sidebar, desktop viewport, private DOM, shared gate listener, existing bell only",
  );
  const eventSettings = await pageAt("?role=teacher&ack");
  await eventSettings.locator(".gsm-thread").first().waitFor();
  await eventSettings
    .getByRole("button", { name: "운영 설정", exact: true })
    .click();
  await eventSettings
    .getByText("현재 질문이 제한된 학생이 없습니다.", { exact: true })
    .waitFor();
  const eventSettingsReads = await eventSettings.evaluate(
    () => window.gongsinLiveQa.reads.length,
  );
  const eventReward = eventSettings.getByLabel("지급 위스", { exact: true });
  const eventSave = eventSettings.getByRole("button", {
    name: "변경사항 저장",
    exact: true,
  });
  await eventSettings
    .getByRole("checkbox", { name: "이벤트 접수", exact: true })
    .check();
  for (const invalid of ["", "0", "-1", "1.5", "1000001"]) {
    await eventReward.fill(invalid);
    assert.equal(
      await eventSave.isEnabled(),
      false,
      `Invalid reward ${invalid} must block save`,
    );
    assert.equal(await eventReward.getAttribute("aria-invalid"), "true");
  }
  await eventReward.fill("250");
  assert.equal(await eventSave.isEnabled(), true);
  await eventSettings.evaluate(() => {
    window.gongsinLiveQa.failAction = "settings";
  });
  await eventSave.click();
  await eventSettings
    .getByRole("alert")
    .filter({ hasText: "합성 저장 실패" })
    .waitFor();
  assert.equal(await eventReward.inputValue(), "250");
  assert.equal(
    await eventSettings
      .getByRole("checkbox", { name: "이벤트 접수", exact: true })
      .isChecked(),
    true,
  );
  await eventSave.click();
  await eventSettings.waitForFunction(
    () => window.gongsinLiveQa.settings.avatarEvent?.rewardWis === 250,
  );
  // The button turns off on the render that follows the save.
  await eventSettings
    .getByRole("button", { name: "변경사항 저장", exact: true, disabled: true })
    .waitFor();
  assert.equal(await eventSave.isEnabled(), false);
  assert.deepEqual(
    await eventSettings.evaluate(() => {
      const qa = window.gongsinLiveQa;
      return {
        reads: qa.reads.length,
        calls: qa.writes.length,
        ids: new Set(qa.writes.map((x) => x.requestId)).size,
        settings: qa.settings.avatarEvent,
      };
    }),
    {
      reads: eventSettingsReads,
      calls: 2,
      ids: 1,
      settings: { enabled: true, rewardWis: 250 },
    },
  );
  await eventSettings.close();
  checks.push(
    "avatar settings missing-field false/100 fallback is unchanged; separate learning sources; integer/range validation; failed save preserves draft and retries with same receipt; zero extra reads and no-op writes",
  );
  for (const [width, height] of [
    [320, 800],
    [390, 844],
    [768, 900],
    [1280, 720],
  ]) {
    const page = await pageAt(
      "?role=teacher&ack&avatar-event&question=q4",
      width,
      height,
    );
    const event = page.getByRole("region", {
      name: "아바타 이벤트 접수",
      exact: true,
    });
    await event.waitFor();
    await page.waitForFunction(
      () => !document.querySelector(".ws-loading__logo"),
    );
    await event
      .getByRole("img", { name: "접수한 아바타", exact: true })
      .evaluate((img) => img.decode());
    assert.equal(
      await event.getByText("100 위스 · 지급 대기", { exact: true }).count(),
      1,
    );
    assert.equal(
      await page
        .getByText("다른 학생의 비공개 아바타 소개", { exact: true })
        .count(),
      0,
    );
    assert.equal(
      await page.evaluate(
        () => window.gongsinLiveQa.rows.find((q) => q.id === "q4").selected,
      ),
      false,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      true,
    );
    const imageBox = await event.locator("img").boundingBox();
    assert(imageBox.width >= 80 && imageBox.height >= 100);
    const reads = await page.evaluate(() => window.gongsinLiveQa.reads.length);
    await page.screenshot({
      path: path.join(evidence, `avatar-event-${width}.png`),
      fullPage: true,
    });
    const reward = event.getByRole("button", {
      name: "보상 지급하기",
      exact: true,
    });
    assert((await reward.boundingBox()).height >= 44);
    await page.evaluate(() => {
      window.gongsinLiveQa.holdAction = "rewardAvatar";
    });
    await reward.evaluate((button) => {
      button.click();
      button.click();
    });
    await page.waitForFunction(() => !!window.gongsinLiveQa.releaseMutation);
    assert.equal(await reward.isEnabled(), false);
    assert.equal(
      await page.evaluate(() => window.gongsinLiveQa.writes.length),
      1,
    );
    await page.evaluate(() => window.gongsinLiveQa.releaseMutation());
    await event.getByText("100 위스 지급 완료", { exact: true }).waitFor();
    assert.equal(
      await event
        .getByRole("button", { name: "보상 지급하기", exact: true })
        .count(),
      0,
    );
    assert.equal(
      await event.locator(".gsm-avatar-event-reward time").count(),
      1,
    );
    assert.deepEqual(
      await page.evaluate(() => ({
        reads: window.gongsinLiveQa.reads.length,
        awards: window.gongsinLiveQa.rewardTransactions,
        selected: window.gongsinLiveQa.rows.find((q) => q.id === "q4").selected,
      })),
      { reads, awards: 1, selected: false },
    );
    await page
      .getByRole("button", { name: "공개용 문구 편집", exact: true })
      .click();
    const editor = page.getByRole("dialog", {
      name: "공개용 문구 편집",
      exact: true,
    });
    await editor
      .getByText("아바타 이미지는 공개되지 않습니다.", { exact: true })
      .waitFor();
    assert.equal(await editor.locator("img").count(), 0);
    assert.equal(
      await editor
        .getByRole("button", { name: "스토리 선정", exact: true })
        .isEnabled(),
      false,
    );
    await page.close();
  }
  const rewardRetry = await pageAt(
    "?role=teacher&ack&avatar-event&question=q4",
  );
  const retryEvent = rewardRetry.getByRole("region", {
    name: "아바타 이벤트 접수",
    exact: true,
  });
  await retryEvent.waitFor();
  await rewardRetry.waitForFunction(
    () => !document.querySelector(".ws-loading__logo"),
  );
  const retryRewardButton = retryEvent.getByRole("button", {
    name: "보상 지급하기",
    exact: true,
  });
  const rewardRetryReads = await rewardRetry.evaluate(
    () => window.gongsinLiveQa.reads.length,
  );
  await rewardRetry.evaluate(() => {
    window.gongsinLiveQa.failAction = "rewardAvatar";
  });
  await retryRewardButton.click();
  await rewardRetry
    .getByRole("alert")
    .filter({ hasText: "합성 저장 실패" })
    .waitFor();
  assert.equal(
    await rewardRetry.evaluate(() => window.gongsinLiveQa.rewardTransactions),
    0,
  );
  await rewardRetry.evaluate(() => {
    window.gongsinLiveQa.failAction = "rewardAvatar";
    window.gongsinLiveQa.commitThenFail = true;
  });
  await retryRewardButton.click();
  await rewardRetry
    .getByRole("alert")
    .filter({ hasText: "응답을 확인하지 못했습니다" })
    .waitFor();
  assert.equal(
    await rewardRetry.evaluate(() => window.gongsinLiveQa.rewardTransactions),
    1,
  );
  await retryRewardButton.click();
  await retryEvent.getByText("100 위스 지급 완료", { exact: true }).waitFor();
  assert.deepEqual(
    await rewardRetry.evaluate(() => {
      const qa = window.gongsinLiveQa;
      return {
        calls: qa.writes.length,
        ids: new Set(qa.writes.map((x) => x.requestId)).size,
        awards: qa.rewardTransactions,
        reads: qa.reads.length,
      };
    }),
    { calls: 3, ids: 1, awards: 1, reads: rewardRetryReads },
  );
  await rewardRetry.close();
  for (const [width, height] of [
    [320, 800],
    [390, 844],
    [768, 900],
    [1280, 720],
  ]) {
    const page = await pageAt("?role=student&ack&avatar-event", width, height);
    await page
      .getByRole("region", { name: "아바타 이벤트 접수", exact: true })
      .waitFor();
    assert.equal(
      await page
        .getByText("다른 학생의 비공개 아바타 소개", { exact: true })
        .count(),
      0,
    );
    assert.equal(
      await page
        .getByRole("button", { name: "보상 지급하기", exact: true })
        .count(),
      0,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      true,
    );
    assert.deepEqual(
      await page.evaluate(() => ({
        reads: window.gongsinLiveQa.reads.map((x) => ({
          mode: x.mode,
          studentId: x.studentId ?? null,
        })),
        writes: window.gongsinLiveQa.writes.length,
      })),
      {
        reads: [{ mode: "bootstrap", studentId: null }],
        writes: 0,
      },
    );
    await page.screenshot({
      path: path.join(evidence, `avatar-event-student-${width}.png`),
      fullPage: true,
    });
    await page.close();
  }
  const avatarSource = await pageAt("?role=student&ack&source=avatar");
  await avatarSource
    .getByRole("button", { name: "옷장으로 이동", exact: true })
    .waitFor();
  assert.equal(
    await avatarSource
      .getByRole("button", { name: "질문 보내기", exact: true })
      .isEnabled(),
    false,
  );
  assert.equal(
    await avatarSource.evaluate(() => window.gongsinLiveQa.writes.length),
    0,
  );
  await avatarSource.close();
  checks.push(
    "avatar event teacher/student 320/390/768/1280; selected receipt image/intro; submission price snapshot; no foreign student detail reads; teacher-only manual reward, double-click lock, failure and lost-response retry pay once; no automatic story/image publication; direct avatar source routes to wardrobe",
  );
  const student = await pageAt("?role=student");
  await acknowledge(student);
  assert.equal(
    await student.evaluate(
      () =>
        window.gongsinLiveQa.writes.filter((x) => x.action === "ack").length,
    ),
    1,
  );
  const input = student.locator("#gongsin-question"),
    send = student.getByRole("button", { name: "질문 보내기", exact: true });
  await input.fill("답변 알림 연결을 확인하는 합성 질문입니다.");
  await student.evaluate(() => {
    window.gongsinLiveQa.failAction = "submit";
    window.gongsinLiveQa.commitThenFail = true;
  });
  await send.click();
  await student.getByRole("alert").waitFor();
  assert.equal(
    await input.inputValue(),
    "답변 알림 연결을 확인하는 합성 질문입니다.",
  );
  await send.click();
  await student.waitForFunction(
    () => document.querySelector("#gongsin-question").value === "",
  );
  const retry = await student.evaluate(() => {
    const writes = window.gongsinLiveQa.writes.filter(
      (x) => x.action === "submit",
    );
    return {
      ids: writes.map((x) => x.requestId),
      records: window.gongsinLiveQa.rows.filter(
        (x) => x.question === "답변 알림 연결을 확인하는 합성 질문입니다.",
      ).length,
    };
  });
  assert.equal(retry.ids.length, 2);
  assert.equal(retry.ids[0], retry.ids[1]);
  assert.equal(retry.records, 1);
  await student.getByRole("button", { name: /선생님 스토리/ }).click();
  const story = student.getByRole("dialog", {
    name: "선생님 스토리",
    exact: true,
  });
  await story.waitFor();
  assert.deepEqual(
    await story.locator(".gsm-pagination").evaluate((el) => {
      const style = getComputedStyle(el);
      return { display: style.display, justifyContent: style.justifyContent };
    }),
    { display: "flex", justifyContent: "space-between" },
    "Story navigation retains its previous spread-out layout",
  );
  assert(
    !/예시 학생|다른 학생|student-a|student-b/.test(await story.innerText()),
  );
  await student.keyboard.press("Escape");
  await student.evaluate(() => window.gongsinLiveQa.setGate(false));
  await student
    .getByText("지금은 질문함을 이용할 수 없습니다.", { exact: true })
    .waitFor();
  assert.equal(await student.locator(".gsm-thread").count(), 0);
  await student.close();
  checks.push(
    "first-use acknowledgement, failed response retry reuses request ID without duplicate, sanitized story, live closure removes personal conversation",
  );
  const restricted = await pageAt("?role=student&ack&restricted");
  await restricted.locator("#gongsin-question").waitFor();
  assert.equal(
    await restricted.locator("#gongsin-question").isEnabled(),
    false,
  );
  assert.match(
    await restricted.locator(".gsm-restriction").innerText(),
    /학습과 관계없는 대화/,
  );
  await restricted.close();
  await verifyEntryBoundaries();
  const paged = await pageAt("?role=teacher&many");
  await paged.locator(".gsm-thread").first().waitFor();
  const initialReads = await paged.evaluate(
    () => window.gongsinLiveQa.reads.length,
  );
  assert.equal(await paged.locator(".gsm-question-row").count(), 30);
  assert.equal(await paged.locator(".gsm-pagination").count(), 0);
  assert.equal(
    await paged.locator(".gsm-thread").count(),
    20,
    "Conversation keeps its 20-row page",
  );
  await paged.locator("#gongsin-reply").fill("이어 읽으며 유지할 답변 초안");
  const selectedBefore = await paged
    .locator(".gsm-question-row.is-active")
    .innerText();
  const more = paged.getByRole("button", { name: "더보기", exact: true });
  await more.scrollIntoViewIfNeeded();
  const scrollBefore = await paged
    .locator(".gsm-question-list")
    .evaluate((el) => el.scrollTop);
  await paged.evaluate(() => {
    window.gongsinLiveQa.holdRead = "questions";
  });
  await more.evaluate((button) => {
    button.click();
    button.click();
  });
  await paged.waitForFunction(
    () => typeof window.gongsinLiveQa.releaseRead === "function",
  );
  assert.equal(
    await paged.evaluate(() => window.gongsinLiveQa.reads.length),
    initialReads + 1,
    "Double click issues exactly one list request and no state/conversation reads",
  );
  assert.equal(
    await paged
      .getByRole("button", { name: "불러오는 중…", exact: true })
      .isDisabled(),
    true,
  );
  await paged.evaluate(() => window.gongsinLiveQa.releaseRead());
  await paged.waitForFunction(
    () => document.querySelectorAll(".gsm-question-row").length === 60,
  );
  assert.equal(
    await paged.locator(".gsm-question-list").evaluate((el) => el.scrollTop),
    scrollBefore,
  );
  assert.equal(
    await paged.locator(".gsm-question-row.is-active").innerText(),
    selectedBefore,
  );
  assert.equal(
    await paged.locator("#gongsin-reply").inputValue(),
    "이어 읽으며 유지할 답변 초안",
  );
  await paged.evaluate(() => {
    window.gongsinLiveQa.failRead = "questions";
  });
  await more.click();
  await paged
    .getByRole("alert")
    .filter({ hasText: "합성 읽기 실패" })
    .waitFor();
  assert.equal(await paged.locator(".gsm-question-row").count(), 60);
  assert.equal(await more.isEnabled(), true);
  await more.click();
  await paged.waitForFunction(
    () => document.querySelectorAll(".gsm-question-row").length === 61,
  );
  assert.equal(await more.count(), 0);
  assert.deepEqual(
    await paged.evaluate(
      (start) =>
        window.gongsinLiveQa.reads.slice(start).map((x) => ({
          mode: x.mode,
          cursor: x.cursor,
          studentId: x.studentId,
        })),
      initialReads,
    ),
    [
      { mode: "questions", cursor: "30", studentId: undefined },
      { mode: "questions", cursor: "60", studentId: undefined },
      { mode: "questions", cursor: "60", studentId: undefined },
    ],
  );
  assert.equal(
    await paged
      .locator(".gsm-question-row")
      .evaluateAll((rows) => new Set(rows.map((row) => row.textContent)).size),
    61,
  );
  await paged.locator(".gsm-filter select").selectOption("waiting");
  await paged.waitForFunction(() =>
    window.gongsinLiveQa.reads.some((x) => x.filter === "waiting"),
  );
  const pagedReads = await paged.evaluate(() => ({
    state: window.gongsinLiveQa.reads.filter((x) => x.mode === "state").length,
    requests: window.gongsinLiveQa.reads,
    writes: window.gongsinLiveQa.writes.length,
  }));
  assert.equal(
    pagedReads.state,
    1,
    "Pagination and filters reuse identity/revision-scoped settings",
  );
  assert.equal(pagedReads.writes, 0);
  requestCounts.push({
    role: "teacher",
    phase: "pagination/filter",
    ...pagedReads,
  });
  await paged.locator("#gongsin-reply").fill("유지할 답변 초안");
  const refreshStart = await paged.evaluate(
    () => window.gongsinLiveQa.reads.length,
  );
  await paged
    .getByRole("button", { name: "질문함 새로고침", exact: true })
    .click();
  await paged.waitForFunction(
    (start) => window.gongsinLiveQa.reads.length === start + 3,
    refreshStart,
  );
  await paged
    .getByRole("button", { name: "질문함 새로고침", exact: true })
    .waitFor();
  assert.equal(
    await paged.locator(".gsm-filter select").inputValue(),
    "waiting",
  );
  assert.equal(
    await paged.locator("#gongsin-reply").inputValue(),
    "유지할 답변 초안",
  );
  assert.deepEqual(
    await paged.evaluate(
      (start) => window.gongsinLiveQa.reads.slice(start).map((row) => row.mode),
      refreshStart,
    ),
    ["state", "questions", "questions"],
  );
  checks.push(
    "teacher refresh preserves question filter and unsent reply, reads state/current page/current conversation only",
  );
  await paged.close();
  checks.push(
    "30+30+1 append, duplicate-click lock, same-cursor failure retry, selected conversation/draft/scroll preservation, zero writes",
  );
  for (const count of [0, 30, 31, 60, 61]) {
    const boundary = await pageAt(`?role=teacher&count=${count}`);
    await boundary.waitForFunction(
      () =>
        document
          .querySelector(".gsm-question-list")
          ?.getAttribute("aria-busy") === "false",
    );
    assert.equal(
      await boundary.locator(".gsm-question-row").count(),
      Math.min(count, 30),
    );
    assert.equal(
      await boundary
        .getByRole("button", { name: "더보기", exact: true })
        .count(),
      Number(count > 30),
    );
    if (count > 30) {
      await boundary
        .getByRole("button", { name: "더보기", exact: true })
        .click();
      await boundary.waitForFunction(
        (expected) =>
          document.querySelectorAll(".gsm-question-row").length === expected,
        Math.min(count, 60),
      );
      assert.equal(
        await boundary
          .getByRole("button", { name: "더보기", exact: true })
          .count(),
        Number(count > 60),
      );
    }
    await boundary.close();
  }
  checks.push(
    "Exact 0/30/31/60/61 boundaries show more only while rows remain",
  );
  for (const action of ["filter", "refresh", "account"]) {
    const race = await pageAt("?role=teacher&many");
    await race.locator("#gongsin-reply").waitFor();
    await race.evaluate(() => {
      window.gongsinLiveQa.holdRead = "questions";
    });
    await race.getByRole("button", { name: "더보기", exact: true }).click();
    await race.waitForFunction(
      () => typeof window.gongsinLiveQa.releaseRead === "function",
    );
    if (action === "filter")
      await race.locator(".gsm-filter select").selectOption("selected");
    else if (action === "refresh")
      await race
        .getByRole("button", { name: "질문함 새로고침", exact: true })
        .click();
    else
      await race.evaluate(() => {
        window.gongsinLiveQa.rows = window.gongsinLiveQa.rows.slice(0, 1);
        window.gongsinLiveQa.switchAccount("teacher-b");
      });
    const expected = action === "refresh" ? 30 : 1;
    await race.waitForFunction(
      (expected) =>
        document.querySelectorAll(".gsm-question-row").length === expected &&
        document
          .querySelector(".gsm-question-list")
          .getAttribute("aria-busy") === "false",
      expected,
    );
    await race.evaluate(async () => {
      window.gongsinLiveQa.releaseRead();
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    });
    assert.equal(
      await race.locator(".gsm-question-row").count(),
      expected,
      `Late append ignored after ${action}`,
    );
    assert.equal(
      await race.evaluate(() => window.gongsinLiveQa.writes.length),
      0,
    );
    await race.close();
  }
  checks.push(
    "Pending append cannot cross filter, refresh, or account changes",
  );
  for (const width of [390, 768, 1280]) {
    const scrolling = await pageAt("?role=teacher&many", width, 900);
    await scrolling.locator("#gongsin-reply").waitFor();
    if (await scrolling.locator(".teacher-settings-menu-toggle").isVisible())
      await scrolling.locator(".teacher-settings-menu-toggle").click();
    const list = scrolling.locator(".gsm-question-list");
    assert.equal(
      await list.evaluate(
        (el) =>
          el.scrollHeight > el.clientHeight &&
          getComputedStyle(el).overflowY === "auto",
      ),
      true,
    );
    await scrolling
      .getByRole("button", { name: "더보기", exact: true })
      .scrollIntoViewIfNeeded();
    assert.equal(
      await scrolling.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await scrolling.screenshot({
      path: path.join(evidence, `teacher-question-scroll-${width}.png`),
    });
    await scrolling
      .getByRole("button", { name: "더보기", exact: true })
      .click();
    await scrolling.waitForFunction(
      () => document.querySelectorAll(".gsm-question-row").length === 60,
    );
    await scrolling.close();
  }
  checks.push(
    "390/768/1280px long lists scroll with bottom more button and no horizontal overflow",
  );
  const teacher = await pageAt("?role=teacher");
  await teacher.locator("#gongsin-reply").waitFor();
  await teacher
    .locator("#gongsin-reply")
    .fill("자료의 근거를 함께 살펴보세요.");
  await teacher
    .getByRole("button", { name: "답변 보내기", exact: true })
    .click();
  await teacher.waitForFunction(() =>
    window.gongsinLiveQa.writes.some((x) => x.action === "answer"),
  );
  await teacher
    .getByRole("button", { name: "공개용 문구 편집", exact: true })
    .click();
  const editor = teacher.getByRole("dialog", {
    name: "공개용 문구 편집",
    exact: true,
  });
  await editor
    .getByRole("textbox", { name: /^공개 질문/ })
    .fill("공개할 개념 질문");
  await editor
    .getByRole("textbox", { name: /^공개 답변/ })
    .fill("누구나 함께 볼 수 있는 개념 답변");
  await editor.getByRole("checkbox").check();
  await editor.getByRole("button", { name: /스토리 (수정|선정)/ }).click();
  await editor.waitFor({ state: "hidden" });
  await teacher.getByRole("button", { name: "질문 제한", exact: true }).click();
  const discipline = teacher.getByRole("dialog", {
    name: "예시 학생 A 질문 제한",
    exact: true,
  });
  await discipline.getByLabel("제한 기간").selectOption("86400000");
  await discipline
    .getByLabel("학생에게 표시할 사유")
    .fill("학습 질문과 관계없는 대화 반복");
  await discipline
    .getByRole("button", { name: "제한 적용", exact: true })
    .click();
  await discipline.waitFor({ state: "hidden" });
  assert.equal(
    await teacher.evaluate(
      () =>
        window.gongsinLiveQa.reads.filter((x) => x.mode === "restrictions")
          .length,
    ),
    0,
  );
  await teacher.getByRole("button", { name: "운영 설정", exact: true }).click();
  await teacher
    .getByText("학습 질문과 관계없는 대화 반복", { exact: false })
    .waitFor();
  assert.equal(
    await teacher.evaluate(
      () =>
        window.gongsinLiveQa.reads.filter((x) => x.mode === "restrictions")
          .length,
    ),
    1,
  );
  await teacher.getByLabel("새 질문을 기존 교사 알림으로 받기").uncheck();
  await teacher
    .getByRole("button", { name: "변경사항 저장", exact: true })
    .click();
  await teacher.waitForFunction(() =>
    window.gongsinLiveQa.writes.some(
      (x) =>
        x.action === "settings" &&
        x.settings.teacherQuestionNotifications === false,
    ),
  );
  await teacher
    .getByText("학습 질문과 관계없는 대화 반복", { exact: false })
    .waitFor();
  assert.equal(
    await teacher.evaluate(
      () =>
        window.gongsinLiveQa.reads.filter((x) => x.mode === "restrictions")
          .length,
    ),
    1,
  );
  await teacher.getByRole("button", { name: "해제", exact: true }).click();
  await teacher
    .getByText("현재 질문이 제한된 학생이 없습니다.", { exact: true })
    .waitFor();
  assert.equal(
    await teacher.evaluate(
      () =>
        window.gongsinLiveQa.reads.filter((x) => x.mode === "restrictions")
          .length,
    ),
    2,
  );
  await teacher.close();
  const restrictionRetry = await pageAt("?role=teacher&ack");
  await restrictionRetry.locator(".gsm-thread").first().waitFor();
  await restrictionRetry.evaluate(
    () => (window.gongsinLiveQa.failRead = "restrictions"),
  );
  await restrictionRetry
    .getByRole("button", { name: "운영 설정", exact: true })
    .click();
  const restrictionRegion = restrictionRetry.getByRole("region", {
    name: "학생 제한 관리",
  });
  await restrictionRegion.getByRole("alert").waitFor();
  assert.equal(
    await restrictionRegion
      .getByText("현재 질문이 제한된 학생이 없습니다.")
      .count(),
    0,
  );
  await restrictionRegion
    .getByRole("button", { name: "다시 불러오기", exact: true })
    .click();
  await restrictionRegion
    .getByText("현재 질문이 제한된 학생이 없습니다.", { exact: true })
    .waitFor();
  assert.equal(
    await restrictionRetry.evaluate(
      () =>
        window.gongsinLiveQa.reads.filter((x) => x.mode === "restrictions")
          .length,
    ),
    2,
  );
  assert.equal(
    await restrictionRetry.evaluate(() => window.gongsinLiveQa.writes.length),
    0,
  );
  await restrictionRetry.close();
  checks.push(
    "teacher reply, curated text, time restriction, unified settings, one restriction read per settings entry, save without reread, release refresh, failed-read retry without false empty state",
  );
  const race = await pageAt("?role=student&ack");
  await race.locator("#gongsin-question").waitFor();
  await race.locator("#gongsin-question").fill("계정 A에만 남아야 하는 질문");
  await race.evaluate(() => (window.gongsinLiveQa.holdAction = "submit"));
  await race.getByRole("button", { name: "질문 보내기", exact: true }).click();
  await race.waitForFunction(
    () => typeof window.gongsinLiveQa.releaseMutation === "function",
  );
  await race.evaluate(() => window.gongsinLiveQa.switchAccount("student-b"));
  await race.waitForFunction(
    () =>
      window.gongsinLiveQa.reads.filter((x) => x.mode === "bootstrap").length >=
      2,
  );
  await race.evaluate(() => window.gongsinLiveQa.releaseMutation());
  await race.waitForTimeout(100);
  assert.equal(
    await race
      .getByText("계정 A에만 남아야 하는 질문", { exact: true })
      .count(),
    0,
    "Late mutation from previous account must not enter new account DOM",
  );
  await race.close();
  checks.push("late mutation account-boundary privacy");
  for (const category of ["exam_prep", "formative", "diagnostic"]) {
    const page = await pageAt(
      `?history&role=student&ack&category=${category}`,
      390,
      844,
    );
    const link = page.getByRole("link", {
      name: "이 문항 질문하기 (새 탭)",
      exact: true,
    });
    await link.waitFor();
    const target = new URL(await link.getAttribute("href"), origin);
    assert.equal(
      target.searchParams.get("source"),
      category === "exam_prep" ? "mock" : category,
    );
    assert.equal(target.searchParams.get("resultKey"), "canonical:saved-paper");
    assert.equal(target.searchParams.get("questionId"), "saved-1");
    assert.equal(
      target.searchParams.get("origin"),
      category === "exam_prep" ? "wrong-note" : null,
    );
    assert.equal(await link.getAttribute("target"), "_blank");
    assert(!target.href.includes("한양"));
    await page.evaluate(() => window.gongsinLiveQa.setGate(false));
    await link.waitFor({ state: "hidden" });
    await page.close();
  }
  const archived = await pageAt("?history&role=student&ack&archive");
  await archived
    .getByRole("region", { name: "오답 복습", exact: true })
    .waitFor();
  assert.equal(
    await archived
      .getByRole("link", { name: "이 문항 질문하기 (새 탭)", exact: true })
      .count(),
    0,
  );
  await archived.close();
  checks.push(
    "actual mock/formative/diagnostic notebook source CTA, correct result/question IDs, input-preserving new tab, current-semester and live-gate checks",
  );
  for (const width of [390, 768, 1280]) {
    const page = await pageAt("?article", width, 900);
    await page.locator(".we-notice-images__cover img").waitFor();
    await page.getByRole("button", { name: "더보기", exact: true }).click();
    await page
      .locator(".we-notice-images__details img")
      .last()
      .scrollIntoViewIfNeeded();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      true,
    );
    await page
      .locator(".we-notice-images img")
      .evaluateAll((items) =>
        Promise.all(items.map((image) => image.decode())),
      );
    const images = await page
      .locator(".we-notice-images img")
      .evaluateAll((items) =>
        items.map((image) => ({
          loaded: image.complete && image.naturalWidth > 0,
          width: image.getBoundingClientRect().width,
          alt: image.alt,
        })),
      );
    assert(
      images.every(
        (image) =>
          image.loaded && image.width <= 720.1 && image.alt.length > 20,
      ),
    );
    await page.screenshot({
      path: path.join(evidence, `article-${width}.png`),
      fullPage: true,
    });
    await page.close();
  }
  checks.push(
    "actual image article 390/768/1280, alt text, no crop/overflow, 720px maximum",
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  const report = {
    pass: true,
    checks,
    bounds,
    requestCounts,
    errors,
    external,
  };
  await fs.rm(path.join(evidence, "failure.json"), { force: true });
  await fs.writeFile(
    path.join(evidence, "report.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify({ pass: true, evidence, checks }, null, 2));
} catch (error) {
  await fs.writeFile(
    path.join(evidence, "failure.json"),
    JSON.stringify(
      { message: error.message, stack: error.stack, bounds, errors, external },
      null,
      2,
    ),
  );
  for (const [index, page] of browser
    .contexts()
    .flatMap((context) => context.pages())
    .entries()) {
    await page.screenshot({
      path: path.join(evidence, `failure-${index}.png`),
      fullPage: true,
    });
    await fs.writeFile(
      path.join(evidence, `failure-${index}.html`),
      await page.content(),
    );
  }
  throw error;
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
