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

test('no public feedback or pin correction UI on More',async ctx=>{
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
  assert.equal(await page.locator('#report,#edit-pin').count(),0);
  assert.ok(await page.isVisible('#language'));
  assert.deepEqual(requests,[]);
});
