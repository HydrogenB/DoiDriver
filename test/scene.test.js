import assert from 'node:assert/strict';
import test from 'node:test';
import {sample,frameTime,frameCount,duration} from '../src/media/timeline.ts';
import {captureLive,terrainHeight,project} from '../src/media/scene.ts';

const trip={trip:{state:'recording'},segments:[],fixes:[0,1,2,3,4].map(i=>({
  tripId:'test',seq:i,segmentId:i<3?1:2,utcMs:500+i*10000,lat:14,lon:101+i/1000,
  accuracyM:3,altitudeM:100+i*10,altitudeRef:'MSL',speedMps:i*5
}))};
const cut={trip,startMs:10000,endMs:30000,fps:30,speed:1};
test('half-open frame clock, speed, invalid ranges',()=>{
  assert.equal(duration(trip),40000);
  assert.equal(frameCount(cut),600);
  assert.equal(frameTime(cut,0),10000);
  assert.equal(frameTime(cut,300),20000);
  assert.ok(frameTime(cut,599)<30000);
  assert.throws(()=>frameTime(cut,600));
  assert.equal(frameCount({...cut,speed:2}),300);
  for(const edit of [{startMs:30001},{endMs:10000},{startMs:-1},{endMs:41000},{speed:0},{fps:NaN}])
    assert.throws(()=>frameCount({...cut,...edit}));
});
test('seeking uses recorder metrics, chart and car share a clock and never bridge gaps',()=>{
  const before=structuredClone(trip);
  for(const ms of [40000,0,20000,15000]){
    const s=sample(trip,ms);
    assert.equal(s.point.altitude,100+ms/1000);
    assert.equal(s.point.kmh,ms/10000*18);
    assert.equal(s.point.ms,ms);
    assert.ok(Math.abs(s.point.lon-(101+ms/1e7))<1e-8);
    assert.deepEqual(s.routes.map(r=>r.length),[3,2]);
  }
  assert.equal(sample(trip,25000).point,null);
  assert.deepEqual(trip,before);
});
test('freeze live route and values at press without menus',()=>{
  const input={route:[{lat:14,lon:100,segment:1}],car:{lat:14,lon:100},altitude:800,speed:'52',grade:5,heading:0,menuVisible:true};
  const shot=captureLive(input);
  input.car.lat=15;input.route.push(input.car);input.speed='70';
  assert.equal(shot.car.lat,14);
  assert.equal(shot.routes[0].length,1);
  assert.equal(shot.speed,'52');
  assert.ok(!('menuVisible' in shot));
});
test('Terrarium RGB heights, bearing, pitch, distance and relief affect projection',()=>{
  assert.equal(terrainHeight(129,0,128),256.5);
  const camera={bearing:0,pitch:45,distance:500};
  const p=project(camera,10,30,0);
  for(const patch of [{bearing:90},{pitch:70},{distance:250}])
    assert.notDeepEqual(p,project({...camera,...patch},10,30,0));
  assert.notDeepEqual(p,project(camera,10,30,50));
});

