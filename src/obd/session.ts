import {open,type Device,type Link} from './link';
import {addRate,emptyFuel,insights,type FuelTotal,command,decode,discover,readMazdaAtf,type Key,type Reading} from './protocol';
import {append,recordedFuel} from './store';
import {addSignal,isTemperature,type SignalHistory} from './signals';

export function load<T>(key:string,value:T):T{
 try{return JSON.parse(localStorage.getItem('doi-obd-'+key)??'null')??value;}catch{return value;}
}
export function save(key:string,value:unknown){
 try{localStorage.setItem('doi-obd-'+key,JSON.stringify(value));}catch{/* Session remains usable without preferences. */}
}
type Status='idle'|'connecting'|'checking'|'disconnecting'|'connected'|'lost'|'noECU'|'unsupported'|'permission'|'error';
type Snapshot={trip:string,tripFuel:FuelTotal,connectionFuel:FuelTotal,status:Status,device?:Device,signals:SignalHistory,
 supported:Key[],values:Partial<Record<Key,Reading>>,storageError?:boolean,retrying:boolean};
let state:Snapshot={trip:'',tripFuel:emptyFuel(),connectionFuel:emptyFuel(),status:'idle',supported:[],values:{},signals:{},retrying:false};
const listeners=new Set<()=>void>();
export const snapshot=()=>state;
export function subscribe(cb:()=>void){listeners.add(cb);return ()=>{listeners.delete(cb);};}
function emit(change:Partial<Snapshot>){state={...state,...change};listeners.forEach(cb=>cb());}
let current:Link|undefined,epoch=0,retry=0,trip='',booted=false;
let opening:Promise<Link|undefined>|undefined;
let connectionDevice:Device|undefined;
let writes=Promise.resolve();
export function recording(id:string){
 if(trip===id)return writes;
 trip=id;
 emit({trip,tripFuel:emptyFuel(),storageError:false});
 if(id){
  writes=writes.then(async()=>{
   const rows=await recordedFuel(id);
   if(trip===id&&rows.length)emit({tripFuel:{...insights(rows),last:undefined}});
  }).catch(()=>emit({storageError:true}));
 }
 return writes;
}
export function profiles(){return load<Device[]>('profiles',[]);}
export const lastDevice=()=>load<Device|null>('last',null)??profiles()[0];
const atfSetting=(device:Device)=>'mazda-atf-'+device.kind+':'+device.id;
let nextAtf=0;
export function enableMazdaAtf(enabled:boolean){
 if(state.status!=='connected'||!state.device)return;
 // Web Serial has no persistent adapter identity.
 if(state.device.kind!=='serial')save(atfSetting(state.device),enabled);
 const supported=state.supported.filter(k=>k!=='atf');
 const values={...state.values},signals={...state.signals};
 delete values.atf;delete signals.atf;
 nextAtf=0;
 emit({supported:enabled?[...supported,'atf']:supported,values,signals});
}
export async function disconnect(){
 if(state.status==='disconnecting')return;
 const gen=++epoch;clearTimeout(retry);
 const pending=opening;
 const old=current;current=undefined;
 connectionDevice=undefined;
 save('last',null);
 emit({status:old||pending?'disconnecting':'idle',device:undefined,supported:[],values:{},signals:{},retrying:false,
  connectionFuel:{...state.connectionFuel,last:undefined},tripFuel:{...state.tripFuel,last:undefined}});
 await Promise.allSettled([old?.close(),pending?.then(link=>link?.close())]);
 if(gen===epoch)emit({status:'idle'});
}
export function resume(){
 if(booted)return;
 booted=true;
 const d=load<Device|null>('last',null);
 if(d&&d.kind!=='serial'&&(d.kind!=='ble'||!('bluetooth' in navigator)||'getDevices' in (navigator.bluetooth as object)))void connect(d,false,true);
}
export async function connect(device?:Device,viaSerial=false,recovery=false){
 if(state.status==='connecting'||state.status==='checking'||state.status==='disconnecting'||current)return;
 clearTimeout(retry);
 const gen=++epoch;
 emit({status:'connecting',device,supported:[],values:{},signals:{},retrying:false});
 let link:Link|undefined;
 let live=false;
 try{
  const attempt=open(device,viaSerial).then(transport=>{
   let closed:Promise<void>|undefined;
   return {...transport,close:()=>closed??=Promise.resolve().then(transport.close)};
  });
  opening=attempt;
  try{link=await attempt;}
  finally{if(opening===attempt)opening=undefined;}
  if(gen!==epoch){await link.close();return;}
  current=link;
  const d=link.device;
  emit({status:'checking',device:d});
  const send=async(cmd:string)=>{
   if(!/^(AT(Z|E0|L0|H0|H1|SP0|DPN|SH7E1|SH7DF)|01[0-9A-F]{2}|221E1C)$/.test(cmd))throw Error('unsupported');
   if(gen!==epoch)throw Error('cancel');
   return link!.send(cmd);
  };
  const supported=await discover(send);
  if(gen!==epoch)return;
  const polling:Key[]=[...supported,'atf'];
  const mazda=d.kind!=='serial'&&load<boolean>(atfSetting(d),false)===true;
  nextAtf=0;
  let misses=0;
  while(gen===epoch){
   for(const key of polling){
    if(gen!==epoch)return;
    if(key==='atf'&&(!live||!state.supported.includes('atf')||Date.now()<nextAtf))continue;
    const start=trip;
    const value=key==='atf'?await readMazdaAtf(send):decode(key,await send(command(key)));
    if(gen!==epoch)return;
    if(value===null&&isTemperature(key)&&state.values[key]){
     emit({values:{...state.values,[key]:undefined},signals:{...state.signals,[key]:[]}});
    }
    if(key==='atf'){
     if(!state.supported.includes('atf'))continue;
     nextAtf=Date.now()+(value===null?15000:2000);
     if(value===null)continue;
    }
    if(value!==null){
     if(key!=='atf')misses=0;
     const row={key,value,utcMs:Date.now()};
     if(!live){
      live=true;
      const sameConnection=recovery&&connectionDevice?.id===d.id&&connectionDevice.kind===d.kind;
      connectionDevice=d;
      if(d.kind!=='serial'){
       save('profiles',[d,...profiles().filter(p=>p.id!==d.id||p.kind!==d.kind)].slice(0,12));
       save('last',d);
      }else save('last',null);
      emit({status:'connected',supported:mazda?polling:supported,values:{[key]:row},
       connectionFuel:sameConnection?{...state.connectionFuel,last:undefined}:emptyFuel()});
     }
     if(start&&start===trip&&(key==='fuel'||key==='fuelRate')&&!load('fuel-'+start,null)){
      save('fuel-'+start,{price:load('price',''),tank:load('tank',''),baseline:load('baseline','')});
     }
     if(key==='fuelRate'){
      const speed=state.values.speed;
      emit({connectionFuel:addRate(state.connectionFuel,row,speed)});
      if(start&&start===trip)writes=writes.then(()=>{
       if(start===trip&&gen===epoch&&state.status==='connected')emit({tripFuel:addRate(state.tripFuel,row,speed)});
      });
     }
     emit({values:{...state.values,[key]:row},signals:addSignal(state.signals,row)});
     if(start&&start===trip)writes=writes.then(()=>append(start,[row])).catch(()=>emit({storageError:true}));
    }else{
     if(key==='fuelRate'){
      emit({connectionFuel:{...state.connectionFuel,last:undefined}});
      writes=writes.then(()=>{
       if(start===trip&&gen===epoch)emit({tripFuel:{...state.tripFuel,last:undefined}});
      });
     }
     if(++misses>=supported.length*2)throw Error('noECU');
    }
    await new Promise(resolve=>setTimeout(resolve,90));
   }
  }
 }catch(e){
  if(gen!==epoch)return;
  const connected=live;
  const msg=e instanceof Error?e.message:'';
  const name=e instanceof Error?e.name:'';
  await link?.close().catch(()=>{});
  if(gen!==epoch)return;
  current=undefined;
  const last=link?.device??device;
  const retrying=!!last&&last.kind!=='serial'&&(connected||recovery)&&
   !['NotAllowedError','SecurityError','NotFoundError','AbortError'].includes(name)&&msg!=='unsupported';
  const status=msg==='noECU'||msg==='unsupported'?msg:connected?'lost':name==='NotFoundError'||name==='AbortError'?
   'idle':name==='NotAllowedError'||name==='SecurityError'?'permission':'error';
  emit({status,values:{},supported:[],signals:{},retrying,
   connectionFuel:{...state.connectionFuel,last:undefined},tripFuel:{...state.tripFuel,last:undefined}});
  if(retrying){
   retry=window.setTimeout(()=>{if(gen===epoch)void connect(last,false,true);},15000);
  }
 }
}
