import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const coverage = readFileSync(new URL('../docs/superpowers/plans/2026-12-31-doidriver-coverage.csv',import.meta.url),'utf8');
const ids = coverage.trim().split(/\r?\n/).slice(1).map(line => line.split(',',3)[2]);
export const validIds = new Set(ids);
const stories = Array.from({length:49},(_,i)=>i+1).filter(n => !(n>=19 && n<=23) && n!==28 && n!==47);
if (ids.length!==126 || stories.some(n => [...'ABC'].some(letter=>!validIds.has(String(n).padStart(2,'0')+letter)))) {
  throw Error('Coverage differs from O23');
}

const platforms = ['safari-ios','chrome-android','desktop-web','ios','android'];
const header = 'ac,platform,build,device,os,browser,dataVersion,network,status,evidence,reason';
const columns = header.split(',');

// Evidence records occupy one line. Allow embedded commas and escaped quotes.
export function parseEvidence(csv) {
  const [first,...lines] = csv.replace(/^\uFEFF/,'').replace(/\r?\n$/,'').split(/\r?\n/);
  if (first!==header) throw Error('Invalid G3 header');
  return lines.map((line,i)=>{
    const fields = [];
    const field = /(?:"((?:[^"]|"")*)"|([^",]*)),/y;
    const input = line+',';
    while (field.lastIndex<input.length) {
      const match = field.exec(input);
      if (!match) throw Error('Malformed CSV line '+(i+2));
      fields.push((match[1]?.replaceAll('""','"') ?? match[2]).trim());
    }
    if (fields.length!==columns.length) throw Error('Column count on line '+(i+2));
    return Object.fromEntries(columns.map((key,j)=>[key,fields[j]]));
  });
}

export function exclusion(ac,platform) {
  if (ac.startsWith('26') && platform!=='ios') return 'iOS app only';
  if (ac.startsWith('27') && platform!=='android') return 'Android app only';
  if ((ac.startsWith('25') || ac==='04B') && ['ios','android'].includes(platform)) return 'Web only';
  return '';
}

const present = value => typeof value==='string' && !/^(?:-|n\/?a|none|null|unknown|pending|tbd|todo)?$/i.test(value.trim());
const simulatedPlatform = /emulat|simulat|playwright|headless|automated|synthetic|mock|virtual device|จำลอง/i;

// 26B requires a simulated route. In notes and paths, distinguish that input
// from evidence produced by a simulator or an automated browser run.
const simulatedRun = /simulator|emulator|playwright|headless|automated|(?:simulated|emulated|virtual|mock|synthetic)[-_ ]+(?:device|phone|iphone|ipad|android|hardware)|(?:อุปกรณ์|เครื่อง|โทรศัพท์|โปรแกรม)จำลอง/i;

export function checkAcceptance(rows) {
  const issues = [];
  const seen = new Set();
  for (const row of rows) {
    const {ac,platform,status,reason,device,evidence} = row;
    const key = ac+'/'+platform;
    if (!validIds.has(ac) || !platforms.includes(platform)) {
      issues.push(key+' invalid AC or platform');
      continue;
    }
    if (seen.has(key)) issues.push(key+' duplicate');
    seen.add(key);
    if (exclusion(ac,platform)) {
      if (status!=='NA' || !present(reason)) issues.push(key+' requires NA and reason');
      continue;
    }
    if (status!=='PASS') {
      issues.push(key+' '+(status || 'missing status'));
      if (!present(reason)) issues.push(key+' reason required');
      continue;
    }
    for (const field of ['build','device','os','browser','dataVersion','network','evidence']) {
      if (!present(row[field])) issues.push(key+' missing '+field);
    }
    if (typeof device!=='string' || !device.startsWith('physical:') || !present(device.slice(9)) ||
        [device,row.os,row.browser].some(v=>simulatedPlatform.test(v)) ||
        [evidence,reason].some(v=>simulatedRun.test(v))) {
      issues.push(key+' physical evidence required');
    }
  }
  for (const ac of validIds) for (const platform of platforms) {
    if (!seen.has(ac+'/'+platform)) issues.push(ac+'/'+platform+' missing');
  }
  return issues;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const rows = parseEvidence(readFileSync(process.argv[2] ?? new URL('../docs/qa/phase-1.csv',import.meta.url),'utf8'));
  const issues = checkAcceptance(rows);
  console.log(validIds.size+' AC, '+rows.length+' rows, '+issues.length+' issues');
  if (issues.length) {
    console.error(issues.join('\n'));
    process.exitCode = 1;
  }
}
