/**
 * Serves the actual shop components with disposable, synthetic state only.
 * This is a visual/interaction fixture, not a replacement for server tests.
 * Open the printed URL with CUA; no browser automation or credentials are used.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { tailwindFixtureRuntime } from "./lib/tailwind-build.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { build } = require("esbuild");
const tailwind = await tailwindFixtureRuntime();

const entry = String.raw`
import React, {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import StudentPointShopTab from './src/pages/student/components/points/StudentPointShopTab';
import StudentPointOrdersTab from './src/pages/student/components/points/StudentPointOrdersTab';
import PointProductsTab from './src/pages/teacher/components/points/PointProductsTab';
import PointRequestsTab from './src/pages/teacher/components/points/PointRequestsTab';
import {AppDialogProvider,useAppDialog} from './src/components/common/AppDialogProvider';
import {optimizeProductImage, PRODUCT_IMAGE_LIMITS} from './src/lib/pointProductImages';
import {cropProductImage} from './src/lib/pointProductCrop';
import './src/assets/index.css';

const params=new URLSearchParams(location.search);
const scenario=params.get('scenario')||'normal';
const readOnly=scenario==='readonly'||scenario==='archive';
const at=(hours=0)=>({seconds:1792281600+hours*3600});
const image=(label,color)=>'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="960" height="960" viewBox="0 0 960 960"><rect width="960" height="960" fill="'+color+'"/><rect x="250" y="220" width="460" height="520" rx="32" fill="white" stroke="#cbd5e1" stroke-width="3"/><path d="M310 330H650M310 410H650M310 490H570" stroke="#cbd5e1" stroke-width="12"/><text x="480" y="620" text-anchor="middle" font-family="sans-serif" font-size="40" fill="#1f2937">'+label+'</text></svg>');
const initialProducts=[
 {id:'notebook',name:'매일 쓰는 노트',description:'가볍게 펼쳐 쓰는 무선 노트.\n수업에서 떠오른 생각과 질문을 기록해 보세요.',price:120,stock:8,isActive:true,sortOrder:0,imageUrl:image('NOTE','#eff6ff'),previewImageUrl:image('NOTE','#eff6ff')},
 {id:'pencil',name:'부드럽게 써지는 연필과 지우개 선물 세트 — 아주 긴 상품 이름 줄바꿈 확인',description:'연필 3자루와 지우개가 함께 들어 있어요.',price:180,stock:2,isActive:true,sortOrder:1,imageUrl:image('PENCIL','#f0fdf4'),previewImageUrl:image('PENCIL','#f0fdf4')},
 {id:'sold-out',name:'우유 한 팩',description:'재고가 없는 상품의 상태와 구매 제한을 확인합니다.',price:250,stock:0,isActive:true,sortOrder:2,imageUrl:image('MILK','#f8fafc')},
 {id:'expensive',name:'문구 꾸러미',description:'잔액이 부족할 때의 구매 제한을 확인합니다.',price:3000,stock:1,isActive:true,sortOrder:3,imageUrl:image('GIFT','#fff7ed')},
 {id:'no-image',name:'새로운 자리 선택권',description:'',price:80,stock:12,isActive:true,sortOrder:4,imageUrl:''},
 {id:'hidden',name:'준비 중인 비공개 상품',description:'교사에게만 보이는 상품입니다.',price:400,stock:6,isActive:false,sortOrder:5,imageUrl:image('READY','#f3f4f6')},
].map(p=>({...p,readOnly,availableStock:p.stock,reservedStock:p.id==='notebook'?2:p.id==='pencil'?1:0,soldStock:p.id==='notebook'?3:p.id==='pencil'?1:0,stock:p.stock+(p.id==='notebook'?5:p.id==='pencil'?2:0)}));
const statuses=['requested','approved','ready','fulfilled','rejected','cancelled'];
const initialOrders=statuses.map((status,i)=>({id:'order-'+status,uid:'synthetic-student',studentName:'가상학생',grade:'3',class:'1',number:'7',productId:i%2?'pencil':'notebook',productName:i%2?initialProducts[1].name:initialProducts[0].name,quantity:1,unitPrice:i%2?180:120,priceSnapshot:i%2?180:120,status,stockDeducted:true,requestedAt:at(-i),reviewedAt:i?at(1):null,approvedAt:['approved','ready','fulfilled'].includes(status)?at(1):null,reviewedBy:i?'synthetic-teacher':'',memo:i===1?'파란색으로 받을 수 있으면 좋겠어요.':'',studentMemo:i===1?'파란색으로 받을 수 있으면 좋겠어요.':'',reviewReason:i===2?'점심시간에 교무실에서 받아 가세요.':'',fulfilledAt:status==='fulfilled'?at(3):null,readyAt:['ready','fulfilled'].includes(status)?at(2):null,cancelledAt:status==='cancelled'?at(2):null}));
const teacherStudents=[['3','1','7','가상학생'],['3','1','12','나래'],['3','2','4','다온'],['2','5','18','라온'],['3','1','3','마루']];
const teacherOrderSeed=[['requested',0,'notebook',2,'빨간 표지로 부탁해요'],['requested',1,'pencil',1,''],['requested',2,'no-image',1,''],['approved',0,'notebook',1,''],['approved',3,'notebook',2,''],['approved',4,'pencil',1,'경매 낙찰 · 패들 238'],['approved',1,'no-image',1,''],['ready',0,'pencil',1,''],['ready',0,'notebook',1,''],['ready',1,'notebook',1,''],['ready',2,'no-image',1,'경매 낙찰 · 패들 102'],['fulfilled',3,'notebook',1,''],['rejected',4,'pencil',1,''],['cancelled',2,'notebook',1,'']];
const initialTeacherOrders=teacherOrderSeed.map(([status,s,productId,quantity,memo],i)=>{const [grade,klass,number,studentName]=teacherStudents[s];const product=initialProducts.find(p=>p.id===productId);return {id:'t-order-'+i,uid:'synthetic-'+s,studentName,grade,class:klass,number,productId,productName:product.name,quantity,unitPrice:product.price,priceSnapshot:product.price*quantity,status,memo,stockDeducted:true,requestedAt:at(-20+i),reviewedAt:status==='requested'?null:at(-10+i),approvedAt:['approved','ready','fulfilled'].includes(status)?at(-10+i):null,readyAt:['ready','fulfilled'].includes(status)?at(-5+i):null,fulfilledAt:status==='fulfilled'?at(-2):null,cancelledAt:status==='cancelled'?at(-1):null,reviewReason:status==='rejected'?'재고 확인 후 다시 주문해 주세요.':status==='cancelled'?'학생 요청으로 취소':'',reviewedBy:'',readOnly}});
let teacherReviewFailed=false;
const emptyForm=()=>({id:'',name:'',description:'',price:'100',stock:'0',imageUrl:'',previewImageUrl:'',imageStoragePath:'',previewStoragePath:'',sortOrder:'0',isActive:true});
const activity=[];
window.wisShopFixture={productionServices:false,activity};
function ImageQualityProbe(){
 const [result,setResult]=useState(null);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const run=async()=>{
  setBusy(true);setError('');
  try{
   const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=1536;const context=canvas.getContext('2d');
   const pixels=context.createImageData(canvas.width,canvas.height);let seed=20261018;
   for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=(seed>>>24)*.22;const offset=(y*canvas.width+x)*4;
    pixels.data[offset]=50+150*x/canvas.width+noise;pixels.data[offset+1]=40+170*y/canvas.height+noise;pixels.data[offset+2]=75+65*Math.sin(x/37)+noise;pixels.data[offset+3]=255;
   }
   context.putImageData(pixels,0,0);context.fillStyle='white';context.fillRect(360,380,1328,680);context.fillStyle='#1e3a8a';context.font='bold 100px sans-serif';context.fillText('WESTORY 2026',480,700);context.font='48px sans-serif';context.fillText('선명도 · 가는 선 · 작은 글자 0123456789',470,820);
   for(let i=0;i<80;i++){context.fillStyle=i%2?'#1f2937':'white';context.fillRect(480+i*12,900,6,80);}
   const original=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));const file=new File([original],'synthetic-photo.png',{type:'image/png'});
   const measure=async(blob)=>{const url=URL.createObjectURL(blob);const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url});return {width:img.naturalWidth,height:img.naturalHeight,bytes:blob.size,type:blob.type,url}};
   const detail=await measure(await optimizeProductImage(file,'detail'));const preview=await measure(await optimizeProductImage(file,'preview'));
   canvas.width=160;canvas.height=120;context.fillStyle='#2563eb';context.fillRect(0,0,160,120);const smallBlob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   const small=await measure(await optimizeProductImage(new File([smallBlob],'small.png',{type:'image/png'}),'detail'));
   let invalidRejected=false;try{await optimizeProductImage(new File(['text'],'text.txt',{type:'text/plain'}),'detail')}catch{invalidRejected=true}
   const value={input:{width:2048,height:1536,bytes:file.size,type:file.type},detail,preview,small,invalidRejected,passed:detail.bytes<=PRODUCT_IMAGE_LIMITS.detail.maxBytes&&Math.max(detail.width,detail.height)<=1200&&preview.bytes<=PRODUCT_IMAGE_LIMITS.preview.maxBytes&&Math.max(preview.width,preview.height)<=640&&small.width===160&&small.height===120&&invalidRejected};
   setResult(value);window.wisShopFixture.imageResult=value;
  }catch(cause){setError(String(cause))}finally{setBusy(false)}
 };
 return <section><h1 className="text-xl font-bold mb-4">상품 이미지 최적화 검증</h1><button type="button" className="rounded-lg bg-blue-600 px-5 py-3 text-white" disabled={busy} onClick={run}>{busy?'이미지 변환 중…':'실제 이미지 최적화 실행'}</button>{error&&<p role="alert">{error}</p>}{result&&<><p role="status" className="my-4 font-bold">{result.passed?'PASS':'FAIL'} · 원본 {result.input.width}×{result.input.height} / {result.input.bytes.toLocaleString()} bytes</p><dl>{['detail','preview','small'].map(key=><div key={key}><dt>{key}</dt><dd>{result[key].width}×{result[key].height} · {result[key].bytes.toLocaleString()} bytes · {result[key].type}</dd></div>)}</dl><p>이미지가 아닌 파일 거절: {String(result.invalidRejected)}</p><div className="grid gap-4 md:grid-cols-2 mt-4">{['detail','preview'].map(key=><figure key={key}><img src={result[key].url} alt={key+' 최적화 결과'} className="w-full"/><figcaption>{key}</figcaption></figure>)}</div></>}</section>;
}
function CropQualityProbe(){
 const [rows,setRows]=useState([]);const [busy,setBusy]=useState(false);const [done,setDone]=useState(false);const runId=useRef(0);
 useEffect(()=>()=>{runId.current+=1},[]);
 const run=async()=>{
  const id=++runId.current;const completed=[];setRows([]);setBusy(true);setDone(false);
  const add=(label,passed,values)=>{completed.push({label,passed,...values});if(runId.current===id)setRows([...completed])};
  const canvasFile=async(name,width,height,paint)=>{
   const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const context=canvas.getContext('2d');if(!context)throw new Error('검증 canvas 생성 실패');paint(context,width,height);
   const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('검증 PNG 생성 실패')),'image/png'));return new File([blob],name,{type:'image/png'});
  };
  const measure=async(blob,samples=[])=>{
   const url=URL.createObjectURL(blob);
   try{
    const img=new Image();img.src=url;await img.decode();const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;const context=canvas.getContext('2d');if(!context)throw new Error('픽셀 검증 canvas 생성 실패');context.drawImage(img,0,0);
    return {width:img.naturalWidth,height:img.naturalHeight,bytes:blob.size,type:blob.type,name:blob.name||'',pixels:samples.map(sample=>({at:[sample.x,sample.y],actual:Array.from(context.getImageData(sample.x,sample.y,1,1).data),expected:sample.color}))};
   }finally{URL.revokeObjectURL(url)}
  };
  const red=[239,68,68,255],green=[22,163,74,255],blue=[37,99,235,255],amber=[245,158,11,255],white=[255,255,255,255];
  const colors=['#ef4444','#16a34a','#2563eb'];const fill=(context,color,x,y,w,h)=>{context.fillStyle=color;context.fillRect(x,y,w,h)};
  const cropCase=async(label,file,crop,size,samples=[])=>{
   try{
    const input=await measure(file);const cropped=await cropProductImage(file,crop);const measured=await measure(cropped,samples);
    const passed=measured.width===size&&measured.height===size&&size<=1200&&measured.type==='image/png'&&measured.name===file.name.replace(/\.[^/.]+$/,'')+'-cropped.png'&&measured.pixels.every(pixel=>pixel.actual.every((value,index)=>value===pixel.expected[index]));
    add(label,passed,{input,crop,expectedSize:size,...measured});return cropped;
   }catch(error){add(label,false,{error:String(error)});return null}
  };
  try{
   const landscape=await canvasFile('landscape.png',600,300,(context)=>colors.forEach((color,index)=>fill(context,color,index*200,0,200,300)));
   await cropCase('가로 원본 중앙',landscape,{zoom:1,x:.5,y:.5},300,[{x:20,y:150,color:red},{x:150,y:150,color:green},{x:280,y:150,color:blue}]);
   await cropCase('가로 원본 왼쪽 선택',landscape,{zoom:3,x:0,y:.5},100,[{x:50,y:50,color:red}]);
   await cropCase('가로 원본 오른쪽 선택',landscape,{zoom:3,x:1,y:.5},100,[{x:50,y:50,color:blue}]);
   const portrait=await canvasFile('portrait.png',300,600,(context)=>colors.forEach((color,index)=>fill(context,color,0,index*200,300,200)));
   await cropCase('세로 원본 중앙',portrait,{zoom:1,x:.5,y:.5},300,[{x:150,y:20,color:red},{x:150,y:150,color:green},{x:150,y:280,color:blue}]);
   await cropCase('세로 원본 위쪽 선택',portrait,{zoom:3,x:.5,y:0},100,[{x:50,y:50,color:red}]);
   await cropCase('세로 원본 아래쪽 선택',portrait,{zoom:3,x:.5,y:1},100,[{x:50,y:50,color:blue}]);
   const square=await canvasFile('square.png',400,400,(context)=>{fill(context,colors[0],0,0,200,200);fill(context,colors[1],200,0,200,200);fill(context,colors[2],0,200,200,200);fill(context,'#f59e0b',200,200,200,200)});
   await cropCase('정사각형 원본 전체',square,{zoom:1,x:.5,y:.5},400,[{x:50,y:50,color:red},{x:350,y:50,color:green},{x:50,y:350,color:blue},{x:350,y:350,color:amber}]);
   await cropCase('정사각형 오른쪽 아래 선택',square,{zoom:2,x:1,y:1},200,[{x:100,y:100,color:amber}]);
   const transparent=await canvasFile('transparent.png',600,300,(context)=>{fill(context,colors[0],40,60,100,180);fill(context,colors[1],250,100,100,100);fill(context,colors[2],460,60,100,180)});
   const transparentCrop=await cropCase('투명 배경을 흰색으로 합성',transparent,{zoom:1,x:.5,y:.5},300,[{x:10,y:10,color:white},{x:150,y:150,color:green},{x:290,y:290,color:white}]);
   const small=await canvasFile('small.png',80,120,(context)=>fill(context,colors[2],0,0,80,120));
   await cropCase('작은 원본 업스케일 방지',small,{zoom:1,x:.5,y:.5},80,[{x:40,y:40,color:blue}]);
   const smallCrop=await cropCase('소수 크롭 영역 내림 및 업스케일 방지',small,{zoom:3,x:.5,y:.5},26,[{x:13,y:13,color:blue}]);
   const large=await canvasFile('large-photo.png',2400,1800,(context,width,height)=>{
    const pixels=context.createImageData(width,height);let seed=20261018;
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const offset=(y*width+x)*4;const noise=(seed>>>24)*.35;pixels.data[offset]=40+150*x/width+noise;pixels.data[offset+1]=30+150*y/height+noise;pixels.data[offset+2]=75+65*Math.sin(x/37)+noise;pixels.data[offset+3]=255}context.putImageData(pixels,0,0);
   });
   const largeCrop=await cropCase('큰 원본 정사각형 최대 1200px',large,{zoom:1,x:.5,y:.5},1200);
   for(const [label,file,size] of [['큰 크롭',largeCrop,1200],['작은 크롭',smallCrop,26],['투명 원본 크롭',transparentCrop,300]]){
    for(const variant of ['detail','preview']){
     const limits=PRODUCT_IMAGE_LIMITS[variant];
     try{
      if(!file)throw new Error('앞선 크롭 실패');const value=await measure(await optimizeProductImage(file,variant),label==='투명 원본 크롭'?[{x:5,y:5,color:white}]:[]);
      const passed=value.width===value.height&&value.width>0&&value.width<=Math.min(size,limits.maxSize)&&value.bytes<=limits.maxBytes&&['image/webp','image/jpeg'].includes(value.type)&&value.pixels.every(pixel=>pixel.actual.every((channel,index)=>Math.abs(channel-pixel.expected[index])<3));
      add(label+' '+variant+' 최적화',passed,{...value,maximumSize:Math.min(size,limits.maxSize),maximumBytes:limits.maxBytes});
     }catch(error){add(label+' '+variant+' 최적화',false,{error:String(error)})}
    }
   }
   for(const [label,file] of [['이미지가 아닌 파일 거절',new File(['text'],'text.txt',{type:'text/plain'})],['손상된 이미지 거절',new File(['invalid png'],'broken.png',{type:'image/png'})]]){
    let rejected=false;let message='';try{await cropProductImage(file,{zoom:1,x:.5,y:.5})}catch(error){rejected=true;message=String(error)}add(label,rejected,{rejected,message});
   }
  }catch(error){add('검증 준비',false,{error:String(error)})}
  finally{if(runId.current===id){window.wisShopFixture.cropResult={passed:completed.length===20&&completed.every(row=>row.passed),rows:completed};setBusy(false);setDone(true)}}
 };
 const passed=done&&rows.length===20&&rows.every(row=>row.passed);
 return <section aria-labelledby="crop-quality-title"><h1 id="crop-quality-title" className="text-xl font-bold mb-4">상품 사진 크롭 검증</h1><button type="button" className="rounded-lg bg-blue-600 px-5 py-3 text-white" disabled={busy} onClick={run}>{busy?'크롭·픽셀 검증 중…':'실제 크롭 검증 실행'}</button><p role="status" data-testid="crop-summary" className="my-4 font-bold">{done?(passed?'PASS':'FAIL'):busy?'RUNNING':'대기'} · {rows.filter(row=>row.passed).length}/{rows.length} 통과 · 예정 20건</p><ol>{rows.map((row,index)=><li key={index} className="border-b border-gray-200 py-3" data-testid={'crop-case-'+index}><p className="font-semibold">{row.passed?'PASS':'FAIL'} · {row.label}</p><pre className="text-xs whitespace-pre-wrap break-all mt-2">{JSON.stringify(row,null,2)}</pre></li>)}</ol></section>;
}
function WatermarkQualityProbe(){
 const [rows,setRows]=useState([]);const [busy,setBusy]=useState(false);const [done,setDone]=useState(false);const runId=useRef(0);const previewUrls=useRef([]);
 const clearPreviews=()=>{previewUrls.current.forEach(url=>URL.revokeObjectURL(url));previewUrls.current=[]};
 useEffect(()=>()=>{runId.current+=1;clearPreviews()},[]);
 const run=async()=>{
  const id=++runId.current;const completed=[];clearPreviews();setRows([]);setBusy(true);setDone(false);
  const add=(label,passed,values,blob)=>{
   if(runId.current!==id)return;
   let imageUrl='';if(blob){imageUrl=URL.createObjectURL(blob);previewUrls.current.push(imageUrl)}
   completed.push({label,passed,...values,imageUrl});setRows([...completed]);
  };
  const solidFile=async(width,height,background)=>{
   const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const context=canvas.getContext('2d');if(!context)throw new Error('검증 canvas 생성 실패');context.fillStyle=background?'#ffffff':'#000000';context.fillRect(0,0,width,height);
   const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('검증 PNG 생성 실패')),'image/png'));return new File([blob],'watermark-'+width+'x'+height+'-'+background+'.png',{type:'image/png'});
  };
  const decode=async(blob)=>{
   const url=URL.createObjectURL(blob);
   try{const img=new Image();img.src=url;await img.decode();const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;const context=canvas.getContext('2d');if(!context)throw new Error('픽셀 검증 canvas 생성 실패');context.drawImage(img,0,0);return {width:canvas.width,height:canvas.height,bytes:blob.size,type:blob.type,pixels:context.getImageData(0,0,canvas.width,canvas.height).data}}
   finally{URL.revokeObjectURL(url)}
  };
  const inspect=(decoded,background)=>{
   const {width,height,pixels}=decoded;const short=Math.min(width,height);let blueCount=0,orangeCount=0,blueX=0,orangeX=0,backgroundChanges=0,nonOpaque=0;let minX=width,minY=height,maxX=-1,maxY=-1;
   for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const offset=(y*width+x)*4;const r=pixels[offset],g=pixels[offset+1],b=pixels[offset+2],alpha=pixels[offset+3];
    const isBlue=b-r>60&&b-g>30&&b>100&&r<150&&g<180;const isOrange=r-g>25&&g-b>35&&r>140&&b<140;
    if(isBlue){blueCount++;blueX+=x}if(isOrange){orangeCount++;orangeX+=x}
    if(isBlue||isOrange){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y)}
    if(alpha!==255)nonOpaque++;
    if((x<width-short*.34||y<height-short*.20)&&Math.max(Math.abs(r-background),Math.abs(g-background),Math.abs(b-background))>12)backgroundChanges++;
   }
   const bounds=maxX>=0?{left:minX,top:minY,right:maxX,bottom:maxY,width:maxX-minX+1,height:maxY-minY+1,rightGap:width-1-maxX,bottomGap:height-1-maxY}:null;
   const minimumColorPixels=Math.max(3,Math.floor(short*short*.00003));
   const insideBottomRight=!!bounds&&bounds.left>=width-short*.30-3&&bounds.top>=height-short*.16-3&&bounds.rightGap>=short*.02-2&&bounds.rightGap<=short*.08+2&&bounds.bottomGap>=short*.02-2&&bounds.bottomGap<=short*.09+2&&bounds.width>=short*.17&&bounds.width<=short*.28+3;
   return {width,height,bytes:decoded.bytes,type:decoded.type,blueCount,orangeCount,minimumColorPixels,blueBeforeOrange:blueCount>0&&orangeCount>0&&blueX/blueCount<orangeX/orangeCount,bounds,insideBottomRight,backgroundChanges,nonOpaque,colorsPresent:blueCount>=minimumColorPixels&&orangeCount>=minimumColorPixels};
  };
  const validOutput=(value,limits)=>value.colorsPresent&&value.blueBeforeOrange&&value.insideBottomRight&&value.backgroundChanges===0&&value.nonOpaque===0&&value.bytes<=limits.maxBytes&&['image/webp','image/jpeg'].includes(value.type);
  try{
   for(const [width,height] of [[320,320],[640,640],[1200,1200],[1200,640],[640,1200]]){
    for(const background of [255,0]){
     const file=await solidFile(width,height,background);
     for(const variant of ['detail','preview']){
      if(runId.current!==id)return;const label=width+'×'+height+' '+(background?'흰':'검정')+' 배경 '+variant;
      try{
       const blob=await optimizeProductImage(file,variant);const value=inspect(await decode(blob),background);const limits=PRODUCT_IMAGE_LIMITS[variant];const scale=Math.min(1,limits.maxSize/Math.max(width,height));const expectedWidth=Math.max(1,Math.round(width*scale)),expectedHeight=Math.max(1,Math.round(height*scale));
       add(label,validOutput(value,limits)&&value.width===expectedWidth&&value.height===expectedHeight,{...value,input:{width,height,background},expectedWidth,expectedHeight,maximumBytes:limits.maxBytes},blob);
      }catch(error){add(label,false,{error:String(error)})}
     }
    }
   }
   for(const background of [255,0]){
    const backgroundLabel=background?'흰':'검정';const input=await solidFile(960,640,background);let raw=null;
    try{
     raw=await cropProductImage(input,{zoom:1,x:.5,y:.5});const decoded=await decode(raw);const value=inspect(decoded,background);let changedPixels=0;
     for(let offset=0;offset<decoded.pixels.length;offset+=4)if(decoded.pixels[offset]!==background||decoded.pixels[offset+1]!==background||decoded.pixels[offset+2]!==background||decoded.pixels[offset+3]!==255)changedPixels++;
     add(backgroundLabel+' 원본 크롭에 워터마크 없음',value.width===640&&value.height===640&&value.blueCount===0&&value.orangeCount===0&&changedPixels===0,{...value,changedPixels},raw);
    }catch(error){add(backgroundLabel+' 원본 크롭에 워터마크 없음',false,{error:String(error)})}
    for(const variant of ['detail','preview']){
     if(runId.current!==id)return;const label=backgroundLabel+' 같은 원본 크롭 재시도 '+variant;
     try{
      if(!raw)throw new Error('원본 크롭 실패');const firstBlob=await optimizeProductImage(raw,variant);const retryBlob=await optimizeProductImage(raw,variant);const first=await decode(firstBlob),retry=await decode(retryBlob);const value=inspect(first,background);let differentChannels=0;
      if(first.pixels.length!==retry.pixels.length)differentChannels=Math.max(first.pixels.length,retry.pixels.length);else for(let index=0;index<first.pixels.length;index++)if(first.pixels[index]!==retry.pixels[index])differentChannels++;
      const after=await decode(raw);let rawChangedPixels=0;for(let offset=0;offset<after.pixels.length;offset+=4)if(after.pixels[offset]!==background||after.pixels[offset+1]!==background||after.pixels[offset+2]!==background||after.pixels[offset+3]!==255)rawChangedPixels++;
      add(label,validOutput(value,PRODUCT_IMAGE_LIMITS[variant])&&first.width===640&&first.height===640&&retry.width===first.width&&retry.height===first.height&&differentChannels===0&&rawChangedPixels===0,{...value,retryBytes:retry.bytes,differentChannels,rawChangedPixels},firstBlob);
     }catch(error){add(label,false,{error:String(error)})}
    }
   }
  }catch(error){add('워터마크 검증 준비',false,{error:String(error)})}
  finally{if(runId.current===id){window.wisShopFixture.watermarkResult={passed:completed.length===26&&completed.every(row=>row.passed),rows:completed};setBusy(false);setDone(true)}}
 };
 const passed=done&&rows.length===26&&rows.every(row=>row.passed);
 return <section aria-labelledby="watermark-quality-title"><h1 id="watermark-quality-title" className="text-xl font-bold mb-4">상품 사진 워터마크 검증</h1><button type="button" className="rounded-lg bg-blue-600 px-5 py-3 text-white" disabled={busy} onClick={run}>{busy?'워터마크 픽셀 검증 중…':'실제 워터마크 검증 실행'}</button><p role="status" data-testid="watermark-summary" className="my-4 font-bold">{done?(passed?'PASS':'FAIL'):busy?'RUNNING':'대기'} · {rows.filter(row=>row.passed).length}/{rows.length} 통과 · 예정 26건</p><ol className="grid gap-4 md:grid-cols-2">{rows.map((row,index)=><li key={index} className="min-w-0 border-b border-gray-200 py-3" data-testid={'watermark-case-'+index}><p className="font-semibold">{row.passed?'PASS':'FAIL'} · {row.label}</p>{row.imageUrl&&<img src={row.imageUrl} alt={row.label+' 실제 출력'} className="mt-2 border border-gray-300" style={{width:Math.min(row.width||320,320),maxWidth:'100%',height:'auto'}}/>}<pre className="text-xs whitespace-pre-wrap break-all mt-2">{JSON.stringify({...row,imageUrl:undefined},null,2)}</pre></li>)}</ol></section>;
}
function App(){
 const {confirm}=useAppDialog();
 const [view,setView]=useState(params.get('view')||'student-shop');
 const [products,setProducts]=useState(scenario==='empty'?[]:initialProducts);
 const [orders,setOrders]=useState(scenario==='empty'?[]:initialOrders.map(order=>({...order,readOnly})));
 const [teacherOrders,setTeacherOrders]=useState(scenario==='empty'?[]:initialTeacherOrders);
 const [balance,setBalance]=useState(950);
 const [selectedProductId,setSelectedProductId]=useState('');
 const [memo,setMemo]=useState('');
 const [purchaseQuantity,setPurchaseQuantity]=useState(1);
 const [purchaseFeedback,setPurchaseFeedback]=useState('');
 const [purchaseSubmitting,setPurchaseSubmitting]=useState(false);
 const [orderFilter,setOrderFilter]=useState('all');
 const [selectedOrderId,setSelectedOrderId]=useState('');
 const [orderMemo,setOrderMemo]=useState('');
 const [orderFeedback,setOrderFeedback]=useState('');
 const [savingOrderId,setSavingOrderId]=useState('');
 const [savingStatus,setSavingStatus]=useState(null);
 const [productForm,setProductForm]=useState(emptyForm);
 const [productFeedback,setProductFeedback]=useState('');
 const [productImagePreviewUrl,setProductImagePreviewUrl]=useState('');
 const [productSaving,setProductSaving]=useState(false);
 const [errorCount,setErrorCount]=useState(0);
 const selectedProduct=products.find(p=>p.id===selectedProductId)||null;
 const selectedOrder=orders.find(o=>o.id===selectedOrderId)||null;
 const filteredOrders=orders.filter(o=>orderFilter==='all'||o.status===orderFilter);
 const wallet={uid:'synthetic-student',studentName:'가상학생',grade:'3',class:'1',number:'7',balance,earnedTotal:1900,spentTotal:950,adjustedTotal:0};
 const record=(action,detail)=>activity.push({action,detail});
 const delay=()=>new Promise(resolve=>setTimeout(resolve,scenario==='loading'?6000:650));
 const failOnce=()=>{if(scenario==='error'&&errorCount===0){setErrorCount(1);return true}return false};
 const selectProduct=id=>{setSelectedProductId(id);setMemo('');setPurchaseQuantity(1);setPurchaseFeedback('')};
 const submitPurchase=async()=>{
  if(readOnly||purchaseSubmitting||!selectedProduct)return;
  setPurchaseSubmitting(true);await delay();
  if(failOnce()){setPurchaseFeedback('주문을 저장하지 못했습니다. 입력한 메모를 확인하고 다시 시도해 주세요.');setPurchaseSubmitting(false);return;}
  record('purchase',{productId:selectedProduct.id,quantity:purchaseQuantity});
  setBalance(v=>v-selectedProduct.price*purchaseQuantity);
  setProducts(list=>list.map(p=>p.id===selectedProduct.id?{...p,availableStock:p.availableStock-purchaseQuantity,reservedStock:p.reservedStock+purchaseQuantity}:p));
  setOrders(list=>[{...initialOrders[0],id:'order-new-'+(list.length+1),productId:selectedProduct.id,productName:selectedProduct.name,quantity:purchaseQuantity,unitPrice:selectedProduct.price,priceSnapshot:selectedProduct.price*purchaseQuantity,memo,studentMemo:memo,requestedAt:at(3)},...list]);
  setSelectedProductId('');setPurchaseFeedback('주문이 접수되었습니다.');setPurchaseSubmitting(false);
 };
 const cancelOrder=async(orderOrId)=>{
  const id=typeof orderOrId==='string'?orderOrId:orderOrId.id;const order=orders.find(o=>o.id===id);
  if(readOnly||!order||savingOrderId)return;
  if(!await confirm({title:'주문을 취소할까요?',message:order.productName+' 주문을 취소하면 '+order.priceSnapshot.toLocaleString()+' 위스를 돌려받습니다.',confirmLabel:'취소하고 환불받기',tone:'warning'}))return;
  setSavingOrderId(id);setOrderFeedback('');await delay();
  if(failOnce()){setOrderFeedback('주문을 취소하지 못했습니다. 다시 시도해 주세요.');setSavingOrderId('');return;}
  record('cancel',id);
  setOrders(list=>list.map(o=>o.id===id?{...o,status:'cancelled'}:o));
  setBalance(v=>v+order.priceSnapshot);setProducts(list=>list.map(p=>p.id===order.productId?{...p,availableStock:p.availableStock+order.quantity,reservedStock:Math.max(0,p.reservedStock-order.quantity)}:p));setOrderFeedback('주문을 취소하고 위스를 돌려받았습니다.');setSavingOrderId('');
 };
 const saveOrder=async(status)=>{
  if(readOnly||!selectedOrder||savingOrderId)return;
  setSavingOrderId(selectedOrder.id);setSavingStatus(status);setOrderFeedback('');await delay();
  if(failOnce()){setOrderFeedback('처리하지 못했습니다. 입력한 메모를 확인하고 다시 시도해 주세요.');setSavingOrderId('');setSavingStatus(null);return;}
  if(status==='cancelled'||status==='rejected'){setBalance(v=>v+selectedOrder.priceSnapshot);setProducts(list=>list.map(p=>p.id===selectedOrder.productId?{...p,availableStock:p.availableStock+selectedOrder.quantity,reservedStock:Math.max(0,p.reservedStock-selectedOrder.quantity)}:p));}
  if(status==='fulfilled')setProducts(list=>list.map(p=>p.id===selectedOrder.productId?{...p,reservedStock:Math.max(0,p.reservedStock-selectedOrder.quantity),soldStock:p.soldStock+selectedOrder.quantity}:p));
  record('status',{id:selectedOrder.id,status});setOrders(list=>list.map(o=>o.id===selectedOrder.id?{...o,status,reviewReason:orderMemo,reviewedAt:at(4),[status==='approved'?'approvedAt':status==='ready'?'readyAt':status==='fulfilled'?'fulfilledAt':'cancelledAt']:at(4)}:o));setOrderFeedback('주문 처리가 저장되었습니다.');setSavingOrderId('');setSavingStatus(null);
 };
 const reviewTeacherOrders=async(items,onProgress)=>{
  if(readOnly)return null;
  const succeeded=[];const timeKey={approved:'approvedAt',ready:'readyAt',fulfilled:'fulfilledAt',cancelled:'cancelledAt',rejected:'reviewedAt'};
  const apply=()=>setTeacherOrders(list=>list.map(o=>{const done=succeeded.find(r=>r.orderId===o.id);const item=items.find(i=>i.orderId===o.id);return done?{...o,status:done.status,reviewReason:item.memo||'',reviewedAt:at(5),[timeKey[done.status]]:at(5)}:o}));
  onProgress(0,items.length);
  for(const item of items){
   await new Promise(resolve=>setTimeout(resolve,scenario==='loading'?1500:350));
   if(scenario==='error'&&!teacherReviewFailed&&succeeded.length===1){teacherReviewFailed=true;record('review-failed',item.orderId);apply();return {succeeded,failed:{orderId:item.orderId,error:new Error('주문 처리 상태가 바뀌었습니다. 목록을 새로고침해 주세요.')}};}
   succeeded.push({orderId:item.orderId,transactionId:'',status:item.nextStatus});record('review',item);onProgress(succeeded.length,items.length);
  }
  apply();await new Promise(resolve=>setTimeout(resolve,250));
  return {succeeded,failed:null};
 };
 const editProduct=p=>{setProductForm({...emptyForm(),...p,price:String(p.price),stock:String(p.stock),sortOrder:String(p.sortOrder)});setProductImagePreviewUrl(p.previewImageUrl||p.imageUrl);setProductFeedback('')};
 const saveProduct=async(event)=>{
  event.preventDefault();if(readOnly||productSaving)return;setProductSaving(true);setProductFeedback('');await delay();
  if(failOnce()){setProductFeedback('저장하지 못했습니다. 입력한 내용을 확인하고 다시 시도해 주세요.');setProductSaving(false);return;}
  const item={...productForm,id:productForm.id||'product-new-'+products.length,price:Number(productForm.price),stock:Number(productForm.stock),reservedStock:Number(productForm.reservedStock||0),soldStock:Number(productForm.soldStock||0),availableStock:Number(productForm.stock)-Number(productForm.reservedStock||0)-Number(productForm.soldStock||0),sortOrder:Number(productForm.sortOrder),imageUrl:productImagePreviewUrl||productForm.imageUrl,previewImageUrl:productImagePreviewUrl||productForm.previewImageUrl};
  record('product-save',item.id);setProducts(list=>list.some(p=>p.id===item.id)?list.map(p=>p.id===item.id?item:p):[...list,item]);setProductFeedback('상품이 저장되었습니다.');setProductForm(emptyForm());setProductImagePreviewUrl('');setProductSaving(false);
 };
 const changeView=value=>{setView(value);setSelectedProductId('');setOrderFilter('all');setSelectedOrderId('');setOrderFeedback('')};
 return <>
  <nav className="fixture-toolbar" aria-label="합성 검증 화면 선택">{[['student-shop','학생 상점'],['student-orders','학생 주문'],['teacher-products','교사 상품'],['teacher-orders','교사 주문'],['image-quality','이미지 검증'],['crop-quality','크롭 검증'],['watermark-quality','워터마크 검증']].map(([key,label])=><button key={key} type="button" aria-pressed={view===key} onClick={()=>changeView(key)}>{label}</button>)}<span>합성 데이터 · {scenario}{readOnly?' · 읽기 전용':''}</span></nav>
  <main className={view.startsWith('teacher')?'fixture-main teacher-layout':'fixture-main student-layout'}>
   {scenario==='archive'&&<div className="fixture-archive" role="status">2025학년도 2학기 · 이전 학기 조회</div>}
   {view==='image-quality'&&<ImageQualityProbe/>}
   {view==='crop-quality'&&<CropQualityProbe/>}
   {view==='watermark-quality'&&<WatermarkQualityProbe/>}
   {view==='student-shop'&&<StudentPointShopTab wallet={wallet} products={products.filter(p=>p.isActive)} selectedProduct={selectedProduct} purchaseMemo={memo} purchaseSubmitting={purchaseSubmitting} purchaseFeedback={purchaseFeedback} purchaseQuantity={purchaseQuantity} onPurchaseQuantityChange={setPurchaseQuantity} onSelectProduct={selectProduct} onPurchaseMemoChange={setMemo} onCloseRequest={()=>!purchaseSubmitting&&setSelectedProductId('')} onSubmitPurchaseRequest={submitPurchase} onOpenOrders={()=>changeView('student-orders')}/>}
   {view==='student-orders'&&<StudentPointOrdersTab orders={filteredOrders} orderFilter={orderFilter} onOrderFilterChange={setOrderFilter} onCancelOrder={readOnly?undefined:cancelOrder} cancellingOrderId={savingOrderId} feedback={orderFeedback} onOpenShop={()=>changeView('student-shop')}/>}
   {view==='teacher-products'&&<PointProductsTab products={products} productForm={productForm} productFeedback={productFeedback} canManage={!readOnly} readOnly={readOnly} productImagePreviewUrl={productImagePreviewUrl} productImageUploading={productSaving} productSaving={productSaving} productOrderDirty={false} productOrderSaving={false} productOrderFeedback="" onProductFormChange={setProductForm} onProductImageChange={file=>{if(file){setProductImagePreviewUrl(URL.createObjectURL(file));record('local-image',file.name)}}} onEditProduct={editProduct} onResetForm={()=>{setProductForm(emptyForm());setProductImagePreviewUrl('');setProductFeedback('')}} onToggleProduct={p=>{record('toggle',p.id);setProducts(list=>list.map(item=>item.id===p.id?{...item,isActive:!item.isActive}:item))}} onDeleteProduct={p=>{record('delete',p.id);setProducts(list=>list.filter(item=>item.id!==p.id))}} onReorderProducts={()=>{}} onSaveProductOrder={()=>{}} onSubmit={saveProduct}/>}
   {view==='teacher-orders'&&<PointRequestsTab orders={teacherOrders} canManage={!readOnly} onReviewOrders={reviewTeacherOrders} onRefresh={()=>delay()}/>}
  </main>
  <details className="fixture-metrics"><summary>합성 검증 기록</summary><p>잔액 {balance} · 주문 {orders.length}건 · 로컬 작업 {activity.length}회</p><pre>{JSON.stringify(activity,null,2)}</pre></details>
 </>;
}
createRoot(document.getElementById('root')).render(<AppDialogProvider><App/></AppDialogProvider>);
`;

async function compileFixture() {
  const bundle = await build({
    stdin: { contents: entry, loader: "tsx", resolveDir: root },
    bundle: true,
    write: false,
    metafile: true,
    format: "esm",
    platform: "browser",
    outfile: path.join(os.tmpdir(), "wis-shop-fixture.js"),
    loader: {
      ".svg": "dataurl",
      ".png": "dataurl",
      ".webp": "dataurl",
      ".woff2": "dataurl",
    },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "reject-production-services",
        setup(plugin) {
          plugin.onResolve(
            {
              filter:
                /(?:^|\/)contexts\/AuthContext$|(?:^|\/)lib\/firebase$|^firebase(?:\/|$)/,
            },
            (args) => {
              throw new Error(
                `Shop fixture unexpectedly imports production services: ${args.path}`,
              );
            },
          );
        },
      },
    ],
  });
  if (
    Object.keys(bundle.metafile.inputs).some((name) =>
      /node_modules[\\/](@firebase|firebase)[\\/]/.test(name),
    )
  ) {
    throw new Error("Live Firebase runtime was included in shop fixture");
  }
  return {
    js: bundle.outputFiles.find((file) => file.path.endsWith(".js")).text,
    css: bundle.outputFiles
      .find((file) => file.path.endsWith(".css"))
      .text.replace(/@import\s+url\([^;]+;/g, ""),
  };
}
let compiled = await compileFixture();
if (process.argv.includes("--check")) {
  console.log(
    "Shop fixture bundle PASS; production services excluded; no server started.",
  );
  process.exit(0);
}
const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>위스 상점 · 합성 검증</title><script src="/tailwind.js"></script><link rel="stylesheet" href="/fixture.css"><style>body{margin:0;background:#f9fafb}#root{width:100%;min-width:0}.fixture-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px;border-bottom:1px solid #e5e7eb;background:white;font-size:12px}.fixture-toolbar button{min-height:44px;padding:8px 12px;border:1px solid #d1d5db;border-radius:8px}.fixture-toolbar button[aria-pressed=true]{background:#eff6ff;color:#1e3a8a}.fixture-main{max-width:1280px;margin:auto;padding:24px!important;min-height:70vh}.fixture-archive{padding:12px 16px;background:#fffbeb;margin-bottom:16px;border:1px solid #fde68a}.fixture-metrics{margin:24px;font-size:12px}.fixture-metrics pre{white-space:pre-wrap;overflow-wrap:anywhere}@media(max-width:639px){.fixture-main{padding:16px!important}}</style></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>`;

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    const viewport = Number(url.searchParams.get("viewport"));
    if (
      url.pathname === "/" &&
      [320, 390, 768, 1280, 1440].includes(viewport)
    ) {
      url.searchParams.delete("viewport");
      res.setHeader("Content-Type", "text/html;charset=utf-8");
      res.end(
        `<!doctype html><html lang="ko"><meta charset="utf-8"><title>위스 상점 ${viewport}px 검증</title><body style="margin:0;background:#e5e7eb"><iframe title="위스 상점 ${viewport}px" src="/${url.search}" style="display:block;width:${viewport}px;height:100vh;margin:0 auto;border:0;background:white"></iframe></body></html>`,
      );
      return;
    }
    // Rebuild before HTML so concurrently requested JS/CSS use the same version.
    if (url.pathname === "/") compiled = await compileFixture();
    const files = {
      "/fixture.js": ["text/javascript", compiled.js],
      "/fixture.css": ["text/css", compiled.css],
      "/tailwind.js": ["text/javascript", tailwind],
    };
    const [type, body] = files[url.pathname] || ["text/html", html];
    res.setHeader("Content-Type", `${type};charset=utf-8`);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-eval'; font-src 'self' data:; frame-src 'self'",
    );
    res.end(body);
  } catch (error) {
    console.error(error);
    res.writeHead(500, { "Content-Type": "text/plain;charset=utf-8" });
    res.end(String(error));
  }
});
await new Promise((resolve) =>
  server.listen(
    Number(process.env.WIS_SHOP_QA_PORT || 4327),
    "127.0.0.1",
    resolve,
  ),
);
console.log(
  JSON.stringify({
    origin: `http://127.0.0.1:${server.address().port}`,
    views: [
      "student-shop",
      "student-orders",
      "teacher-products",
      "teacher-orders",
      "image-quality",
      "crop-quality",
      "watermark-quality",
    ],
    scenarios: ["normal", "empty", "error", "loading", "readonly", "archive"],
    viewportWidths: [320, 390, 768, 1280, 1440],
    example: "/?view=student-shop&scenario=normal&viewport=390",
    productionServices: false,
    notes:
      "State is synthetic and resets on refresh. Server transitions require separate emulator tests. Refresh recompiles current component sources.",
  }),
);
