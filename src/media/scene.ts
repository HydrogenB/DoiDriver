import {drawVehicle} from '../map/vehicle';
import {integer,percent} from '../format';
import {routeSegments} from '../../public/trip.js';
import {t,type Locale} from '../i18n';
import {terrainAttribution} from '../map/cache';
import type {Summary} from '../history/stats';
import type {Frame} from './encode';
import type {Cut,Location,SceneState} from './timeline';
import {relief,type Camera,type Terrain} from './terrain';
export {project,terrainHeight} from './terrain';
export type {Terrain,Camera} from './terrain';
export type {SceneState} from './timeline';

type Output={format?:'video'|'gif'|'png';width:number;height:number;language:Locale;fps:number};
export type Layers=Partial<Record<'speed'|'altitude'|'grade'|'map',{x:number;y:number}>>;
export type ReplayRecipe=Output & Cut & {camera:Camera;mode:'A'|'B'|'C';terrain?:Terrain;layers?:Layers};
export type Recipe=ReplayRecipe | (Output & {summary:Summary;mode:'month'});
type Ctx=CanvasRenderingContext2D;
type Values={speed:string;grade:number|null;altitude:number|null;heading:number|null};
type Live=Values & {route:(Location & {segment?:number;segmentId?:number})[];car:Location|null};
export function captureLive({route,car,speed,grade,altitude,heading}:Live){
  return {routes:routeSegments(route).map((r:Location[])=>r.map(({lat,lon})=>({lat,lon}))),
    car:car&&{lat:car.lat,lon:car.lon},speed,grade,altitude,heading};
}

const paper='#fffcf2',sun='#ffda71',pine='#102c27';
function text(c:Ctx,value:string,x:number,y:number,size=22,color=paper,max=920){
  c.fillStyle=color;
  c.font='bold '+size+'px "Noto Sans Thai","Noto Sans",sans-serif';
  c.fillText(value,x,y,max);
}
function box(c:Ctx,x:number,y:number,w:number,h:number){
  c.fillStyle=pine;
  c.beginPath();c.roundRect(x,y,w,h,12);c.fill();
}
function brand(c:Ctx,terrain=false){
  box(c,10,487,160,46);
  c.fillStyle=sun;c.beginPath();c.moveTo(21,519);c.lineTo(35,497);c.lineTo(49,519);c.fill();
  text(c,'DoiDriver',55,518,22,paper,108);
  if(terrain){
    box(c,179,491,770,42);
    text(c,terrainAttribution,192,517,16,paper,740);
  }
}
function marker(c:Ctx,x:number,y:number){
  c.fillStyle=sun;c.strokeStyle=pine;c.lineWidth=5;
  c.beginPath();c.arc(x,y,11,0,Math.PI*2);c.fill();c.stroke();
}
export function trace(c:Ctx,routes:Location[][],car:(Location & {heading?:number|null})|null,x:number,y:number,w:number,h:number,progress?:SceneState,minSpan=1e-7,colour?:(p:Location)=>string,detail=false){
  let west=Infinity,east=-Infinity,north=-Infinity,south=Infinity;
  for(const route of [...routes,car?[car]:[]])for(const p of route){
    west=Math.min(west,p.lon);east=Math.max(east,p.lon);
    north=Math.max(north,p.lat);south=Math.min(south,p.lat);
  }
  if(!Number.isFinite(west))return;
  const lonScale=Math.cos((south+north)*Math.PI/360);
  const s=Math.min((w-40)/Math.max(minSpan,(east-west)*lonScale),(h-40)/Math.max(minSpan,north-south));
  const px=(p:Location)=>x+w/2+(p.lon-(west+east)/2)*lonScale*s;
  const py=(p:Location)=>y+h/2-(p.lat-(south+north)/2)*s;
  c.strokeStyle=detail?'#057463':'#86e6c2';c.lineWidth=detail?10:6;c.lineJoin=c.lineCap='round';
  for(const route of routes){
    c.beginPath();
    route.forEach((p,i)=>i?c.lineTo(px(p),py(p)):c.moveTo(px(p),py(p)));
    if(detail){c.save();c.lineWidth=17;c.strokeStyle='#ffffffdb';c.stroke();c.restore();}
    c.stroke();
    if(route.length===1)marker(c,px(route[0]),py(route[0]));
  }
  if(colour){
    for(const route of routes)for(let i=1;i<route.length;i++){
      const a=route[i-1],b=route[i];
      c.strokeStyle=colour(b);c.beginPath();c.moveTo(px(a),py(a));c.lineTo(px(b),py(b));c.stroke();
    }
  }
  if(progress&&!colour){
    c.strokeStyle=detail?'#f84936':sun;c.lineWidth=detail?10:7;
    for(const route of progress.routes){
      if(!route.length||route[0].ms>progress.ms)continue;
      c.beginPath();
      for(const point of route){
        if(point.ms>progress.ms)break;
        c.lineTo(px(point),py(point));
      }
      if(progress.point?.segment===route[0].segment&&progress.ms<=route[route.length-1].ms)
        c.lineTo(px(progress.point),py(progress.point));
      c.stroke();
    }
    const start=progress.points[0],finish=progress.points.at(-1);
    if(start)marker(c,px(start),py(start));
    if(finish)marker(c,px(finish),py(finish));
  }
  if(car)drawVehicle(c,px(car),py(car),detail?62:progress?48:38,car.heading??0);
}
const rounded=(n?:number|null)=>n==null?'—':integer.format(n);
function gauges(c:Ctx,v:Values,lang:Locale,layers:Layers){
  const values={speed:v.speed+' km/h',altitude:rounded(v.altitude)+' m',grade:(v.grade===null?'—':percent.format(Math.round(v.grade)))+' %'};
  for(const key of ['speed','altitude','grade'] as const){
    const pos=layers[key];
    if(!pos)continue;
    const x=Math.max(0,Math.min(760,pos.x*960)),y=Math.max(0,Math.min(394,pos.y*540));
    box(c,x,y,200,86);
    text(c,t(key,lang),x+14,y+27,18,'#a1ddc5',172);
    text(c,values[key],x+14,y+68,34,paper,172);
  }
}
const top={speed:{x:.02,y:.03},altitude:{x:.24,y:.03},grade:{x:.46,y:.03}};
function chart(c:Ctx,state:SceneState){
  box(c,188,393,758,90);
  let low=Infinity,high=-Infinity;
  for(const {altitude:a} of state.points)if(a!==null){low=Math.min(low,a);high=Math.max(high,a);}
  const x=(ms:number)=>205+ms/state.durationMs*720;
  c.strokeStyle='#90ebc5';c.lineWidth=3;
  for(const route of state.routes){
    c.beginPath();let line=false;
    for(const {altitude:a,ms} of route){
      if(a===null){line=false;continue;}
      const y=470-60*(a-low)/Math.max(1,high-low);
      if(line)c.lineTo(x(ms),y);
      else c.moveTo(x(ms),y);
      line=true;
    }
    c.stroke();
  }
  c.fillStyle=sun;c.fillRect(x(state.ms)-2,401,4,73);
}

