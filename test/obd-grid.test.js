import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {groupOrder,tileOrder} from '../src/obd/signals.ts';

test('tile preferences ignore obsolete and repeated IDs',()=>{
 assert.deepEqual(tileOrder(['gyro','old','fuel','fuel','gyro']),['coolant','atf','oil','fuel','range','rpm','load','voltage','intake','throttle','economy','perKm','cost']);
 assert.deepEqual(groupOrder(['advanced','old','advanced']),['advanced','fuel','temperature']);
 assert.deepEqual(tileOrder(null),tileOrder([]));
});

test('live OBD grid swaps by mouse, touch and tap while readings arrive',async t=>{
 const browser=await chromium.launch();
 t.after(()=>browser.close());
 const page=await browser.newPage({locale:'en-US',viewport:{width:320,height:700},hasTouch:true,serviceWorkers:'block'});
 page.setDefaultTimeout(7000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
  const url=new URL(r.request().url());
  return url.host==='localhost'?r.fulfill({path:'dist'+(url.pathname==='/'?'/index.html':url.pathname)}).catch(()=>r.abort()):r.abort();
 });
 await page.addInitScript(()=>{
  window.motionListeners=[];
  const listen=window.addEventListener.bind(window);
  window.addEventListener=(type,...args)=>{
   if(/^device(motion|orientation)/.test(type))window.motionListeners.push(type);
   listen(type,...args);
  };
  if(!localStorage.getItem('doi-obd-tile-order'))localStorage.setItem('doi-obd-tile-order','["gyro","coolant","load"]');
  let cycle=0;
  const clock=Date.now.bind(Date);
  Date.now=()=>clock()+cycle*2300;
  Object.defineProperty(navigator,'serial',{value:{requestPort:async()=>{
   let input;
   return {open:async()=>{},close:async()=>{},readable:new ReadableStream({start(c){input=c;}}),
    writable:new WritableStream({write(bytes){
     const cmd=new TextDecoder().decode(bytes).trim();
     if(cmd==='010C')cycle++;
     if(cmd==='221E1C')window.atfRequests=(window.atfRequests??0)+1;
     const data={'0100':'410018128001','0120':'412000020001','0140':'414040000010','015C':window.dropOil?'NO DATA':'415C8A',
       'ATDPN':'A6','221E1C':window.missingAtf?'NO DATA':'7E9 05 62 1E 1C 05 30 00 00',
       '0104':'4104FD','0105':window.dropCoolant?'NO DATA':'4105'+(130+Math.min(8,cycle)).toString(16),
       '010C':'410C1EBC','0111':'411165','010F':'410F4C','012F':window.lowFuel?'412F33':'412FEC','0142':'414233F4'};
     input.enqueue(new TextEncoder().encode((data[cmd]??'OK')+'\r>'));
    }})};
  }}});
 });
 await page.goto('http://localhost/');
 await page.click('#welcome-skip');
 async function connect(){
  await page.click('#obd');
  await page.locator('.obd-connect').waitFor();
  assert.equal(await page.locator('.imu,#obd-tilt-content,.imu-toggle').count(),0);
  await page.getByRole('button',{name:'Connect adapter'}).click();
  await page.getByText(/Web Serial/).click();
  await page.locator('[data-metric=voltage] .telemetry-chart').waitFor();
  await page.locator('[data-metric=oil] .telemetry-chart').waitFor();
 }
 await connect();
 const cards=page.locator('.telemetry-cards .telemetry-card');
 const groups=()=>page.locator('[data-group]').evaluateAll(nodes=>nodes.map(n=>n.dataset.group));
 const initialGroups=['fuel','temperature','advanced'];
 assert.deepEqual(await groups(),initialGroups);
 const order=()=>cards.evaluateAll(nodes=>nodes.map(n=>n.dataset.metric));
 const original=['load','rpm','voltage'];
 assert.deepEqual(await order(),original);
 const row=page.locator('.temperature-row');
 const temperatures=async expected=>{
  await page.waitForFunction(ids=>Array.from(document.querySelectorAll('.temperature-row .telemetry-card'),c=>c.dataset.metric).join()===ids.join(),expected);
  if(!expected.length){assert.equal(await row.count(),0);return;}
  assert.ok(await row.evaluate(el=>{
   const cards=[...el.children];
   return cards.every(c=>c.offsetTop===cards[0].offsetTop&&Math.abs(c.offsetWidth-cards[0].offsetWidth)<=1&&c.scrollWidth<=c.clientWidth+1)
    &&Math.abs(cards.at(-1).getBoundingClientRect().right-el.getBoundingClientRect().right)<1;
  }));
 };
 await temperatures(['coolant','oil']);
 const tank=page.locator('[data-metric=fuel]');
 await tank.getByText('Set tank size').waitFor();
 assert.equal(await tank.locator('strong').innerText(),'—');
 assert.ok(await page.locator('.obd-dash').evaluate(el=>el.scrollWidth<=el.clientWidth));
 const move=id=>page.locator('[data-metric='+id+'] .tile-move');
 const edit=page.getByRole('button',{name:'Edit dashboard'});
 const commit=page.locator('.layout-save');
 const cancel=page.locator('.layout-actions').getByRole('button',{name:'Cancel'});
 const savedOrder=()=>page.evaluate(()=>localStorage.getItem('doi-obd-tile-order'));
 const initialSaved=await savedOrder();
 assert.equal(await page.locator('.tile-move').count(),0);
 await cards.nth(0).tap();await cards.nth(1).tap();
 await page.locator('[data-group=advanced] header button').click();
 assert.deepEqual(await order(),[...original,'intake','throttle']);
 await page.locator('[data-group=advanced] header button').click();
 assert.deepEqual(await order(),original);
 await edit.click();
 await move('load').tap();await move('voltage').tap();
 assert.deepEqual(await order(),['voltage','rpm','load','intake','throttle']);
 await page.getByRole('button',{name:'Move up Temperatures'}).click();
 assert.deepEqual(await groups(),['temperature','fuel','advanced']);
 assert.equal(await savedOrder(),initialSaved);
 await cancel.click();
 assert.deepEqual(await groups(),initialGroups);
 assert.deepEqual(await order(),original);
 assert.equal(await page.locator('.tile-move').count(),0);
 await edit.click();
 const center=async id=>{
  const b=await move(id).boundingBox();return {x:b.x+b.width/2,y:b.y+b.height/2};
 };
 assert.deepEqual(await page.evaluate(()=>window.motionListeners),[]);
 assert.equal(await page.locator('.tile-show,.tile-hide,.imu-gauge').count(),0);
 assert.ok(await cards.nth(2).evaluate(el=>Math.abs(el.getBoundingClientRect().right-el.parentElement.getBoundingClientRect().right)<1));
 const from=await center('rpm'),to=await center('load');
 await page.mouse.move(from.x,from.y);
 await page.mouse.down();
 await page.mouse.move(to.x,to.y,{steps:10});
 await page.mouse.up();
 const swapped=['rpm','load','voltage'];
 const editing=[...swapped,'intake','throttle'];
 await cards.first().filter({hasText:'Engine speed'}).waitFor();
 assert.deepEqual(await order(),editing);
 assert.equal(await savedOrder(),initialSaved);
 // A mouse drop suppresses click events for 50 ms in dnd-kit.
 await commit.click({delay:80});
 await edit.waitFor();
 assert.notEqual(await savedOrder(),initialSaved);
 assert.equal(await page.locator('.tile-move').count(),0);
 await page.click('#map-tab');await page.click('#obd');
 await page.locator('.telemetry-card').first().waitFor();
 assert.deepEqual(await order(),swapped);
 await edit.click();
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,point)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
 const start=await center('rpm'),end=await center('voltage');
 await touch('touchStart',start);
 await page.locator('[data-metric=rpm][data-dragging=true]').waitFor();
 await touch('touchMove',end);
 await touch('touchEnd');
 await cards.first().filter({hasText:'ECU voltage'}).waitFor();
 assert.deepEqual((await order()).slice(0,3),['voltage','load','rpm']);
 await move('voltage').tap();
 await move('rpm').tap();
 await cards.first().filter({hasText:'Engine speed'}).waitFor();
 assert.deepEqual(await order(),editing);
 await move('rpm').focus();
 await page.keyboard.press('Space');
 await page.locator('[data-metric=rpm][data-dragging=true]').waitFor();
 // The keyboard sensor attaches its listeners on the next task after pickup.
 await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));
 await page.keyboard.press('ArrowRight');
 await page.waitForFunction(()=>new DOMMatrix(getComputedStyle(document.querySelector('[data-metric=rpm]')).transform).m41>0);
 await page.keyboard.press('Escape');
 await page.locator('[data-metric=rpm][data-dragging=false]').waitFor();
 assert.deepEqual(await order(),editing);
 await page.keyboard.press('Escape');
 await edit.waitFor();
 await page.locator('[data-metric=coolant][data-tone=amber]').waitFor();
 await page.getByRole('button',{name:'OBD settings'}).click();
 await page.getByLabel('Tank capacity (L)').fill('35');
 await tank.locator('strong').filter({hasText:'≈32.4 L'}).waitFor();
 assert.doesNotMatch(await tank.innerText(),/%/);
 assert.equal(await page.locator('.telemetry-chart').count(),5);
 await page.getByLabel('Price (THB/L)').fill('35.50');
 await page.getByLabel('Entered average (km/L)').fill('14');
 await page.locator('[data-group=fuel] header').getByText('35.50 THB/L +').waitFor();
 await page.locator('[data-metric=range]').getByText('453 km').waitFor();
 await page.locator('[data-metric=perKm]').getByText('2.54 THB').waitFor();
 await page.getByLabel('Coolant alert (°C)').fill('97');
 await page.locator('[data-metric=coolant][data-tone=red]').waitFor();
 assert.equal(await page.locator('.telemetry-card[data-tone=red]').count(),1);
 const preset=page.getByRole('combobox',{name:'Dashboard'});
 await preset.selectOption('custom');
 assert.deepEqual(await order(),['load','voltage']);
 assert.deepEqual(await groups(),['temperature','advanced']);
 await preset.selectOption('mountain');
 assert.deepEqual(await order(),swapped);
 await edit.click();
 await page.getByRole('button',{name:'Move up Temperatures'}).click();
 await commit.click();
 await page.reload();await connect();
 assert.equal(await page.locator('.tile-move').count(),0);
 await page.locator('[data-metric=range]').getByText('453 km').waitFor();
 assert.deepEqual(await order(),swapped);
 assert.deepEqual(await groups(),['temperature','fuel','advanced']);
 await page.locator('.obd-alerts').getByText(/Coolant.*97/).waitFor();
 await page.locator('[data-metric=coolant][data-tone=red]').waitFor();
 await page.evaluate(()=>window.lowFuel=true);
 await page.locator('[data-metric=fuel][data-tone=amber]').getByText('≈7.0 L').waitFor({timeout:24000});
 await page.locator('[data-metric=range]').getByText('98 km').waitFor();
 await edit.click();
 await move('range').tap();await move('fuel').tap();
 assert.equal(await page.locator('.fuel-main .telemetry-card').first().getAttribute('data-metric'),'fuel');
 assert.deepEqual(await order(),editing);
 await commit.click();
 assert.equal(await page.evaluate(()=>window.atfRequests??0),0);
 await page.getByRole('button',{name:'OBD settings'}).click();
 const mazda=page.getByLabel('Transmission profile');
 await mazda.selectOption('mazda');
 const atf=page.locator('.telemetry-card[data-metric=atf]');
 await atf.locator('strong').filter({hasText:'83 °C'}).waitFor();
 await temperatures(['coolant','atf','oil']);
 await edit.click();
 assert.equal(await page.locator('#obd-settings').count(),0);
 await move('oil').tap();await move('atf').tap();
 await temperatures(['coolant','oil','atf']);
 await commit.click();
 await page.getByRole('button',{name:'OBD settings'}).click();
 await page.getByLabel('Gearbox fluid alert (°C)').fill('82');
 await page.locator('[data-metric=atf][data-tone=red]').waitFor();
 await page.evaluate(()=>window.missingAtf=true);
 await page.evaluate(()=>{window.dropOil=true;window.dropCoolant=true;});
 for(const key of ['atf','oil','coolant']){
  const tile=page.locator('[data-metric='+key+'][data-trend=missing]');
  await tile.getByText(/s ago/).waitFor({timeout:10000});
  assert.ok((await tile.locator('strong').innerText()).includes('°C'));
 }
 assert.equal(await page.locator('.obd-alerts').getByText(/AT fluid/).count(),0);
 await temperatures(['coolant','oil','atf']);
 assert.deepEqual(await groups(),['temperature','fuel','advanced']);
 await page.evaluate(()=>{window.dropCoolant=false;window.dropOil=false;window.missingAtf=false;});
 await page.locator('[data-metric=coolant][data-tone=red]').waitFor({timeout:20000});
 await mazda.selectOption('');
 assert.equal(await atf.count(),0);
 assert.ok(await page.locator('[data-metric=coolant] strong').innerText().then(s=>s.includes('98')));
 assert.deepEqual(errors,[]);
});
