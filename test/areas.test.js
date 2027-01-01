import 'fake-indexeddb/auto';
import {openDB} from 'idb';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildArea, describeArea, reviewChange } from '../scripts/build-areas.mjs';
import { installBundledAreas, download, install, installedAreas, rollback, pinAreas } from '../src/areas/install.ts';

const destinations=["bua-tong-nam-phu-chet-si","doi-inthanon","doi-suthep-pui","erawan","hat-noppharat-thara-mu-ko-phi-phi","khao-khitchakut","khao-laem-ya-mu-ko-samet","khao-sok","khao-yai","khlong-lan"];
const name = {th:'ทดสอบ',en:'Test'};
const entrance = {id:'A',edge:'w1',point:[100,15]};
const pin = (id,category,access=entrance)=>({id,name,category,point:[100,15.01],access,
  hours:null,fee:null,closed:false,source:'sample',license:'ODbL-1.0'});
const source = {
  id:'example',version:'v1',name,source:'sample',license:'ODbL-1.0',checked:'2026-12-31',
  bounds:[99,14,101,16],parks:[{id:'park1',name,polygon:[[[99,14],[101,14],[101,16],[99,14]]]}],
  edges:[{id:'w1',path:[[100,15],[100,16]],oneway:true},{id:'w2',path:[[100,16],[101,16]],oneway:false}],
  restrictions:[{from:'w1',to:'w2',via:[100,16],rule:'no_right_turn'}],
  pins:[pin('market','shops'),pin('stall','shops'),pin('wc','toilet'),pin('peak','viewpoint',null),
    {...pin('gate1','park'),kind:'gate',parkId:'park1'},
    {...pin('gate2','park',{id:'B',edge:'w2',point:[100,16]}),kind:'gate',parkId:'park1'}]
};
test('areas quarantine invalid coordinates, rights, category and broken references',()=>{
  const bad = [{point:[90,90]},{point:[NaN,15]},{license:''},{category:'other'},{access:{...entrance,edge:'x'}}];
  const rejected = [];
  const pack=buildArea({...source,pins:bad.map((data,i)=>({...pin(String(i),'shops'),...data}))},rejected);
  assert.equal(pack.pins.length,0);
  assert.equal(rejected.length,bad.length);
  assert.ok(rejected.every(item=>item.reason && item.id));
  assert.throws(()=>buildArea({...source,license:''}));
  assert.throws(()=>buildArea({...source,edges:[]}));
  const {pins}=buildArea({...source,pins:[...source.pins,...source.pins]});
  assert.deepEqual(pins.map(p=>p.id),['market','wc','peak','gate1','gate2']);
  assert.equal(pins[2].access,null);
  assert.equal(pins[1].hours,null);
});
const ledger={version:'v0',revision:'0'.repeat(64),digest:'a'.repeat(64),history:[]};
test('areas require trusted linked review, detect competing PRs and retain rejection and rollback history',()=>{
  const state=ledger;
  const change={issue:2,pr:3,linkedIssue:2,author:'writer',reviewer:'editor',time:'2026-12-30T03:00:00Z',
    base:'v0',baseRevision:ledger.revision,version:'v1',decision:'approve'};
  const review=(s,details)=>reviewChange(s,{...change,digest:'b'.repeat(64),baseRevision:s.revision,...details},['editor']);
  for (const bad of [{reviewer:'writer'},{reviewer:'unknown'},{linkedIssue:4},{decision:'reject'}])
    assert.throws(()=>review(state,bad));
  const rejected=review(state,{decision:'reject',reason:'missing source'});
  assert.equal(rejected.version,'v0');
  const next=review(rejected,{pr:4});
  assert.throws(()=>review(next,{pr:5,version:'v2'}),/base/);
  const back={pr:6,base:'v1',decision:'rollback',version:'v0',reason:'error'};
  const restored=review(next,{...back,digest:ledger.digest});
  assert.throws(()=>review(restored,{pr:7,baseRevision:ledger.revision,version:'v2'}),/base/);
  assert.throws(()=>review(next,{...back,digest:'c'.repeat(64)}),/rollback/);
  assert.throws(()=>review(next,{...back,decision:'approve',digest:'c'.repeat(64)}),/version/);
  assert.equal(restored.version,'v0');
  assert.equal(restored.history.length,3);
});
test('areas verify exact bytes and schema, pin entire trip, retain previous, support rollback',async()=>{
  const first=buildArea(source), second=buildArea({...source,version:'v2'});
  const metadata=describeArea(second);
  const read=async id=>(await installedAreas(id))[0].version;
  await install(first,describeArea(first));
  await pinAreas('trip');
  for(const bytes of [JSON.stringify(second).slice(5),JSON.stringify(second).replace('v2','v3')])
    await assert.rejects(download(metadata,async()=>new Response(bytes)));
  const invalid={...second,edges:[]};
  await assert.rejects(install(invalid,describeArea(invalid)));
  assert.equal(await read(),'v1');
  await download(metadata,async()=>new Response(JSON.stringify(second)));
  await install(second,metadata);
  assert.equal(await read(),'v2');
  assert.equal(await read('trip'),'v1');
  await pinAreas('trip');
  assert.equal(await read('trip'),'v1');
  await rollback(first.id);
  assert.equal(await read(),'v1');
});
test('areas rollback rejects missing, corrupt, invalid and concurrently changed versions',async ctx=>{
  const id='rollback';
  const first=buildArea({...source,id}),second=buildArea({...source,id,version:'v2'});
  await install(first,describeArea(first));
  await install(second,describeArea(second));
  const db=await openDB('doidriver-areas',1);
  ctx.after(()=>db.close());
  const saved=await db.get('slots',id);
  const key=saved.previous.sha256;
  const bytes=await db.get('packs',key);
  async function check(){
    await assert.rejects(rollback(id));
    assert.equal((await installedAreas()).find(a=>a.id===id).version,'v2');
  }
  await db.delete('packs',key);
  await check();
  await db.put('packs',new ArrayBuffer(bytes.byteLength),key);
  await check();
  const bad={...first,edges:[]},previous=describeArea(bad);
  await db.put('packs',new TextEncoder().encode(JSON.stringify(bad)).buffer,previous.sha256);
  await db.put('slots',{...saved,previous},id);
  await check();
  await db.put('packs',bytes,key);
  await db.put('slots',saved,id);
  const digest=crypto.subtle.digest.bind(crypto.subtle);
  ctx.mock.method(crypto.subtle,'digest',async(...args)=>{
    await db.put('slots',{current:saved.current},id);
    return digest(...args);
  },{times:1});
  await check();
  assert.equal((await db.get('slots',id)).previous,undefined);
});
test('areas pilots are bundled, reproducible OSM previews with real coverage',async()=>{
  const list=JSON.parse(await readFile('dist/areas/manifest.json'));
  const assets=JSON.parse(await readFile('dist/assets.json'));
  assert.deepEqual(list.map(item=>item.id).sort(),destinations);
  for (const item of list) {
    assert.equal(item.channel,'preview');
    assert.equal(assets[item.path],undefined); // included in app.js, no duplicate shell download
    const pack=JSON.parse(await readFile('dist'+item.path));
    assert.deepEqual(describeArea(pack),item);
    assert.ok(pack.pins.length && pack.edges.length && pack.parks.length);
    assert.deepEqual(pack,buildArea(JSON.parse(await readFile('data/'+item.id+'.json'))));
    if(!['khao-yai','doi-inthanon'].includes(item.id))continue;
    assert.equal(new Set(pack.pins.map(p=>p.category)).size,4);
    assert.ok(pack.parks[0].polygon.length>1);
    assert.ok(pack.pins.some(p=>p.kind==='crossing'));
    assert.ok(pack.edges.some(e=>e.oneway));
  }
});

