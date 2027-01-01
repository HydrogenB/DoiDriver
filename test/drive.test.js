import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

async function launch(t) {
  const server = createServer(async (req, res) => {
    const path = req.url === '/' ? '/index.html' : req.url;
    const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
    try {
      if (!/^\/[\w/-]+\.\w+$/.test(path)) throw Error();
      const file = await readFile('dist' + path);
      res.setHeader('Content-Type', mime[path.split('.').pop()] ?? 'application/octet-stream');
      res.end(file);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  t.after(() => browser.close());
  return { browser, url: 'http://127.0.0.1:' + server.address().port };
}

async function checkDrive(page) {
  for (const selector of ['#map canvas.maplibregl-canvas', '.car', '#hud', '#record', '#follow', '#more']) {
    const box = await page.locator(selector).boundingBox();
    assert.ok(box && box.width && box.height && box.x >= 0 && box.y >= 0 &&
      box.x + box.width <= page.viewportSize().width && box.y + box.height <= page.viewportSize().height, selector);
  }
  assert.deepEqual(await page.locator('#hud b').allTextContents(), ['1,201', '+13', '36']);
  assert.equal(await page.locator('.car canvas,.car img').count(),0);
  assert.equal(await page.locator('#chart').isVisible(),false);
  assert.equal(await page.locator('#mini').count(),0);
  const shot = await page.locator('#map canvas.maplibregl-canvas').screenshot();
  const red = await page.evaluate(async data => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d');
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
    let total = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 210 && pixels[i+1] < 100 && pixels[i+2] < 100) total++;
    }
    return total;
  }, shot.toString('base64'));
  assert.ok(red > 400, 'red route pixels ' + red);
}

async function checkOfflineSummary(page) {
  await page.context().setOffline(true);
  await page.waitForSelector('#network');
  await page.click('#pull-up');
  assert.equal(await page.locator('#chat,#chat-form,#messages,#question,.suggestions').count(),0);
  assert.match(await page.textContent('#low'),/845/);
  assert.match(await page.textContent('#high'),/1,201/);
  assert.ok(await page.locator('#chart').evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v)));
  await page.click('#map-tab');
}

