import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';
import {chromium} from 'playwright';

test('Android worker reads without browser timers, restores the diagnostic header and handles gaps',()=>{
 const commands=[];
 let now=1_000_000,missing=false;
 const context={Date:{now:()=>now},wire:cmd=>{
  commands.push(cmd);
  now+=150;
  return ({'0100':'410018180001','0120':'412000020001','0140':'414000000004',
   '012F':'412F80','015E':missing?'NO DATA':'415E02D0','010C':'410C1AF8','0104':'410480',
   '0105':'41057B','010D':'410D2A','ATDPN':'A6','221E1C':'7E9 05 62 1E 1C 05 30 00 00'})[cmd]??'OK';
 }};
 runInNewContext(readFileSync('dist/obd-core.js','utf8'),context);
 const next=op=>JSON.parse(context.Obd.dispatch(op));
 const keys=next('begin');
 assert.deepEqual(keys,['rpm','load','coolant','speed','fuelRate','fuel']);
 function cycle(){
  for(let i=0;i<=keys.length;i++){
   const row=next('poll');
   if(row.key==='fuelRate')return row.fuel;
  }
  assert.fail('Missing fuel rate');
 }
 assert.equal(cycle().litres,null);
 assert.ok(cycle().litres>0);
 assert.equal(next('poll').key,'fuel');
 assert.ok(!commands.includes('221E1C'));
 assert.equal(next('mazda').value,83);
 assert.deepEqual(commands.slice(-6),['ATDPN','ATH1','ATSH7E1','221E1C','ATSH7DF','ATH1']);
 missing=true;
 const previous=cycle().litres;
 missing=false;
 assert.equal(cycle().litres,previous);
 next('begin');
 assert.equal(cycle().litres,previous);
});

test('Android reattaches to background OBD, merges paged trips and stops on explicit disconnect',async t=>{
 const js=await build({stdin:{contents:"export * from './src/obd/session';export * from './src/obd/store'",resolveDir:process.cwd()},
  bundle:true,format:'iife',globalName:'obd',write:false});
 const browser=await chromium.launch();
 t.after(()=>browser.close());
 const page=await browser.newPage();
 page.setDefaultTimeout(5000);
 await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<body></body>'}));
 await page.goto('http://localhost/');
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.evaluate(()=>{
  window.stats={starts:0,stops:0,polls:0,seq:1,hidden:false};
  Object.defineProperty(document,'hidden',{get:()=>stats.hidden});
  const device={kind:'classic',id:'00:11:22:33:44:55',name:'ELM'};
  window.Capacitor={PluginHeaders:[{name:'DoiObd',methods:['status','samples','start','stop','clear','configure'].map(name=>({name,rtype:'promise'}))}],
   nativePromise:async (plugin,op,args)=>{
    if(plugin!=='DoiObd')throw Error(plugin);
    if(op==='start'){stats.starts++;return;}
    if(op==='stop'){stats.stops++;return;}
    if(op==='status'){
     stats.polls++;
     if(stats.stops)return {status:'idle'};
     return {device,status:'connected',supported:['rpm'],token:'active',stream:'1',cursor:stats.seq,
      rows:args.after===stats.seq?[]:[{key:'rpm',value:1000+stats.seq,utcMs:Date.now()}]};
    }
    if(op==='samples'){
     if(args.trip!=='A')return {rows:[],cursor:0};
     const end=Math.min(stats.seq,args.after+512);
     return {rows:Array.from({length:end-args.after},(_,i)=>({utcMs:1000*(args.after+i+1),key:'fuelRate',value:3.6})),cursor:end};
    }
    throw Error(op);
   }};
  window.androidBridge={};
 });
 await page.addScriptTag({content:js.outputFiles[0].text});
 await page.evaluate(async()=>{obd.resume();await obd.recording('A');});
 await page.waitForFunction(()=>obd.snapshot().values.rpm?.value===1001);
 const before=await page.evaluate(()=>{
  stats.hidden=true;document.dispatchEvent(new Event('visibilitychange'));return stats.polls;
 });
 await page.waitForTimeout(700);
 assert.equal(await page.evaluate(()=>stats.polls),before);
 await page.evaluate(()=>{
  stats.seq=1030;stats.hidden=false;document.dispatchEvent(new Event('visibilitychange'));
 });
 await page.waitForFunction(()=>obd.snapshot().values.rpm?.value===2030&&obd.snapshot().tripFuel.coverage===1029000);
 const result=await page.evaluate(async()=>{
  await obd.append('A',[{utcMs:500,key:'rpm',value:1200}]);
  const rows=(await obd.enrich({trip:{id:'A'}})).obd;
  const other=(await obd.enrich({trip:{id:'B'}})).obd;
  await obd.disconnect();
  return {count:rows.length,first:rows[0].value,last:rows.at(-1).utcMs,other,status:obd.snapshot().status,
   starts:stats.starts,stops:stats.stops};
 });
 assert.deepEqual(result,{count:1031,first:1200,last:1030000,other:undefined,status:'idle',starts:0,stops:1});
 assert.deepEqual(errors,[]);
});
