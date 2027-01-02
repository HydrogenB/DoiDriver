import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {build} from 'esbuild';
import {render} from '../src/media/export.ts';
import {summarize} from '../src/history/stats.ts';

const trip={trip:{id:'test',state:'stopped',source:'web'},fixes:Array.from({length:7},(_,i)=>({
  tripId:'test',seq:i+1,segmentId:1,utcMs:i*10000,lat:14,lon:101+i/1000,accuracyM:3,altitudeM:100+i*10,
  altitudeRef:'MSL',speedMps:i*5
}))};
const recipe={trip,mode:'B',startMs:0,endMs:60000,width:480,height:270,speed:6,fps:30,
  camera:{bearing:0,pitch:40,distance:350},language:'en',layers:{speed:{x:.05,y:.1}}};
const month={...recipe,mode:'month',summary:summarize([trip],'1970-01')};
test('reject overlong and single-frame GIFs, empty month and missing terrain before rendering',async()=>{
  const signal=new AbortController().signal;
  for(const speed of [3,3000])await assert.rejects(render({...recipe,speed,format:'gif'},signal),/gifLimit/);
  await assert.rejects(render({...month,summary:summarize([trip],'1970-02')},signal),/noMonthTrips/);
  await assert.rejects(render({...recipe,mode:'A'},signal),/terrainMissing/);
});
test('distance splits at Thai midnight from the accepted movement anchor even during jitter',()=>{
  const data=structuredClone(trip);
  data.fixes=data.fixes.slice(0,3);
  data.fixes[1].lon=data.fixes[0].lon;
  data.fixes.forEach(f=>f.utcMs+=Date.parse('2026-12-31T23:59:50+07:00'));
  const total=summarize([data]).distance;
  assert.ok(total>0);
  for(const m of ['2026-12','2027-01'])assert.equal(summarize([data],m).distance,total/2);
});

async function setup(t){
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.route('http://localhost/',r=>r.fulfill({contentType:'text/html',body:'<body/>'}));
  await page.goto('http://localhost/');
  const code=await build({entryPoints:['src/media/export.ts'],bundle:true,globalName:'media',write:false});
  await page.addScriptTag({content:code.outputFiles[0].text});
  await page.context().setOffline(true);
  return page;
}
function inspect(tool,args,input){
  // Streamed MP4 stores metadata at EOF. Give FFmpeg seekable input.
  const path=join(tmpdir(),crypto.randomUUID());
  writeFileSync(path,input);
  try{return execFileSync(tool,args.map(arg=>arg==='pipe:0'?path:arg));}
  finally{unlinkSync(path);}
}
async function output(page,r){
  const result=await page.evaluate(async r=>{
    if(r.mode==='A')r.terrain=(lat,lon)=>Math.sin(lon*2000)*50;
    const start=performance.now();
    const file=await media.render(r,new AbortController().signal);
    if(!(file instanceof File))throw Error('Expected File');
    const reader=new FileReader();
    const url=await new Promise((resolve,reject)=>{
      reader.onload=()=>resolve(reader.result);
      reader.onerror=reject;
      reader.readAsDataURL(file);
    });
    return {data:url.split(',')[1],type:file.type,ms:Math.round(performance.now()-start)};
  },r);
  const input=Buffer.from(result.data,'base64');
  const {streams,format}=JSON.parse(inspect('ffprobe',['-v','error','-show_streams','-show_format','-of','json','pipe:0'],input));
  assert.equal(streams.length,1);
  const [stream]=streams;
  assert.deepEqual([stream.width,stream.height],[r.width,r.height]);
  return {input,stream,duration:Number(format.duration),...result};
}
test('60s to 10s MP4 and looping GIF, monthly PNG and MP4, no outbound requests',async t=>{
  const page=await setup(t);
  const requests=[];
  page.on('request',r=>requests.push(r.url()));
  for(const format of ['gif','video']){
    const {input,duration,stream}=await output(page,{...recipe,format});
    assert.ok(Math.abs(duration-10)<.01);
    assert.equal(stream.codec_name,format==='gif'?'gif':'h264');
    if(format==='gif')assert.ok(input.includes('NETSCAPE2.0'));
    const hashes=inspect('ffmpeg',['-v','error','-i','pipe:0','-f','framemd5','pipe:1'],input)
      .toString().split('\n').filter(l=>l.startsWith('0,')).map(l=>l.split(',').at(-1));
    assert.equal(hashes.length,300);
    assert.ok(new Set(hashes).size>200);
  }
  assert.equal((await output(page,{...month,format:'png'})).type,'image/png');
  assert.equal((await output(page,month)).type,'video/mp4');
  await page.context().setOffline(false);
  await output(page,{...recipe,endMs:600});
  assert.deepEqual(requests,[]);
});
test('offline A/B/C video dimensions, duration, brand and alpha on light and dark backgrounds',async t=>{
  const page=await setup(t);
  const requests=[];
  page.on('request',r=>requests.push(r.url()));
  for(const width of [1920,3840])for(const mode of ['A','B','C']){
    const height=width*9/16,alpha=mode==='C';
    const {input,stream,type,ms,duration}=await output(page,{...recipe,mode,width,height,endMs:600});
    t.diagnostic([page.context().browser().version(),width,mode,type,input.length,ms+'ms'].join(' '));
    assert.equal(type,alpha?'video/webm':'video/mp4');
    assert.equal(stream.codec_name,alpha?'vp9':'h264');
    assert.ok(Math.abs(duration-.1)<.002);
    const pixels=inspect('ffmpeg',['-v','error',...(alpha?['-c:v','libvpx-vp9']:[]),'-i','pipe:0',
      '-vf','format=rgba,crop=2:ih:iw*35/960:0','-fps_mode','passthrough','-f','rawvideo','pipe:1'],input);
    assert.equal(pixels.length,3*height*8);
    for(let i=0;i<3;i++){
      const offset=y=>8*(i*height+Math.floor(height*y/540));
      const logo=offset(513);
      assert.ok(pixels[logo]>215&&pixels[logo+1]>170&&pixels[logo+2]<155&&pixels[logo+3]>=250);
      const empty=offset(260);
      for(const bg of [0,255]){
        const a=pixels[empty+3]/255;
        assert.equal(a,alpha?0:1);
        if(alpha)assert.equal(a*pixels[empty]+bg*(1-a),bg);
      }
    }
  }
  await page.context().setOffline(false);
  assert.deepEqual(requests,[]);
});
test('42C decoded overlay at 10, 20 and 30 seconds shows 18, 36 and 54 km/h',async t=>{
  const page=await setup(t);
  const {input}=await output(page,{...recipe,mode:'C',width:960,height:540,startMs:10000,endMs:40000,speed:300});
  const pixels=inspect('ffmpeg',['-v','error','-c:v','libvpx-vp9','-i','pipe:0',
    '-vf','crop=172:40:62:90,format=gray','-fps_mode','passthrough','-f','rawvideo','pipe:1'],input);
  const templates=await page.evaluate(()=>[18,36,54].map(speed=>{
    const c=new OffscreenCanvas(172,40).getContext('2d');
    c.fillStyle='white';
    c.font='bold 34px "Noto Sans Thai","Noto Sans",sans-serif';
    c.fillText(speed+' km/h',0,32,172);
    return Array.from(c.getImageData(0,0,172,40).data.filter((_,i)=>i%4===3));
  }));
  assert.equal(pixels.length,3*172*40);
  for(const [i,expected] of templates.entries()){
    const mask=pixels.subarray(i*expected.length,(i+1)*expected.length);
    const errors=templates.map(ref=>ref.reduce((n,v,j)=>n+Number((v>128)!==(mask[j]>140)),0));
    assert.equal(errors.indexOf(Math.min(...errors)),i);
    assert.ok(errors[i]<100,JSON.stringify(errors));
  }
});

