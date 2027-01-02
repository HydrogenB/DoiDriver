import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import 'fake-indexeddb/auto';
import {BlobReader,BlobWriter,ZipWriter} from '@zip.js/zip.js';
import {openTrip,pack,tripFile,tripZip} from '../src/archive/format.ts';
import {share,stageShare} from '../src/archive/share.ts';
import {WebRecorder} from '../src/recorder/web.ts';
import {openStore} from '../src/storage/web.ts';
import {saveTrip} from '../src/history/library.ts';

const make = (n=3)=>({
  trip:{id:'test',startedUTC:1000,endedUTC:n*1000,state:'stopped',source:'web',schemaVersion:1},
  segments:[{tripId:'test',id:1,reason:'start'},{tripId:'test',id:2,reason:'resume'}],
  fixes:Array.from({length:n},(_,i)=>({tripId:'test',seq:i+1,segmentId:i?2:1,utcMs:(i+1)*1000,
    lat:10,lon:100+i/100000,accuracyM:1,altitudeM:i,altitudeRef:'MSL'}))
});
test('archive preserves fractional UTC from accepted web fixes and last point finish',async()=>{
  const data=make();
  data.fixes[2].utcMs=data.trip.endedUTC=3000.25;
  assert.deepEqual(await openTrip(tripFile(data)),data);
});
const video = new File(['video'],'C.webm',{type:'video/webm'});
test('archive 37–39 single files, combined, editing ZIP, temporary open, atomic save and collision',async ctx=>{
  const db=await openStore(crypto.randomUUID());
  ctx.after(()=>db.close());
  const recorder=new WebRecorder(db,{});
  const snapshot=make(12001), raw=tripFile(snapshot);
  assert.equal(await pack([video]),video);
  assert.equal(await pack([raw]),raw);
  const both=await pack([video,raw]);
  assert.equal(both.type,'application/zip');
  for (const file of [raw,both,await tripZip(snapshot)]) {
    const result=await openTrip(file);
    assert.equal(result.fixes.length,12001);
    assert.deepEqual(result,snapshot);
  }
  assert.equal((await recorder.list()).length,0);
  await saveTrip(recorder,snapshot);
  await saveTrip(recorder,snapshot);
  assert.equal((await recorder.list()).length,1);
  await assert.rejects(saveTrip(recorder,make()),/archiveCollision/);
  assert.deepEqual((await recorder.readTrip('test')).fixes,snapshot.fixes);
});

