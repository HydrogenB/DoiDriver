import {initialState, reduceFix} from '../core/fixes';
import type {Trip, Fix, Segment, State} from '../core/model';
import {atomic, interrupt, range, type Store, type Active, type Row} from '../storage/web';
import {legacyKey, type LegacyTrip} from '../storage/legacy';

export type Status = {tripId: string|null; seq: number};
export type TripSnapshot = {obd?:import('../obd/protocol').Reading[]; trip: Trip; fixes: Fix[]; segments: Segment[]; legacy?: LegacyTrip};
export interface RecorderPort {
  start(requestId: string): Promise<string>;
  stop(tripId: string): Promise<void>;
  status(): Promise<Status>;
  changes(afterSeq: number): Promise<Fix[]>;
  readTrip(id: string): Promise<TripSnapshot>;
}

export const fresh = (received: number|null, now: number) =>
  received !== null && now - received < 16000;

export function gapTip(db: Store, id: string, gap: number, available: boolean, warning: boolean) {
  if (!available || warning || gap < 30000) return Promise.resolve(0);
  return atomic(db,async tx => {
    const trips = tx.objectStore('trips');
    const row = await trips.get(id);
    if (!row || row.tipped || row.state !== 'recording') return 0;
    await trips.put({...row,tipped:true});
    return 5000;
  });
}

type Session = Active & {watch?: number; state: State; segment: number; accepting: boolean};
type Event = {id:string; state?:State; received?:number; error?:'storage'|'permission'|'lost'|'signal'};
const owns = (active: Active|undefined, token: Active) =>
  active?.writer === token.writer && active.generation === token.generation && active.id === token.id;

export class WebRecorder implements RecorderPort {
  private writer = crypto.randomUUID();
  private session?: Session;
  private queue = Promise.resolve();
  constructor(private db: Store, private geo = navigator.geolocation,
    private emit: (event:Event) => void = () => {}, private now = Date.now) {}

  private enqueue<T>(work: () => Promise<T>) {
    const promise = this.queue.then(work);
    this.queue = promise.then(() => {}, () => {});
    return promise;
  }
  flush() { return this.queue; }
  get recording() { return this.session?.id ?? null; }

  async status(): Promise<Status> {
    return atomic(this.db,async tx => {
      const active = await tx.objectStore('active').get('current');
      if (!active) return {tripId:null,seq:0};
      const row = (await tx.objectStore('trips').get(active.id))!;
      if (this.now() - active.heartbeat >= 45000 && (!this.session || !owns(active,this.session))) {
        await interrupt(tx,row);
        return {tripId:null,seq:0};
      }
      return {tripId:row.id,seq:row.seq};
    });
  }

  async changes(afterSeq: number) {
    const tx = this.db.transaction(['active','fixes']);
    const active = await tx.objectStore('active').get('current');
    return active ? tx.objectStore('fixes').getAll(range(active.id,afterSeq)) : [];
  }

  async readTrip(id: string): Promise<TripSnapshot> {
    const tx = this.db.transaction(['trips','fixes','segments','legacy']);
    const trip = await tx.objectStore('trips').get(id);
    if (!trip) throw Error('trip missing');
    const fixes = await tx.objectStore('fixes').getAll(range(id));
    const segments = await tx.objectStore('segments').getAll(range(id));
    const legacy = await tx.objectStore('legacy').get(id);
    return {trip,fixes,segments,legacy};
  }
  insertTrip({trip,segments,fixes}:TripSnapshot) {
    return atomic(this.db,async tx=>{
      const rows=tx.objectStore('trips');
      if (await rows.get(trip.id)) return false;
      await rows.add({...trip,seq:fixes.length,segment:segments.length,lastUTC:fixes[fixes.length-1].utcMs});
      for (const s of segments) await tx.objectStore('segments').add(s);
      for (const f of fixes) await tx.objectStore('fixes').add(f);
      return true;
    });
  }
  async list() {
    return (await this.db.getAll('trips')).sort((a,b) => (b.startedUTC ?? 0)-(a.startedUTC ?? 0));
  }
  async remove(id:string,confirmed:boolean,storage?:Pick<Storage,'getItem'|'removeItem'>) {
    if (!confirmed) return;
    await atomic(this.db,async tx => {
      const trips = tx.objectStore('trips');
      if ((await trips.get(id))?.state === 'recording') throw Error('active');
      if (id===legacyKey) {
        const saved=await tx.objectStore('legacy').get(id);
        if (saved) {
          // Keep the migrated copy retryable if the original cannot be safely removed.
          try {
            const source=storage ?? localStorage;
            const raw=source.getItem(id);
            if (raw!==null) {
              if (JSON.stringify(JSON.parse(raw))!==JSON.stringify(saved)) throw Error('changed');
              source.removeItem(id);
              if (source.getItem(id)!==null) throw Error('retained');
            }
          } catch { throw Error('legacyCleanup'); }
        }
      }
      await trips.delete(id);
      await tx.objectStore('legacy').delete(id);
      await tx.objectStore('fixes').delete(range(id));
      await tx.objectStore('segments').delete(range(id));
    });
  }
  closeInterrupted(id:string) {
    return atomic(this.db,async tx => {
      const trips = tx.objectStore('trips');
      const row = await trips.get(id);
      if (row?.state === 'interrupted') await trips.put({...row,state:'stopped',endedUTC:row.lastUTC});
    });
  }

