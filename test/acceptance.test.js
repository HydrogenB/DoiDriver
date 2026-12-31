import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkAcceptance, parseEvidence, validIds } from '../scripts/check-acceptance.mjs';

const grid = parseEvidence(readFileSync('docs/qa/phase-1.csv','utf8'));
const complete = grid.map(r => r.status === 'NA' ? r : {
  ...r, status:'PASS', build:'abc1234', device:'physical:Model 9', os:'OS 12',
  browser:'Browser 8', dataVersion:'v12', network:'offline', evidence:'qa/run-1.png', reason:''
});

test('acceptance covers the complete O23 matrix, excluding held and deferred stories', () => {
  assert.deepEqual([validIds.size,validIds.has('47A'),validIds.has('19B'),validIds.has('28C')],[126,false,false,false]);
  assert.equal(grid.length,630);
  assert.deepEqual(checkAcceptance(complete),[]);
  assert.ok(checkAcceptance([{...complete[0],status:'BLOCKED',reason:'pending review'},...complete.slice(1)]).some(e => e.includes('BLOCKED')));
  assert.ok(checkAcceptance(complete.slice(1)).some(e => e.includes('01A')));
  assert.ok(checkAcceptance([...complete,complete[0]]).some(e => e.includes('duplicate')));
});

test('acceptance rejects missing proof, simulations, invalid scope and unresolved outcomes', () => {
  for (const patch of [
    {evidence:''},{device:'emulator'},{device:'Model 9'},{device:'physical:unknown'},{device:'physical:iPhone Simulator'},
    {evidence:'qa/playwright/report.html'},{os:' '},{network:'unknown'},{status:'FAIL'},
    {status:'NA',reason:'no device'},{status:'PASSED'},{platform:'web'},{ac:'47A'}
  ]) {
    const rows = [...complete];
    rows[0] = {...rows[0],...patch};
    assert.ok(checkAcceptance(rows).length,JSON.stringify(patch));
  }
  const excluded = complete.find(r => r.ac==='26A' && r.platform==='android');
  assert.equal(excluded.status,'NA');
  assert.ok(checkAcceptance(complete.map(r => r===excluded ? {...r,reason:''} : r)).length);
});

test('acceptance CSV preserves quoted fields and rejects malformed input', () => {
  const header = 'ac,platform,build,device,os,browser,dataVersion,network,status,evidence,reason';
  assert.equal(parseEvidence(header+'\r\n01A,ios,,,,,,,BLOCKED,,"a, ""b"""')[0].reason,'a, "b"');
  assert.throws(()=>parseEvidence(header+'\n01A,ios'));
  assert.throws(()=>parseEvidence('ac,platform\n01A,ios'));
});

test('26B allows a simulated GPS route on hardware and rejects simulated hardware', () => {
  const rows = patch => complete.map(r => r.ac==='26B' && r.platform==='ios' ? {
    ...r, device:'physical:iPhone 15', os:'iOS 18', browser:'WKWebView 18',
    evidence:'qa/26B-simulated-route.mp4', reason:'จำลองเส้นทางต่อเนื่องบนเครื่องจริง', ...patch
  } : r);
  assert.deepEqual(checkAcceptance(rows({})),[]);
  assert.deepEqual(checkAcceptance(rows({evidence:'qa/เส้นทางจำลอง.mp4',reason:'mock GPS'})),[]);
  for (const patch of [
    {device:'physical:iPhone Simulator'}, {reason:'simulated device'},
    {evidence:'qa/ios-simulator.mp4'}, {reason:'ทดสอบบนอุปกรณ์จำลอง'}
  ]) assert.deepEqual(checkAcceptance(rows(patch)),['26B/ios physical evidence required']);
});