test('areas gate binds independent review to the exact preview',()=>{
  const candidate=buildArea(source);
  const approval={state:ledger,reviewers:['editor'],change:{
    issue:12,linkedIssue:12,pr:13,base:'v0',baseRevision:ledger.revision,version:'v1',decision:'approve',author:'writer',reviewer:'editor',
    time:'2026-12-31T00:00:00Z',area:source.id,digest:describeArea(candidate).sha256}};
  assert.equal(buildArea({...source,channel:'approved'}).channel,'preview');
  assert.equal(buildArea(source,[],approval).channel,'approved');
  assert.throws(()=>buildArea({...source,pins:[]},[],approval));
});

test('areas install all destinations before first start without menus or pack downloads, survive offline reload',async ctx=>{
  const {createServer}=await import('node:http');
  const {chromium}=await import('playwright');
  let downloads=0;
  const server=createServer(async(req,res)=>{
    const path=req.url==='/'?'/index.html':req.url;
    if (/^\/areas\/.*-[\da-f]{64}\.json$/.test(path)) downloads++;
    try {
      if (!/^\/[\w/-]+\.\w+$/.test(path)) throw Error();
      const body=await readFile('dist'+path);
      res.setHeader('Content-Type',({js:'text/javascript',html:'text/html',css:'text/css',json:'application/json'})[path.split('.').pop()]??'application/octet-stream');
      res.end(body);
    } catch {res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  ctx.after(()=>server.close());
  const browser=await chromium.launch();
  ctx.after(()=>browser.close());
  const page=await browser.newPage({locale:'en-US',viewport:{width:320,height:700}});
  await page.route(/^https:/,route=>route.abort());
  await page.addInitScript(()=>{navigator.geolocation.watchPosition=()=>1;});
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.click('#welcome-skip');
  await page.waitForFunction(()=>document.querySelector('#details')?.dataset.offlineReady==='true');
  const installed=()=>page.evaluate(async()=>{
    const db=await new Promise(resolve=>{
      const req=indexedDB.open('doidriver-areas');
      req.onsuccess=()=>resolve(req.result);
    });
    const req=db.transaction('slots').objectStore('slots').getAllKeys();
    const ids=await new Promise(resolve=>req.onsuccess=()=>resolve(req.result));
    db.close();
    return ids;
  });
  await page.waitForSelector('#record:enabled');
  assert.deepEqual(await installed(),destinations);
  assert.equal(downloads,0);
  await page.context().setOffline(true);
  await page.reload();
  await page.click('#record');
  await page.waitForFunction(()=>document.querySelector('#record-label').textContent==='Stop recording');
  await page.click('#more');
  assert.equal(await page.locator('#areas').count(),0);
  assert.equal(await page.locator('#tabs button').count(),5);
  if(!await page.isVisible('#language'))await page.click('#settings');
  await page.selectOption('#language','th');
  assert.equal(await page.locator('#report').count(),0);
  assert.deepEqual(await installed(),destinations);
  assert.equal(downloads,0);
});

test('automatic seed repairs damaged bytes and preserves a pinned trip across updates',async()=>{
  const id='bundled';
  const seed=version=>{
    const area=buildArea({...source,id,version});
    return installBundledAreas([{version:describeArea(area),json:JSON.stringify(area)}]);
  };
  await seed('v1');
  await pinAreas('bundled-trip');
  await seed('v2');
  const db=await openDB('doidriver-areas',1);
  const slot=await db.get('slots',id);
  await db.put('packs',new ArrayBuffer(1),slot.current.sha256);
  await seed('v2');
  assert.deepEqual(await db.get('slots',id),slot);
  assert.equal((await installedAreas()).find(p=>p.id===id).version,'v2');
  assert.equal((await installedAreas('bundled-trip')).find(p=>p.id===id).version,'v1');
  db.close();
});