test('abort and full storage do not publish partial files, retry preserves source',async t=>{
  const page=await setup(t);
  const outcomes=await page.evaluate(async r=>{
    const before=JSON.stringify(r),results=[];
    const original=HTMLCanvasElement.prototype.getContext;
    for(const fault of ['abort','quota','retry']){
      const controller=new AbortController();
      let count=0;
      HTMLCanvasElement.prototype.getContext=function(...args){
        if(++count===8){
          if(fault==='abort')controller.abort();
          if(fault==='quota')throw new DOMException('full','QuotaExceededError');
        }
        return original.apply(this,args);
      };
      try{results.push((await media.render(r,controller.signal)).type);}
      catch(e){results.push(e.name);}
      finally{HTMLCanvasElement.prototype.getContext=original;}
    }
    const root=await navigator.storage.getDirectory();
    for await(const key of root.keys())results.push(key);
    return [...results,before===JSON.stringify(r)];
  },{...recipe,endMs:6000});
  assert.deepEqual(outcomes,['AbortError','QuotaExceededError','video/mp4',true]);
});

test('390px offline ZIP edit, overlay controls, cancellation and UHD retry with no automatic sharing',async t=>{
  const {tripZip}=await import('../src/archive/format.ts');
  const source={...trip,trip:{...trip.trip,startedUTC:0,endedUTC:60000,schemaVersion:1},
    segments:[{id:1,tripId:'test',reason:'start'}]};
  const zip=await tripZip(source);
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:'en-US',viewport:{width:390,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.host!=='localhost')return route.abort();
    return route.fulfill({path:'dist'+(url.pathname==='/'?'/index.html':url.pathname)}).catch(()=>route.abort());
  });
  await page.goto('http://localhost/');
  await page.click('#welcome-skip');
  await page.click('#myTrip');
  await page.waitForSelector('#trips-list[aria-pressed=true]');
  await page.getByRole('button',{name:'Import a trip file',exact:true}).click();
  await page.waitForSelector('#archive-file:enabled');
  await page.context().setOffline(true);
  const requests=[],downloads=[];
  page.on('request',r=>requests.push(r.url()));
  page.on('download',d=>downloads.push(d.suggestedFilename()));
  await page.setInputFiles('#archive-file',{name:zip.name,mimeType:zip.type,buffer:Buffer.from(await zip.bytes())});
  const replay=page.locator('#replay');
  await replay.getByRole('button',{name:'Adjust',exact:true}).click();
  await replay.getByLabel('Format').selectOption('gif');
  assert.match(await replay.getByRole('alert').textContent(),/15 seconds/);
  const create=replay.getByRole('button',{name:'Render locally'});
  assert.ok(await create.isDisabled());
  await replay.getByLabel('Playback rate').selectOption('6');
  assert.ok(await create.isEnabled());
  await replay.getByRole('button',{name:/Transparent overlay/}).click();
  assert.equal(await replay.getByRole('checkbox').count(),4);
  await replay.getByLabel('Mini map',{exact:true}).uncheck();
  await replay.getByLabel('Speed x').fill('50');
  await create.click();
  await replay.getByRole('button',{name:'Cancel render'}).click();
  await create.waitFor();
  assert.equal(await replay.locator('option[value="both"]').count(),0);
  await replay.getByLabel('Out (s)',{exact:true}).fill('0.6');
  await replay.getByLabel('Resolution').selectOption('3840');
  assert.match(await replay.getByLabel('Resolution').locator('option:checked').textContent(),/2160×3840/);
  await create.click();
  await replay.locator('option[value="both"]').waitFor({state:'attached'});
  const overflow=await replay.evaluate(el=>Array.from(el.querySelectorAll('button,input,select,canvas'))
    .filter(c=>c.getBoundingClientRect().right>el.getBoundingClientRect().right)
    .map(c=>c.outerHTML));
  assert.deepEqual(overflow,[]);
  await page.context().setOffline(false);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.deepEqual(requests,[]);
  assert.deepEqual(downloads,[]);
  await replay.getByLabel('Speed y').fill('45');
  assert.equal(await replay.locator('option[value="both"]').count(),0);
});

