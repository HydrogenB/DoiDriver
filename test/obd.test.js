import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {chromium} from 'playwright';
import {at,decode,discover,insights,fuelStats,economy,readMazdaAtf,pollPlan} from '../src/obd/protocol.ts';
import {addSignal,loadPattern,signalTrend} from '../src/obd/signals.ts';
import {saveTrip} from '../src/history/library.ts';
import {append,enrich,csv} from '../src/obd/store.ts';
import {openTrip,tripFile,tripZip} from '../src/archive/format.ts';

test('fuel totals use sampled periods and optional tank and price',()=>{
 const rows=[0,5000,11000,16000].map(utcMs=>({utcMs,key:'fuelRate',value:36}));
 const {litres,coverage}=insights(rows);
 assert.equal(coverage,10000);
 assert.equal(litres,.1);
 assert.deepEqual(fuelStats(litres,25,35,44),{cost:3.5,left:11});
 assert.deepEqual(fuelStats(null,0,35,44),{cost:null,left:0});
 assert.deepEqual(fuelStats(0,101,35,44),{cost:0,left:null});
 assert.deepEqual(fuelStats(litres,50,-1,0),{cost:null,left:null});
 const clipped=insights([
  {key:'fuelRate',utcMs:1000,value:0},{key:'fuelRate',utcMs:5000,value:36},
  {key:'fuelRate',utcMs:11000,value:90},{key:'coolant',utcMs:3000,value:85},
  {key:'coolant',utcMs:4000,value:95}
 ],[2000,4000]);
 assert.equal(clipped.coverage,2000);
 assert.equal(clipped.litres,.01);
 assert.equal(clipped.peaks.coolant.value,85);
});

test('range and cost use matched speed and fuel intervals, with a separate user estimate',()=>{
 const point=(utcMs,speed,rate)=>[
  ...(speed==null?[]:[{utcMs,key:'speed',value:speed}]),{utcMs,key:'fuelRate',value:rate}];
 const rows=Array.from({length:31},(_,i)=>point(i*2000,72,6)).flat();
 const full=insights(rows);
 const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8);
 close(full.pairedKm,1.2);
 close(full.pairedLitres,.1);
 const stats=economy(full,50,36,40,17);
 assert.equal(stats.measured,true);
 close(stats.kmPerLitre,12);
 close(stats.perKm,3);
 assert.equal(stats.left,20);
 assert.equal(stats.range,240);
 const drop=insights([...rows,...point(62000,null,12),...point(64000,0,12),...point(80000,72,6)]);
 close(drop.pairedKm,1.2);close(drop.pairedLitres,.1);
 const idle=insights([...rows,...point(62000,0,6),...point(64000,0,6)]);
 assert.ok(economy(idle,50,36,40,17).kmPerLitre<stats.kmPerLitre);
 const start=insights(rows.slice(0,8));
 assert.deepEqual(economy(start,50,36,40,15),{left:20,kmPerLitre:15,perKm:2.4,range:300,measured:false});
 assert.equal(economy(start,50,0,40,0).range,null);
 assert.equal(economy(full,undefined,36,40,0).range,null);
 assert.equal(economy(full,0,0,40,0).range,0);
 assert.equal(economy(full,50,0,40,0).perKm,null);
 const coasting=insights(rows.map(row=>row.key==='fuelRate'?{...row,value:0}:row));
 assert.equal(economy(coasting,50,36,40,0).kmPerLitre,null);
});

test('live interpretation separates brief spikes, sustained load and sampled drift',()=>{
 const rows=(key,values,start=0,step=4000)=>values.map((value,i)=>({key,value,utcMs:start+i*step}));
 const brief=rows('load',[30,29,99],0,2000);
 const sustained=rows('load',[30,89,97,90,92]);
 assert.deepEqual(loadPattern(brief,4000),{high:true,seconds:0,sustained:false});
 assert.deepEqual(loadPattern(sustained,16000),{high:true,seconds:12,sustained:true});
 assert.deepEqual(loadPattern(sustained,21000),{high:false,seconds:0,sustained:false});
 const gap=[...sustained,...rows('load',[92,90],24000,4000)];
 assert.deepEqual(loadPattern(gap,28000),{high:true,seconds:4,sustained:false});
 assert.equal(signalTrend(rows('coolant',[92,92,93,92,92,92]),20000,3,2).kind,'steady');
 assert.equal(signalTrend(rows('coolant',[92,92,98,92,93,92]),20000,3,2).kind,'variable');
 const warming=rows('coolant',[89,90,91,93,94,95,96,97]);
 assert.equal(signalTrend(warming,28000,3,2).kind,'rising');
 assert.equal(signalTrend([...warming,...rows('coolant',[100,102],36000)],40000,3,2).kind,'collecting');
 assert.equal(signalTrend(rows('voltage',[14.2,14.1,14,13.9,13.5,13.4,13.3]),24000,.4,.25).kind,'falling');
 const history=rows('load',[20,40,80],0,30005).reduce(addSignal,{});
 assert.deepEqual(history.load.map(r=>r.value),[40,80]);
});

