/**
 * The logged-in portal fixture: real header, sidebar, sub-navigation and
 * pages over synthetic identities and read services. Shared by the portal
 * design check and the Tailwind build check.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import os from "node:os";
import fs from "node:fs/promises";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const { build } = require("esbuild");

/** The page every fixture URL serves; "/tailwind.js" supplies Tailwind. */
export const PORTAL_DESIGN_FIXTURE_HTML =
  '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/tailwind.js"></script><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script type="module" src="/fixture.js"></script></html>';

/** `kind` "core-points" keeps the real lesson worksheet in the bundle. */
export async function buildPortalDesignFixture({ kind } = {}) {
  const imp = (file) =>
    JSON.stringify(path.join(root, file).replaceAll("\\", "/"));
  const service = `
  import {MENUS} from ${imp("src/constants/menus.ts")};
  export const config={year:"2026",semester:"2",showLesson:true,showQuiz:true,showScore:true,availableSemesters:[{year:"2026",semester:"1"},{year:"2026",semester:"2"}]};
  const fixtureAuthTime=Math.floor(Date.now()/1000);
  const fixtureUser={uid:"portal-design-fixture",email:"fixture@example.invalid",getIdTokenResult:async()=>({claims:{auth_time:fixtureAuthTime}})};
  export const auth={currentUser:fixtureUser};
  export const useAuth=()=>{const student=location.hash.startsWith("#/student");const teacherName=new URLSearchParams(location.search).get("teacherName")||"검증교사";return {currentUser:fixtureUser,authGeneration:1,userData:{uid:"portal-design-fixture",email:"fixture@example.invalid",role:student?"student":"teacher",name:student?"검증학생":teacherName,staffPermissions:[]},config,configReady:true,menuConfig:MENUS,menuConfigReady:true,interfaceConfig:{},logout:async()=>{},refreshConfig:async()=>{},refreshMenuConfig:async()=>{}}};
  const toast={showToast(){}};export const useAppToast=()=>toast;
  export const db={};export const doc=(_, ...parts)=>({path:parts.join("/")});
  export const onSnapshot=(ref,success)=>{let active=true;queueMicrotask(()=>{if(active)success({exists:()=>false,data:()=>({}),docs:[]});});return()=>{active=false;};};
  export const getDoc=async(ref)=>window.corePointQa?.getProgress(ref) ?? ({exists:()=>ref.path==="site_settings/config",data:()=>ref.path==="site_settings/config"?config:{}});
  export const getDocFromServer=getDoc;export const getDocs=async(ref)=>window.corePointQa?.getUnits(ref) ?? ({docs:[],empty:true,size:0});
  export const collection=doc;export const query=(ref)=>ref;export const orderBy=()=>({});export const serverTimestamp=()=>({});
  window.portalDesignQa={writes:[], lessonReads:[], attempts:0};
  const forbidWrite=()=>{window.portalDesignQa.writes.push("blocked");throw new Error("Fixture forbids all application writes")};
  export const setDoc=forbidWrite, updateDoc=forbidWrite, deleteDoc=forbidWrite, addDoc=forbidWrite, runTransaction=forbidWrite;
  export const getHttpsCallable=()=>forbidWrite;export const createManagedNotifications=forbidWrite;
  export const invalidateSiteSettingDocCache=()=>{};export const getDefaultPointPolicy=()=>({});
  export const loadSemesterReadiness=async()=>({status:"ready",requiredItems:[],advisoryItems:[]});
  export const preloadStudentWeplay=()=>{};
  export const useStudentWisStockStatus=()=>({status:'ready',data:{studentOpen:false,halted:true},error:'',retry(){}});
  export const invalidateStudentRankPromotionSnapshotCache=()=>{};
  export const getPointRankDefaultEmojiValue=()=>"😀";
  export const loadStudentRankPromotionSnapshot=async()=>({wallet:{balance:0},rank:null,policy:{rankPolicy:null}});
  const mode=new URLSearchParams(location.search).get('mode');
  export const readStudentVisibleCurriculumTree=async()=>{
    if(mode==='retry' && window.portalDesignQa.attempts++===0)throw Error('synthetic outage');
    return mode==='empty'?[]:[{id:'major',title:'검증 대단원',children:[{id:'middle',title:'검증 중단원',children:[{id:'unit',title:'검증 소단원'}]}]}];
  };
  export const readStudentLesson=async(_,id)=>{
    window.portalDesignQa.lessonReads.push(id);
    return window.corePointQa?.lesson ?? {unitId:id,title:'검증 소단원',contentHtml:'<p>선택한 수업 본문</p>',isVisibleToStudents:true};
  };
  export const readStudentLessonProgressCatalog=async(_,view)=>{
    const lesson=window.corePointQa?.lesson;
    if(!lesson)return [];
    return view==="core-point-ids" ? [{unitId:lesson.unitId,corePointIds:lesson.worksheetExamHighlights.map(point=>point.id)}] : [lesson];
  };
  export const subscribeThinkCloudState=(_config,_audience,_id,success,failure)=>{
    if(mode==='retry' && window.portalDesignQa.attempts++===0) failure(Error('synthetic outage'));
    else success({thinkCloudSessions:[], thinkCloudResponses:[], thinkCloudManagedClasses:[]});
    return Object.assign(()=>{}, {selectSession:()=>{}});
  };
  export const saveLessonAnswers=forbidWrite, recordLessonCorePointFind=window.corePointQa?.find ?? forbidWrite, claimLessonCorePointReward=window.corePointQa?.claim ?? forbidWrite;
  export const buildThinkCloudRewardSourceId=forbidWrite, claimPointActivityReward=forbidWrite, submitThinkCloudResponse=forbidWrite;
  `;
  const assets = new Map();
  const bundle = await build({
    entryPoints: [path.join(root, "scripts/fixtures/PortalDesignFixture.tsx")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
    outfile: path.join(os.tmpdir(), "westory-portal-design-fixture.js"),
    loader: { ".svg": "dataurl", ".webp": "dataurl", ".woff2": "dataurl", ".html": "text" },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "offline-portal-fixture",
        setup(plugin) {
          plugin.onResolve(
            {
              filter:
                /(?:^|\/)contexts\/AuthContext$|(?:^|\/)hooks\/useStudentWisStocks$|(?:^|\/)common\/AppToastProvider$|^\.\/AppToastProvider$|^firebase\/firestore$|^\.\/firebase$|(?:^|\/)lib\/(firebase|weplayPreload|pointRankPromotion|pointRanks|points|siteSettings|semesterReadiness|notifications|studentLessonReadCache|thinkCloudLifecycle|learningCommands)$/,
            },
            () => ({ path: "service", namespace: "fixture" }),
          );
          plugin.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
            contents: service,
            loader: "ts",
            resolveDir: root,
          }));
          plugin.onResolve({ filter: /NotificationBell$/ }, () => ({
            path: "notification",
            namespace: "notification",
          }));
          plugin.onLoad({ filter: /.*/, namespace: "notification" }, () => ({
            contents:
              'import React from "react"; export default function Bell({className}){return <div className={className}><button type="button" aria-label="알림" className="inline-flex h-9 w-9 items-center justify-center">♧</button></div>}',
            loader: "tsx",
            resolveDir: root,
          }));
          plugin.onResolve({ filter: /SettingsStudentAccess$/ }, () => ({
            path: "access",
            namespace: "read-only-widget",
          }));
          plugin.onResolve({ filter: /QuillEditor$/ }, () => ({
            path: "editor",
            namespace: "read-only-widget",
          }));
          plugin.onResolve(
            {
              filter: kind === "core-points"
                ? /StorageImage$/
                : /(?:LessonWorksheetStage|StorageImage)$/,
            },
            () => ({
              path: "unused-lesson-media",
              namespace: "fixture-media",
            }),
          );
          plugin.onLoad({ filter: /.*/, namespace: "fixture-media" }, () => ({
            contents: "export default function Media(){return null}",
          }));
          plugin.onLoad(
            { filter: /.*/, namespace: "read-only-widget" },
            (args) => ({
              contents:
                args.path === "access"
                  ? "export default function Access(){return null}"
                  : 'import React from "react";export default function Editor({value}){return <div aria-label="약관 본문" style={{minHeight:180}} dangerouslySetInnerHTML={{__html:value}}/>}',
              loader: "tsx",
              resolveDir: root,
            }),
          );
          plugin.onResolve({ filter: /\?url$/ }, (args) => ({
            path: path.resolve(args.resolveDir, args.path.replace(/\?url$/, "")),
            namespace: "fixture-asset",
          }));
          plugin.onLoad(
            { filter: /.*/, namespace: "fixture-asset" },
            async (args) => {
              const url = `/assets/${path.basename(args.path)}`;
              assets.set(url, await fs.readFile(args.path));
              return {
                contents: `export default ${JSON.stringify(url)}`,
                loader: "js",
              };
            },
          );
        },
      },
    ],
  });
  const js = bundle.outputFiles.find((file) => file.path.endsWith(".js")).text;
  const css = bundle.outputFiles.find((file) => file.path.endsWith(".css")).text;
  return { js, css, assets, html: PORTAL_DESIGN_FIXTURE_HTML };
}