test('a working probe cannot hide lost alpha in the rendered file',async t=>{
  const page=await setup(t);
  const error=await page.evaluate(async r=>{
    const original=CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData=function(...args){
      const pixels=original.apply(this,args);
      // Opaque background in the producer only. Probe and decoder remain untouched.
      if(this.canvas.width===r.width)for(let i=3;i<pixels.data.length;i+=4)pixels.data[i]=255;
      return pixels;
    };
    try{await media.render(r,new AbortController().signal);}
    catch(e){return e.message;}
    finally{CanvasRenderingContext2D.prototype.getImageData=original;}
  },{...recipe,mode:'C',width:1920,height:1080,endMs:600});
  assert.equal(error,'mediaDecode');
});

test('late GIF quota and incomplete animation never publish a partial file and allow retry',async t=>{
  const page=await setup(t);
  const result=await page.evaluate(async r=>{
    const render=()=>media.render(r,new AbortController().signal);
    const baseline=await render();
    const original=window.File;
    const read=CanvasRenderingContext2D.prototype.getImageData;
    let painted=0;
    const errors=[];
    CanvasRenderingContext2D.prototype.getImageData=function(...args){
      if(this.canvas.width===r.width)painted++;
      return read.apply(this,args);
    };
    try{
      // All frame bodies fit, but even the one-byte trailer must fit too.
      navigator.storage.estimate=async()=>({usage:2048,quota:2048+baseline.size-1});
      try{await render();}catch(e){errors.push(e.name);}
      const atFailure=painted;
      delete navigator.storage.estimate;
      window.File=class extends original{
        constructor(parts,name,opts){
          const blob=new Blob(parts);
          super([blob.slice(0,-120),new Uint8Array([59])],name,opts);
        }
      };
      try{await render();}catch(e){errors.push(e.message);}
      window.File=class extends original{
        constructor(parts,name,opts){
          // Replace the last image block without changing any length, terminator or trailer.
          const damaged=parts.slice();
          damaged[parts.length-2]=new Blob([new Uint8Array(parts.at(-2).size)]);
          super(damaged,name,opts);
        }
      };
      try{await render();}catch(e){errors.push(e.message);}
      window.File=original;
      const retry=await render();
      return {errors,atFailure,recovered:retry.size===baseline.size};
    }finally{
      delete navigator.storage.estimate;
      window.File=original;
      CanvasRenderingContext2D.prototype.getImageData=read;
    }
  },{...recipe,width:160,height:90,format:'gif',endMs:12000});
  assert.deepEqual(result,{errors:['QuotaExceededError','mediaDecode','mediaDecode'],atFailure:60,recovered:true});
});
