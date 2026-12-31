import 'fake-indexeddb/auto';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import { openStore } from '../src/storage/web.ts';
import { migrate } from '../src/storage/legacy.ts';
import { WebRecorder, gapTip, fresh } from '../src/recorder/web.ts';

async function setup() {
  const name = crypto.randomUUID();
  const db = await openStore(name);
  const calls = [], events = [];
  let now = 100;
  const geo = {
    watchPosition(ok, error) {
      calls.push({fix: (timestamp, accuracy = 5) => ok({timestamp, coords: {
        latitude: 0, longitude: 0, altitude: 11, accuracy, speed: 0
      }}), error});
      return calls.length;
    },
    clearWatch(id) { calls[id - 1].closed = true; }
  };
  const tab = () => new WebRecorder(db, geo, e => events.push(e), () => now);
  return {db,name,calls,events,tab,tick: n => now += n};
}

test('web writer, retry, stationary points, immediate stop fence, history', async () => {
  const {tab,calls,db} = await setup();
  const a = tab(), b = tab();
  assert.equal(calls.length,0);
  const [id, retry] = await Promise.all([a.start('one'),b.start('one')]);
  assert.equal(id,retry);
  await assert.rejects(b.start('two'));
  assert.equal(calls.length,1);
  calls[0].fix(1); calls[0].fix(1); calls[0].fix(2,51); calls[0].fix(50000);
  await a.flush();
  assert.deepEqual((await b.changes(1)).map(p => p.seq),[2,3]);
  const stopping = a.stop(id);
  calls[0].fix(60000);
  await stopping;
  await a.stop(id);
  assert.equal(await a.start('one'),id);
  assert.deepEqual((await a.readTrip(id)).fixes.map(p => p.segmentId),[1,1,2]);
  assert.equal(await db.count('trips'),1);
  const other = await a.start('new');
  assert.notEqual(id,other);
  calls[1].fix(2);
  await a.stop(other);
  await a.remove(id,false);
  assert.equal(await db.count('fixes'),4);
  await a.remove(id,true);
  assert.equal(await db.count('fixes'),1);
  assert.equal((await a.readTrip(other)).fixes.length,1);
});

test('web expired generation cannot write or close after explicit recovery', async () => {
  const {tab,calls,tick} = await setup();
  const a = tab(), b = tab();
  const id = await a.start('a');
  calls[0].fix(1);
  await a.flush();
  tick(46000);
  assert.equal((await b.status()).tripId,null);
  assert.equal(calls.length,1);
  await b.resume(id);
  calls[0].fix(2);
  await a.flush();
  await a.stop(id);
  calls[1].fix(3);
  await b.stop(id);
  const snapshot = await b.readTrip(id);
  assert.deepEqual(snapshot.fixes.map(f => [f.utcMs,f.segmentId]), [[1,1],[3,2]]);
});

test('web denial leaves no phantom, failed transaction preserves last commit on reopen', async () => {
  const {name,db,tab,calls,events} = await setup();
  const a = tab();
  await a.start('denied');
  calls[0].error({code:1});
  await a.flush();
  assert.equal(await db.count('trips'),0);
  assert.equal(events.at(-1).error,'permission');
  const id = await a.start('ok');
  calls[1].fix(22);
  await a.flush();
  const add = IDBObjectStore.prototype.add;
  try {
    IDBObjectStore.prototype.add = function(...args) {
      if (this.name === 'fixes') throw new DOMException('full','QuotaExceededError');
      return add.apply(this,args);
    };
    calls[1].fix(50000);
    await a.flush();
  } finally { IDBObjectStore.prototype.add = add; }
  assert.equal(events.at(-1).error,'storage');
  assert.ok(calls[1].closed);
  db.close();
  const reopened = new WebRecorder(await openStore(name));
  const snap = await reopened.readTrip(id);
  assert.equal(snap.trip.state,'interrupted');
  assert.equal(snap.segments.length,1);
  assert.equal(snap.fixes.length,1);
  await reopened.closeInterrupted(id);
  assert.equal((await reopened.readTrip(id)).trip.endedUTC,22);
});

test('web legacy verified once, no invented times or second elevation correction', async () => {
  const {db,tab} = await setup();
  const raw = JSON.stringify({version:1,points:[{lat:0,lon:0,altitude:10,segment:1,distance:0}]});
  await Promise.all([migrate(db,raw),migrate(db,raw)]);
  assert.equal(await db.count('trips'),1);
  const snap = await tab().readTrip('doi-trip-v1');
  assert.deepEqual(snap.legacy.points,JSON.parse(raw).points);
  assert.equal(snap.trip.startedUTC,null);
  assert.equal(snap.fixes.length,0);
  let source=raw;
  const storage={getItem:()=>source,removeItem:key=>{assert.equal(key,'doi-trip-v1');source=null;}};
  await tab().remove(snap.trip.id,false,storage);
  assert.equal(source,raw);
  source=raw.replace('"altitude":10','"altitude":11');
  await assert.rejects(tab().remove(snap.trip.id,true,storage),/legacyCleanup/);
  assert.notEqual(source,null);
  source=raw;
  for(const method of ['getItem','removeItem']){
    await assert.rejects(tab().remove(snap.trip.id,true,{...storage,[method]:()=>{throw Error('blocked');}}),/legacyCleanup/);
    assert.equal(await db.count('trips'),1);
  }
  await tab().remove(snap.trip.id,true,storage);
  assert.equal(source,null);
  await migrate(db,raw);
  assert.equal(await db.count('trips'),0);
});

