import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {issueUrl} from '../src/areas/issue.ts';

const name='แวะ & ชม #1';
const point={name,category:'shops',lat:12,lng:45,source:'Survey & #2',details:'New entrance'};
const previous={...point,name:'Old',area:'sample',version:'v1',id:'market',closed:false};
test('issue form fields preserve Thai and punctuation, exclude private fields even when nested',async()=>{
  const template=await readFile('.github/ISSUE_TEMPLATE/poi.yml','utf8');
  const privateData={tripId:'secret',path:['secret'],token:'secret',gps:'secret'};
  for(const action of ['add','edit','close']){
    const draft={...privateData,action,proposed:{...point,...privateData},
      previous:action==='add'?undefined:{...previous,...privateData}};
    const url=issueUrl(draft);
    assert.equal(url.origin+url.pathname,'https://github.com/HydrogenB/DoiDriver/issues/new');
    assert.equal(url.hash,'');
    assert.equal(url.searchParams.get('template'),'poi.yml');
    assert.deepEqual([...url.searchParams.keys()],['template','title','proposal']);
    assert.match(template,/id: proposal\b/);
    const body=url.searchParams.get('proposal');
    for (const value of [action,name,'shops','12, 45',point.source,point.details]) assert.ok(body.includes(value));
    assert.equal(body.includes('Old'),action!=='add');
    assert.doesNotMatch(url.href,/secret|tripId/);
  }
  for(const invalid of [{lat:91},{lng:-181},{lat:NaN},{name:' '},{source:''},{category:'invalid'}])
    assert.throws(()=>issueUrl({action:'add',proposed:{...point,...invalid}}));
});

test('issue preview, cancel, offline, manual GitHub handoff and unchanged installed pin',async ctx=>{
  const server=createServer(async(req,res)=>{
    const path=req.url==='/'?'/index.html':req.url;
    try {
      if(!/^\/[\w/-]+\.\w+$/.test(path)) throw Error();
      const body=await readFile('dist'+path);
      res.setHeader('Content-Type',({js:'text/javascript',html:'text/html',css:'text/css',json:'application/json'})[path.split('.').pop()]??'application/octet-stream');
      res.end(body);
    } catch {res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  ctx.after(()=>server.close());
  const browser=await chromium.launch();
  ctx.after(()=>browser.close());
  const page=await browser.newPage({locale:'en-US',viewport:{width:320,height:700},serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  const requests=[];
  await page.context().route(/^https:/,route=>{
    if(route.request().url().startsWith('https://github.com/')){
      requests.push(route.request());
      return route.fulfill({body:'Mock form'});
    }
    return route.abort();
  });
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.click('#welcome-skip');
  await page.click('#more');
  await page.waitForSelector('#record:enabled',{state:'attached'});
  const form=page.locator('#report');
  await form.locator('summary').click();
  const field=key=>form.locator('[name="'+key+'"]');
  const preview=()=>form.locator('[type=submit]').click();
  const cancel=async()=>{await form.getByText('Cancel',{exact:true}).click();await form.locator('summary').click();};
  const link=form.locator('a');
  assert.equal(await field('lat').inputValue(),'');
  for(const key of ['name','lat','lng','source','details']) await field(key).fill(String(point[key]));
  await field('category').selectOption('shops');
  await preview();
  assert.match(await form.innerText(),/public.*GitHub account/i);
  assert.ok((await form.innerText()).includes(name));
  await page.context().setOffline(true);
  await form.getByText(/Offline/).waitFor();
  assert.equal(await link.count(),0);
  await cancel();
  await page.context().setOffline(false);
  assert.equal(requests.length,0);
  const [area]=JSON.parse(await readFile('dist/areas/manifest.json')).sort((a,b)=>a.id.localeCompare(b.id));
  const {pins}=JSON.parse(await readFile('dist'+area.path));
  const index=pins.findIndex(pin=>pin.access);
  assert.ok(index>=0);
  const [lng,lat]=pins[index].access.point;
  const entrance='Entrance '+lat+', '+lng;
  const correction='Entrance 12.01, 45.01';
  await field('pin').selectOption({index:index+1});
  assert.ok((await form.innerText()).includes(entrance),'Current entrance visible before editing');
  await field('details').fill(correction);
  const original=await field('name').inputValue();
  await field('name').fill(name);
  await field('source').fill('Survey');
  await preview();
  const payload=new URL(await link.getAttribute('href')).searchParams.get('proposal');
  const [current,proposed]=payload.split('เสนอ / Proposed');
  assert.ok(current.includes(entrance) && proposed.includes(correction));
  assert.ok(!current.includes(correction) && !proposed.includes(entrance));
  assert.ok(payload.includes(original) && payload.includes(name) && payload.includes('edit'));
  assert.equal(requests.length,0);
  const popup=page.waitForEvent('popup');
  await link.click();
  await (await popup).close();
  assert.deepEqual(requests.map(r=>r.method()),['GET']);
  assert.equal(new URL(requests[0].url()).searchParams.get('proposal'),payload);
  await cancel();
  await field('pin').selectOption({index:index+1});
  assert.equal(await field('name').inputValue(),original);
  await field('action').selectOption('close');
  await field('source').fill('Survey');
  if(!await page.isVisible('#language'))await page.click('#settings');
  await page.selectOption('#language','th');
  await preview();
  assert.match(await form.innerText(),/สาธารณะ/);
  assert.match(new URL(await link.getAttribute('href')).searchParams.get('proposal'),/close/);
  assert.equal(requests.length,1);
  assert.ok(await form.evaluate(el=>el.scrollWidth<=el.clientWidth));
});
