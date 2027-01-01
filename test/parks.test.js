import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parkAt, currentPark} from '../src/core/parks.ts';
import {buildArea} from '../scripts/build-areas.mjs';
import {pinLabel} from '../src/map/markers.ts';

const square=(a,b)=>[[a,a],[b,a],[b,b],[a,b],[a,a]];
const park={id:'one',name:{th:'เขาใหญ่',en:'Khao Yai'},polygon:[square(1,4),square(2,3)]};
const pack={parks:[park]};
const fix=(seq,lon=1.5,lat=1.5)=>({lat,lon,accuracyM:5,utcMs:seq*1000,seq,segmentId:1,tripId:'a'});
const pair=[fix(1),fix(2)];

test('two clear fixes in one park, no nearest match at exit, holes, overlap or GPS loss',()=>{
  assert.equal(parkAt(pack,pair),'เขาใหญ่');
  for(const fixes of [[],[fix(1)], [fix(1),fix(1)], [fix(1),fix(17)], [fix(1),fix(2,0)],
    [fix(1),fix(2,2.5,2.5)], [fix(1),{...fix(2),segmentId:2}], [fix(1),{...fix(2),tripId:'b'}]]) {
    assert.equal(parkAt(pack,fixes),null);
  }
  const overlap={parks:[park,{...park,id:'two'}]};
  assert.equal(parkAt(overlap,pair),null);
  assert.equal(currentPark([pack,pack],pair),'uncertain');
  assert.equal(currentPark([pack],pair,18000),null);
});

test('accuracy touching exterior or hole requires two clear new fixes',()=>{
  for(const edge of [fix(2,1),fix(2,.99999),fix(2,1.99999,2.5),fix(2,2.00001,2.5)]){
    assert.equal(currentPark([pack],[fix(1),edge]),'uncertain');
    assert.equal(parkAt(pack,[edge,fix(3)]),null);
    assert.equal(parkAt(pack,[edge,fix(3),fix(4)]),'เขาใหญ่');
  }
});

test('both packs display four pin categories in Thai and English, preserving long names',async()=>{
  for(const id of ['khao-yai','doi-inthanon']){
    const area=JSON.parse(await readFile('data/'+id+'.json'));
    assert.equal(new Set(area.pins.map(p=>p.category)).size,4);
    for(const pin of area.pins) for(const language of ['en','th']){
      const label=pinLabel(pin,language);
      assert.ok(label.length);
      assert.match(label,language==='th'?/\p{Script=Thai}/u:/[a-z]/i);
      assert.doesNotMatch(label,language==='th'?/[a-z]/i:/\p{Script=Thai}/u);
    }
  }
  const name={th:'ชื่ออุทยานแห่งชาติ'.repeat(8),en:'Long park name '.repeat(8)};
  for(const language of ['th','en'])assert.ok(pinLabel({name,category:'park'},language).includes(name[language]));
});