test('drive fits mobile screens, drag and follow, offline summary and recording', async t => {
  const { browser, url } = await launch(t);
  const viewports = [];
  for (const [width, height] of [[360, 800], [390, 844]]) {
    const page = await browser.newPage({locale:'th-TH', viewport: { width, height }, serviceWorkers: 'block' });
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const tile = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#800000';
      ctx.fillRect(0, 0, 256, 256);
      return c.toDataURL().split(',')[1];
    });
    await page.context().route(/^https:/, route => route.fulfill({ contentType: 'image/png',
      headers: { 'Access-Control-Allow-Origin': '*' }, body: Buffer.from(tile, 'base64') }));
    await page.addInitScript(() => {
      navigator.geolocation.watchPosition = onFix => {
        window.fix = longitude => onFix({ timestamp: Date.now(), coords: {
          latitude: 18.594, longitude, altitude: 1000, accuracy: 5, heading: 0, speed: 10
        } });
        return 1;
      };
      navigator.geolocation.clearWatch = () => { delete window.fix; };
    });
    await page.goto(url);
    await page.click('#welcome-skip');
    await page.evaluate(()=>dispatchEvent(new Event('doidriver:test-demo')));
    const car = page.locator('.car');
    await car.waitFor();
    await page.waitForFunction(() => document.querySelector('.car').getBoundingClientRect().width > 10);
    if (process.env.DRIVE_SHOT) await page.screenshot({path: process.env.DRIVE_SHOT + width + '.png'});
    viewports.push(await page.evaluate(() => ({
      scrollOverflow: document.documentElement.scrollHeight - innerHeight + document.documentElement.scrollWidth - innerWidth
    })));
    await checkDrive(page);
    assert.equal(await page.getAttribute('.car','data-kind'),'arrow');
    assert.ok(await page.locator('.car svg').isVisible());
    await page.click('#more');
    await page.click('#settings');
    await page.click('#vehicles [data-kind=pickup]');
    await page.click('#vehicles .swatches button:nth-child(6)');
    await page.click('#map-tab');
    await page.waitForSelector('.car[data-kind=pickup]');
    assert.equal(await page.locator('.car').evaluate(n=>getComputedStyle(n).color),'rgb(255, 112, 41)');
    await checkOfflineSummary(page);
    await page.context().setOffline(false);
    await page.locator('#network').waitFor({ state: 'hidden' });
    await page.locator('#map canvas.maplibregl-canvas').waitFor();
    await car.waitFor();
    await page.click('#follow');
    await page.waitForFunction(() => document.querySelector('.car').getBoundingClientRect().width > 10);
    const start = await car.boundingBox();
    const frame = await page.locator('#map').boundingBox();
    assert.ok(Math.abs(start.y+start.height/2-frame.y-frame.height*.64)<4,'follow marker below center');
    await page.mouse.move(210, 250);
    await page.mouse.down();
    await page.mouse.move(140, 250, { steps: 15 });
    // Hold before releasing so inertia cannot fling the trail offscreen.
    await page.waitForTimeout(300);
    await page.mouse.up();
    await page.waitForFunction(x => document.querySelector('.car').getBoundingClientRect().x < x - 20, start.x);
    await checkDrive(page);
    await page.click('#follow');
    await page.waitForFunction(x => Math.abs(document.querySelector('.car').getBoundingClientRect().x - x) < 2, start.x);
    await checkOfflineSummary(page);
    await page.click('#record');
    await page.waitForFunction(() => typeof window.fix === 'function');
    await page.evaluate(() => window.fix(98.478));
    await page.waitForSelector('#gps.good');
    assert.equal(await page.getAttribute('#record','data-active'),'true');
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await page.locator('#record').evaluate(n=>getComputedStyle(n,'::before').animationName),'none');
    await page.click('#more');
    await page.click('#close');
    await page.evaluate(() => window.fix(98.479));
    await page.waitForFunction(() => new Promise(resolve => {
      const open = indexedDB.open('doidriver');
      open.onsuccess = () => {
        const db = open.result;
        const read = db.transaction('fixes').objectStore('fixes').getAll();
        read.onsuccess = () => {
          db.close();
          resolve(read.result.length === 2 && read.result[0].seq === 1 && read.result[1].seq === 2);
        };
      };
    }));
    assert.equal(await page.evaluate(() => localStorage.getItem('doi-trip-v1')),null);
    assert.equal(await page.textContent('#record'), 'หยุด');
    await page.click('#record');
    await page.waitForFunction(() => document.querySelector('#record').textContent === 'เริ่ม');
    assert.equal(await page.textContent('#record'), 'เริ่ม');
    assert.deepEqual(errors, []);
    await page.close();
  }
  assert.deepEqual(viewports.map(v => v.scrollOverflow), [0,0]);
});