async function zip(files,edit=()=>{}) {
  const writer=new ZipWriter(new BlobWriter(),{useWebWorkers:false,dataDescriptor:false});
  const manifest={version:1,files:[]};
  for (const [name,file] of files) {
    await writer.add(name,new BlobReader(file));
    manifest.files.push({name,size:file.size,sha256:createHash('sha256').update(await file.bytes()).digest('hex')});
  }
  edit(manifest);
  await writer.add('manifest.json',new BlobReader(new Blob([JSON.stringify(manifest)])));
  return new File([await writer.close()],'test.zip');
}
test('archive rejects damage, traversal, duplicates, forged size, wrong hash, media alone and insufficient space',async()=>{
  const raw=tripFile(make()), good=await zip([['trip.json',raw],['movie.mp4',video]]);
  assert.deepEqual(await openTrip(good),make());
  await assert.rejects(openTrip(good,10),/archiveSpace/);
  await assert.rejects(openTrip(new File([good.slice(0,-10)],'bad.zip')),/archiveInvalid/);
  await assert.rejects(openTrip(await zip([['C.webm',video]])),/archiveMissing/);
  await assert.rejects(openTrip(await zip([['trip.json',raw]],m=>m.files[0].sha256='0'.repeat(64))),/archiveInvalid/);
  await assert.rejects(openTrip(await zip([['trip.json',raw]],m=>m.files.push(m.files[0]))),/archiveInvalid/);
  for (const name of ['../xx.mp4','trip.json']) {
    const data=Buffer.from(await good.arrayBuffer()).toString('latin1').replaceAll('movie.mp4',name);
    await assert.rejects(openTrip(new File([Buffer.from(data,'latin1')],'bad.zip')),/archiveInvalid/);
  }
  const lie=Buffer.from(await (await zip([['trip.json',raw]],m=>m.files[0].size=1)).arrayBuffer());
  lie.writeUInt32LE(1,22);
  lie.writeUInt32LE(1,lie.indexOf(Buffer.from([80,75,1,2]))+24);
  await assert.rejects(openTrip(new File([lie],'lie.zip'),256),/archiveInvalid|archiveSpace/);
});
test('archive validates units, version, GPS, sequence and segments before display',async()=>{
  const json=await tripFile(make()).text();
  for (const change of [x=>x.version++,x=>x.units.time='s',x=>x.fixes=[],x=>x.fixes[0].lat=91,
    x=>x.fixes[1].seq++,x=>x.segments.pop(),x=>x.fixes[2].utcMs=1]) {
    const data=JSON.parse(json);
    change(data);
    await assert.rejects(openTrip(new File([JSON.stringify(data)],'trip.json')),/archive/);
  }
});
test('archive cancellation never falls back to download, native staging has bounded chunks',async t=>{
  const send=t.mock.method(Object.assign(navigator,{share:async()=>{},canShare:()=>true}),'share',async()=>{throw new DOMException('cancel','AbortError');});
  await share(video);
  assert.equal(send.mock.callCount(),1);
  const calls=[];
  await stageShare(new File([new Uint8Array(1100000)],'C.webm'),async args=>{calls.push(args);});
  const chunks=calls.filter(c=>c.op==='shareChunk').map(c=>Buffer.from(c.data,'base64').length);
  assert.equal(chunks.reduce((a,b)=>a+b),1100000);
  assert.ok(Math.max(...chunks)<=256*1024);
  assert.equal(calls.at(-1).op,'shareOpen');
  const saving=[];
  await stageShare(new File(['image'],'DoiDriver-Story.png',{type:'image/png'}),
    async args=>{saving.push(args);},'shareSave');
  assert.deepEqual(saving.map(args=>args.op),['shareStart','shareChunk','shareSave']);
  assert.equal(saving.at(-1).type,'image/png');
});

