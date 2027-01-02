import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {ZipReader,BlobReader,TextWriter} from '@zip.js/zip.js';
import {openTrip} from '../src/archive/format.ts';
import {diagnosticZip} from '../src/obd/diagnostics.ts';
import {keys,command} from '../src/obd/protocol.ts';

const trip={
 trip:{id:'A',startedUTC:1000,endedUTC:301000,state:'stopped',source:'android',schemaVersion:1},
 segments:[{tripId:'A',id:1,reason:'start'}],
 fixes:[{tripId:'A',seq:1,segmentId:1,utcMs:1000,lat:18.12345,lon:99,accuracyM:3,altitudeRef:'MSL'}],
 obd:[{utcMs:1500,key:'rpm',value:802}]
};
const events=Array.from({length:1500},(_,i)=>({utcMs:1000+i*200,cmd:'010C',durationMs:110,
 reply:i%2?'7E8 04 41 0C 0C 88\r7E9 04 41 0C 00 FF\r':'NO DATA\r'}));
const page=async after=>{
 const rows=events.slice(after,after+171);
 return {lines:rows.map(row=>JSON.stringify(row)+'\n').join(''),count:rows.length,cursor:after+rows.length};
};
async function contents(file){
 const reader=new ZipReader(new BlobReader(file));
 const result={};
 for(const entry of await reader.getEntries())result[entry.filename]=await entry.getData(new TextWriter());
 await reader.close();
 return result;
}
test('five minute raw trace preserves every ELM line, timestamps and decoded CSV with an importable trip',async()=>{
 const file=await diagnosticZip(trip,page,{gps:true,build:35,fuel:{tank:'35',price:'30',baseline:''}});
 assert.equal(file.type,'application/zip');
 assert.deepEqual(await openTrip(file,1000000),trip);
 const data=await contents(file);
 assert.deepEqual(data['obd-raw.jsonl'].trim().split('\n').map(x=>JSON.parse(x)),events);
 assert.match(data['obd.csv'],/1500,rpm,802,rpm/);
 const meta=JSON.parse(data['diagnostics.json']);
 assert.equal(meta.events,1500);
 assert.equal(meta.settings.tankLitres,35);
 assert.equal(meta.settings.baselineKmPerLitre,null);
});
test('private export omits GPS, still works with no decoded readings and rejects broken pagination',async()=>{
 const data=await contents(await diagnosticZip({...trip,obd:[]},page,{gps:false,build:35}));
 assert.equal(data['trip.json'],undefined);
 assert.ok(!JSON.stringify(data).includes('18.12345'));
 assert.equal(JSON.parse(data['diagnostics.json']).readings,0);
 await assert.rejects(diagnosticZip(trip,async()=>({lines:'{}\n',count:1,cursor:0}),{gps:true,build:35}),/Invalid trace/);
 await assert.rejects(diagnosticZip(trip,()=>page(1500),{gps:true,build:35}),/empty/);
});
test('recording probes every configured standard PID including unadvertised MAF, never auto-enables Mazda',()=>{
 const sent=[];
 const ctx={wire:cmd=>{
  sent.push(cmd);
  return ({'0100':'410000100000','010C':'410C0C88','0110':'411002C6'})[cmd]??(cmd.startsWith('AT')?'OK':'NO DATA');
 }};
 runInNewContext(readFileSync('dist/obd-core.js','utf8'),ctx);
 const next=op=>JSON.parse(ctx.Obd.dispatch(op));
 assert.deepEqual(next('begin'),['rpm']);
 for(let i=0;i<30;i++)next('poll');
 assert.ok(!sent.includes('0110'));
 const values=Array.from({length:160},()=>next('poll-record'));
 for(const k of keys)assert.equal(sent.includes(command(k)),k!=='atf',k);
 assert.ok(values.filter(r=>r.key==='maf'&&r.value===7.1).length>1);
 assert.equal(sent.filter(k=>k==='010B').length,1);
});
