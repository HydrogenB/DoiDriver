import 'fake-indexeddb/auto';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {coverage, prepareCache, readTerrain, storeTerrain} from '../src/map/cache.ts';
import {terrainRequest} from '../src/map/terrain.ts';

const bounds = {west:98.487,east:98.487,south:18.588,north:18.588,zoom:14};

test('cache local-only coverage, no road graph implication, bounded independent eviction',async () => {
  const {missing:[first]} = coverage(bounds);
  const data = new Uint8Array([3,7,9]).buffer;
  const {z,x,y} = first;
  await storeTerrain(z,x,y,data,5);
  await prepareCache();
  assert.equal(coverage(bounds).complete,true);
  assert.equal(coverage(bounds).roadGraph,false);
  assert.deepEqual(await readTerrain(z,x,y),data);
  assert.deepEqual((await terrainRequest({url:'doi://'+[z,x,y].join('/')},new AbortController())).data,data);
  await storeTerrain(z,x+1,y,data,5);
  assert.equal(await readTerrain(z,x,y),undefined);
  assert.equal(coverage(bounds).complete,false);
  await storeTerrain(14,0,0,data);
  assert.equal(await readTerrain(14,0,0),undefined);
  assert.equal(coverage({...bounds,west:-180,east:180}).complete,false);
});

async function reopenAfterActivation(context,url,expected) {
  // A navigation while the old worker still controls a client can prolong its
  // lifetime. Leave the origin idle between attempts, using real Node time
  // because the page clock has been advanced for the GPS test.
  const deadline = Date.now()+30000;
  let last;
  for (let gap=500; Date.now()+gap<deadline; gap=Math.min(5000,gap*2)) {
    await delay(gap);
    const candidate = await context.newPage();
    await candidate.goto(url,{timeout:Math.max(1,deadline-Date.now())});
    last = await candidate.evaluate(async()=>{
      const registration = await navigator.serviceWorker.getRegistration();
      return {
        release:document.querySelector('meta[name="doi-release"]')?.content,
        waiting:registration?.waiting?.state,
        active:registration?.active?.state,
        controlled:!!navigator.serviceWorker.controller
      };
    });
    if (last.release===expected && !last.waiting && last.active==='activated' && last.controlled)
      return candidate;
    await candidate.close();
  }
  assert.fail('Offline activation did not reach '+expected+' within 30s. Last client '+JSON.stringify(last));
}

