import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {tsImport} from 'tsx/esm/api';
const {verify} = await tsImport('../src/areas/verify.ts',import.meta.url);

// The release operator supplies trusted review records separately from PR data.
export function reviewChange(state,change,reviewers) {
  const {issue,pr,linkedIssue,base,version,time,reviewer,author,decision,reason}=change;
  if (base!==state.version) throw Error('Stale base');
  if (![issue,pr].every(n=>Number.isSafeInteger(n)&&n>0) || linkedIssue!==issue ||
      !author || reviewer===author || !reviewers.includes(reviewer) || !Number.isFinite(Date.parse(time)) ||
      !['approve','reject','rollback'].includes(decision) || decision!=='approve' && !reason?.trim() ||
      !version || version===base || state.history.some(h=>h.pr===pr)) throw Error('Invalid review');
  if (decision==='rollback' && !state.history.some(h=>h.base===version && h.decision!=='reject'))
    throw Error('Unknown rollback');
  return {version:decision==='reject'?base:version,history:[...state.history,change]};
}

export function buildArea(input,rejected=[],approval) {
  const candidate=verify({...input,schema:1,channel:'preview'},rejected);
  if (!approval) return candidate;
  const {state,change,reviewers}=approval;
  const next=reviewChange(state,change,reviewers);
  if (change.decision==='reject' || rejected.length || next.version!==candidate.version ||
      change.area!==candidate.id || change.digest!==describeArea(candidate).sha256)
    throw Error('Unapproved payload');
  return {...candidate,channel:'approved',history:next.history};
}

export function describeArea(pack) {
  const {id,name,version,channel,source,license,checked}=pack;
  const bytes=Buffer.from(JSON.stringify(pack));
  const sha256=createHash('sha256').update(bytes).digest('hex');
  return {id,name,version,channel,source,license,checked,bytes:bytes.length,sha256,
    path:'/areas/'+id+'-'+sha256+'.json'};
}

export async function buildAreas(approvals={}) {
  await mkdir('dist/areas',{recursive:true});
  const manifest=[];
  for (const id of ['khao-yai','doi-inthanon']) {
    const rejected=[];
    const pack=buildArea(JSON.parse(await readFile('data/'+id+'.json','utf8')),rejected,approvals[id]);
    if (pack.id!==id || rejected.length) throw Error('Quarantine '+id+' '+JSON.stringify(rejected));
    const metadata=describeArea(pack);
    manifest.push(metadata);
    await writeFile('dist'+metadata.path,JSON.stringify(pack));
  }
  await writeFile('dist/areas/manifest.json',JSON.stringify(manifest));
}
