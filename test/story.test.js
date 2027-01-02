import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {openTrip,tripFile} from '../src/archive/format';
import {BlobReader,ZipReader} from '@zip.js/zip.js/lib/zip-core-native.js';
import {sample} from '../src/media/timeline';
import {storySummary,storyTime} from '../src/media/story';

import {project,palette} from '../src/media/ribbon';
import {descent} from '../src/media/cinema';

test('detect a sustained descent only across continuous elevation samples',()=>{
  const [a,b,c]=[1200,1185,1160].map((altitude,i)=>({altitude,distance:i*125}));
  assert.deepEqual(descent([[a,b,c]]),{point:c,grade:-16});
  assert.equal(descent([[a,b],[c]]),null);
  assert.equal(descent([[a,{...b,altitude:null},c]]),null);
  assert.equal(descent([[a,b,{...c,altitude:1210}]]),null);
});

const start=Date.UTC(2027,0,1,3);
const exportPrefix='DoiDriver_2027-01-01_10-00-00_oi-story';
function recorded(id='doi-story'){
  return {
    trip:{id,startedUTC:start,endedUTC:start+45000,state:'stopped',schemaVersion:1,source:'web'},
    segments:[{id:1,tripId:id,reason:'start'},{id:2,tripId:id,reason:'resume'}],
    fixes:[0,1,2,3,4].map((i)=>({tripId:id,seq:i+1,segmentId:i<3?1:2,
      utcMs:start+[0,5000,10000,40000,45000][i],lat:18.54+i*.0011,lon:98.58+i*.0005,
      accuracyM:4,altitudeM:920+i*30,altitudeRef:'MSL',speedMps:12+i,headingDeg:33}))
  };
}

test('ribbon uses the measured elevation, rotates the footprint and colours speed separately',()=>{
 const {routes,points}=sample(recorded(),0);
 const a=points[0],b=points.at(-1);
 const flat=project(routes,false),raised=project(routes,true),reverse=project(routes,true,{yaw:180,tilt:0});
 assert.equal(flat(b).ground,flat(b).y);
 assert.equal(raised(a).ground,raised(a).y);
 assert.ok(raised(b).ground>raised(b).y);
 assert.ok(raised(b).x>raised(a).x&&reverse(b).x<reverse(a).x);
 const {color,range}=palette(routes,{bySpeed:true});
 assert.equal(range.min,43.2);
 assert.equal(range.max,57.6);
 assert.notEqual(color(a),color(b));
 assert.equal(palette(routes,{color:'#ff0000'}).color(a),'#ff0000');
});

test('Story cut preserves GPS gaps and includes intro, moving time and final hold',()=>{
  const trip=recorded();
  const video={seconds:15,camera:{bearing:0,pitch:54,distance:760},
    cut:{trip,startMs:2500,endMs:42500,speed:1,fps:30}};
  const summary=storySummary(trip,video);
  assert.deepEqual(summary.routes.map(r=>r.length),[3,2]);
  assert.equal(summary.driveMs,10000);
  assert.equal(storyTime(video,0),2500);
  assert.equal(storyTime(video,1),42500);
  assert.equal(storyTime(video,.95),42500);
  assert.equal(sample(trip,22500).point,null);
  assert.equal(storySummary(trip,{...video,cut:{...video.cut,startMs:17000,endMs:20000}}).routes.length,0);
});