  start(requestId:string) { return this.begin(requestId); }
  resume(id:string) { return this.begin(crypto.randomUUID(),id); }
  private begin(requestId:string, resume?:string) {
    return this.enqueue(async () => {
      const key = 'start:' + requestId;
      const token: Active = {id:resume ?? crypto.randomUUID(),writer:this.writer,
        generation:crypto.randomUUID(),heartbeat:this.now()};
      const result = await atomic(this.db,async tx => {
        const requests = tx.objectStore('requests');
        const prior = await requests.get(key);
        if (prior) return {prior};
        const active = tx.objectStore('active');
        if (await active.get('current')) throw Error('active');
        const trips = tx.objectStore('trips');
        const row: Row|undefined = resume ? await trips.get(resume) : {
          id:token.id,source:'web',schemaVersion:1,state:'recording',seq:0,segment:0,
          startedUTC:this.now(),endedUTC:null,lastUTC:null
        };
        if (!row || (resume && row.state !== 'interrupted')) throw Error('not interrupted');
        await trips.put({...row,state:'recording'});
        await active.put(token,'current');
        await requests.add(token.id,key);
        return {row};
      });
      if (result.prior) return result.prior;
      const s = this.session = {...token,state:initialState(),segment:result.row!.segment+1,accepting:true} as Session;
      try {
        if (resume) s.state = (await this.readTrip(resume)).fixes.reduce(reduceFix,initialState());
        s.watch = this.geo.watchPosition(p => {
          if (!s.accepting) return;
          const received = performance.now();
          void this.enqueue(() => this.append(s,p,received));
        }, e => {
          if (!s.accepting) return;
          if (e.code === 1) {
            s.accepting = false;
            void this.enqueue(() => this.fail(s,'permission'));
          } else this.emit({id:s.id,error:'signal'});
        },{enableHighAccuracy:true,maximumAge:0,timeout:18000});
      } catch (error) {
        await this.fail(s,'permission');
        throw error;
      }
      return token.id;
    });
  }

  private async append(s:Session,p:GeolocationPosition,received:number) {
    if (s !== this.session) return;
    const c = p.coords;
    const state = reduceFix(s.state,{
      tripId:s.id,seq:(s.state.last?.seq ?? 0)+1,segmentId:s.segment,
      lat:c.latitude,lon:c.longitude,utcMs:p.timestamp,accuracyM:c.accuracy,
      altitudeM:c.altitude,altitudeRef:'WGS84',verticalAccuracyM:c.altitudeAccuracy,
      speedMps:c.speed,headingDeg:c.heading
    });
    const fix = state.accepted;
    if (!fix) return;
    try {
      const written = await atomic(this.db,async tx => {
        const active = tx.objectStore('active');
        const token = await active.get('current');
        if (!token || !owns(token,s)) return false;
        const trips = tx.objectStore('trips');
        const row = (await trips.get(s.id))!;
        if (row.seq !== fix.seq-1) throw Error('sequence conflict');
        if (row.segment !== fix.segmentId) {
          const reason = !row.seq ? 'start' : s.segment > row.segment ? 'resume' :
            fix.utcMs < row.lastUTC! ? 'rollback' : 'gap';
          await tx.objectStore('segments').add({id:fix.segmentId,tripId:s.id,reason});
        }
        await tx.objectStore('fixes').add(fix);
        await trips.put({...row,seq:fix.seq,segment:fix.segmentId,lastUTC:fix.utcMs});
        await active.put({...token,heartbeat:this.now()},'current');
        return true;
      });
      if (!written) return this.fail(s,'lost');
    } catch { return this.fail(s,'storage'); }
    s.state = state;
    s.segment = fix.segmentId;
    this.emit({id:s.id,state,received});
  }

  heartbeat() {
    const s = this.session;
    if (!s?.accepting) return;
    return this.enqueue(async () => {
      if (s !== this.session) return;
      try {
        const held = await atomic(this.db,async tx => {
          const store = tx.objectStore('active');
          const token = await store.get('current');
          if (!token || !owns(token,s)) return false;
          await store.put({...token,heartbeat:this.now()},'current');
          return true;
        });
        if (!held) await this.fail(s,'lost');
      } catch { await this.fail(s,'storage'); }
    });
  }

  private release(s:Session) {
    s.accepting = false;
    if (s.watch !== undefined) this.geo.clearWatch(s.watch);
    this.session = undefined;
  }
  private async fail(s:Session,error:Event['error']) {
    if (this.session !== s) return;
    this.release(s);
    try {
      await atomic(this.db,async tx => {
        if (owns(await tx.objectStore('active').get('current'),s))
          await interrupt(tx,(await tx.objectStore('trips').get(s.id))!);
      });
    } catch { error = 'storage'; } // Expiry handles an unavailable database on reopen.
    this.emit({id:s.id,error});
  }

  stop(id:string) {
    const s = this.session;
    if (!s || s.id !== id) return this.flush();
    s.accepting = false;
    return this.enqueue(async () => {
      if (this.session !== s) return;
      try {
        await atomic(this.db,async tx => {
          const active = tx.objectStore('active');
          if (!owns(await active.get('current'),s)) return;
          const trips = tx.objectStore('trips');
          const row = (await trips.get(id))!;
          if (row.seq) await trips.put({...row,state:'stopped',endedUTC:this.now()});
          else await trips.delete(id);
          await active.delete('current');
        });
        this.release(s);
      } catch (error) {
        await this.fail(s,'storage');
        throw error;
      }
    });
  }
}
