import {summarize,type Summary} from '../history/stats';
import {kilometers,meters} from '../format';
import {t,type Locale} from '../i18n';
import {terrainAttribution} from '../map/cache';
import {ribbon,legend,type RouteLook} from './ribbon';
import {at} from '../obd/protocol';
import {cinema} from './cinema';
import {trace} from './scene';
import {loadTerrain,type Camera,type Terrain} from './terrain';
import {sample,type Cut,type SceneState} from './timeline';
import {encode,type VideoSpec} from './encode';
import {probe} from './probe';
import {verifyVideo} from './export';
import type {TripSnapshot} from '../recorder/web';

export type Crop={x:number;y:number;zoom:number};
export type StoryDesign={
  still?:StoryVideo;
  image?:ImageBitmap;
  crop?:Crop;
  title:string;
  language:Locale;
  summary:Summary;
  logo:CanvasImageSource|null;
};
export type StoryVideo=RouteLook & {
  cut:Cut;
  seconds:15|30|45|60;
  music?:boolean;
  performanceOverlay?:boolean;
  camera:Camera;
  terrain?:Terrain;
};
export const storyCamera:Camera={bearing:0,pitch:54,distance:760};
export function prepareStoryTerrain(cut:Cut,camera:Camera,signal:AbortSignal){
  return loadTerrain(cut,{...camera,distance:Math.max(760,camera.distance)},signal,true);
}

export function tripTime(ms:number){
  const seconds=Math.max(0,Math.floor(ms/1000));
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
    .map(value=>String(value).padStart(2,'0')).join(':');
}
export function tripAverage(summary:Summary){
  return summary.driveMs>0 ? summary.distance/summary.driveMs*3600 : null;
}
export function storySummary(trip:TripSnapshot,video?:StoryVideo):Summary{
  if(!video)return summarize([trip]);
  const {cut}=video;
  const indexed=sample(trip,cut.startMs);
  if(cut.startMs===0&&cut.endMs===indexed.durationMs)return summarize([trip]);
  const end=sample(trip,cut.endMs);
  const points=indexed.points.filter(p=>p.ms>cut.startMs&&p.ms<cut.endMs);
  const kept=[indexed.point,...points,end.point].filter(p=>p!==null);
  const routes:Summary['routes']=[];
  let segment:number|undefined;
  let distance=0,driveMs=0,high:number|null=null;
  for(const [i,point] of kept.entries()){
    if(point.segment!==segment){routes.push([]);segment=point.segment;}
    else if(i){
      distance+=Math.max(0,point.distance-kept[i-1].distance);
      driveMs+=point.ms-kept[i-1].ms;
    }
    routes.at(-1)!.push(point);
    if(point.altitude!==null)high=Math.max(high??point.altitude,point.altitude);
  }
  return {tripCount:1,distance,driveMs,high,maxGrade:null,ascent:0,descent:0,hasElevationPair:false,routes};
}

const clamp=(n:number)=>Math.max(0,Math.min(1,n));