test('ELM supported pages, multiple ECU replies and standard sensors',async()=>{
 const requests=[];
 const p=await discover(async cmd=>{
  requests.push(cmd);
  return ({'0100':'SEARCHING...\r41 00 18 18 00 01\r410000010000','0120':'412000020001','0140':'414040000004'})[cmd]??'OK';
 });
 assert.deepEqual(p,['rpm','load','coolant','speed','fuelRate','fuel','voltage','maf']);
 assert.deepEqual(requests,['ATZ','ATE0','ATL0','ATH1','ATAT1','ATSP0','0100','0120','0140']);
 assert.equal(decode('rpm','010C\r41 0C 1A F8\r>'),1726);
 assert.equal(decode('rpm','410C1A'),null);
 assert.equal(decode('ambient','414628'),0);
 assert.equal(decode('baro','413355'),85);
 assert.equal(decode('advance','410E70'),-8);
 assert.equal(decode('fuelPressure','410A80'),384);
 assert.equal(decode('runtime','411F0F90'),3984);
 assert.equal(decode('catalyst','413C1770'),560);
 assert.equal(decode('shortTrim','410680'),0);
 assert.equal(decode('longTrim','410740'),-50);
 assert.equal(decode('speed','NO DATA'),null);
 assert.equal(decode('coolant','41057B'),83);
 assert.equal(decode('voltage','41423714'),14.1);

 await assert.rejects(discover(async()=> 'NO DATA'),/noECU/);
});

test('CAN and legacy headers, partial responses and changing ECU order',async()=>{
 const replies={'0100':'SEARCHING...\r7E9 06 41 00 00 08 00 00\r7E8 06 41 00 18 10 00 01 00',
  '0120':'18 DA F1 10 06 41 20 00 02 00 01','0140':'7E8:06414040000004'};
 assert.deepEqual(await discover(async cmd=>replies[cmd]??'OK'),['rpm','load','coolant','speed','fuelRate','fuel','voltage']);
 for(const response of ['7E8 04 41 0C 1A F8 00 00 00','7E8 8 04 41 0C 1A F8 FF FF FF',
   '18DAF11004410C1AF8','48 6B 10 41 0C 1A F8 22','84 F1 10 41 0C 1A F8','04 41 0C 1A F8']){
  assert.equal(decode('rpm',response),1726,response);
 }
 for(const response of ['7E8 03 41 0C 1A F8','7E8 04 41 0C 1A','7E8 03 7F 01 78','7E8 10 07 41 0C 1A F8',
   '41 0C 1A F8\r41 0C 1B F8','010C\rCAN ERROR','7E8 04 41 0D 1A F8']){
  assert.equal(decode('rpm',response),null,response);
 }
 const reader=pollPlan(['rpm','speed']);
 const engine='7E8 04 41 0C 1A F8',other='7E9 04 41 0C 10 00';
 assert.equal(reader.read('rpm',other+'\r'+engine,0),1726);
 assert.equal(reader.read('rpm',engine+'\r'+other,1),1726);
 assert.equal(reader.read('rpm',other,2),null);
 assert.equal(reader.read('rpm',engine,3),1726);
 assert.equal(reader.read('speed','7E9 03 41 0D 00',4),0);
});

