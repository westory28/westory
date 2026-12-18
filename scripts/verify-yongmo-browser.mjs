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
import Table from ${modulePath("src/components/common/weplay/yongmo/YongmoTable.tsx")};
import {createYongmoGame,pickYongmoCard,finishYongmoDraw,resolveYongmoNight,yongmoSpeak,yongmoAct,yongmoPublicView,yongmoPrivateView} from ${modulePath("functions/yongmoCore.mjs")};
import {YongmoCover} from ${modulePath("src/components/common/weplay/yongmo/YongmoArt.tsx")};
import Opening from ${modulePath("src/components/common/weplay/yongmo/YongmoOpening.tsx")};
import ${modulePath("src/assets/index.css")};import ${modulePath("assets/css/style.css")};
import ${modulePath("src/components/common/portalPage.css")};
import ${modulePath("src/components/common/weplay/weplay-catalog.css")};
import ${modulePath("src/components/common/weplay/weplay-ranking.css")};
import ${modulePath("src/pages/teacher/components/YutManagement.css")};import ${modulePath("src/pages/teacher/ManageWeplay.css")};
const query=new URLSearchParams(location.search);
const qa=window.yongmoQA={calls:[]};
function Multi(){
  const [state,setState]=useState({status:'idle',rooms:[],waiting:null});
  const api={...state,error:'',busy:false,session:null,
    open(){qa.calls.push('open');setState(value=>({...value,status:'ready',rooms:[{id:'r1',host:'김하늘',count:3,size:9},{id:'r2',host:'선생님',count:1,size:12}]}))},
    create(size){qa.calls.push('create:'+size);setState(value=>({...value,waiting:{id:'mine',size,host:true,members:['나']}}))},
    join(id){qa.calls.push('join:'+id);setState(value=>({...value,waiting:{id,size:9,host:false,members:['김하늘','이바다','박산','나']}}))},
    resize(size){qa.calls.push('size:'+size);setState(value=>({...value,waiting:{...value.waiting,size}}))},
    start(){qa.calls.push('start')},
    leave(){qa.calls.push('leave');setState(value=>({...value,waiting:null}))}};
  // The real ranking button needs an account; this one has its shape and place.
  return <Game playerName='나' multi={api} ranking={<button type='button' className='weplay-ranking-launch weplay-ranking--yongmo'><svg viewBox='0 0 32 32' aria-hidden='true'/><span>랭킹</span></button>}/>;
}
// A room's table on its own: a timed night or day of eight seats, with the
// seat's away and nudge states set from the address.
function Stub(){
  // crowd: twelve seats by day, two of them carrying two tags each (one in each
  // row) and one fallen: the tallest labels on the smallest portraits.
  const crowd=query.get('table')==='crowd';
  // plea: this seat stands accused and may write its own lines.
  // end: the game is over and this seat won after today's five paid wins.
  const plea=query.get('table')==='plea',end=query.get('table')==='end';
  const day=crowd||plea||end||query.get('table')==='day';
  // draw: this seat has yet to draw. Its pick stays unanswered, as on a slow
  // connection, or with refuse is refused after a moment.
  const drawing=query.get('table')==='draw';
  // talk=notes|den: a room's night, where every living seat writes before
  // choosing. notes: this seat (a constable, with a night choice) notes a
  // guess for itself; den: this seat is a bandit whispering with its mate.
  const talk=day?'':query.get('talk')||'';
  // look: this seat is the mole of a lone bandit and has just found 삼월, the bandit.
  // joined (with talk=den): the mole has just found this seat's side.
  // ghost (by day): this seat has fallen, and so has 끝순, who spoke among the fallen.
  const look=!day&&query.has('look'),ghost=day&&query.has('ghost');
  // chat (by day): nine seats under the rules of 2026-12-15, the living talking freely.
  const chat=day&&!crowd&&query.has('chat');
  const [now]=useState(()=>Date.now());
  const total=Number(query.get('total')||10000),elapsed=Number(query.get('elapsed')||1000);
  const view=React.useMemo(()=>{
    const names=['나','돌쇠','막동','개똥','삼월','언년','끝순','칠복',...(chat?['만득']:crowd?['만득','덕배','순돌','바우']:[])];
    const rng=()=>0.3;
    // The deck is shuffled with rng 0.3: seat 0 draws the fourth role listed
    // (den: its mate is 삼월, who draws the sixth).
    const roles=talk==='den'?['constable','physician','shaman','bandit','commoner','bandit','commoner','mole']
      :talk==='notes'?['bandit','bandit','physician','constable','shaman','commoner','commoner','mole']
      :look?['constable','physician','shaman','mole','commoner','bandit','commoner','commoner']
      :chat?['constable','bandit','traitor','physician','shaman','commoner','commoner','mole','commoner']
      :['constable','bandit','bandit','physician','shaman','commoner','commoner','mole',...(crowd?['commoner','commoner','commoner','commoner']:[])];
    const G=createYongmoGame({seats:names.map((name,index)=>({name,bot:index>0})),rng,roles});
    // The stub keeps the rules of games begun before 2026-12-15 (every role acts
    // from the first night), so its screens stay as they were drawn.
    if(!chat){G.v=1;delete G.chat;}
    // draw: the draw is on and two bots have drawn; this seat has not.
    if(drawing){pickYongmoCard(G,1,1);pickYongmoCard(G,2,2);return JSON.parse(JSON.stringify({pub:yongmoPublicView(G),me:yongmoPrivateView(G,0)}));}
    names.forEach((_,index)=>pickYongmoCard(G,index,index));
    finishYongmoDraw(G,rng);
    if(look)yongmoAct(G,0,G.roles.indexOf('bandit'));
    if(query.has('joined'))G.contact=1;
    // chosen (with talk=den): this bandit and its mate 삼월 have each chosen someone else.
    if(talk==='den'&&query.has('chosen')){const ts=G.alive.map((up,seat)=>up&&G.roles[seat]!=='bandit'?seat:-1).filter((seat)=>seat>=0);
      yongmoAct(G,0,ts[0]);yongmoAct(G,G.roles.indexOf('bandit',1),ts[1]);}
    // The first night has raids: if it fell on this seat, the stub keeps it alive for the day's screens.
    const dawn=()=>{resolveYongmoNight(G,rng);if(!G.alive[0]){G.alive[0]=true;G.out=G.out.filter((entry)=>entry.seat!==0);G.history[G.history.length-1].victim=-1;}};
    if(crowd){
      dawn();
      G.alive[8]=false;G.out.push({seat:8,day:1,by:'night'});
      yongmoSpeak(G,1,{kind:'claim',role:'commoner'});yongmoSpeak(G,6,{kind:'claim',role:'physician'});
      G.facts[0]=[{kind:'probe',day:1,target:1,bandit:false},{kind:'probe',day:1,target:6,bandit:true}];
    }
    else if(plea){dawn();yongmoSpeak(G,1,{kind:'suspect',target:0});
      Object.assign(G,{phase:'plea',accused:0,pleaded:false,judges:{}});
      Object.assign(G.history[G.history.length-1],{tally:{votes:{0:4,2:2},abstain:1},accused:0});}
    else if(end){dawn();G.out.push({seat:2,day:1,by:'vote'});G.alive[2]=false;
      Object.assign(G,{phase:'end',winner:['bandit','mole'].includes(G.roles[0])?'bandits':'village'});}
    else if(day){dawn();yongmoSpeak(G,1,{kind:'suspect',target:2});if(query.has('hurry'))yongmoSpeak(G,0,{kind:'pass'});
      if(ghost)for(const seat of [0,6]){G.alive[seat]=false;G.out.push({seat,day:1,by:'night'});}}
    G.seats[3].away=1;G.seats[3].gone=false;G.seats[4].away=3;G.seats[4].gone=true;
    if(query.has('away')){G.seats[0].bot=true;G.seats[0].away=Number(query.get('away'));}
    return JSON.parse(JSON.stringify({pub:yongmoPublicView(G),me:yongmoPrivateView(G,0)}));
  },[]);
  const [away,setAway]=useState(Number(query.get('away')||0));
  // hurry: this seat has had its say by day and may ask the others to move on.
  const [hurried,setHurried]=useState(false);
  const [lines,setLines]=useState(()=>talk==='den'?[{seat:view.me.mates[0].seat,day:1,text:'포졸부터 치세'},...(query.has('chosen')?[{seat:0,day:1,text:'알겠소'}]:[])]:[]);
  const night=talk?{den:talk==='den',lines,said:lines.some((line)=>line.seat===0&&line.day===1),
    send(text){qa.calls.push('talk:'+text);setLines((value)=>[...value,{seat:0,day:1,text}]);return Promise.resolve(true)}}:null;
  const [pleaded,setPleaded]=useState([]);
  const [mourned,setMourned]=useState(()=>ghost?[{seat:6,day:1,text:'억울하오'}]:[]);
  // 돌쇠 writes before the day's one statement; this seat's lines follow it.
  const [chatted,setChatted]=useState(()=>chat?[{day:1,seat:1,phase:'talk',at:0,text:'다들 간밤에 무엇을 하셨소?'}]:[]);
  const pub={...view.pub,lines:[...(view.pub.lines||[]),...pleaded],...(chat?{chat:chatted}:{})};
  const session={...view,pub,phaseAtMs:now-elapsed,deadlineMs:now-elapsed+total,night,
    plea:plea?{left:4-pleaded.length,send(text){qa.calls.push('line:'+text);setPleaded((value)=>[...value,{day:view.pub.day,seat:0,text}]);return Promise.resolve(true)}}:null,
    ...(end?{capped:5}:{}),
    // recorded: a room's talk is kept, so the first line written waits for the notice to be agreed to.
    ...(query.has('recorded')?{recorded:true}:{}),
    // A line with 막힌 in it is refused after a moment, as a room may answer.
    ...(chat?{recorded:true,chat:{left:15-chatted.filter((line)=>line.seat===0).length,send(text){qa.calls.push('chat:'+text);
      if(text.includes('막힌'))return new Promise((done)=>setTimeout(()=>done(false),500));
      setChatted((value)=>[...value,{day:1,seat:0,phase:'talk',at:1,text}]);return Promise.resolve(true)}}}:{}),
    away:away?{strikes:away,back(){qa.calls.push('back');setAway(0)}}:null,nudge:query.has('nudge'),busy:false,error:'',seed:7,
    hurry:day&&query.has('hurry')?{sent:hurried,send(){qa.calls.push('hurry');setHurried(true)}}:null,
    // Two of six had asked before this seat; its own ask makes three.
    asked:day&&query.has('hurry')?{count:hurried?3:2,of:6}:null,
    ghost:ghost?{lines:mourned,send(text){qa.calls.push('ghost:'+text);setMourned((value)=>[...value,{seat:0,day:1,text}]);return Promise.resolve(true)}}:null,
    pick(slot){qa.calls.push('pick:'+slot);return query.has('refuse')?new Promise((done)=>setTimeout(()=>done(false),600)):new Promise(()=>{})},
    act(target){qa.calls.push('act:'+target)},speak(speech){qa.calls.push('speak:'+speech.kind+':'+(speech.target??''))},
    vote(target){qa.calls.push('vote:'+target)},plead(){},judge(jail){qa.calls.push('judge:'+jail)},nextLabel:'',next(){},hold(){},leave(){qa.calls.push('leave')}};
  return <Table session={session} solo={false}/>;
}
createRoot(document.getElementById('root')).render(
  query.has('table')?<main className='ws-page'><div className='yongmo-shell'><Stub/></div></main>
  :query.has('opening')?<main className='ws-page weplay-game-page' tabIndex={-1}><header className='weplay-heading'><h1 tabIndex={-1}>용모파기</h1></header><Opening portal='student' onDenied={()=>{}}/></main>
  :query.has('cover')?<div style={{display:'flex',gap:16,alignItems:'flex-start',padding:8}}><section className='yut-management-preview' style={{width:420,flex:'none'}}><div className='teacher-weplay-preview-cover' data-preview=''><YongmoCover/></div></section>{[158,200,260].map(width=><section className='weplay-catalog' style={{width,flex:'none'}} key={width}><div className='weplay-game-card' data-poster={width}><YongmoCover/><div className='weplay-game-card-body'><h3>용모파기</h3><span className='weplay-game-card-kind'>추리 · 역할 · 1~12인</span></div></div></section>)}</div>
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
const open = async (width, height, query = "", seed = 7, options = {}) => {
  const page = await browser.newPage({
    viewport: { width, height },
    hasTouch: width < 800,
    ...options,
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
    // A picture cropped by a frame that itself stays on screen is not out.
    const cropped = (node) => {
      for (let up = node.parentElement; up && !up.matches(".yongmo-table, .yongmo-lobby"); up = up.parentElement) {
        if (!/hidden|clip/.test(getComputedStyle(up).overflowX)) continue;
        const frame = up.getBoundingClientRect();
        if (frame.right <= limit + 1 && frame.left >= -1) return true;
      }
      return false;
    };
    return [...document.querySelectorAll(".yongmo-table *, .yongmo-lobby *")]
      .filter((node) => {
        // The scene is a cropped drawing; only page elements are measured.
        if (!(node instanceof HTMLElement)) return false;
        const box = node.getBoundingClientRect();
        return box.width > 0 && (box.right > limit + 1 || box.left < -1) && !cropped(node);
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
      ".yongmo-sizes, .yongmo-roles, .yongmo-buttons, .yongmo-strips, .yongmo-top, .yongmo-top-actions, .yongmo-lobby-rooms li, .yongmo-steps",
    )) {
      const boxes = [...row.children]
        .filter((child) => child.tagName !== "LEGEND")
        .map((child) => child.getBoundingClientRect())
        .filter((box) => box.width > 0);
      // Six roles to name stand in two rows of three on purpose.
      if (boxes.length < 2 || row.classList.contains("is-many")) continue;
      const middles = boxes.map((box) => box.top + box.height / 2);
      const least = Math.min(...boxes.map((box) => box.height));
      if (Math.max(...middles) - Math.min(...middles) > least / 2)
        broken.push(`wrapped: ${row.className}`);
    }
    for (const button of document.querySelectorAll(
      ".yongmo-buttons button, .yongmo-sizes button, .yongmo-leave, .yongmo-mine button, .yongmo-steps span",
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
    const cut = [...document.querySelectorAll(".yongmo-top, .yongmo-dock, .yongmo-log, .yongmo-lobby-card, .yongmo-notice-close")]
      .map((node) => [node.className, node.getBoundingClientRect()])
      .filter(([, part]) => part.height > 0 && (part.bottom > innerHeight + 1 || part.top < -1))
      .map(([name]) => name);
    return { tall: Math.round(box.height - innerHeight), cut };
  });
  if (stage) {
    assert.equal(stage.tall <= 0, true, `${label}: the stage is no taller than the screen (${stage.tall}px)`);
    assert.deepEqual(stage.cut, [], `${label}: the top row, record and choices are all on screen`);
  }
  // The table is never taller than the screen, nothing in it spills out of it,
  // every portrait stands inside the yard, and what a seat says hangs below its
  // face without touching another portrait.
  const table = await page.evaluate(() => {
    const table = document.querySelector(".yongmo-table");
    if (!table) return [];
    const frame = table.getBoundingClientRect();
    const problems = [];
    if (frame.height > innerHeight + 0.5)
      problems.push(`table ${Math.round(frame.height)}px > screen ${innerHeight}px`);
    // Upright, the whole page fits; on its side the stage is one screen tall
    // (checked above) and the page around it may scroll to it.
    const scroll = document.documentElement.scrollHeight - innerHeight;
    const side = innerWidth > innerHeight && innerHeight <= 560;
    if (!side && !document.querySelector(".yongmo-shell.is-full") && scroll > 0)
      problems.push(`the page scrolls ${scroll}px`);
    for (const part of document.querySelectorAll(".yongmo-top, .yongmo-yard, .yongmo-log, .yongmo-dock")) {
      const box = part.getBoundingClientRect();
      if (box.height && (box.top < frame.top - 1 || box.bottom > frame.bottom + 1))
        problems.push(`${part.className} leaves the table`);
    }
    const yard = document.querySelector(".yongmo-yard")?.getBoundingClientRect();
    const seats = [...document.querySelectorAll(".yongmo-seats > li")];
    if (yard)
      for (const seat of seats) {
        const box = seat.getBoundingClientRect();
        if (box.top < yard.top - 1 || box.bottom > yard.bottom + 1 || box.left < yard.left - 1 || box.right > yard.right + 1)
          problems.push(`a seat leaves the yard (${Math.round(box.bottom - yard.bottom)}px)`);
      }
    // The sheet is square and sits centred at the top of its seat; on the
    // tightest yard it is narrower than the seat.
    const sheetOf = (seat) => {
      const box = seat.getBoundingClientRect();
      const side = seat.querySelector(".yongmo-sheet").offsetWidth;
      const left = box.left + (box.width - side) / 2;
      return { top: box.top, bottom: box.top + side, left, right: left + side, side };
    };
    for (const bubble of document.querySelectorAll(".yongmo-seats q")) {
      const box = bubble.getBoundingClientRect();
      if (!box.width || Number(getComputedStyle(bubble).opacity) < 0.05) continue;
      const own = sheetOf(bubble.closest("li"));
      // The face is in the upper half.
      if (box.top < own.top + own.side * 0.55) problems.push("a bubble covers its speaker's face");
      for (const seat of seats) {
        if (seat === bubble.closest("li")) continue;
        const sheet = sheetOf(seat);
        if (box.left < sheet.right - 1 && box.right > sheet.left + 1 && box.top < sheet.bottom - 1 && box.bottom > sheet.top + 1)
          problems.push("a bubble covers another portrait");
      }
    }
    // The top row's parts sit side by side, and the day's name shows whole.
    const parts = [...table.querySelectorAll(".yongmo-top > *, .yongmo-top-actions > *")]
      .filter((part) => !part.matches(".yongmo-top-actions"))
      .map((part) => [part, part.getBoundingClientRect()])
      .filter(([, box]) => box.width > 0);
    for (const [part, box] of parts)
      for (const [other, near] of parts)
        if (part !== other && !part.contains(other) && !other.contains(part) &&
          box.left < near.right - 1 && box.right > near.left + 1 && box.top < near.bottom - 1 && box.bottom > near.top + 1)
          problems.push(`the top row overlaps: ${part.className} / ${other.className} (${Math.round(Math.min(box.right - near.left, near.right - box.left))}px)`);
    const day = table.querySelector(".yongmo-phase");
    if (day && day.scrollWidth > day.clientWidth + 1) problems.push("the day's name is cut");
    // 길잡이 stands just left of the sound button, on the one top row.
    const guide = table.querySelector(".yongmo-top-actions .yongmo-tool.is-guide");
    if (!guide) problems.push("no 길잡이 button");
    else {
      if (guide.nextElementSibling !== table.querySelector(".yongmo-top-actions .is-sound"))
        problems.push("길잡이 is not just left of the sound button");
      if (!guide.getBoundingClientRect().width) problems.push("길잡이 is hidden");
    }
    return problems;
  });
  assert.deepEqual(table, [], `${label}: the table holds together`);
};
const dock = (page) => page.locator(".yongmo-dock");
const dockButton = (page, name) =>
  dock(page).getByRole("button", { name, exact: true });
const asked = (page) => page.locator(".yongmo-ask");
const targets = (page) => page.locator(".yongmo-seats > li.is-target > button");
/** The question a seat opened: a whole sentence, inside the game's frame. */
const question = async (page, pattern, label) => {
  const box = asked(page);
  await box.waitFor();
  // Settled: the backdrop has faded in and the card has landed.
  await page.waitForFunction(() =>
    [".yongmo-ask", ".yongmo-ask-card"].every((selector) =>
      document
        .querySelector(selector)
        ?.getAnimations()
        .every((animation) => animation.playState === "finished"),
    ),
  );
  const title = await box.locator("h2").textContent();
  assert.match(title, pattern, `${label}: the question reads "${title}"`);
  const inside = await page.evaluate(() => {
    const card = document.querySelector(".yongmo-ask-card").getBoundingClientRect();
    const frame = document.querySelector(".yongmo-table").getBoundingClientRect();
    return (
      !!document.querySelector(".yongmo-table > .yongmo-ask") &&
      document.querySelector(".yongmo-ask").contains(document.activeElement) &&
      card.left >= frame.left - 1 && card.right <= frame.right + 1 &&
      card.top >= frame.top - 1 && card.bottom <= frame.bottom + 1
    );
  });
  assert.ok(inside, `${label}: the question is inside the game frame and holds the focus`);
  return title;
};
/** Buttons waiting for the choice above them: shut, and grey rather than in their colour. */
const shut = async (scope, names, label) => {
  for (const name of names) {
    const button = scope.getByRole("button", { name, exact: true });
    assert.equal(await button.isDisabled(), true, `${label}: ${name} waits for a choice`);
    const colour = await button.evaluate((node) => getComputedStyle(node).backgroundColor);
    const [r, g, b] = colour.match(/\d+/g).map(Number);
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 24, `${label}: ${name} is grey (${colour})`);
  }
};
const sentences = new Set();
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
  await page.getByRole("button", { name: "시작하기", exact: true }).click();
  await page.locator(".yongmo-strips button:not(:disabled)").first().waitFor();
  assert.equal(await page.locator(".yongmo-strips li").count(), size);
  if (capture) {
    await page.waitForTimeout(1500);
    await shot(page, `${label}-2-draw`);
    await fits(page, `${label} draw`);
  }
  const drawnAt = Date.now();
  await page.locator(".yongmo-strips button:not(:disabled)").last().click();
  await page.locator(".yongmo-reveal").waitFor();
  // The bots left draw together once the player has: a table of twelve waited
  // five seconds when they drew one by one (2026-12-18).
  const waited = Date.now() - drawnAt;
  assert.ok(waited < 2500, `${label}: the role follows the draw at once (${waited}ms)`);
  const role = await page.locator(".yongmo-role-card strong").textContent();
  if (capture) {
    await page.waitForTimeout(600);
    await shot(page, `${label}-3-role`);
    await fits(page, `${label} role`);
  }
  await closeNotices(page);
  const seen = new Set();
  /** The dock's first choice, pressed: it stays pressed and lights the seats. */
  const arm = async (button, what) => {
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "true", `${label}: ${what} stays pressed`);
    assert.ok((await targets(page).count()) > 0, `${label}: ${what} lights the seats it may fall on`);
  };
  /** Answers the open question with its confirming button, which closes it. */
  const confirm = async (name) => {
    await asked(page).getByRole("button", { name, exact: true }).click();
    await asked(page).waitFor({ state: "detached" });
  };
  // The yard and the record keep their place while the dock's contents change.
  let layout = "";
  for (let step = 0; step < 80; step += 1) {
    await closeNotices(page);
    const now = await phase(page);
    const place = await page.evaluate(() =>
      [".yongmo-yard", ".yongmo-log"]
        .map((selector) => document.querySelector(selector)?.getBoundingClientRect())
        .flatMap((box) => (box ? [box.top, box.height] : []))
        .map(Math.round)
        .join(","),
    );
    if (!layout) layout = place;
    assert.equal(place, layout, `${label}: the yard and the record stay put (${now})`);
    if (now === "end") break;
    // A game against bots has no clock.
    assert.equal(await page.locator(".yongmo-clock, .yongmo-seconds").count(), 0, `${label}: no timer in solo`);
    const first = !seen.has(now);
    seen.add(now);
    const main = dock(page).locator("button.is-main");
    if (now === "night") {
      const watch = dockButton(page, "결과 바로 보기");
      const verb = dock(page).locator(".yongmo-acts button.is-main");
      if (await watch.count()) {
        if (first && capture) {
          await shot(page, `${label}-4-night`);
          await fits(page, `${label} night`);
        }
        await watch.click();
      } else if (await verb.count()) {
        // The first night starts from the action, a later one from a portrait.
        if (!seen.has("night-card") && seen.has("night-verb")) seen.add("night-card");
        else {
          seen.add("night-verb");
          await arm(verb, "the night's action");
        }
        if (first && capture) {
          await shot(page, `${label}-4-night`);
          await fits(page, `${label} night`);
        }
        await targets(page).first().click();
        const title = await question(page, /^.+(을|를|의 정체를) (습격하|암살하|염탐하|기찰하|지키|점치)겠소\?$/, `${label} night`);
        sentences.add(title.replace(/^\S+?(을|를|의) /, "X$1 "));
        if (first && capture) {
          await shot(page, `${label}-4b-night-ask`);
          await fits(page, `${label} night question`);
        }
        await asked(page).locator("button.is-main").click();
        await sealed(page, /^(습격|암살|기찰|지킴|점괘|염탐)$/, `${label} night`, first && capture ? `${label}-4c-night-seal` : "");
      } else {
        if (first && capture) {
          await shot(page, `${label}-4-night`);
          await fits(page, `${label} night`);
        }
        // Nothing to do tonight: nothing to press, and a game alone dawns by
        // itself a moment later (2026-12-18: no 밤을 보낸다).
        assert.equal(await dockButton(page, "밤을 보낸다").count(), 0, `${label}: no 밤을 보낸다`);
        await dock(page).getByText("날이 밝기를 기다리오").waitFor();
        await page.waitForFunction(() => document.querySelector(".yongmo-table")?.getAttribute("data-phase") !== "night", null, { timeout: 8000 });
      }
      if (first && capture) {
        await page.locator(".yongmo-news").waitFor();
        await page.waitForTimeout(500);
        await shot(page, `${label}-5-dawn`);
      }
    } else if (now === "talk") {
      const suspect = dockButton(page, "수상하다");
      if (await suspect.count()) {
        // The steps of the day stand in order, and the one now is marked.
        assert.equal(await dock(page).locator(".yongmo-steps [aria-current='step']").textContent(), "공론", `${label}: the steps mark the talk`);
        if (first) {
          await page.waitForTimeout(3000);
          if (capture) {
            await shot(page, `${label}-6-talk`);
            await fits(page, `${label} talk`);
          }
          // A portrait first: the question offers both answers in whole sentences.
          // It opens from the keyboard, keeps Tab inside, and Escape hands the
          // focus back to the portrait. Neither answer is given for the player:
          // 말한다 and 취소 stay grey and shut until one is pressed.
          const seat = targets(page).first();
          await seat.focus();
          await page.keyboard.press("Enter");
          await question(page, /^.+(을|를) 어떻게 말하겠소\?$/, `${label} talk`);
          sentences.add("X을/를 어떻게 말하겠소?");
          await shut(asked(page), ["말한다", "취소"], `${label} talk question`);
          await asked(page).getByRole("button", { name: "수상하다", exact: true }).click();
          const accuse = await asked(page).locator("h2").textContent();
          assert.match(accuse, /^.+(이|가) 수상하다고 말하겠소\?$/, `${label}: the question reads "${accuse}"`);
          sentences.add("X이/가 수상하다고 말하겠소?");
          await asked(page).getByRole("button", { name: "믿는다", exact: true }).click();
          const trust = await asked(page).locator("h2").textContent();
          assert.match(trust, /^.+(을|를) 믿는다고 말하겠소\?$/, `${label}: the question reads "${trust}"`);
          assert.equal(trust.replace(/(을|를) 믿는다고.*$/, ""), accuse.replace(/(이|가) 수상하다고.*$/, ""), `${label}: both questions name the same person`);
          sentences.add("X을/를 믿는다고 말하겠소?");
          assert.equal(await asked(page).getByRole("button", { name: "말한다", exact: true }).count(), 1);
          if (capture) {
            await shot(page, `${label}-6b-ask`);
            await fits(page, `${label} talk question`);
          }
          for (let tab = 0; tab < 5; tab += 1) await page.keyboard.press("Tab");
          assert.ok(
            await page.evaluate(() => document.querySelector(".yongmo-ask-card").contains(document.activeElement)),
            `${label}: Tab stays inside the question`,
          );
          await page.keyboard.press("Escape");
          await asked(page).waitFor({ state: "detached" });
          await page.waitForFunction(() => document.activeElement?.closest(".yongmo-seats"));
          assert.ok(await seat.evaluate((node) => node === document.activeElement), `${label}: Escape gives the focus back to the portrait`);
          assert.equal(await phase(page), "talk", `${label}: Escape leaves the table as it was`);
          await dockButton(page, "신분 밝히기").click();
          // No role is named for the player: 밝힌다 and 돌아간다 wait for one.
          await shut(dock(page), ["밝힌다", "돌아간다"], `${label} claim`);
          if (capture) {
            await shot(page, `${label}-7-claim`);
            await fits(page, `${label} claim`);
          }
          await dock(page).locator(".yongmo-buttons.is-choice button").first().click();
          await dockButton(page, "돌아간다").click();
        }
        // The longest row of choices: a shaman telling what a fallen neighbour was.
        if (
          capture &&
          !seen.has("shaman") &&
          (await page.locator(".yongmo-seats .yongmo-stamp").count())
        ) {
          await dockButton(page, "신분 밝히기").click();
          const shaman = dockButton(page, "무당");
          if (await shaman.count()) {
            seen.add("shaman");
            await shaman.click();
            await targets(page).first().click();
            await question(page, /^.+의 정체를 무엇이라 밝히겠소\?$/, `${label} shaman`);
            sentences.add("X의 정체를 무엇이라 밝히겠소?");
            await shut(asked(page), ["밝힌다", "취소"], `${label} shaman`);
            await asked(page).locator(".yongmo-buttons.is-choice button").last().click();
            assert.match(await asked(page).locator("h2").textContent(), /^.+(이|가) .+(이었|였)다고 밝히겠소\?$/, `${label}: the shaman's sentence`);
            sentences.add("X이/가 Y이었다고/였다고 밝히겠소?");
            await shot(page, `${label}-7b-shaman`);
            await fits(page, `${label} shaman claim`);
            await confirm("취소");
          } else {
            // No shaman in this game: 돌아간다 opens once a role is named.
            await shut(dock(page), ["돌아간다"], `${label} claim without a shaman`);
            await dock(page).locator(".yongmo-buttons.is-choice button").first().click();
          }
          await dockButton(page, "돌아간다").click();
        }
        // The action first: 수상하다 lights the portraits, a tap asks, 말한다 says it.
        await arm(suspect, "수상하다");
        await targets(page).first().click();
        await question(page, /^.+(이|가) 수상하다고 말하겠소\?$/, `${label} talk`);
        await confirm("말한다");
        assert.equal(await dock(page).locator(".yongmo-acts").count(), 0, `${label}: once said, the choices give way`);
      }
      await dockButton(page, "지목으로").click();
    } else if (now === "vote") {
      if (await targets(page).count()) {
        if (first && capture) {
          await shot(page, `${label}-8-vote`);
          await fits(page, `${label} vote`);
        }
        if (step % 2) await arm(dockButton(page, "도적 지목"), "도적 지목");
        await targets(page).first().click();
        await question(page, /^.+(을|를) 도적으로 지목하겠소\?$/, `${label} vote`);
        sentences.add("X을/를 도적으로 지목하겠소?");
        if (first && capture) {
          await shot(page, `${label}-8b-vote-ask`);
          await fits(page, `${label} vote question`);
        }
        await confirm("지목한다");
        await sealed(page, /^지목$/, `${label} vote`, first && capture ? `${label}-8c-vote-seal` : "");
      } else await main.click();
      if (first && capture) {
        await page.locator(".yongmo-news").waitFor();
        await page.waitForTimeout(500);
        await shot(page, `${label}-9-tally`);
        await fits(page, `${label} tally`);
      }
    } else if (now === "plea") {
      const mine = dockButton(page, "신분 밝히기");
      if (await mine.count()) {
        // This seat is the accused: its last word is a statement like any other.
        if (capture) {
          await shot(page, `${label}-10-my-plea`);
          await fits(page, `${label} my plea`);
        }
        await mine.click();
        await shut(dock(page), ["밝힌다", "돌아간다"], `${label} plea claim`);
        await dock(page).locator(".yongmo-buttons.is-choice button").first().click();
        await dockButton(page, "밝힌다").click();
        seen.add("pleaded");
      } else {
        await main.waitFor();
        // A fallen player only watches: the plea then stands over the accused and in the record.
        const watching = await dock(page).getByText("남은 사람들을 지켜보는 중이오").count();
        if (capture && !watching && !seen.has("plea-shot")) {
          seen.add("plea-shot");
          assert.equal(await page.locator(".yongmo-seats .is-accused").count(), 1);
          assert.equal(await dock(page).locator(".yongmo-plea").count(), 1, "the plea is shown where the choice is made");
          await shot(page, `${label}-10-plea`);
          await fits(page, `${label} plea`);
        }
        await main.click();
      }
    } else if (now === "judge") {
      const jail = dockButton(page, "처형");
      if (await jail.count()) {
        if (first && capture) {
          await shot(page, `${label}-11-judge`);
          await fits(page, `${label} judge`);
        }
        const free = !(step % 3);
        await (free ? dockButton(page, "석방") : jail).click();
        await question(page, free ? /^.+(을|를) 석방하겠소\?$/ : /^.+(을|를) 처형하겠소\?$/, `${label} judge`);
        sentences.add(free ? "X을/를 석방하겠소?" : "X을/를 처형하겠소?");
        if (first && capture) {
          await shot(page, `${label}-11b-judge-ask`);
          await fits(page, `${label} judge question`);
        }
        await confirm(free ? "석방한다" : "처형한다");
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
  const result = await dock(page).locator("h2").textContent();
  assert.match(result, /마을이 도적을 모두 잡았소|도적이 마을을 차지했소|배신자가 홀로 살아남았소/);
  // The end: every seat a slanted strip in one row, the winners in the middle
  // in their side's colour and the rest grey, struck down from the middle out.
  await checkStrips(page, label, size);
  if (capture) {
    await shot(page, `${label}-13-end`);
    await fits(page, `${label} end`);
  }
  seen.delete("night-verb");
  seen.delete("night-card");
  seen.delete("plea-shot");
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
// A room's table with a stand-in session on a clock: the disc beside the day's
// name, the call to come back, a seat a bot keeps, and this seat's own absence.
/** The colour of the disc at three hands of the clock, read off its picture. */
const disc = async (page) => {
  const png = await page.locator(".yongmo-clock").screenshot();
  const colours = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const at = (degrees) => {
      const radius = image.width * 0.28;
      const angle = (degrees * Math.PI) / 180;
      const x = Math.round(image.width / 2 + radius * Math.sin(angle));
      const y = Math.round(image.height / 2 - radius * Math.cos(angle));
      const [r, g, b] = context.getImageData(x, y, 1, 1).data;
      return { r, g, b };
    };
    return { 20: at(20), 150: at(150), 300: at(300) };
  }, png.toString("base64"));
  const tone = ({ r, g, b }) =>
    r + g + b < 240
      ? "ink"
      : r > 215 && b > 180
        ? "paper"
        : r - b > 70 && r > 150
          ? "ochre"
          : `rgb(${r},${g},${b})`;
  return Object.fromEntries(Object.entries(colours).map(([hand, colour]) => [hand, tone(colour)]));
};
/** Said before anything else wherever students write to each other (2026-12-15). */
const RECORD_NOTICE =
  "이 방에서 쓰는 글은 모두 서버에 기록되며, 선생님이 확인할 수 있습니다. 친구에게 욕설이나 폭언을 하면 생활지도 대상이 됩니다. 서로 존중하며 대화해 주세요.";
/** A choice stands stamped on the chosen portrait a moment, then it is answered. */
const sealed = async (page, mark, label, name = "") => {
  const seal = page.locator(".yongmo-seats .yongmo-seal:not(.is-mate)");
  await seal.waitFor();
  assert.match(await seal.textContent(), mark, `${label}: the chosen portrait is stamped`);
  if (name) {
    await page.waitForTimeout(500);
    await shot(page, name);
  }
  await seal.waitFor({ state: "detached" });
};
const botTags = (page) =>
  page.locator(".yongmo-seats .yongmo-bot-tag").allTextContents();
const calls = (page) => page.evaluate(() => window.yongmoQA.calls.slice());
/** The end's strips: one row, winners in the middle, colour against grey, the middle struck first, every role whole, tall portraits. */
const checkStrips = async (page, label, size) => {
  const strips = await page.evaluate(() =>
    [...document.querySelectorAll(".yongmo-result-list > li")].map((row) => {
      const strip = row.querySelector(".yongmo-result-strip"), role = row.querySelector(".yongmo-result-role");
      return {
        role: role?.textContent || "",
        won: row.classList.contains("is-won"),
        tone: getComputedStyle(strip).backgroundColor + getComputedStyle(strip).borderTopColor,
        face: getComputedStyle(row.querySelector(".yongmo-face")).filter,
        top: row.offsetTop,
        delay: Math.round(parseFloat(getComputedStyle(row).animationDelay) * (getComputedStyle(row).animationDelay.endsWith("ms") ? 1 : 1000)),
        slant: getComputedStyle(strip).transform,
        roleWidth: role.getBoundingClientRect().width,
        room: strip.clientWidth,
        src: row.querySelector(".yongmo-face").getAttribute("src"),
      };
    }),
  );
  assert.equal(strips.length, size, `${label}: every seat is on the result`);
  assert.ok(strips.every((strip) => strip.role), `${label}: every role is shown at the end`);
  assert.ok(strips.some((strip) => strip.won) && strips.some((strip) => !strip.won), `${label}: winners and losers both stand`);
  assert.equal(new Set(strips.map((strip) => strip.top)).size, 1, `${label}: the strips stand in one row`);
  assert.ok(strips.every((strip) => strip.slant !== "none"), `${label}: the strips lean`);
  const winTones = new Set(strips.filter((strip) => strip.won).map((strip) => strip.tone));
  const loseTones = new Set(strips.filter((strip) => !strip.won).map((strip) => strip.tone));
  assert.equal([...winTones].some((tone) => loseTones.has(tone)), false, `${label}: a winner's strip is coloured unlike a loser's`);
  assert.ok(strips.filter((strip) => !strip.won).every((strip) => /grayscale/.test(strip.face)), `${label}: the losers are greyed`);
  const won = strips.map((strip, index) => (strip.won ? index : -1)).filter((index) => index >= 0);
  assert.equal(won.at(-1) - won[0] + 1, won.length, `${label}: the winners stand together`);
  const middle = (strips.length - 1) / 2, mean = won.reduce((sum, index) => sum + index, 0) / won.length;
  assert.ok(Math.abs(mean - middle) <= 0.5, `${label}: the winners stand in the middle (${mean} vs ${middle})`);
  // One after another from the middle outward, the left of each pair first,
  // with no place in the line left empty (an odd middle lands alone).
  const away = (index) => Math.abs(index - middle);
  const turns = strips.map((_, index) =>
    strips.length % 2
      ? 2 * away(index) - (index < middle ? 1 : 0)
      : 2 * Math.floor(away(index)) + (index > middle ? 1 : 0));
  assert.deepEqual([...turns].sort((a, b) => a - b), strips.map((_, index) => index), `${label}: every turn is taken once`);
  strips.forEach((strip, index) =>
    assert.equal(
      strip.delay,
      450 + turns[index] * 90,
      `${label}: strip ${index} strikes in its turn from the middle`,
    ));
  assert.ok(strips.every((strip) => /-hd\.webp$/.test(strip.src)), `${label}: the strips use the tall portraits`);
  assert.ok(strips.every((strip) => strip.roleWidth <= strip.room + 6), `${label}: every role fits its strip (${strips.map((strip) => `${Math.round(strip.roleWidth)}/${strip.room}`).join(" ")})`);
};
const roomTable = async () => {
  // 20s phases opened 6s ago: 30% gone, the late warning still far off.
  const clock = "total=20000&elapsed=6000";
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
    [844, 390],
    // A narrow window or small tablet: the full top row with the disc.
    [700, 900],
    [320, 640],
  ]) {
    const screen = `${width}x${height}`;
    if (process.env.YONGMO_SCREEN && process.env.YONGMO_SCREEN !== screen) continue;
    // Night: the disc is black on hanji and eats away clockwise from twelve.
    {
      const page = await open(width, height, `?table&${clock}`);
      const timer = page.locator(".yongmo-phase .yongmo-clock[role=timer]");
      await timer.waitFor();
      assert.match(await timer.getAttribute("aria-label"), /^1[34]초 남음$/, `${screen}: the disc says the seconds left`);
      assert.equal(await page.locator(".yongmo-clock.is-night").count(), 1, `${screen}: the night disc`);
      const early = await disc(page);
      assert.deepEqual(early, { 20: "paper", 150: "ink", 300: "ink" }, `${screen}: the night disc is black where time is left`);
      await page.waitForTimeout(3500);
      const later = await disc(page);
      assert.deepEqual(later, { 20: "paper", 150: "paper", 300: "ink" }, `${screen}: the black part shrinks clockwise`);
      assert.deepEqual((await botTags(page)).sort(), ["비움", "허수아비", "허수아비", "허수아비", "허수아비", "허수아비", "허수아비"], `${screen}: a seat kept for an absent player says 비움`);
      // A room's night runs its whole clock: nothing offers to cut it short.
      assert.equal(await dock(page).getByRole("button", { name: /넘긴다|결과 바로 보기|넘어가자/ }).count(), 0, `${screen}: no skipping the night in a room`);
      await shot(page, `table-${screen}-night`);
      await fits(page, `room ${screen} night`);
      await page.close();
    }
    // A room's night: everyone writes first, in the record's place, and the
    // night's choice opens once something is written. The constable notes a
    // guess for itself; a bandit whispers with its mate.
    for (const mode of ["notes", "den"]) {
      const label = `${screen} ${mode}`;
      const page = await open(width, height, `?table&talk=${mode}&${clock}`);
      const panel = page.locator(".yongmo-log.is-talk");
      await panel.waitFor();
      assert.equal(await page.locator(".yongmo-log").count(), 1, `${label}: the writing takes the record's place`);
      assert.equal(
        await panel.locator("h2").textContent(),
        mode === "den" ? "한패 귓속말한패만 보오" : "오늘 밤 짐작나만 보오",
        `${label}: who will read it is said`,
      );
      assert.equal(
        await dock(page).locator("h2").textContent(),
        mode === "den" ? "한패에게 먼저 귓속말하시오" : "오늘 밤 짐작을 먼저 적으시오",
        `${label}: the dock asks for a line first`,
      );
      const open_ = () => dock(page).locator(".yongmo-dock-act button:not(:disabled)").count();
      assert.equal(await open_(), 0, `${label}: nothing is chosen before writing`);
      assert.equal(await targets(page).count(), 0, `${label}: no seat can be picked before writing`);
      if (mode === "den")
        assert.deepEqual(await panel.locator("ol p").allTextContents(), [RECORD_NOTICE, "삼월포졸부터 치세"], `${label}: the notice of the record comes first, then the mate's whisper under its name`);
      await fits(page, `room ${label} before writing`);
      const field = panel.getByRole("textbox");
      assert.equal(await field.getAttribute("maxlength"), "40");
      // The prompt in the empty field is read whole.
      const prompt = await field.evaluate((node) => {
        const probe = document.createElement("span");
        const style = getComputedStyle(node);
        probe.style.font = style.font;
        probe.style.position = "absolute";
        probe.style.whiteSpace = "pre";
        probe.textContent = node.placeholder;
        document.body.append(probe);
        const width = probe.getBoundingClientRect().width;
        probe.remove();
        return { width, room: node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
      });
      assert.ok(prompt.width <= prompt.room, `${label}: the field's prompt is not cut (${Math.round(prompt.width)} > ${Math.round(prompt.room)})`);
      // No count of the night (2026-12-18: 밤을 보낸다 is gone).
      assert.equal(await panel.locator(".yongmo-asked").count(), 0, `${label}: no count of the night`);
      await field.fill("  돌쇠가   수상하오 ");
      await field.press("Enter");
      await panel.locator("p.is-mine").waitFor();
      assert.deepEqual(await calls(page), ["talk:돌쇠가 수상하오"], `${label}: one plain line is sent`);
      assert.equal(await panel.locator("p.is-mine").textContent(), "나돌쇠가 수상하오");
      assert.equal(await field.inputValue(), "", `${label}: the field is cleared`);
      assert.ok(await field.evaluate((node) => node === document.activeElement), `${label}: the field keeps the focus for the next line`);
      assert.ok((await open_()) > 0, `${label}: the night's choice opens`);
      // The constable may now pick a seat to look into; the bandit sees its mate.
      // The bandit raids from the first night; its mate is marked on the portrait.
      assert.ok((await targets(page).count()) > 0, `${label}: seats can be picked`);
      if (mode === "den") {
        assert.equal(await dock(page).locator("h2").textContent(), "누구를 습격하겠소?", `${label}: the first night's raid is asked`);
        assert.equal(await page.locator(".yongmo-seats > li").filter({ hasText: "삼월" }).locator(".yongmo-tags b").first().textContent(), "한패", `${label}: the mate is marked`);
      }
      await shot(page, `table-${screen}-night-${mode}`);
      await fits(page, `room ${label} written`);
      // Once written, the day's record may be read again and the writing brought back.
      const heading = panel.locator("h2");
      const line = await heading.evaluate((node) => ({ need: node.scrollWidth, room: node.clientWidth }));
      assert.ok(line.need <= line.room + 1, `${label}: the heading and its switch stay on one line (${line.need} > ${line.room})`);
      await heading.getByRole("button", { name: "공론 기록" }).click();
      const record = page.locator('.yongmo-log[aria-label="공론 기록"]');
      await record.waitFor();
      assert.equal(await page.locator(".yongmo-log").count(), 1, `${label}: one box at a time`);
      assert.ok((await open_()) > 0, `${label}: the night's choice stays open while the record is read`);
      await fits(page, `room ${label} record`);
      await record.getByRole("button", { name: mode === "den" ? "귓속말" : "짐작" }).click();
      await panel.waitFor();
      assert.equal(await panel.locator("p.is-mine").textContent(), "나돌쇠가 수상하오", `${label}: the writing comes back as it was`);
      await page.close();
    }
    // A mole's look is answered at once: found, the bandit is its mate that night.
    {
      const page = await open(width, height, `?table&look&${clock}`);
      const title = dock(page).locator("h2");
      await title.waitFor();
      assert.match(await title.textContent(), /^염탐: 삼월(은|는) 도적이오\. 이제 한패요$/, `${screen}: the mole learns at once`);
      assert.equal(await dock(page).locator(".yongmo-dock-act button").count(), 0, `${screen}: one look a night`);
      assert.equal(await page.locator(".yongmo-seats > li").filter({ hasText: "삼월" }).locator(".yongmo-tags b").first().textContent(), "한패", `${screen}: the bandit is marked as its mate`);
      await fits(page, `room ${screen} look`);
      await page.close();
    }
    // The bandit hears of it the same night, its new partner marked on the portrait.
    {
      const page = await open(width, height, `?table&talk=den&joined&${clock}`);
      const panel = page.locator(".yongmo-log.is-talk");
      await panel.getByRole("textbox").fill("왔구려");
      await panel.getByRole("textbox").press("Enter");
      await panel.locator("p.is-mine").waitFor();
      const news = dock(page).locator(".yongmo-secret");
      assert.match(await news.textContent(), /^끄나풀 .+(이|가) 한패로 붙었소\.$/, `${screen}: the bandit is told of the mole at night`);
      assert.equal(await page.locator(".yongmo-seats .yongmo-tags b", { hasText: "끄나풀·한패" }).count(), 1, `${screen}: the mole is marked`);
      if (width === 390 || width === 1280) await shot(page, `table-${screen}-night-joined`);
      await fits(page, `room ${screen} joined`);
      await page.close();
    }
    // A bandit who has chosen may change it, to settle on the partner's choice.
    {
      const page = await open(width, height, `?table&talk=den&chosen&${clock}`);
      const title = dock(page).locator("h2");
      await title.waitFor();
      assert.match(await title.textContent(), /^.+(을|를) 습격하기로 했소$/, `${screen}: the choice stands`);
      const said = await dock(page).locator("p", { hasText: /^한패 / }).textContent();
      const [, partnerChoice] = said.match(/^한패 \S+ (\S+?)(?:을|를) 골랐소\.$/) || [];
      assert.ok(partnerChoice, `${screen}: the partner's choice is in view after choosing (${said})`);
      // Both choices are stamped on the portraits: this seat's in red, the partner's smaller in ink (2026-12-15).
      assert.deepEqual(await page.locator(".yongmo-seats .yongmo-seal").evaluateAll((seals) => seals.map((seal) => [seal.textContent, seal.classList.contains("is-mate")])),
        [["습격", false], ["한패", true]], `${screen}: the chosen portraits are stamped (this seat's choice sits first)`);
      if (width === 390 || width === 1280) await shot(page, `table-${screen}-night-chosen`);
      const change = dockButton(page, "바꾼다");
      await change.click();
      assert.equal(await change.getAttribute("aria-pressed"), "true");
      assert.equal(await title.textContent(), "누구를 습격하겠소?", `${screen}: changing asks again`);
      await fits(page, `room ${screen} rechoose`);
      if (width === 390 || width === 1280) await shot(page, `table-${screen}-night-rechoose`);
      await targets(page).filter({ hasText: partnerChoice }).first().click();
      await question(page, new RegExp(`^${partnerChoice}(을|를) 습격하겠소\\?$`), `room ${screen} rechoose`);
      await asked(page).getByRole("button", { name: "습격한다", exact: true }).click();
      const sent = await calls(page);
      assert.equal(sent.length, 1, `${screen}: one change is sent`);
      assert.match(sent[0], /^act:\d+$/);
      await page.close();
    }
    // Nine seats and more talk freely by day, in the record itself. The first
    // time, the notice that it is kept and who reads it covers the whole box,
    // and the field opens only once it is agreed to (2026-12-18).
    {
      const label = `${screen} chat`;
      const page = await open(width, height, `?table=day&chat&${clock}`);
      const record = page.locator('.yongmo-log[aria-label="공론 기록"]');
      await record.waitFor();
      const agree = record.locator(".yongmo-agree");
      await agree.waitFor();
      const field = record.getByRole("textbox", { name: "모두에게 할 말" });
      assert.equal(await field.count(), 0, `${label}: no field before the notice is agreed to`);
      assert.equal(await agree.locator("p").textContent(), RECORD_NOTICE, `${label}: the notice is the warning`);
      const cover = await agree.evaluate((node) => {
        const own = node.getBoundingClientRect(), box = node.closest(".yongmo-log").getBoundingClientRect();
        const button = node.querySelector("button").getBoundingClientRect(), text = node.querySelector("p");
        const near = (a, b) => Math.abs(a - b) < 1;
        return {
          covers: near(own.top, box.top) && near(own.bottom, box.bottom) && near(own.left, box.left) && near(own.right, box.right),
          button: Math.round(button.height),
          size: parseFloat(getComputedStyle(text).fontSize),
          wide: text.scrollWidth - text.clientWidth,
          // The whole notice and its button in view, or reached by scrolling the cover.
          scrolls: node.scrollHeight - node.clientHeight,
        };
      });
      checks.push(`${label}: the notice covers the box (${JSON.stringify(cover)})`);
      assert.ok(cover.covers && cover.button >= 44 && cover.size >= 12 && cover.wide <= 1, `${label}: the notice covers the whole box ${JSON.stringify(cover)}`);
      await shot(page, `table-${screen}-chat-agree`);
      await fits(page, `room ${label} agree`);
      await agree.getByRole("button", { name: "동의합니다" }).click();
      await field.waitFor();
      assert.equal(await agree.count(), 0, `${label}: agreed, the notice is gone`);
      assert.equal(await record.locator("ol > li").first().textContent(), `알림${RECORD_NOTICE}`, `${label}: the notice stays first in the record`);
      assert.deepEqual(await record.locator("p.is-chat").allTextContents(), ["돌쇠다들 간밤에 무엇을 하셨소?"], `${label}: another's line under its name`);
      // What people write is a plain line like what they say; only notices wear a band.
      const plain = await record.locator("p.is-chat").first().evaluate((node) => {
        const style = getComputedStyle(node);
        return { background: style.backgroundColor, rule: style.borderLeftWidth, pad: style.paddingLeft };
      });
      assert.deepEqual(plain, { background: "rgba(0, 0, 0, 0)", rule: "0px", pad: "0px" }, `${label}: a written line has no band`);
      assert.equal(await field.getAttribute("maxlength"), "40");
      const prompt = await field.evaluate((node) => {
        const probe = document.createElement("span");
        const style = getComputedStyle(node);
        Object.assign(probe.style, { font: style.font, position: "absolute", whiteSpace: "pre" });
        probe.textContent = node.placeholder;
        document.body.append(probe);
        const width = probe.getBoundingClientRect().width;
        probe.remove();
        return { text: node.placeholder, width, room: node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
      });
      assert.equal(prompt.text, "한마디 (15줄 남음)");
      assert.ok(prompt.width <= prompt.room, `${label}: the field's prompt is not cut (${Math.round(prompt.width)} > ${Math.round(prompt.room)})`);
      const room = await record.evaluate((node) => {
        const list = node.querySelector("ol").getBoundingClientRect();
        return Math.round(list.height / parseFloat(getComputedStyle(node.querySelector("p.is-chat")).lineHeight));
      });
      assert.ok(room >= 2, `${label}: the record keeps room above the field (${room} lines)`);
      await fits(page, `room ${label} before writing`);
      await field.fill("  나는   집에 있었소 ");
      await field.press("Enter");
      await record.locator("p.is-chat.is-mine").waitFor();
      assert.deepEqual(await calls(page), ["chat:나는 집에 있었소"], `${label}: one plain line is sent`);
      assert.equal(await field.inputValue(), "", `${label}: the field is cleared`);
      assert.equal(await field.getAttribute("placeholder"), "한마디 (14줄 남음)");
      const end = await record.locator("ol").evaluate((node) => Math.round(node.scrollHeight - node.scrollTop - node.clientHeight));
      assert.ok(end <= 2, `${label}: the record moves on to the new line (${end}px short)`);
      // Each line stands where it was said: before and after the day's statement.
      const order = await record.locator("ol p").allTextContents();
      const at = (text) => order.findIndex((line) => line.includes(text));
      assert.ok(at("다들 간밤에") < at("수상하오") && at("수상하오") < at("집에 있었소"), `${label}: lines and statements run in the order said ${JSON.stringify(order)}`);
      await shot(page, `table-${screen}-chat`);
      // A second press that comes before the button can grey sends nothing.
      await field.fill("두 번 눌렀소");
      await record.locator(".yongmo-talk button[type=submit]").evaluate((button) => {
        button.click();
        button.click();
      });
      await record.locator("p.is-chat.is-mine", { hasText: "두 번 눌렀소" }).waitFor();
      await page.waitForTimeout(300);
      assert.deepEqual((await calls(page)).filter((call) => call.startsWith("chat:")), ["chat:나는 집에 있었소", "chat:두 번 눌렀소"], `${label}: a double press sends the line once`);
      // The field empties as the line goes out, not at the answer; a refused
      // line comes back (user's report, 2026-12-18: a sent line stayed and went twice).
      await field.fill("막힌 말");
      await field.press("Enter");
      assert.equal(await field.inputValue(), "", `${label}: emptied as it goes`);
      await page.waitForFunction(() => document.querySelector(".yongmo-talk.is-chat textarea")?.value === "막힌 말", null, { timeout: 3000 });
      await field.fill("");
      // A syllable still being put together goes out with the line, and none of it comes back.
      await field.fill("안녕하세");
      const ime = await page.context().newCDPSession(page);
      await ime.send("Input.imeSetComposition", { text: "요", selectionStart: 1, selectionEnd: 1 });
      await record.locator(".yongmo-talk.is-chat").evaluate((form) => form.requestSubmit());
      await record.locator("p.is-chat.is-mine", { hasText: "안녕하세요" }).waitFor();
      await page.waitForTimeout(300);
      assert.equal(await field.inputValue(), "", `${label}: nothing of the line is left in the field`);
      assert.deepEqual((await calls(page)).filter((call) => call.startsWith("chat:")).slice(2), ["chat:막힌 말", "chat:안녕하세요"], `${label}: the whole line went once`);
      assert.ok(await field.evaluate((node) => node === document.activeElement), `${label}: the field keeps the focus`);
      await ime.detach();
      // The statements of the day are still chosen in the dock.
      assert.ok((await dock(page).locator("button:not(:disabled)").count()) > 0, `${label}: the day's statements stay open`);
      await fits(page, `room ${label} written`);
      await page.close();
    }
    // The fallen have two tabs, the record and their own talk, and falling
    // opens their talk (2026-12-18). Its lines are plain, the field under them.
    // A long line wraps in the field.
    {
      const page = await open(width, height, `?table=day&ghost&${clock}`);
      const record = page.locator('.yongmo-log[aria-label="저승 이야기"]');
      await record.waitFor();
      assert.equal(await page.locator(".yongmo-log").count(), 1, `${screen}: one box for the record and the talk`);
      const tabs = record.getByRole("tab");
      assert.deepEqual(await tabs.allTextContents(), ["공론 기록", "저승"], `${screen}: the record and the fallen's talk are two tabs`);
      assert.deepEqual(await tabs.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-selected"))), ["false", "true"], `${screen}: falling opens the fallen's talk`);
      const heading = await record.locator("h2").evaluate((node) => ({
        need: node.scrollWidth,
        room: node.clientWidth,
        tabs: Array.from(node.querySelectorAll("[role=tab]"), (tab) => Math.round(tab.getBoundingClientRect().height)),
      }));
      assert.ok(heading.need <= heading.room + 1 && heading.tabs.every((height) => height >= 44), `${screen}: the tabs stay on one line, each easy to tap ${JSON.stringify(heading)}`);
      // The fallen's talk is on black in light letters, apart from the day's
      // talk on the paper (2026-12-18); the words, the names and the tabs all read clearly.
      const ghostInk = await record.evaluate((node) => {
        const luminance = (color) => {
          const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map((value) => {
            const channel = Number(value) / 255;
            return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const ground = luminance(getComputedStyle(node).backgroundColor);
        const contrast = (element) => {
          const ink = luminance(getComputedStyle(element).color);
          return Math.round(((Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05)) * 10) / 10;
        };
        const line = node.querySelector("ol > li:not(.yongmo-record-notice) p");
        return { ground: Math.round(ground * 1000) / 1000, image: getComputedStyle(node).backgroundImage, text: contrast(line), name: contrast(line.querySelector("b")),
          tabs: Array.from(node.querySelectorAll("[role=tab]"), contrast) };
      });
      assert.ok(ghostInk.ground < 0.02 && ghostInk.image === "none" && ghostInk.text >= 7 && ghostInk.name >= 4.5 && ghostInk.tabs.every((ratio) => ratio >= 4.5),
        `${screen}: the fallen's talk is light on black ${JSON.stringify(ghostInk)}`);
      const lastSaid = () => record.locator("li").last().locator("p").last();
      assert.deepEqual(await record.locator("ol > li:not(.yongmo-record-notice) p").allTextContents(), ["끝순억울하오"], `${screen}: the word of the fallen, plain, under its name`);
      const field = record.getByRole("textbox", { name: "죽은 이에게 할 말" });
      const prompt = await field.evaluate((node) => {
        const probe = document.createElement("span");
        const style = getComputedStyle(node);
        Object.assign(probe.style, { font: style.font, position: "absolute", whiteSpace: "pre" });
        probe.textContent = node.placeholder;
        document.body.append(probe);
        const width = probe.getBoundingClientRect().width;
        probe.remove();
        return { width, room: node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
      });
      assert.ok(prompt.width <= prompt.room, `${screen}: the fallen's prompt is not cut (${Math.round(prompt.width)} > ${Math.round(prompt.room)})`);
      // At least two lines of the record show above the field.
      const room = await record.evaluate((node) => {
        const list = node.querySelector("ol").getBoundingClientRect();
        return Math.round(list.height / parseFloat(getComputedStyle(node.querySelector("p")).lineHeight));
      });
      assert.ok(room >= 2, `${screen}: the record keeps room above the field (${room} lines)`);
      await fits(page, `room ${screen} fallen`);
      const long = "어젯밤 돌쇠가 개똥이네 집 앞에서 오래 서성이는 걸 내가 보았소";
      await field.fill(long);
      // Nothing runs off the side; the field grows to its rows (then scrolls) and stays in the box.
      const wrapped = await field.evaluate((node) => {
        const own = node.getBoundingClientRect(), box = node.closest(".yongmo-log").getBoundingClientRect(), form = node.form.getBoundingClientRect();
        return { value: node.value, wide: node.scrollWidth - node.clientWidth, tall: node.scrollHeight - node.clientHeight, capped: Math.abs(own.height - parseFloat(getComputedStyle(node).maxHeight)) < 1.5, inside: form.bottom <= box.bottom + 0.5 };
      });
      assert.ok(wrapped.value === long && wrapped.wide <= 1 && (wrapped.tall <= 1 || wrapped.capped) && wrapped.inside, `${screen}: a long line wraps and shows whole ${JSON.stringify(wrapped)}`);
      await fits(page, `room ${screen} fallen long line`);
      if (width === 390 || width === 1280) await shot(page, `table-${screen}-fallen-typing`);
      await field.press("Enter");
      await record.locator("p.is-mine").waitFor();
      assert.deepEqual(await calls(page), [`ghost:${long}`], `${screen}: one line goes to the fallen`);
      assert.equal(await lastSaid().textContent(), `나${long}`, `${screen}: the new line comes last`);
      assert.equal(await field.inputValue(), "");
      assert.ok(await field.evaluate((node) => node === document.activeElement && node.getBoundingClientRect().height < 46), `${screen}: the field keeps the focus and shrinks back`);
      await fits(page, `room ${screen} fallen talk`);
      if (width === 390 || width === 1280) await shot(page, `table-${screen}-fallen`);
      // The record's tab: the day as the living read it, none of the fallen's
      // words, nothing to write; and back again.
      await tabs.first().click();
      const day = page.locator('.yongmo-log[aria-label="공론 기록"]');
      await day.waitFor();
      assert.notEqual(await day.evaluate((node) => getComputedStyle(node).backgroundImage), "none", `${screen}: the record's tab keeps the paper`);
      assert.equal((await day.locator("ol").textContent()).includes("억울하오"), false, `${screen}: the record holds no word of the fallen`);
      assert.ok((await day.locator("ol").textContent()).includes("수상하오"), `${screen}: the record holds the day`);
      assert.equal(await day.getByRole("textbox").count(), 0, `${screen}: nothing to write on the record's tab`);
      await fits(page, `room ${screen} fallen record`);
      if (width === 390 || width === 1280) await shot(page, `table-${screen}-fallen-record`);
      await day.getByRole("tab", { name: "저승" }).click();
      await record.waitFor();
      assert.equal(await lastSaid().textContent(), `나${long}`, `${screen}: the talk is as it was`);
      await page.close();
    }
    // A tapped strip shows as drawn at once, before the server answers, and
    // goes back only if it is refused (2026-12-18: the draw lagged).
    if (width === 390) {
      const page = await open(width, height, `?table=draw&${clock}`);
      const strip = page.getByRole("button", { name: "4번 투전 뽑기" });
      await strip.click();
      const mine = page.locator(".yongmo-strips li.is-mine");
      await mine.waitFor({ timeout: 500 });
      assert.deepEqual([await mine.count(), await mine.evaluate((node) => [...node.parentNode.children].indexOf(node))], [1, 3], `${screen}: the tapped strip is drawn at once`);
      assert.equal(await page.locator(".yongmo-draw h2").textContent(), "패가 정해지고 있소", `${screen}: the draw waits on the others`);
      assert.equal(await page.locator(".yongmo-strips button:not(:disabled)").count(), 0, `${screen}: no second strip while the server answers`);
      assert.deepEqual(await calls(page), ["pick:3"], `${screen}: one pick goes to the server`);
      await page.close();
      const refused = await open(width, height, `?table=draw&refuse&${clock}`);
      await refused.getByRole("button", { name: "4번 투전 뽑기" }).click();
      await refused.locator(".yongmo-strips li.is-mine").waitFor({ timeout: 500 });
      await refused.locator(".yongmo-strips li.is-mine").waitFor({ state: "detached", timeout: 3000 });
      assert.equal(await refused.locator(".yongmo-draw h2").textContent(), "투전 한 장을 뽑으시오", `${screen}: a refused strip goes back`);
      assert.ok((await refused.locator(".yongmo-strips button:not(:disabled)").count()) > 0, `${screen}: another strip may be drawn`);
      await refused.close();
    }
    // Day: ochre on hanji, and a question answered goes to the room.
    {
      const page = await open(width, height, `?table=day&${clock}`);
      await page.locator(".yongmo-clock").waitFor();
      assert.equal(await page.locator(".yongmo-clock.is-night").count(), 0);
      assert.deepEqual(await disc(page), { 20: "paper", 150: "ochre", 300: "ochre" }, `${screen}: the day disc is ochre where time is left`);
      assert.equal(await page.locator(".yongmo-seats q").count(), 1, `${screen}: what was said hangs under its speaker`);
      await shot(page, `table-${screen}-day`);
      await fits(page, `room ${screen} day`);
      if (await targets(page).count()) {
        const seat = targets(page).first();
        await seat.click();
        await question(page, /^.+(을|를) 어떻게 말하겠소\?$/, `room ${screen}`);
        await shut(asked(page), ["말한다", "취소"], `room ${screen} question`);
        if (width === 390) await shot(page, `table-${screen}-day-ask`);
        await asked(page).getByRole("button", { name: "수상하다", exact: true }).click();
        const title = await asked(page).locator("h2").textContent();
        assert.match(title, /^.+(이|가) 수상하다고 말하겠소\?$/, `room ${screen}: the question reads "${title}"`);
        if (width === 390) await shot(page, `table-${screen}-day-ask-chosen`);
        await asked(page).getByRole("button", { name: "말한다", exact: true }).click();
        const said = (await calls(page)).filter((call) => call.startsWith("speak:"));
        assert.equal(said.length, 1, `${screen}: one answer is sent`);
        assert.match(said[0], /^speak:suspect:\d+$/, `${screen}: ${title} is sent as a suspicion`);
      }
      await page.close();
    }
    // Day, having had my say: one button asks the others to move on, once.
    {
      const page = await open(width, height, `?table=day&hurry&${clock}`);
      const ask = dockButton(page, "넘어가자");
      await ask.waitFor();
      assert.equal(await dock(page).locator(".yongmo-dock-act button").count(), 1, `${screen}: the only choice left is to move on`);
      // The count of asks stands at the foot of the record, and moves with each.
      const count = page.locator(".yongmo-log .yongmo-asked");
      assert.equal(await count.textContent(), "넘어가기 (2/6)", `${screen}: the asks so far are counted in the record`);
      assert.ok(await count.evaluate((node) => node.parentElement === node.closest("ol").lastElementChild && node === node.parentElement.lastElementChild), `${screen}: at the record's foot`);
      await fits(page, `room ${screen} hurry`);
      await ask.click();
      const sent = dockButton(page, "넘어가자 했소");
      await sent.waitFor();
      assert.deepEqual([await sent.isDisabled(), await sent.getAttribute("aria-pressed")], [true, "true"], `${screen}: asked once`);
      assert.deepEqual(await calls(page), ["hurry"], `${screen}: 넘어가자 is sent`);
      assert.equal(await count.textContent(), "넘어가기 (3/6)", `${screen}: the count moves at once`);
      const logBox = await page.locator(".yongmo-log ol").evaluate((node) => {
        const box = node.getBoundingClientRect(), last = node.querySelector(".yongmo-asked").getBoundingClientRect();
        return { inside: last.bottom <= box.bottom + 1 && last.top >= box.top - 1 };
      });
      assert.ok(logBox.inside, `${screen}: the count is in view`);
      if (width === 390 || width === 1280) await shot(page, `table-${screen}-hurry`);
      await page.close();
    }
    // The plea in a room: the accused writes its own lines for the whole table.
    {
      const page = await open(width, height, `?table=plea&${clock}`);
      const field = page.getByRole("textbox", { name: "변론할 말" });
      await field.waitFor();
      assert.equal(await field.getAttribute("placeholder"), "변론 (4줄 남음)");
      const prompt = await field.evaluate((node) => {
        const probe = document.createElement("span");
        const style = getComputedStyle(node);
        Object.assign(probe.style, { font: style.font, position: "absolute", whiteSpace: "pre" });
        probe.textContent = node.placeholder;
        document.body.append(probe);
        const width = probe.getBoundingClientRect().width;
        probe.remove();
        return { width, room: node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
      });
      assert.ok(prompt.width <= prompt.room, `${screen}: the plea field's prompt is not cut (${Math.round(prompt.width)} > ${Math.round(prompt.room)})`);
      assert.equal(await dock(page).locator(".yongmo-steps [aria-current='step']").textContent(), "변론", `${screen}: the steps mark the plea`);
      assert.ok(await dockButton(page, "마친다").count(), `${screen}: the accused ends the plea with 마친다`);
      await fits(page, `room ${screen} plea`);
      await field.fill("  어젯밤엔   집에 있었소 ");
      await field.press("Enter");
      const mine = page.locator(".yongmo-log p.is-mine");
      await mine.waitFor();
      assert.deepEqual(await calls(page), ["line:어젯밤엔 집에 있었소"], `${screen}: one plain line is sent`);
      assert.equal(await mine.textContent(), "나변론어젯밤엔 집에 있었소", `${screen}: the line is in the record`);
      assert.equal(await page.locator(".yongmo-seats li.is-accused q").first().textContent().then((text) => text.includes("어젯밤엔")), true, `${screen}: the line hangs over the accused`);
      assert.equal(await field.getAttribute("placeholder"), "변론 (3줄 남음)");
      const box = await field.evaluate((node) => {
        const own = node.getBoundingClientRect(), log = node.closest(".yongmo-log").getBoundingClientRect();
        return own.bottom <= log.bottom + 1 && own.top >= log.top - 1 && own.height >= 43.5;
      });
      assert.ok(box, `${screen}: the field sits inside the record and is easy to tap`);
      await shot(page, `table-${screen}-plea`);
      await fits(page, `room ${screen} plea written`);
      await page.close();
    }
    // A bandit in a room agrees to the notice before its first whisper of the game.
    if (width === 390 || width === 1280) {
      const page = await open(width, height, `?table&talk=den&recorded&${clock}`);
      const panel = page.locator(".yongmo-log.is-talk");
      await panel.locator(".yongmo-agree").waitFor();
      assert.equal(await panel.getByRole("textbox").count(), 0, `${screen}: no whisper before agreeing`);
      await panel.getByRole("button", { name: "동의합니다" }).click();
      await panel.getByRole("textbox").fill("포졸을 치세");
      await panel.getByRole("textbox").press("Enter");
      await panel.locator("p.is-mine").waitFor();
      assert.deepEqual(await calls(page), ["talk:포졸을 치세"], `${screen}: agreed, the whisper goes out`);
      await page.close();
    }
    // The end of a room's game: the result board, and a winner past today's five paid wins.
    {
      const page = await open(width, height, `?table=end&${clock}`);
      await page.locator(".yongmo-result-list > li").nth(7).waitFor();
      assert.equal(await page.locator(".yongmo-seats").count(), 0, `${screen}: the board takes the seats' place`);
      assert.equal(await dock(page).locator(".yongmo-prize.is-capped").textContent(), "오늘 위스 5판 다 받음");
      // Mid-strike: the middle strip is already down while the outermost is still falling.
      await page.waitForTimeout(900);
      if (width === 390 || width === 1280) await shot(page, `table-${screen}-end-strike`);
      await page.waitForTimeout(1700);
      await checkStrips(page, `room ${screen}`, 8);
      await shot(page, `table-${screen}-end`);
      await fits(page, `room ${screen} end`);
      await page.close();
    }
    // Ten seats with two lines of tags under the tallest dock (a shaman
    // telling what a fallen neighbour was): every seat stays in the yard.
    {
      const page = await open(width, height, `?table=crowd&${clock}`);
      await page.locator(".yongmo-seats > li").nth(9).waitFor();
      assert.equal(
        await page.locator(".yongmo-seats > li").filter({ has: page.locator(".yongmo-tags b + b") }).count(),
        2,
        `${screen}: two seats carry a claim and a finding`,
      );
      await fits(page, `room ${screen} crowd`);
      await dockButton(page, "신분 밝히기").click();
      await dockButton(page, "무당").click();
      await shot(page, `table-${screen}-crowd-claim`);
      await fits(page, `room ${screen} crowd claim`);
      await targets(page).first().click();
      await question(page, /^.+의 정체를 무엇이라 밝히겠소\?$/, `room ${screen} crowd shaman`);
      await shut(asked(page), ["밝힌다", "취소"], `room ${screen} crowd shaman`);
      // The widest row: the second-longest role named, so the tray is lit.
      await asked(page).getByRole("button", { name: "끄나풀", exact: true }).click();
      assert.match(await asked(page).locator("h2").textContent(), /^.+(이|가) 끄나풀이었다고 밝히겠소\?$/, `room ${screen}: the shaman's sentence`);
      await shot(page, `table-${screen}-crowd-ask`);
      await fits(page, `room ${screen} crowd shaman`);
      await page.close();
    }
    // Nearly out of time with no movement: one line by the choices.
    {
      const page = await open(width, height, `?table&${clock}&nudge`);
      const nudge = page.locator(".yongmo-dock .yongmo-nudge");
      await nudge.waitFor();
      assert.equal(await nudge.textContent(), "곧 허수아비가 대신 두오. 화면을 누르면 이어서 두오.");
      await shot(page, `table-${screen}-nudge`);
      await fits(page, `room ${screen} nudge`);
      await page.close();
    }
    // Away: a bot keeps the seat until 돌아온다.
    {
      const page = await open(width, height, `?table&${clock}&nudge&away=2`);
      const away = page.locator(".yongmo-table > .yongmo-away[role=alertdialog]");
      await away.waitFor();
      assert.equal(await away.locator("h2").textContent(), "자리를 비웠소");
      assert.deepEqual(await away.locator("p").allTextContents(), [
        "허수아비가 대신 두고 있소.",
        "세 번째로 비우면 이 판에서 빠지고 30분 동안 여럿이 하기를 할 수 없소. (지금 2번째)",
      ]);
      const back = away.getByRole("button", { name: "돌아온다", exact: true });
      assert.ok(await back.evaluate((node) => node === document.activeElement), `${screen}: 돌아온다 has the focus`);
      assert.equal(await page.locator(".yongmo-nudge").count(), 0, `${screen}: the away notice replaces the call to come back`);
      assert.equal(await targets(page).count(), 0, `${screen}: nothing is chosen under the notice`);
      assert.deepEqual((await botTags(page)).filter((tag) => tag === "비움").length, 2, `${screen}: this seat says 비움 too`);
      await page.waitForTimeout(300);
      await shot(page, `table-${screen}-away`);
      await fits(page, `room ${screen} away`);
      await back.click();
      await away.waitFor({ state: "detached" });
      assert.deepEqual(await calls(page), ["back"], `${screen}: 돌아온다 takes the seat back`);
      await page.close();
    }
  }
  // Asked for less motion, the disc still moves: a second at a time.
  {
    const page = await open(1280, 900, `?table&${clock}`, 7, { reducedMotion: "reduce" });
    const hand = page.locator(".yongmo-clock-left");
    await hand.waitFor();
    const read = () =>
      hand.evaluate((node) => {
        const style = getComputedStyle(node);
        return { offset: parseFloat(style.strokeDashoffset), timing: style.animationTimingFunction };
      });
    const before = await read();
    await page.waitForTimeout(1600);
    const after = await read();
    assert.match(before.timing, /steps/, "less motion: the disc moves in steps");
    assert.ok(after.offset < before.offset - 1, `less motion: the disc still moves (${before.offset} → ${after.offset})`);
    await page.close();
  }
  checks.push(
    "room table at 1280x900/390x844/844x390/700x900/320x640: night disc black and day disc ochre on hanji, shrinking clockwise from twelve, seconds spoken; no night skip; a room's night writing (a guess only I see, or the side's whispers) in the record's place, the night's choice and seats closed until one line is written, the empty field's prompt whole, the line sent trimmed with the field cleared and still focused, then the record and the writing taking turns from a one-line heading; 허수아비/비움 tags on the portrait's foot; a mole's look answered at once and the bandit told of its new partner that night; the fallen's own talk on a 저승 tab beside the record's tab, opened on falling, plain lines with its field under them, a long line wrapping and sent with Enter, the record's tab without it; the notice that talk is kept covering the whole box until 동의합니다, before the first day's line or whisper; written lines plain, without the notices' band; a double press sending one line; 넘어가기 (n/N) at the record's foot moving with each ask; nudge line; away notice with 돌아온다 → back(); day question sent as a suspicion; after speaking one 넘어가자 that turns into a disabled 넘어가자 했소 and calls hurry(); ten seats with two lines of tags under the shaman's claim stay in the yard as 44px targets; stepped disc under reduced motion",
  );
};
/** The week's ranking sits at the lobby's bottom left, clear of everything else, on every screen. */
const rankingPlace = async () => {
  for (const [width, height] of [[1280, 800], [390, 844], [844, 390], [320, 640]]) {
    const page = await open(width, height, "?multi");
    for (const mode of ["혼자 하기", "여럿이 하기"]) {
      await page.getByRole("button", { name: mode, exact: true }).click();
      await page.waitForTimeout(150);
      const placed = await page.evaluate(() => {
        const button = document.querySelector(".yongmo-lobby .weplay-ranking-launch");
        // A lobby taller than the screen is scrolled to its corner, as a player would.
        button.scrollIntoView({ block: "nearest" });
        const lobby = document.querySelector(".yongmo-lobby").getBoundingClientRect();
        const box = button.getBoundingClientRect();
        const overlaps = [...document.querySelectorAll(".yongmo-lobby button, .yongmo-lobby-card, .yongmo-lobby h1, .yongmo-lobby h2, .yongmo-lobby p")]
          .filter((node) => node !== button && !button.contains(node))
          .filter((node) => { const r = node.getBoundingClientRect(); return r.width && r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top; })
          .map((node) => node.className || node.tagName);
        return { left: Math.round(box.left - lobby.left), bottom: Math.round(lobby.bottom - box.bottom), size: [Math.round(box.width), Math.round(box.height)],
          inView: box.top >= 0 && box.bottom <= innerHeight + 0.5 && box.left >= 0 && box.right <= innerWidth + 0.5, overlaps };
      });
      await shot(page, `multi-ranking-${width}x${height}-${mode === "혼자 하기" ? "solo" : "multi"}`);
      assert.equal(placed.inView && placed.left <= 24 && placed.bottom >= 0 && placed.bottom <= 24, true, `${width}x${height} ${mode}: the ranking sits bottom left ${JSON.stringify(placed)}`);
      assert.deepEqual(placed.overlaps, [], `${width}x${height} ${mode}: the ranking covers nothing`);
      checks.push(`ranking ${width}x${height} ${mode}: ${JSON.stringify(placed)}`);
    }
    await page.close();
  }
};
/** The music follows the scene, one recording at a time, and can be turned off. */
const sceneMusic = async () => {
  const page = await open(1100, 800, "", 5);
  assert.deepEqual(await sounding(page), ["draw"], "the lobby plays the draw music");
  await page.getByRole("button", { name: "9명", exact: true }).click();
  await page.getByRole("button", { name: "시작하기", exact: true }).click();
  await page.locator(".yongmo-strips button:not(:disabled)").last().click();
  await page.locator(".yongmo-reveal").waitFor();
  assert.deepEqual(await sounding(page), ["night"], "the role is shown under the night music");
  const heard = new Set(["draw", "night"]);
  // A nine-seat game runs four days or so, about eight steps each.
  let over = false;
  for (let step = 0; step < 120; step += 1) {
    const notice = (await page.locator(".yongmo-notice").count())
      ? await page.locator(".yongmo-notice").getAttribute("aria-label")
      : null;
    const now = await phase(page);
    const playing = await sounding(page);
    assert.equal(playing.length <= 1, true, `one recording at a time: ${playing}`);
    // A night with nothing to do dawns by itself (2026-12-18), maybe between
    // these reads: then the sound belongs to the next scene, so look again.
    if ((await phase(page)) !== now) continue;
    const stamp = (await page.locator(".yongmo-news .yongmo-stamp").count())
      ? await page.locator(".yongmo-news .yongmo-stamp").first().textContent()
      : "";
    const expected =
      notice === "판결" ? (stamp === "처형" ? "jail" : "free")
      : notice === "아침 소식" ? "day"
      : notice === "지목 결과" ? null
      : notice ? null
      : now === "night" ? "night" : now === "talk" ? "day" : now === "vote" ? "vote"
      : now === "plea" || now === "judge" ? "plea" : null;
    if (expected) {
      assert.deepEqual(playing, [expected], `${notice || now} plays ${expected}`);
      heard.add(expected);
    }
    if (now === "end" && !notice) {
      over = true;
      break;
    }
    if (notice) {
      await page.locator(".yongmo-notice-close").click();
      continue;
    }
    const main = dock(page).locator("button.is-main");
    const pass = dockButton(page, "넘긴다");
    const verb = dock(page).locator(".yongmo-acts button.is-main");
    // This seat's own plea.
    const done = dockButton(page, "마친다");
    if (now === "talk") {
      if (await pass.count()) await pass.click();
      await dockButton(page, "지목으로").click();
    } else if (now === "plea" && (await done.count())) await done.click();
    else if (now === "night") {
      // Work is chosen; a night without it passes by itself (2026-12-18).
      if (await verb.count()) {
        await verb.click();
        await targets(page).first().click();
        await asked(page).locator("button.is-main").click();
        await sealed(page, /^(습격|암살|기찰|지킴|점괘|염탐)$/, "music game");
      } else await page.waitForTimeout(400);
    }
    else if (now === "vote" && (await targets(page).count())) {
      await targets(page).first().click();
      await asked(page).getByRole("button", { name: "지목한다" }).click();
      await sealed(page, /^지목$/, "music game");
    } else if (now === "judge" && (await dockButton(page, "처형").count())) {
      await dockButton(page, "처형").click();
      await asked(page).getByRole("button", { name: "처형한다" }).click();
    } else {
      await main.first().waitFor();
      await main.first().click();
    }
    await page.waitForTimeout(60);
  }
  assert.equal(over, true, "the music game is played to its end");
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
};
// YONGMO_ONLY=320x640,568x320 plays just those screens, for a quick look;
// YONGMO_ONLY=cover checks only the covers, YONGMO_ONLY=opening only the intro,
// YONGMO_ONLY=table only a room's table, YONGMO_ONLY=ranking only the ranking's place,
// YONGMO_ONLY=music only the scene music.
// YONGMO_SCREEN=320x640 with YONGMO_ONLY=table checks the room's table on that screen alone.
const only = (process.env.YONGMO_ONLY || "").split(",").filter(Boolean);
try {
  const phases = new Set();
  for (const [width, height, size] of [
    [1280, 900, 9],
    [768, 1024, 12],
    [390, 844, 12],
    [390, 844, 5],
    [320, 640, 12],
    [320, 640, 5],
    // Phones on their side.
    [844, 390, 12],
    [667, 375, 9],
    [568, 320, 5],
    [568, 320, 12],
  ]) {
    if (only.length && !only.includes(`${width}x${height}`)) continue;
    const label = `${width}x${height}-${size}p`;
    const page = await open(width, height, "", width + size);
    const played = await playSolo(page, size, label, true);
    for (const name of played.seen.split(" ")) phases.add(name);
    checks.push(`${label}: ${played.role} → ${played.result} (${played.seen})`);
    // "한 판 더" deals a new game on the same table.
    await dockButton(page, "한 판 더").click();
    await page.locator(".yongmo-strips button:not(:disabled)").first().waitFor();
    await leave(page);
    await page.locator(".yongmo-lobby").waitFor();
    await page.close();
  }
  if (only.length) {
    if (only.includes("cover")) await covers();
    if (only.includes("opening")) await opening();
    if (only.includes("table")) await roomTable();
    if (only.includes("ranking")) await rankingPlace();
    if (only.includes("music")) await sceneMusic();
    console.log(checks.join("\n"));
    console.log("일부 화면만 검사했습니다 (YONGMO_ONLY).");
    await browser.close();
    server.close();
    process.exit(0);
  }
  for (const name of ["night", "talk", "vote", "plea", "judge", "judged"])
    assert.equal(phases.has(name), true, `a played game reached "${name}"`);
  // Every choice on a person is asked once more, in a whole sentence.
  for (const sentence of ["X을/를 어떻게 말하겠소?", "X이/가 수상하다고 말하겠소?", "X을/를 믿는다고 말하겠소?", "X을/를 도적으로 지목하겠소?"])
    assert.equal(sentences.has(sentence), true, `asked: ${sentence}`);
  assert.ok([...sentences].some((line) => /(처형|석방)하겠소/.test(line)), "a verdict is asked");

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
    await page.getByRole("button", { name: "12명", exact: true }).click();
    await page.getByRole("button", { name: "시작하기", exact: true }).click();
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

  await sceneMusic();
  // Every size plays through from several deals without an error.
  for (const size of [5, 9, 12]) {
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
  await rankingPlace();
  assert.ok([...sentences].some((line) => /(습격하|암살하|염탐하|기찰하|지키|점치)겠소/.test(line)), "a night's action is asked");
  checks.push(`questions: ${[...sentences].join(" · ")}`);
  await roomTable();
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