const mint='#aaddc5',sun='#ffcf68',white='#fbfff9';
function canvasText(c:CanvasRenderingContext2D,copy:string,x:number,y:number,size:number,color=white,width=466){
  c.fillStyle=color;
  c.font='700 '+size+'px "Noto Sans Thai","Noto Sans",sans-serif';
  c.fillText(copy,x,y,width);
}
function backdrop(c:CanvasRenderingContext2D){
  const fill=c.createLinearGradient(30,0,480,960);
  fill.addColorStop(0,'#142921');
  fill.addColorStop(.62,'#23584b');
  fill.addColorStop(1,'#0e2621');
  c.fillStyle=fill;
  c.fillRect(0,0,540,960);
}
function photo(c:CanvasRenderingContext2D,image:ImageBitmap,crop:Crop){
  const zoom=Math.max(540/image.width,960/image.height)*crop.zoom;
  const width=image.width*zoom,height=image.height*zoom;
  c.drawImage(image,(540-width)*crop.x,(960-height)*crop.y,width,height);
  const shade=c.createLinearGradient(0,0,0,960);
  shade.addColorStop(0,'#101f1cd1');
  shade.addColorStop(.33,'#132b2366');
  shade.addColorStop(.64,'#12251c80');
  shade.addColorStop(1,'#091811ed');
  c.fillStyle=shade;
  c.fillRect(0,0,540,960);
}
function footer(c:CanvasRenderingContext2D,d:StoryDesign){
  c.save();
  c.globalAlpha=.62;
  if(d.logo)c.drawImage(d.logo,36,803,23,23);
  canvasText(c,'DoiDriver',d.logo?66:36,821,17);
  c.restore();
}
function metrics(c:CanvasRenderingContext2D,d:StoryDesign,point?:SceneState['point']){
  const average=tripAverage(d.summary);
  const current=point!==undefined;
  const speed=(current?point?.kmh:average) ?? null;
  const values=[
    [t('distance',d.language),kilometers(d.summary.distance)+' km'],
    [t(current?'speed':'storyAverage',d.language),speed===null?'—':Math.round(speed)+' km/h'],
    [t('high',d.language),meters(d.summary.high)]
  ];
  values.forEach(([label,value],i)=>{
    const x=36+i*164;
    canvasText(c,label,x,706,15,mint,149);
    canvasText(c,value,x,750,29,white,149);
  });
}
export function paintStoryImage(c:CanvasRenderingContext2D,d:StoryDesign,image?:ImageBitmap,crop:Crop={x:.5,y:.5,zoom:1}){
  c.setTransform(c.canvas.width/540,0,0,c.canvas.height/960,0,0);
  if(d.still)return paintStoryVideo(c,d,d.still,1,false,true);
  if(image)photo(c,image,crop);
  else backdrop(c);
  canvasText(c,d.title,36,151,39);
  c.save();
  c.shadowColor='#071813';c.shadowBlur=12;
  trace(c,d.summary.routes,null,44,214,452,432);
  c.restore();
  metrics(c,d);
  footer(c,d);
}

export function storyTime(video:StoryVideo,progress:number){
  const {startMs,endMs}=video.cut;
  if(video.style&&video.style!=='terrain')return startMs+clamp(progress*45/38)*(endMs-startMs);
  return startMs+clamp((progress*45-8)/30)*(endMs-startMs);
}
function storyTrack(video:StoryVideo,state:SceneState){
  const {startMs,endMs}=video.cut;
  const step=video.style==='ribbon'?1:Math.max(1,Math.ceil(state.points.length/10000));
  const compact=(route:typeof state.points)=>route.filter((_,index)=>index%step===0||index===route.length-1);
  if(startMs===0&&endMs===state.durationMs)return step===1?state.routes:state.routes.map(compact);
  const a=sample(video.cut.trip,startMs).point,b=sample(video.cut.trip,endMs).point;
  return state.routes.filter(r=>r[0].ms<=endMs&&r.at(-1)!.ms>=startMs).map(route=>{
    const clipped=route.filter(p=>p.ms>=startMs&&p.ms<=endMs);
    if(a?.segment===route[0].segment&&a.ms<route.at(-1)!.ms&&clipped[0]?.ms!==a.ms)clipped.unshift(a);
    if(b?.segment===route[0].segment&&b.ms>route[0].ms&&clipped.at(-1)?.ms!==b.ms)clipped.push(b);
    return step===1?clipped:compact(clipped);
  }).filter(r=>r.length);
}
const storyRoutes=new WeakMap<StoryVideo,ReturnType<typeof storyTrack>>();
export function paintStoryVideo(c:CanvasRenderingContext2D,d:StoryDesign,video:StoryVideo,progress:number,preview=false,still=false){
  const state=sample(video.cut.trip,storyTime(video,progress));
  let routes=storyRoutes.get(video);
  if(!routes){routes=storyTrack(video,state);storyRoutes.set(video,routes);}
  c.setTransform(c.canvas.width/540,0,0,c.canvas.height/960,0,0);
  if(video.style&&!video.terrain){
    if(d.image)photo(c,d.image,d.crop??{x:.5,y:.5,zoom:1});
    else backdrop(c);
    canvasText(c,d.title,36,151,39);
    const moving=!still&&progress<38/45;
    ribbon(c,routes,video,state.ms,moving?state.point:undefined);
    metrics(c,d,moving?state.point:undefined);
    if(moving&&state.point){
      const p=state.point;
      canvasText(c,meters(p.altitude),36,195,23);
      if(video.performanceOverlay&&video.cut.trip.obd){
        const data=at(video.cut.trip.obd,p.utcMs);
        const parts=[data.rpm==null?'':Math.round(data.rpm)+' RPM',data.load==null?'':Math.round(data.load)+'% LOAD',data.coolant==null?'':Math.round(data.coolant)+'°C'].filter(Boolean);
        canvasText(c,parts.join('  ·  '),36,659,17);
      }
    }
    legend(c,routes,video);footer(c,d);return;
  }
  cinema(c,video,routes,state,progress,preview,d.title,d.language==='th',d.summary.distance,still);
  if(still){canvasText(c,d.title,36,151,39);metrics(c,d);}
  c.save();
  if(!still)c.translate(0,60);
  legend(c,routes,video);
  c.restore();
  c.save();
  c.translate(0,47);
  footer(c,d);
  if(video.terrain)canvasText(c,terrainAttribution,36,854,11,white,470);
  c.restore();
}

