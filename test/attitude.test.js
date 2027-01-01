import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mount,attitude,upVector,predict,azimuth,angularDelta} from '../src/obd/attitude.ts';

const near=(a,b)=>assert.ok(Math.abs(a-b)<.001,a+' vs '+b);
test('zeroing in portrait, landscape and vertical mounts preserves pitch and roll signs',()=>{
 for(const beta of [0,45,85,90]){
  const basis=mount(upVector(beta,0),0);
  const a=attitude(upVector(beta+6,0),basis);
  near(a.pitch,6);near(a.roll,0);
 }
 const landscape=mount(upVector(0,-80),90);
 near(attitude(upVector(0,-86),landscape).pitch,6);
 near(attitude(upVector(0,86),mount(upVector(0,80),270)).pitch,6);
 near(azimuth(0,0,0,mount([0,0,1],90).forward),90);
 near(attitude(upVector(0,12),mount([0,0,1],0)).roll,12);
 near(attitude(predict([0,0,1],[10,0,0],.05),mount([0,0,1],0)).pitch,.5);
 assert.equal(mount([1,0,0],0),null);
});
test('magnetic north wraps and follows the mounted forward axis',()=>{
 near(angularDelta(359,1),2);near(angularDelta(1,359),-2);
 near(azimuth(270,0,0,[0,1,0]),90);
 near(azimuth(315,90,0,[0,0,-1]),45);
 assert.equal(azimuth(0,90,0,[0,1,0]),null);
});

test('phone works without OBD, handles permissions, zero, gyro, return, stale values and relative yaw',async t=>{
 const browser=await chromium.launch();
 t.after(()=>browser.close());
 const page=await browser.newPage({locale:'en-US',viewport:{width:320,height:700},serviceWorkers:'block'});
 page.setDefaultTimeout(8000);
 await page.route('**/*',r=>{
  const url=new URL(r.request().url());
  return url.host==='localhost'?r.fulfill({path:'dist'+(url.pathname==='/'?'/index.html':url.pathname)}).catch(()=>r.abort()):r.abort();
 });
 await page.addInitScript(()=>{
  DeviceOrientationEvent.requestPermission=async()=>window.giveAccess?'granted':'denied';
  DeviceMotionEvent.requestPermission=async()=>'granted';
  window.send=(beta,absolute=true)=>{
   window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{absolute,alpha:315,beta,gamma:0}));
   window.dispatchEvent(new DeviceMotionEvent('devicemotion',{rotationRate:{alpha:0,beta:0,gamma:0}}));
  };
 });
 await page.goto('http://localhost/');
 await page.click('#welcome-skip');await page.click('#obd');
 await page.locator('.imu button').click();
 await page.getByText('Motion access denied').waitFor();
 await page.evaluate(()=>window.giveAccess=true);
 await page.locator('.imu button').click();
 await page.evaluate(()=>window.send(70));
 await page.getByText('Set zero',{exact:true}).click();
 await page.evaluate(()=>{for(let i=0;i<40;i++)window.send(76);});
 await page.getByText('+6.0°',{exact:true}).waitFor();
 assert.match(await page.locator('.imu').textContent(),/045°/);
 assert.match(await page.locator('.imu-tools').textContent(),/Gyro/);
 assert.ok(await page.locator('.obd-dash').evaluate(e=>e.scrollWidth<=e.clientWidth));
 await page.click('#map-tab');await page.click('#obd');
 await page.evaluate(()=>window.send(76,false));
 await page.getByText('+6.0°',{exact:true}).waitFor();
 assert.match(await page.locator('.imu-tools').textContent(),/Compass unavailable/);
 await page.locator('.imu-readings').waitFor({state:'hidden'});
});