test('broken capability maps retry without headers, then verify real Mode 01 values',async()=>{
 const sent=[];
 const found=await discover(async cmd=>{
  sent.push(cmd);
  return ({'0100':'NO DATA','010C':'410C0000','0105':'41057B','012F':'412F80','015C':'415C8B'})[cmd]??'?';
 });
 assert.deepEqual(found,['rpm','coolant','fuel','oil']);
 assert.deepEqual(sent.slice(6,9),['0100','ATH0','0100']);
 assert.equal(sent.includes('221E1C'),false);
 const ids=await discover(async cmd=>({'0100':'410000100001','0120':'NO DATA','0142':'41423714'})[cmd]??'?');
 assert.deepEqual(ids,['rpm','voltage']);
});

test('unsupported probes stay out of the dashboard and missing sensors back off independently',()=>{
 const plan=pollPlan(['rpm','coolant','speed','fuelRate']);
 let now=0;
 const queries=[];
 for(let i=0;i<14;i++){
  const list=plan.cycle(now);
  assert.ok(list.indexOf('speed')<list.indexOf('fuelRate'));
  for(const k of list){
   queries.push(k);
   plan.read(k,({rpm:'410C1234',speed:'410D12',fuelRate:'415E0022',oil:'415C8B'})[k]??'NO DATA',now);
  }
  now+=100;
 }
 assert.ok(plan.active.includes('oil'));
 assert.equal(plan.active.includes('voltage'),false);
 assert.equal(queries.filter(k=>k==='voltage').length,1);
 assert.equal(queries.filter(k=>k==='rpm').length,14);
 assert.ok(queries.filter(k=>k==='coolant').length<5);
 assert.equal(queries.includes('atf'),false);
});

test('Mazda ATF requires a matching TCM response and restores standard polling',async()=>{
 const sent=[];
 const replies={ATDPN:'A6\r','221E1C':'7E9 05 62 1E 1C 05 30 00 00\r'};
 const send=async cmd=>{sent.push(cmd);return replies[cmd]??'OK\r';};
 assert.equal(await readMazdaAtf(send),83);
 assert.deepEqual(sent,['ATDPN','ATH1','ATSH7E1','221E1C','ATSH7DF','ATH0']);
 assert.equal(decode('atf','7E905621E1CFF60'),-10);
 assert.equal(decode('oil','415C8B'),99);
 for(const response of ['NO DATA','7E805621E1C0530','7E905621E1D0530','7E905621E1C05','7E905621E1C7FFF','7E9037F2231']){
  replies['221E1C']=response;
  assert.equal(await readMazdaAtf(send),null);
  assert.deepEqual(sent.slice(-2),['ATSH7DF','ATH0']);
 }
 replies.ATSH7DF='?';
 await assert.rejects(readMazdaAtf(send),/unsupported/);
 sent.length=0;replies.ATDPN='A7';
 assert.equal(await readMazdaAtf(send),null);
 assert.deepEqual(sent,['ATDPN']);
});

test('local samples, freshness, gap-aware fuel and archive roundtrip',async()=>{
 const trip={trip:{id:'obda',schemaVersion:1,state:'stopped',source:'android',startedUTC:1000,endedUTC:9000},
  segments:[{id:1,reason:'start',tripId:'obda'}],
  fixes:[{tripId:'obda',seq:1,segmentId:1,accuracyM:3,lat:18,lon:99,utcMs:1000,altitudeRef:'unknown'}]};
 const rows=[1000,2000,9000].map(utcMs=>({utcMs,key:'fuelRate',value:3.6}));
 assert.equal(insights(rows).litres,.001);
 assert.equal(at(rows,8000).fuelRate,undefined);
 assert.equal(at(rows,9000).fuelRate,3.6);
 await append('obda',rows);
 const data=await enrich(trip);
 assert.deepEqual(data.obd,rows);
 assert.match(await csv(rows).text(),/1000,fuelRate,3.6,L\/h/);
 for(const file of [tripFile(data),await tripZip(data)])assert.deepEqual((await openTrip(file,1e6)).obd,rows);
 assert.throws(()=>tripFile({...data,obd:[{...rows[0],key:'invalid'}]}));
 await append('obda',[],true);
 assert.equal((await enrich(trip)).obd,undefined);
 const existing={insertTrip:async()=>false,readTrip:async()=>trip};
 await saveTrip(existing,data);
 assert.deepEqual((await enrich(trip)).obd,rows);
 await saveTrip(existing,data);
 assert.equal((await enrich(trip)).obd.length,3);
 await assert.rejects(saveTrip(existing,{...data,obd:rows.slice(0,2)}),/archiveCollision/);
});