test('offline pins, bilingual park below compass, compact credits, and no crossing markers',async ctx=>{
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
  ctx.after(()=>browser.close());
  const page=await browser.newPage({locale:'en-US',viewport:{width:320,height:720},serviceWorkers:'block'});
  page.setDefaultTimeout(30000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.stack??e.message));
  const area=buildArea(JSON.parse(await readFile('data/doi-inthanon.json')));
  const source='https://github.com/tilezen/joerd/blob/master/docs/attribution.md';
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.href===source)return route.fulfill({body:'Terrain credits'});
    if(url.origin!=='http://localhost')return route.abort();
    return route.fulfill({path:'dist'+(url.pathname==='/'?'/index.html':url.pathname)});
  });
  await page.addInitScript(()=>{
    navigator.geolocation.watchPosition=cb=>{
      window.gps=([longitude,latitude])=>cb({timestamp:Date.now(),coords:{longitude,latitude,accuracy:5}});
      return 1;
    };
  });
  await page.goto('http://localhost/');
  await page.evaluate(()=>{
    const Base=maplibregl.Map;
    maplibregl.Map=class extends Base{
      constructor(options){super(options);window.pinMap=this;}
    };
  });
  await page.click('#welcome-skip');
  await page.click('#more');
  if(!await page.isVisible('#language'))await page.click('#settings');
  await page.selectOption('#language','en');
  await page.waitForSelector('#record:enabled',{state:'attached'});
  await page.click('#close');
  await page.waitForSelector('.poi',{state:'attached'});
  assert.equal(await page.locator('#preview-pins').count(),0);
  assert.equal(await page.locator('.poi.park[title*="crossing" i]').count(),0);
  assert.equal(await page.locator('.poi:visible').count(),0);
  await page.evaluate(()=>window.pinMap.setZoom(15));
  await page.locator('.poi.toilet').first().waitFor();
  await page.click('#map-pins');
  const toilets=page.getByRole('checkbox',{name:'Restrooms'});
  await toilets.uncheck();
  assert.equal(await page.locator('.poi.toilet').count(),0);
  assert.ok(await page.locator('.poi.viewpoint').count()>0);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('doidriver-map-pins')).toilet),false);
  await toilets.check();
  await page.click('#map-pins');
  await page.evaluate(()=>window.pinMap.setZoom(14.3));
  assert.equal(await page.locator('.poi:visible').count(),0);
  await page.evaluate(()=>window.pinMap.setZoom(15));
  await page.locator('.poi.toilet').first().waitFor();

  const pin=area.pins.find(p=>p.category==='viewpoint' && parkAt(area,[1,2].map(i=>fix(i,...p.point))));
  // A real tap on an overlapping pair should still reach both individual points.
  const overlap=await page.evaluate(()=>{
    const points=[...document.querySelectorAll('.poi')].map(el=>el.getBoundingClientRect());
    for(const p of points){
      if(p.x<0 || p.x+p.width>innerWidth || p.y<120 || p.y>400)continue;
      const x=p.x+p.width/2, y=p.y+p.height/2;
      if(document.elementsFromPoint(x,y).filter(el=>el.matches('.poi')).length>1)return {x,y};
    }
  });
  assert.ok(overlap);
  await page.mouse.click(overlap.x,overlap.y);
  await page.waitForSelector('#pin-details select');
  assert.ok(await page.locator('#pin-details option').count()>1);
  await page.click('#pin-details button:first-child');
  await page.context().setOffline(true);
  await page.click('#record');
  await page.waitForFunction(()=>window.gps && document.querySelector('#record-label').textContent==='Stop recording');
  await page.evaluate(p=>window.gps(p),pin.point);
  await page.waitForSelector('.car');
  assert.equal(await page.locator('#park-name').count(),0);
  await page.evaluate(p=>window.gps(p),pin.point);
  for(const language of ['en','th']){
    if(language==='th'){
      await page.click('#more');
      if(!await page.isVisible('#language'))await page.click('#settings');
      await page.selectOption('#language','th');
      await page.click('#close');
    }
    await page.waitForSelector('#park-name');
    assert.equal(await page.textContent('#park-name strong'),area.parks[0].name[language]);
    assert.equal(await page.textContent('#park-name'),area.parks[0].name[language]);
    const locality=page.locator('#current-place strong');
    await locality.waitFor();
    assert.notEqual(await locality.textContent(),area.parks[0].name[language]);
    assert.match(await locality.textContent(),language==='th'?/\p{Script=Thai}/u:/[a-z]/i);
    const light=await page.locator('html').getAttribute('data-theme')==='light';
    assert.equal(await locality.evaluate(el=>getComputedStyle(el).color),light?'rgb(0, 0, 0)':'rgb(255, 255, 255)');
    const localityBox=await locality.boundingBox();
    const parkBox=await page.locator('#park-name').boundingBox();
    assert.ok(localityBox.y>=parkBox.y+parkBox.height);
    assert.equal(await locality.evaluate(el=>getComputedStyle(el).webkitTextStrokeWidth),light?'2px':'0px');
    const waterfallName=language==='th'?'น้ำตกสิริธาร':'Sirithan Waterfall';
    const viewpoint=page.locator('.poi.viewpoint').filter({hasText:waterfallName});
    assert.equal(await viewpoint.count(),1);
    assert.equal(await viewpoint.textContent(),waterfallName);
    assert.ok((await viewpoint.getAttribute('aria-label')).startsWith(waterfallName+' · '));
    assert.equal(await page.locator('#park-name strong').evaluate(el=>getComputedStyle(el).color),light?'rgb(0, 0, 0)':'rgb(255, 200, 97)');
    const name=await page.locator('#park-name').boundingBox();
    const compass=await page.locator('.compass').boundingBox();
    const heading=await page.locator('#heading').boundingBox();
    assert.ok(name.y>=compass.y+compass.height && name.y>heading.y+heading.height);
    assert.ok(name.x+name.width<=compass.width);
    assert.ok(await page.locator('#park-name strong').evaluate(el=>{
      const copy=el.cloneNode(true);
      copy.textContent=el.textContent.repeat(10);
      el.after(copy);
      const clipped=copy.scrollHeight>copy.clientHeight;
      copy.remove();
      return clipped;
    }));
    for(const category of ['toilet','shops','viewpoint','park']){
      const poi=page.locator('.poi.'+category).first();
      assert.ok((await poi.getAttribute('aria-label')).includes(language==='th'?'ข้อมูลทดลอง':'Preview'));
    }
  }
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.locator('#park-name strong').evaluate((el,shortName)=>{
    const copy=el.parentElement.cloneNode(true);
    const strong=copy.querySelector('strong');
    strong.textContent=shortName;
    el.parentElement.replaceWith(copy);
    const oneLine=strong.scrollHeight<=Math.ceil(parseFloat(getComputedStyle(strong).lineHeight));
    copy.replaceWith(el.parentElement);
    return oneLine;
  },area.name.th),'Thai park name must fit one line at 390px');
  await page.setViewportSize({width:320,height:720});
  const osm=page.locator('#credits a').first();
  assert.ok(await osm.isVisible());
  assert.equal(await osm.getAttribute('href'),'https://www.openstreetmap.org/copyright');
  assert.match(await osm.innerText(),/OpenStreetMap contributors/);
  const gps = await page.locator('#gps').boundingBox();
  const credits = await page.locator('#credits').boundingBox();
  assert.ok(gps && credits && gps.x+gps.width<credits.x &&
    Math.abs(gps.y+gps.height/2-credits.y-credits.height/2)<1);
  assert.equal(await page.locator('#credits details').evaluate(el=>el.open),false);
  await page.click('#credits summary');
  assert.match(await page.innerText('#credits'),/NOAA/);
  await page.click('#credits summary');
  const button=page.locator('.poi.viewpoint').nth(area.pins.filter(p=>p.category==='viewpoint').indexOf(pin));
  await button.waitFor();
  const box=await button.boundingBox();
  await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
  await page.selectOption('#pin-details select',pin.id);
  await page.waitForSelector('#pin-details');
  assert.doesNotMatch(await page.innerText('#pin-details'),/ไม่ทราบ|ODbL|เสนอแก้ไข/);
  const details=await page.locator('#pin-details').boundingBox();
  const hud=await page.locator('#hud').boundingBox();
  assert.ok(details.y+details.height<hud.y);
  await page.click('#credits summary');
  const credit=page.locator('#credits details a[href*=tilezen]');
  assert.ok(await credit.evaluate(el=>{
    const rect=el.getClientRects()[0];
    return el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
  }), 'pin details must leave the terrain source link clickable');
  const opened=page.waitForEvent('popup');
  await credit.click();
  const tab=await opened;
  await tab.waitForURL(source);
  await tab.close();
  assert.ok(await page.locator('#pin-details').isVisible());
  await page.click('#credits summary');
  assert.equal(await page.locator('#edit-pin,#report').count(),0);
  assert.deepEqual(errors,[]);
});

