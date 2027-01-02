import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {chromium} from 'playwright';
import {at,decode,discover,insights,fuelStats} from '../src/obd/protocol.ts';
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

test('ELM supported pages, multiple ECU replies and standard sensors',async()=>{
 const requests=[];
 const p=await discover(async cmd=>{
  requests.push(cmd);
  return ({'0100':'SEARCHING...\r41 00 18 18 00 01\r410000010000','0120':'412000020001','0140':'414040000004'})[cmd]??'OK';
 });
 assert.deepEqual(p,['rpm','load','coolant','speed','fuelRate','fuel','voltage','maf']);
 assert.deepEqual(requests,['ATZ','ATE0','ATL0','ATH0','ATSP0','0100','0120','0140']);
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
     if(!/^(AT(Z|E0|L0|H0|SP0)|01[0-9A-F]{2})$/.test(cmd))throw Error('Unexpected command');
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
 await page.locator('.obd-rest summary').click();
 await page.locator('.obd-rest dd').filter({hasText:/^1,726 rpm$/}).waitFor();
 await page.locator('.obd-bars').waitFor();
 await page.locator('.obd-rest dd').filter({hasText:/^0 km\/h$/}).waitFor();
 await page.evaluate(()=>window.dropLoad=true);
 await page.locator('.obd-bars span').filter({hasText:'Load'}).waitFor({state:'detached'});
 assert.equal(await page.locator('.obd-trend').count(),0);
 await page.evaluate(()=>window.dropLoad=false);
 await page.locator('.obd-bars span').filter({hasText:'Load'}).waitFor();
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
 await page.getByRole('button',{name:'Since connection'}).click();
 const after=Number((await page.locator('.obd-fuel dd').first().textContent()).split(' ')[0]);
 assert.ok(after>=before&&before>0);
 await page.getByRole('button',{name:'This trip'}).click();
 await page.getByRole('button',{name:'OBD settings'}).click();
 await page.getByLabel('Price (THB/L)').fill('35.50');
 await page.getByLabel('Tank capacity (L)').fill('44');
 await page.locator('.obd-fuel').getByText('≈22.1 L').waitFor();
 await page.locator('.obd-fuel dd').filter({hasText:/฿[1-9]/}).waitFor();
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
 await page.locator('.obd-rest summary').click();
 await page.locator('.obd-rest dd').filter({hasText:/^1,726 rpm$/}).waitFor();
 await page.evaluate(()=>window.dropLink=true);
 await page.getByRole('status').filter({hasText:'Retry scheduled'}).waitFor();
 await page.evaluate(()=>window.dropLink=false);
 await page.getByRole('button',{name:/Reconnect · Test BLE/}).click();
 await page.getByRole('status').filter({hasText:/^Live$/}).waitFor();
 await page.reload();await page.click('#obd');
 await page.locator('.obd-rest summary').click();
 await page.locator('.obd-rest dd').filter({hasText:/^1,726 rpm$/}).waitFor();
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
 await metrics.getByText('≈22.0 L').waitFor();
 await page.evaluate(()=>localStorage.setItem('doi-obd-price','"40"'));
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('doi-obd-fuel-obd-test')).price),'36');
 await metrics.locator('select').selectOption('load');
 await page.locator('.trip-hero').getByRole('slider').fill('5000');
 await metrics.locator('dd').filter({hasText:'1,800'}).waitFor();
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
 await stats.locator('summary').click();
 await stats.getByText('35 %').waitFor();
 await stats.locator('table button').click();
 await page.waitForSelector('#history');
 assert.equal(await page.inputValue('#history'),'obd-test');
 await page.click('#close');
 await period.waitFor();
 assert.equal(await period.inputValue(),'2026-12');
 await period.selectOption('2027-01');
 await stats.getByText('0.03 L').waitFor();
 assert.deepEqual(errors,[]);
});