test('web serial adapter: fragmented replies, recording, disconnect and GPS continuity',async t=>{
 const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
 t.after(()=>browser.close());
 const page=await browser.newPage({locale:'en-US',viewport:{width:360,height:780},serviceWorkers:'block'});
 page.setDefaultTimeout(8000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
  const url=new URL(r.request().url());
  return url.host==='localhost'?r.fulfill({path:'dist'+(url.pathname==='/'?'/index.html':url.pathname)}).catch(()=>r.abort()):r.abort();
 });
 await page.addInitScript(()=>{
  navigator.geolocation.watchPosition=cb=>{
   window.fix=()=>cb({timestamp:Date.now(),coords:{latitude:40,longitude:-74,accuracy:4,speed:10,heading:45,altitude:100}});
   return 1;
  };
  Object.defineProperty(navigator,'serial',{value:{requestPort:async()=>{
   let input;
   return {open:async()=>{},close:async()=>{},
    readable:new ReadableStream({start(c){input=c;}}),
    writable:new WritableStream({write(bytes){
     const cmd=new TextDecoder().decode(bytes).trim();
     if(!/^(AT(Z|E0|L0|H0|H1|AT1|SP0)|01[0-9A-F]{2})$/.test(cmd))throw Error('Unexpected command');
     const s=cmd==='0104'&&window.dropLoad?'NO DATA':cmd==='010D'?'410D00':({'0100':'410018180001','0120':'412000020001','0140':'414000000004','012F':'412F80','015E':'415E02D0','010C':'410C1AF8','0104':'410480','0105':'41057B','010D':'410D2A'})[cmd]??'OK';
     for(const part of [s.slice(0,2),s.slice(2)+'\r>'])input.enqueue(new TextEncoder().encode(part));
    }})};
  }}});
 });
 await page.goto('http://localhost/');
 await page.click('#welcome-skip');
 await page.click('#obd');
 await page.getByRole('button',{name:'Connect adapter'}).click();
 await page.getByText(/Web Serial/).click();
 await page.locator('[data-metric=rpm] strong').filter({hasText:/^1,726 rpm$/}).waitFor();
 await page.locator('.telemetry-card[data-metric=load] .telemetry-chart').waitFor();
 await page.locator('.telemetry-card[data-metric=coolant]').waitFor();
 await page.locator('[data-group=advanced] header button').click();
 await page.locator('.obd-rest dd').filter({hasText:/^0 km\/h$/}).waitFor();
 await page.evaluate(()=>window.dropLoad=true);
 await page.locator('.telemetry-card[data-metric=load][data-trend=missing]').waitFor();
 assert.equal(await page.locator('.telemetry-card[data-metric=load] strong').innerText(),'50 %');
 await page.locator('.telemetry-card[data-metric=load]').getByText(/\d+ s ago/).waitFor();
 await page.evaluate(()=>window.dropLoad=false);
 await page.locator('.telemetry-card[data-metric=load] .telemetry-chart').waitFor();
 await page.locator('[data-group=fuel] header button').click();
 await page.locator('.obd-fuel').getByText(/Since connection/).waitFor();
 const before=Number((await page.locator('.obd-fuel dd').first().textContent()).split(' ')[0]);
 assert.equal(await page.getByText('Read trouble codes').count(),0);
 await page.click('#record');
 await page.waitForSelector('#record[data-active=true]');
 await page.evaluate(()=>window.fix());
 await page.click('#obd');
 await page.waitForFunction(async()=>{
  const db=await new Promise(resolve=>{const r=indexedDB.open('doi-obd');r.onsuccess=()=>resolve(r.result);});
  const count=await new Promise(resolve=>{const r=db.transaction('samples').objectStore('samples').count();r.onsuccess=()=>resolve(r.result);});
  db.close();return count>=4;
 });
 if(!await page.locator('.obd-fuel').isVisible())await page.locator('[data-group=fuel] header button').click();
 await page.getByRole('button',{name:'Since connection'}).click();
 const after=Number((await page.locator('.obd-fuel dd').first().textContent()).split(' ')[0]);
 assert.ok(after>=before&&before>0);
 await page.getByRole('button',{name:'This trip'}).click();
 await page.getByRole('button',{name:'OBD settings'}).click();
 await page.getByLabel('Price (THB/L)').fill('35.50');
 await page.getByLabel('Tank capacity (L)').fill('44');
 await page.locator('[data-metric=fuel]').getByText('≈22.1 L').waitFor();
 assert.equal(await page.getByRole('meter',{name:'Fuel level'}).getAttribute('aria-valuetext'),'≈22.1 L');
 await page.locator('[data-metric=cost] strong').filter({hasText:/[1-9].*THB/}).waitFor();
 await page.getByText('Disconnect',{exact:true}).click();
 assert.equal(await page.getAttribute('#record','data-active'),'true');
 await page.evaluate(()=>window.fix());
 await page.click('#record');
 await page.waitForSelector('#record[data-active=false]');
 assert.deepEqual(errors,[]);
});

