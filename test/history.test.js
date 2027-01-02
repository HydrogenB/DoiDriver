import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { group, groups, ungroup, forgetTrip } from '../src/history/library.ts';
import { summarize,summarizeDashboard } from '../src/history/stats.ts';
import { metrics } from '../src/core/metrics.ts';
import { WebRecorder } from '../src/recorder/web.ts';
import { openStore } from '../src/storage/web.ts';

const midnight = Date.parse('2027-01-01T00:00:00+07:00');
function make(id, start = midnight-5000, lat = 7.8) {
  const trip = {id,startedUTC:start,endedUTC:start+60000,source:'web',state:'stopped',schemaVersion:1};
  const fixes = [10,20,400,398].map((altitudeM,i)=>({
    tripId:id,seq:i+1,utcMs:start+[0,10000,50000,60000][i],segmentId:i<2?1:2,
    lat:lat+(i<2?0:1),lon:98.3+i*.001,altitudeM,altitudeRef:'MSL',accuracyM:2
  }));
  return {trip,fixes,segments:[]};
}

test('history 45A-C, 46A/C, 48A/C group references survive reopen and confirmed deletion',async()=>{
  const name = crypto.randomUUID();
  const db = await openStore(name);
  const originals = [make('a'),make('b'),make('c',midnight+10000,18.59)];
  for (const {trip,fixes} of originals) {
    await db.put('trips',trip);
    for (const fix of fixes) await db.put('fixes',fix);
  }
  const key = await group('  Two days ',['a','b','c','a']);
  await group('second',['b']);
  db.close();
  const reader = new WebRecorder(await openStore(name),{});
  const row = (await groups()).find(g=>g.id===key);
  assert.deepEqual(row,{name:'Two days',ids:['a','b','c'],id:key});
  const opened = await Promise.all(row.ids.map(id=>reader.readTrip(id)));
  assert.deepEqual(opened.map(s=>s.fixes),originals.map(s=>s.fixes));
  const all = async()=>Promise.all((await reader.list()).map(t=>reader.readTrip(t.id)));
  const total = summarize([...opened,...await all(),makeDemo()]);
  assert.ok(Math.abs(total.distance-originals.reduce((d,s)=>d+metrics(s.fixes).distance,0))<1e-6);
  assert.equal(total.driveMs,60000);
  assert.equal(total.routes.length,6);
  assert.deepEqual(total.routes[0],total.routes[2]);
  assert.ok(total.routes.some(r=>r[0].lat===18.59));
  const bridgedGaps = total.routes.filter(r=>r.some(p=>p.lat!==r[0].lat)).length;
  await ungroup(key,'a');
  assert.deepEqual((await groups()).find(g=>g.id===key).ids,['b','c']);
  assert.deepEqual((await reader.readTrip('a')).fixes,originals[0].fixes);
  await reader.remove('b',false);
  const afterUngroup = summarize(await all()).tripCount;
  await reader.remove('b',true);
  await forgetTrip('b');
  assert.deepEqual(await groups(),[{id:key,name:'Two days',ids:['c']}]);
  const deleted = summarize(await all());
  assert.deepEqual([total.tripCount,afterUngroup,deleted.tripCount,bridgedGaps],[3,3,2,0]);
  assert.equal(deleted.driveMs,40000);
});

function makeDemo() {
  const demo = make('demo');
  demo.trip.source = 'demo';
  return demo;
}

