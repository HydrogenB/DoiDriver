import {openDB} from 'idb';
import {slug,verify} from './verify';

export type Point=[number,number]; // longitude, latitude
type Name={th:string;en:string};
export type Pin={
  id:string; name:Name; point:Point; category:'toilet'|'shops'|'park'|'viewpoint';
  kind?:'gate'|'crossing'; parkId?:string; access:{id:string;edge:string;point:Point}|null;
  hours:string|null; fee:string|null; closed:boolean; source:string; license:string;
};
type Metadata={
  id:string; name:Name; version:string; channel:'preview'|'approved';
  source:string; license:string; checked:string;
};
export type AreaPack=Metadata & {
  schema:1; bounds:[number,number,number,number]; pins:Pin[];
  parks:{id:string;name:Name;polygon:Point[][]}[];
  edges:{id:string;oneway:boolean;path:Point[]}[];
  restrictions:{from:string;to:string;via:Point;rule:string}[];
};
export type AreaVersion=Metadata & {bytes:number; sha256:string; path:string};
type Slot={current:AreaVersion;previous?:AreaVersion};

const open=()=>openDB('doidriver-areas',1,{upgrade(db){
  for(const key of ['slots','packs','trips']) db.createObjectStore(key);
}});
let db:ReturnType<typeof open>|undefined;
const store=()=>db??=open();
const notify=()=>globalThis.window?.dispatchEvent(new Event('areas-changed'));
async function digest(bytes:ArrayBuffer) {
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(hash,v=>v.toString(16).padStart(2,'0')).join('');
}

export async function areaSlots():Promise<Slot[]> {
  return (await store()).getAll('slots');
}

export async function pinAreas(tripId:string,versions?:AreaVersion[]) {
  const tx=(await store()).transaction(['slots','trips'],'readwrite');
  const trips=tx.objectStore('trips');
  if (!await trips.get(tripId)) {
    const selected=versions??(await tx.objectStore('slots').getAll()).map((s:Slot)=>s.current);
    await trips.add(selected,tripId);
  }
  await tx.done;
}

export async function installedAreas(tripId?:string):Promise<AreaPack[]> {
  const db=await store();
  const versions:AreaVersion[]=tripId ? await db.get('trips',tripId)??[] : (await areaSlots()).map(s=>s.current);
  return Promise.all(versions.map(async v=>{
    const bytes=await db.get('packs',v.sha256);
    return validate(bytes,v);
  }));
}

// Keep historical trip references intact. Only update the active slots.
// A corrupt local copy can be repaired directly from the installed app.
export async function installBundledAreas(bundle:{version:AreaVersion;json:string}[]) {
  const db=await store();
  const results=await Promise.allSettled(bundle.map(async ({version,json})=>{
    const slot:Slot|undefined=await db.get('slots',version.id);
    if (slot?.current.sha256===version.sha256) {
      const stored=await db.get('packs',version.sha256);
      if (stored instanceof ArrayBuffer && await digest(stored)===version.sha256) return;
    }
    await commit(new TextEncoder().encode(json).buffer,version);
  }));
  const failure=results.find(result=>result.status==='rejected');
  if (failure) throw failure.reason;
}

export async function rollback(id:string) {
  const db=await store();
  const slot:Slot=await db.get('slots',id);
  if (slot?.previous?.id!==id) throw Error('No previous version');
  const bytes=await db.get('packs',slot.previous.sha256);
  await validate(bytes,slot.previous);
  // WebCrypto awaits can close an IDB transaction. Compare after hashing, then
  // atomically publish exactly the bytes we verified with the swapped slot.
  const tx=db.transaction(['slots','packs'],'readwrite');
  const slots=tx.objectStore('slots');
  if (JSON.stringify(await slots.get(id))!==JSON.stringify(slot)) throw Error('Area changed');
  await tx.objectStore('packs').put(bytes,slot.previous.sha256);
  await slots.put({current:slot.previous,previous:slot.current},id);
  await tx.done;
  notify();
}

export async function download(expected:AreaVersion,request=fetch) {
  const {id,sha256,path}=expected;
  if (!slug(id) || !/^[a-f0-9]{64}$/.test(sha256) || path!=='/areas/'+id+'-'+sha256+'.json')
    throw Error('Area path');
  const response=await request(path,{redirect:'error'});
  if (!response.ok || response.redirected) throw Error('Incomplete download');
  return commit(await response.arrayBuffer(),expected);
}

export async function install(pack:AreaPack,expected?:AreaVersion):Promise<AreaVersion> {
  if (!expected) {
    const manifest:AreaVersion[]=await (await fetch('/areas/manifest.json',{redirect:'error'})).json();
    expected=manifest.find(v=>v.id===pack.id && v.version===pack.version);
  }
  if (!expected) throw Error('Missing manifest entry');
  return commit(new TextEncoder().encode(JSON.stringify(pack)).buffer,expected);
}

async function validate(bytes:ArrayBuffer,version:AreaVersion) {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength!==version.bytes || await digest(bytes)!==version.sha256) throw Error('Area checksum');
  const pack=verify(JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(bytes)));
  for (const k of ['id','version','channel','source','license','checked','name'] as const)
    if (JSON.stringify(pack[k])!==JSON.stringify(version[k])) throw Error('Manifest mismatch');
  return pack;
}

async function commit(bytes:ArrayBuffer,expected:AreaVersion):Promise<AreaVersion> {
  const version=structuredClone(expected);
  const pack=await validate(bytes,version);
  const tx=(await store()).transaction(['slots','packs'],'readwrite');
  const slots=tx.objectStore('slots');
  const existing:Slot|undefined=await slots.get(pack.id);
  if (existing?.current.sha256!==version.sha256) {
    if (existing?.current.version===version.version && existing.current.channel===version.channel)
      throw Error('Conflicting version');
    await slots.put({current:version,previous:existing?.current},pack.id);
  }
  await tx.objectStore('packs').put(bytes,version.sha256);
  await tx.done;
  notify();
  return version;
}
