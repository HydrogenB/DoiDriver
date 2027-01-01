import { recentGrade } from '../../public/trip.js';
import { initialState, reduceFix } from '../core/fixes';
import type { TripSnapshot } from '../recorder/web';

type Point = {lat:number; lon:number};
export type Summary = {
  month?: string;
  tripCount:number;
  distance:number;
  driveMs:number;
  high:number|null;
  maxGrade:number|null;
  ascent:number;
  descent:number;
  hasElevationPair:boolean;
  routes:Point[][];
};

function bounds(month?:string) {
  if (month===undefined) return [-Infinity,Infinity];
  if (!/^\d{4}-(0[1-9]|1[012])$/.test(month)) throw Error('Invalid month');
  const start = Date.parse(month+'-01T00:00:00+07:00');
  const end = new Date(month+'-01T00:00:00Z');
  end.setUTCMonth(end.getUTCMonth()+1);
  return [start,end.getTime()-7*3600000];
}

const lerp = (a:number,b:number,t:number)=>a+(b-a)*t;
const between = (a:Point,b:Point,t:number)=>({lat:lerp(a.lat,b.lat,t),lon:lerp(a.lon,b.lon,t)});
const finite = (value:number|null)=>Number.isFinite(value) ? value : null;

// Run the recorder's filter before clipping. Prorate accepted distance, time
// and ascent, without resetting the grade window at midnight.
export function summarize(trips:TripSnapshot[],month?:string):Summary {
  const [start,end] = bounds(month);
  const sum:Summary = {month,tripCount:0,distance:0,driveMs:0,high:null,maxGrade:null,ascent:0,descent:0,hasElevationPair:false,routes:[]};
  const seen = new Set<string>();
  function elevationChange(delta:number){
    sum.hasElevationPair=true;
    sum.ascent+=Math.max(0,delta);
    sum.descent+=Math.max(0,-delta);
  }
  function height(h:number|null) {
    if (h!==null) sum.high = Math.max(sum.high??h,h);
  }
  for (const {trip,fixes,legacy} of trips) {
    if (trip.source==='demo' || trip.state==='recording' || seen.has(trip.id)) continue;
    seen.add(trip.id);
    let route:Point[] = [];
    if (legacy) {
      // Legacy samples have no timestamp, so only contribute to all-time figures.
      if (month || !legacy.points.length) continue;
      sum.tripCount++;
      const points:typeof legacy.points = [];
      for (const [i,p] of legacy.points.entries()) {
        height(finite(p.altitude));
        const prev = legacy.points[i-1];
        if (prev?.segment!==p.segment) points.length = 0;
        if (finite(p.altitude)!==null) {
          // The legacy logger uses the latest valid reading at each distance.
          if (points.at(-1)?.distance===p.distance) points.pop();
          points.push(p);
          const grade = recentGrade({points,segment:p.segment});
          if (grade!==null) sum.maxGrade = Math.max(sum.maxGrade??0,Math.abs(grade));
        }
        if (!prev || prev.segment!==p.segment) { route=[]; continue; }
        if (!route.length) {
          route.push({lat:prev.lat,lon:prev.lon});
          sum.routes.push(route);
        }
        route.push({lat:p.lat,lon:p.lon});
        sum.distance+=Math.max(0,p.distance-prev.distance);
        if (finite(p.altitude)!==null && finite(prev.altitude)!==null)
          elevationChange(p.altitude!-prev.altitude!);
      }
      continue;
    }
    let state = initialState();
    let included = false;
    for (const fix of fixes) {
      const before = state;
      state = reduceFix(state,fix);
      const p = state.accepted;
      if (!p) continue;
      const prev = before.last;
      const {altitude,grade,distance} = state.metrics;
      if (p.utcMs>=start && p.utcMs<end) {
        included = true;
        height(altitude);
        if (grade!==null) sum.maxGrade = Math.max(sum.maxGrade??0,Math.abs(grade));
      }
      if (!prev || prev.segmentId!==p.segmentId) { route=[]; continue; }
      // A jitter fix can advance the clock without moving the distance anchor.
      const anchor=before.anchor;
      if (anchor && distance>before.metrics.distance) {
        const span=p.utcMs-anchor.utcMs;
        const overlap=Math.max(0,Math.min(end,p.utcMs)-Math.max(start,anchor.utcMs));
        const fraction=span ? overlap/span : Number(p.utcMs>=start && p.utcMs<end);
        sum.distance+=(distance-before.metrics.distance)*fraction;
      }
      const ms = p.utcMs-prev.utcMs;
      if (prev.utcMs>=end || p.utcMs<start || (ms && p.utcMs===start)) continue;
      const a = ms ? Math.max(0,(start-prev.utcMs)/ms) : 0;
      const b = ms ? Math.min(1,(end-prev.utcMs)/ms) : 1;
      included = true;
      sum.driveMs+=Math.min(end,p.utcMs)-Math.max(start,prev.utcMs);
      const h = before.metrics.altitude;
      if (h!==null && altitude!==null && p.altitudeRef===prev.altitudeRef) {
        height(lerp(h,altitude,a));
        height(lerp(h,altitude,b));
        elevationChange((altitude-h)*(b-a));
      }
      if (!route.length) {
        route.push(between(prev,p,a));
        sum.routes.push(route);
      }
      route.push(between(prev,p,b));
    }
    if (included) sum.tripCount++;
  }
  return sum;
}