test('Thai and English controls fit narrow, landscape and tablet viewports', async t => {
  const {browser,url} = await launch(t);
  const page = await browser.newPage({serviceWorkers:'block'});
  await page.route(/^https:/, route => route.abort());
  await page.goto(url);
  await page.click('#welcome-skip');
  await page.click('#myTrip');
  await page.waitForSelector('#trips-list[aria-pressed=true]');
  await page.click('#more');
  await page.click('#settings');
  assert.equal(await page.locator('#report,details.settings').count(),0);
  assert.ok(await page.isVisible('#language'));
  await page.waitForSelector('#archive-file',{state:'attached'});
  for (const language of ['th','en']) {
    await page.selectOption('#language', language);
    for (const tab of ['myTrip','more']) {
      await page.click('#'+tab);
      for (const [width,height] of [[320,568],[390,844],[740,360],[820,1180]]) {
        await page.setViewportSize({width,height});
        const issues = await page.evaluate(async () => {
          await document.fonts.ready;
          const failures = [];
          const sheet = document.querySelector('#details');
          const bounds = sheet.getBoundingClientRect();
          for (const node of document.querySelectorAll('#details,.panel,#library,#details :is(button,select,input,summary)')) {
            const rect = node.getBoundingClientRect();
            if (!rect.height) continue;
            if (rect.left < bounds.left-1 || rect.right > bounds.right+1 ||
                (node.matches('button,.panel,#details,#library') && node.scrollWidth > node.clientWidth+1) ||
                (node.matches('button,select,summary,input:not([type=checkbox])') && rect.height < 44 - 0.01)) {
              failures.push(node.id || node.className || node.tagName);
            }
          }
          return failures;
        });
        assert.deepEqual(issues,[],language+' '+width+'px '+issues.join(', '));
      }
    }
  }
  await page.click('#map-tab');
  const follow=await page.locator('#follow').boundingBox();
  const map=await page.locator('#drive').boundingBox();
  assert.ok(follow.x>map.width/2 && follow.y+follow.height<map.height);
  async function swipe(selector,dy){
    const box=await page.locator(selector).boundingBox();
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x,y+dy,{steps:8});
    await page.mouse.up();
  }
  const hud=await page.locator('#hud').elementHandle();
  async function level(n){
    await page.waitForSelector('#details[data-level="'+n+'"]');
    await page.locator('#details').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    assert.equal(await hud.evaluate(el=>el===document.querySelector('#hud')),true);
    assert.equal(await page.isVisible('#chart'),n!==0);
  }
  await level(0);
  await swipe('#hud',-95);await level(1);
  assert.equal(await page.getAttribute('#map-tab','aria-current'),'page');
  await swipe('#hud',-95);await level(2);
  await swipe('#hud',120);await level(1);
  await swipe('#hud',120);await level(0);
  for(const tab of ['details-tab','more','myTrip']){
    await page.click('#'+tab);
    assert.equal(await page.getAttribute('#'+tab,'aria-current'),'page');
    assert.equal(await page.isVisible('#drive'),false);
    assert.equal(await page.isVisible('#dock'),false);
    assert.equal(await page.isVisible('.compass'),false);
    assert.equal(await page.getAttribute('#details','data-level'),null);
    const frame=await page.locator('#details').boundingBox();
    assert.equal(frame.y,0);
    assert.equal(frame.width,page.viewportSize().width);
    assert.equal(await page.locator('#details').evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
    await swipe('.masthead',120);
    assert.equal(await page.getAttribute('#'+tab,'aria-current'),'page');
  }
  await page.click('#close');
  await level(0);
  await page.evaluate(()=>{navigator.geolocation.getCurrentPosition=cb=>cb({coords:{latitude:18.58,longitude:98.49}});});
  await page.click('#follow');
  await page.waitForSelector('.car[data-kind=arrow]');
  assert.equal(await page.locator('#record').getAttribute('data-active'),'false');
});