test('all ten destinations resolve real named sights across the offline catalog',async()=>{
  const sights={
    'khao-yai':'ผาเดียวดาย','doi-inthanon':'จุดชมวิวน้ำตกแม่ยะ',
    'hat-noppharat-thara-mu-ko-phi-phi':'อ่าวมาหยา','khao-laem-ya-mu-ko-samet':'จุดชมวิวเขาแหลมหญ้า',
    'bua-tong-nam-phu-chet-si':'น้ำพุเจ็ดสี','doi-suthep-pui':'ดอยปุย',
    'khao-khitchakut':'เขาพระบาท','erawan':'น้ำตกเอราวัณ',
    'khlong-lan':'น้ำตกคลองลาน','khao-sok':'น้ำตกแม่ยาย'
  };
  const packs=await Promise.all(Object.keys(sights).map(async id=>buildArea(JSON.parse(await readFile('data/'+id+'.json')))));
  for(const area of packs){
    const sight=area.pins.find(pin=>pin.name.th===sights[area.id]);
    assert.ok(sight,area.id);
    const result=currentPark(packs,[fix(1,...sight.point),fix(2,...sight.point)]);
    assert.equal(result?.area?.id,area.id,sights[area.id]);
    assert.deepEqual(result.park.name,area.name);
  }
});
