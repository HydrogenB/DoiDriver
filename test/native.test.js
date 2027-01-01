import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {runInNewContext} from 'node:vm';
import {readFileSync} from 'node:fs';
import {createNativeRecorder} from '../src/recorder/native.ts';
import {initialState, reduceFix} from '../src/core/fixes.ts';

function fixture(source) {
  const db = new DatabaseSync(':memory:');
  const context = {sql(query, params) {
    const stmt = db.prepare(query);
    return JSON.stringify(stmt.all(...JSON.parse(params)).map(row => Object.values(row)[0]));
  }};
  runInNewContext(readFileSync('dist/recorder-core.js','utf8'),context);
  let n = 0;
  function call(op, fields = {}) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = JSON.parse(context.Recorder.dispatch(JSON.stringify({
        op,source,uuid:'gen'+ ++n,now:10000+n,...fields
      })));
      db.exec('COMMIT');
      return result;
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  call('boot');
  const requests = [];
  const bridge = {async execute(args) {
    requests.push(args);
    return call(args.op,args);
  }};
  return {call,bridge,requests,db};
}
const point = i => ({lat:10,lon:100+i/10000,utcMs:20000+i*1000,accuracyM:2,
  altitudeRef:'WGS84',altitudeM:i,speedMps:4,headingDeg:45});

for (const source of ['ios','android']) test('native SQL, replay and bundled core parity '+source, async () => {
  const {call,bridge,requests,db} = fixture(source);
  const ui = createNativeRecorder(bridge);
  const versions = [{id:'sample',version:'v1',sha256:'a'.repeat(64)}];
  const id = await ui.start('r1',undefined,versions);
  assert.equal(await ui.start('r1'),id);
  await assert.rejects(ui.start('r2'),/active/);
  const generation = id;
  let state = initialState();
  const seen = [];
  const reopened = createNativeRecorder(bridge, e => seen.push(e.state.last.seq));
  for (let i=0;i<300;i++) {
    const fix = point(i);
    if (source==='ios') fix.altitudeRef = 'MSL';
    if (i===2) fix.accuracyM = 51;
    if (i===4) fix.utcMs = 1000;
    call('location',{generation,fix});
    state = reduceFix(state,{...fix,seq:state.metrics.count+1,segmentId:state.last?.segmentId ?? 1,tripId:id});
    if (state.accepted) assert.deepEqual(JSON.parse(db.prepare('SELECT core FROM trips').get().core),state);
    if (i===20) await reopened.attach();
  }
  assert.deepEqual((await reopened.status()).areas,versions);
  await Promise.all([reopened.heartbeat(),reopened.heartbeat()]);
  assert.deepEqual(seen,Array.from({length:299},(_,i)=>i+1));
  assert.equal(requests.filter(r=>r.op==='changes')[1].afterSeq,20);
  assert.equal((await reopened.list())[0].source,source);
  await reopened.stop(id);
  call('location',{generation,fix:point(301)});
  const trip = await reopened.readTrip(id);
  assert.equal(trip.fixes.length,299);
  assert.deepEqual(trip.segments.map(s=>s.reason),['start','rollback']);
  assert.equal(trip.trip.state,'stopped');
  await reopened.remove(id,false);
  assert.equal((await reopened.list()).length,1);
  await reopened.remove(id,true);
  assert.equal((await reopened.list()).length,0);
  assert.equal(db.prepare('SELECT count(*) n FROM fixes').get().n,0);
  db.close();
});

test('native revoke, stale callback after resume, process restart and SQL rollback',async () => {
  const {call,bridge,db} = fixture('ios');
  const ui = createNativeRecorder(bridge);
  const id = await ui.start('r1');
  await assert.rejects(ui.remove(id,true),/active/);
  call('location',{generation:id,fix:point(0)});
  call('interrupt',{generation:id,reason:'permission'});
  call('location',{generation:id,fix:point(1)});
  assert.equal((await ui.readTrip(id)).fixes.length,1);
  const {generation} = call('start',{id,requestId:'r2'});
  call('location',{generation:id,fix:point(2)});
  call('location',{generation,fix:point(3)});
  db.exec("CREATE TRIGGER fail BEFORE UPDATE ON trips BEGIN SELECT RAISE(ABORT,'disk'); END");
  assert.throws(()=>call('location',{generation,fix:point(4)}));
  db.exec('DROP TRIGGER fail');
  call('boot');
  const {fixes,segments,trip} = await ui.readTrip(id);
  assert.equal(fixes.length,2);
  assert.equal(segments[1].reason,'resume');
  assert.equal(trip.state,'interrupted');
  await ui.closeInterrupted(id);
  assert.equal((await ui.readTrip(id)).trip.endedUTC,point(3).utcMs);
  db.close();
});

