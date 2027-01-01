import {initialState,reduceFix} from '../core/fixes';
import type {TripSnapshot} from '../recorder/web';

export type Location={lat:number;lon:number};
type Sample=Location & {ms:number;utcMs:number;distance:number;segment:number;altitude:number|null;kmh:number|null;grade:number|null;heading:number|null};
type Timeline={points:Sample[];routes:Sample[][];durationMs:number};
export type SceneState=Timeline & {ms:number;point:Sample|null};
export type Cut={trip:TripSnapshot;startMs:number;endMs:number;speed:number;fps:number};

// Indexed once per detached snapshot. Clock resets start a new segment.
const indexes=new WeakMap<TripSnapshot,Timeline>();
function index(trip:TripSnapshot){
  const existing=indexes.get(trip);
  if(existing)return existing;
  const points:Sample[]=[], routes:Sample[][]=[];
  let state=initialState(), durationMs=0;
  for(const fix of trip.fixes){
    const last=state.last;
    state=reduceFix(state,fix);
    if(!state.accepted)continue;
    if(last)durationMs+=Math.max(0,fix.utcMs-last.utcMs);
    const {lat,lon,segmentId:segment}=state.accepted;
    const {altitude,kmh,grade,continuousHeading:heading}=state.metrics;
    const point={lat,lon,segment,ms:durationMs,utcMs:fix.utcMs,distance:state.metrics.distance,altitude,kmh,grade,heading};
    if(segment!==last?.segmentId)routes.push([]);
    routes[routes.length-1].push(point);
    points.push(point);
  }
  const timeline={points,routes,durationMs};
  indexes.set(trip,timeline);
  return timeline;
}
export const duration=(trip:TripSnapshot)=>index(trip).durationMs;
export function frameCount({trip,startMs,endMs,speed,fps}:Cut){
  if(![startMs,endMs,speed,fps].every(Number.isFinite)||startMs<0||startMs>=endMs||
     endMs>duration(trip)||speed<=0||fps<=0)throw RangeError('Invalid replay range');
  const exact=(endMs-startMs)*fps/(1000*speed);
  // A duration preset can land a fraction of an ulp above a whole frame.
  const n=Math.max(1,Math.ceil(exact-Number.EPSILON*exact));
  if(!Number.isSafeInteger(n)||!n)throw RangeError('Invalid frame count');
  return n;
}
export function frameTime(cut:Cut,i:number){
  if(!Number.isInteger(i)||i<0||i>=frameCount(cut))throw RangeError('Invalid frame');
  return cut.startMs+i*1000*cut.speed/cut.fps;
}

export function sample(trip:TripSnapshot,ms:number):SceneState{
  const timeline=index(trip);
  const {points,durationMs}=timeline;
  if(!Number.isFinite(ms)||ms<0||ms>durationMs||!points.length)throw RangeError('Invalid replay time');
  let lo=0,hi=points.length;
  while(lo<hi){
    const mid=Math.floor((lo+hi)/2);
    if(points[mid].ms<=ms)lo=mid+1;
    else hi=mid;
  }
  const a=points[lo-1], b=points[lo];
  if(ms===a.ms)return {...timeline,ms,point:a};
  if(a.segment!==b.segment)return {...timeline,ms,point:null};
  const ratio=(ms-a.ms)/(b.ms-a.ms);
  const mix=(x:number|null,y:number|null)=>x===null||y===null?null:x+(y-x)*ratio;
  return {...timeline,ms,point:{ms,utcMs:a.utcMs+(b.utcMs-a.utcMs)*ratio,
    distance:a.distance+(b.distance-a.distance)*ratio,segment:a.segment,
    lat:a.lat+(b.lat-a.lat)*ratio,lon:a.lon+(b.lon-a.lon)*ratio,
    altitude:mix(a.altitude,b.altitude),kmh:mix(a.kmh,b.kmh),
    grade:mix(a.grade,b.grade),heading:mix(a.heading,b.heading)}};
}