test('compact list to trip playback to offline PNG and MP4 Story',async t=>{
  const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:'en-US',viewport:{width:390,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.host!=='localhost')return route.abort();
    return route.fulfill({path:'dist'+(url.pathname==='/'?'/index.html':url.pathname)}).catch(()=>route.abort());
  });
  await page.goto('http://localhost/');
  await page.click('#welcome-skip');
  await page.click('#myTrip');
  await page.getByRole('button',{name:'Import a trip file',exact:true}).click();
  await page.setInputFiles('#archive-file',{name:'trip.json',mimeType:'application/json',
    buffer:Buffer.from(await tripFile(recorded()).bytes())});
  await page.getByRole('button',{name:'Save to library'}).click();
  const overview=page.locator('.trip-hero');
  await overview.waitFor();
  await page.waitForSelector('#chart-empty',{state:'hidden'});
  assert.ok(await page.locator('#chart').evaluate(el=>el.getContext('2d').getImageData(0,0,el.width,el.height).data.some(Boolean)));
  await page.click('#close');
  const input=page.getByRole('searchbox',{name:'Search places or dates'});
  await input.fill('no matching trip');
  await page.getByRole('button',{name:'Clear filters'}).click();
  assert.equal(await input.inputValue(),'');
  const row=page.locator('.trip-row');
  await row.locator('.trip-name button').click();
  const name=page.getByRole('textbox',{name:'Edit trip name'});
  await name.fill('Mountain drive');
  await name.press('Enter');
  await input.fill('Mountain drive');
  await row.locator('.trip-name button').click();
  await name.fill('Doi Inthanon drive');
  await name.press('Enter');
  await row.waitFor({state:'hidden'});
  await input.fill('2027-01-01');
  const totals=page.locator('.trip-list-totals[aria-busy=false]');
  await totals.waitFor();
  const totalValues=await totals.locator('dd').allTextContents();
  assert.match(totalValues[0],/^0\.40 km$/);
  assert.deepEqual(totalValues.slice(1),['90 m','0 m']);
  assert.match(await totals.locator('header').textContent(),/1 trip$/);
  await row.waitFor();
  await row.locator('.trip-hit').click();
  const timeline=overview.getByRole('slider',{name:'Replay',exact:true});
  await timeline.fill('25000');
  await page.waitForSelector('.trip-point-values');
  assert.match(await page.locator('.trip-point-values').textContent(),/gap/i);
  await timeline.fill('5000');
  await page.locator('.trip-point-values').filter({hasText:'47 km/h'}).waitFor();
  const graph=page.locator('#profile .profile-seek');
  assert.ok(Number(await graph.inputValue())>0);
  await graph.fill('1000');
  await page.waitForFunction(()=>document.querySelector('.trip-hero input').valueAsNumber===45000);
  await page.click('#close');
  assert.equal(await input.inputValue(),'2027-01-01');
  await row.locator('.trip-hit').click();
  const data=page.locator('.trip-detail .trip-data');
  await data.locator('summary').click();
  async function saveData(section,filename){
    await section.getByRole('button',{name:'Prepare file'}).click();
    const result=page.waitForEvent('download');
    await section.getByRole('button',{name:'Download',exact:true}).click();
    const downloaded=await result;
    assert.equal(downloaded.suggestedFilename(),filename);
    return new File([await readFile(await downloaded.path())],filename);
  }
  assert.deepEqual(await openTrip(await saveData(data,exportPrefix+'_gps.json')),recorded());
  await data.locator('select').selectOption('zip');
  assert.deepEqual(await openTrip(await saveData(data,exportPrefix+'_trip.zip')),recorded());
  await page.getByRole('button',{name:'Create a Story',exact:true}).click();
  const story=page.locator('.story-editor');
  await story.waitFor();
  await story.getByRole('button',{name:'Create video 2D · 15 s'}).waitFor();
  await story.getByRole('button',{name:'Image',exact:true}).click();
  const photo=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=400;canvas.height=200;
    const c=canvas.getContext('2d');c.fillStyle='#97473f';c.fillRect(0,0,200,200);
    c.fillStyle='#62a1ec';c.fillRect(200,0,200,200);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await story.getByLabel('Choose a background photo').setInputFiles({name:'scenery.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')});
  await story.getByRole('slider',{name:'Photo zoom'}).fill('1.6');
  await page.context().setOffline(true);
  await story.getByRole('button',{name:'3D Ribbon'}).click();
  const routeCanvas=story.locator('canvas');
  await routeCanvas.scrollIntoViewIfNeeded();
  const frame=()=>routeCanvas.evaluate(c=>c.toDataURL());
  const original=await frame();
  const box=await routeCanvas.boundingBox();
  await page.mouse.move(box.x+50,box.y+100);await page.mouse.down();
  await page.mouse.move(box.x+120,box.y+60,{steps:6});await page.mouse.up();
  assert.ok(await frame()!==original);
  await story.getByRole('button',{name:'Reset view'}).click();
  assert.ok(await frame()===original);
  await story.getByLabel('Colour by speed').check();
  assert.ok(await frame()!==original);
  await story.getByLabel('Colour by speed').uncheck();
  await story.getByRole('button',{name:'Classic',exact:true}).click();
  await story.getByRole('button',{name:'Create image'}).click();
  await story.getByText('Ready to share', {exact:false}).waitFor();
  const download=page.waitForEvent('download');
  await story.getByRole('button',{name:'Save to device'}).click();
  const png=await download;
  assert.equal(png.suggestedFilename(),exportPrefix+'_story-photo.png');
  const bytes=await readFile(await png.path());
  assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[1080,1920]);
  const bundle=story.locator('.trip-data');
  await bundle.locator('summary').click();
  assert.equal(await bundle.locator('select').inputValue(),'both');
  const bundled=await saveData(bundle,exportPrefix+'_media-and-gps.zip');
  assert.deepEqual(await openTrip(bundled),recorded());
  const reader=new ZipReader(new BlobReader(bundled));
  try{
    const names=(await reader.getEntries()).map(entry=>entry.filename).sort();
    assert.deepEqual(names,[exportPrefix+'_story-photo.png','manifest.json','trip.json']);
  }finally{await reader.close();}

  await story.getByRole('button',{name:'Video',exact:true}).click();
  await story.getByRole('button',{name:'Create video 2D · 15 s'}).waitFor();
  assert.equal(await story.getByRole('button',{name:'15 s',exact:true}).getAttribute('aria-pressed'),'true');
  await story.getByRole('button',{name:'45 s',exact:true}).click();
  const music=story.getByRole('checkbox',{name:'Music and ambience'});
  assert.ok(await music.isChecked());
  await music.uncheck();
  for(const seconds of [30,60,15]){
    await story.getByRole('button',{name:seconds+' s',exact:true}).click();
    assert.equal(await story.getByRole('button',{name:seconds+' s',exact:true}).getAttribute('aria-pressed'),'true');
  }
  await story.getByRole('button',{name:/Create video 2D/}).click();
  await story.getByRole('button',{name:'Cancel export'}).click();
  await story.getByRole('button',{name:/Create video 2D/}).click();
  await story.getByText('Ready to share',{exact:false}).waitFor({timeout:150000});
  async function checkMovie(seconds){
    const downloadVideo=page.waitForEvent('download');
    await story.getByRole('button',{name:'Save to device'}).click();
    const movie=await downloadVideo;
    const mp4=await readFile(await movie.path());
    assert.equal(movie.suggestedFilename(),exportPrefix+'_story-'+seconds+'s.mp4');
    assert.equal(mp4.subarray(4,8).toString(),'ftyp');
  }
  await checkMovie(15);
  for(const seconds of [30,60]){
    await story.getByRole('button',{name:seconds+' s',exact:true}).click();
    await story.getByRole('button',{name:/Create video 2D/}).click();
    await story.getByText('Ready to share',{exact:false}).waitFor({timeout:150000});
    await checkMovie(seconds);
  }
  assert.deepEqual(errors,[]);
});

