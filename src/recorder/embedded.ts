// Only loaded by the native singleton. Every dispatch runs in one native SQLite
// transaction. The SQL binding returns a JSON array of single-column strings.
import {initialState, reduceFix} from '../core/fixes';
import type {Fix, State, Trip, Segment} from '../core/model';

declare function sql(query:string, parameters:string):string;
type Command = {
  op:string; id:string; requestId:string; uuid:string; now:number; source:'android'|'ios';
  areas?:import('../areas/install').AreaVersion[];
  token:string; fixes:Fix[]; segments:Segment[]; trip:Trip; seq:number; segmentCount:number; lastUTC:number; core:State;
  generation:string; fix:Fix; afterSeq:number; reason:string;
};
type Row = Trip & {areas?:Command['areas'];seq:number; lastUTC:number|null; error?:string};

function run(query:string,...args:(string|number)[]):string[] {
  return JSON.parse(sql(query,JSON.stringify(args.map(String))));
}
const json = JSON.stringify;
const parse = (s:string) => JSON.parse(s);
function read(id:string):Row {
  const [value] = run('SELECT data FROM trips WHERE id=?',id);
  if (!value) throw Error('trip missing');
  return parse(value);
}
// Empty trips have no history row. Preserve the permission reason until the UI polls.
let deniedBeforeFix:string|undefined;
function close(row:Row, end:number|null, error?:string) {
  deniedBeforeFix = !row.seq && error==='permission' ? row.id : undefined;
  run('DELETE FROM writer');
  if (!row.seq) run('DELETE FROM trips WHERE id=?',row.id);
  else run('UPDATE trips SET data=? WHERE id=?',
    json({...row,state:error?'interrupted':'stopped',endedUTC:end,error}),row.id);
}
function append(active:Row,owner:{resume:boolean},c:Command) {
  const {id,seq} = active;
  const state:State = parse(run('SELECT core FROM trips WHERE id=?',id)[0]);
  const last = state.last;
  const next = reduceFix(state,{...c.fix,tripId:id,seq:seq+1,
    segmentId:(last?.segmentId ?? 0)+(!last||owner.resume?1:0)});
  const fix = next.accepted;
  if (!fix) return;
  if (fix.segmentId!==last?.segmentId) {
    const reason = !last?'start':owner.resume?'resume':fix.utcMs<last.utcMs?'rollback':'gap';
    run('INSERT INTO segments VALUES(?,?,?)',id,fix.segmentId,json({id:fix.segmentId,tripId:id,reason}));
    if (owner.resume) run('UPDATE writer SET data=?',json({...owner,resume:false}));
  }
  run('INSERT INTO fixes VALUES(?,?,?)',id,fix.seq,json(fix));
  run('UPDATE trips SET data=?,core=? WHERE id=?',
    json({...active,seq:fix.seq,lastUTC:fix.utcMs}),json(next),id);
  return next.metrics;
}
// This fence lives outside SQLite so a rollback cannot re-enable the writer.
// If the runtime itself is lost, boot reconciles the abandoned generation.
let stoppedGeneration:string|undefined;
function execute(c:Command) {
  if (c.op==='boot') {
    // Use a regular staging table because Android may pool SQLite connections.
    run('CREATE TABLE IF NOT EXISTS staging(token TEXT,kind TEXT,n INTEGER,data TEXT,PRIMARY KEY(token,kind,n))');
    run('DELETE FROM staging');
    run('CREATE TABLE IF NOT EXISTS trips(id TEXT PRIMARY KEY,data TEXT NOT NULL,core TEXT NOT NULL)');
    run('CREATE TABLE IF NOT EXISTS writer(slot INTEGER PRIMARY KEY CHECK(slot=1),data TEXT NOT NULL)');
    run('CREATE TABLE IF NOT EXISTS requests(key TEXT PRIMARY KEY,id TEXT NOT NULL)');
    run('CREATE TABLE IF NOT EXISTS fixes(id TEXT,seq INTEGER,data TEXT NOT NULL,PRIMARY KEY(id,seq))');
    run('CREATE TABLE IF NOT EXISTS segments(id TEXT,number INTEGER,data TEXT NOT NULL,PRIMARY KEY(id,number))');
  }
  const [token] = run('SELECT data FROM writer');
  const owner = token ? parse(token) : null;
  let active = owner ? read(owner.id) : null;
  if (active && owner.generation===stoppedGeneration) {
    close(active,null,'storage');
    active = null;
  }
  switch (c.op) {
    case 'boot':
    case 'interrupt':
      if (active && (c.op==='boot'||owner.generation===c.generation))
        close(active,null,c.reason||'interrupted');
      break;
    case 'status':
      return {tripId:active?.id ?? null,seq:active?.seq ?? 0,areas:active?.areas,deniedBeforeFix};
    case 'start': {
      if (!c.requestId) throw Error('missing request');
      const [prior] = run('SELECT id FROM requests WHERE key=?',c.requestId);
      if (prior) return {tripId:prior};
      if (active) throw Error('active');
      const id = c.id || c.uuid;
      if (c.id) {
        const row = read(id);
        if (row.state!=='interrupted') throw Error('not interrupted');
        run('UPDATE trips SET data=? WHERE id=?',json({...row,state:'recording',error:undefined}),id);
      } else {
        run('INSERT INTO trips VALUES(?,?,?)',id,json({id,seq:0,startedUTC:c.now,endedUTC:null,
          state:'recording',schemaVersion:1,source:c.source,lastUTC:null,areas:c.areas}),json(initialState()));
      }
      run('INSERT INTO writer VALUES(1,?)',json({id,generation:c.uuid,resume:Boolean(c.id)}));
      run('INSERT INTO requests VALUES(?,?)',c.requestId,id);
      return {tripId:id,generation:c.uuid};
    }
    case 'location': {
      if (!active || owner.generation!==c.generation) break;
      const metrics=append(active,owner,c);
      return metrics ? {distance:metrics.distance,altitude:metrics.altitude,kmh:metrics.kmh} : {};
    }
    case 'stop':
      if (active && active.id===c.id) {
        stoppedGeneration = owner.generation;
        close(active,c.now);
        return {stopped:true};
      }
      break;
    case 'closeInterrupted': {
      const interrupted = read(c.id);
      if (interrupted.state==='interrupted') run('UPDATE trips SET data=? WHERE id=?',
        json({...interrupted,state:'stopped',endedUTC:interrupted.lastUTC}),c.id);
      break;
    }
    case 'importPage':
      c.fixes.forEach(f=>run('INSERT INTO staging VALUES(?,?,?,?)',c.token,'f',f.seq,json(f)));
      c.segments.forEach(s=>run('INSERT INTO staging VALUES(?,?,?,?)',c.token,'s',s.id,json(s)));
      break;
    case 'importCommit': {
      const {trip,seq,lastUTC,token}=c;
      if (run('SELECT id FROM trips WHERE id=?',trip.id).length) return {inserted:false};
      const count=(kind:string)=>Number(run('SELECT COUNT(*) FROM staging WHERE token=? AND kind=?',token,kind)[0]);
      if (!seq || count('f')!==seq || count('s')!==c.segmentCount ||
          (trip.state!=='stopped' && trip.state!=='interrupted')) throw Error('invalid import');
      run('INSERT INTO trips VALUES(?,?,?)',trip.id,json({...trip,seq,lastUTC}),json(c.core));
      run('INSERT INTO fixes SELECT ?,n,data FROM staging WHERE token=? AND kind=?',trip.id,token,'f');
      run('INSERT INTO segments SELECT ?,n,data FROM staging WHERE token=? AND kind=?',trip.id,token,'s');
      return {inserted:true};
    }
    case 'importClear':
      run('DELETE FROM staging WHERE token=?',c.token);
      break;
    case 'remove':
      if (active?.id===c.id) throw Error('active');
      run('DELETE FROM segments WHERE id=?',c.id);
      run('DELETE FROM fixes WHERE id=?',c.id);
      run('DELETE FROM trips WHERE id=?',c.id);
      break;
    case 'list':
      return {trips:run('SELECT data FROM trips').map(parse)
        .sort((a,b)=>b.startedUTC-a.startedUTC)};
    case 'readTrip':
      return {trip:read(c.id),segments:run('SELECT data FROM segments WHERE id=? ORDER BY number',c.id).map(parse)};
    case 'changes':
    case 'page':
      if (c.op==='changes' && active?.id!==c.id) return {fixes:[]};
      return {fixes:run('SELECT data FROM fixes WHERE id=? AND seq>? ORDER BY seq LIMIT 256',
        c.id,c.afterSeq).map(parse)};
    default: throw Error('unknown operation');
  }
  return {};
}
export function dispatch(input:string) {
  return json(execute(parse(input)));
}