test('history 46B filtered maxima, gap-safe climbing and Thai midnight interpolation',()=>{
  const data = make('trip');
  const expected = metrics(data.fixes.slice(0,2));
  data.fixes.push({...data.fixes[3],seq:5,accuracyM:51,altitudeM:9999});
  const total = summarize([data]);
  assert.deepEqual([total.high,total.maxGrade,total.ascent,total.descent,total.hasElevationPair],
    [400,expected.grade,10,2,true]);
  const dec = summarize([data],'2026-12'), jan = summarize([data],'2027-01');
  assert.deepEqual([dec.driveMs,dec.ascent,dec.high,jan.driveMs,jan.ascent],[5000,5,15,15000,5]);
  assert.deepEqual([dec.descent,jan.descent],[0,2]);
  assert.deepEqual(dec.routes[0].at(-1),jan.routes[0][0]);
  assert.ok(Math.abs(dec.distance+jan.distance-total.distance)<1e-6);
  const allDashboard=summarizeDashboard([data]);
  assert.ok(Math.abs(allDashboard.periods.get('2026-12')-dec.distance)<1e-6);
  assert.ok(Math.abs(allDashboard.periods.get('2027-01')-jan.distance)<1e-6);
  const janDashboard=summarizeDashboard([data],'2027-01');
  assert.ok(Math.abs(janDashboard.periods.get('2027-01-01')-jan.distance)<1e-6);
  assert.equal(janDashboard.trips[0].id,'trip');
  assert.equal(janDashboard.trips[0].distance,jan.distance);
  assert.equal(summarize([data],'2027-02').tripCount,0);
  assert.equal(summarize([makeDemo()]).tripCount,0);
  assert.throws(()=>summarize([],'2026-13'));
});

test('history 48B frequency counts passes, not samples or jumps',async()=>{
  const { visits } = await import('../src/History.tsx');
  const path = [0,0,1,2].map(lon=>({lon,lat:0}));
  const separate = [{lon:5,lat:0},{lon:6,lat:0}];
  const counts = visits([path,path,separate],(x,y)=>[x,y],8);
  assert.deepEqual([...counts.slice(0,8)],[2,2,2,0,0,1,1,0]);
});