test('archive on an empty device previews a dropped ZIP offline, closes, saves explicitly and downloads raw data', async ctx=>{
  const {chromium}=await import('playwright');
  const browser=await chromium.launch();
  ctx.after(()=>browser.close());
  const page=await browser.newPage({locale:'en-US',serviceWorkers:'block',hasTouch:true,viewport:{width:320,height:680}});
  page.setDefaultTimeout(9000);
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if (url.host!=='localhost') return route.abort();
    const path=url.pathname==='/'?'/index.html':url.pathname;
    if (!/^\/[\w/-]+\.\w+$/.test(path)) return route.abort();
    return route.fulfill({path:'dist'+path}).catch(()=>route.abort());
  });
  await page.goto('http://localhost/');
  await page.click('#welcome-skip');
  await page.click('#myTrip');
  await page.waitForSelector('#trips-list[aria-pressed=true]');
  const importButton=page.getByRole('button',{name:'Import a trip file',exact:true});
  await page.locator('.masthead').getByRole('button',{name:'Import a trip file',exact:true}).waitFor();
  assert.equal(await importButton.getAttribute('aria-expanded'),'false');
  await importButton.click();
  assert.equal(await importButton.getAttribute('aria-expanded'),'true');
  await page.waitForSelector('#archive-file:enabled');
  const file=await tripZip(make());
  await page.locator('#archive-file').evaluate((input,bytes)=>{
    const dataTransfer=new DataTransfer();
    dataTransfer.items.add(new File([new Uint8Array(bytes)],'trip.zip'));
    input.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer}));
  },Array.from(await file.bytes()));
  await page.waitForSelector('#archive-preview canvas');
  assert.match(await page.textContent('#archive-preview'),/1970-01-01T00:00:03.000Z/);
  assert.equal(await page.locator('#history').count(),0);
  await page.click('#close');
  await page.click('#myTrip');
  await page.waitForSelector('#archive-preview',{state:'detached'});
  if(!await page.isVisible('#archive-file'))await page.getByRole('button',{name:'Import a trip file',exact:true}).click();
  const interrupted=make();
  Object.assign(interrupted.trip,{state:'interrupted',endedUTC:null});
  await page.setInputFiles('#archive-file',{name:'trip.json',mimeType:'application/json',buffer:Buffer.from(await tripFile(interrupted).bytes())});
  await page.getByRole('button',{name:'Save to library'}).click();
  await page.waitForSelector('#history');
  assert.equal(await page.inputValue('#history'),'test');
  await page.getByRole('button',{name:'Finish at last point'}).click();
  await page.getByRole('button',{name:'Finish at last point'}).waitFor({state:'hidden'});
  await page.click('#close');
  await importButton.click();
  const newer=make();
  Object.assign(newer.trip,{id:'newer',startedUTC:11000,endedUTC:13000});
  for(const segment of newer.segments)segment.tripId='newer';
  for(const fix of newer.fixes){fix.tripId='newer';fix.utcMs+=10000;}
  await page.setInputFiles('#archive-file',{name:'trip.json',mimeType:'application/json',
    buffer:Buffer.from(await tripFile(newer).bytes())});
  await page.getByRole('button',{name:'Save to library'}).click();
  const map=page.locator('.trip-hero-map canvas');
  const previous=page.getByRole('button',{name:'Previous trip'});
  const next=page.getByRole('button',{name:'Next trip'});
  const cdp=await page.context().newCDPSession(page);
  async function swipe(from,to) {
    await map.waitFor();
    const box=await map.boundingBox();
    const y=box.y+box.height/2;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:from,y}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:to,y}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
  assert.equal(await previous.isDisabled(),true);
  await swipe(249,67);
  await page.waitForFunction(()=>document.querySelector('#history')?.value==='test');
  assert.equal(await next.isDisabled(),true);
  await swipe(67,249);
  await page.waitForFunction(()=>document.querySelector('#history')?.value==='newer');
  await next.click();
  await page.waitForFunction(()=>document.querySelector('#history')?.value==='test');
  await page.getByText('Trip options',{exact:true}).click();
  await page.getByRole('button',{name:'Advanced replay and data export'}).click();
  await page.getByRole('button',{name:'Adjust',exact:true}).click();
  await page.getByRole('button',{name:'Prepare file'}).click();
  const download=page.waitForEvent('download');
  await page.locator('#library').getByRole('button',{name:'Download',exact:true}).click();
  const {readFile}=await import('node:fs/promises');
  const raw=await download;
  assert.equal(raw.suggestedFilename(),'DoiDriver_1970-01-01_07-00-01_test_gps.json');
  assert.deepEqual(await openTrip(new File([await readFile(await raw.path())],'trip.json')),make());
  assert.equal(await page.locator('#library input[accept="video/*"]').count(),0);
  await page.context().setOffline(true);
  await page.getByRole('button',{name:/Transparent overlay/}).click();
  await page.getByLabel('Playback rate').selectOption('32');
  await page.getByRole('button',{name:'Render locally'}).click();
  const selector=page.locator('#library select').filter({has:page.locator('option[value="both"]')});
  await page.waitForFunction(()=>document.querySelector('#library select:has(option[value=both]) option[value=video]')?.selected);
  await page.getByRole('button',{name:'Prepare file'}).click();
  const clip=page.waitForEvent('download');
  await page.locator('#library').getByRole('button',{name:'Download',exact:true}).click();
  assert.match((await clip).suggestedFilename(),/\.webm$/);
  await selector.selectOption('both');
  await page.getByRole('button',{name:'Prepare file'}).click();
  const combined=page.waitForEvent('download');
  await page.locator('#library').getByRole('button',{name:'Download',exact:true}).click();
  const archive=await combined;
  assert.deepEqual(await openTrip(new File([await readFile(await archive.path())],archive.suggestedFilename())),make());
  assert.ok(await page.locator('#library').evaluate(el=>el.scrollWidth<=el.clientWidth));
});
