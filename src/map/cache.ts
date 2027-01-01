import {openDB, type DBSchema} from 'idb';
import {Capacitor} from '@capacitor/core';

export const terrainAttribution = 'Mapzen / AWS Open Data · SRTM, GMTED2010 courtesy of the U.S. Geological Survey · ETOPO1 NOAA';
export type Bounds = {west:number; east:number; south:number; north:number; zoom:number};
type Tile = {z:number; x:number; y:number};
export type Coverage = {complete:boolean; missing:Tile[]; roadGraph:false; truncated:boolean};
export type CacheStatus = {shell:boolean; terrain:boolean; tiles:number};
interface TerrainDB extends DBSchema {
  tiles:{key:string; value:ArrayBuffer};
  sizes:{key:string; value:{bytes:number;time:number}; indexes:{age:number}};
  totals:{key:string; value:number};
}
const budget = 160 * 1024 * 1024;
const reserve = 32 * 1024 * 1024;
const keys = new Set<string>();
let connection: ReturnType<typeof openDB<TerrainDB>> | undefined;
function db() {
  return connection ??= openDB<TerrainDB>('doi-terrain-v1',1,{upgrade(database) {
    database.createObjectStore('tiles');
    database.createObjectStore('sizes').createIndex('age','time');
    database.createObjectStore('totals');
  }});
}

async function shellReady() {
  if (Capacitor.isNativePlatform()) {
    // Capacitor serves this inventory and its files from the installed bundle.
    const files: Record<string,string> = await (await fetch('/assets.json')).json();
    for (const [path,hash] of Object.entries(files)) {
      const response = await fetch(path);
      if (!response.ok) return false;
      const digest = await crypto.subtle.digest('SHA-256',await response.arrayBuffer());
      if (Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('') !== hash) return false;
    }
    return Object.keys(files).length > 0;
  }
  if (!navigator.serviceWorker) return false;
  const release = document.querySelector<HTMLMetaElement>('meta[name="doi-release"]')?.content;
  if (!release) return false;
  const registration = await navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'});
  return new Promise<boolean>(resolve=>{
    const channel = new MessageChannel();
    const finish = (ok:boolean) => {clearTimeout(timeout); channel.port1.close(); resolve(ok);};
    const timeout = setTimeout(()=>finish(false),15000);
    channel.port1.onmessage = event=>finish(event.data===true);
    navigator.serviceWorker.ready.then(()=>{
      const controller = navigator.serviceWorker.controller;
      (controller ?? registration.active)?.postMessage(
        {type:'check-shell',release,claim:!controller},[channel.port2]);
    });
  });
}

export async function prepareCache():Promise<CacheStatus> {
  const shell = shellReady().catch(()=>false);
  let terrain = false;
  try {
    const existing = await (await db()).getAllKeys('tiles');
    keys.clear();
    for (const key of existing) keys.add(key);
    terrain = true;
  } catch {keys.clear();}
  return {shell:await shell, terrain, tiles:keys.size};
}

const latitude = (y:number,n:number) => Math.atan(Math.sinh(Math.PI*(1-2*y/n)))*180/Math.PI;
// Restrict persistent storage to tiles wholly inside the Thai regional window.
function permitted(z:number,x:number,y:number) {
  const n = 2**z;
  return [z,x,y].every(Number.isInteger) && z>=0 && z<=14 &&
    x*360/n-180>=96 && (x+1)*360/n-180<=107 && latitude(y,n)<=22 && latitude(y+1,n)>=4;
}

export function coverage({west,east,north,south,zoom}:Bounds):Coverage {
  const missing:Tile[] = [];
  const z = Math.min(14,Math.floor(zoom));
  const n = 2**z;
  const col = (lon:number)=>Math.min(n-1,Math.floor((lon+180)/360*n));
  const row = (lat:number)=>Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*n/2);
  const result = {complete:false,missing,roadGraph:false as const,truncated:true};
  if (![west,east,south,north,zoom].every(Number.isFinite) || west>east || south>north ||
      west< -180 || east>180 || south< -85 || north>85 || z<0) return result;
  let count = 0;
  for (let x=col(west);x<=col(east);x++) for(let y=row(north);y<=row(south);y++) {
    if (++count>4096) return result;
    if (!keys.has([z,x,y].join('/'))) missing.push({z,x,y});
  }
  return {...result,complete:missing.length===0,truncated:false};
}

// Export/replay must use this reader, never the interactive MapLibre protocol.
export async function readTerrain(z:number,x:number,y:number) {
  if (!permitted(z,x,y)) return;
  const id = [z,x,y].join('/');
  const data = await (await db()).get('tiles',id);
  if (data) keys.add(id);
  else keys.delete(id);
  return data;
}

export async function storeTerrain(z:number,x:number,y:number,data:ArrayBuffer,limit=budget) {
  if (!permitted(z,x,y) || !data.byteLength || data.byteLength>limit) return false;
  const estimate = await navigator.storage?.estimate?.();
  const available = (estimate?.quota ?? Infinity)-(estimate?.usage ?? 0);
  const id = [z,x,y].join('/');
  const tx = (await db()).transaction(['tiles','sizes','totals'],'readwrite');
  const totals = tx.objectStore('totals');
  const sizes = tx.objectStore('sizes');
  const tiles = tx.objectStore('tiles');
  let total = await totals.get('bytes') ?? 0;
  const target = Math.min(limit,total+available-reserve);
  const removed:string[] = [];
  const existing = await sizes.get(id);
  if (existing) {
    total -= existing.bytes;
    await sizes.delete(id);
    await tiles.delete(id);
    removed.push(id);
  }
  let cursor = await sizes.index('age').openCursor();
  while (cursor && total+data.byteLength>target) {
    total -= cursor.value.bytes;
    removed.push(cursor.primaryKey);
    await tiles.delete(cursor.primaryKey);
    await cursor.delete();
    cursor = await cursor.continue();
  }
  const fits = total+data.byteLength<=target;
  if (fits) {
    await tiles.put(data,id);
    await sizes.put({bytes:data.byteLength,time:Date.now()},id);
    total += data.byteLength;
  }
  await totals.put(total,'bytes');
  await tx.done;
  for (const key of removed) keys.delete(key);
  if (fits) keys.add(id);
  return fits;
}