test('3D Story reads cached terrain and draws distinct flyover and overview frames',async t=>{
  const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:'en-US',viewport:{width:390,height:844},serviceWorkers:'block'});
  const outbound=[], errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.host!=='localhost'){outbound.push(url.href);return route.abort();}
    return route.fulfill({path:'dist'+(url.pathname==='/'?'/index.html':url.pathname)}).catch(()=>route.abort());
  });
  await page.goto('http://localhost/');
  await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
    const context=canvas.getContext('2d');
    // Terrarium red/green channels encode the relief sampled by the offline renderer.
    for(let x=0;x<256;x++){
      context.fillStyle='rgb(131,'+Math.round(125+95*Math.sin(x/48))+',0)';
      context.fillRect(x,0,1,256);
    }
    const data=await (await new Promise(resolve=>canvas.toBlob(resolve))).arrayBuffer();
    const db=await new Promise((resolve,reject)=>{
      const request=indexedDB.open('doi-terrain-v1',1);
      request.onupgradeneeded=()=>{
        request.result.createObjectStore('tiles');
        request.result.createObjectStore('sizes').createIndex('age','time');
        request.result.createObjectStore('totals');
      };
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    const n=2**14,longitude=98.58,latitude=18.54;
    const centerX=Math.floor((longitude+180)/360*n);
    const centerY=Math.floor((1-Math.asinh(Math.tan(latitude*Math.PI/180))/Math.PI)*n/2);
    await new Promise((resolve,reject)=>{
      const transaction=db.transaction('tiles','readwrite');
      transaction.oncomplete=resolve;
      transaction.onerror=()=>reject(transaction.error);
      for(let x=centerX-2;x<=centerX+2;x++)for(let y=centerY-2;y<=centerY+2;y++)
        transaction.objectStore('tiles').put(data,'14/'+x+'/'+y);
    });
    db.close();
  });
  await page.reload();
  await page.click('#welcome-skip');
  await page.click('#myTrip');
  await page.getByRole('button',{name:'Import a trip file',exact:true}).click();
  await page.setInputFiles('#archive-file',{name:'trip.json',mimeType:'application/json',
    buffer:Buffer.from(await tripFile(recorded()).bytes())});
  await page.getByRole('button',{name:'Save to library'}).click();
  await page.getByRole('button',{name:'Create a Story',exact:true}).click();
  const story=page.locator('.story-editor');
  outbound.length=0;
  await page.context().setOffline(true);
  await story.getByRole('button',{name:'Video',exact:true}).click();
  await story.getByRole('button',{name:'Create video 3D · 15 s',exact:true}).waitFor();
  await story.getByText('Adjust',{exact:true}).click();
  await story.getByLabel('Out (s)',{exact:true}).fill('25');
  await story.getByLabel('Out (s)',{exact:true}).fill('45');
  await story.getByRole('button',{name:'Create video 3D · 15 s',exact:true}).waitFor();
  const preview=story.locator('canvas');
  const read=()=>preview.evaluate(c=>c.toDataURL());
  const wide=await read();
  await story.getByRole('slider',{name:'Scrub preview'}).fill('.21');
  const following=await read();
  await story.getByRole('slider',{name:'Scrub preview'}).fill('1');
  const overview=await read();
  assert.notEqual(following,wide);
  assert.notEqual(overview,following);
  await story.getByRole('button',{name:'Create video 3D · 15 s'}).click();
  await story.getByText('Ready to share',{exact:false}).waitFor({timeout:150000});
  const downloaded=page.waitForEvent('download');
  await story.getByRole('button',{name:'Save to device'}).click();
  assert.equal((await downloaded).suggestedFilename(),exportPrefix+'_story-15s.mp4');
  assert.equal(outbound.length,0);
  assert.deepEqual(errors,[]);
});