test('welcome switches language, requests only on Continue and never starts a trip',async t=>{
  const {browser,url}=await launch(t);
  const page=await browser.newPage({locale:'th-TH',viewport:{width:390,height:844},serviceWorkers:'block'});
  await page.route(/^https:/,r=>r.abort());
  await page.addInitScript(()=>{
    window.requests=[];
    navigator.geolocation.getCurrentPosition=(_,fail)=>{window.requests.push('location');fail({code:1});};
    navigator.geolocation.watchPosition=()=>{window.requests.push('record');return 1;};
  });
  await page.goto(url);
  await page.click('#welcome [lang=en]');
  assert.equal(await page.textContent('#welcome-continue'),'Continue');
  assert.deepEqual(await page.evaluate(()=>window.requests),[]);
  await page.click('#welcome-continue');
  await page.waitForSelector('#record:enabled');
  assert.deepEqual(await page.evaluate(()=>window.requests),['location']);
  assert.equal(await page.textContent('#record'),'Start');
  for(const [width,height] of [[390,844],[320,568],[740,360]]){
    await page.setViewportSize({width,height});
    const b=await page.locator('#record').boundingBox();
    assert.ok(Math.abs(b.x+b.width/2-width/2)<1 && b.width>=44 && b.height===b.width);
    const buttons=await page.locator('#tabs button').evaluateAll(nodes=>nodes.map(n=>{
      const {left,right,width,height}=n.getBoundingClientRect();
      return {left,right,width,height,overflow:n.scrollWidth-n.clientWidth};
    }));
    assert.equal(buttons.length,5);
    buttons.forEach(({left,right,width:w,height:h,overflow},i)=>{
      assert.ok(w>=44 && h>=44 && left>=0 && right<=width && overflow<=1);
      if(i)assert.ok(left>=buttons[i-1].right);
    });
  }
  await page.click('#more');
  await page.click('#settings');
  for(const kind of ['sedan','pickup','motorcycle','arrow','bigBike']){
    await page.click('#vehicles [data-kind='+kind+']');
    assert.equal(await page.getAttribute('#vehicles button[aria-pressed=true] canvas','data-kind'),kind);
  }
  await page.click('#vehicles .swatches button:nth-child(4)');
  await page.reload();
  await page.waitForSelector('#record:enabled');
  await page.click('#more');
  await page.click('#settings');
  assert.equal(await page.getAttribute('#vehicles button[aria-pressed=true] canvas','data-kind'),'bigBike');
  assert.equal(await page.getAttribute('#vehicles .swatches [aria-pressed=true]','aria-label'),'Red');
  assert.equal(await page.locator('#welcome').count(),0);
  assert.equal(await page.textContent('#map-tab'),'Map');
  assert.deepEqual(await page.evaluate(()=>window.requests),[]);
});


test('opens at current location, offsets the marker and switches map orientation', async t=>{
  const {browser,url} = await launch(t);
  const page = await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},reducedMotion:'reduce'});
  await page.route(/^https:/,route=>route.abort());
  await page.addInitScript(()=>{
    navigator.permissions.query=async()=>({state:'granted'});
    window.lat=13.75;
    window.watchCount=0;
    navigator.geolocation.getCurrentPosition=success=>success({
      timestamp:Date.now(),coords:{latitude:window.lat,longitude:100.5,accuracy:4,heading:75,speed:8}
    });
    navigator.geolocation.watchPosition=success=>{ window.watchCount++; window.headingFix=success; return 7; };
    navigator.geolocation.clearWatch=()=>{ window.headingFix=undefined; };
  });
  await page.goto(url);
  await page.evaluate(()=>{
    const Original=window.maplibregl.Map;
    window.maplibregl.Map=class extends Original {
      constructor(options) { super(options); window.testMap=this; }
    };
  });
  await page.click('#welcome-skip');
  await page.waitForSelector('#record:enabled');
  const marker=page.locator('.car[data-kind=arrow]');
  await marker.waitFor();
  await page.waitForFunction(()=>{
    const dot=document.querySelector('.car[data-kind=arrow]')?.getBoundingClientRect();
    const map=document.querySelector('#map')?.getBoundingClientRect();
    return dot && map && Math.abs(dot.x+dot.width/2-map.x-map.width/2)<3 &&
      Math.abs(dot.y+dot.height/2-map.y-map.height*.64)<4;
  });
  await page.waitForFunction(()=>window.testMap.getBearing()===75);
  assert.equal(await page.evaluate(()=>window.watchCount),0);
  assert.equal(await page.textContent('#map-direction'),'');
  const caption=page.locator('.map-direction-caption');
  assert.equal(await caption.isVisible(),false);
  await page.click('#map-direction');
  await page.waitForFunction(()=>window.testMap.getBearing()===0&&window.testMap.getPitch()===0);
  assert.equal(await page.getAttribute('#map-direction','data-mode'),'north');
  assert.equal(await caption.isVisible(),true);
  await page.click('#map-direction');
  await page.waitForFunction(()=>window.testMap.getBearing()===0&&
    Math.abs(window.testMap.getPitch()-38)<.01&&Math.abs(window.testMap.getZoom()-13.5)<.01);
  assert.equal(await page.getAttribute('#map-direction','data-mode'),'overview');
  await page.click('#map-direction');
  await page.waitForFunction(()=>window.testMap.getBearing()===75 &&
    Math.abs(window.testMap.getPitch()-65)<.01 && window.headingFix);
  assert.equal(await page.getAttribute('#map-direction','data-mode'),'perspective');
  await caption.waitFor({state:'hidden',timeout:3000});
  await page.evaluate(()=>window.headingFix({
    timestamp:Date.now(),coords:{latitude:13.751,longitude:100.501,accuracy:4,heading:105,speed:8}
  }));
  await page.waitForFunction(()=>window.testMap.getBearing()===105);
  await page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    document.dispatchEvent(new Event('visibilitychange'));
    window.lat=13.76;
    Object.defineProperty(document,'hidden',{configurable:true,value:false});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(()=>Math.abs(window.testMap.getCenter().lat-13.76)<.00001);
  assert.equal(await page.getAttribute('#record','data-active'),'false');
  assert.equal(await page.textContent('#distance'),'0.00');
  await page.reload();
  await marker.waitFor();
  assert.equal(await page.getAttribute('#record','data-active'),'false');
});