export async function renderStory(d:StoryDesign,video:StoryVideo|undefined,image:ImageBitmap|undefined,crop:Crop,signal:AbortSignal,progress:(value:number)=>void,resolution:1080|720=1080){
  signal.throwIfAborted();
  await document.fonts.ready;
  const canvas=document.createElement('canvas');
  canvas.width=1080;canvas.height=1920;
  const c=canvas.getContext('2d',{willReadFrequently:!!video})!;
  try{
    if(!video){
      paintStoryImage(c,d,image,crop);
      const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
      signal.throwIfAborted();
      if(!blob)throw Error('mediaMemory');
      return new File([blob],'DoiDriver-Story.png',{type:'image/png'});
    }
    const fps=30,count=video.seconds*fps;
    const spec:VideoSpec={width:resolution,height:resolution===1080?1920:1280,fps,kind:video.terrain?'A':'B',alpha:false};
    const support=await probe(spec);
    signal.throwIfAborted();
    if(!support.supported){
      if(support.reason.includes('QuotaExceededError'))throw Error('archiveSpace');
      if(resolution===1080){
        const smaller=await probe({...spec,width:720,height:1280});
        signal.throwIfAborted();
        if(smaller.supported)throw Error('storyOfferHD');
      }
      throw Error('mediaSettings');
    }
    canvas.width=spec.width;canvas.height=spec.height;
    async function* frames(){
      for(let i=0;i<count;i++){
        if(i%3===0)await new Promise(resolve=>setTimeout(resolve,0));
        signal.throwIfAborted();
        paintStoryVideo(c,d,video!,i/(count-1));
        if(i%3===0)progress(i/count);
        yield {rgba:c.getImageData(0,0,spec.width,spec.height).data,timestamp:Math.round(i*1e6/fps)};
      }
    }
    let soundtrack:Blob|undefined;
    if(video.seconds===45&&video.music){
      const response=await fetch('/doi-journey.m4a',{signal});
      if(!response.ok)throw Error('mediaDecode');
      soundtrack=await response.blob();
    }
    const encoded=await encode(frames(),spec,signal,soundtrack);
    await verifyVideo(encoded,{...spec,mode:'story'},count,signal);
    progress(1);
    return new File([encoded],'DoiDriver-Story.mp4',{type:'video/mp4'});
  }finally{canvas.width=0;}
}
