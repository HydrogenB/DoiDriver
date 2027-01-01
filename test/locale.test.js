import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { resolveLocale, countryAt, messages, t } from '../src/i18n.ts';

test('locale uses live country including islands, then system if unknown, unless overridden', () => {
  assert.deepEqual([
    resolveLocale('auto', countryAt(18.59,98.48), 'en'),
    resolveLocale('auto', countryAt(17.97,102.61), 'th'),
    resolveLocale('th','GB','en'), resolveLocale('auto',null,'ja'),
    Object.values(messages).filter(pair => !pair.th?.trim() || !pair.en?.trim()).length
  ], ['th','en','th','en',0]);
  assert.equal(countryAt(7.88,98.39),'TH');
  assert.equal(countryAt(NaN,98),null);
  assert.equal(resolveLocale('en','TH','th'),'en');
  assert.equal(resolveLocale('auto',null,'th-TH'),'th');
  for (const key of ['toilet','shops','viewpoint','park','export','video','photo','raw','gpsLost']) {
    assert.notEqual(t(key,'en'),t(key,'th'));
  }
});

test('offline switching, persistence, live GPS override, trip details, compass and free controls',async ctx=>{
  const server = createServer(async(req,res)=>{
    const path = req.url==='/' ? '/index.html' : req.url;
    try {
      if (!/^\/[\w/-]+\.\w+$/.test(path)) throw Error();
      const body = await readFile('dist'+path);
      res.setHeader('Content-Type',({js:'text/javascript',html:'text/html',css:'text/css',woff2:'font/woff2'})[path.split('.').pop()] ?? 'application/octet-stream');
      res.end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  ctx.after(()=>server.close());
  const browser = await chromium.launch();
  ctx.after(()=>browser.close());
  const page = await browser.newPage({locale:'en-US',viewport:{width:320,height:700}});
  await page.route(/^https:/,route=>route.abort());
  await page.addInitScript(()=>{
    navigator.geolocation.watchPosition = cb=>{
      window.fix = ()=>cb({timestamp:Date.now(),coords:{latitude:18.59,longitude:98.48,accuracy:4,speed:10,heading:45,altitude:1100}});
      return 1;
    };
  });
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.click('#welcome-skip');
  await page.waitForFunction(()=>document.querySelector('#details')?.dataset.offlineReady==='true');
  await page.context().setOffline(true);
  assert.equal(await page.textContent('#record-label'),'Start recording');
  await page.click('#record');
  await page.waitForFunction(()=>window.fix !== undefined);
  await page.evaluate(()=>window.fix());
  await page.waitForSelector('html[lang=th] #gps.good');
  assert.equal(await page.locator('.live-chip,#alerts #gps').count(),0);
  assert.ok(await page.locator('#gps').evaluate(el=>{
    const status=el.getBoundingClientRect(), map=document.querySelector('#drive').getBoundingClientRect();
    return status.x-map.x<15&&map.bottom-status.bottom<55&&getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)';
  }));
  const record=await page.locator('#record').boundingBox();
  assert.ok(record.width>=90&&record.width<=110&&record.height===56);
  const status=page.locator('#record .record-state');
  assert.ok(await status.isVisible());
  assert.equal(await status.textContent(),'กำลังบันทึก');

  assert.equal(await page.textContent('#heading'),'ตะวันออกเฉียงเหนือ 045°');
  assert.equal(await page.locator('#scale .north').textContent(),'N');
  assert.ok(await page.locator('#heading').evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().bottom<=document.querySelector('#alerts').getBoundingClientRect().top));
  await page.click('#more');
  if(!await page.isVisible('#language'))await page.click('#settings');
  await page.selectOption('#language','en');
  assert.equal(await page.textContent('#record-label'),'Stop recording');
  assert.equal(await status.textContent(),'Recording');
  assert.match(await page.textContent('#gps'),/ m$/);
  assert.equal(await page.textContent('#more'),'More');
  assert.doesNotMatch(await page.textContent('#details'),/Trip chat|Ask about this trip/i);
  assert.match(await page.textContent('#about'),/Free forever\. No ads\. Open source\./);
  assert.equal(await page.locator('#about button').count(),0);
  await page.click('#map-tab');
  await page.evaluate(()=>window.fix());
  await page.waitForFunction(()=>document.querySelector('#heading')?.textContent==='Northeast 045°');
  await page.click('#more');
  if(!await page.isVisible('#language'))await page.click('#settings');
  await page.selectOption('#language','th');
  assert.equal(await page.textContent('#more'),'อื่นๆ');
  assert.doesNotMatch(await page.textContent('#details'),/แชท|ถามข้อมูลทริป/);
  await page.click('#close');
  await page.click('#record');
  await page.waitForFunction(()=>document.querySelector('#record-label').textContent==='เริ่มบันทึก');
  assert.equal(await status.count(),0);
  await page.reload();
  await page.waitForSelector('html[lang=th] #record:enabled');
  await page.click('#more');
  assert.equal(await page.inputValue('#language'),'th');
  assert.equal(await page.locator('#demo').count(),0);
  assert.match(await page.textContent('#about'),/ฟรีตลอดไป/);
});
