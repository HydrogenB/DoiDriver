import type {Reading} from './protocol';

export const temperatures=['coolant','atf','oil'] as const;
export type Temperature=typeof temperatures[number];
export const isTemperature=(key:string):key is Temperature=>temperatures.some(t=>t===key);
export const signalKeys=[...temperatures,'rpm','load','voltage','intake','throttle','fuel'] as const;
const tileKeys=['range',...signalKeys,'economy','perKm','cost'] as const;
const groups=['fuel','temperature','advanced'] as const;
export type Group=typeof groups[number];
export function groupOrder(saved:unknown):Group[]{
 const valid=Array.isArray(saved)?saved.filter((k):k is Group=>groups.includes(k)):[];
 return [...new Set([...valid,...groups])];
}
export type Signal=typeof signalKeys[number];
export type SignalHistory=Partial<Record<Signal,Reading[]>>;
export const windowMs=60000;
export const staleMs=5000;

export type Tile=typeof tileKeys[number];
export function tileOrder(saved:unknown):Tile[]{
  const valid=Array.isArray(saved)?saved.filter((k):k is Tile=>tileKeys.includes(k)):[];
  const order=[...new Set([...valid,...tileKeys])];
  // Keep each group's saved order, even when migrating an interleaved dashboard.
  return [...order.filter(isTemperature),...order.filter(k=>!isTemperature(k))];
}

export function addSignal(history:SignalHistory,reading:Reading):SignalHistory{
  const key=signalKeys.find(signal=>signal===reading.key);
  if(!key)return history;
  const previous=history[key]??[];
  const rows=previous.filter(row=>row.utcMs<reading.utcMs&&reading.utcMs-row.utcMs<=windowMs);
  return {...history,[key]:[...rows,reading]};
}

export function visibleSignal(rows:readonly Reading[],now:number){
  return rows.filter(row=>row.utcMs<=now&&now-row.utcMs<=windowMs);
}

function continuousTail(rows:readonly Reading[],now:number){
  const visible=visibleSignal(rows,now);
  const last=visible.at(-1);
  if(!last||now-last.utcMs>=staleMs)return [];
  let from=visible.length-1;
  while(from>0&&visible[from].utcMs-visible[from-1].utcMs<staleMs)from--;
  return visible.slice(from);
}

export function loadPattern(rows:readonly Reading[],now:number){
  const load=continuousTail(rows,now);
  const last=load.at(-1);
  // A share of the PID's scale describes effort, not engine condition.
  if(!last||Math.round(last.value)<85)return {high:false,seconds:0,sustained:false};
  let first=load.length-1;
  while(first>0&&Math.round(load[first-1].value)>=85)first--;
  const seconds=Math.floor((last.utcMs-load[first].utcMs)/1000);
  return {high:true,seconds,sustained:seconds>=10};
}

function median(values:number[]){
  values.sort((a,b)=>a-b);
  const middle=Math.floor(values.length/2);
  return values.length%2?values[middle]:(values[middle-1]+values[middle])/2;
}

export function signalTrend(rows:readonly Reading[],now:number,threshold:number,steadyBand:number){
  const series=continuousTail(rows,now);
  const start=series[0]?.utcMs,end=series.at(-1)?.utcMs;
  if(start===undefined||end===undefined||end-start<20000||series.length<5)return {kind:'collecting'} as const;
  const first=series.filter(row=>row.utcMs<=start+8000).map(row=>row.value);
  const last=series.filter(row=>row.utcMs>=end-8000).map(row=>row.value);
  if(first.length<2||last.length<2)return {kind:'collecting'} as const;
  const change=median(last)-median(first);
  const values=series.map(row=>row.value);
  const spread=Math.max(...values)-Math.min(...values);
  const kind=change>=threshold?'rising':change<=-threshold?'falling':spread<=steadyBand?'steady':'variable';
  return {kind,change,spread,seconds:Math.floor((end-start)/1000)} as const;
}