export function liveScene(c:Ctx,shot:ReturnType<typeof captureLive>,lang:Locale){
  c.fillStyle='#24443e';c.fillRect(0,0,960,540);
  trace(c,shot.routes,shot.car&&{...shot.car,heading:shot.heading},12,110,936,365);
  gauges(c,shot,lang,top);
  text(c,rounded(shot.heading)+'°',740,72,34);
  brand(c);
}

function month(c:Ctx,s:Summary,lang:Locale){
  trace(c,s.routes,null,24,64,565,410);
  text(c,s.month??'',30,54,36,sun);
  box(c,595,44,340,435);
  const rows=[
    ['tripCount',String(s.tripCount)],['distance',(s.distance/1000).toFixed(2)+' km'],
    ['driveTime',Math.floor(s.driveMs/3600000)+' h '+Math.floor(s.driveMs/60000%60)+' min'],
    ['ascent',rounded(s.ascent)+' m'],['high',rounded(s.high)+' m'],['steepest',rounded(s.maxGrade)+' %']
  ];
  rows.forEach(([key,value],i)=>{
    text(c,t(key,lang),616,78+i*70,18,'#a1ddc5',290);
    text(c,value,616,112+i*70,28,paper,290);
  });
}

function portrait(c:Ctx,state:SceneState,r:ReplayRecipe,scrubbing:boolean){
  const p=state.point;
  if(r.mode==='A'){
    if(!r.terrain)throw Error('Missing terrain');
    if(p){
      c.save();
      c.beginPath();c.rect(0,0,540,725);c.clip();
      c.translate(-210,105);
      relief(c,r.terrain,r.camera,p,state.routes,scrubbing ? 12 : 24);
      drawVehicle(c,480,245,64,(p.heading??r.camera.bearing)-r.camera.bearing,r.camera.pitch);
      c.restore();
    }
  }else if(r.mode==='B'){
    const sky=c.createLinearGradient(0,0,0,960);
    sky.addColorStop(0,'#173c35');sky.addColorStop(.6,'#24574c');sky.addColorStop(1,'#112f29');
    c.fillStyle=sky;c.fillRect(0,0,540,960);
    c.fillStyle='#cbffeb29';
    for(let y=24;y<660;y+=30)for(let x=15;x<540;x+=30)c.fillRect(x,y,2,2);
    trace(c,state.routes,p,26,98,488,526,state);
  }else if(r.layers?.map){
    const {x,y}=r.layers.map;
    const left=Math.max(0,Math.min(260,x*540)),top=Math.max(0,Math.min(696,y*960));
    box(c,left,top,280,200);trace(c,state.routes,p,left,top,280,200);
  }
  if(r.mode!=='C'){
    box(c,18,20,210,55);
    text(c,(state.ms/1000).toFixed(2)+' s',34,57,29,sun,180);
    if(!p)text(c,t('replayGap',r.language),32,356,28,sun,470);
    c.save();c.translate(18,765);c.scale(504/758,1.25);c.translate(-188,-393);chart(c,state);c.restore();
  }
  const values={speed:rounded(p?.kmh)+' km/h',altitude:rounded(p?.altitude)+' m',grade:(p?.grade==null?'—':percent.format(Math.round(p.grade)))+' %'};
  (['speed','altitude','grade'] as const).forEach((key,i)=>{
    const pos=r.mode==='C'?r.layers?.[key]:{x:(18+i*170)/540,y:652/960};
    if(!pos)return;
    const x=Math.max(0,Math.min(376,pos.x*540)),y=Math.max(0,Math.min(800,pos.y*960));
    box(c,x,y,164,96);
    text(c,t(key,r.language),x+11,y+31,20,'#a1ddc5',142);
    text(c,values[key],x+11,y+73,31,paper,142);
  });
  c.save();c.translate(8,414);brand(c);c.restore();
  if(r.mode==='A')text(c,terrainAttribution,189,931,15,paper,333);
}