test('45 second soundtrack stays inside the exact Story video duration',async t=>{
  const {build}=await import('esbuild');
  const bundle=await build({entryPoints:['src/media/encode.ts'],bundle:true,write:false,globalName:'encoder'});
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.route('**/*',route=>route.request().url()==='http://localhost/'?
    route.fulfill({contentType:'text/html',body:'<html></html>'}):
    route.fulfill({path:'dist/doi-journey.m4a'}));
  await page.goto('http://localhost/');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const result=await page.evaluate(async()=>{
    const width=96,height=160,fps=2;
    const rgba=new Uint8Array(width*height*4);
    async function* frames(){
      for(let i=0;i<45*fps;i++)yield {rgba,timestamp:i*1e6/fps};
    }
    const audio=await (await fetch('/doi-journey.m4a')).blob();
    const file=await encoder.encode(frames(),{kind:'B',alpha:false,width,height,fps},new AbortController().signal,audio);
    const video=document.createElement('video');
    await new Promise((resolve,reject)=>{
      video.onloadedmetadata=resolve;
      video.onerror=()=>reject(Error(video.error.message));
      video.src=URL.createObjectURL(file);
    });
    return {duration:video.duration,bytes:file.size,audio:audio.size};
  });
  assert.ok(result.bytes>result.audio*.95);
  assert.equal(result.duration,45);
});