test('web tip requires real availability, waits for alerts and appears once per trip for five seconds', async () => {
  const {db,tab} = await setup();
  const id = await tab().start('test');
  assert.equal(await gapTip(db,id,30000,false,false),0);
  assert.equal(await gapTip(db,id,29999,true,false),0);
  assert.equal(await gapTip(db,id,30000,true,true),0);
  assert.equal(await gapTip(db,id,30000,true,false),5000);
  assert.equal(await gapTip(db,id,60000,true,false),0);
  assert.equal(fresh(0,15999),true);
  assert.equal(fresh(0,16000),false);
});

async function driveHarness(t) {
  const doc = new EventTarget();
  doc.documentElement={dataset:{}};
  doc.querySelector=()=>null;
  const calls = [];
  let now = 0, snapshot;
  const geo = {
    watchPosition(ok, error) {
      calls.push({error,fix: () => ok({timestamp:now,coords:{
        latitude:0,longitude:0,altitude:11,accuracy:5,speed:0
      }})});
      return calls.length;
    },
    clearWatch(id) { calls[id-1].closed = true; }
  };
  // Direct source imports bypass the esbuild define used by Android and web.
  const catalog=JSON.parse(await readFile('dist/areas/manifest.json','utf8'));
  const pilots=await Promise.all(catalog.map(async version=>({
    version,json:await readFile('dist'+version.path,'utf8')
  })));
  const globals = {matchMedia:()=>Object.assign(new EventTarget(),{matches:false}),__AREA_BUNDLE__:pilots,document:doc,window:new EventTarget(),navigator:{geolocation:geo,onLine:false},
    indexedDB:new IDBFactory(), isSecureContext:true,localStorage:{getItem:()=>null},
    performance:{now:()=>now},setInterval:()=>0};
  for (const [key,value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(() => original ? Object.defineProperty(globalThis,key,original) : delete globalThis[key]);
  }
  const {start,actions} = await import('../public/app.js?' + crypto.randomUUID());
  async function wait(check) {
    for (let i=0; i<1000; i++) {
      if (check(snapshot)) return;
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.fail('expected snapshot for ' + check);
  }
  start({current:null},s => {snapshot = s;},{appsPublished:true});
  await wait(s => !s.busy);
  await actions.record();
  calls[0].fix();
  await wait(s => s.count === 1);
  return {actions,calls,wait,current:()=>snapshot,tick:n=>now+=n,
    visible(show) { doc.hidden = !show; doc.dispatchEvent(new Event('visibilitychange')); }};
}

test('web visibility return retains a hidden gap even after a fresh fix',async t => {
  const h = await driveHarness(t);
  h.visible(false);
  h.tick(30000);
  h.calls[0].fix();
  await h.wait(s => s.count === 2);
  assert.equal(h.current().tip,false);
  h.tick(1);
  h.visible(true);
  await h.wait(s => s.tip);
  await h.actions.record();
  // Stopping starts an asynchronous area refresh. Keep the browser harness
  // alive until its post-stop render has been published.
  const stopped=h.current();
  await h.wait(s=>s!==stopped && !s.recording);
  assert.equal(h.current().tip,false);
});

test('web failure recovery blocks retry while reading history, then stops the new writer', async t => {
  const h = await driveHarness(t);
  const read = WebRecorder.prototype.readTrip;
  const gate = Promise.withResolvers(), loading = Promise.withResolvers();
  t.mock.method(WebRecorder.prototype,'readTrip',async function(id) {
    const snapshot = await read.call(this,id);
    loading.resolve();
    await gate.promise;
    return snapshot;
  });
  h.calls[0].error({code:1});
  await loading.promise;
  assert.equal(h.current().busy,true);
  const retry = h.actions.record();
  assert.equal(h.current().busy,true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.calls.length,1);
  gate.resolve();
  await retry;
  await h.wait(s => !s.busy);
  assert.ok(h.current().recording);
  h.calls[1].fix();
  await h.wait(s => s.count === 1 && s.good);
  await h.actions.record();
  // Stopping starts an asynchronous area refresh. Keep the browser harness
  // alive until its post-stop render has been published.
  const stopped=h.current();
  await h.wait(s=>s!==stopped && !s.recording);
  assert.ok(h.calls[1].closed);
  assert.equal(h.current().recording,false);
});
