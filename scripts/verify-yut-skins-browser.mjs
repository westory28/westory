/** Every yut set in the shop: readable faces, its landing effect and sound. */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { build } from "esbuild";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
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
const catalog = JSON.parse(
  await fs.readFile(path.join(root, "functions/avatarCatalog.json"), "utf8"),
);
const bundle = await build({
  stdin: {
    contents: `
import * as THREE from 'three';
import {YutThrowScene,YUT_VISUAL_THROW_MS} from './src/components/common/weplay/yut/YutThrowScene';
import {YUT_SKIN_VALUES,yutSkin} from './src/components/common/weplay/yut/yutSkins';
import {renderYutSound} from './src/components/common/weplay/yutSoundDesign';
window.values=YUT_SKIN_VALUES;
window.tone=value=>{const samples=renderYutSound('yut-land-'+yutSkin(value).tone).samples;let peak=0;for(const s of samples)peak=Math.max(peak,Math.abs(s));return{finite:samples.every(Number.isFinite),peak,edge:Math.max(Math.abs(samples[0]),Math.abs(samples.at(-1))),seconds:samples.length/24000};};
window.inspect=skin=>{
 const host=document.createElement('div');host.style.cssText='position:absolute;left:0;top:0;width:560px;height:400px';document.body.replaceChildren(host);
 const stage=new YutThrowScene(host,new Set(),()=>{},()=>{throw new Error('fallback')},undefined,undefined,skin);
 const faces=[true,false,true,false];
 stage.update({throwKey:'faces',sticks:faces,rolling:false,power:.7,skin});
 cancelAnimationFrame(stage.frame);stage.frame=0;stage.schedule=()=>{};
 const canvas=document.createElement('canvas');canvas.width=560;canvas.height=400;const ctx=canvas.getContext('2d',{willReadFrequently:true});
 const shot=time=>{for(let t=stage.elapsed;t<time;t+=.016){stage.elapsed=t;stage.pose();}stage.elapsed=time;stage.pose();stage.renderer.render(stage.world,stage.camera);ctx.clearRect(0,0,560,400);ctx.drawImage(stage.renderer.domElement,0,0,560,400);return ctx.getImageData(0,0,560,400).data;};
 const different=(a,b)=>{let n=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])+Math.abs(a[i+3]-b[i+3])>40)n++;return n;};
 const landed=shot(1.25);const kept=new Uint8ClampedArray(landed);
 const end=YUT_VISUAL_THROW_MS/1000+1.15;const last=new Uint8ClampedArray(shot(end));const rest=shot(end+3);
 // Brightness over the middle of each stick, once nothing is left in the air.
 const light=stage.groups.map(stick=>{let sum=0,n=0;for(let along=-.5;along<=.5;along+=.05)for(const across of [-.06,0,.06]){const p=new THREE.Vector3(across,0,along);p.applyAxisAngle(new THREE.Vector3(0,1,0),stick.rotation.y);p.add(stick.position);p.y=.2;p.project(stage.camera);const x=Math.round((p.x*.5+.5)*560),y=Math.round((.5-p.y*.5)*400),i=(y*560+x)*4;if(rest[i+3]<200)continue;sum+=.2126*rest[i]+.7152*rest[i+1]+.0722*rest[i+2];n++;}return n>20?sum/n:null;});
 const result={light,faces,effect:different(kept,rest),left:different(last,rest)};stage.dispose();return result;
};`,
    loader: "ts",
    resolveDir: root,
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  define: { "import.meta.env.BASE_URL": '"/"' },
});
const server = http.createServer((request, response) =>
  request.url === "/skins.js"
    ? response
        .writeHead(200, { "Content-Type": "text/javascript" })
        .end(bundle.outputFiles[0].contents)
    : response
        .writeHead(200, { "Content-Type": "text/html" })
        .end(
          '<!doctype html><meta charset="utf-8"><body><script type="module" src="/skins.js"></script>',
        ),
);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const browser = await playwright.chromium.launch({
  channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL || "msedge",
  headless: true,
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
  ],
});
try {
  const page = await browser.newPage({ viewport: { width: 600, height: 440 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.values);
  const values = await page.evaluate(() => window.values);
  assert.deepEqual(
    [...values].sort(),
    catalog.items
      .filter((item) => item.slot === "yut" && item.value !== "mm-none")
      .map((item) => item.value)
      .sort(),
    "Every set on sale has its model, and no other",
  );
  const report = [],
    unreadable = [];
  for (const value of values) {
    const seen = await page.evaluate((skin) => window.inspect(skin), value);
    assert.ok(seen.light.every(Number.isFinite), value);
    const flat = Math.min(...seen.light.filter((_, i) => seen.faces[i]));
    const round = Math.max(...seen.light.filter((_, i) => !seen.faces[i]));
    if (!(flat > 170 && flat - round > 35))
      unreadable.push(
        `${value}: flat ${flat.toFixed()} / round ${round.toFixed()}`,
      );
    assert.ok(seen.effect > 500, `${value} shows a landing effect`);
    assert.ok(
      seen.left < 60,
      `${value} leaves nothing behind when drawing stops (${seen.left})`,
    );
    const sound = await page.evaluate((skin) => window.tone(skin), value);
    assert.ok(
      sound.finite &&
        sound.peak > 0.03 &&
        sound.peak < 0.8 &&
        sound.edge < 0.01 &&
        sound.seconds < 1.2,
      `${value}: ${JSON.stringify(sound)}`,
    );
    report.push(
      `${value}: flat ${flat.toFixed()} / round ${round.toFixed()}, effect ${seen.effect}px, sound ${sound.seconds.toFixed(2)}s`,
    );
  }
  assert.deepEqual(
    unreadable,
    [],
    "The flat side must read lighter than the round side",
  );
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, report }, null, 2));
} finally {
  await browser.close();
  server.close();
}
