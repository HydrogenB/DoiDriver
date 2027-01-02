import {archive,tripFile} from '../archive/format';
import {nameExport} from '../archive/export-name';
import type {TripSnapshot} from '../recorder/web';
import {csv} from './store';
import {profiles} from './transmission';
import {insights,fuelForDisplay,economy,command,keys,pids} from './protocol';
import {staleMs} from './signals';

export type TracePage={lines:string;cursor:number;count:number};
type Options={gasoline?:boolean;gps:boolean;build:number;fuel?:{tank?:string;price?:string;baseline?:string}};

export async function diagnosticZip(trip:TripSnapshot,page:(after:number)=>Promise<TracePage>,opts:Options){
 if(trip.trip.state==='recording')throw Error('active');
 let after=0,count=0;
 const chunks:Blob[]=[];
 const probes=new Map<string,{attempts:number;noData:number;errors:number}>();
 const selected=new Set<string>();
 function observe(line:string){
  const e=JSON.parse(line);
  if(e.atfProfile)selected.add(e.atfProfile);
  else if(e.mazdaAtf)selected.add('mazda');
  if(!e.cmd)return;
  const record=probes.get(e.cmd)??{attempts:0,noData:0,errors:0};
  record.attempts++;
  if(/NO\s*DATA/i.test(e.reply??''))record.noData++;
  if(e.error)record.errors++;
  probes.set(e.cmd,record);
 }
 for(;;){
  const part=await page(after);
  if(!part.count)break;
  if(part.cursor<=after||!part.lines.endsWith('\n')||part.lines.split('\n').length!==part.count+1)throw Error('Invalid trace');
  part.lines.trimEnd().split('\n').forEach(observe);
  chunks.push(new Blob([part.lines]));
  count+=part.count;
  after=part.cursor;
 }
 if(!count)throw Error('empty');
 const gps=opts.gps&&trip.fixes.length>0;
 const rows=trip.obd??[];
 const number=(v?:string)=>v&&Number.isFinite(+v)&&+v>0?+v:null;
 const raw=insights(rows);
 const total=fuelForDisplay(raw,!!opts.gasoline,Number(opts.fuel?.baseline));
 const price=number(opts.fuel?.price),tank=number(opts.fuel?.tank);
 const calculated=economy(total,raw.level,price??0,tank??0,number(opts.fuel?.baseline)??0);
 const counts=new Map<string,number>();
 for(const r of rows)counts.set(r.key,(counts.get(r.key)??0)+1);
 const info={
  format:'doidriver-obd-1',exportBuild:opts.build,startedUTC:trip.trip.startedUTC,endedUTC:trip.trip.endedUTC,
  state:trip.trip.state,events:count,readings:rows.length,gpsFixes:gps?trip.fixes.length:0,staleMs,
  settings:{tankLitres:number(opts.fuel?.tank),bahtPerLitre:number(opts.fuel?.price),baselineKmPerLitre:number(opts.fuel?.baseline)},
  profiles:[...selected],
  derived:{...calculated,litres:total.litres,coverageMs:total.coverage,source:total.source??null,
   costBaht:price&&total.litres!=null?price*total.litres:null},
  metrics:keys.map(key=>{
   const cmds=key==='atf'?[...new Set(profiles.filter(p=>selected.has(p.id)||probes.has('22'+p.did)).map(p=>'22'+p.did))]:
    key==='oil'&&probes.has('221310')?['015C','221310']:[command(key)];
   const n=counts.get(key)??0;
   const checks=cmds.map(cmd=>({cmd,...(probes.get(cmd)??{attempts:0,noData:0,errors:0})}));
   const status=n?'read':!checks.some(x=>x.attempts)?'not_tested':checks.every(x=>x.noData===x.attempts)?'no_data':'no_valid_reading';
   return {key,cmd:cmds[0]??null,unit:pids[key][3],readings:n,status,checks};
  })
 };
 const files=[
  new File([JSON.stringify(info,null,2)],'diagnostics.json',{type:'application/json'}),
  new File(chunks,'obd-raw.jsonl',{type:'application/x-ndjson'}),
  csv(rows)
 ];
 if(gps)files.push(tripFile(trip));
 const zip=await archive(files,typeof CompressionStream==='function'&&supportsDeflate()?6:0);
 return nameExport(zip,'OBD',trip.trip);
}

function supportsDeflate(){
 try{new CompressionStream('deflate-raw');return true;}catch{return false;}
}