test('mobile offline imported replay, range rejection, terrain fallback and live PNG download',async ctx=>{
  const {chromium}=await import('playwright');
  const {tripFile}=await import('../src/archive/format.ts');
  const browser=await chromium.launch();
  ctx.after(()=>browser.close());
  const page=await browser.newPage({locale:'en-US',serviceWorkers:'block',viewport:{width:320,height:700},hasTouch:true});
  page.setDefaultTimeout(8000);
  const requests=[];
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.host!=='localhost'){requests.push(url.host);return route.abort();}
    return route.fulfill({path:'dist'+(url.pathname==='/'?'/index.html':url.pathname)}).catch(()=>route.abort());
  });
  await page.addInitScript(()=>{
    navigator.geolocation.watchPosition=cb=>{
      window.fix=(latitude,speed)=>cb({timestamp:Date.now(),coords:{latitude,longitude:100,accuracy:3,speed,heading:45,altitude:900}});
      return 1;
    };
  });
  await page.goto('http://localhost/');
  await page.click('#welcome-skip');
  await page.click('#myTrip');
  await page.waitForSelector('#trips-list[aria-pressed=true]');
  await page.getByRole('button',{name:'Import a trip file',exact:true}).click();
  await page.waitForSelector('#archive-file:enabled');
  const data={trip:{id:'test',state:'stopped',startedUTC:500,endedUTC:40500,source:'web',schemaVersion:1},
    segments:[{tripId:'test',id:1,reason:'start'},{tripId:'test',id:2,reason:'resume'}],
    fixes:trip.fixes.map((f,i)=>({...f,seq:i+1}))};
  requests.length=0;
  await page.setInputFiles('#archive-file',{name:'trip.json',mimeType:'application/json',buffer:Buffer.from(await tripFile(data).bytes())});
  const replay=page.locator('#replay');
  const frameSize=()=>replay.locator('canvas').first().evaluate(c=>[c.width,c.height]);
  assert.deepEqual(await frameSize(),[540,960]);
  await replay.getByRole('button',{name:'Landscape 16:9'}).click();
  assert.deepEqual(await frameSize(),[960,540]);
  await replay.getByRole('button',{name:'Portrait 9:16'}).click();
  assert.deepEqual(await frameSize(),[540,960]);
  assert.equal(await replay.getByRole('button',{name:'30 s',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await page.isVisible('#custom-cut'),false);
  await replay.getByRole('button',{name:'15 s',exact:true}).click();
  assert.match(await replay.locator('output').first().textContent(),/00:15/);
  const timeline=replay.getByRole('slider',{name:'Replay',exact:true});
  await timeline.scrollIntoViewIfNeeded();
  const rail=await replay.locator('.timeline-track').boundingBox();
  const sliderBox=await timeline.boundingBox();
  const x=fraction=>Math.round(rail.x+rail.width*fraction);
  const y=Math.round(sliderBox.y+sliderBox.height/2);
  const at=async fraction=>{
    const expected=Math.round(fraction*40000);
    await page.waitForFunction(({expected})=>
      Math.abs(document.querySelector('#replay input[type=range]').valueAsNumber-expected)<220,{expected});
  };
  await page.mouse.click(x(.25),y);
  await at(.25);
  const selected=await replay.locator('canvas').first().evaluate(canvas=>canvas.toDataURL());

  await replay.getByRole('button',{name:'Play',exact:true}).click();
  await replay.getByRole('button',{name:'Pause',exact:true}).waitFor();
  await timeline.scrollIntoViewIfNeeded();
  const touch=await page.context().newCDPSession(page);
  const finger=(type,fraction)=>touch.send('Input.dispatchTouchEvent',{
    type,touchPoints:fraction===undefined?[]:[{x:x(fraction),y}]
  });
  await finger('touchStart',.25);
  await finger('touchMove',.76);
  await at(.76);
  assert.notEqual(await replay.locator('canvas').first().evaluate(canvas=>canvas.toDataURL()),selected);
  await finger('touchMove',.40);
  await at(.40);
  await finger('touchEnd');
  await at(.40);
  assert.equal(await replay.getByRole('button',{name:'Play',exact:true}).isVisible(),true);
  await finger('touchStart',.60);
  await finger('touchEnd');
  await at(.60);
  await timeline.press('End');
  assert.equal(await timeline.inputValue(),'40000');
  await timeline.press('Home');
  assert.equal(await timeline.inputValue(),'0');

  await replay.getByRole('button',{name:'Adjust',exact:true}).click();
  await replay.getByLabel('Playback rate').selectOption('32');
  const painted=await replay.getByRole('slider',{name:'Replay',exact:true}).evaluate(async slider=>{
    const ctx=document.querySelector('#replay canvas').getContext('2d');
    const values=[];
    const original=ctx.fillText;
    ctx.fillText=function(value,...args){values.push(value);original.call(this,value,...args);};
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,'1000');
    slider.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(resolve=>requestAnimationFrame(resolve));
    ctx.fillText=original;
    return values;
  });
  const shown=(await replay.locator('output').first().textContent()).trim().split(' · ')[0];
  assert.equal(shown,'1.00 s');
  const expected=sample(data,parseFloat(shown)*1000).point;
  assert.deepEqual(painted.filter(v=>/ (s|km\/h|m)$/.test(v)),[shown,Math.round(expected.kmh)+' km/h',expected.altitude+' m']);
  await replay.getByLabel('Playback rate').selectOption('1');
  await replay.getByLabel('In (s)',{exact:true}).fill('10');
  await replay.getByLabel('Out (s)',{exact:true}).fill('5');
  await replay.getByRole('alert').waitFor();
  await replay.getByLabel('Out (s)',{exact:true}).fill('30');
  // Begin just before the out point. Frame 599 is in a gap, while 30 s has a fix.
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  await replay.getByRole('slider',{name:'Replay',exact:true}).fill('29800');
  await replay.getByRole('button',{name:'Play',exact:true}).click();
  await replay.getByRole('button',{name:'Play',exact:true}).waitFor();
  const {build}=await import('esbuild');
  const bundle=await build({bundle:true,write:false,stdin:{resolveDir:process.cwd(),contents:`
    import {draw} from './src/media/scene';
    import {frameCount,frameTime,sample} from './src/media/timeline';
    window.finalFrame=recipe=>draw(sample(recipe.trip,frameTime(recipe,frameCount(recipe)-1)),recipe);`}});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const matches=await replay.locator('canvas').first().evaluate((canvas,recipe)=>{
    const final=window.finalFrame(recipe);
    const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    return pixels.every((v,i)=>v===final.rgba[i]);
  },{...cut,trip:data,mode:'B',width:540,height:960,language:'en'});
  assert.equal(matches,true,'natural completion must display the final exported frame');
  assert.match(await replay.locator('output').first().textContent(),/29[.]97 s/);
  await replay.getByRole('button',{name:'Play',exact:true}).click();
  await page.waitForFunction(()=>{
    const ms=Number(document.querySelector('#replay input[type=range]').value);
    return ms>10100&&ms<15000;
  });
  await replay.getByRole('button',{name:'Pause',exact:true}).click();
  await replay.getByRole('button',{name:'3D terrain'}).click();
  await replay.getByRole('alert').waitFor();
  await replay.getByRole('alert').getByRole('button',{name:'Use flat route'}).click();
  await replay.locator('canvas').first().waitFor();
  assert.deepEqual(requests,[]);
  await page.getByRole('button',{name:'Save to library',exact:true}).click();
  await page.waitForSelector('#history option[value=test]',{state:'attached'});
  await timeline.fill('12345');
  assert.equal(await timeline.inputValue(),'12345');
  await page.click('#close');
  await page.click('#record');
  await page.waitForFunction(()=>window.fix!==undefined);
  await page.evaluate(()=>window.fix(14,10));
  await page.waitForFunction(()=>document.querySelector('#speed').textContent==='36');
  await page.click('#more');
  if(!await page.isVisible('#language'))await page.click('#settings');
  await page.selectOption('#language','en');
  assert.equal(await page.locator('#library,#history,#archive-file').count(),0);
  assert.equal(await page.isVisible('#reset'),false);
  await page.click('#myTrip');
  await page.selectOption('#recording-replay','test');
  await replay.getByRole('button',{name:'Adjust',exact:true}).click();
  await replay.getByRole('slider',{name:'Replay',exact:true}).fill('15000');
  assert.match(await replay.locator('output').first().textContent(),/15\.00 s/);
  assert.equal(await page.textContent('#speed'),'36');
  await page.click('#close');
  assert.equal(await page.locator('#capture').count(),0);
  await page.click('#pull-up');
  await page.click('#pull-up');
  await page.click('#capture');
  const frozen=await page.locator('#photo-preview canvas').evaluate(c=>c.toDataURL().split(',')[1]);
  await page.evaluate(()=>window.fix(14.0002,20));
  await page.waitForFunction(()=>document.querySelector('#speed').textContent==='72');
  const download=page.waitForEvent('download');
  await page.click('#photo-preview .primary');
  const {readFile}=await import('node:fs/promises');
  const png=await readFile(await (await download).path());
  assert.equal(png.subarray(1,4).toString(),'PNG');
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1920,1080]);
  assert.equal(png.toString('base64')===frozen,true);
  await page.click('#photo-preview .secondary');
  assert.equal(await page.isEnabled('#record'),true);
  assert.match(await page.textContent('#record'),/Stop|หยุด/);
  await page.waitForFunction(()=>new Promise(resolve=>{
    const open=indexedDB.open('doidriver');
    open.onsuccess=()=>{
      const db=open.result;
      const query=db.transaction('fixes').objectStore('fixes').getAll();
      query.onsuccess=()=>{
        db.close();
        const live=query.result.filter(row=>row.tripId!=='test');
        resolve(live.length===2&&live[0].tripId===live[1].tripId&&live[1].seq===2&&live[1].speedMps===20);
      };
    };
  }));
  await page.click('#record');
});