test('cache real SW pins one release during GPS, reopens terrain offline and reconnects without duplicate fixes',{timeout:150000},async t=>{
  const css = await readFile('dist/style.css','utf8');
  const sw = await readFile('dist/sw.js','utf8');
  const digest = body => createHash('sha256').update(body).digest('hex');
  const next = css + '\n/* new release */';
  const inventory = await readFile('dist/assets.json','utf8');
  const html = await readFile('dist/index.html','utf8');
  const nextHtml = html.replace(/doitrip-[a-f0-9]+/,'doitrip-33333333');
  const updated = inventory.replace(digest(css),digest(next)).replace(digest(html),digest(nextHtml));
  let version = 1;
  const server = createServer(async(req,res)=>{
    const path = req.url === '/' ? '/index.html' : req.url;
    const mime = {js:'text/javascript',html:'text/html',css:'text/css',woff2:'font/woff2'};
    try {
      if (!/^\/[\w/-]+\.\w+$/.test(path)) throw Error();
      let body = await readFile('dist'+path);
      if (path==='/style.css' && version>1) body = next;
      if (path==='/sw.js' && version===2) body = sw.replace(/doitrip-[a-f0-9]+/,'doitrip-bad');
      if (path==='/index.html' && version===3) body = nextHtml;
      if (path==='/assets.json' && version===3) body = updated;
      if (path==='/sw.js' && version===3) body = sw.replace(digest(css),digest(next)).replace(digest(html),digest(nextHtml))
        .replace(digest(inventory),digest(updated)).replace(/doitrip-[a-f0-9]+/,'doitrip-33333333');
      res.setHeader('Content-Type',mime[path.split('.').pop()] ?? 'application/octet-stream');
      res.end(body);
    } catch {res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']});
  t.after(()=>browser.close());
  const context = await browser.newContext({locale:'th-TH',viewport:{width:360,height:800}});
  context.setDefaultTimeout(60000);
  const page = await context.newPage();
  const png = await page.evaluate(()=>{
    const c=document.createElement('canvas');
    c.width=c.height=256;
    const ctx=c.getContext('2d');
    ctx.fillStyle='#800000';
    ctx.fillRect(0,0,256,256);
    ctx.fillStyle='#810000';
    ctx.fillRect(100,0,100,256);
    return c.toDataURL().split(',')[1];
  });
  let requests=0;
  await context.route(/^https:/,route=>{
    requests++;
    return route.fulfill({contentType:'image/png',headers:{'Access-Control-Allow-Origin':'*'},body:Buffer.from(png,'base64')});
  });
  await context.addInitScript(()=>{
    navigator.geolocation.watchPosition = callback=>{
      window.fix = (longitude,heading=1)=>callback({timestamp:Date.now(),coords:{
        latitude:18.588, longitude, altitude:900,accuracy:4,heading,speed:10}});
      return 1;
    };
    navigator.geolocation.clearWatch = ()=>delete window.fix;
    window.saved = async()=>{
      const open=indexedDB.open('doidriver');
      const result = req=>new Promise(resolve=>{req.onsuccess=()=>resolve(req.result);});
      const db=await result(open);
      const all=await result(db.transaction('fixes').objectStore('fixes').getAll());
      db.close();
      return all.map(f=>f.seq);
    };
  });
  const url = 'http://127.0.0.1:'+server.address().port;
  await page.goto(url);
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated' &&
    document.querySelector('#cache-status')?.textContent.includes('เปิดแอปออฟไลน์ได้'));
  await page.click('#record');
  await page.waitForFunction(()=>!!window.fix);
  await page.evaluate(()=>window.fix(98.487,359));
  await page.waitForSelector('#gps.good');
  await page.waitForSelector('#map[data-terrain="stored"]');
  await page.waitForFunction(()=>document.querySelector('#cache-status').textContent.includes('เปิดแอปออฟไลน์ได้'));
  version=2;
  // Wrong bytes under a valid path must fail the install and delete its partial cache.
  await page.evaluate(async()=>{
    const reg = await navigator.serviceWorker.ready;
    const failed = new Promise(resolve=>reg.addEventListener('updatefound',()=>{
      const worker=reg.installing;
      worker.onstatechange=()=>{if(worker.state==='redundant') resolve();};
      worker.onstatechange();
    },{once:true}));
    await reg.update();
    await failed;
  });
  assert.equal(await page.evaluate(async()=> (await caches.keys()).length),1);
  version=3;
  await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()});
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.ready).waiting);
  assert.equal(digest(await page.evaluate(async()=> (await fetch('/style.css')).text())),digest(css));
  assert.equal(await page.evaluate(async()=> (await caches.keys()).length),2);
  await context.setOffline(true);
  await page.waitForSelector('#network');
  await page.evaluate(()=>window.fix(98.488));
  await page.waitForFunction(()=>document.querySelector('#heading').textContent.includes('001'));
  await page.clock.setFixedTime(new Date(Date.now()+1800000));
  await page.evaluate(()=>window.fix(98.489));
  await page.waitForFunction(async()=> (await window.saved()).length===3);
  await page.click('#record');
  await page.waitForFunction(()=>document.querySelector('#record').textContent==='เริ่ม');
  // Closing the last page permits activation. Opening a replacement page too
  // early can legitimately keep the previous release in control.
  await page.close();
  const before=requests;
  const reopened = await reopenAfterActivation(context,url,'doitrip-33333333');
  await reopened.waitForFunction(()=>document.querySelector('#cache-status')?.textContent.includes('เปิดแอปออฟไลน์ได้'));
  await reopened.waitForSelector('#map[data-terrain="local"]');
  await reopened.waitForSelector('.car');
  assert.equal(requests,before);
  assert.equal(digest(await reopened.evaluate(async()=> (await fetch('/style.css')).text())),digest(next));
  assert.equal(await reopened.evaluate(async()=> (await document.fonts.load('16px "Noto Sans Thai"','ขับดอย')).length),1);
  assert.deepEqual(await reopened.evaluate(()=>window.saved()),[1,2,3]);
  assert.deepEqual(await reopened.evaluate(async()=>Object.keys(await import('/media.js')).sort()),['encode','probe']);
  assert.equal(await reopened.evaluate(async()=> (await caches.keys()).length),1);
  await reopened.click('#more');
  await reopened.click('#demo');
  await reopened.click('#record');
  await reopened.waitForFunction(()=>!!window.fix);
  await reopened.evaluate(()=>window.fix(100));
  await reopened.waitForSelector('#map[data-terrain="missing"]');
  await reopened.evaluate(()=>window.fix(100.001));
  await reopened.waitForFunction(async()=> (await window.saved()).length===5);
  assert.ok(await reopened.locator('#mini').evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v)));
  await context.setOffline(false);
  await reopened.waitForSelector('#map[data-terrain="stored"]');
  assert.deepEqual((await reopened.evaluate(()=>window.saved())).sort(),[1,1,2,2,3]);
  assert.equal(await reopened.locator('#mode').isVisible(),false);
});
test('cache first visit recording survives a new release before worker registration',{timeout:45000},async t=>{
  const digest = body => createHash('sha256').update(body).digest('hex');
  const media = await readFile('dist/media.js','utf8');
  const next = media+'\nexport const deployedDuringTrip=true;';
  const inventory = await readFile('dist/assets.json','utf8');
  const html = await readFile('dist/index.html','utf8');
  const sri = body=>createHash('sha256').update(body).digest('base64');
  const nextHtml = html.replace(/doitrip-[a-f0-9]+/,'doitrip-bbbb').replace(sri(media),sri(next));
  const updated = inventory.replace(digest(media),digest(next)).replace(digest(html),digest(nextHtml));
  let deploy = false;
  const server = createServer(async(req,res)=>{
    const path=req.url==='/'?'/index.html':req.url;
    try {
      if (!/^\/[\w/-]+\.\w+$/.test(path)) throw Error();
      let body = await readFile('dist'+path);
      if (deploy && path==='/media.js') body=next;
      if (deploy && path==='/index.html') body=nextHtml;
      if (deploy && path==='/assets.json') body=updated;
      if (deploy && path==='/sw.js') body=body.toString().replace(digest(media),digest(next)).replace(digest(html),digest(nextHtml))
        .replace(digest(inventory),digest(updated)).replace(/doitrip-[a-f0-9]+/,'doitrip-bbbb');
      const mime={js:'text/javascript',html:'text/html',css:'text/css'};
      res.setHeader('Content-Type',mime[path.split('.').pop()] ?? 'application/octet-stream');
      res.end(body);
    } catch {res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const browser=await chromium.launch({args:['--disable-webgl']});
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:'th-TH'});
  await page.addInitScript(()=>{
    navigator.geolocation.watchPosition=()=>1;
    if (navigator.serviceWorker.controller) return;
    const start=navigator.serviceWorker.register.bind(navigator.serviceWorker);
    navigator.serviceWorker.register=(...args)=>new Promise(resolve=>{
      window.releaseRegistration=()=>resolve(start(...args));
    });
  });
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.click('#record');
  await page.waitForFunction(()=>document.querySelector('#record').textContent==='หยุด');
  deploy=true;
  await page.evaluate(()=>window.releaseRegistration());
  await page.waitForFunction(async()=> (await navigator.serviceWorker.ready).active.state==='activated');
  const result=await page.evaluate(async()=>({
    media:Object.keys(await import('/media.js')).sort(),
    claimed:Boolean(navigator.serviceWorker.controller),
    recording:document.querySelector('#record').textContent,
    offlineReady:document.querySelector('#cache-status').textContent.includes('เปิดแอปออฟไลน์ได้')
  }));
  assert.deepEqual(result,{media:['encode','probe'],claimed:false,recording:'หยุด',offlineReady:false});
  await page.click('#record');
  await page.waitForFunction(()=>document.querySelector('#record').textContent==='เริ่ม');
  await page.context().setOffline(true);
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#cache-status').textContent.includes('เปิดแอปออฟไลน์ได้'));
  assert.equal(await page.evaluate(async()=> (await import('/media.js')).deployedDuringTrip),true);
});
