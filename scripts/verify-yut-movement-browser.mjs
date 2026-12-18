/** Real rendered pawn frames, finish ordering, receipts and busy input guards. Synthetic transport only. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url),
  { build } = require("esbuild");
let playwright;
try {
  playwright = require("playwright");
} catch {
  playwright = require(
    path.join(
      os.homedir(),
      ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright",
    ),
  );
}
const entryPolishOnly = process.env.YUT_MOVEMENT_QA_SECTION === "entry-polish";
const motionAuditOnly = process.env.YUT_MOVEMENT_QA_SECTION === "motion-audit";
const mobileViewportOnly =
  process.env.YUT_MOVEMENT_QA_SECTION === "mobile-viewport";
const readabilityOnly = process.env.YUT_MOVEMENT_QA_SECTION === "mobile-readability";
const finishSelectionOnly =
  process.env.YUT_MOVEMENT_QA_SECTION === "finish-selection";
const boardLayoutOnly = process.env.YUT_MOVEMENT_QA_SECTION === "board-layout";
const interfaceOnly = process.env.YUT_MOVEMENT_QA_SECTION === "interface-stability";
const evidence = path.join(
  root,
  interfaceOnly
    ? "output/yut-interface-20261027"
    : boardLayoutOnly
    ? "output/yut-board-layout-20261021"
    : finishSelectionOnly
    ? "output/yut-finish-selection-20261019"
    : mobileViewportOnly || readabilityOnly
    ? "output/yut-mobile-viewport-20261019"
    : motionAuditOnly
      ? process.env.YUT_MOTION_QA_PHASE === "entry"
        ? "output/yut-entry-flight-20261019"
        : "output/yut-motion-complete-20261018"
      : entryPolishOnly
        ? "output/yut-entry-polish-20261018"
        : "output/yut-movement-20261018",
);
await fs.mkdir(evidence, { recursive: true });
const source = (p) => JSON.stringify(path.join(root, p).replaceAll("\\", "/"));
const service = `import * as core from ${source("functions/yutCore.mjs")};
const params=new URLSearchParams(location.search),listeners=new Set();
export const useAuth=()=>({config:{year:'2026',semester:'2'},currentUser:{uid:'qa'},userData:{role:'student',name:'검증 학생'}});
export const YUT_PRIVATE_DAILY_LIMIT=5;
export const DEFAULT_YUT_SETTINGS={enabled:true,version:1,allowSolo:true,allowMultiplayer:true,allowPrivateRooms:true,defaultPlayerCount:2,throwSeconds:5,moveSeconds:25};
export const normalizeYutSettings=value=>({...DEFAULT_YUT_SETTINGS,...value});
const sticks=value=>Array.from({length:4},(_,index)=>value!==5&&index<value);
function seed(kind){
  if(kind==='entry')return null;
  const identity=name=>kind==='layout'?name+'(3학년 2반)':name;
  const count=Number(params.get('players'))||(kind.endsWith('four')||kind==='two-capture-many'?4:2);
  let room=core.createYutRoom({id:'qa-'+kind,code:'AB1234',classId:'',classLabel:'검증 윷판',host:{uid:'qa',name:identity(${JSON.stringify(entryPolishOnly ? "검증 학생(3학년 2반)" : "검증 학생")})},nowMs:Date.now(),maxPlayers:count,moveSeconds:Number(params.get('move-seconds')||25)});
  room=core.addYutPlayer(room,{uid:'other',name:identity('상대 학생')},Date.now());room=core.readyYutPlayer(room,'other',true,Date.now());
  if(count>=3){room=core.addYutPlayer(room,{uid:'third',name:identity('셋째 학생')},Date.now());room=core.readyYutPlayer(room,'third',true,Date.now());}if(count===4){room=core.addYutPlayer(room,{uid:'fourth',name:identity('넷째 학생')},Date.now());room=core.readyYutPlayer(room,'fourth',true,Date.now());}
  if(kind.startsWith('waiting'))return room;
  room=core.startYutGame(room,Date.now()-10000);
  const own=room.players[0].pieces;
  if(kind==='layout'){own[0].node='o1';own[1].node='o3';room.turnDeadlineMs=Date.now()+60000;return room;}
  own[0].node=kind.startsWith('finish')||kind==='two-finish-first'?'o18':kind==='corner'?'o14':'o5';
  if(kind.startsWith('finish')&&own[1])own[1].node='finish';
  if(kind.startsWith('finish')||kind==='two-finish-first')room.players.slice(1).forEach((player,index)=>player.pieces.forEach(piece=>piece.node=['o5','o10','o15'][index]));
  if(kind.startsWith('capture'))room.players[1].pieces[0].node='a5';
  if(kind==='two-home')own.forEach(piece=>piece.node='home');
  if(kind==='two-choice'){own[0].node='o1';own[1].node='o3';}
  if(kind==='depth'){own[0].node='o10';own[1].node='center';room.players[1].pieces[0].node='b2';}
  if(kind==='two-group')own.forEach(piece=>Object.assign(piece,{node:'o3',stackId:'qa-stack'}));
  if(kind==='two-capture-many'){
    own.forEach(piece=>Object.assign(piece,{node:'o5',stackId:'qa-stack'}));
    room.players.slice(1,3).forEach(player=>player.pieces.forEach(piece=>Object.assign(piece,{node:'a5',lane:'a',stackId:player.uid+'-stack'})));
  }
  if(kind.startsWith('arrival-')){
    own[0].node=kind==='arrival-overshoot'?'o18':kind==='arrival-diagonal'?'b5':'o19';own[0].lane=kind==='arrival-diagonal'?'b':'outer';
    if(kind==='arrival-center')Object.assign(own[0],{node:'center',lane:'a'});
    own[1].node=['arrival-two','arrival-delay','arrival-repeat-choice'].includes(kind)?'o3':'home';
    if(kind==='arrival-second'){own[0].node='finish';own[1].node='o19';}
    if(kind==='arrival-second-home'){own[0].node='home';own[1].node='o19';}
    if(kind==='arrival-stack')own.forEach(piece=>Object.assign(piece,{node:'o19',stackId:'arrival-stack'}));
  }
  const value=kind.startsWith('arrival-')?(kind==='arrival-overshoot'?5:kind==='arrival-center'?3:1):['two-home','two-choice','two-group'].includes(kind)?2:kind.startsWith('finish')||['corner','vertical'].includes(kind)?3:5;
  if(kind==='arrival-settling'||kind==='arrival-dialog')room.turnDeadlineMs=Date.now()+25000;
  room=core.throwYut(room,'qa',sticks(value),Date.now()-(kind==='arrival-settling'||kind==='arrival-dialog'?0:4000));room.turnDeadlineMs=Date.now()+room.moveSeconds*1000;
  if(kind==='capture-initial')room=core.moveYut(room,'qa','1','a',Date.now());return room;
}
const qa=window.qa={room:seed(params.get('scenario')||'finish'),delay:0,fail:false,throwValue:1,claimPaid:false,calls:[],motion:[],frames:[],steps:[]};
qa.emit=room=>{qa.room=room;listeners.forEach(listener=>listener(room));};
qa.move=(route='a',pieceId='1',stack=false)=>{const room=core.moveYut(qa.room,'qa',pieceId,route,Date.now(),stack);if(room.status==='finished')room.reward={status:'pending',uid:'qa',amount:7,policyVersion:1,reason:'account-unavailable'};qa.emit(room)};
qa.bump=()=>qa.emit({...qa.room,revision:qa.room.revision+1,syncRevision:qa.room.syncRevision+1,lastEvent:{kind:'leave',atMs:Date.now(),text:'연결 상태 갱신'}});
qa.repeat=()=>qa.emit({...qa.room,syncRevision:qa.room.syncRevision+1});
qa.emote=()=>qa.emit({...qa.room,syncRevision:qa.room.syncRevision+1,emotes:{qa:{kind:'hello',atMs:Date.now(),eventId:'finish-qa-emote'}}});
qa.prepareThrow=value=>{const room={...qa.room,turnUid:'qa',phase:'throw',phaseStartsAtMs:Date.now()-5000,turnDeadlineMs:Date.now()+25000};qa.emit(core.throwYut(room,'qa',sticks(value),Date.now()-4000));};
qa.preparePiece=(pieceId,node,value)=>{const room=JSON.parse(JSON.stringify(qa.room));if(node)room.players[0].pieces.find(piece=>piece.id===pieceId).node=node;Object.assign(room,{turnUid:'qa',phase:'throw',phaseStartsAtMs:Date.now()-5000,turnDeadlineMs:Date.now()+25000});qa.emit(core.throwYut(room,'qa',sticks(value),Date.now()-4000));};
export const getYutLobby=async()=>{if(params.has('hold-lobby')&&!qa.lobbyReleased)await new Promise(resolve=>qa.resolveLobby=()=>{qa.lobbyReleased=true;resolve()});if(params.has('slow-lobby'))await new Promise(r=>setTimeout(r,700));return{enabled:true,settings:DEFAULT_YUT_SETTINGS,privatePlaysRemaining:5,playerName:'김테스트(3학년 2반)',room:qa.room,classes:[],classId:'',serverNowMs:Date.now()}};
export const subscribeYutRoom=(_config,_id,onRoom)=>{listeners.add(onRoom);return()=>listeners.delete(onRoom)};
export const commandYutRoom=async(_config,data)=>{qa.calls.push(data);if(data.action==="throw"&&qa.holdThrow)await new Promise(resolve=>qa.releaseThrow=resolve);if(qa.delay)await new Promise(r=>setTimeout(r,qa.delay));if(qa.fail){qa.fail=false;throw new Error(qa.errorMessage||'검증용 연결 오류')}if(data.action==='move')qa.move(data.route,data.pieceId,data.stack);else if(data.action==='claimReward'){qa.emit({...qa.room,syncRevision:(qa.room.syncRevision||0)+1,reward:{...qa.room.reward,status:qa.claimPaid?'paid':'pending'}})}else if(data.action==='start')qa.emit(core.startYutGame(qa.room,Date.now()));else if(data.action==='throw')qa.emit(core.throwYut(qa.room,'qa',sticks(qa.throwValue||1),Date.now(),data.power));else if(data.action==='leave')qa.emit(null);return{room:qa.room,serverNowMs:Date.now()}};
export const yutErrorMessage=error=>error.message;
export const getLegalYutMoves=core.getLegalYutMoves;
export const invalidateWeplayRanking=()=>{};
`;
const harness = `import React,{useState,useEffect}from'react';import{createRoot}from'react-dom/client';import Game from ${source("src/components/common/weplay/yut/YutGame.tsx")};import Board from ${source("src/components/common/weplay/yut/YutBoard.tsx")};import Frame from ${source("src/components/common/weplay/WeplayGameFrame.tsx")};import{getYutLobby,subscribeYutRoom,getLegalYutMoves}from ${source("src/lib/yut.ts")};
function App(){const[room,setRoom]=useState(window.qa.room),[key,setKey]=useState(0),[mounted,setMounted]=useState(true);window.qa.remount=()=>setKey(old=>old+1);window.qa.unmount=()=>setMounted(false);useEffect(()=>{const off=subscribeYutRoom(null,null,setRoom);const timer=setInterval(()=>setRoom(old=>({...old})),35);return()=>{off();clearInterval(timer)}},[]);const board=new URLSearchParams(location.search).has('board');return board?<div className="board-fixture yut-game">{mounted&&<Board key={key} room={room} uid="qa" selectedPiece="1" onSelectPiece={()=>{}} moves={getLegalYutMoves(room,'qa')} onMove={()=>{}} disabled={room.status==='finished'} onMotionChange={value=>window.qa.motion.push({value,at:performance.now()})} onStep={index=>{const node=document.querySelector('.is-moving:not(.is-caught)'),style=getComputedStyle(node),bounds=node.closest('.yut-board').getBoundingClientRect(),facing=node.querySelector('.yut-pawn-facing');window.qa.steps.push({index,at:performance.now(),x:parseFloat(style.left)/bounds.width*720,y:parseFloat(style.top)/bounds.height*560,lift:new DOMMatrixReadOnly(style.transform).m42+node.offsetHeight*.88,facing:facing?.dataset.facing,mirror:facing?new DOMMatrixReadOnly(getComputedStyle(facing).transform).m11:null,pieceIds:node.dataset.pieceIds,movingGroups:document.querySelectorAll('.is-moving:not(.is-caught)').length});}}/>}</div>:<Frame theme="yut"><Game preview={new URLSearchParams(location.search).has("preview")} initialSettings={new URLSearchParams(location.search).has("preview")?{enabled:true,version:1,allowSolo:true,allowMultiplayer:true,allowPrivateRooms:true,defaultPlayerCount:Number(new URLSearchParams(location.search).get("players"))||2,throwSeconds:15,moveSeconds:60}:undefined} portal={new URLSearchParams(location.search).get("portal")==="teacher"?"teacher":"student"} onBack={()=>{}} music={{enabled:false,failed:false,start:()=>{},toggle:()=>{}}} onMusicActiveChange={()=>{}}/></Frame>};createRoot(document.getElementById('root')).render(<App/>);`;
const artHarness = `import {YutSprite,YutStackOptionArt} from ${source("src/components/common/weplay/yut/YutArt.tsx")};
function Art(){const action=new URLSearchParams(location.search).get('art');return <div className="art-fixture yut-game" style={{display:'grid',gridTemplateColumns:'repeat(3, 190px)',gap:8,padding:16,height:'auto',width:610,background:'#d8c28e',color:'#241b14'}}><style>{'.art-fixture .yut-frame-sprite,.art-fixture .yut-stack-option-art{width:168px!important;height:168px!important;margin:auto}'}</style>{['sa','nong','gong','sang'].flatMap(role=>[0,1,2].map(frame=><div key={role+frame} data-art-frame={frame} style={{border:'1px solid #887045',background:'repeating-conic-gradient(#f5edd9 0% 25%,#dfd2b0 0% 50%) 50% / 20px 20px',textAlign:'center'}}><span style={{display:'block',background:'#f5edd9'}}>{action+' / '+role+' / '+(frame+1)}</span>{action==='stack-choice'?<YutStackOptionArt role={role} carried={frame===0}/>:<YutSprite role={role} pose={action}/>}</div>))}</div>};createRoot(document.getElementById('root')).render(new URLSearchParams(location.search).has('art')?<Art/>:<App/>);`;
const bundle = await build({
  stdin: {
    contents:
      `import ${source("src/assets/index.css")};\n` +
      harness.replace(
        "createRoot(document.getElementById('root')).render(<App/>);",
        "",
      ) +
      artHarness,
    loader: "tsx",
    resolveDir: root,
  },
  bundle: true,
  write: false,
  format: "esm",
  outfile: path.join(os.tmpdir(), "yut-motion.js"),
  loader: { ".woff2": "file", ".woff": "file", ".svg": "dataurl" },
  define: {
    "process.env.NODE_ENV": '"production"',
    "import.meta.env.BASE_URL": '"/"',
  },
  plugins: [
    {
      name: "qa",
      setup(b) {
        b.onResolve({ filter: /(?:^|\/)WeplayRanking(?:\.tsx)?$/ }, () => ({ path: "ranking", namespace: "ranking-fixture" }));
        b.onLoad({ filter: /.*/, namespace: "ranking-fixture" }, () => ({ contents: "export default function Ranking(){return null}", loader: "tsx" }));
        b.onResolve({ filter: /^\/assets\// }, (args) => ({
          path: args.path,
          external: true,
        }));
        b.onResolve(
          {
            filter: /(?:^|\/)contexts\/AuthContext$|(?:^|\/)lib\/(?:yut|weplayRanking)(?:\.ts)?$/,
          },
          () => ({ path: "service", namespace: "fixture" }),
        );
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: service,
          loader: "ts",
          resolveDir: root,
        }));
      },
    },
  ],
});
const js = bundle.outputFiles.find((f) => f.path.endsWith(".js")).contents,
  css = bundle.outputFiles.find((f) => f.path.endsWith(".css")).contents;
const fonts = new Map(
  bundle.outputFiles
    .filter((f) => /\.woff2?$/.test(f.path))
    .map((f) => ["/" + path.basename(f.path), f.contents]),
);
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  let body;
  if (url.pathname === "/qa.js") {
    res.setHeader("Content-Type", "text/javascript");
    body = js;
  } else if (url.pathname === "/qa.css") {
    res.setHeader("Content-Type", "text/css");
    body = css;
  } else if (fonts.has(url.pathname)) {
    body = fonts.get(url.pathname);
  } else if (url.pathname.startsWith("/assets/")) {
    const target = path.resolve(root, "public", "." + url.pathname);
    if (!target.startsWith(path.join(root, "public") + path.sep)) {
      res.writeHead(403);
      res.end();
      return;
    }
    try {
      body = await fs.readFile(target);
    } catch {
      res.writeHead(404);
      res.end();
      return;
    }
  } else {
    res.setHeader("Content-Type", "text/html");
    body =
      '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/qa.css"><style>*,::before,::after{box-sizing:border-box}body{margin:0;background:#1d2419}.board-fixture.yut-game{width:min(900px,100vw);--yut-board-ratio:2.1;display:block;height:auto;margin:0 auto}.weplay-game-frame{margin:24px auto}</style><div id="root"></div><script type="module" src="/qa.js"></script></html>';
  }
  res.end(body);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;