export function paintScene(c:Ctx,state:SceneState|null,r:Recipe,scrubbing=false){
  if(r.mode!=='month'&&r.height>r.width){
    if(!state)throw Error('Missing replay state');
    c.setTransform(r.width/540,0,0,r.height/960,0,0);
    c.clearRect(0,0,540,960);
    if(r.mode!=='C'){c.fillStyle='#173c35';c.fillRect(0,0,540,960);}
    portrait(c,state,r,scrubbing);
    return;
  }
  c.setTransform(r.width/960,0,0,r.height/540,0,0);
  c.clearRect(0,0,960,540);
  if(r.mode!=='C'){c.fillStyle='#24443e';c.fillRect(0,0,960,540);}
  if(r.mode==='month')month(c,r.summary,r.language);
  else {
    if(!state)throw Error('Missing replay state');
    const p=state.point;
    if(r.mode==='A'){
      if(!r.terrain)throw Error('Missing terrain');
      if(p){relief(c,r.terrain,r.camera,p,state.routes,scrubbing ? 12 : 24);drawVehicle(c,480,245,68,(p.heading??r.camera.bearing)-r.camera.bearing,r.camera.pitch);}
    }else if(r.mode==='B')trace(c,state.routes,p,10,107,940,280,state);
    else if(r.layers?.map){
      const x=Math.max(0,Math.min(680,r.layers.map.x*960)),y=Math.max(0,Math.min(280,r.layers.map.y*540));
      box(c,x,y,280,200);trace(c,state.routes,p,x,y,280,200);
    }
    if(r.mode!=='C'){
      chart(c,state);
      box(c,690,17,250,80);
      text(c,(state.ms/1000).toFixed(2)+' s',708,66,29,sun,210);
      if(!p)text(c,t('replayGap',r.language),320,253,30,sun,450);
    }
    gauges(c,{speed:rounded(p?.kmh),altitude:p?.altitude??null,grade:p?.grade??null,heading:p?.heading??null},
      r.language,r.mode==='C'?r.layers??{}:top);
  }
  brand(c,r.mode==='A');
}

export function draw(state:SceneState|null,r:Recipe):Frame{
  const canvas=document.createElement('canvas');
  canvas.width=r.width;canvas.height=r.height;
  try{
    const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
    paintScene(ctx,state,r);
    const timestamp=r.mode==='month'||!state?0:Math.round((state.ms-r.startMs)*1000/r.speed);
    return {rgba:ctx.getImageData(0,0,r.width,r.height).data,timestamp};
  }finally{canvas.width=0;}
}