test('native permission revoked before the first fix still explains the interruption',async t=>{
  const {call,bridge,db}=fixture('ios');
  t.after(()=>db.close());
  const events=[];
  const ui=createNativeRecorder(bridge,event=>events.push(event));
  const generation=await ui.start('first');
  call('interrupt',{generation,reason:'permission'});
  await ui.heartbeat();
  assert.deepEqual(events,[{error:'permission'}]);
  assert.deepEqual(await ui.list(),[]);
});

test('iOS requires full accuracy before starting and while recording',()=>{
  const swift=readFileSync('ios/App/App/RecorderPlugin.swift','utf8');
  assert.match(swift,/private func authorized[^}]+gps\.accuracyAuthorization == \.fullAccuracy/);
  assert.match(swift,/guard authorized\(gps\) else \{ releaseGPS\(\); call\.reject\("permission"\)/);
  assert.match(swift,/else if !authorized\(gps\) \{ interrupt\("permission"\)/);
});

test('native Drive reattaches after WebView reload, stops, reads and deletes history', async t => {
  const {chromium} = await import('playwright');
  const {call,bridge,requests,db} = fixture('android');
  t.after(()=>db.close());
  const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']});
  t.after(()=>browser.close());
  const page = await browser.newPage({locale:'th-TH',serviceWorkers:'block'});
  page.setDefaultTimeout(30000);
  await page.route('**/*',route=>{
    const url = new URL(route.request().url());
    if (url.host!=='localhost') return route.abort();
    const file = url.pathname==='/' ? '/index.html' : url.pathname;
    if (!/^\/[\w/-]+\.\w+$/.test(file)) return route.abort();
    return route.fulfill({path:'dist'+file}).catch(()=>route.abort());
  });
  const saved=createNativeRecorder(bridge);
  const savedId=await saved.start('saved');
  for(let i=0;i<3;i++)call('location',{generation:savedId,fix:point(i)});
  await saved.stop(savedId);
  requests.length=0;
  let loseStatus = false;
  let updateRequests=0, updateOnline=false, remoteVersion;
  const installations=[];
  await page.exposeFunction('checkRelease',()=>{
    updateRequests++;
    if(!updateOnline)throw Error('offline');
    return {status:200,data:[{tag_name:'v1.0.0-alpha.'+remoteVersion,
      assets:[{name:'DoiDriver-Preview.apk',state:'uploaded'}]}]};
  });
  await page.exposeFunction('installRelease',({version})=>{installations.push(version);});
  await page.exposeFunction('bridgeExecute',async args=>{
    const result = await bridge.execute(args);
    if (args.op==='start') {
      loseStatus = true;
      throw Error('lost response after commit');
    }
    if (args.op==='status' && loseStatus) {
      loseStatus = false;
      throw Error('status offline');
    }
    return result;
  });
  await page.addInitScript(()=>{
    window.androidBridge = {};
    window.Capacitor = {
      PluginHeaders:[
        {name:'DoiRecorder',methods:[{name:'execute',rtype:'promise'}]},
        {name:'CapacitorHttp',methods:[{name:'get',rtype:'promise'}]},
        {name:'DoiUpdate',methods:[{name:'install',rtype:'promise'}]}
      ],
      nativePromise:(plugin,_method,args)=>plugin==='CapacitorHttp' ? window.checkRelease() :
        plugin==='DoiUpdate' ? window.installRelease(args) : window.bridgeExecute(args)
    };
    navigator.geolocation.watchPosition = () => {throw Error('unexpected web writer');};
  });
  await page.goto('http://localhost/');
  await page.click('#welcome-skip');
  await page.click('#record');
  await page.getByRole('button',{name:'หยุดบันทึก',exact:true}).waitFor();
  const {tripId} = call('status');
  call('location',{generation:tripId,fix:point(0)});
  await page.reload();
  await page.getByRole('button',{name:'หยุดบันทึก',exact:true}).waitFor();
  assert.equal(requests.filter(e=>e.op==='start').length,1);
  assert.ok(requests.some(e=>e.op==='changes' && e.id===tripId));
  await page.click('#more');
  const update=page.locator('.profile-update');
  await update.getByText('หยุดบันทึกก่อนอัปเดต').waitFor();
  assert.equal(await update.getByRole('button').count(),0);
  assert.equal(updateRequests,0);
  assert.equal(call('status').tripId,tripId);
  await page.click('#myTrip');
  await page.selectOption('#recording-replay',savedId,{timeout:5000});
  await page.waitForSelector('#details section canvas',{timeout:5000});
  assert.equal(call('status').tripId,tripId);
  await page.click('#close');
  await page.click('#record');
  await page.getByRole('button',{name:'เริ่มบันทึก',exact:true}).waitFor();
  await page.click('#more');
  const version=await page.locator('.profile-version dd').textContent();
  remoteVersion=Number(version.match(/Alpha (\d+)/)[1]);
  await update.getByText('ตรวจสอบไม่ได้ ลองใหม่เมื่อออนไลน์').waitFor();
  updateOnline=true;
  await update.getByRole('button',{name:'ตรวจสอบอัปเดต'}).click();
  await update.getByText('ใช้รุ่นล่าสุดแล้ว').waitFor();
  remoteVersion++;
  await update.getByRole('button',{name:'ตรวจสอบอัปเดต'}).click();
  const install=update.getByRole('button',{name:'อัปเดตในแอป · Alpha '+remoteVersion});
  await install.click();
  await update.getByText('ยืนยันติดตั้งในหน้าต่าง Android').waitFor();
  assert.deepEqual(installations,[remoteVersion]);
  await page.click('#myTrip');
  await page.locator('.trip-row .trip-hit').first().click();
  assert.equal(await page.inputValue('#history'),tripId);
  page.once('dialog',d=>d.accept());
  if(!await page.isVisible('#reset'))await page.locator('.trip-management summary').click();
  await page.click('#reset');
  await page.waitForFunction(id=>document.querySelector('#history')?.value===id,savedId);
  assert.deepEqual(call('list').trips.map(t=>t.id),[savedId]);
});

test('native failed stop fences callbacks after SQLite recovers',async t=>{
  const {call,bridge,db} = fixture('android');
  t.after(()=>db.close());
  const ui = createNativeRecorder(bridge);
  const id = await ui.start('start');
  call('location',{generation:id,fix:point(1)});
  db.exec("CREATE TRIGGER full BEFORE UPDATE ON trips BEGIN SELECT RAISE(ABORT,'full'); END");
  await assert.rejects(ui.stop(id),/full/);
  db.exec('DROP TRIGGER full');
  call('location',{generation:id,fix:point(2)});
  assert.equal((await ui.readTrip(id)).fixes.length,1);
  assert.equal((await ui.status()).tripId,null);
  assert.equal((await ui.readTrip(id)).trip.state,'interrupted');
  const {generation} = call('start',{id,requestId:'resume'});
  call('location',{generation,fix:point(3)});
  assert.equal((await ui.readTrip(id)).fixes.length,2);
});

test('native committed start survives a lost response and transient status outage',async t=>{
  const {call,bridge,db} = fixture('ios');
  t.after(()=>db.close());
  let offline = true;
  const ui = createNativeRecorder({async execute(args){
    const result = await bridge.execute(args);
    if (offline) throw Error('bridge lost');
    return result;
  }});
  await assert.rejects(ui.start('r1'),/bridge lost/);
  const {tripId} = call('status');
  assert.ok(tripId);
  offline = false;
  await ui.heartbeat();
  assert.equal(ui.recording,tripId);
  await ui.stop(tripId);
  assert.equal(call('status').tripId,null);
});

test('native archive pages commit atomically, deduplicate and roll back on SQL failure',async t=>{
  const {saveTrip}=await import('../src/history/library.ts');
  const {bridge,db,requests}=fixture('ios');
  t.after(()=>db.close());
  const recorder=createNativeRecorder(bridge);
  const data={
    trip:{id:'imported',startedUTC:10,endedUTC:600000,source:'android',state:'stopped',schemaVersion:1},
    segments:[{id:1,tripId:'imported',reason:'start'}],
    fixes:Array.from({length:513},(_,i)=>({...point(i),tripId:'imported',seq:i+1,segmentId:1}))
  };
  db.exec("CREATE TRIGGER full BEFORE INSERT ON fixes BEGIN SELECT RAISE(ABORT,'full'); END");
  await assert.rejects(saveTrip(recorder,data),/full/);
  assert.equal((await recorder.list()).length,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM staging').get().n,0);
  db.exec('DROP TRIGGER full');
  await saveTrip(recorder,data);
  await saveTrip(recorder,data);
  assert.equal((await recorder.list()).length,1);
  assert.deepEqual((await recorder.readTrip('imported')).fixes,data.fixes);
  assert.ok(requests.filter(x=>x.op==='importPage').every(x=>x.fixes.length<=256));
  data.fixes[0].lat=0;
  await assert.rejects(saveTrip(recorder,data),/archiveCollision/);
});