test('BLE service discovery, live data and reconnect to saved device',async t=>{
 const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
 t.after(()=>browser.close());
 const page=await browser.newPage({locale:'en-US',viewport:{width:360,height:780},serviceWorkers:'block'});
 page.setDefaultTimeout(12000);
 await page.route('**/*',r=>{
  const url=new URL(r.request().url());
  return url.host==='localhost'?r.fulfill({path:'dist'+(url.pathname==='/'?'/index.html':url.pathname)}).catch(()=>r.abort()):r.abort();
 });
 await page.addInitScript(()=>{
  const device=Object.assign(new EventTarget(),{id:'ble-test',name:'Test BLE'});
  const uuid='0000fff0-0000-1000-8000-00805f9b34fb';
  const service={device,uuid,getCharacteristics:async()=>[channel],getCharacteristic:async()=>channel};
  const channel=Object.assign(new EventTarget(),{uuid:uuid.replace('fff0','fff1'),service,properties:{notify:true,write:true},
    getDescriptors:async()=>[],startNotifications:async()=>{},writeValueWithResponse:async data=>{
     const cmd=new TextDecoder().decode(data).trim();
     if(window.dropLink)throw Error('Link lost');
     const answer=window.noEcu?'NO DATA':({'0100':'410000100000','010C':'410C1AF8'})[cmd]??'OK';
     channel.value=new DataView(new TextEncoder().encode(answer+'\r>').buffer);
     channel.dispatchEvent(new Event('characteristicvaluechanged'));
    }});
  device.gatt={connect:async()=>device.gatt,disconnect:()=>{},getPrimaryServices:async()=>[service],getPrimaryService:async()=>service};
  Object.defineProperty(navigator,'bluetooth',{value:{getAvailability:async()=>true,getDevices:async()=>[device],requestDevice:async()=>{
   if(window.pickerError)throw new DOMException('Picker closed',window.pickerError);
   return device;
  }}});
 });
 await page.goto('http://localhost/');await page.click('#welcome-skip');await page.click('#obd');
 async function pick(){
  await page.getByRole('button',{name:'Connect adapter'}).click();
  await page.getByText(/Connect Bluetooth LE/).click();
 }
 await page.evaluate(()=>window.pickerError='NotFoundError');
 await pick();
 await page.getByRole('status').filter({hasText:'Disconnected'}).waitFor();
 await page.evaluate(()=>window.pickerError='NotAllowedError');
 await pick();
 await page.getByRole('status').filter({hasText:'Allow Bluetooth access'}).waitFor();
 await page.evaluate(()=>{window.pickerError='';window.noEcu=true;});
 await pick();
 await page.getByRole('status').filter({hasText:'No ECU response'}).waitFor();
 await page.evaluate(()=>window.noEcu=false);
 await page.getByRole('button',{name:/Reconnect · Test BLE/}).click();
 await page.locator('[data-metric=rpm] strong').filter({hasText:/^1,726 rpm$/}).waitFor();
 await page.evaluate(()=>window.dropLink=true);
 await page.getByRole('status').filter({hasText:'Retry scheduled'}).waitFor();
 await page.evaluate(()=>window.dropLink=false);
 await page.getByRole('button',{name:/Reconnect · Test BLE/}).click();
 await page.getByRole('status').filter({hasText:/^Live$/}).waitFor();
 await page.reload();await page.click('#obd');
 await page.locator('[data-metric=rpm] strong').filter({hasText:/^1,726 rpm$/}).waitFor();
 await page.getByRole('button',{name:'OBD settings'}).click();
 await page.getByText('Disconnect',{exact:true}).click();
 assert.equal(await page.evaluate(()=>localStorage.getItem('doi-obd-last')),'null');
});