test('history UI groups open the original trip, survive reload and reflect confirmed deletion',async ctx=>{
  const { createServer } = await import('node:http');
  const { readFile } = await import('node:fs/promises');
  const { chromium } = await import('playwright');
  const server = createServer(async(req,res)=>{
    const file = req.url==='/'?'/index.html':req.url;
    try {
      if (!/^\/[\w/-]+\.\w+$/.test(file)) throw Error();
      const body = await readFile('dist'+file);
      res.setHeader('Content-Type',({html:'text/html',js:'text/javascript',css:'text/css'})[file.split('.').at(-1)]??'application/octet-stream');
      res.end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  ctx.after(()=>server.close());
  const browser = await chromium.launch();
  ctx.after(()=>browser.close());
  const page = await browser.newPage({locale:'en-US',viewport:{width:320,height:680}});
  page.setDefaultTimeout(6000);
  await page.route(/^https:/,route=>route.abort());
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.click('#welcome-skip');
  await page.waitForSelector('#record:enabled');
  await page.evaluate(async data=>{
    const db = await new Promise(resolve=>{
      const req = indexedDB.open('doidriver');
      req.onsuccess = ()=>resolve(req.result);
    });
    const tx = db.transaction(['trips','fixes'],'readwrite');
    for (const {trip,fixes} of data) {
      tx.objectStore('trips').put(trip);
      for (const fix of fixes) tx.objectStore('fixes').put(fix);
    }
    await new Promise(resolve=>tx.oncomplete=resolve);
    db.close();
  },[make('a'),make('b'),make('c',midnight+1,18.59),makeDemo()]);
  async function open() {
    await page.reload();
    await page.click('#myTrip');
    await page.waitForSelector('.trip-row .row-metrics');
    assert.equal(await page.locator('.trip-row').count(),3);
    assert.equal(await page.isVisible('#profile'),false);
    await page.locator('.trip-row .trip-hit').first().click();
    await page.waitForSelector('#history');
    assert.equal(await page.inputValue('#history'),'c');
    await page.click('#close');
    await page.click('#trips-stats');
    await page.waitForSelector('#library canvas');
    const period=page.getByRole('combobox',{name:'Statistics period (Thai time)'});
    await period.selectOption('2026-12');
    await page.getByRole('heading',{name:'Daily distance'}).waitFor();
    assert.equal(await page.locator('.stats-ranking button').count(),2);
    await page.locator('.stats-ranking button').first().click();
    await page.waitForSelector('#history');
    await page.click('#close');
    await period.waitFor();
    assert.equal(await period.inputValue(),'2026-12');
    await period.selectOption('');
    await page.getByRole('heading',{name:'Monthly distance'}).waitFor();
    await page.click('#trips-groups');
    assert.ok(await page.locator('#library').evaluate(e=>e.scrollWidth<=e.clientWidth));
  }
  await open();
  await page.waitForFunction(()=>document.querySelectorAll('.groups form .row-metrics').length===3);
  assert.equal(await page.locator('.groups form .group-copy strong').count(),3);
  assert.doesNotMatch(await page.innerText('.groups form'),/ · [abc]($|\s)/m);
  const rename=page.locator('.groups form .trip-name').first();
  await rename.locator('button').click();
  await rename.locator('input').fill('Doi Inthanon');
  await rename.locator('input').press('Enter');
  assert.equal(await rename.textContent(),'Doi Inthanon');
  assert.equal(await page.locator('#library input:checked').count(),0);
  await page.fill('#library form input[required]','Mountain');
  for (const box of await page.locator('#library input[type=checkbox]').all()) await box.check();
  assert.match(await page.innerText('.group-selection'),/3 trips · .*km/);
  await page.click('#library form button.primary');
  await page.waitForSelector('#library .groups [aria-pressed]');
  await open();
  await page.waitForSelector('#library .groups [aria-pressed]');
  assert.equal(await page.locator('#library .groups [aria-pressed]').count(),3);
  assert.equal(await page.locator('.saved-group .trip-name').first().textContent(),'Doi Inthanon');
  await page.locator('#library .groups [aria-pressed]').last().click();
  await page.waitForFunction(()=>document.querySelector('#history')?.value==='b');
  page.once('dialog',d=>d.dismiss());
  if(!await page.isVisible('#reset'))await page.locator('.trip-management summary').click();
  await page.click('#reset');
  assert.equal(await page.locator('#history option').count(),3);
  page.once('dialog',d=>d.accept());
  if(!await page.isVisible('#reset'))await page.locator('.trip-management summary').click();
  await page.click('#reset');
  await page.waitForFunction(()=>document.querySelectorAll('#history option').length===2);
  await page.click('#close');
  await page.waitForFunction(()=>document.querySelectorAll('#library .groups [aria-pressed]').length===2);
  await page.click('#more');
  if(!await page.isVisible('#language'))await page.click('#settings');
  await page.selectOption('#language','th');
  await page.click('#myTrip');
  assert.match(await page.textContent('#trips-groups'),/กลุ่ม/);
});

test('history 46B legacy grade uses 90–250 m within a segment and competes with timed trips',()=>{
  const legacy = {
    trip:{id:'old',source:'legacy',state:'stopped',startedUTC:null,endedUTC:null,schemaVersion:1},
    fixes:[],segments:[],
    legacy:{version:1,points:[
      [0,0,1],[50,5,1],[100,10,1],
      [100,500,2],[189,600,2],[440,1000,2]
    ].map(([distance,altitude,segment])=>({lat:18,lon:99+distance/100000,distance,altitude,segment}))}
  };
  assert.equal(summarize([legacy]).maxGrade,10);
  assert.equal(summarize([legacy],'2026-12').maxGrade,null);
  const timed = make('new');
  assert.equal(summarize([timed,legacy]).maxGrade,10);
  timed.fixes[1].altitudeM = 35;
  assert.equal(summarize([legacy,timed]).maxGrade,metrics(timed.fixes.slice(0,2)).grade);
  legacy.legacy.points.push({lat:18,lon:99.007,distance:690,altitude:950,segment:2});
  assert.equal(summarize([legacy]).maxGrade,20);
});
