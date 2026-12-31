import {locale} from '../i18n';
import {registerPlugin} from '@capacitor/core';
import {initialState,reduceFix} from '../core/fixes';
import type {Fix, State, Trip} from '../core/model';
import type {RecorderPort,Status,TripSnapshot} from './web';

type Bridge = {execute(args:Record<string,unknown>):Promise<unknown>};
type Event = {attached?:string;state?:State;received?:number;more?:boolean;error?:string};
export const plugin = registerPlugin<Bridge>('DoiRecorder');

class NativeRecorder implements RecorderPort {
  private state = initialState();
  private active:string|null = null;
  private uncertain = false;
  private pending?:Promise<void>;
  constructor(private bridge:Bridge,private emit:(event:Event)=>void) {}
  get needsSync() {return this.uncertain || !!this.active;}
  get recording() {return this.active;}
  private call<T>(op:string,args:Record<string,unknown>={}) {
    return this.bridge.execute({op,...args}) as Promise<T>;
  }
  status() {return this.call<Status & {deniedBeforeFix?:string;areas?:import('../areas/install').AreaVersion[]}>('status');}
  async list() {return (await this.call<{trips:Trip[]}>('list')).trips;}
  async remove(id:string,confirmed:boolean) {if (confirmed) await this.call('remove',{id});}
  async closeInterrupted(id:string) {await this.call('closeInterrupted',{id});}
  private async pages(id:string,afterSeq:number,end:number,op:string) {
    const fixes:Fix[] = [];
    while (afterSeq<end) {
      const page = await this.call<{fixes:Fix[]}>(op,{id,afterSeq});
      if (!page.fixes.length) throw Error('missing page');
      for (const fix of page.fixes) {
        if (fix.tripId!==id || fix.seq!==++afterSeq) throw Error('invalid sequence');
        fixes.push(fix);
        if (afterSeq===end) break;
      }
    }
    return fixes;
  }
  async changes(afterSeq:number) {
    const {tripId,seq} = await this.status();
    return tripId ? this.pages(tripId,afterSeq,seq,'changes') : [];
  }
  async readTrip(id:string):Promise<TripSnapshot> {
    const {trip,segments} = await this.call<{trip:Trip & {seq:number};segments:TripSnapshot['segments']}>('readTrip',{id});
    return {trip,segments,fixes:await this.pages(id,0,trip.seq,'page')};
  }
  async insertTrip({trip,segments,fixes}:TripSnapshot) {
    const token=crypto.randomUUID();
    try {
      for (let i=0;i<fixes.length;i+=256) {
        await this.call('importPage',{token,fixes:fixes.slice(i,i+256),segments:segments.slice(i,i+256)});
      }
      const result=await this.call<{inserted:boolean}>('importCommit',{
        token,trip,seq:fixes.length,segmentCount:segments.length,lastUTC:fixes[fixes.length-1].utcMs,
        core:trip.state==='interrupted'?fixes.reduce(reduceFix,initialState()):initialState()
      });
      return result.inserted;
    } finally {await this.call('importClear',{token});}
  }
  async attach() {
    this.uncertain = true;
    this.active = (await this.status()).tripId;
    this.uncertain = false;
    this.state = initialState();
    if (this.active) await this.heartbeat();
  }
  async start(requestId:string,id?:string,areas?:import('../areas/install').AreaVersion[]) {
    // An older status poll must not clear this attempt's recovery flag.
    await this.pending?.catch(()=>{});
    // A rejected response can still have committed. Keep polling from an idle
    // UI until the native writer is known, without sending a second start.
    this.uncertain = true;
    const {tripId,generation} = await this.call<{tripId:string;generation?:string}>('start',{requestId,id,areas,language:locale});
    if (this.active!==tripId && (generation || (await this.status()).tripId===tripId)) {
      this.active = tripId;
      this.state = initialState();
    }
    this.uncertain = false;
    return tripId;
  }
  resume(id:string) {return this.start(crypto.randomUUID(),id);}
  async stop(id:string) {
    await this.call('stop',{id});
    if (this.active===id) this.active = null;
    // A stopped trip can disappear between a concurrent status and changes call.
    await this.pending?.catch(()=>{});
  }
  heartbeat() {
    if (!this.pending) this.pending = this.poll().finally(()=>{this.pending=undefined;});
    return this.pending;
  }
  private async poll() {
    let id = this.active;
    if (!this.needsSync) return;
    const {tripId,seq,deniedBeforeFix} = await this.status();
    if (id!==this.active) return;
    this.uncertain = false;
    if (!id) {
      if (!tripId) return;
      this.active = id = tripId;
      this.state = initialState();
      this.emit({attached:id});
    }
    if (id!==tripId) {
      const row = (await this.list()).find(t=>t.id===id) as (Trip & {error?:string})|undefined;
      if (id!==this.active) return;
      this.active = null;
      this.emit({error:deniedBeforeFix===id ? 'permission' : row?.error || 'interrupted'});
      return;
    }
    for (const fix of await this.pages(id,this.state.last?.seq ?? 0,seq,'changes')) {
      if (this.active!==id) break;
      await this.onLocation(fix,fix.seq<seq);
    }
  }
  // UI projection only. SQLite commits and filtering happen before this callback.
  async onLocation(fix:Fix,more=false):Promise<void> {
    const state = reduceFix(this.state,fix);
    if (!state.accepted || fix.tripId!==this.active) return;
    this.state = state;
    this.emit({state,more,received:performance.now()-Math.max(0,Date.now()-fix.utcMs)});
  }
}
export function createNativeRecorder(bridge=plugin,emit:(event:Event)=>void=()=>{}) {
  return new NativeRecorder(bridge,emit);
}