test('OBD archive to trip, timeline, metric map, CSV and Performance Story',async t=>{
 const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
 t.after(()=>browser.close());
 const page=await browser.newPage({locale:'en-US',viewport:{width:360,height:780},serviceWorkers:'block'});
 page.setDefaultTimeout(15000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
  const url=new URL(r.request().url());
  return url.host==='localhost'?r.fulfill({path:'dist'+(url.pathname==='/'?'/index.html':url.pathname)}).catch(()=>r.abort()):r.abort();
 });
 const start=Date.parse('2026-12-31T23:59:50+07:00');
 const data={trip:{id:'obd-test',schemaVersion:1,source:'android',state:'stopped',startedUTC:start,endedUTC:start+15000},
  segments:[{id:1,reason:'start',tripId:'obd-test'}],
  fixes:[0,1,2,3].map(i=>({tripId:'obd-test',segmentId:1,seq:i+1,utcMs:start+i*5000,accuracyM:3,lat:18.5+i*.0004,lon:98.5,altitudeM:1100+i*4,altitudeRef:'MSL'})),
  obd:[0,1,2,3].flatMap(i=>[{utcMs:start+i*5000,key:'rpm',value:1700+100*i},{utcMs:start+i*5000,key:'load',value:25+i*10},{utcMs:start+i*5000,key:'fuelRate',value:24},{utcMs:start+i*5000,key:'fuel',value:53-i}])};
 await page.goto('http://localhost/');await page.click('#welcome-skip');await page.click('#myTrip');
 await page.getByRole('button',{name:'Import a trip file',exact:true}).click();
 await page.setInputFiles('#archive-file',{name:'trip.json',mimeType:'application/json',buffer:Buffer.from(await tripFile(data).bytes())});
 await page.getByRole('button',{name:'Save to library'}).click();
 const metrics=page.locator('.obd-summary');
 await metrics.waitFor();
 await metrics.locator('.obd-fuel summary').click();
 await metrics.getByLabel('Price (THB/L)').fill('36');
 await metrics.getByLabel('Tank capacity (L)').fill('44');
 await metrics.getByText('฿3.60').waitFor();
 // Median of 53, 52, 51 and 50 percent in the 30-second window.
 await metrics.getByText('≈22.7 L').waitFor();
 await page.evaluate(()=>localStorage.setItem('doi-obd-price','"40"'));
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('doi-obd-fuel-obd-test')).price),'36');
 await metrics.locator('select').selectOption('load');
 await page.locator('.trip-hero').getByRole('slider').fill('5000');
 await metrics.locator('dd').filter({hasText:'1,800'}).waitFor();
 await metrics.locator('dd').filter({hasText:'≈22.9 L'}).waitFor();
 const section=page.locator('.trip-detail .trip-data');
 await section.locator('summary').click();
 await section.locator('select').selectOption('csv');
 await section.getByRole('button',{name:'Prepare file'}).click();
 const download=page.waitForEvent('download');
 await section.getByRole('button',{name:'Download',exact:true}).click();
 assert.match((await download).suggestedFilename(),/_obd.csv$/);
 await page.getByRole('button',{name:'Create a Story',exact:true}).click();
 await page.getByRole('checkbox',{name:/Performance overlay/}).check();
 await page.click('#close');
 await page.click('#close');
 await page.click('#trips-stats');
 const period=page.getByRole('combobox',{name:'Statistics period (Thai time)'});
 const stats=page.locator('.stats-obd');
 await stats.getByText('0.10 L').waitFor();
 await period.selectOption('2026-12');
 await stats.getByText('0.07 L').waitFor();
 await stats.getByText('≈฿2.40',{exact:true}).first().waitFor();
 await stats.getByText('Daily fuel costs').click();
 await stats.getByText('2026-12-31').waitFor();
 await stats.getByText('Compare trip peaks').click();
 await stats.getByText('35 %').waitFor();
 await stats.locator('table button').click();
 await page.waitForSelector('#history');
 assert.equal(await page.inputValue('#history'),'obd-test');
 await page.click('#close');
 await period.waitFor();
 assert.equal(await period.inputValue(),'2026-12');
 await period.selectOption('2027-01');
 await stats.getByText('0.03 L').waitFor();
 await stats.getByText('≈฿1.20',{exact:true}).first().waitFor();
 assert.deepEqual(errors,[]);
});