test('cached Terrarium mesh renders identical preview and export pixels without tile requests',async ctx=>{
  const {chromium}=await import('playwright');
  const {build}=await import('esbuild');
  const browser=await chromium.launch();
  ctx.after(()=>browser.close());
  const page=await browser.newPage();
  await page.route('**/*',route=>route.fulfill({body:'<body></body>',contentType:'text/html'}));
  await page.goto('http://localhost/');
  const bundle=await build({bundle:true,write:false,stdin:{resolveDir:process.cwd(),contents:`
    import {storeTerrain,coverage} from './src/map/cache';
    import {loadTerrain} from './src/media/terrain';
    import {draw,paintScene} from './src/media/scene';
    import {sample,frameTime} from './src/media/timeline';
    window.scene={storeTerrain,coverage,loadTerrain,draw,paintScene,sample,frameTime};`}});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const requests=[];
  page.on('request',req=>requests.push(req.url()));
  const result=await page.evaluate(async cut=>{
    const {storeTerrain,coverage,loadTerrain,draw,paintScene,sample,frameTime}=window.scene;
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=256;
    const c=canvas.getContext('2d',{willReadFrequently:true});
    for(let i=0;i<256;i++){c.fillStyle='rgb(128,'+i+',0)';c.fillRect(i,0,1,256);}
    const tile=await (await new Promise(resolve=>canvas.toBlob(resolve))).arrayBuffer();
    for(const {z,x,y} of coverage({west:100.98,east:101.02,south:13.98,north:14.02,zoom:14}).missing)
      await storeTerrain(z,x,y,tile);
    const camera={bearing:23,pitch:40,distance:300};
    const terrain=await loadTerrain(cut,camera,new AbortController().signal);
    const r={...cut,mode:'A',width:480,height:270,language:'en',camera,terrain};
    canvas.width=480;canvas.height=270;
    return [0,450,899].map(i=>{
      const state=sample(cut.trip,frameTime(cut,i));
      paintScene(c,state,r);
      const pixels=c.getImageData(0,0,480,270).data;
      const frame=draw(state,r);
      return [pixels.every((v,k)=>v===frame.rgba[k]),frame.timestamp];
    });
  },{...cut,endMs:40000});
  assert.deepEqual(requests,[]);
  assert.deepEqual(result,[0,450,899].map(i=>[true,Math.round(i*1e6/30)]));
});
