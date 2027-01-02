import {openDB} from 'idb';
import {nativeObd,nativeSamples} from './android';
import {keys,pids,type Reading} from './protocol';
import type {TripSnapshot} from '../recorder/web';

export function cleanReadings(rows:Reading[]){
 let last=0;
 if(!Array.isArray(rows))throw Error('archiveInvalid');
 return rows.map(r=>{
  if(!r||!Number.isSafeInteger(r.utcMs)||r.utcMs<last||!keys.includes(r.key)||!Number.isFinite(r.value)||Math.abs(r.value)>65535)throw Error('archiveInvalid');
  last=r.utcMs;
  return {utcMs:r.utcMs,key:r.key,value:r.value};
 });
}
let database:ReturnType<typeof openDB>|undefined;
function db(){
 return database??=openDB('doi-obd',1,{upgrade(db){
 db.createObjectStore('samples',{autoIncrement:true}).createIndex('trip','tripId');
} ,blocking(){database?.then(d=>d.close());database=undefined;},terminated(){database=undefined;}}).catch(e=>{database=undefined;throw e;});
}
export async function append(id:string,rows:Reading[],replace=false){
 const d=await db();
 if(replace&&nativeObd)await nativeObd.clear({trip:id});
   const tx=d.transaction('samples','readwrite');
  if(replace)for(const key of await tx.store.index('trip').getAllKeys(id))await tx.store.delete(key);
  await Promise.all([tx.done,...rows.map(row=>tx.store.add({...row,tripId:id}))]);
}
export async function recordedFuel(id:string){
 const d=await db();
 const rows:Reading[]=await d.getAllFromIndex('samples','trip',id);
 return rows.filter(r=>r.key==='fuelRate'||r.key==='speed'||r.key==='maf'||r.key==='fuelType').sort((a,b)=>a.utcMs-b.utcMs);
}
export async function enrich(trip:TripSnapshot){
 const d=await db();
 const older:Reading[]=await d.getAllFromIndex('samples','trip',trip.trip.id);
 const rows=older.concat((await nativeSamples(trip.trip.id)).rows);
 return rows.length?{...trip,obd:cleanReadings(rows.sort((a,b)=>a.utcMs-b.utcMs))}:trip;
}
export function csv(rows:Reading[]){
 return new File(['utcMs,metric,value,unit\r\n',...cleanReadings(rows).map(r=>[r.utcMs,r.key,r.value,pids[r.key][3]].join(',')+'\r\n')],'obd.csv',{type:'text/csv'});
}
