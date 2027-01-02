import {archive,tripFile} from '../archive/format';
import {nameExport} from '../archive/export-name';
import type {TripSnapshot} from '../recorder/web';
import {csv} from './store';
import {command,keys,pids} from './protocol';
import {staleMs} from './signals';

export type TracePage={lines:string;cursor:number;count:number};
type Options={gps:boolean;build:number;fuel?:{tank?:string;price?:string;baseline?:string}};

export async function diagnosticZip(trip:TripSnapshot,page:(after:number)=>Promise<TracePage>,opts:Options){
 if(trip.trip.state==='recording')throw Error('active');
 let after=0,count=0;
 const chunks:Blob[]=[];
 for(;;){
  const part=await page(after);
  if(!part.count)break;
  if(part.cursor<=after||!part.lines.endsWith('\n')||part.lines.split('\n').length!==part.count+1)throw Error('Invalid trace');
  chunks.push(new Blob([part.lines]));
  count+=part.count;
  after=part.cursor;
 }
 if(!count)throw Error('empty');
 const gps=opts.gps&&trip.fixes.length>0;
 const rows=trip.obd??[];
 const number=(v?:string)=>v&&Number.isFinite(+v)&&+v>0?+v:null;
 const info={
  format:'doidriver-obd-1',exportBuild:opts.build,startedUTC:trip.trip.startedUTC,endedUTC:trip.trip.endedUTC,
  state:trip.trip.state,events:count,readings:rows.length,gpsFixes:gps?trip.fixes.length:0,staleMs,
  settings:{tankLitres:number(opts.fuel?.tank),bahtPerLitre:number(opts.fuel?.price),baselineKmPerLitre:number(opts.fuel?.baseline)},
  metrics:keys.map(key=>({key,cmd:command(key),unit:pids[key][3]}))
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