const browser = await playwright.chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-unsafe-swiftshader"],
});
const presentationOnly = process.env.YUT_MOVEMENT_QA_SECTION === "presentation";
const gaugeOnly = process.env.YUT_MOVEMENT_QA_SECTION === "gauge";
const captureOnly = process.env.YUT_MOVEMENT_QA_SECTION === "capture";
const twoPiecesOnly = process.env.YUT_MOVEMENT_QA_SECTION === "two-pieces";
const artOnly = process.env.YUT_MOVEMENT_QA_SECTION === "art";
const report = {
  passed: false,
  section: interfaceOnly ? "interface-stability" : boardLayoutOnly ? "board-layout" : finishSelectionOnly ? "finish-selection" : readabilityOnly ? "mobile-readability" : mobileViewportOnly
    ? "mobile-viewport"
    : motionAuditOnly
      ? "motion-audit"
      : entryPolishOnly
        ? "entry-polish"
        : artOnly
          ? "art"
          : twoPiecesOnly
            ? process.env.YUT_TWO_QA_PHASE
              ? "two-pieces-" + process.env.YUT_TWO_QA_PHASE
              : "two-pieces"
            : captureOnly
              ? "capture"
              : gaugeOnly
                ? "gauge"
                : presentationOnly
                  ? "presentation"
                  : "all",
  checks: [],
  errors: [],
  paths: {},
};
async function open(
  query,
  reducedMotion = "no-preference",
  width = 1280,
  height = 800,
) {
  const page = await browser.newPage({
    viewport: { width, height },
    reducedMotion,
  });
  await page.route("https://fonts.googleapis.com/**", (route) =>
    route.fulfill({ contentType: "text/css", body: "" }),
  );
  if (query.includes("fail-loading-art"))
    await page.route("**/animation-idle.webp", (route) => route.abort());
  page.qaAssetRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/assets/weplay/yut/"))
      page.qaAssetRequests.push(request.url());
  });
  page.on("pageerror", (error) => report.errors.push(error.message));
  await page.addInitScript(() => {
    if (new URLSearchParams(location.search).has("start-hidden"))
      Object.defineProperty(document, "hidden", {
        configurable: true,
        get: () => true,
      });
    if (new URLSearchParams(location.search).has("save-data"))
      Object.defineProperty(navigator, "connection", {
        configurable: true,
        value: { saveData: true },
      });
    localStorage.setItem("westory.weplay.musicMuted", "false");
    window.motionAudio = [];
    const NativeAudioContext = window.AudioContext;
    window.AudioContext = class extends NativeAudioContext {
      createBufferSource() {
        const source = super.createBufferSource(),
          start = source.start.bind(source);
        source.start = (...args) => {
          window.motionAudio.push({
            duration: source.buffer?.duration,
            rate: source.playbackRate.value,
            at: performance.now(),
          });
          return start(...args);
        };
        return source;
      }
    };
  });
  await page.goto(base + "/?" + query);
  await page.locator(".yut-game").waitFor();
  return page;
}
async function hidePage(page, hidden) {
  await page.evaluate((value) => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => value,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}
async function observeCapture(page) {
  await page.evaluate(() => {
    window.qa.reactions = [];
    let visible = false;
    new MutationObserver(() => {
      const reaction = document.querySelector(".yut-capture-reaction");
      if (Boolean(reaction) === visible) return;
      visible = Boolean(reaction);
      window.qa.reactions.push({
        visible,
        at: performance.now(),
        text: reaction?.textContent,
      });
    }).observe(document.getElementById("root"), {
      childList: true,
      subtree: true,
    });
  });
}
async function inspectSpriteFrames(locator) {
  const frames = await locator.evaluateAll(async (nodes) =>
    Promise.all(
      nodes.map(async (node) => {
        const drawn = Array.from(node.querySelectorAll(".yut-drawn-frame"));
        const style = getComputedStyle(node);
        if (drawn.length !== 3)
          return {
            missing: true,
            count: drawn.length,
            action: node.dataset.spriteAction,
          };
        const animations = drawn.flatMap((frame) => frame.getAnimations());
        if (animations.length < 3)
          return {
            missing: true,
            animations: animations.length,
            action: node.dataset.spriteAction,
          };
        const previous = animations.map((animation) => ({
          animation,
          time: animation.currentTime,
          state: animation.playState,
          delay: animation.effect.getTiming().delay,
        }));
        animations.forEach((animation) => {
          animation.pause();
          if (animation.effect.getTiming().delay < 0)
            animation.effect.updateTiming({ delay: 0 });
        });
        const poses = [0.04, 0.4, 0.85].map((progress) => {
          animations.forEach(
            (animation) =>
              (animation.currentTime =
                animation.effect.getTiming().delay > 0
                  ? 0
                  : Number(animation.effect.getTiming().duration) * progress),
          );
          return drawn.map((frame) => ({
            opacity: Number(getComputedStyle(frame).opacity),
            transform: getComputedStyle(frame).transform,
          }));
        });
        const latePoses =
          node.dataset.spriteAction === "lose"
            ? [880, 1780, 2680].map((time) => {
                animations.forEach(
                  (animation) => (animation.currentTime = time),
                );
                return drawn.map((frame) =>
                  Number(getComputedStyle(frame).opacity),
                );
              })
            : [];
        const animationTimings = animations.map((animation) => ({
          duration: animation.effect.getTiming().duration,
          delay: animation.effect.getTiming().delay,
          iterations: animation.effect.getTiming().iterations,
        }));
        previous.forEach((item) => {
          item.animation.effect.updateTiming({ delay: item.delay });
          item.animation.currentTime = item.time;
          if (item.state === "running") item.animation.play();
        });
        const sources = drawn.map((frame) => {
          const [x, y, width, height] = frame.dataset.sourceRect
              .split(",")
              .map(Number),
            inner = frame.querySelector("svg"),
            image = frame.querySelector("image");
          return {
            index: Number(frame.dataset.frameIndex),
            x,
            y,
            width,
            height,
            dx: inner.x.baseVal.value,
            dy: inner.y.baseVal.value,
            size: frame.viewBox.baseVal.width,
            url: image?.href.baseVal,
            preserveAspectRatio: frame.getAttribute("preserveAspectRatio"),
          };
        });
        const images = new Map();
        const raster = await Promise.all(
          sources.map(async (source) => {
            if (!images.has(source.url))
              images.set(
                source.url,
                new Promise((resolve, reject) => {
                  const image = new Image();
                  image.onload = () => resolve(image);
                  image.onerror = () =>
                    reject(
                      new Error("Missing whole-character atlas: " + source.url),
                    );
                  image.src = source.url;
                }),
              );
            const atlas = await images.get(source.url),
              canvas = document.createElement("canvas");
            canvas.width = 64;
            canvas.height = 64;
            const context = canvas.getContext("2d", {
                willReadFrequently: true,
              }),
              scale = 64 / source.size,
              width = source.width * scale,
              height = source.height * scale;
            context.drawImage(
              atlas,
              source.x,
              source.y,
              source.width,
              source.height,
              source.dx * scale,
              source.dy * scale,
              width,
              height,
            );
            source.atlasWidth = atlas.width;
            source.atlasHeight = atlas.height;
            return context.getImageData(0, 0, 64, 64).data;
          }),
        );
        const differences = [
          [0, 1],
          [1, 2],
          [0, 2],
        ].map(([a, b]) => {
          let different = 0;
          for (let i = 0; i < raster[a].length; i += 4)
            if (
              Math.abs(raster[a][i] - raster[b][i]) +
                Math.abs(raster[a][i + 1] - raster[b][i + 1]) +
                Math.abs(raster[a][i + 2] - raster[b][i + 2]) +
                Math.abs(raster[a][i + 3] - raster[b][i + 3]) >
              24
            )
              different++;
          return different / (64 * 64);
        });
        return {
          action: node.dataset.spriteAction,
          width: parseFloat(style.width),
          height: parseFloat(style.height),
          transform: style.transform,
          masks: node.querySelectorAll("mask,clipPath,.yut-waiting-arm").length,
          maskImage: style.maskImage,
          easing: drawn.map(
            (frame) => getComputedStyle(frame).animationTimingFunction,
          ),
          poses,
          latePoses,
          animationTimings,
          sources,
          differences,
        };
      }),
    ),
  );
  assert.ok(frames.length > 0, "Expected whole-character sprite frames");
  for (const frame of frames) {
    assert.equal(
      frame.missing,
      undefined,
      "Three complete SVG frame animations must exist: " +
        JSON.stringify(frame),
    );
    assert.ok(
      Math.abs(frame.width - frame.height) < 0.6,
      "Character viewports retain square proportions",
    );
    assert.equal(frame.masks, 0, "No cut sleeve/body masks remain");
    assert.equal(frame.maskImage, "none");
    assert.equal(
      frame.transform,
      "none",
      "Whole-body wrappers remain undeformed",
    );
    const visible = frame.poses.map((pose) => {
      assert.ok(
        pose.every((item) => item.opacity === 0 || item.opacity === 1),
        "Discrete drawings do not crossfade",
      );
      assert.equal(
        pose.filter((item) => item.opacity === 1).length,
        1,
        "Exactly one complete drawing is visible",
      );
      assert.ok(
        pose.every((item) => item.transform === "none"),
        "No individual drawing is deformed",
      );
      return pose.findIndex((item) => item.opacity === 1);
    });
    assert.equal(
      new Set(visible).size,
      3,
      "The three separately drawn frames are all displayed",
    );
    assert.ok(
      frame.easing.every((value) => value.includes("steps")),
      "Frame replacement uses steps timing",
    );
    if (frame.action === "lose")
      assert.deepEqual(
        frame.latePoses.map((pose) => {
          assert.equal(pose.filter((opacity) => opacity === 1).length, 1);
          return pose.findIndex((opacity) => opacity === 1);
        }),
        [1, 2, 1],
        "After falling, only the two prone drawings repeat",
      );
    if (frame.action === "win")
      assert.ok(
        frame.animationTimings.every((timing) => timing.iterations === 3),
        "Winner drawing sequence repeats three finite times",
      );
    assert.deepEqual(
      frame.sources.map((source) => source.index),
      [0, 1, 2],
    );
    assert.equal(
      new Set(
        frame.sources.map((source) =>
          [source.x, source.y, source.width, source.height].join(","),
        ),
      ).size,
      3,
      "Each frame has its own complete source region",
    );
    assert.ok(
      frame.sources.every(
        (source) =>
          source.width > 0 &&
          source.height > 0 &&
          source.preserveAspectRatio !== "none",
      ),
      "Frame viewport preserves the original body aspect ratio",
    );
    assert.ok(
      frame.differences.every((value) => value > 0.005),
      "All three source drawings are materially different: " +
        JSON.stringify(frame.differences),
    );
  }
  return frames;
}

async function openStackDialog(page) {
  await page
    .getByRole("progressbar", { name: "말 이동 남은 시간", exact: true })
    .waitFor();
  await page
    .locator('.yut-board-piece[aria-label^="검증 학생"][data-piece-ids="1"]')
    .click();
  await page.locator(".yut-isometric-destination").first().press("Enter");
  await page.getByRole("button", { name: "결정", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "내 말과 만났습니다",
    exact: true,
  });
  await dialog.waitFor();
  return dialog;
}
async function verifyArtSheets() {
  for (const action of [
    "idle",
    "walk",
    "carry",
    "boarding",
    "win",
    "lose",
    "caught",
    "pair-caught",
    "stack-choice",
  ]) {
    const page = await open("art=" + action, "no-preference", 680, 900);
    if (action !== "stack-choice") {
      const frames = await inspectSpriteFrames(
        page.locator(".art-fixture .yut-frame-sprite"),
      );
      report.paths["atlas-" + action] = frames;
      await page
        .locator(".art-fixture .yut-frame-sprite")
        .evaluateAll((nodes) =>
          nodes.forEach((node) => {
            const animations = Array.from(
              node.querySelectorAll(".yut-drawn-frame"),
            ).flatMap((frame) => frame.getAnimations());
            animations.forEach((animation) => {
              animation.pause();
              animation.currentTime = 0;
            });
            animations.forEach((animation) => {
              animation.currentTime =
                animation.effect.getTiming().delay > 0
                  ? 0
                  : Number(animation.effect.getTiming().duration) *
                    [0.04, 0.4, 0.85][
                      Number(node.parentElement.dataset.artFrame)
                    ];
            });
          }),
        );
    }
    await page.screenshot({
      path: path.join(evidence, "atlas-" + action + ".png"),
      fullPage: true,
    });
    await page.close();
  }
  report.checks.push(
    "Eight full-body sheets use square character viewports, three distinct source drawings per role and discrete opacity frames; contact sheets include stack-choice art for visual clipping inspection",
  );
}
async function verifyTwoViewports() {
  for (const [width, height] of [
    [390, 844],
    [768, 1024],
    [768, 600],
    [844, 390],
    [1280, 800],
  ]) {
    const page = await open(
      "scenario=two-home",
      "no-preference",
      width,
      height,
    );
    if (height > width && width < 1024) {
      await page.locator(".yut-orientation-gate").waitFor();
      assert.equal(await page.locator(".yut-board").count(), 0);
    } else {
      await page
        .getByRole("progressbar", { name: "말 이동 남은 시간", exact: true })
        .waitFor();
      const own = page.locator('.yut-board-piece[aria-label^="검증 학생"]');
      assert.equal(
        await own.count(),
        2,
        "Both home pieces have independently selectable numbered pawns",
      );
      assert.deepEqual(
        (await own.locator(".yut-pawn-number").allTextContents()).sort(),
        ["1", "2"],
      );
      const portraits = await page
        .locator(".yut-player .yut-portrait")
        .evaluateAll((nodes) =>
          nodes.map((node) => {
            const style = getComputedStyle(node);
            return {
              width: parseFloat(style.width),
              height: parseFloat(style.height),
              radius: style.borderRadius,
            };
          }),
        );
      assert.equal(portraits.length, 2, "Each corner HUD uses one portrait");
      assert.ok(
        portraits.every(
          (item) =>
            Math.abs(item.width - item.height) < 0.6 &&
            item.radius.includes("50%"),
        ),
        "HUD portraits are circular without vertical stretching",
      );
      assert.equal(
        await page.locator(".yut-isometric-destination-symbol").count(),
        0,
        "Golden directional-arrow targets are removed",
      );
      assert.ok(
        (
          await page.locator(".yut-isometric-destination").allTextContents()
        ).every((text) => !/[←↑→↓↖↗↘↙]/.test(text)),
      );
      const numberGeometry = await own
        .locator(".yut-pawn-number")
        .evaluateAll((nodes) => {
          const gauge = document
            .querySelector(".yut-turn-gauge")
            ?.getBoundingClientRect();
          return nodes.map((node) => {
            const box = node.getBoundingClientRect();
            const overlap = gauge
              ? Math.max(
                  0,
                  Math.min(box.right, gauge.right) -
                    Math.max(box.left, gauge.left),
                ) *
                Math.max(
                  0,
                  Math.min(box.bottom, gauge.bottom) -
                    Math.max(box.top, gauge.top),
                )
              : 0;
            return {
              text: node.textContent,
              box: box.toJSON(),
              gauge: gauge?.toJSON(),
              overlapRatio: overlap / (box.width * box.height),
            };
          });
        });
      report.paths[`two-home-${width}`] = { portraits, numberGeometry };
      assert.ok(
        numberGeometry.every((item) => item.overlapRatio < 0.1),
        "The central turn gauge must not hide the numbered home pieces: " +
          JSON.stringify(numberGeometry),
      );
      const footerOverlap = await own.evaluateAll((nodes) => {
        const controls = Array.from(
          document.querySelectorAll(
            ".yut-action-dock button,.yut-action-dock .yut-throw-result,.yut-action-dock .yut-move-hint",
          ),
          (node) => node.getBoundingClientRect(),
        );
        return nodes.map((node) => {
          const box = node.getBoundingClientRect();
          return Math.max(
            ...controls.map(
              (footer) =>
                Math.max(
                  0,
                  Math.min(box.right, footer.right) -
                    Math.max(box.left, footer.left),
                ) *
                Math.max(
                  0,
                  Math.min(box.bottom, footer.bottom) -
                    Math.max(box.top, footer.top),
                ),
            ),
          );
        });
      });
      assert.ok(
        footerOverlap.every((area) => area === 0),
        "Mobile home pieces never cover the decision dock",
      );
      report.paths[`two-home-${width}`].footerOverlap = footerOverlap;
    }
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await page.screenshot({
      path: path.join(evidence, `two-pieces-${width}-${height}.png`),
    });
    await page.close();
  }
  report.checks.push(
    "Two numbered home pieces, circular HUD portraits, tile targets and portrait orientation gates fit 390/768/844/1280 viewports",
  );
}
async function verifyRuleControl(page, label) {
  const info = page.getByRole("button", {
    name: "게임 규칙 보기",
    exact: true,
  });
  await info.waitFor();
  const geometry = await info.evaluate((node) => {
    const box = node.getBoundingClientRect(),
      hit = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2,
      );
    return { box: box.toJSON(), reachable: hit === node || node.contains(hit) };
  });
  assert.ok(
    geometry.reachable,
    label + ": artwork or floating controls must not cover the rules button",
  );
  assert.ok(
    geometry.box.width >= 42 && geometry.box.height >= 42,
    label + ": rules control keeps a usable target",
  );
  await info.press("Enter");
  const dialog = page.getByRole("dialog", { name: "윷판의 약속", exact: true });
  await dialog.waitFor();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    assert.ok(
      await dialog.evaluate(
        (node) =>
          node.matches(":modal") &&
          (node.contains(document.activeElement) ||
            document.activeElement === document.body),
      ),
      "Native rules dialog prevents focus from reaching background controls (browser chrome may receive Tab)",
    );
  }
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.equal(
    await info.evaluate((node) => document.activeElement === node),
    true,
    "Closing rules restores the trigger focus",
  );
  report.paths["rules-" + label] = geometry;
}
async function verifyPlayerLabels(page, label) {
  const labels = await page.locator(".yut-player").evaluateAll((nodes) =>
    nodes.map((node) => {
      const card = node.getBoundingClientRect(),
        name = node.querySelector(".yut-player-name"),
        classroom = node.querySelector(".yut-player-class");
      const badge = node.querySelector(".yut-player-last"),
        count = node.querySelector(
          ".yut-player-details > span:not(.yut-player-status)",
        ),
        range = document.createRange();
      let badgeCountOverlap = 0;
      if (badge && count) {
        range.selectNodeContents(count);
        const a = range.getBoundingClientRect(),
          b = badge.getBoundingClientRect();
        badgeCountOverlap =
          Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
          Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      }
      return {
        card: card.toJSON(),
        name: name?.textContent,
        classroom: classroom?.textContent,
        badgeCountOverlap,
        contained: [name, classroom].filter(Boolean).every((child) => {
          const box = child.getBoundingClientRect();
          return (
            box.left >= card.left &&
            box.right <= card.right + 1 &&
            box.top >= card.top &&
            box.bottom <= card.bottom + 1 &&
            child.scrollWidth <= child.clientWidth + 1
          );
        }),
      };
    }),
  );
  report.paths["player-labels-" + label] = labels;
  assert.ok(
    labels.every((item) => item.contained),
    label + ": full player name and class remain within their cards",
  );
  assert.ok(
    labels.every((item) => item.badgeCountOverlap === 0),
    label + ": last result badge does not cover the completion count",
  );
  assert.ok(labels.some((item) => item.classroom?.replace(/^\(|\)$/g, "") === "3학년 2반"));
  report.paths["player-labels-" + label] = labels;
}
async function verifyFullscreenControls(page, label) {
  const fullscreen = page.getByRole("button", {
    name: "게임 전체 화면",
    exact: true,
  });
  if (!(await fullscreen.isVisible())) return;
  await fullscreen.click();
  await page.waitForFunction(() => document.fullscreenElement !== null);
  await verifyRuleControl(page, "fullscreen-" + label);
  const buttons = await page
    .locator(".yut-floating-controls button,.yut-floating-fullscreen")
    .evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect(),
          hit = document.elementFromPoint(
            box.x + box.width / 2,
            box.y + box.height / 2,
          );
        return {
          name: node.getAttribute("aria-label"),
          reachable: hit === node || node.contains(hit),
          box: box.toJSON(),
        };
      }),
    );
  assert.ok(
    buttons.every((button) => button.reachable),
    "Fullscreen controls do not cover each other",
  );
  report.paths["fullscreen-" + label] = buttons;
  await page.screenshot({
    path: path.join(evidence, "fullscreen-" + label + ".png"),
  });
  await page
    .getByRole("button", { name: "전체 화면 나가기", exact: true })
    .last()
    .click();
  await page.waitForFunction(() => document.fullscreenElement === null);
}
async function verifyEntryPolish() {
  if (process.env.YUT_ENTRY_QA_PHASE === "entry-scene") {
    await verifyEntryArtwork();
    return;
  }
  if (process.env.YUT_ENTRY_QA_PHASE === "art") {
    await verifyEntryArtwork();
    await verifyIdleOffsets();
    return;
  }
  if (process.env.YUT_ENTRY_QA_PHASE === "bonus") {
    await verifyBonusReveal();
    return;
  }
  if (process.env.YUT_ENTRY_QA_PHASE === "controls") {
    await verifyExplicitPieceControls();
    return;
  }
  for (const [width, height, reduced] of [
    [390, 844, "no-preference"],
    [768, 1024, "no-preference"],
    [768, 600, "no-preference"],
    [844, 390, "no-preference"],
    [1280, 800, "no-preference"],
    [844, 390, "reduce"],
  ]) {
    const page = await open("scenario=entry", reduced, width, height),
      label = width + "-" + height + "-" + reduced;
    await verifyRuleControl(page, label);
    if (width < height) {
      await page.locator(".yut-orientation-gate").waitFor();
      assert.equal(await page.locator(".yut-entry").count(), 0);
      await page.screenshot({
        path: path.join(evidence, "entry-" + label + ".png"),
      });
      await page.close();
      continue;
    }
    const toggle = page.locator(".yut-single-toggle");
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await page.locator("#yut-single-options").isVisible(), false);
    assert.equal(await page.locator(".yut-waiting").count(), 0);
    await page.screenshot({
      path: path.join(evidence, "entry-" + label + ".png"),
    });
    await toggle.press("Enter");
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    const options = page.locator("#yut-single-options");
    await options.waitFor();
    for (const count of [2, 3, 4])
      assert.equal(
        await options
          .getByRole("button", { name: count + "명", exact: true })
          .count(),
        1,
      );
    await options
      .getByRole("button", { name: "3명", exact: true })
      .press("Enter");
    await page.waitForTimeout(200);
    assert.equal(
      await options
        .getByRole("button", { name: "3명", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(
      await page.locator(".yut-waiting").count(),
      0,
      "Choosing solo count never starts a room",
    );
    assert.equal(
      await page.evaluate(() => window.qa.calls.length),
      0,
      "Accordion choices never issue room commands",
    );
    await page.screenshot({
      path: path.join(evidence, "single-options-" + label + ".png"),
    });
    await verifyFullscreenControls(page, label);
    const code = page.getByPlaceholder("6자리 코드");
    await code.fill("AB1234");
    const join = page.getByRole("button", { name: "들어가기", exact: true });
    await join.scrollIntoViewIfNeeded();
    assert.ok(
      await join.evaluate((node) => {
        const box = node.getBoundingClientRect(),
          hit = document.elementFromPoint(
            box.x + box.width / 2,
            box.y + box.height / 2,
          );
        return hit === node || node.contains(hit);
      }),
      "Fullscreen toggle does not cover the private-room join button",
    );
    await code.fill("");
    await toggle.press("Enter");
    assert.equal(await page.locator("#yut-single-options").isVisible(), false);
    await toggle.press("Enter");
    await page.getByRole("button", { name: "싱글 시작", exact: true }).click();
    await page.locator(".yut-board").waitFor();
    assert.equal(
      await page.locator(".yut-player").count(),
      3,
      "Solo confirmation uses the selected player count",
    );
    assert.equal(
      await page.evaluate(() => window.qa.calls.length),
      0,
      "Solo game stays local",
    );
    assert.ok(
      await page.locator(".yut-player").filter({ hasText: "김테스트" }).count(),
    );
    await verifyPlayerLabels(page, "solo-" + label);
    await verifyRuleControl(page, "solo-" + label);
    await page.screenshot({
      path: path.join(evidence, "solo-playing-" + label + ".png"),
    });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await page.close();
  }
  report.checks.push(
    "Entry and local solo accordion fit 390/768/844/1280 viewports; choosing a count is reversible and only explicit start opens the matching local game with trusted lobby name; floating rules control remains reachable with keyboard focus recovery",
  );
  await verifyExplicitPieceControls();
  await verifyTwoChoices();
  await verifyBonusReveal();
  await verifyEntryArtwork();
  await verifyIdleOffsets();
}
async function verifyEntryArtwork() {
  for (const [label, reduced, query, width, height] of [
    ["desktop", "no-preference", "", 1440, 900],
    ["desktop-reduce", "reduce", "", 1440, 900],
    ["landscape", "reduce", "", 844, 390],
    ["tablet", "no-preference", "", 768, 600],
    ["save-data", "reduce", "&save-data", 844, 390],
  ]) {
    const page = await open("scenario=entry" + query, reduced, width, height),
      scene = page.locator(".yut-entry-scene");
    await scene.waitFor();
    if (label === "save-data") {
      await page.waitForTimeout(300);
      assert.equal(await scene.locator(".yut-entry-scene-still").count(), 1);
      assert.equal(await scene.locator(".yut-entry-actor").count(), 0);
      assert.equal(await page.locator(".yut-entry-motion-toggle").count(), 0);
      assert.equal(
        page.qaAssetRequests.filter((url) =>
          /entry-(?:background|characters|sticks)\.webp/.test(url),
        ).length,
        0,
      );
      await page.screenshot({
        path: path.join(evidence, "layered-" + label + ".png"),
      });
      await page.close();
      continue;
    }
    await page.waitForFunction(
      () =>
        document.querySelector(".yut-entry-scene")?.dataset.sceneReady ===
        "true",
    );
    assert.equal(await scene.locator(".yut-entry-actor").count(), 4);
    assert.equal(await scene.locator(".yut-entry-actor-frame").count(), 12);
    assert.equal(await scene.locator(".yut-entry-stick").count(), 4);
    const layers = await scene
      .locator(".yut-entry-background,.yut-entry-foreground")
      .evaluateAll((nodes) =>
        nodes.map((node) => ({
          href: node.href.baseVal,
          animation: getComputedStyle(node).animationName,
          transform: getComputedStyle(node).transform,
        })),
      );
    assert.equal(new Set(layers.map((layer) => layer.href)).size, 1);
    assert.ok(
      layers.every(
        (layer) => layer.animation === "none" && layer.transform === "none",
      ),
    );
    const before = page.qaAssetRequests.filter((url) =>
      /entry-(?:background|characters|sticks)\.webp/.test(url),
    );
    assert.equal(
      before.length,
      3,
      "Each independent entry layer downloads once",
    );
    assert.equal(new Set(before).size, 3);
    const stickFlight = await verifyEntryStickFlight(scene, label, reduced);
    const frames = await scene.evaluate((node) => {
      const actors = Array.from(node.querySelectorAll(".yut-entry-actor"));
      return actors.map((actor) => {
        const drawn = Array.from(
            actor.querySelectorAll(".yut-entry-actor-frame"),
          ),
          animations = drawn.flatMap((frame) => frame.getAnimations()),
          times = animations.map((animation) => animation.currentTime),
          timings = animations.map((animation) => animation.effect.getTiming());
        const poses = [0.05, 0.22, 0.62, 0.8].map((progress) => {
          animations.forEach(
            (animation, index) =>
              (animation.currentTime =
                Number(timings[index].duration) * (1 + progress) +
                timings[index].delay),
          );
          return drawn.map((frame) => Number(getComputedStyle(frame).opacity));
        });
        animations.forEach(
          (animation, index) => (animation.currentTime = times[index]),
        );
        return { role: actor.dataset.role, timings, poses };
      });
    });
    const expected = { horse: 4800, ox: 5600, pig: 6400, dog: 7200 };
    for (const actor of frames) {
      assert.equal(actor.timings.length, 3);
      assert.ok(
        actor.timings.every(
          (timing) =>
            Math.abs(
              timing.duration -
                expected[actor.role] * (reduced === "reduce" ? 1.5 : 1),
            ) < 1e-6,
        ),
        JSON.stringify({ label, actor }),
      );
      assert.deepEqual(
        actor.poses,
        [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
          [1, 0, 0],
        ],
        "Independent actors display exactly one of three intact poses",
      );
    }
    assert.equal(
      new Set(frames.map((actor) => actor.timings[0].delay)).size,
      4,
    );
    const sourceBounds = await scene
      .locator(".yut-entry-actor-frame")
      .evaluateAll(async (nodes) => {
        const url = nodes[0].querySelector("image").href.baseVal,
          image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement("canvas"),
          context = canvas.getContext("2d", { willReadFrequently: true });
        return nodes.map((node) => {
          const source =
              node.dataset.sourceRect?.split(",").map(Number) ||
              node.getAttribute("viewBox").split(/\s+/).map(Number),
            [x, y, w, h] = source;
          canvas.width = w;
          canvas.height = h;
          context.clearRect(0, 0, w, h);
          context.drawImage(image, x, y, w, h, 0, 0, w, h);
          const data = context.getImageData(0, 0, w, h).data;
          let minX = w,
            minY = h,
            maxX = -1,
            maxY = -1,
            transparent = 0;
          for (let py = 0; py < h; py++)
            for (let px = 0; px < w; px++) {
              const alpha = data[(py * w + px) * 4 + 3];
              if (alpha < 16) transparent++;
              else {
                minX = Math.min(minX, px);
                minY = Math.min(minY, py);
                maxX = Math.max(maxX, px);
                maxY = Math.max(maxY, py);
              }
            }
          return {
            role: node.closest(".yut-entry-actor").dataset.role,
            frame: node.dataset.frame,
            source,
            minX,
            minY,
            maxX,
            maxY,
            transparent: transparent / (w * h),
          };
        });
      });
    for (const source of sourceBounds) {
      assert.ok(
        source.transparent > 0.1,
        "Character cutouts retain actual alpha: " + JSON.stringify(source),
      );
      assert.ok(
        source.minX > 0 &&
          source.minY > 0 &&
          source.maxX < source.source[2] - 1 &&
          source.maxY < source.source[3] - 1,
        "Source viewport includes complete pose with a transparent border: " +
          JSON.stringify(source),
      );
    }
    assert.ok(
      await scene.locator(".yut-entry-actor-frame").evaluateAll((nodes) =>
        nodes.every((node) => {
          const image = node.querySelector("image"),
            clip = image.getAttribute("clip-path"),
            rect = node.querySelector("clipPath rect"),
            view = node.viewBox.baseVal;
          return (
            clip === `url(#${rect.parentElement.id})` &&
            ["x", "y", "width", "height"].every(
              (key) => Number(rect.getAttribute(key)) === view[key],
            )
          );
        }),
      ),
      "Each source image is clipped to its own intact pose, including nested-SVG letterboxing",
    );
    const bounds = await scene.boundingBox(),
      clip = { x: bounds.x + 10, y: bounds.y + 10, width: 35, height: 20 };
    const snapshot = async (progress) => {
      await scene.evaluate(
        (node, progress) =>
          node.getAnimations({ subtree: true }).forEach((animation) => {
            const timing = animation.effect.getTiming();
            animation.currentTime =
              Number(timing.duration) * (1 + progress) + timing.delay;
          }),
        progress,
      );
      return {
        background: Buffer.from(await page.screenshot({ clip })).toString(
          "base64",
        ),
        whole: Buffer.from(await scene.screenshot()).toString("base64"),
      };
    };
    const first = await snapshot(0.05),
      second = await snapshot(0.62);
    assert.equal(
      first.background,
      second.background,
      "Roof/background pixels remain identical while independent character poses change",
    );
    assert.notEqual(
      first.whole,
      second.whole,
      "Character pose change visibly alters the scene",
    );
    const toggle = page.locator(".yut-entry-motion-toggle");
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    await toggle.press("Enter");
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    await assertEntryAnimationState(scene, "paused");
    await hidePage(page, true);
    await hidePage(page, false);
    await assertEntryAnimationState(scene, "paused");
    await toggle.press("Enter");
    await assertEntryAnimationState(scene, "running");
    await hidePage(page, true);
    await assertEntryAnimationState(scene, "paused");
    await hidePage(page, false);
    await assertEntryAnimationState(scene, "running");
    await scene.evaluate(
      (node) => (node.style.transform = "translateX(-10000px)"),
    );
    await page.waitForFunction(
      () =>
        document.querySelector(".yut-entry-scene")?.dataset.sceneVisible ===
        "false",
    );
    await assertEntryAnimationState(scene, "paused");
    await scene.evaluate((node) => (node.style.transform = ""));
    await page.waitForFunction(
      () =>
        document.querySelector(".yut-entry-scene")?.dataset.sceneVisible ===
        "true",
    );
    await assertEntryAnimationState(scene, "running");
    assert.equal(
      page.qaAssetRequests.filter((url) =>
        /entry-(?:background|characters|sticks)\.webp/.test(url),
      ).length,
      before.length,
    );
    assert.equal(await page.locator(".yut-entry-window > span").count(), 3);
    assert.equal(
      await page
        .locator(".yut-entry-window")
        .evaluate((node) => getComputedStyle(node).pointerEvents),
      "none",
    );
    for (const control of [
      toggle,
      page.getByRole("button", { name: "혼자서 시작", exact: true }),
      page.getByRole("button", { name: "게임 규칙 보기", exact: true }),
    ]) {
      assert.ok(
        await control.evaluate((node) => {
          const box = node.getBoundingClientRect(),
            hit = document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            );
          return (
            box.width >= 44 &&
            box.height >= 44 &&
            (hit === node || node.contains(hit))
          );
        }),
        "Entry layers never obscure menu or motion controls",
      );
    }
    await toggle.click();
    await page.screenshot({
      path: path.join(evidence, "layered-" + label + ".png"),
    });
    const quota = page.locator(".yut-private-quota");
    await quota.scrollIntoViewIfNeeded();
    const menuReachability = await quota.evaluate((node) => {
      const menu = node.closest(".yut-entry-menu"),
        box = node.getBoundingClientRect(),
        frame = menu.getBoundingClientRect();
      return {
        overflow: getComputedStyle(menu).overflowY,
        scrollTop: menu.scrollTop,
        quota: box.toJSON(),
        menu: frame.toJSON(),
        visible: box.top >= frame.top && box.bottom <= frame.bottom,
      };
    });
    assert.ok(
      menuReachability.visible,
      "Private-room quota remains reachable by scrolling within the menu",
    );
    report.paths["layered-" + label] = {
      frames,
      sourceBounds,
      layers,
      backgroundPixelEqual: true,
      requests: before.length,
      stickFlight,
      menuReachability,
    };
    await page.close();
  }
  const portrait = await open("scenario=entry", "reduce", 390, 844);
  await portrait.locator(".yut-orientation-gate").waitFor();
  assert.equal(await portrait.locator(".yut-entry-motion-toggle").count(), 0);
  await portrait.screenshot({
    path: path.join(evidence, "layered-portrait.png"),
  });
  await portrait.close();
  report.checks.push(
    "Fixed-background pixel identity, independent intact actor frames/alpha, staggered normal/reduced timing, pause/resume, cached layers, safe menu/window stacking and save-data still passed",
  );
  report.checks.push(
    "Four distinct stick flights preserve bitmap proportions and rotate about their own centers under normal/reduced motion; desktop/844 landscape/768 tablet controls stay clear, with three entry layer requests and zero repeat downloads",
  );
}
async function verifyEntryStickFlight(scene, label, reduced) {
  const page = scene.page();
  const sourceBounds = await scene
    .locator(".yut-entry-stick > svg")
    .evaluateAll(async (nodes) => {
      const image = new Image();
      image.src = nodes[0].querySelector("image").href.baseVal;
      await image.decode();
      const canvas = document.createElement("canvas"),
        context = canvas.getContext("2d", { willReadFrequently: true });
      return nodes.map((node, index) => {
        const view = node.viewBox.baseVal,
          [x, y, width, height] = [view.x, view.y, view.width, view.height],
          rendered = node.querySelector("image"),
          clip = node.querySelector("clipPath rect");
        canvas.width = width;
        canvas.height = height;
        context.clearRect(0, 0, width, height);
        context.drawImage(image, x, y, width, height, 0, 0, width, height);
        const pixels = context.getImageData(0, 0, width, height).data;
        let minX = width,
          minY = height,
          maxX = -1,
          maxY = -1,
          boundaryPixels = 0;
        for (let py = 0; py < height; py++)
          for (let px = 0; px < width; px++) {
            if (pixels[(py * width + px) * 4 + 3] <= 32) continue;
            minX = Math.min(minX, px);
            minY = Math.min(minY, py);
            maxX = Math.max(maxX, px);
            maxY = Math.max(maxY, py);
            if (px === 0 || py === 0 || px === width - 1 || py === height - 1)
              boundaryPixels++;
          }
        return {
          index,
          source: [x, y, width, height],
          minX,
          minY,
          maxX,
          maxY,
          boundaryPixels,
          clipMatches:
            !!clip &&
            rendered.getAttribute("clip-path") ===
              `url(#${clip.parentElement.id})` &&
            ["x", "y", "width", "height"].every(
              (key) => Number(clip.getAttribute(key)) === view[key],
            ),
        };
      });
    });
  for (const source of sourceBounds) {
    assert.ok(
      source.minX >= 12 &&
        source.minY >= 12 &&
        source.maxX < source.source[2] - 12 &&
        source.maxY < source.source[3] - 12,
      `${label}: each full wooden stick has at least twelve source pixels of transparent padding ${JSON.stringify(source)}`,
    );
    assert.equal(source.boundaryPixels, 0);
    assert.ok(
      source.clipMatches,
      `${label}: stick ${source.index + 1} is clipped to its complete source rectangle`,
    );
  }
  const live = await scene.locator(".yut-entry-stick").evaluateAll((nodes) =>
    nodes.map((node) => {
      const animation = node.getAnimations()[0],
        timing = animation?.effect.getTiming();
      return {
        duration: timing?.duration,
        delay: timing?.delay,
        playState: animation?.playState,
        time: animation?.currentTime,
        transform: getComputedStyle(node).transform,
      };
    }),
  );
  assert.equal(live.length, 4);
  assert.equal(new Set(live.map((stick) => stick.duration)).size, 4);
  assert.equal(new Set(live.map((stick) => stick.delay)).size, 4);
  assert.ok(live.every((stick) => stick.playState === "running"));
  const normalPeriods = [3200, 3600, 2900, 4000];
  live.forEach((stick, index) =>
    assert.ok(
      Math.abs(
        stick.duration -
          normalPeriods[index] * (reduced === "reduce" ? 1.3 : 1),
      ) < 1e-6,
      `${label}: each stick retains its distinct flight period`,
    ),
  );
  await page.waitForFunction(
    (before) =>
      Array.from(document.querySelectorAll(".yut-entry-stick")).every(
        (node, index) =>
          node.getAnimations()[0].currentTime > before[index] + 150,
      ),
    live.map((stick) => stick.time),
  );
  const advanced = await scene
    .locator(".yut-entry-stick")
    .evaluateAll((nodes) =>
      nodes.map((node) => ({
        transform: getComputedStyle(node).transform,
        time: node.getAnimations()[0]?.currentTime,
        state: node.getAnimations()[0]?.playState,
      })),
    );
  assert.ok(
    advanced.every((stick, index) => stick.transform !== live[index].transform),
    `${label}: all four sticks visibly progress under the OS motion preference ${JSON.stringify({ live, advanced })}`,
  );
  await scene.evaluate(async (node) => {
    const animations = node.getAnimations({ subtree: true });
    node.qaAnimationRestore = animations.map((animation) => ({
      animation,
      time: animation.currentTime,
      rate: animation.playbackRate,
    }));
    animations.forEach((animation) => (animation.playbackRate = 0));
    node.querySelectorAll(".yut-entry-actor-frame").forEach((frame) =>
      frame.getAnimations().forEach((animation) => {
        const timing = animation.effect.getTiming();
        animation.currentTime = Number(timing.duration) * 1.05 + timing.delay;
      }),
    );
  });
  const samples = [];
  for (const progress of [0, 0.28, 0.56, 0.8]) {
    const sticks = await scene.evaluate((node, progress) => {
      const stage = node.querySelector(".yut-entry-stage"),
        rootMatrix = stage.getScreenCTM();
      return Array.from(node.querySelectorAll(".yut-entry-stick")).map(
        (stick) => {
          const animation = stick.getAnimations()[0],
            timing = animation.effect.getTiming();
          animation.currentTime =
            Number(timing.duration) * (1 + progress) + timing.delay;
          const style = getComputedStyle(stick),
            matrix = new DOMMatrixReadOnly(style.transform),
            svg = stick.querySelector("svg"),
            view = svg.viewBox.baseVal;
          const sourceCenter = new DOMPoint(
              view.x + view.width / 2,
              view.y + view.height / 2,
            ),
            screenCenter = sourceCenter.matrixTransform(svg.getScreenCTM());
          return {
            matrix: Array.from([
              matrix.a,
              matrix.b,
              matrix.c,
              matrix.d,
              matrix.e,
              matrix.f,
            ]),
            angle: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI,
            origin: style.transformOrigin,
            sourceCenter: { x: sourceCenter.x, y: sourceCenter.y },
            center: { x: screenCenter.x, y: screenCenter.y },
            stageCenter: {
              x: sourceCenter.matrixTransform(svg.getCTM()).x,
              y: sourceCenter.matrixTransform(svg.getCTM()).y,
            },
            scale: Math.hypot(rootMatrix.a, rootMatrix.b),
            box: svg.getBoundingClientRect().toJSON(),
          };
        },
      );
    }, progress);
    samples.push({ progress, sticks });
    if (progress === 0 || progress === 0.56)
      await page.screenshot({
        path: path.join(
          evidence,
          `flight-${label}-${progress === 0 ? "rest" : "peak"}.png`,
        ),
      });
  }
  const flight = samples[0].sticks.map((start, index) => {
    const peak = samples[2].sticks[index],
      motion = reduced === "reduce" ? 0.45 : 1,
      expectedX = [28, -32, 42, -22][index] * motion,
      expectedY = [-84, -68, -58, -74][index] * motion,
      expectedTilt = [22, -20, -14, 26][index] * motion,
      dx = (peak.center.x - start.center.x) / start.scale,
      dy = (peak.center.y - start.center.y) / start.scale;
    assert.ok(
      Math.abs(dx - expectedX) < 0.1 && Math.abs(dy - expectedY) < 0.1,
      `${label}: stick ${index + 1} translates around its own source center (${dx},${dy})`,
    );
    assert.ok(
      Math.abs(peak.angle - expectedTilt) < 0.05,
      `${label}: stick ${index + 1} rotates visibly without bitmap deformation`,
    );
    assert.ok(
      Math.hypot(
        peak.center.x - start.center.x,
        peak.center.y - start.center.y,
      ) > 5,
      `${label}: stick ${index + 1} flight remains perceptible on screen`,
    );
    assert.ok(
      Math.abs(peak.matrix[0] ** 2 + peak.matrix[1] ** 2 - 1) < 0.001,
      `${label}: rotation preserves the bitmap aspect ratio`,
    );
    return {
      index,
      dx,
      dy,
      angle: peak.angle,
      screenTravel: Math.hypot(
        peak.center.x - start.center.x,
        peak.center.y - start.center.y,
      ),
      duration: live[index].duration,
      delay: live[index].delay,
    };
  });
  await scene.evaluate((node) => {
    node.qaAnimationRestore.forEach(({ animation, time, rate }) => {
      animation.currentTime = time;
      animation.playbackRate = rate;
    });
    delete node.qaAnimationRestore;
  });
  return { sourceBounds, live, samples, measured: flight };
}
async function assertEntryAnimationState(scene, state) {
  await scene.page().waitForFunction((state) => {
    const node = document.querySelector(".yut-entry-scene"),
      animations = node?.getAnimations({ subtree: true }) || [];
    return (
      animations.length === 16 &&
      animations.every((animation) => animation.playState === state)
    );
  }, state);
  await scene.evaluate((node) =>
    Promise.all(
      node.getAnimations({ subtree: true }).map((animation) => animation.ready),
    ),
  );
  if (state === "paused") {
    const read = () =>
      scene.evaluate((node) =>
        node
          .getAnimations({ subtree: true })
          .map((animation) => animation.currentTime),
      );
    const before = await read();
    await scene.page().waitForTimeout(100);
    assert.deepEqual(await read(), before);
  }
}
async function verifyIdleOffsets(reducedMotion = "no-preference") {
  for (const scenario of ["waiting-four", "two-home"]) {
    const page = await open("scenario=" + scenario, reducedMotion);
    const sprites = page.locator(
      scenario === "waiting-four"
        ? ".yut-seat .yut-frame-sprite"
        : '.yut-board-piece[aria-label^="검증 학생"] .yut-frame-sprite',
    );
    const read = () =>
      sprites.evaluateAll((nodes) =>
        nodes.map((node) => ({
          duration: getComputedStyle(node)
            .getPropertyValue("--idle-duration")
            .trim(),
          delay: getComputedStyle(node).getPropertyValue("--idle-delay").trim(),
          transform: getComputedStyle(node).transform,
          states: Array.from(node.querySelectorAll(".yut-drawn-frame")).map(
            (frame) => getComputedStyle(frame).animationPlayState,
          ),
        })),
      );
    await sprites.first().waitFor();
    const initial = await read();
    assert.ok(initial.length >= 2);
    assert.ok(
      new Set(initial.map((item) => item.duration + "/" + item.delay)).size >=
        2,
      "Different characters/pieces use distinct stable idle timing",
    );
    assert.ok(initial.every((item) => item.transform === "none"));
    if (scenario === "two-home") {
      const transitions = await sprites.evaluateAll((nodes) =>
        nodes.map((node) => {
          const frames = Array.from(node.querySelectorAll(".yut-drawn-frame")),
            animations = frames.flatMap((frame) => frame.getAnimations()),
            previous = animations.map((animation) => ({
              time: animation.currentTime,
              state: animation.playState,
            }));
          animations.forEach((animation) => animation.pause());
          const samples = Array.from({ length: 101 }, (_, index) => {
            animations.forEach(
              (animation) => (animation.currentTime = index * 20),
            );
            return frames.findIndex(
              (frame) => Number(getComputedStyle(frame).opacity) === 1,
            );
          });
          animations.forEach((animation, index) => {
            animation.currentTime = previous[index].time;
            if (previous[index].state === "running") animation.play();
          });
          return {
            firstChangeMs:
              samples.findIndex((frame) => frame !== samples[0]) * 20,
            samples,
          };
        }),
      );
      report.paths.idlePieceTransitions = transitions;
      assert.notEqual(
        transitions[0].firstChangeMs,
        transitions[1].firstChangeMs,
        "Same-role pieces change idle poses at separate times",
      );
      assert.ok(
        transitions[0].samples.filter(
          (frame, index) => frame !== transitions[1].samples[index],
        ).length >
          transitions[0].samples.length / 2,
        "Same-role pieces show different poses for most of the sampled loop",
      );
    }
    await page.evaluate(() => window.qa.repeat());
    await page.waitForTimeout(80);
    assert.deepEqual(
      await read(),
      initial,
      "Snapshot refresh does not reset per-character idle offsets",
    );
    await hidePage(page, true);
    await page.waitForFunction(
      () =>
        document.querySelector(".yut-game")?.dataset.motionPaused === "true",
    );
    assert.ok(
      (await read()).every((item) =>
        item.states.every((state) => state === "paused"),
      ),
    );
    report.paths["idle-" + scenario] = initial;
    await page.close();
  }
  report.checks.push(
    "Idle whole-frame durations/offsets differ by character and same-role piece, remain stable across snapshots, and pause while hidden",
  );
}
async function verifyExplicitPieceControls() {
  for (const [width, height] of [
    [768, 600],
    [844, 390],
    [1280, 800],
  ]) {
    const page = await open(
      "scenario=two-home",
      "no-preference",
      width,
      height,
    );
    const choices = page.getByRole("group", {
      name: "이동할 말 선택",
      exact: true,
    });
    await choices.waitFor();
    const first = choices.getByRole("button", {
        name: "1번 말 출발",
        exact: true,
      }),
      second = choices.getByRole("button", {
        name: "2번 말 출발",
        exact: true,
      });
    assert.equal(await first.getAttribute("aria-pressed"), "true");
    await page.locator(".yut-isometric-destination").first().click();
    await second.press("Enter");
    assert.equal(await second.getAttribute("aria-pressed"), "true");
    assert.equal(await first.getAttribute("aria-pressed"), "false");
    assert.equal(
      await page.locator(".yut-isometric-destination.is-previewed").count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "결정", exact: true }).isEnabled(),
      false,
    );
    await verifyRuleControl(page, "piece-controls-" + width);
    await verifyPlayerLabels(page, "piece-" + width);
    const bounds = await choices.boundingBox(),
      frame = await page.locator(".weplay-game-frame").boundingBox();
    assert.ok(
      bounds.x >= frame.x &&
        bounds.x + bounds.width <= frame.x + frame.width &&
        bounds.y >= frame.y &&
        bounds.y + bounds.height <= frame.y + frame.height,
      "Explicit piece choices fit the game frame",
    );
    await page.screenshot({
      path: path.join(evidence, "piece-choices-" + width + ".png"),
    });
    await page.locator(".yut-isometric-destination").first().press("Enter");
    assert.ok(
      await page
        .locator(".yut-piece-choices button,.yut-move-confirm button")
        .evaluateAll((nodes) =>
          nodes.every((node) => {
            const box = node.getBoundingClientRect(),
              hit = document.elementFromPoint(
                box.x + box.width / 2,
                box.y + box.height / 2,
              );
            return hit === node || node.contains(hit);
          }),
        ),
      "Floating controls do not cover piece selection or confirm",
    );
    await page
      .getByRole("button", { name: "결정", exact: true })
      .press("Enter");
    await page.waitForFunction(
      () => window.qa.room.players[0].pieces[1].node === "o2",
    );
    assert.equal(
      await page.evaluate(() => window.qa.room.players[0].pieces[0].node),
      "home",
    );
    assert.deepEqual(
      await page.evaluate(() =>
        window.qa.calls
          .filter((call) => call.action === "move")
          .map((call) => call.pieceId),
      ),
      ["2"],
    );
    report.paths["explicit-pieces-" + width] = { bounds, frame };
    await page.close();
  }
  report.checks.push(
    "Explicit 1/2 piece buttons expose selection to keyboard users, clear stale destinations, fit mobile/desktop, and send only the confirmed second-piece move",
  );
}
async function verifyBonusReveal(reducedMotion = "no-preference") {
  for (const value of [1, 4, 5]) {
    const page = await open("scenario=waiting", reducedMotion, 844, 390);
    await page
      .getByRole("button", { name: "게임 시작", exact: true })
      .click();
    await page.evaluate((value) => (window.qa.throwValue = value), value);
    const toss = page.getByRole("button", { name: "윷 던지기", exact: true });
    await toss.waitFor();
    await page.waitForFunction(
      () => !document.querySelector('[aria-label="윷 던지기"]').disabled,
    );
    await toss.press("Space");
    const reveal = page.locator(
      '.yut-landing-result[data-result="' + value + '"]',
    );
    await reveal.waitFor();
    await page.waitForTimeout(400);
    const styles = await reveal.evaluate((node) => {
      const strong = node.querySelector("strong"),
        style = getComputedStyle(strong);
      return {
        bonus: node.classList.contains("is-bonus"),
        fontSize: parseFloat(style.fontSize),
        weight: style.fontWeight,
        color: style.color,
        shadow: style.textShadow,
        text: node.textContent,
        box: node.getBoundingClientRect().toJSON(),
      };
    });
    assert.equal(styles.bonus, value >= 4);
    if (value >= 4) assert.match(styles.text, /한 번 더/);
    assert.ok(
      styles.box.x >= 0 &&
        styles.box.right <= 844 &&
        styles.box.y >= 0 &&
        styles.box.bottom <= 390,
      "Throw reveal fits the landscape frame",
    );
    await page.screenshot({
      path: path.join(evidence, "result-" + value + ".png"),
    });
    report.paths["result-" + value] = styles;
    await page.close();
  }
  assert.ok(
    report.paths["result-4"].color !== report.paths["result-1"].color &&
      report.paths["result-5"].shadow !== report.paths["result-1"].shadow,
    "Yut/Mo use distinct gold result type and emphasis from ordinary throws",
  );
  report.checks.push(
    "Real throw reveal distinguishes normal results from gold Yut/Mo bonus announcements without leaving the mobile frame",
  );
}
async function verifyTwoChoices(reducedMotion = "no-preference") {
  for (const carry of [false, true]) {
    const page = await open(
      "scenario=two-choice",
      reducedMotion,
      carry ? 1280 : 844,
      carry ? 800 : 390,
    );
    let dialog = await openStackDialog(page);
    if (!carry) {
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      assert.equal(
        await page.evaluate(
          () => window.qa.calls.filter((call) => call.action === "move").length,
        ),
        0,
      );
      dialog = await openStackDialog(page);
      await dialog
        .getByRole("button", { name: "이동 선택으로 돌아가기", exact: true })
        .click();
      await dialog.waitFor({ state: "detached" });
      assert.equal(
        await page.evaluate(
          () => window.qa.calls.filter((call) => call.action === "move").length,
        ),
        0,
      );
      dialog = await openStackDialog(page);
    }
    assert.equal(
      await dialog
        .getByRole("button", { name: "결정", exact: true })
        .isEnabled(),
      false,
      "Card selection is required before committing",
    );
    const pictures = await dialog
      .locator(".yut-stack-option-picture")
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const box = node.getBoundingClientRect();
          return { width: box.width, height: box.height };
        }),
      );
    assert.equal(pictures.length, 2);
    assert.ok(
      pictures.every((box) => Math.abs(box.width - box.height) < 1),
      "Stack drawings retain square cells",
    );
    await page.screenshot({
      path: path.join(
        evidence,
        carry ? "stack-choice-desktop.png" : "stack-choice-landscape.png",
      ),
    });
    await dialog
      .getByRole("button", {
        name: carry ? "업고 가기" : "따로 가기",
        exact: true,
      })
      .press("Enter");
    await page.evaluate(() => {
      window.qa.delay = 800;
      window.qa.boardingTiming = {};
      let visible = false;
      new MutationObserver(() => {
        const active = Boolean(document.querySelector('.yut-pawn-art[data-boarding="true"]'));
        if (active && !visible) window.qa.boardingTiming.startedAt = performance.now();
        if (!active && visible) window.qa.boardingTiming.endedAt = performance.now();
        visible = active;
      }).observe(document.getElementById("root"), { childList: true, attributes: true, subtree: true });
    });
    await dialog
      .getByRole("button", { name: "결정", exact: true })
      .press("Enter");
    await page.locator(".weplay-game-loading").waitFor();
    assert.equal(
      await page.locator(".yut-game-content").evaluate((node) => node.inert),
      true,
    );
    assert.ok(
      await dialog
        .locator("button")
        .evaluateAll((nodes) =>
          nodes.every((node) => node.disabled || node.closest("[inert]")),
        ),
    );
    assert.equal(
      await page.evaluate(() => window.qa.room.players[0].pieces[0].node),
      "o1",
      "Server wait never moves or merges pieces optimistically",
    );
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => window.qa.room.players[0].pieces[0].node === "o3",
    );
    await dialog.waitFor({ state: "detached" });
    if (carry) {
      await page
        .locator('.yut-pawn-art[data-boarding="true"]')
        .waitFor({ state: "attached" });
      const boarding = await page.evaluate(() => ({
        at: window.qa.boardingTiming.startedAt,
        number: document.querySelector(".is-moving .yut-pawn-number")
          ?.textContent,
        phaseStart: window.qa.room.phaseStartsAtMs,
        deadline: window.qa.room.turnDeadlineMs,
        moveAt: window.qa.room.lastEvent.atMs,
      }));
      assert.equal(boarding.number, "1·2");
      assert.equal(boarding.phaseStart - boarding.moveAt, 2100);
      assert.equal(boarding.deadline - boarding.phaseStart, 5000);
      assert.equal(
        await page.locator(".yut-turn-gauge").count(),
        0,
        "Boarding never consumes a visible next-turn gauge",
      );
      await page
        .locator('.yut-pawn-art[data-boarding="true"]')
        .waitFor({ state: "detached" });
      const boardingEnd = await page.evaluate(() => window.qa.boardingTiming.endedAt);
      assert.ok(
        boardingEnd - boarding.at >= 600,
        "New group keeps the boarding scene for about 700ms",
      );
      report.paths["boarding-timing"] = { ...boarding, endedAt: boardingEnd };
    }
    await page.locator(".is-moving").waitFor({ state: "detached" });
    const result = await page.evaluate(() => ({
      pieces: window.qa.room.players[0].pieces,
      calls: window.qa.calls.filter((call) => call.action === "move"),
    }));
    assert.equal(
      result.calls.length,
      1,
      "Pending keyboard input never duplicates a move",
    );
    assert.equal(result.calls[0].pieceId, "1");
    assert.equal(result.calls[0].stack, carry);
    if (carry) {
      assert.ok(
        result.pieces[0].stackId &&
          result.pieces[0].stackId === result.pieces[1].stackId,
      );
      assert.equal(
        await page
          .locator(
            '.yut-board-piece[aria-label^="검증 학생"][data-piece-ids="1,2"]',
          )
          .count(),
        1,
      );
    } else {
      assert.ok(result.pieces.every((piece) => !piece.stackId));
      const sameTile = page.locator(
        '.yut-board-piece[aria-label^="검증 학생"]',
      );
      assert.equal(await sameTile.count(), 2);
      const boxes = await sameTile.evaluateAll((nodes) =>
        nodes.map((node) => {
          const rect = node.getBoundingClientRect();
          return { x: rect.x, width: rect.width };
        }),
      );
      assert.ok(
        Math.abs(boxes[0].x - boxes[1].x) >= 30,
        "Independent pieces on one tile stay visibly separated",
      );
      await page.evaluate(() => {
        window.qa.delay = 0;
        window.qa.preparePiece("1", null, 1);
      });
      await page
        .getByRole("progressbar", { name: "말 이동 남은 시간", exact: true })
        .waitFor();
      await page
        .locator(
          '.yut-board-piece[aria-label^="검증 학생"][data-piece-ids="1"]',
        )
        .click();
      await page.locator(".yut-isometric-destination").first().click();
      await page.getByRole("button", { name: "결정", exact: true }).click();
      await page.waitForFunction(
        () => window.qa.room.players[0].pieces[0].node === "o4",
      );
      assert.equal(
        await page.evaluate(() => window.qa.room.players[0].pieces[1].node),
        "o3",
        "Separate choice preserves independent movement next turn",
      );
    }
    report.paths[carry ? "carry-choice" : "separate-choice"] = {
      result,
      pictures,
    };
    await page.close();
  }
  report.checks.push(
    "Stack dialog supports reversible Escape/back and keyboard choice; pending input locks while one authoritative move keeps pieces independent or forms their explicit group",
  );
}
async function verifyTwoPieces() {
  if (process.env.YUT_TWO_QA_PHASE === "finish") {
    await verifyTwoGroupAndFinish();
    return;
  }
  if (process.env.YUT_TWO_QA_PHASE === "viewports") {
    await verifyTwoViewports();
    return;
  }
  if (process.env.YUT_TWO_QA_PHASE === "selection") {
    await verifySelectedPiece();
    return;
  }
  if (!process.env.YUT_TWO_QA_PHASE) await verifySelectedPiece();
  if (process.env.YUT_TWO_QA_PHASE !== "choices") await verifyTwoViewports();
  await verifyTwoChoices();
  if (process.env.YUT_TWO_QA_PHASE !== "choices")
    await verifyTwoGroupAndFinish();
}
async function verifySelectedPiece() {
  const page = await open("scenario=two-home", "no-preference", 844, 390);
  await page
    .getByRole("progressbar", { name: "말 이동 남은 시간", exact: true })
    .waitFor();
  await page.locator(".yut-isometric-destination").first().click();
  assert.equal(
    await page.locator(".yut-isometric-destination.is-previewed").count(),
    1,
  );
  await page
    .locator('.yut-board-piece[aria-label^="검증 학생"][data-piece-ids="2"]')
    .click();
  assert.equal(
    await page.locator(".yut-isometric-destination.is-previewed").count(),
    0,
    "Changing the selected piece clears the previous destination",
  );
  assert.equal(
    await page.getByRole("button", { name: "결정", exact: true }).isEnabled(),
    false,
  );
  assert.equal(
    await page.evaluate(
      () => window.qa.calls.filter((call) => call.action === "move").length,
    ),
    0,
  );
  await page.locator(".yut-isometric-destination").first().click();
  const movingPawn = page.locator(
    '.yut-board-piece[aria-label^="검증 학생"][data-piece-ids="2"]',
  );
  const beforeMotion = await movingPawn.boundingBox();
  await page.getByRole("button", { name: "결정", exact: true }).click();
  await page.locator('.is-moving[data-piece-ids="2"]').waitFor();
  const originMotion = await movingPawn.evaluate((node) => {
    const animation = node.getAnimations()[0],
      time = animation.currentTime;
    animation.pause();
    animation.currentTime = 0;
    const result = {
      box: node.getBoundingClientRect().toJSON(),
      frame: animation.effect.getKeyframes()[0],
    };
    animation.currentTime = time;
    animation.play();
    return result;
  });
  assert.ok(
    Math.abs(originMotion.box.x - beforeMotion.x) < 1 &&
      Math.abs(originMotion.box.y - beforeMotion.y) < 1,
    "A home piece starts its first hop from its actual mobile waiting position",
  );
  await page.waitForFunction(
    () => window.qa.room.players[0].pieces[1].node === "o2",
  );
  const result = await page.evaluate(() => ({
    pieces: window.qa.room.players[0].pieces,
    calls: window.qa.calls.filter((call) => call.action === "move"),
  }));
  assert.equal(result.pieces[0].node, "home");
  assert.deepEqual(
    result.calls.map((call) => call.pieceId),
    ["2"],
  );
  report.paths["selected-piece-switch"] = {
    ...result,
    beforeMotion,
    originMotion,
  };
  report.checks.push(
    "Changing from piece 1 to piece 2 clears the old destination, disables commit, and sends only a newly selected piece 2 move",
  );
  await page.close();
}
async function verifyFinishSelection() {
  const moveCalls = (page) =>
    page.evaluate(() => window.qa.calls.filter((call) => call.action === "move"));
  const ownPiece = (page, pieceId) =>
    page.locator(
      `.yut-board-piece[aria-label^="검증 학생"][data-piece-ids="${pieceId}"]`,
    );
  for (const [scenario, portal, width, height, pieces] of [
    ["arrival-exact", "student", 844, 390, ["finish", "home"]],
    ["arrival-overshoot", "teacher", 1024, 768, ["finish", "home"]],
    ["arrival-diagonal", "student", 1280, 800, ["finish", "home"]],
    ["arrival-center", "student", 844, 390, ["finish", "home"]],
    ["arrival-second", "student", 844, 390, ["finish", "finish"]],
    ["arrival-second-home", "teacher", 844, 390, ["home", "finish"]],
    ["arrival-stack", "teacher", 1024, 768, ["finish", "finish"]],
  ]) {
    const page = await open(`scenario=${scenario}&portal=${portal}`, "no-preference", width, height);
    await page.waitForFunction(
      (expected) => window.qa.room.players[0].pieces.every((piece, index) => piece.node === expected[index]),
      pieces,
    );
    const result = await page.evaluate(() => ({
      pieces: window.qa.room.players[0].pieces,
      status: window.qa.room.status,
      path: window.qa.room.lastEvent.move.path,
    }));
    assert.equal((await moveCalls(page)).length, 1, `${scenario}: one move without selecting a destination or confirmation`);
    assert.equal(result.status, pieces.every((node) => node === "finish") ? "finished" : "playing");
    assert.equal(result.path.at(-1), "finish");
    assert.equal(result.path.filter((node) => node === "o20").length, 1);
    if (scenario.startsWith("arrival-second")) assert.equal((await moveCalls(page))[0].pieceId, "2");
    if (scenario === "arrival-stack") assert.ok(result.pieces.every((piece) => !piece.stackId));
    report.paths[scenario] = result;
    await page.close();
  }
  report.checks.push("Exact outer arrival, overshoot and diagonal arrival auto-complete without destination/confirm; a finished first pawn selects the remaining pawn; a carried pair wins together (student/teacher, phone/tablet/desktop)");

  for (const [width, height] of [[844, 390], [568, 320], [390, 844]]) {
  const choice = await open("scenario=arrival-two", "no-preference", width, height);
  await choice.evaluate(() => { Element.prototype.requestFullscreen = undefined; });
  await choice.getByRole("button", { name: height > width ? "전체 화면으로 열기" : "게임 전체 화면", exact: true }).click();
  await choice.getByRole("progressbar", { name: "말 이동 남은 시간", exact: true }).waitFor();
  assert.equal(await choice.locator(".yut-piece-choice[aria-pressed=true]").count(), 0);
  assert.equal(await choice.locator(".yut-isometric-destination").count(), 0);
  const hintClearance = await choice.evaluate(() => {
    const node = document.querySelector(".yut-move-hint");
    if (!node) return 0;
    const hint = node.getBoundingClientRect(), gauge = document.querySelector(".yut-turn-gauge").getBoundingClientRect();
    return Math.max(0, Math.min(hint.right, gauge.right) - Math.max(hint.left, gauge.left)) * Math.max(0, Math.min(hint.bottom, gauge.bottom) - Math.max(hint.top, gauge.top));
  });
  assert.equal(hintClearance, 0, "The pawn selection hint leaves the mobile turn gauge clear");
  const controlsFit = await choice.locator(".yut-move-controls button").evaluateAll((nodes) => nodes.every((node) => {
    const box = node.getBoundingClientRect(), game = node.closest(".yut-game").getBoundingClientRect();
    return box.width >= 44 && box.height >= 44 && box.left >= game.left && box.right <= game.right && box.top >= game.top && box.bottom <= game.bottom;
  }));
  assert.ok(controlsFit, `${width}x${height}: pawn choice and confirmation touch targets fit inside the game`);
  await choice.screenshot({ path: path.join(evidence, `two-pawns-choice-${width}-${height}.png`) });
  await choice.waitForTimeout(300);
  assert.equal((await moveCalls(choice)).length, 0, "Two independent pawns outside require an explicit pawn choice");
  await ownPiece(choice, "2").click();
  assert.ok(await choice.locator(".yut-isometric-destination").count());
  assert.equal((await moveCalls(choice)).length, 0, "Choosing a non-finishing pawn still waits for its destination");
  await ownPiece(choice, "1").click();
  await choice.waitForFunction(() => window.qa.room.players[0].pieces[0].node === "finish");
  assert.deepEqual((await moveCalls(choice)).map((call) => call.pieceId), ["1"]);
  assert.equal(await choice.evaluate(() => window.qa.room.players[0].pieces[1].node), "o3");
  await choice.close();
  }
  report.checks.push("Two independent outside pawns start unselected; selecting the finishing pawn auto-completes only that pawn; selection hints clear the gauge in 320px, 390px and rotated mobile views");

  const pending = await open("scenario=arrival-delay", "no-preference", 1024, 768);
  await pending.getByRole("progressbar", { name: "말 이동 남은 시간", exact: true }).waitFor();
  await pending.evaluate(() => (window.qa.delay = 900));
  await ownPiece(pending, "1").click();
  await pending.waitForFunction(() => window.qa.calls.some((call) => call.action === "move"));
  await pending.evaluate(() => {
    window.qa.repeat(); window.qa.emote(); window.qa.bump(); window.qa.repeat();
  });
  await pending.waitForTimeout(200);
  assert.equal((await moveCalls(pending)).length, 1);
  assert.equal(await pending.evaluate(() => window.qa.room.players[0].pieces[0].node), "o19", "No optimistic finish while the authoritative command is pending");
  await pending.waitForFunction(() => window.qa.room.players[0].pieces[0].node === "finish");
  await pending.waitForTimeout(200);
  assert.equal((await moveCalls(pending)).length, 1, "Repeated renders, sync revisions and emotes never duplicate the auto-finish command");
  report.checks.push("One authoritative auto-finish command survives delayed response, repeated renders, sync revisions and emotes");
  await pending.close();

  const settling = await open("scenario=arrival-settling", "no-preference", 844, 390);
  await settling.waitForTimeout(350);
  assert.equal((await moveCalls(settling)).length, 0, "The fresh throw must land before automatic completion");
  await settling.waitForFunction(() => window.qa.room.players[0].pieces[0].node === "finish");
  assert.equal((await moveCalls(settling)).length, 1);
  await settling.close();

  const hidden = await open("scenario=arrival-exact&start-hidden=1", "no-preference", 844, 390);
  await hidden.waitForTimeout(400);
  assert.equal((await moveCalls(hidden)).length, 0, "A hidden game never automatically submits completion");
  await hidePage(hidden, false);
  await hidden.waitForFunction(() => window.qa.room.players[0].pieces[0].node === "finish");
  assert.equal((await moveCalls(hidden)).length, 1);
  await hidden.close();

  const rules = await open("scenario=arrival-dialog", "no-preference", 1024, 768);
  await rules.getByRole("button", { name: "게임 규칙 보기", exact: true }).click();
  await rules.locator("dialog[open]").waitFor();
  await rules.waitForTimeout(4000);
  assert.equal((await moveCalls(rules)).length, 0, "An open rules dialog holds automatic completion");
  await rules.keyboard.press("Escape");
  await rules.waitForFunction(() => window.qa.room.players[0].pieces[0].node === "finish");
  assert.equal((await moveCalls(rules)).length, 1);
  await rules.close();
  report.checks.push("Automatic completion waits for throw landing, visible document and closed rules dialog");
}
async function verifyTwoGroupAndFinish() {
  for (const scenario of ["two-group", "two-capture-many"]) {
    const page = await open("board=1&scenario=" + scenario);
    await page.evaluate(
      (route) => window.qa.move(route),
      scenario === "two-group" ? "outer" : "a",
    );
    await page.locator(".is-moving:not(.is-caught)").waitFor();
    assert.equal(
      await page.locator(".is-moving:not(.is-caught)").count(),
      1,
      "A carried group renders one moving pawn",
    );
    assert.equal(
      await page
        .locator(".is-moving:not(.is-caught)")
        .getAttribute("data-piece-ids"),
      "1,2",
    );
    const spriteFrames = await inspectSpriteFrames(
      page.locator(".is-moving:not(.is-caught) .yut-sprite"),
    );
    await page.waitForFunction(
      (count) => window.qa.steps.length === count,
      scenario === "two-group" ? 2 : 5,
    );
    const steps = await page.evaluate(() => window.qa.steps);
    assert.deepEqual(
      steps.map((step) => step.index),
      scenario === "two-group" ? [0, 1] : [0, 1, 2, 3, 4],
      "One landing effect per group per tile",
    );
    assert.ok(
      steps.every((step) => step.movingGroups === 1 && step.pieceIds === "1,2"),
    );
    if (scenario === "two-capture-many") {
      await page.locator(".yut-capture-reaction").waitFor();
      const event = await page.evaluate(() => window.qa.room.lastEvent.move);
      assert.equal(event.capturedPieces.length, 4);
      assert.deepEqual(event.capturedUids.sort(), ["other", "third"]);
      assert.equal(
        await page.locator(".yut-capture-portrait").count(),
        2,
        "Two caught players each get their own expression",
      );
      assert.deepEqual(
        await page
          .locator(".yut-capture-portrait")
          .evaluateAll((nodes) =>
            nodes.map((node) => node.dataset.caughtCount),
          ),
        ["2", "2"],
      );
      assert.equal(
        await page
          .locator(".yut-capture-portrait .yut-sprite--pair-caught")
          .count(),
        2,
        "A captured two-piece group uses the two-character reaction drawing",
      );
      const caughtFrames = await inspectSpriteFrames(
        page.locator(".yut-capture-portrait .yut-sprite"),
      );
      assert.match(
        await page.locator(".yut-capture-reaction").innerText(),
        /상대 학생/,
      );
      assert.match(
        await page.locator(".yut-capture-reaction").innerText(),
        /셋째 학생/,
      );
      assert.ok(
        await page.evaluate(() =>
          window.qa.room.players
            .slice(1, 3)
            .every((player) =>
              player.pieces.every(
                (piece) => piece.node === "home" && !piece.stackId,
              ),
            ),
        ),
      );
      await page.screenshot({
        path: path.join(evidence, "capture-two-players.png"),
      });
      report.paths["captured-two-players"] = { event, caughtFrames };
    }
    report.paths[scenario] = { steps, spriteFrames };
    await page.close();
  }
  report.checks.push(
    "Two carried pieces use one hop and landing cue per tile; capturing two opponents returns all four pieces and shows both caught players",
  );
  const board = await open("board=1&scenario=two-finish-first");
  await board.evaluate(() => window.qa.move("outer"));
  await board.waitForFunction(() => window.qa.steps.length === 3);
  const finish = await board.evaluate(() => ({
    steps: window.qa.steps,
    status: window.qa.room.status,
    pieces: window.qa.room.players[0].pieces,
    path: window.qa.room.lastEvent.move.path,
  }));
  assert.deepEqual(
    finish.path,
    ["o19", "o20", "finish"],
    "Overshooting finishes without extra off-board tiles",
  );
  assert.ok(
    Math.abs(finish.steps.at(-1).x - 360) < 2 &&
      Math.abs(finish.steps.at(-1).y - 455) < 2,
    "Finish animation lands on the starting tile",
  );
  assert.equal(finish.status, "playing");
  assert.deepEqual(
    finish.pieces.map((piece) => piece.node),
    ["finish", "home"],
  );
  report.paths["first-piece-finish"] = finish;
  await board.close();
  const game = await open(
    "scenario=two-finish-first",
    "no-preference",
    844,
    390,
  );
  await game.waitForFunction(
    () => window.qa.room.players[0].pieces[0].node === "finish",
  );
  await game.locator(".is-moving").waitFor({ state: "detached" });
  assert.equal(
    await game.locator(".yut-victory").count(),
    0,
    "First piece completion never ends the game",
  );
  await game.evaluate(() => window.qa.preparePiece("2", "o18", 5));
  await game.locator(".is-moving").waitFor();
  assert.equal(
    await game.locator(".yut-victory").count(),
    0,
    "Second-piece victory waits for its final landing",
  );
  await game.locator(".yut-victory").waitFor();
  assert.equal(await game.evaluate(() => window.qa.room.status), "finished");
  assert.deepEqual(
    await game.evaluate(() =>
      window.qa.calls
        .filter((call) => call.action === "move")
        .map((call) => call.pieceId),
    ),
    ["1", "2"],
  );
  assert.equal(
    await game
      .locator(
        ".yut-victory .yut-victory-cast-others,.yut-victory .yut-defeated-sprite",
      )
      .count(),
    0,
    "The central result contains only the winner",
  );
  const winnerFrames = await inspectSpriteFrames(
    game.locator(".yut-victory .yut-sprite"),
  );
  const loserFrames = await inspectSpriteFrames(
    game.locator(".yut-board-piece .yut-sprite--lose"),
  );
  const loserLocations = await game
    .locator(".yut-board-piece:has(.yut-sprite--lose)")
    .evaluateAll((nodes) =>
      nodes.map((node) => ({
        pieceIds: node.dataset.pieceIds,
        node: node.dataset.pawnNode,
      })),
    );
  assert.deepEqual(
    loserLocations,
    [
      { pieceIds: "1", node: "o5" },
      { pieceIds: "2", node: "o5" },
    ],
    "Losing pieces stay at their actual last tile with individual numbers",
  );
  report.paths["two-piece-victory"] = {
    winnerFrames,
    loserFrames,
    loserLocations,
  };
  await game.screenshot({
    path: path.join(evidence, "two-piece-victory-landscape.png"),
  });
  report.checks.push(
    "Overshooting first-piece completion lands exactly on start and remains playable; only the second completion shows the central winner, with defeated frames left on their own board tiles",
  );
  await game.close();
}
async function verifyThemedLoading(
  reducedMotion,
  fallback = false,
  width = 844,
  height = 390,
) {
  const page = await open(
      "scenario=waiting&hold-lobby" + (fallback ? "&fail-loading-art" : ""),
      reducedMotion,
      width,
      height,
    ),
    loader = page.locator(".weplay-game-loading.is-yut"),
    art = loader.locator(".weplay-game-loading__yut-art");
  await loader.waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector(".weplay-game-loading")?.dataset.motion ===
      "running",
  );
  assert.equal(
    await loader.locator(".weplay-game-loading__seal").count(),
    0,
    "Yut loading never shows the generic W seal",
  );
  assert.equal(
    await loader.locator(".weplay-game-loading__yut-stick").count(),
    4,
  );
  assert.equal(
    await page.locator(".yut-game-content").evaluate((node) => node.inert),
    true,
  );
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() =>
      Boolean(document.activeElement.closest("[inert]")),
    ),
    false,
  );
  if (fallback) {
    await page.waitForFunction(
      () =>
        document.querySelector(".weplay-game-loading__yut-art")?.dataset.art ===
        "fallback",
    );
    assert.equal(
      await loader.locator(".weplay-game-loading__yut-portrait").count(),
      0,
    );
  } else {
    assert.equal(await art.getAttribute("data-art"), "portraits");
    assert.equal(
      await loader.locator(".weplay-game-loading__yut-portrait").count(),
      4,
    );
  }
  const samples = await loader.evaluate((node) => {
    const animated = Array.from(
        node.querySelectorAll(
          ".weplay-game-loading__yut-portrait,.weplay-game-loading__yut-stick,.weplay-game-loading__dots i",
        ),
      ),
      animations = animated.flatMap((child) => child.getAnimations()),
      times = animations.map((animation) => animation.currentTime),
      samples = [0, 700, 1200].map((time) => {
        animations.forEach((animation) => (animation.currentTime = time));
        return animated.map((child) => ({
          opacity: getComputedStyle(child).opacity,
          transform: getComputedStyle(child).transform,
        }));
      });
    const timings = animations.map((animation) => animation.effect.getTiming());
    animations.forEach(
      (animation, index) => (animation.currentTime = times[index]),
    );
    return { samples, timings };
  });
  assert.equal(samples.timings.length, fallback ? 7 : 11);
  assert.ok(samples.timings.every((timing) => timing.duration === 1400));
  assert.notDeepEqual(
    samples.samples[0].map((item) => item.opacity),
    samples.samples[1].map((item) => item.opacity),
    "Theme progress remains visibly animated with global CSS",
  );
  if (reducedMotion === "reduce")
    assert.ok(
      samples.samples.every((frame) =>
        frame.every((item) => item.transform === "none"),
      ),
      "Reduced loading changes opacity without spatial movement",
    );
  await hidePage(page, true);
  await page.waitForFunction(
    () =>
      document.querySelector(".weplay-game-loading")?.dataset.motion ===
      "paused",
  );
  await loader.evaluate((node) =>
    Promise.all(
      node.getAnimations({ subtree: true }).map((animation) => animation.ready),
    ),
  );
  const read = () =>
    loader.evaluate((node) =>
      node
        .getAnimations({ subtree: true })
        .map((animation) => ({
          time: animation.currentTime,
          state: animation.playState,
        })),
    );
  const paused = await read();
  assert.ok(paused.every((item) => item.state === "paused"));
  await page.waitForTimeout(120);
  assert.deepEqual(await read(), paused);
  await hidePage(page, false);
  await loader.evaluate(
    (node) => (node.style.transform = "translateX(-10000px)"),
  );
  await page.waitForFunction(
    () =>
      document.querySelector(".weplay-game-loading")?.dataset.motion ===
      "paused",
  );
  await loader.evaluate((node) => (node.style.transform = ""));
  await page.waitForFunction(
    () =>
      document.querySelector(".weplay-game-loading")?.dataset.motion ===
      "running",
  );
  const box = await loader
    .locator(".weplay-game-loading__plaque")
    .boundingBox();
  assert.ok(
    box.x >= 0 &&
      box.y >= 0 &&
      box.x + box.width <= width &&
      box.y + box.height <= height,
    "Themed loading plaque fits viewport",
  );
  const label = reducedMotion + "-" + width + (fallback ? "-fallback" : "");
  await page.screenshot({
    path: path.join(evidence, "loading-" + label + ".png"),
  });
  await page.evaluate(() => window.qa.resolveLobby());
  await loader.waitFor({ state: "detached" });
  assert.equal(
    await page.locator(".yut-game-content").evaluate((node) => node.inert),
    false,
  );
  if (width >= height) {
    const start = page.getByRole("button", {
      name: "게임 시작",
      exact: true,
    });
    await page.evaluate(() => {
      window.qa.delay = 500;
      window.qa.fail = true;
    });
    await start.click();
    await loader.waitFor();
    await page.keyboard.press("Enter");
    assert.equal(
      await page.evaluate(() => window.qa.calls.length),
      1,
      "Busy network state prevents keyboard duplicates",
    );
    await page.getByText("검증용 연결 오류", { exact: true }).waitFor();
    assert.equal(await loader.count(), 0);
    assert.equal(
      await page.locator(".yut-game-content").evaluate((node) => node.inert),
      false,
    );
  }
  report.paths["loading-" + label] = { samples, box };
  await page.close();
}
async function verifyMotionFeedback(reducedMotion) {
  const page = await open("board=1&scenario=capture", reducedMotion, 1280, 800);
  await page.waitForTimeout(150);
  await observeCapture(page);
  await page.evaluate(() => window.qa.move("a"));
  const moving = page.locator(".is-moving:not(.is-caught)").first();
  await moving.waitFor();
  const hop = await moving.evaluate((node) =>
    node
      .getAnimations()
      .flatMap((animation) => animation.effect.getKeyframes())
      .map((frame) => String(frame.transform)),
  );
  assert.ok(
    hop.some((transform) =>
      transform.includes(
        "translateY(-" + (reducedMotion === "reduce" ? 12 : 32) + "px)",
      ),
    ),
  );
  const walking = await inspectSpriteFrames(
    moving.locator(".yut-frame-sprite"),
  );
  const reaction = page.locator(".yut-capture-reaction");
  await reaction.waitFor();
  const burst = await reaction
    .locator(".yut-capture-burst")
    .evaluate((node) => ({
      animation: getComputedStyle(node).animationName,
      duration: getComputedStyle(node).animationDuration,
    }));
  assert.notEqual(burst.animation, "none");
  const caught = await inspectSpriteFrames(
    reaction.locator(".yut-frame-sprite"),
  );
  await page.screenshot({
    path: path.join(evidence, "capture-global-" + reducedMotion + ".png"),
  });
  await reaction.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => window.qa.steps.length), 5);
  report.paths["capture-global-" + reducedMotion] = {
    hop,
    walking,
    caught,
    burst,
  };
  await page.close();
  const game = await open("scenario=finish-four", reducedMotion, 844, 390);
  await game.locator(".yut-victory").waitFor();
  const winner = await inspectSpriteFrames(
    game.locator(".yut-victory .yut-frame-sprite"),
  );
  const feedback = await game
    .locator(".yut-victory")
    .evaluate((node) => ({
      name: getComputedStyle(node).animationName,
      duration: getComputedStyle(node).animationDuration,
      petals: Array.from(node.querySelectorAll(".yut-victory-petals i")).map(
        (child) => ({
          display: getComputedStyle(child).display,
          name: getComputedStyle(child).animationName,
          duration: getComputedStyle(child).animationDuration,
        }),
      ),
    }));
  assert.notEqual(feedback.name, "none");
  assert.equal(feedback.duration, "0.6s");
  assert.ok(
    feedback.petals.length > 0 &&
      feedback.petals.every(
        (item) => item.name !== "none" && item.display !== "none",
      ),
  );
  await game.screenshot({
    path: path.join(evidence, "victory-global-" + reducedMotion + ".png"),
  });
  report.paths["victory-global-" + reducedMotion] = { winner, feedback };
  await game.close();
}
async function verifyMotionAudit() {
  const phase = process.env.YUT_MOTION_QA_PHASE;
  if (phase === "entry" || phase === "entry-final") {
    await verifyEntryArtwork();
    return;
  }
  if (phase === "entry-layout") {
    for (const [width, height] of [
      [1440, 900],
      [844, 390],
      [768, 600],
    ]) {
      const page = await open("scenario=entry", "no-preference", width, height);
      await page.waitForFunction(
        () =>
          document.querySelector(".yut-entry-scene")?.dataset.sceneReady ===
          "true",
      );
      await page.locator(".yut-entry-motion-toggle").click();
      await page.waitForTimeout(150);
      await page.screenshot({
        path: path.join(evidence, "entry-layered-" + width + ".png"),
      });
      report.paths["entry-layered-" + width] = await page
        .locator(".yut-entry-scene")
        .evaluate((node) => ({
          box: node.getBoundingClientRect().toJSON(),
          actors: Array.from(node.querySelectorAll(".yut-entry-actor")).map(
            (actor) => ({
              role: actor.dataset.role,
              box: actor.getBoundingClientRect().toJSON(),
            }),
          ),
        }));
      await page.close();
    }
    report.checks.push(
      "Layered entry layout screenshots recorded for parent visual review",
    );
    return;
  }
  for (const reduced of ["no-preference", "reduce"]) {
    if (!phase || phase === "loading") await verifyThemedLoading(reduced);
    if (!phase || phase === "feedback") await verifyMotionFeedback(reduced);
    if (!phase || phase === "play") {
      await verifyIdleOffsets(reduced);
      await verifyBonusReveal(reduced);
      await verifyTwoChoices(reduced);
    }
  }
  if (!phase || phase === "loading") {
    await verifyThemedLoading("reduce", true);
    await verifyThemedLoading("reduce", false, 390, 844);
  }
  report.checks.push(
    "Actual global CSS " +
      (phase || "loading, feedback and play") +
      " audit passed under both OS motion preferences; assertions and measured frames are recorded below",
  );
}
async function verifyMobileReadability() {
  for (const [width, height] of [[390,844],[844,390],[768,1024],[1280,800]]) {
    const page = await open('scenario=path-four&move-seconds=60', 'no-preference', width, height);
    await page.evaluate(() => { Element.prototype.requestFullscreen = undefined; });
    if (width < 1280) await page.getByRole('button', {name: height > width ? '전체 화면으로 열기' : '게임 전체 화면', exact:true}).click();
    await page.locator('.yut-match').waitFor();
    await page.getByRole('button',{name:'감정표현',exact:true}).click();
    const emoteLabels = await page.locator('.yut-emote-options button > span:last-child').evaluateAll(nodes => nodes.map(node => {
      const style = getComputedStyle(node), range = document.createRange();
      range.selectNodeContents(node);
      return {text:node.textContent, fontSize:style.fontSize, lines:range.getClientRects().length, fits:node.scrollWidth<=node.parentElement.clientWidth-10};
    }));
    assert.equal(emoteLabels.length,20);
    for (const label of emoteLabels) {
      assert.equal(label.lines,1,`${width}: ${label.text} stays on one line`);
      assert.ok(label.fits,`${width}: ${label.text} fits its emote button`);
    }
    await page.screenshot({path:path.join(evidence,`emote-labels-${width}.png`)});
    await page.getByRole('button',{name:'감정표현',exact:true}).click();
    await page.evaluate(() => window.qa.preparePiece('1','o5',3));
    const center = page.getByRole('button',{name:/가운데 발판 선택/});
    await center.waitFor();
    const centerGeometry = await center.evaluate(node => {
      const box = node.getBoundingClientRect(), hit = document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
      const overlaps = Array.from(document.querySelectorAll('.yut-turn-gauge,.yut-throw-result')).map(other => {
        const b = other.getBoundingClientRect();
        return Math.max(0,Math.min(box.right,b.right)-Math.max(box.left,b.left))*Math.max(0,Math.min(box.bottom,b.bottom)-Math.max(box.top,b.top));
      });
      return {box:box.toJSON(),hit:hit===node||node.contains(hit),overlaps};
    });
    assert.ok(centerGeometry.hit,`${width}: center destination receives physical pointer input`);
    assert.ok(centerGeometry.overlaps.every(area=>area===0),`${width}: result and gauge leave center crossing clear`);
    await center.click();
    assert.equal(await center.getAttribute('aria-pressed'),'true');
    const pads = await page.locator('.yut-route-pad,.yut-destination-pad').evaluateAll(nodes => nodes.map(node => {
      const surface = document.querySelector('.yut-isometric-surface');
      const attributes = node.tagName.toLowerCase()==='ellipse' ? ['cx','cy','rx','ry'] : ['points'];
      const matching = Array.from(surface.querySelectorAll(node.tagName)).find(candidate => attributes.every(attribute => candidate.getAttribute(attribute)===node.getAttribute(attribute)));
      const box = node.getBoundingClientRect(), matchBox = matching?.getBoundingClientRect();
      return {node:node.dataset.padNode,tag:node.tagName,match:!!matching,box:box.toJSON(),matchBox:matchBox?.toJSON(),viewBox:node.ownerSVGElement.getAttribute('viewBox'),surfaceViewBox:surface.getAttribute('viewBox'),fill:getComputedStyle(node).fill};
    }));
    assert.ok(pads.length>0);
    for (const pad of pads) {
      assert.ok(pad.match,`${width}: ${pad.node} highlight matches actual pad geometry`);
      assert.equal(pad.viewBox,pad.surfaceViewBox);
      for (const key of ['x','y','width','height']) assert.ok(Math.abs(pad.box[key]-pad.matchBox[key])<.6,`${width}: ${pad.node} painted ${key} scales with surface`);
    }
    const margins = await page.locator('.yut-hud-actions button,.yut-floating-fullscreen,.yut-action-dock button').evaluateAll(nodes => nodes.filter(node=>node.getBoundingClientRect().width>0).map(node => {
      const box = node.getBoundingClientRect();
      return {label:node.getAttribute('aria-label')||node.textContent.trim(),left:box.left,top:box.top,right:innerWidth-box.right,bottom:innerHeight-box.bottom};
    }));
    assert.ok(margins.length>=3);
    if (width < 1280) for (const control of margins) assert.ok(Math.min(control.left,control.top,control.right,control.bottom)>=15.5,`${width}: safe inset ${JSON.stringify(control)}`);
    const controlHits = await page.locator('.yut-piece-choice,.yut-floating-fullscreen,.yut-move-confirm').evaluateAll(nodes=>nodes.filter(node=>node.getBoundingClientRect().width>0).map(node=>{
      const b=node.getBoundingClientRect();
      const targets=[[.5,.5],[.15,.5],[.85,.5]].map(([x,y])=>document.elementFromPoint(b.x+b.width*x,b.y+b.height*y));
      return {label:node.getAttribute('aria-label')||node.textContent.trim(),clear:targets.every(hit=>hit===node||node.contains(hit))};
    }));
    assert.ok(controlHits.every(control=>control.clear),`${width}: toolbar controls remain unobstructed ${JSON.stringify(controlHits)}`);
    await page.screenshot({path:path.join(evidence,`readability-center-${width}.png`)});
    await page.evaluate(() => {
      const room = JSON.parse(JSON.stringify(window.qa.room));
      Object.assign(room,{phase:'throw',pendingThrow:null,turnUid:'qa',phaseStartsAtMs:Date.now()-5000,turnDeadlineMs:Date.now()+120000,lastEvent:{kind:'leave',atMs:Date.now()-5000,text:'상대 학생의 연결 상태가 변경되었습니다'}});
      room.revision++; room.syncRevision++; window.qa.emit(room);
    });
    const button = page.locator('.yut-throw-button');
    await button.waitFor();
    await page.waitForTimeout(100);
    const hiddenHelp = await page.locator('.yut-sr-only').evaluateAll(nodes=>nodes.map(node=>({box:node.getBoundingClientRect().toJSON(),clip:getComputedStyle(node).clip,clipPath:getComputedStyle(node).clipPath,overflow:getComputedStyle(node).overflow})));
    assert.ok(hiddenHelp.length>0);
    assert.ok(hiddenHelp.every(item=>item.box.width<=1&&item.box.height<=1&&item.overflow==='hidden'),`${width}: screen-reader instructions stay visually clipped`);
    const textGeometry = await page.evaluate(() => {
      const selectors=['.yut-throw-button','.yut-power-help','.yut-event'];
      return selectors.map(selector=>({selector,box:document.querySelector(selector).getBoundingClientRect().toJSON(),text:document.querySelector(selector).textContent}));
    });
    const contentBounds = await page.locator('.yut-game-content').boundingBox();
    for (const text of textGeometry) {
      assert.ok(text.box.left>=0&&text.box.top>=0&&text.box.right<=width+.5&&text.box.bottom<=height+.5,`${width}: ${text.selector} stays inside viewport ${JSON.stringify(text.box)}`);
      assert.ok(text.box.left>=contentBounds.x-.5&&text.box.top>=contentBounds.y-.5&&text.box.right<=contentBounds.x+contentBounds.width+.5&&text.box.bottom<=contentBounds.y+contentBounds.height+.5,`${width}: ${text.selector} stays inside game frame ${JSON.stringify({text:text.box,contentBounds})}`);
    }
    for(let i=0;i<textGeometry.length;i++) for(let j=i+1;j<textGeometry.length;j++) {
      const a=textGeometry[i].box,b=textGeometry[j].box;
      const area=Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
      assert.equal(area,0,`${width}: ${textGeometry[i].selector} and ${textGeometry[j].selector} do not overlap`);
    }
    await page.screenshot({path:path.join(evidence,`readability-throw-${width}.png`)});
    await button.focus(); await page.keyboard.down('Space');
    await page.waitForTimeout(80);
    await page.screenshot({path:path.join(evidence,`readability-charging-${width}.png`)});
    await page.keyboard.up('Space');
    await page.waitForFunction(()=>window.qa.calls.some(call=>call.action==='throw'));
    report.paths[`readability-${width}`]={centerGeometry,pads,margins,controlHits,hiddenHelp,textGeometry};
    await page.close();
    report.checks.push(`${width}×${height}: emote labels fit on one line, center target clickable, result/timer outside crossing, pad highlights share board geometry, hidden help clipped, throw/event rows separate and fullscreen controls inset`);
  }
}
async function verifyMobileViewport() {
  for (const reduced of ["no-preference", "reduce"]) {
    const page = await open("scenario=entry", reduced, 390, 844);
    const guide = page.locator(".yut-orientation-animation");
    await guide.waitFor();
    await page.waitForFunction(() => document.querySelector('.yut-orientation-animation')?.dataset.paused === 'false');
    const sample = time => guide.evaluate((node, time) => {
      const read = selector => {const child = node.querySelector(selector); const animation = child.getAnimations()[0]; animation.currentTime = time; const matrix = new DOMMatrixReadOnly(getComputedStyle(child).transform); return Math.atan2(matrix.b,matrix.a)*180/Math.PI;};
      return {arrow:read('.yut-orientation-arrow'),phone:read('.yut-orientation-phone')};
    }, time);
    const leading = await sample(1000), turned = await sample(2000);
    assert.ok(Math.abs(leading.arrow-90)<.1 && Math.abs(leading.phone)<.1,`${reduced}: arrow turns before phone`);
    assert.ok(Math.abs(turned.arrow-90)<.1 && Math.abs(turned.phone-90)<.1,`${reduced}: phone follows clockwise into landscape`);
    await hidePage(page,true);
    await page.waitForFunction(() => document.querySelector('.yut-orientation-animation')?.dataset.paused === 'true');
    assert.ok(await guide.evaluate(node=>node.getAnimations({subtree:true}).every(animation=>animation.playState==='paused')));
    await hidePage(page,false);
    await page.locator('.weplay-game-frame').evaluate(node=>node.style.marginTop='2000px');
    await page.waitForFunction(() => document.querySelector('.yut-orientation-animation')?.dataset.paused === 'true');
    assert.ok(await guide.evaluate(node=>node.getAnimations({subtree:true}).every(animation=>animation.playState==='paused')));
    await page.locator('.weplay-game-frame').evaluate(node=>node.style.marginTop='24px');
    await page.waitForFunction(() => document.querySelector('.yut-orientation-animation')?.dataset.paused === 'false');
    await guide.evaluate(node=>node.getAnimations({subtree:true}).forEach(animation=>animation.pause()));
    await sample(1000);
    await page.screenshot({path:path.join(evidence,`orientation-arrow-leading-${reduced}.png`)});
    await sample(2000);
    await page.screenshot({path:path.join(evidence,`orientation-turned-${reduced}.png`)});
    report.paths[`orientation-${reduced}`]={leading,turned};
    await page.close();
    report.checks.push(`${reduced}: clockwise arrow leads phone, both reach 90 degrees, and hidden/offscreen guide pauses`);
  }
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [768, 844],
  ]) {
    const page = await open("scenario=entry", "no-preference", width, height);
    await page.locator(".yut-orientation-gate").waitFor();
    const rows = await page
      .locator(".yut-orientation-gate > *")
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const box = node.getBoundingClientRect();
          return { top: box.top, bottom: box.bottom, width: box.width };
        }),
      );
    for (let index = 1; index < rows.length; index++)
      assert.ok(
        rows[index].top >= rows[index - 1].bottom + 15,
        `${width}: prompt rows do not overlap`,
      );
    assert.equal(
      await page.locator(".yut-floating-fullscreen").count(),
      0,
      "Portrait has one clear fullscreen action",
    );
    await page.screenshot({
      path: path.join(evidence, `portrait-prompt-${width}.png`),
    });
    await page.evaluate(() => {
      Element.prototype.requestFullscreen = undefined;
      const header = document.createElement("header");
      header.style.cssText =
        "position:fixed;inset:0 0 auto;height:64px;z-index:50;background:red";
      document.body.append(header);
    });
    await page
      .getByRole("button", { name: "전체 화면으로 열기", exact: true })
      .click();
    await page.locator(".yut-game--rotated-fullscreen .yut-entry").waitFor();
    const canvas = await page.locator('.yut-game-content').evaluate(node=>({width:node.offsetWidth,height:node.offsetHeight,rotation:new DOMMatrixReadOnly(getComputedStyle(node).transform).b}));
    assert.deepEqual(canvas,{width:height,height:width,rotation:1},'Portrait fullscreen uses a fixed rotated landscape canvas');
    assert.equal(await page.locator(".yut-orientation-gate").count(), 0);
    assert.equal(
      await page
        .locator(".yut-game")
        .getAttribute("data-floating-launcher-obstacle"),
      "true",
    );
    assert.equal(
      await page.evaluate(() => document.body.style.overflowY),
      "hidden",
    );
    const fullscreenBox = await page.locator(".yut-game").boundingBox();
    assert.deepEqual(
      fullscreenBox,
      { x: 0, y: 0, width, height },
      "Fullscreen fills the viewport",
    );
    assert.ok(
      await page.evaluate(() =>
        Boolean(document.elementFromPoint(20, 20).closest(".yut-game")),
      ),
      "Fullscreen stays above the portal header",
    );
    await page
      .getByRole("button", { name: "혼자서 시작", exact: true })
      .click();
    await page.getByRole("button", { name: "싱글 시작", exact: true }).click();
    await page.locator(".yut-match").waitFor();
    const throwButton = page.locator(".yut-throw-button");
    await throwButton.waitFor({ state: "visible" });
    if (height < 600) await throwButton.scrollIntoViewIfNeeded();
    const throwBox = await throwButton.boundingBox();
    assert.ok(
      throwBox.y >= 0 && throwBox.y + throwBox.height <= height,
      `${width}: main game action is reachable in portrait fullscreen`,
    );
    await page.screenshot({
      path: path.join(evidence, `portrait-fullscreen-match-${width}.png`),
    });
    const before = await page.locator(".yut-game").evaluate((node) => ({
      height: node.clientHeight,
      board: node.querySelector(".yut-board").getBoundingClientRect().width,
    }));
    await page.setViewportSize({ width, height: height - 40 });
    await page.evaluate(() => {
      window.scrollTo(0, 100);
      window.dispatchEvent(new Event("scroll"));
    });
    await page.waitForTimeout(150);
    const after = await page.locator(".yut-game").evaluate((node) => ({
      height: node.clientHeight,
      board: node.querySelector(".yut-board").getBoundingClientRect().width,
    }));
    assert.deepEqual(
      after,
      before,
      `${width}: address-bar height and scroll do not rescale fullscreen`,
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `${width}: no page horizontal overflow`,
    );
    await page
      .getByRole("button", { name: "전체 화면 나가기", exact: true })
      .click();
    await page.locator(".yut-orientation-gate").waitFor();
    assert.equal(await page.evaluate(() => document.body.style.overflowY), "");
    await page.close();
    report.checks.push(
      `${width}: portrait prompt rows, explicit iPhone fullscreen fallback, portrait single play, fixed height/scale and exit restoration`,
    );
  }
  for (const [width, height] of [
    [844, 390],
    [1280, 800],
  ]) {
    const page = await open(
      "scenario=waiting-four",
      "no-preference",
      width,
      height,
    );
    await page.evaluate(() => {
      window.qa.fullscreenRequests = 0;
      Element.prototype.requestFullscreen = async function () {
        window.qa.fullscreenRequests++;
      };
    });
    await page
      .getByRole("button", { name: "게임 시작", exact: true })
      .click();
    await page.locator(".yut-match").waitFor();
    assert.equal(
      await page.evaluate(() => window.qa.fullscreenRequests),
      0,
      "Starting a match never requests fullscreen",
    );
    const before = await page.locator(".yut-board").boundingBox();
    await page.screenshot({
      path: path.join(evidence, `landscape-match-${width}.png`),
    });
    await page.evaluate(() => {
      document.body.style.minHeight = "1600px";
      window.scrollTo(0, 240);
    });
    await page.waitForTimeout(100);
    const after = await page.locator(".yut-board").boundingBox();
    assert.equal(
      after.width,
      before.width,
      "Scrolling never changes board width",
    );
    await page.close();
    report.checks.push(
      `${width}: game start stays in frame and scrolling preserves board scale`,
    );
  }
  const tablet = await open("scenario=entry", "no-preference", 1024, 1366);
  await tablet.evaluate(()=>{Element.prototype.requestFullscreen=undefined;});
  await tablet.getByRole('button',{name:'게임 전체 화면',exact:true}).click();
  await tablet.locator('.yut-game--rotated-fullscreen').waitFor();
  assert.deepEqual(await tablet.locator('.yut-game-content').evaluate(node=>({width:node.offsetWidth,height:node.offsetHeight})),{width:1366,height:1024},'Wide portrait tablet also gets a landscape canvas');
  await tablet.getByRole('button',{name:'전체 화면 나가기',exact:true}).click();
  await tablet.close();
  report.checks.push('1024×1366 portrait tablet exposes fullscreen and rotates its logical landscape canvas');
  const native = await open("scenario=entry", "no-preference", 390, 844);
  await native
    .getByRole("button", { name: "전체 화면으로 열기", exact: true })
    .click();
  await native
    .locator(".yut-game:fullscreen.yut-game--rotated-fullscreen")
    .waitFor();
  assert.deepEqual(await native.locator('.yut-game-content').evaluate(node=>({width:node.offsetWidth,height:node.offsetHeight,rotation:new DOMMatrixReadOnly(getComputedStyle(node).transform).b})),{width:844,height:390,rotation:1},'Native fullscreen keeps its landscape inner canvas');
  await native
    .getByRole("button", { name: "전체 화면 나가기", exact: true })
    .click();
  await native.locator(".yut-orientation-gate").waitFor();
  await native.close();
  report.checks.push(
    "Native fullscreen opens in portrait without an orientation lock and exits back to the prompt",
  );
  for (const portal of ["student", "teacher"]) {
    const page = await open(
      `scenario=path-four&move-seconds=60&portal=${portal}`,
      "no-preference",
      390,
      844,
    );
    await page.evaluate(() => {
      Element.prototype.requestFullscreen = undefined;
    });
    await page
      .getByRole("button", { name: "전체 화면으로 열기", exact: true })
      .click();
    await page.locator(".yut-game--rotated-fullscreen .yut-match").waitFor();
    assert.equal(await page.locator(".yut-player").count(), 4);
    await page.locator(".yut-piece-choice").first().waitFor();
    await page.screenshot({
      path: path.join(evidence, `portrait-four-${portal}.png`),
    });
    await page
      .getByRole("button", { name: "게임 규칙 보기", exact: true })
      .click();
    await page.locator("dialog[open]").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(
      await page.locator(".yut-game--fullscreen").count(),
      1,
      "Closing game rules preserves fullscreen",
    );
    await page
      .getByRole("button", { name: "전체 화면 나가기", exact: true })
      .focus();
    await page.keyboard.press("Tab");
    assert.ok(
      await page.evaluate(() =>
        Boolean(document.activeElement.closest(".yut-game")),
      ),
      "Fallback keyboard focus stays inside the game",
    );
    await page.keyboard.press("Escape");
    await page.locator(".yut-orientation-gate").waitFor();
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent),
      "전체 화면으로 열기",
    );
    await page.close();
    report.checks.push(
      `${portal}: four-player portrait match, modal Escape, keyboard focus containment and return focus`,
    );
  }
}
async function boardGeometry(page, label) {
  const geometry = await page.evaluate(() => {
    const rectangle = selector => document.querySelector(selector)?.getBoundingClientRect().toJSON();
    const canvas = document.querySelector(".yut-game-content"), canvasBox = canvas.getBoundingClientRect();
    const rotated = !!document.querySelector(".yut-game--rotated-fullscreen");
    const local = box => rotated
      ? { x: box.top - canvasBox.top, y: canvasBox.right - box.right, width: box.height, height: box.width }
      : { x: box.left - canvasBox.left, y: box.top - canvasBox.top, width: box.width, height: box.height };
    const controls = [...document.querySelectorAll(".yut-floating-controls > button,.yut-emote-control > button,.yut-floating-fullscreen,.yut-throw-button,.yut-move-controls button")]
      .filter(node => node.getBoundingClientRect().width > 0 && getComputedStyle(node).visibility !== "hidden")
      .map(node => {
        const box = node.getBoundingClientRect(), hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return { label: node.getAttribute("aria-label") || node.textContent.trim(), box: box.toJSON(), logical: local(box), reachable: hit === node || node.contains(hit), blocked: node.disabled || !!node.closest("[inert]"), shadow: getComputedStyle(node).boxShadow };
      });
    const toolbar = rectangle(".yut-floating-controls");
    const profiles = [...document.querySelectorAll(".yut-player")].map(node => { const box = node.getBoundingClientRect(); return { text: node.textContent, box: box.toJSON(), logical: local(box) }; });
    return { board: rectangle(".yut-board"), logicalBoard: local(rectangle(".yut-board")), stage: rectangle(".yut-match-stage"), game: rectangle(".yut-game"), toolbar, logicalToolbar: local(toolbar), logicalCanvas: { width: canvas.offsetWidth, height: canvas.offsetHeight }, controls, profiles, overlay: document.querySelector(".yut-throw-overlay") ? getComputedStyle(document.querySelector(".yut-throw-overlay")).position : null, rotated, overflow: document.documentElement.scrollWidth > innerWidth + 1 };
  });
  report.paths[label] = geometry;
  return geometry;
}
const overlapArea = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
function verifyBoardGeometry(geometry, initial, label) {
  assert.equal(geometry.overflow, false, label + ": no page horizontal overflow");
  assert.ok((geometry.rotated ? geometry.board.height : geometry.board.width) >= 259.5, label + ": usable board width is at least 260px");
  for (const property of ["x", "y", "width", "height"])
    assert.ok(Math.abs(geometry.board[property] - initial.board[property]) <= .75, `${label}: board ${property} remains fixed across gameplay phases (${initial.board[property]} -> ${geometry.board[property]})`);
  const toolbar = geometry.logicalToolbar;
  assert.ok(toolbar.y >= 0 && toolbar.y <= 32, label + ": toolbar stays at the logical top edge");
  assert.ok(geometry.logicalCanvas.width - toolbar.x - toolbar.width >= 0 && geometry.logicalCanvas.width - toolbar.x - toolbar.width <= 32, label + ": toolbar stays at the logical right edge");
  for (const control of geometry.controls) {
    assert.ok(control.box.width >= 43.5 && control.box.height >= 43.5, label + ": 44px target for " + control.label);
    assert.ok(control.blocked || control.reachable, label + ": physical pointer reaches enabled " + control.label);
    for (const profile of geometry.profiles)
      assert.ok(overlapArea(control.box, profile.box) <= .5, label + ": " + control.label + " does not cover a player profile");
  }
  for (let first = 0; first < geometry.controls.length; first++)
    for (let second = first + 1; second < geometry.controls.length; second++)
      assert.ok(overlapArea(geometry.controls[first].box, geometry.controls[second].box) <= .5, `${label}: ${geometry.controls[first].label} does not overlap ${geometry.controls[second].label}`);
  for (let first = 0; first < geometry.profiles.length; first++) {
    const profile = geometry.profiles[first].logical;
    assert.ok(profile.x >= -.5 && profile.y >= -.5 && profile.x + profile.width <= geometry.logicalCanvas.width + .5 && profile.y + profile.height <= geometry.logicalCanvas.height + .5, `${label}: profile ${first + 1} stays inside the game canvas`);
    for (let second = first + 1; second < geometry.profiles.length; second++)
      assert.ok(overlapArea(geometry.profiles[first].box, geometry.profiles[second].box) <= .5, `${label}: profiles ${first + 1} and ${second + 1} do not cover each other`);
  }
}
async function verifyBoardMenu(page, label, stress = false) {
  const emote = page.getByRole("button", { name: "감정표현", exact: true });
  await emote.press("Enter");
  const menu = page.getByRole("group", { name: "감정표현 선택", exact: true });
  await menu.waitFor();
  const geometry = await menu.evaluate(node => {
    const box = node.getBoundingClientRect();
    const overlap = other => { const b = other.getBoundingClientRect(); return Math.max(0, Math.min(box.right, b.right) - Math.max(box.left, b.left)) * Math.max(0, Math.min(box.bottom, b.bottom) - Math.max(box.top, b.top)); };
    return { box: box.toJSON(), canvas: document.querySelector(".yut-game-content").getBoundingClientRect().toJSON(), profileOverlaps: [...document.querySelectorAll(".yut-player")].map(overlap), controlOverlaps: [...document.querySelectorAll(".yut-floating-controls > button,.yut-emote-control > button,.yut-floating-fullscreen")].map(overlap), targets: [...node.querySelectorAll("button")].map(button => { const rect = button.getBoundingClientRect(); return { width: rect.width, height: rect.height }; }) };
  });
  report.paths[label + "-menu"] = geometry;
  await page.screenshot({ path: path.join(evidence, label + "-menu.png") });
  assert.ok(geometry.profileOverlaps.every(area => area <= .5), label + ": opened emote menu does not obscure any player profile: " + JSON.stringify(geometry.profileOverlaps));
  assert.ok(geometry.controlOverlaps.every(area => area <= .5), label + ": opened emote menu does not obscure toolbar/fullscreen controls");
  assert.equal(geometry.targets.length, 20);
  assert.ok(geometry.targets.every(target => target.width >= 43.5 && target.height >= 43.5), label + ": all twenty emote choices keep 44px targets");
  assert.ok(geometry.box.left >= geometry.canvas.left - .5 && geometry.box.right <= geometry.canvas.right + .5 && geometry.box.top >= geometry.canvas.top - .5 && geometry.box.bottom <= geometry.canvas.bottom + .5, label + ": emote menu stays inside the game canvas");
  const ensureChoicesReachable = async () => {
    for (const choice of await menu.getByRole("button").all()) {
      await choice.scrollIntoViewIfNeeded();
      assert.ok(await choice.evaluate(node => { const rect = node.getBoundingClientRect(), hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2); return hit === node || node.contains(hit); }), label + ": emote choice remains reachable after its menu scrolls");
    }
  };
  await ensureChoicesReachable();
  if (stress) {
    await page.evaluate(() => { window.qa.fail = true; window.qa.errorMessage = "감정표현을 보내지 못했습니다. 연결 상태를 확인한 뒤 잠시 후 다시 시도해 주세요."; });
    await menu.getByRole("button").last().click();
    await menu.getByRole("alert").waitFor();
    await ensureChoicesReachable();
    const bounded = await menu.evaluate(node => { const rect = node.getBoundingClientRect(), canvas = document.querySelector(".yut-game-content").getBoundingClientRect(); return rect.bottom <= canvas.bottom + .5 && rect.top >= canvas.top - .5 && node.scrollHeight > node.clientHeight; });
    assert.ok(bounded, label + ": long error fits within a scrolling menu instead of extending below the game");
    await page.screenshot({ path: path.join(evidence, label + "-menu-error.png") });
    await menu.getByRole("button").last().click();
    await menu.waitFor({ state: "detached" });
    await page.evaluate(() => window.qa.emote());
    await emote.press("Enter");
    await menu.getByRole("status").waitFor();
    await ensureChoicesReachable();
    await menu.getByRole("status").scrollIntoViewIfNeeded();
    assert.ok(await menu.getByRole("status").evaluate(node => { const a = node.getBoundingClientRect(), b = node.closest(".yut-emote-menu").getBoundingClientRect(); return a.top >= b.top && a.bottom <= b.bottom; }), label + ": cooldown text can be scrolled into view");
    await page.screenshot({ path: path.join(evidence, label + "-menu-cooldown.png") });
  }
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" });
  assert.ok(await emote.evaluate(node => document.activeElement === node), label + ": Escape returns focus to emote trigger");
  await verifyRuleControl(page, label);
}
async function verifyPawnDepth() {
  for (const width of [390, 768, 1280]) {
    const page = await open("board=1&scenario=depth", "no-preference", width, 840);
    const observed = await page.evaluate(async () => {
      const pawnAt = node => document.querySelector(`[data-pawn-node="${node}"]`);
      const center = pawnAt("center");
      const opponent = pawnAt("b2");
      const topPawn = (a, b) => {
        const first = a.getBoundingClientRect(), second = b.getBoundingClientRect();
        const left = Math.max(first.left, second.left), right = Math.min(first.right, second.right);
        const top = Math.max(first.top, second.top), bottom = Math.min(first.bottom, second.bottom);
        if (bottom <= top || right <= left) return null;
        return document.elementsFromPoint((left + right) / 2, (top + bottom) / 2)
          .map(element => element.closest(".yut-isometric-piece"))
          .find(pawn => pawn === a || pawn === b);
      };
      const idleCorrect = topPawn(center, opponent) === center;
      const ground = pawn => parseFloat(getComputedStyle(pawn).top);
      const seen = new Set(), errors = [];
      window.qa.move("b");
      const started = performance.now();
      do {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const moving = document.querySelector('.yut-isometric-piece.is-moving');
        if (!moving) continue;
        const inFrontBy = ground(moving) - ground(opponent);
        const upper = topPawn(moving, opponent);
        if (!upper || Math.abs(inFrontBy) < 2) continue;
        seen.add(inFrontBy > 0 ? "front" : "back");
        if (upper !== (inFrontBy > 0 ? moving : opponent)) errors.push(inFrontBy);
      } while (window.qa.motion.at(-1)?.value !== false && performance.now() - started < 4000);
      return { idleCorrect, seen: [...seen].sort(), errors };
    });
    assert.equal(observed.idleCorrect, true, `${width}px: front pad paints above a later opponent`);
    assert.deepEqual(observed.seen, ["back", "front"], `${width}px: saw both sides of the opponent during the hop`);
    assert.deepEqual(observed.errors, [], `${width}px: paint order follows the moving pawn's ground position`);
    await page.close();
  }
  report.checks.push("390/768/1280px: overlapping stationary and hopping pawns paint in board-depth order");
}
async function verifyBoardLayout() {
  await verifyPawnDepth();
  for (const [width, height] of [[390, 844], [768, 1024], [568, 320], [740, 360], [844, 390], [1024, 600], [1280, 800], [1440, 900]].filter(([width, height]) => !process.env.YUT_LAYOUT_VIEWPORT || process.env.YUT_LAYOUT_VIEWPORT === `${width}x${height}`)) {
    for (const count of process.env.YUT_LAYOUT_PLAYERS ? [Number(process.env.YUT_LAYOUT_PLAYERS)] : [2, 3, 4]) {
      const label = `layout-${width}x${height}-${count}players`;
      const page = await open(`scenario=layout&players=${count}&move-seconds=60`, "no-preference", width, height);
      if (width < height) {
        await page.locator(".yut-orientation-gate").waitFor();
        assert.equal(await page.locator(".yut-board").count(), 0, label + ": portrait gate prevents obscured play");
        if (count === 4) await page.screenshot({ path: path.join(evidence, label + "-portrait-gate.png") });
        await page.evaluate(() => { Element.prototype.requestFullscreen = undefined; });
        await page.getByRole("button", { name: "전체 화면으로 열기", exact: true }).click();
        await page.locator(".yut-game--rotated-fullscreen .yut-match").waitFor();
      }
      await page.locator(".yut-throw-button").waitFor();
      await page.waitForTimeout(200);
      assert.equal(await page.locator(".yut-player").count(), count);
      await verifyPlayerLabels(page, label);
      const initial = await boardGeometry(page, label + "-throw");
      await page.screenshot({ path: path.join(evidence, label + "-throw.png") });
      verifyBoardGeometry(initial, initial, label + "-throw");
      assert.equal(initial.overlay, "absolute", label + ": throw control floats out of layout flow");
      const throwButton = initial.controls.find(control => /던지기|던져/.test(control.label));
      assert.ok(throwButton, label + ": primary throw target exists");
      assert.notEqual(throwButton.shadow, "none", label + ": floating throw button has a visible shadow");
      const startX = initial.logicalBoard.x + initial.logicalBoard.width * .5;
      const startY = initial.logicalBoard.y + initial.logicalBoard.height * 455 / 560;
      const throwCenterX = throwButton.logical.x + throwButton.logical.width / 2;
      const throwCenterY = throwButton.logical.y + throwButton.logical.height / 2;
      assert.ok(Math.abs(throwCenterX - startX) <= .75 && throwCenterY > startY && throwCenterY - startY <= 24, label + ": throw button stays just below the start pad, including rotated fullscreen");
      await verifyBoardMenu(page, label, width <= 740 && width > height && count === 4);
      await page.evaluate(() => {
        const qa = window.qa;
        qa.boardFrames = [];
        qa.trackBoard = true;
        const sample = () => {
          if (!qa.trackBoard) return;
          const box = document.querySelector(".yut-board")?.getBoundingClientRect();
          if (box) qa.boardFrames.push({ x: box.x, y: box.y, width: box.width, height: box.height });
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await page.evaluate(() => { window.qa.throwValue = 2; window.qa.holdThrow = true; });
      const action = page.locator(".yut-throw-button");
      assert.equal(await page.locator('.yut-event').innerText(), '', label + ': preparing a throw hides the previous event caption');
      if (width >= 1024) assert.equal(await page.getByRole('button', { name: '게임 전체 화면', exact: true }).isVisible(), true, 'desktop exposes fullscreen');
      await action.focus();
      await page.keyboard.down("Space");
      await page.waitForTimeout(80);
      await page.keyboard.up("Space");
      await page.waitForFunction(() => window.qa.calls.some(call => call.action === "throw"));
      assert.equal(await page.evaluate(() => window.qa.room.phase), "throw", label + ": throw response remains pending during the delay check");
      assert.equal(await page.locator(".yut-throw-overlay").isVisible(), false, label + ": delayed response cannot leave the floating button over the toss animation");
      assert.equal(await page.locator('.yut-action-dock').isVisible(), false, label + ': pending throw hides the competing bottom caption');
      verifyBoardGeometry(await boardGeometry(page, label + "-throw-pending"), initial, label + "-throw-pending");
      await page.evaluate(() => { window.qa.holdThrow = false; window.qa.releaseThrow(); });
      await page.waitForFunction(() => window.qa.room.phase === "move");
      await page.locator(".yut-match-stage.is-tossing").waitFor();
      verifyBoardGeometry(await boardGeometry(page, label + "-toss"), initial, label + "-toss");
      await page.locator(".yut-piece-choice").first().waitFor({ timeout: 10000 });
      await page.evaluate(() => { window.qa.delay = 0; });
      verifyBoardGeometry(await boardGeometry(page, label + "-result"), initial, label + "-result");
      await page.getByRole("button", { name: "2번 말 이동", exact: true }).click();
      verifyBoardGeometry(await boardGeometry(page, label + "-piece-selected"), initial, label + "-piece-selected");
      await page.locator(".yut-isometric-destination").first().click();
      verifyBoardGeometry(await boardGeometry(page, label + "-move-selected"), initial, label + "-move-selected");
      await page.getByRole("button", { name: "결정", exact: true }).click();
      await page.waitForFunction(() => window.qa.calls.some(call => call.action === "move"));
      await page.waitForFunction(() => window.qa.room.turnUid !== "qa");
      await page.waitForTimeout(1000);
      verifyBoardGeometry(await boardGeometry(page, label + "-opponent-turn"), initial, label + "-opponent-turn");
      assert.equal(await page.locator(".yut-throw-overlay").count(), 0, label + ": opponent turn has no student throw overlay");
      assert.equal(await page.evaluate(() => window.qa.calls.filter(call => call.action === "throw").length), 1, label + ": one keyboard release issues one throw");
      await page.evaluate(() => {
        const qa = window.qa;
        qa.emit({ ...qa.room, revision: qa.room.revision + 1, syncRevision: qa.room.syncRevision + 1, lastEvent: { kind: "move", atMs: Date.now(), text: "검증 학생(3학년 2반) 님의 2번 말이 두 칸 이동했습니다. 상대 학생(3학년 2반) 님의 차례입니다. 남은 말을 골라 다음 이동을 준비합니다." } });
      });
      await page.waitForTimeout(100);
      const eventGeometry = await page.locator(".yut-event").evaluate(node => {
        const box = node.getBoundingClientRect(), range = document.createRange();
        range.selectNodeContents(node);
        return { box: box.toJSON(), scrollHeight: node.scrollHeight, clientHeight: node.clientHeight, text: node.textContent, lines: [...range.getClientRects()].map(rect => rect.toJSON()) };
      });
      report.paths[label + "-long-event"] = eventGeometry;
      await page.screenshot({ path: path.join(evidence, label + "-opponent.png") });
      assert.ok(eventGeometry.scrollHeight <= eventGeometry.clientHeight + 1, label + ": long Korean event remains fully visible in its reserved row");
      verifyBoardGeometry(await boardGeometry(page, label + "-long-event-board"), initial, label + "-long-event");
      const frameSummary = await page.evaluate(() => {
        const qa = window.qa;
        qa.trackBoard = false;
        return { count: qa.boardFrames.length, ranges: Object.fromEntries(["x", "y", "width", "height"].map(key => [key, { min: Math.min(...qa.boardFrames.map(frame => frame[key])), max: Math.max(...qa.boardFrames.map(frame => frame[key])) }])) };
      });
      report.paths[label + "-animation-frame-stability"] = frameSummary;
      assert.ok(frameSummary.count > 20, label + ": browser frames cover the live gameplay transitions");
      for (const [key, range] of Object.entries(frameSummary.ranges))
        assert.ok(range.max - range.min <= .75, label + ": no transient board " + key + " shift between phase snapshots");
      await page.close();
      report.checks.push(`${width}×${height}, ${count} players: fixed board geometry through throw/toss/result/pawn selection/confirmation/opponent turn; floating primary action, upper-right tools, profile-safe emote menu and accessible targets`);
      console.log("Passed " + label);
    }
    const previewLabel = `preview-${width}x${height}`;
    const preview = await open("scenario=entry&portal=teacher&preview=1&players=4", "no-preference", width, height);
    if (width < height) {
      await preview.evaluate(() => { Element.prototype.requestFullscreen = undefined; });
      await preview.getByRole("button", { name: "전체 화면으로 열기", exact: true }).click();
    }
    // 체험하기 opens the main screen like students; the practice room is one step in.
    await preview.getByRole("button", { name: "혼자서 시작", exact: true }).waitFor();
    await preview.getByRole("button", { name: "대기실부터 체험하기", exact: true }).click();
    await preview.getByRole("button", { name: "게임 시작", exact: true }).click();
    await preview.locator(".yut-throw-button").waitFor();
    await preview.waitForTimeout(200);
    const previewGeometry = await boardGeometry(preview, previewLabel);
    verifyBoardGeometry(previewGeometry, previewGeometry, previewLabel);
    await verifyBoardMenu(preview, previewLabel);
    assert.equal(await preview.evaluate(() => window.qa.calls.length), 0, previewLabel + ": teacher preview remains local with zero online commands");
    await preview.close();
    report.checks.push(`${width}×${height}: teacher preview retains the same controls without issuing online room commands`);
  }
}
async function verifyInterfaceStability() {
  for (const [width, height] of [[390, 844], [768, 1024], [568, 320], [844, 390], [1280, 800]]) {
    const label = `interface-${width}x${height}`;
    const page = await open("scenario=waiting-four", "no-preference", width, height);
    if (width < height) {
      await page.evaluate(() => { Element.prototype.requestFullscreen = undefined; });
      await page.getByRole("button", { name: "전체 화면으로 열기", exact: true }).click();
    }
    await page.locator(".yut-waiting").waitFor();
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } });
      const qa = window.qa;
      qa.emit({ ...qa.room, visibility: "private", syncRevision: qa.room.syncRevision + 1 });
    });
    const before = await page.locator(".yut-waiting").boundingBox();
    await page.getByRole("button", { name: "방 코드 복사", exact: true }).click();
    await page.getByText("방 코드를 복사했습니다.", { exact: true }).waitFor();
    assert.deepEqual(await page.locator(".yut-waiting").boundingBox(), before, label + ": copying does not move the waiting room");
    assert.equal(await page.locator(".yut-message").evaluate(node => getComputedStyle(node).position), "absolute", label + ": copy feedback floats above the scene");
    await page.screenshot({ path: path.join(evidence, label + "-copy.png") });
    await page.getByRole("button", { name: "알림 닫기", exact: true }).click();
    await page.getByRole("button", { name: "게임 시작", exact: true }).click();
    await page.locator(".yut-match").waitFor();
    await page.waitForTimeout(150);
    const board = await page.locator(".yut-board").boundingBox();
    const events = [];
    for (const text of ["상대 학생 님의 차례입니다.", "검증 학생(3학년 2반) 님의 2번 말이 두 칸 이동했습니다. 상대 학생(3학년 2반) 님의 차례입니다. 남은 말을 골라 다음 이동을 준비합니다."]) {
      await page.evaluate(text => {
        const qa = window.qa;
        qa.emit({ ...qa.room, turnUid: "other", revision: qa.room.revision + 1, syncRevision: qa.room.syncRevision + 1, lastEvent: { kind: "move", atMs: Date.now(), text } });
      }, text);
      await page.waitForTimeout(60);
      const geometry = await page.locator(".yut-event").evaluate(node => {
        const span = node.querySelector("span"), style = getComputedStyle(span), rect = span.getBoundingClientRect();
        return { parentHeight: node.clientHeight, height: span.offsetHeight, padding: parseFloat(style.paddingTop) + parseFloat(style.paddingBottom), lineHeight: parseFloat(style.lineHeight), scrollHeight: span.scrollHeight, clientHeight: span.clientHeight, rect: rect.toJSON(), background: getComputedStyle(node).backgroundColor };
      });
      assert.equal(geometry.background, "rgba(0, 0, 0, 0)", label + ": reserved event row has no oversized background");
      if (!events.length) assert.ok(geometry.height <= geometry.lineHeight + geometry.padding + 1, label + ": one-line event paints one line only");
      assert.ok(geometry.height <= geometry.parentHeight + 1, label + ": event text fits its reserved space");
      assert.equal(geometry.scrollHeight, geometry.clientHeight, label + ": event text is not clipped");
      assert.deepEqual(await page.locator(".yut-board").boundingBox(), board, label + ": event length does not move the board");
      events.push(geometry);
    }
    await page.evaluate(() => {
      const qa = window.qa;
      qa.emit({ ...qa.room, revision: qa.room.revision + 1, syncRevision: qa.room.syncRevision + 1, turnUid: "other", phase: "throw", phaseStartsAtMs: Date.now() - 1000, turnDeadlineMs: Date.now() + 60000 });
    });
    await page.waitForTimeout(100);
    const status = await page.locator(".yut-action-status").evaluate(node => ({
      rect: node.getBoundingClientRect().toJSON(),
      children: [...node.children].filter(child => getComputedStyle(child).visibility !== "hidden").map(child => ({ rect: child.getBoundingClientRect().toJSON(), scrollHeight: child.scrollHeight, height: child.clientHeight })),
    }));
    for (const child of status.children) {
      assert.ok(child.scrollHeight <= child.height + 1, label + ": bottom status is not clipped");
      assert.ok(child.rect.top >= status.rect.top - 1 && child.rect.bottom <= status.rect.bottom + 1, label + ": bottom status stays in its own row");
    }
    for (let index = 1; index < status.children.length; index++) assert.ok(overlapArea(status.children[index - 1].rect, status.children[index].rect) <= .5, label + ": bottom statuses do not overlap");
    await page.screenshot({ path: path.join(evidence, label + "-game.png") });
    await page.evaluate(() => window.qa.prepareThrow(5));
    await page.locator(".yut-piece-choice").first().waitFor();
    const moveStatus = await page.locator(".yut-action-status").evaluate(node => ({
      rect: node.getBoundingClientRect().toJSON(),
      children: [...node.children].map(child => ({ rect: child.getBoundingClientRect().toJSON(), scrollHeight: child.scrollHeight, height: child.clientHeight })),
    }));
    for (const child of moveStatus.children) {
      assert.ok(child.scrollHeight <= child.height + 1, label + ": bonus result and move hint are not clipped");
      assert.ok(child.rect.top >= moveStatus.rect.top - 1 && child.rect.bottom <= moveStatus.rect.bottom + 1, label + ": bonus result and move hint stay in their row");
    }
    for (let index = 1; index < moveStatus.children.length; index++) assert.ok(overlapArea(moveStatus.children[index - 1].rect, moveStatus.children[index].rect) <= .5, label + ": result, timer and move hint do not overlap");
    await page.screenshot({ path: path.join(evidence, label + "-move.png") });
    if (width < height) {
      const panBefore = await page.locator(".yut-game-content").boundingBox();
      const gestures = await page.evaluate(() => {
        const game = document.querySelector(".yut-game-content");
        const gesture = (target, endX, endY) => {
          const make = (x, y) => new Touch({ identifier: 1, target, clientX: x, clientY: y });
          target.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [make(100, 100)] }));
          const move = new TouchEvent("touchmove", { bubbles: true, cancelable: true, touches: [make(endX, endY)] });
          target.dispatchEvent(move);
          target.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: [] }));
          return move.defaultPrevented;
        };
        const boardBlocked = gesture(game, 100, 180);
        const wheel = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 120 });
        game.dispatchEvent(wheel);
        const panel = document.createElement("div");
        panel.style.cssText = "height:80px;width:80px;overflow:auto";
        const content = document.createElement("div"); content.style.height = "300px"; panel.append(content); game.append(panel);
        const menuAllowed = !gesture(content, 140, 100);
        panel.scrollTop = panel.scrollHeight;
        const boundaryBlocked = gesture(content, 140, 100);
        panel.remove();
        return { boardBlocked, wheelBlocked: wheel.defaultPrevented, menuAllowed, boundaryBlocked };
      });
      assert.deepEqual(gestures, { boardBlocked: true, wheelBlocked: true, menuAllowed: true, boundaryBlocked: true }, label + ": fullscreen contains panning while menus remain scrollable");
      await page.mouse.move(width / 2, height / 2);
      await page.mouse.wheel(0, 800);
      await page.waitForTimeout(100);
      assert.deepEqual(await page.locator(".yut-game-content").boundingBox(), panBefore, label + ": actual wheel leaves fullscreen canvas fixed");
      report.paths[label + "-gestures"] = gestures;
    }
    report.paths[label] = { events, status, moveStatus };
    await page.close();
    report.checks.push(label + ": copy popup, text-sized event background, long Korean text, non-overlapping bottom status and fixed canvas");
    console.log("Passed " + label);
  }
}
try {
  if (interfaceOnly) {
    await verifyInterfaceStability();
  } else if (boardLayoutOnly) {
    await verifyBoardLayout();
  } else if (finishSelectionOnly) {
    await verifyFinishSelection();
  } else if (readabilityOnly) {
    await verifyMobileReadability();
  } else if (mobileViewportOnly) {
    await verifyMobileViewport();
    await verifyMobileReadability();
  } else if (motionAuditOnly) {
    await verifyMotionAudit();
  } else if (entryPolishOnly) {
    await verifyEntryPolish();
  } else if (artOnly) {
    await verifyArtSheets();
  } else if (twoPiecesOnly) {
    await verifyTwoPieces();
  } else if (gaugeOnly) {
    for (const [scenario, label, maximum] of [
      ["path", "말 이동 남은 시간", "25"],
      ["waiting", "윷 던지기 남은 시간", "5"],
    ]) {
      const page = await open(
        "scenario=" + scenario,
        "no-preference",
        844,
        390,
      );
      if (scenario === "waiting")
        await page
          .getByRole("button", { name: "게임 시작", exact: true })
          .click();
      const gauge = page.getByRole("progressbar", { name: label, exact: true });
      await gauge.waitFor();
      assert.equal(await gauge.getAttribute("aria-valuemax"), maximum);
      const bounds = await gauge.boundingBox(),
        board = await page.locator(".yut-board").boundingBox();
      assert.ok(
        Math.abs(bounds.x + bounds.width / 2 - (board.x + board.width / 2)) < 1,
        "Gauge is centered on the board",
      );
      assert.ok(
        bounds.x >= board.x &&
          bounds.x + bounds.width <= board.x + board.width &&
          bounds.y >= board.y &&
          bounds.y + bounds.height <= board.y + board.height,
      );
      await page.screenshot({
        path: path.join(evidence, `gauge-${scenario}-844-390.png`),
      });
      report.paths[scenario] = { bounds, board, maximum };
      report.checks.push(
        `${label}: centered ${maximum}-second gauge fits the mobile landscape board`,
      );
      await page.close();
    }
  } else {
    if (!presentationOnly) {
      if (!captureOnly) {
        for (const reduced of ["no-preference", "reduce"]) {
          const page = await open("board=1&scenario=path", reduced);
          assert.equal(await page.locator(".yut-board-finish-mark").count(), 0);
          await page.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all(
              ["characters.webp", "materials.webp"].map((file) => {
                const image = new Image();
                image.src = "/assets/weplay/yut/" + file;
                return image.decode();
              }),
            );
          });
          await page.waitForTimeout(300);
          await page.evaluate(() => {
            const start = performance.now();
            window.qa.frames = [];
            function sample() {
              const node = document.querySelector('[data-motion="land"]');
              if (node) {
                const style = getComputedStyle(node),
                  board = node.closest(".yut-board").getBoundingClientRect(),
                  matrix = new DOMMatrixReadOnly(style.transform);
                window.qa.frames.push({
                  t: performance.now() - start,
                  x: (parseFloat(style.left) / board.width) * 720,
                  y: (parseFloat(style.top) / board.height) * 560,
                  lift: matrix.m42 + node.offsetHeight * 0.88,
                  start: node.getAnimations()[0]?.startTime,
                });
              }
              if (performance.now() - start < 2000)
                requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
            window.qa.move("a");
            setTimeout(() => window.qa.bump(), 300);
          });
          await page.waitForTimeout(430);
          await page.screenshot({
            path: path.join(evidence, "hop-" + reduced + ".png"),
          });
          await page.waitForTimeout(1750);
          const frames = await page.evaluate(() => window.qa.frames),
            motion = await page.evaluate(() => window.qa.motion);
          report.paths[reduced] = frames;
          const expected = [
            [553.33, 255],
            [456.67, 255],
            [360, 255],
            [263.33, 255],
            [166.67, 255],
          ];
          let last = -1;
          for (const [x, y] of expected) {
            const index = frames.findIndex(
              (f, i) =>
                i > last && Math.abs(f.x - x) < 2 && Math.abs(f.y - y) < 2,
            );
            assert.ok(
              index > last,
              `${reduced}: reached ${x},${y} in sequence`,
            );
            last = index;
          }
          assert.ok(
            frames.length > 20,
            `${reduced}: actual intermediate frames`,
          );
          assert.ok(
            Math.min(...frames.map((f) => f.lift)) <
              (reduced === "reduce" ? -9 : -24),
            `${reduced}: increased hop height exceeds the former 7/16px arc`,
          );
          const starts = new Set(
            frames.map((frame) => frame.start).filter((value) => value != null),
          );
          assert.equal(
            starts.size,
            5,
            "one animation per tile, without restarts during unrelated revisions",
          );
          assert.deepEqual(
            motion.map((item) => item.value),
            [true, false],
          );
          const steps = await page.evaluate(() => window.qa.steps);
          assert.deepEqual(
            steps.map((step) => step.index),
            [0, 1, 2, 3, 4],
            "Each real landing calls its effect once despite changing callback identities",
          );
          steps.forEach((step, index) => {
            assert.ok(
              Math.abs(step.x - expected[index][0]) < 2 &&
                Math.abs(step.y - expected[index][1]) < 2,
              "Landing callback matches the reached tile",
            );
            assert.ok(
              Math.abs(step.lift) < 1,
              "Landing effect runs at ground contact, not midair",
            );
          });
          report.paths[reduced + "-landings"] = steps;
          report.paths[reduced] = frames;
          report.checks.push(
            `${reduced}: higher hops and five ground-contact callbacks in tile order survive 35ms re-renders plus a mid-move revision without duplicate effects`,
          );
          await page.close();
        }
        for (const reduced of ["no-preference", "reduce"]) {
          const corner = await open("board=1&scenario=corner", reduced);
          await corner.evaluate(() => window.qa.move("outer"));
          await corner.waitForFunction(() => window.qa.steps.length === 3);
          const cornerSteps = await corner.evaluate(() => window.qa.steps);
          assert.deepEqual(
            cornerSteps.map((step) => step.facing),
            ["left", "right", "right"],
            "Each tile uses its own dx, including a change halfway through a move",
          );
          assert.equal(cornerSteps[0].mirror, -cornerSteps[1].mirror);
          assert.ok(cornerSteps.every((step) => Math.abs(step.mirror) === 1));
          assert.equal(
            await corner
              .locator(
                ".yut-pawn-facing .yut-pawn-expression, .yut-pawn-facing .yut-pawn-foot-shadow",
              )
              .count(),
            0,
            "Only the character sprite is mirrored; shadow and labels stay outside",
          );
          report.paths[reduced + "-corner-facing"] = cornerSteps;
          await corner.close();

          const vertical = await open("board=1&scenario=vertical", reduced);
          await vertical.evaluate(() => window.qa.move("a"));
          await vertical.waitForFunction(
            () => window.qa.motion.at(-1)?.value === false,
          );
          assert.deepEqual(
            await vertical.evaluate(() =>
              window.qa.steps.map((step) => step.facing),
            ),
            ["left", "left", "left"],
          );
          await vertical.evaluate(() => window.qa.prepareThrow(3));
          await vertical.waitForTimeout(60);
          await vertical.evaluate(() => {
            window.qa.steps = [];
            window.qa.move("b");
          });
          await vertical.waitForFunction(() => window.qa.steps.length === 3);
          const verticalSteps = await vertical.evaluate(() => window.qa.steps);
          assert.deepEqual(
            verticalSteps.map((step) => step.facing),
            ["left", "left", "left"],
          );
          assert.ok(verticalSteps.every((step) => Math.abs(step.x - 360) < 2));
          report.paths[reduced + "-vertical-facing"] = verticalSteps;
          report.checks.push(
            `${reduced}: per-tile left/right facing flips at the outer corner; center vertical traversal preserves the preceding left-facing sprite`,
          );
          await vertical.close();
        }
        for (const [width, height, reduced] of [
          [390, 844, "no-preference"],
          [844, 390, "reduce"],
          [1280, 800, "no-preference"],
        ]) {
          const page = await open(
            "board=1&scenario=capture",
            reduced,
            width,
            height,
          );
          await observeCapture(page);
          await page.evaluate(() => {
            window.qa.move("a");
            setTimeout(() => window.qa.repeat(), 120);
            setTimeout(() => window.qa.bump(), 350);
          });
          await page.waitForTimeout(500);
          assert.equal(
            await page.locator(".yut-capture-reaction").count(),
            0,
            "Capture reaction waits until the actual final landing",
          );
          await page.locator(".yut-capture-reaction").waitFor();
          const shown = await page.evaluate(() => ({
            reactions: window.qa.reactions,
            steps: window.qa.steps,
            motion: window.qa.motion,
          }));
          const reaction = page.locator('.yut-capture-reaction[role="status"]');
          assert.match(await reaction.innerText(), /상대 학생/);
          assert.equal(
            await reaction.locator(".yut-character--nong").count(),
            1,
            "Capture portrait belongs to the caught opponent, not the mover",
          );
          assert.equal(shown.steps.length, 5);
          assert.ok(
            shown.reactions[0].at >= shown.steps.at(-1).at - 2,
            "Reaction begins after ground contact, never by a nominal travel timer",
          );
          assert.equal(
            shown.motion.at(-1).value,
            true,
            "Gameplay stays locked while the reaction is visible",
          );
          const bounds = await reaction.boundingBox();
          assert.ok(
            bounds.x >= 0 &&
              bounds.x + bounds.width <= width &&
              bounds.y >= 0 &&
              bounds.y + bounds.height <= height,
            `${width}: reaction stays in the viewport`,
          );
          // The reaction lasts 900ms: look inside the page, at a fixed moment.
          assert.deepEqual(
            await page.evaluate(async () => {
              const shownAt = window.qa.reactions[0].at;
              window.qa.repeat();
              window.qa.bump();
              await new Promise((resolve) =>
                setTimeout(
                  resolve,
                  Math.max(0, shownAt + 700 - performance.now()),
                ),
              );
              return [
                document.querySelectorAll(
                  '.yut-capture-reaction[role="status"]',
                ).length,
                window.qa.motion.at(-1).value,
              ];
            }),
            [1, true],
            "Unrelated snapshots preserve the active reaction",
          );
          await page.screenshot({
            path: path.join(evidence, `capture-${width}-${height}.png`),
          });
          await reaction.waitFor({ state: "detached" });
          const ended = await page.evaluate(() => ({
            reactions: window.qa.reactions,
            motion: window.qa.motion,
          }));
          assert.equal(
            ended.reactions.length,
            2,
            "One show and one hide despite repeated snapshots",
          );
          const duration = ended.reactions[1].at - ended.reactions[0].at;
          assert.ok(
            duration >= 850 && duration < 1300,
            `Capture reaction lasts 900ms (observed ${duration}ms)`,
          );
          assert.deepEqual(
            ended.motion.map((item) => item.value),
            [true, false],
          );
          await page.evaluate(() => {
            window.qa.repeat();
            window.qa.remount();
          });
          await page.waitForTimeout(180);
          assert.equal(
            await reaction.count(),
            0,
            "Remounting the current room does not replay a historical capture",
          );
          report.paths[`capture-${width}-${height}`] = {
            shown,
            ended,
            bounds,
            duration,
          };
          report.checks.push(
            `${width}x${height} ${reduced}: actual capture shows the victim after all five landings for 900ms, holds the input gate, fits the viewport, and ignores repeat snapshots/remounts`,
          );
          await page.close();
        }
        const historical = await open("board=1&scenario=capture-initial");
        await historical.waitForTimeout(180);
        assert.equal(
          await historical.locator(".yut-capture-reaction").count(),
          0,
        );
        assert.equal(await historical.locator(".is-moving").count(), 0);
        await historical.close();
        for (const cleanup of [
          "hidden-during-move",
          "hidden-during-reaction",
          "unmount",
        ]) {
          const page = await open("board=1&scenario=capture");
          await observeCapture(page);
          await page.evaluate(() => window.qa.move("a"));
          if (cleanup === "hidden-during-move") await page.waitForTimeout(200);
          else await page.locator(".yut-capture-reaction").waitFor();
          if (cleanup === "unmount")
            await page.evaluate(() => window.qa.unmount());
          else await hidePage(page, true);
          await page.waitForTimeout(100);
          assert.equal(
            await page.locator(".yut-capture-reaction").count(),
            0,
            `${cleanup}: clears the reaction`,
          );
          assert.equal(
            await page.evaluate(() => window.qa.motion.at(-1)?.value),
            false,
            `${cleanup}: releases the movement gate`,
          );
          if (cleanup !== "unmount") {
            await hidePage(page, false);
            await page.evaluate(() => window.qa.repeat());
            await page.waitForTimeout(1700);
            assert.equal(
              await page.locator(".yut-capture-reaction").count(),
              0,
              "Returning to the page does not replay a hidden capture",
            );
          }
          report.paths[cleanup] = await page.evaluate(() => ({
            reactions: window.qa.reactions,
            motion: window.qa.motion,
          }));
          await page.close();
        }
        report.checks.push(
          "Initial capture snapshots are quiet; hiding during movement or reaction and unmounting clear the effect and gate without replay",
        );
      }
      const captureGame = await open(
        "scenario=capture",
        "no-preference",
        844,
        390,
      );
      await captureGame
        .getByRole("progressbar", { name: "말 이동 남은 시간", exact: true })
        .waitFor();
      await captureGame
        .locator('.yut-isometric-destination[aria-label^="지름길"]')
        .click();
      await captureGame
        .getByRole("button", { name: "결정", exact: true })
        .click();
      await captureGame.locator(".yut-capture-reaction").waitFor();
      assert.equal(
        await captureGame.locator(".yut-turn-gauge").count(),
        0,
        "Actual game keeps its countdown hidden throughout the capture reaction",
      );
      assert.deepEqual(
        await captureGame.evaluate(() => {
          const button = document.querySelector('[aria-label="윷 던지기"]');
          return [
            document.querySelectorAll(".yut-capture-reaction").length,
            button.disabled,
            button.getClientRects().length,
          ];
        }),
        [1, true, 0],
        "Capture reaction holds the actual game's next throw action",
      );
      await captureGame.screenshot({
        path: path.join(evidence, "capture-game-landscape.png"),
      });
      await captureGame
        .locator(".yut-capture-reaction")
        .waitFor({ state: "detached" });
      const reactionEndMs = await captureGame.evaluate(() => Date.now());
      await captureGame.waitForFunction(
        () => !document.querySelector('[aria-label="윷 던지기"]').disabled,
      );
      await captureGame
        .getByRole("progressbar", { name: "윷 던지기 남은 시간", exact: true })
        .waitFor();
      const timing = await captureGame.evaluate(() => ({
        interactiveAtMs: Date.now(),
        phaseStartsAtMs: window.qa.room.phaseStartsAtMs,
        turnDeadlineMs: window.qa.room.turnDeadlineMs,
        moveAtMs: window.qa.room.lastEvent.atMs,
        gaugeSeconds: Number(
          document
            .querySelector('.yut-turn-gauge [role="progressbar"]')
            .getAttribute("aria-valuenow"),
        ),
        gaugeMaximum: Number(
          document
            .querySelector('.yut-turn-gauge [role="progressbar"]')
            .getAttribute("aria-valuemax"),
        ),
      }));
      assert.equal(
        timing.phaseStartsAtMs - timing.moveAtMs,
        (await import("../functions/yutCore.mjs")).YUT_CAPTURE_ANIMATION_MS,
        "Capture reserves the shared grace for traversal and reaction",
      );
      assert.equal(
        timing.turnDeadlineMs - timing.phaseStartsAtMs,
        5000,
        "Server throw limit remains five seconds",
      );
      assert.ok(
        timing.interactiveAtMs >= timing.phaseStartsAtMs &&
          timing.interactiveAtMs >= reactionEndMs,
        "Input resumes only after both capture reaction and server phase grace",
      );
      assert.equal(timing.gaugeMaximum, 5);
      assert.equal(
        timing.gaugeSeconds,
        5,
        "First actionable throw gauge starts with all five seconds remaining",
      );
      report.paths["capture-next-turn-timing"] = { reactionEndMs, ...timing };
      await captureGame.screenshot({
        path: path.join(evidence, "capture-next-turn-five-seconds.png"),
      });
      report.checks.push(
        "Actual mobile landscape game holds input through capture and its shared grace, then starts the next five-second server turn with a visible 5-second gauge",
      );
      await captureGame.close();
    }
    if (!captureOnly) {
      for (const [width, height, reduced] of [
        [390, 844, "no-preference"],
        [844, 390, "no-preference"],
        [1280, 800, "no-preference"],
        [844, 390, "reduce"],
      ]) {
        const page = await open(
          "scenario=waiting-four",
          reduced,
          width,
          height,
        );
        if (width < height) {
          await page.locator(".yut-orientation-gate").waitFor();
          assert.equal(await page.locator(".yut-seat .yut-sprite").count(), 0);
          await page.screenshot({
            path: path.join(
              evidence,
              "waiting-portrait-" + width + "-" + height + ".png",
            ),
          });
          await page.setViewportSize({ width: 844, height: 390 });
          await page.locator(".yut-seat .yut-sprite").first().waitFor();
          assert.equal(await page.locator(".yut-seat .yut-sprite").count(), 4);
          await page.setViewportSize({ width, height });
          await page.locator(".yut-orientation-gate").waitFor();
          assert.equal(await page.locator(".yut-seat .yut-sprite").count(), 0);
          report.checks.push(
            "390 portrait orientation gate unmounts whole-character animations and restores them after landscape rotation",
          );
        } else {
          await page.locator(".yut-seat .yut-sprite").first().waitFor();
          const frames = await inspectSpriteFrames(
            page.locator(".yut-seat .yut-sprite"),
          );
          assert.equal(frames.length, 4);
          const size = await page.evaluate(() => ({
            viewport: innerWidth,
            width: document.documentElement.scrollWidth,
          }));
          assert.ok(size.width <= size.viewport + 1);
          await page.screenshot({
            path: path.join(
              evidence,
              "waiting-full-frames-" + width + "-" + reduced + ".png",
            ),
          });
          await hidePage(page, true);
          const paused = await page
            .locator(".yut-seat .yut-drawn-frame")
            .evaluateAll((nodes) =>
              nodes.map((node) => getComputedStyle(node).animationPlayState),
            );
          assert.ok(paused.every((value) => value === "paused"));
          report.paths["waiting-full-frames-" + width + "-" + reduced] = {
            frames,
            size,
            paused,
          };
          report.checks.push(
            width +
              "x" +
              height +
              " " +
              reduced +
              ": four square whole-character atlases switch between three discrete drawings without masks and pause when hidden",
          );
        }
        await page.close();
      }
      for (const reduced of ["no-preference", "reduce"]) {
        const page = await open(
          "scenario=finish-four",
          reduced,
          reduced === "reduce" ? 844 : 1280,
          reduced === "reduce" ? 390 : 800,
        );
        await page.locator('[data-motion="win"]').waitFor();
        assert.equal(
          await page.locator(".yut-turn-gauge").count(),
          0,
          "Time gauge is hidden during movement",
        );
        assert.equal(
          await page.evaluate(() => window.qa.room.status),
          "finished",
          "server game ends immediately",
        );
        assert.equal(
          await page
            .getByRole("button", { name: "윷 던지기", exact: true })
            .count(),
          0,
        );
        assert.equal(
          await page.getByRole("button", { name: "결정", exact: true }).count(),
          0,
        );
        assert.equal(
          await page.locator(".yut-victory").count(),
          0,
          "celebration waits for final traversal",
        );
        await page.screenshot({
          path: path.join(evidence, "winning-hop-" + reduced + ".png"),
        });
        await page.locator(".yut-victory").waitFor();
        const stepsPlayed = await page.evaluate(() =>
          window.motionAudio.filter(
            (event) => Math.abs(event.duration - 0.14) < 0.001,
          ),
        );
        assert.equal(
          stepsPlayed.length,
          3,
          "Actual game plays one step sound per o19/o20/finish landing",
        );
        assert.deepEqual(
          stepsPlayed.map((event) => Math.round(event.rate * 100) / 100),
          [1, 1.06, 1.12],
        );
        report.paths[reduced + "-completion-audio"] = stepsPlayed;
        await page.locator(".yut-victory-cast").waitFor();
        assert.equal(
          await page
            .locator(
              ".yut-victory .yut-victory-cast-others,.yut-victory .yut-defeated-sprite",
            )
            .count(),
          0,
          "Only the winner is shown in the central result",
        );
        assert.equal(
          await page
            .locator(".yut-victory-cast-winner .yut-character--sa")
            .count(),
          1,
        );
        const castAnimation = await inspectSpriteFrames(
          page.locator(".yut-victory .yut-sprite"),
        );
        const loserAnimation = await inspectSpriteFrames(
          page.locator(".yut-board-piece .yut-sprite--lose"),
        );
        assert.equal(
          loserAnimation.length,
          6,
          "Each defeated player's two pieces remain visible at their last tile",
        );
        const loserNodes = await page
          .locator(".yut-board-piece:has(.yut-sprite--lose)")
          .evaluateAll((nodes) =>
            nodes.map((node) => ({
              ids: node.dataset.pieceIds,
              left: node.style.left,
              top: node.style.top,
              node: node.dataset.pawnNode,
            })),
          );
        assert.equal(loserNodes.filter((node) => node.ids === "1").length, 3);
        assert.equal(loserNodes.filter((node) => node.ids === "2").length, 3);
        assert.deepEqual(loserNodes.map((node) => node.node).sort(), [
          "o10",
          "o10",
          "o15",
          "o15",
          "o5",
          "o5",
        ]);
        report.paths[reduced + "-loser-animation"] = {
          frames: loserAnimation,
          nodes: loserNodes,
        };
        const applause = await page.evaluate(() =>
          window.motionAudio.filter(
            (event) => Math.abs(event.duration - 1.65) < 0.001,
          ),
        );
        assert.equal(
          applause.length,
          1,
          "Completion plays one quiet applause cue",
        );
        assert.ok(
          applause[0].at >= stepsPlayed.at(-1).at,
          "Applause waits for final arrival",
        );
        report.paths[reduced + "-completion-applause"] = applause;
        report.paths[reduced + "-winner-animation"] = castAnimation;
        await page.getByText("7 위스 지급 대기", { exact: true }).waitFor();
        const victoryBox = await page.locator(".yut-victory").boundingBox(),
          frameBox = await page.locator(".weplay-game-frame").boundingBox();
        assert.ok(
          victoryBox.x >= frameBox.x &&
            victoryBox.x + victoryBox.width <= frameBox.x + frameBox.width,
          "winner panel fits stage width",
        );
        assert.ok(
          victoryBox.y >= frameBox.y &&
            victoryBox.y + victoryBox.height <= frameBox.y + frameBox.height,
          "winner receipt fits stage height",
        );
        const castBox = await page.locator(".yut-victory-cast").boundingBox(),
          receiptBox = await page.locator(".yut-reward-receipt").boundingBox();
        const overlap =
          Math.max(
            0,
            Math.min(
              castBox.x + castBox.width,
              receiptBox.x + receiptBox.width,
            ) - Math.max(castBox.x, receiptBox.x),
          ) *
          Math.max(
            0,
            Math.min(
              castBox.y + castBox.height,
              receiptBox.y + receiptBox.height,
            ) - Math.max(castBox.y, receiptBox.y),
          );
        assert.equal(
          overlap,
          0,
          "Winner illustration does not overlap reward status or retry button",
        );
        await page.screenshot({
          path: path.join(evidence, "victory-pending-" + reduced + ".png"),
        });
        await page.evaluate(() => (window.qa.claimPaid = true));
        await page
          .getByRole("button", { name: "보상 지급 다시 시도", exact: true })
          .click();
        await page.getByText("우승 보상 지급 완료", { exact: true }).waitFor();
        await page.evaluate(() => {
          window.qa.repeat();
          window.qa.bump();
        });
        await hidePage(page, true);
        await hidePage(page, false);
        await page.waitForTimeout(100);
        assert.equal(
          await page.evaluate(
            () =>
              window.motionAudio.filter(
                (event) => Math.abs(event.duration - 1.65) < 0.001,
              ).length,
          ),
          1,
          "Reward refresh, snapshots and hide/resume never replay applause",
        );
        assert.equal(
          await page
            .getByRole("button", { name: "보상 지급 다시 시도", exact: true })
            .count(),
          0,
        );
        await page.screenshot({
          path: path.join(evidence, "victory-paid-" + reduced + ".png"),
        });
        report.checks.push(
          `${reduced}: completion hides the gauge, plays three landing cues and one applause, renders three-frame winner artwork centrally and defeated pieces on their board tiles without receipt overlap, and reward/snapshot/visibility refresh does not replay applause`,
        );
        await page.close();
      }
      const shortMove = await open("scenario=path&move-seconds=15");
      const shortGauge = shortMove.getByRole("progressbar", {
        name: "말 이동 남은 시간",
        exact: true,
      });
      await shortGauge.waitFor();
      assert.equal(await shortGauge.getAttribute("aria-valuemax"), "15");
      const beforeGauge = await shortGauge
        .locator("i")
        .evaluate(
          (node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).m11,
        );
      await shortMove.waitForTimeout(900);
      const afterGauge = await shortGauge
        .locator("i")
        .evaluate(
          (node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).m11,
        );
      assert.ok(
        afterGauge < beforeGauge && afterGauge >= 0,
        "Central move gauge visibly counts down the configured 15 seconds",
      );
      await shortMove.evaluate(() =>
        window.qa.emit({
          ...window.qa.room,
          revision: window.qa.room.revision + 1,
          phaseStartsAtMs: Date.now() + 1000,
          turnDeadlineMs: Date.now() + 16000,
        }),
      );
      await shortGauge.waitFor({ state: "detached" });
      await shortGauge.waitFor();
      report.paths["move-gauge-15"] = { beforeGauge, afterGauge };
      report.checks.push(
        "Central move gauge respects 15/25-second room settings, visibly shrinks, and waits for phase animation grace",
      );
      await shortMove.close();
      const loading = await open("scenario=waiting&slow-lobby=1");
      await loading.locator(".weplay-game-loading").waitFor();
      assert.equal(
        await loading
          .locator(".yut-game-content")
          .evaluate((node) => node.inert),
        true,
      );
      await loading
        .getByRole("button", { name: "게임 시작", exact: true })
        .waitFor();
      await loading.evaluate(() => {
        window.qa.delay = 650;
        window.qa.fail = true;
      });
      await loading
        .getByRole("button", { name: "게임 시작", exact: true })
        .click();
      await loading.locator(".weplay-game-loading").waitFor();
      assert.equal(
        await loading
          .locator(".yut-game-content")
          .evaluate((node) => node.inert),
        true,
      );
      await loading.keyboard.press("Tab");
      assert.equal(
        await loading.evaluate(
          () => !!document.activeElement.closest("[inert]"),
        ),
        false,
      );
      await loading.getByText("검증용 연결 오류", { exact: true }).waitFor();
      assert.equal(
        await loading
          .locator(".yut-game-content")
          .evaluate((node) => node.inert),
        false,
      );
      assert.equal(await loading.locator(".weplay-game-loading").count(), 0);
      await loading
        .getByRole("button", { name: "방 상태 다시 확인", exact: true })
        .click();
      await loading
        .getByRole("button", { name: "게임 시작", exact: true })
        .waitFor();
      await loading.evaluate(() => (window.qa.delay = 0));
      await loading
        .getByRole("button", { name: "게임 시작", exact: true })
        .click();
      const toss = loading.getByRole("button", {
        name: "윷 던지기",
        exact: true,
      });
      await toss.waitFor();
      assert.equal(
        await loading.locator(".yut-turn-gauge").count(),
        0,
        "Starting grace hides the turn gauge",
      );
      await loading.waitForFunction(
        () => !document.querySelector('[aria-label="윷 던지기"]').disabled,
      );
      await loading
        .getByRole("progressbar", { name: "윷 던지기 남은 시간", exact: true })
        .waitFor();
      assert.equal(
        await loading.getByRole("progressbar").getAttribute("aria-valuemax"),
        "5",
      );
      await loading.evaluate(() => (window.qa.delay = 3200));
      await toss.press("Enter");
      await loading
        .getByRole("button", { name: "힘을 멈추고 던지기", exact: true })
        .press("Enter");
      await loading.waitForTimeout(700);
      assert.equal(
        await loading.locator(".yut-turn-gauge").count(),
        0,
        "Throw settlement hides the turn gauge",
      );
      assert.equal(
        await loading.locator(".weplay-game-loading").count(),
        0,
        "normal toss interval has no loading overlay",
      );
      await loading
        .getByText("윷 결과를 기다리고 있습니다.", { exact: true })
        .waitFor();
      assert.equal(
        await loading
          .locator(".yut-game-content")
          .evaluate((node) => node.inert),
        true,
      );
      await loading.locator(".yut-isometric-destination").first().waitFor();
      await loading
        .getByRole("progressbar", { name: "말 이동 남은 시간", exact: true })
        .waitFor();
      assert.equal(
        await loading.getByRole("progressbar").getAttribute("aria-valuemax"),
        "25",
      );
      assert.equal(
        await loading
          .locator(".yut-game-content")
          .evaluate((node) => node.inert),
        false,
      );
      const throwAudio = await loading.evaluate(() => window.motionAudio);
      assert.equal(
        throwAudio.filter((event) => Math.abs(event.duration - 0.28) < 0.001)
          .length,
        1,
        "Actual YutGame connects one release cue to its throw",
      );
      assert.equal(
        throwAudio.filter((event) => Math.abs(event.duration - 0.17) < 0.001)
          .length,
        4,
        "Actual YutGame connects four first-contact cues without duplicate callbacks",
      );
      report.paths["game-throw-audio"] = throwAudio;
      report.checks.push(
        "Actual YutGame plays one release and four contacts; themed loading locks input, failure unlocks, and delayed throw shows loading only after 2.5 seconds",
      );
      await loading.evaluate(() => (window.qa.delay = 16000));
      await loading.locator(".yut-isometric-destination").first().click();
      await loading.getByRole("button", { name: "결정", exact: true }).click();
      assert.equal(
        await loading.locator(".yut-turn-gauge").count(),
        0,
        "Network move wait hides the turn gauge",
      );
      await loading
        .getByText("연결이 지연되었습니다. 방 상태를 다시 확인해 주세요.", {
          exact: true,
        })
        .waitFor({ timeout: 17000 });
      assert.equal(
        await loading
          .locator(".yut-game-content")
          .evaluate((node) => node.inert),
        false,
        "timeout releases inert for recovery",
      );
      assert.equal(await loading.locator(".weplay-game-loading").count(), 0);
      report.checks.push(
        "15-second request timeout removes the loading overlay and unlocks the recovery control",
      );
      await loading.close();
    }
  }
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  report.failure = error.stack;
  for (const [index, page] of browser
    .contexts()
    .flatMap((context) => context.pages())
    .entries()) {
    await page
      .screenshot({ path: path.join(evidence, `failure-${index}.png`) })
      .catch(() => {});
  }
  throw error;
} finally {
  await fs.writeFile(
    path.join(
      evidence,
      motionAuditOnly && process.env.YUT_MOTION_QA_PHASE
        ? "report-" + process.env.YUT_MOTION_QA_PHASE + ".json"
        : entryPolishOnly
          ? process.env.YUT_ENTRY_QA_PHASE
            ? "report-" + process.env.YUT_ENTRY_QA_PHASE + ".json"
            : "report.json"
          : artOnly
            ? "report-art.json"
            : twoPiecesOnly
              ? process.env.YUT_TWO_QA_PHASE
                ? "report-two-pieces-" + process.env.YUT_TWO_QA_PHASE + ".json"
                : "report-two-pieces.json"
              : captureOnly
                ? "report-capture-timing.json"
                : gaugeOnly
                  ? "report-gauge.json"
                  : presentationOnly
                    ? "report-presentation.json"
                    : "report.json",
    ),
    JSON.stringify(report, null, 2),
  );
  await browser.close();
  server.close();
}
console.log(report.checks.join("\n"));