test('dragging the elevation graph moves the map to a recorded point and restores latest', async t=>{
  const {browser,url} = await launch(t);
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},reducedMotion:'reduce'});
  await page.route(/^https:/,route=>route.abort());
  await page.goto(url);
  await page.evaluate(()=>{
    const Original=window.maplibregl.Map;
    window.maplibregl.Map=class extends Original {
      constructor(options){super(options);window.testMap=this;}
    };
  });
  await page.click('#welcome-skip');
  await page.waitForSelector('#record:enabled');
  await page.evaluate(()=>dispatchEvent(new Event('doidriver:test-demo')));
  await page.click('#pull-up');
  const scrub=page.locator('.profile-seek');
  const rect=await scrub.boundingBox();
  await page.mouse.move(rect.x+rect.width*.15,rect.y+25);
  await page.mouse.down();
  await page.mouse.move(rect.x+rect.width*.5,rect.y+25,{steps:4});
  await page.mouse.up();
  await page.waitForSelector('.profile-value');
  const center=await page.evaluate(()=>window.testMap.getCenter().lat);
  assert.ok(center>18.579 && center<18.594);
  assert.match(await page.textContent('.profile-value strong'),new RegExp(await page.textContent('#altitude')));
  assert.equal(await page.getAttribute('#record','data-active'),'false');
  await page.locator('.profile-meta button').last().click();
  await page.waitForFunction(()=>Math.abs(window.testMap.getCenter().lat-18.594)<.00001);
  assert.equal(await page.locator('.profile-value').count(),0);
});


test('profile landmarks stay anchored to recorded distance and exclude distant places', async ()=>{
  const {profileLandmarks}=await import('../src/map/profile-places.ts');
  const points=[{lat:18.59,lon:98.48,distance:0}];
  const near={category:'viewpoint',name:{th:'จุดชมวิว',en:'Lookout'},point:[98.49,18.59]};
  const far={category:'viewpoint',name:{th:'ไกล',en:'Far'},point:[99,19]};
  const packs=[{pins:[near,far]}];
  assert.deepEqual(profileLandmarks(points,packs,'th'),[]);
  const passing={lat:18.59,lon:98.49,distance:1050};
  points.push(passing);
  assert.deepEqual(profileLandmarks(points,packs,'th'),[{name:'จุดชมวิว',point:passing,offset:0}]);
  assert.deepEqual(profileLandmarks(points,packs,'en'),[{name:'Lookout',point:passing,offset:0}]);
});
