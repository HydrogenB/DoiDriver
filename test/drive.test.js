import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

async function launch(t,raster) {
  const server = createServer(async (req, res) => {
    const path = req.url === '/' ? '/index.html' : req.url;
    const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
    if (raster && /^\/fixture\/(osm|dem)\//.test(path)) {
      raster.requests.push(path);
      const status=raster.status?.(path)??200;
      if(status!==200){res.writeHead(status,{'Cache-Control':'no-store'}).end();return;}
      const zoom=Number(path.split('/')[3]);
      const headers=path.includes('/osm/') ? {'Cache-Control':'public,max-age=3600'} :
        zoom<=7 ? {'Last-Modified':'Wed, 29 Nov 2017 22:25:34 GMT'} : {'Cache-Control':'no-store'};
      res.writeHead(200,{'Content-Type':'image/png',...headers});
      res.end(raster.png);
      return;
    }
    try {
      if (!/^\/[\w/-]+\.\w+$/.test(path)) throw Error();
      const file = await readFile('dist' + path);
      res.setHeader('Content-Type', mime[path.split('.').pop()] ?? 'application/octet-stream');
      if (raster && path==='/vendor/maplibre-gl.js') {
        res.end(file.toString() + `
          ;{const Map = maplibregl.Map;
          maplibregl.Map = class extends Map {
            constructor(options) {
              super(options);
              window.fixtureMap=this;
              window.mapCreations=(window.mapCreations??0)+1;
            }
            resize(){window.mapResizes=(window.mapResizes??0)+1;return super.resize();}
          };}
        `);
      } else res.end(file);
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
  assert.match(await page.getAttribute('#chart','aria-label'),/845.*1,201/);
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
    await page.click('#marker-settings');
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
    assert.equal(await page.textContent('#record-label'), 'หยุดบันทึก');
    await page.click('#record');
    await page.waitForFunction(() => document.querySelector('#record-label').textContent === 'บันทึก');
    assert.equal(await page.textContent('#record-label'), 'บันทึก');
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
  for(const tab of ['obd','more','myTrip']){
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
  assert.equal(await page.textContent('#record-label'),'Record');
  for(const [width,height] of [[390,844],[320,568],[740,360]]){
    await page.setViewportSize({width,height});
    const b=await page.locator('#record').boundingBox();
    assert.ok(Math.abs(b.x+b.width/2-width/2)<1 && b.width===86 && b.height===(height<=480?44:64));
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
  await page.click('#marker-settings');
  for(const kind of ['sedan','pickup','motorcycle','arrow','bigBike']){
    await page.click('#vehicles [data-kind='+kind+']');
    assert.equal(await page.getAttribute('#vehicles button[aria-pressed=true] canvas','data-kind'),kind);
  }
  await page.click('#vehicles .swatches button:nth-child(4)');
  await page.reload();
  await page.waitForSelector('#record:enabled');
  await page.click('#more');
  await page.click('#marker-settings');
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
  assert.equal(await marker.locator('path').evaluate(path=>getComputedStyle(path).fill),'rgb(244, 60, 50)');
  await page.waitForFunction(()=>{
    const dot=document.querySelector('.car[data-kind=arrow]')?.getBoundingClientRect();
    const map=document.querySelector('#map')?.getBoundingClientRect();
    return dot && map && Math.abs(dot.x+dot.width/2-map.x-map.width/2)<3 &&
      Math.abs(dot.y+dot.height/2-map.y-map.height*.64)<4;
  });
  const needleTracksNorth = () => {
    const rotation=new DOMMatrix(getComputedStyle(document.querySelector('.map-north-needle')).transform);
    const angle=-window.testMap.getBearing()*Math.PI/180;
    return Math.abs(rotation.a-Math.cos(angle))<.001 && Math.abs(rotation.b-Math.sin(angle))<.001;
  };
  await page.waitForFunction(()=>window.testMap.getBearing()===75);
  assert.ok(await page.evaluate(needleTracksNorth));
  assert.equal(await page.evaluate(()=>window.watchCount),0);
  assert.equal(await page.textContent('#map-direction'),'');
  const caption=page.locator('.map-direction-caption');
  assert.equal(await caption.isVisible(),false);
  await page.click('#map-direction');
  await page.waitForFunction(()=>window.testMap.getBearing()===0&&window.testMap.getPitch()===0);
  assert.equal(await page.getAttribute('#map-direction','data-mode'),'north');
  assert.ok(await page.evaluate(needleTracksNorth));
  assert.equal(await caption.isVisible(),true);
  await page.click('#map-direction');
  await page.waitForFunction(()=>window.testMap.getBearing()===0&&
    Math.abs(window.testMap.getPitch()-65)<.01&&Math.abs(window.testMap.getZoom()-12.5)<.01);
  assert.equal(await page.getAttribute('#map-direction','data-mode'),'overview');
  assert.ok(await page.evaluate(needleTracksNorth));
  await page.click('#map-direction');
  await page.waitForFunction(()=>window.testMap.getBearing()===75 &&
    Math.abs(window.testMap.getPitch()-65)<.01 && window.headingFix);
  assert.equal(await page.getAttribute('#map-direction','data-mode'),'perspective');
  await caption.waitFor({state:'hidden',timeout:3000});
  await page.evaluate(()=>window.headingFix({
    timestamp:Date.now(),coords:{latitude:13.751,longitude:100.501,accuracy:4,heading:105,speed:8}
  }));
  await page.waitForFunction(()=>window.testMap.getBearing()===105);
  assert.ok(await page.evaluate(needleTracksNorth));
  const samples=await page.evaluate(()=>new Promise(resolve=>{
    const camera=window.testMap;
    const angles=[];
    const measure=()=>{
      const matrix=new DOMMatrix(getComputedStyle(document.querySelector('.map-north-needle')).transform);
      angles.push([camera.getBearing(),matrix.a,matrix.b]);
    };
    camera.on('rotate',measure);
    camera.once('moveend',()=>{
      camera.off('rotate',measure);
      resolve(angles);
    });
    camera.easeTo({bearing:-175,duration:400,essential:true});
  }));
  assert.ok(samples.some(([bearing])=>bearing>105&&bearing<180));
  for(const [bearing,a,b] of samples){
    const radians=-bearing*Math.PI/180;
    assert.ok(Math.abs(a-Math.cos(radians))<.001&&Math.abs(b-Math.sin(radians))<.001);
  }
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
  await page.waitForSelector('.profile-actions');
  const center=await page.evaluate(()=>window.testMap.getCenter().lat);
  assert.ok(center>18.579 && center<18.594);
  assert.equal(await page.locator('.profile-value').count(),0);
  assert.match(await scrub.getAttribute('aria-valuetext'),new RegExp(await page.textContent('#altitude')));
  assert.equal(await page.getAttribute('#record','data-active'),'false');
  await page.locator('.profile-actions button').last().click();
  await page.waitForFunction(()=>Math.abs(window.testMap.getCenter().lat-18.594)<.00001);
  assert.equal(await page.locator('.profile-actions').count(),0);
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

test('map labels the current GPS area before recording and refreshes while open', async t => {
  const { browser, url } = await launch(t);
  const page = await browser.newPage({locale:'th-TH', viewport:{width:390,height:844}});
  await page.route(/^https:/, route => route.abort());
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({latitude:18.4,longitude:99.28,accuracy:6});
  await page.goto(url);
  await page.click('#welcome-skip');
  const label = page.locator('#current-place');
  await label.getByText('เวียงตาล',{exact:true}).waitFor();
  assert.equal(await label.locator('span').textContent(),'อ.ห้างฉัตร จ.ลำปาง');
  for(const line of await label.locator('strong, span').all()){
    const style=await line.evaluate(el=>{
      const css=getComputedStyle(el);
      return {color:css.color,stroke:css.webkitTextStrokeWidth,shadow:css.textShadow};
    });
    const light=await page.locator('html').getAttribute('data-theme')==='light';
    assert.equal(style.color,light?'rgb(0, 0, 0)':'rgb(255, 255, 255)');
    assert.equal(style.stroke,light?'2px':'0px');
    if(light)assert.equal(await line.evaluate(el=>getComputedStyle(el).webkitTextStrokeColor),'rgb(255, 255, 255)');
    assert.equal(style.shadow==='none',light);
  }
  assert.equal(await page.textContent('#heading'),'—');
  assert.deepEqual(await page.locator('#scale .major').allTextContents(),['W','NW','N','NE','E']);
  const box = await label.boundingBox();
  const heading = await page.locator('#heading').boundingBox();
  assert.ok(Math.abs(box.x+box.width/2-195)<1 && box.y>=heading.y+heading.height);
  assert.equal(await label.evaluate(el=>getComputedStyle(el.parentElement).backgroundColor),'rgba(0, 0, 0, 0)');
  await page.context().setGeolocation({latitude:17.96,longitude:97.93,accuracy:6});
  await label.filter({hasText:'สบเมย'}).waitFor({timeout:35000});
  assert.match(await label.textContent(), /แม่ฮ่องสอน/);
  assert.equal(await page.locator('#record').getAttribute('data-active'),'false');
});

test('elevation chart names recorded places with location permission denied', async t => {
  const {browser,url} = await launch(t);
  const page = await browser.newPage({locale:'th-TH',viewport:{width:390,height:844},reducedMotion:'reduce'});
  await page.route(/^https:/,route=>route.abort());
  await page.addInitScript(() => {
    localStorage.setItem('doi-trip-v1',JSON.stringify({version:1,points:[
      {lat:18.7923,lon:99.00225,altitude:305,distance:0,segment:0},
      {lat:18.92,lon:98.953,altitude:337,distance:15000,segment:0},
      {lat:19.121,lon:98.94,altitude:381,distance:40000,segment:0},
    ]}));
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text,...args) {
      if (this.canvas.id==='chart') (window.chartText??=[]).push(text);
      fillText.call(this,text,...args);
    };
  });
  await page.goto(url);
  await page.click('#welcome-skip');
  await page.waitForSelector('#record:enabled');
  await page.click('#pull-up');
  const chart=page.locator('#chart');
  await page.waitForFunction(()=>document.querySelector('#chart').ariaLabel?.includes('วัดเกต'));
  assert.match(await chart.getAttribute('aria-label'),/วัดเกต.*สันมหาพน/);
  assert.ok(await page.evaluate(()=>window.chartText.includes('วัดเกต')&&window.chartText.includes('สันมหาพน')));
});

test('one elevation graph draws altitude extrema and top speed inside the plot', async t=>{
  const {browser,url}=await launch(t);
  const page=await browser.newPage({locale:'th-TH',viewport:{width:360,height:800},reducedMotion:'reduce'});
  await page.route(/^https:/,route=>route.abort());
  await page.addInitScript(()=>{
    navigator.geolocation.watchPosition=receive=>{
      window.profileFix=(offset,altitude,speed)=>receive({timestamp:Date.now(),coords:{
        latitude:18.7923+offset,longitude:99.00225,accuracy:5,altitude,altitudeAccuracy:5,speed
      }});
      return 1;
    };
    navigator.geolocation.clearWatch=()=>{};
    const fillText=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(value,...args){
      if(this.canvas.id==='chart')(window.plotText??=[]).push(value);
      fillText.call(this,value,...args);
    };
    const stroke=CanvasRenderingContext2D.prototype.stroke;
    CanvasRenderingContext2D.prototype.stroke=function(...args){
      if(this.canvas.id==='chart'&&this.lineWidth===2.5)(window.plotColors??=new Set()).add(this.strokeStyle);
      stroke.apply(this,args);
    };
  });
  await page.goto(url);
  await page.click('#welcome-skip');
  await page.click('#record');
  await page.waitForFunction(()=>window.profileFix&&document.querySelector('#record').dataset.active==='true');
  await page.evaluate(()=>{
    window.profileFix(0,320,5);
    window.profileFix(.001,340,10);
    window.profileFix(.002,365,20);
    window.profileFix(.003,350,null);
  });
  await page.click('#pull-up');
  await page.waitForFunction(()=>document.querySelector('#chart').ariaLabel?.includes('เร็วสุด 72'));
  const labels=await page.evaluate(()=>window.plotText);
  for(const text of ['ต่ำสุด','สูงสุด','เร็วสุด 72'])
    assert.ok(labels.some(label=>label.startsWith(text)),text);
  assert.ok(labels.includes('18') && labels.includes('72 กม./ชม.'));
  assert.ok(!labels.some(label=>label.startsWith('ช้าสุด')));
  await page.waitForFunction(()=>window.plotColors.size>=3);
  assert.equal(await page.locator('#profile .summary,#profile .profile-value').count(),0);
});

test('sheet glide retains the same map and reopening a warm viewport reuses tiles', async t=>{
  const raster={requests:[],png:null};
  const {browser,url}=await launch(t,raster);
  const context=await browser.newContext({locale:'th-TH',viewport:{width:390,height:844},serviceWorkers:'block'});
  await context.addInitScript(()=>{
    const request=window.fetch.bind(window);
    window.fetch=(input,options)=>request(typeof input==='string' ?
      input.replace('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/',location.origin+'/fixture/dem/')
        .replace('https://tile.openstreetmap.org/',location.origin+'/fixture/osm/') : input,options);
    navigator.permissions.query=async()=>({state:'granted'});
    navigator.geolocation.getCurrentPosition=callback=>setTimeout(()=>callback({
      timestamp:Date.now(),coords:{latitude:19.121,longitude:98.94,accuracy:6,heading:0,speed:8}
    }),650);
  });
  const page=await context.newPage();
  raster.png=Buffer.from(await page.evaluate(()=>{
    const tile=document.createElement('canvas');
    tile.width=tile.height=256;
    const ctx=tile.getContext('2d');
    ctx.fillStyle='#80a000';ctx.fillRect(0,0,256,256);
    return tile.toDataURL().split(',')[1];
  }),'base64');
  await page.goto(url);
  await page.click('#welcome-skip');
  const ready=target=>target.waitForFunction(()=>{
    const map=window.fixtureMap;
    return document.querySelector('.car')&&Math.abs(map?.getCenter().lat-19.121)<.00002&&map.loaded()&&map.areTilesLoaded();
  });
  await ready(page);
  assert.ok(raster.requests.some(path=>path.includes('/osm/')));
  assert.ok(raster.requests.some(path=>path.includes('/dem/')));
  const before=await page.evaluate(()=>{
    window.originalCanvas=window.fixtureMap.getCanvas();
    window.originalMapPosition=window.originalCanvas.getBoundingClientRect().top;
    return {width:originalCanvas.width,height:originalCanvas.height,resizes:window.mapResizes};
  });
  const afterFirstView=raster.requests.length;
  const handle=await page.locator('#pull-up').boundingBox();
  const px=handle.x+handle.width/2, py=handle.y+handle.height/2;
  await page.mouse.move(px,py);
  await page.mouse.down();
  await page.mouse.move(px,py-150,{steps:8});
  await page.waitForFunction(()=>originalCanvas.getBoundingClientRect().top<originalMapPosition-70);
  assert.ok(await page.locator('#profile').isVisible());
  await page.mouse.up();
  await page.waitForSelector('#details[data-level="1"]');
  await page.click('#pull-up');
  await page.waitForSelector('#details[data-level="2"]');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#details[data-level="0"]');
  const after=await page.evaluate(()=>({
    width:originalCanvas.width,height:originalCanvas.height,resizes:window.mapResizes,
    same:originalCanvas===window.fixtureMap.getCanvas(),created:window.mapCreations
  }));
  assert.deepEqual(after,{...before,same:true,created:1});
  assert.equal(raster.requests.length,afterFirstView);

  await page.close();
  const reopened=await context.newPage();
  await reopened.goto(url);
  await ready(reopened);
  assert.deepEqual(raster.requests.slice(afterFirstView),[],'warm online viewport uses HTTP cache and stored terrain');
  await context.setOffline(true);
  await reopened.waitForFunction(()=>fixtureMap.getLayoutProperty('osm','visibility')==='none');
  await reopened.evaluate(()=>fixtureMap.jumpTo({center:[98.487,18.588],zoom:14}));
  await reopened.waitForFunction(async()=>!!(await fixtureMap.getSource('local-roads').getData()).features.length);
  await context.setOffline(false);
  await reopened.waitForFunction(()=>fixtureMap.getLayoutProperty('osm','visibility')==='visible');
  await reopened.waitForFunction(async()=>!(await fixtureMap.getSource('local-roads').getData()).features.length);
  assert.equal(await reopened.evaluate(()=>window.mapCreations),1);
});


test('Overview shows the recent part of a long trip with a tilted north-up camera',async t=>{
  const {browser,url}=await launch(t);
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
  await page.route(/^https:/,route=>route.abort());
  await page.addInitScript(()=>{
    localStorage.setItem('doi-trip-v1',JSON.stringify({version:1,points:Array.from({length:32},(_,i)=>({
      lat:18.58,lon:98+i*.02,altitude:600+i*10,distance:i*2100,segment:0
    }))}));
    navigator.permissions.query=async()=>({state:'granted'});
    navigator.geolocation.getCurrentPosition=cb=>cb({
      timestamp:Date.now(),coords:{latitude:18.58,longitude:98.62,accuracy:5,speed:12,heading:0}
    });
  });
  await page.goto(url);
  await page.evaluate(()=>{
    const Map=maplibregl.Map;
    maplibregl.Map=class extends Map{
      constructor(options){super(options);window.overviewMap=this;}
    };
  });
  await page.click('#welcome-skip');
  await page.waitForSelector('#record:enabled');
  await page.click('#map-direction');
  await page.click('#map-direction');
  await page.waitForSelector('#map-direction[data-mode="overview"]');
  const camera=await page.evaluate(()=>{
    const map=window.overviewMap;
    const recent=map.project([98.54,18.58]);
    const current=map.project([98.62,18.58]);
    const older=map.project([98,18.58]);
    return {zoom:map.getZoom(),pitch:map.getPitch(),bearing:map.getBearing(),center:map.getCenter().lng,
      visible:recent.x>0&&current.x<map.getCanvas().clientWidth,older:older.x};
  });
  assert.equal(camera.bearing,0);
  assert.ok(camera.zoom>=11.25&&camera.zoom<12.5&&Math.abs(camera.pitch-65)<.01&&camera.visible&&camera.older<0,JSON.stringify(camera));
  assert.ok(camera.center>98.54&&camera.center<98.61);
  await page.click('#map-direction');
  await page.waitForFunction(()=>Math.abs(window.overviewMap.getCenter().lng-98.62)<.00001);
});


test('map retries only failed visible tiles in the background without a retry button',{timeout:30000},async t=>{
  const failed=new Map();
  const recovered=new Set();
  let done;
  const complete=new Promise(resolve=>{done=resolve;});
  const raster={requests:[],png:null,status(path){
    if(failed.has(path)){
      if(failed.get(path)===429)return 429;
      recovered.add(path);
      if(recovered.size===4)done();
      return 200;
    }
    const count=[...failed.keys()].filter(tile=>tile.includes('/osm/')).length;
    const osm=path.includes('/osm/');
    if((osm&&count<4)||(!osm&&![...failed.keys()].some(tile=>tile.includes('/dem/')))){
      const status=osm&&count===3?429:503;
      failed.set(path,status);
      return status;
    }
    return 200;
  }};
  const {browser,url}=await launch(t,raster);
  const page=await browser.newPage({locale:'th-TH',viewport:{width:390,height:844},serviceWorkers:'block'});
  await page.addInitScript(()=>{
    const request=window.fetch.bind(window);
    window.fetch=(input,options)=>request(typeof input==='string' ?
      input.replace('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/',location.origin+'/fixture/dem/')
        .replace('https://tile.openstreetmap.org/',location.origin+'/fixture/osm/') : input,options);
  });
  raster.png=Buffer.from(await page.evaluate(()=>{
    const tile=document.createElement('canvas');
    tile.width=tile.height=256;
    const ctx=tile.getContext('2d');
    ctx.fillStyle='#800000';ctx.fillRect(0,0,256,256);
    return tile.toDataURL().split(',')[1];
  }),'base64');
  await page.goto(url);
  await page.click('#welcome-skip');
  await page.waitForSelector('#map canvas.maplibregl-canvas');
  const canvas=await page.locator('#map canvas.maplibregl-canvas').elementHandle();
  await complete;
  assert.equal(await page.locator('#map-retry').count(),0);
  assert.equal(await canvas.evaluate(el=>el===window.fixtureMap.getCanvas()),true);
  for(const [path,status] of failed){
    assert.equal(raster.requests.filter(request=>request===path).length,status===429?1:2,path);
  }
  assert.equal(await page.evaluate(()=>window.mapCreations),1);
});

test('night map keeps residential and main roads distinct from land and the recorded trail',async t=>{
  const {browser,url}=await launch(t);
  const page=await browser.newPage({locale:'en-US',viewport:{width:390,height:844}});
  await page.route(/^https:/,route=>route.abort());
  await page.addInitScript(()=>localStorage.setItem('doidriver-theme','dark'));
  await page.goto(url);
  await page.click('#welcome-skip');
  await page.waitForSelector('#night-map',{state:'attached'});
  const palette=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.id='night-palette';
    canvas.width=120;
    canvas.height=24;
    canvas.style.cssText='position:fixed;top:20px;left:20px;z-index:100;width:120px;height:24px;filter:url(#night-map)';
    const context=canvas.getContext('2d');
    const colors=['#f2efe9','#add19e','#fcd6a4','#f8f8f8','#ff3b30'];
    colors.forEach((color,index)=>{
      context.fillStyle=color;
      context.fillRect(index*24,0,24,24);
    });
    document.body.append(canvas);
    return colors.length;
  });
  const screenshot=await page.locator('#night-palette').screenshot();
  const pixels=await page.evaluate(async ({data,palette})=>{
    const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/png'}));
    const canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
    const context=canvas.getContext('2d');
    context.drawImage(bitmap,0,0);
    bitmap.close();
    return Array.from({length:palette},(_,i)=>Array.from(context.getImageData(i*24+12,12,1,1).data.slice(0,3)));
  },{data:screenshot.toString('base64'),palette});
  const luminance=rgb=>rgb.reduce((sum,v,i)=>{
    const s=v/255;
    return sum+[.2126,.7152,.0722][i]*(s<=.04045?s/12.92:((s+.055)/1.055)**2.4);
  },0);
  const [land,forest,main,local,trail]=pixels;
  const contrast=(a,b)=>(luminance(a)+.05)/(luminance(b)+.05);
  assert.ok(contrast(local,land)>=2.2,JSON.stringify(pixels));
  assert.ok(contrast(main,forest)>=2.4,JSON.stringify(pixels));
  assert.ok(main[0]>main[1]&&main[1]>main[2]);
  assert.ok(trail[0]>200&&trail[0]>=trail[1]*2);
});
