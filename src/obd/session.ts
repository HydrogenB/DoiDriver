import {profileFor,readTransmission} from './transmission';
import {nativeObd,nativeSamples,type NativeStatus} from './android';
import {locale} from '../i18n';
import {open,chooseBle,type Device,type Link} from './link';
import {addFuel,emptyFuel,insights,type FuelTotal,command,detect,pollPlan,type Key,type Reading} from './protocol';
import {append,recordedFuel} from './store';
import {addSignal,type SignalHistory} from './signals';

export function load<T>(key:string,value:T):T{
 try{return JSON.parse(localStorage.getItem('doi-obd-'+key)??'null')??value;}catch{return value;}
}
export function save(key:string,value:unknown){
 try{localStorage.setItem('doi-obd-'+key,JSON.stringify(value));}catch{/* Session remains usable without preferences. */}
}
type Status='idle'|'connecting'|'checking'|'disconnecting'|'connected'|'lost'|'noECU'|'unsupported'|'permission'|'error';
type Snapshot={profile?:string;trip:string,tripFuel:FuelTotal,connectionFuel:FuelTotal,status:Status,device?:Device,signals:SignalHistory,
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
let fuelCursor=0,fuelSpeed:Reading|undefined;
async function syncNativeFuel(id:string){
 if(!nativeObd||!id||trip!==id)return;
 const {rows,cursor}=await nativeSamples(id,fuelCursor,true);
 if(id!==trip||!rows.length)return;
 let tripFuel=state.tripFuel;
 for(const row of rows){
  if(row.key==='speed')fuelSpeed=row;
  tripFuel=addFuel(tripFuel,row,fuelSpeed);
 }
 fuelCursor=cursor;
 emit({tripFuel});
}
export function recording(id:string){
 if(trip===id)return writes;
 trip=id;
 fuelCursor=0;fuelSpeed=undefined;
 emit({trip,tripFuel:emptyFuel(),storageError:false});
 if(id){
  writes=writes.then(async()=>{
   const rows=await recordedFuel(id);
   if(nativeObd&&!load('fuel-'+id,null))save('fuel-'+id,{price:load('price',''),tank:load('tank',''),baseline:load('baseline','')});
   if(trip===id&&rows.length)emit({tripFuel:{...insights(rows),last:undefined}});
   await syncNativeFuel(id);
  }).catch(()=>emit({storageError:true}));
 }
 return writes;
}
export function profiles(){return load<Device[]>('profiles',[]);}
export const lastDevice=()=>load<Device|null>('last',null)??profiles()[0];
const atfSetting=(device:Device)=>'transmission-'+device.kind+':'+device.id;
function savedProfile(d:Device){
 if(d.kind==='serial')return '';
 return profileFor(load<string>(atfSetting(d),''))?.id??'';
}
let nextAtf=0,nextOil=0;
export function selectTransmission(profile:string){
 if(state.status!=='connected'||!state.device||(profile&&!profileFor(profile)))return;
 if(nativeObd)void nativeObd.configure({token:nativeToken,profile}).catch(()=>{void refreshAndroid();});
 if(state.device.kind!=='serial')save(atfSetting(state.device),profile);
 const supported=state.supported.filter(k=>k!=='atf');
 const values={...state.values},signals={...state.signals};
 delete values.atf;delete signals.atf;
 nextAtf=0;nextOil=0;
 emit({profile,supported:profile?[...supported,'atf']:supported,values,signals});
}
export async function disconnect(){
 if(state.status==='disconnecting')return;
 const gen=++epoch;clearTimeout(retry);
 clearTimeout(refreshTimer);
 const pending=opening;
 const old=current;current=undefined;
 connectionDevice=undefined;
 save('last',null);
 emit({status:old||pending||nativeObd?'disconnecting':'idle',device:undefined,supported:[],values:{},signals:{},retrying:false,
  connectionFuel:{...state.connectionFuel,last:undefined},tripFuel:{...state.tripFuel,last:undefined}});
 if(nativeObd){
  try{await nativeObd.stop();nativeToken='';nativeCursor=0;monitor=false;}
  catch{emit({status:'error'});return;}
 }
 await Promise.allSettled([old?.close(),pending?.then(link=>link?.close())]);
 if(gen===epoch)emit({status:'idle'});
}
let nativeToken='',stream='',nativeCursor=0,refreshTimer=0,reading=false,monitor=false;
function acceptAndroid(s:NativeStatus){
 const same=stream===s.stream&&nativeToken===s.token;
 const live=s.status==='connected';
 const values:Snapshot['values']=live&&same?{...state.values}:{};
 let signals:SignalHistory=live&&same?{...state.signals}:{};
 if(live){
  if(!same||state.status!=='connected'){
   const d=s.device;
   save('profiles',[d,...profiles().filter(p=>p.id!==d.id||p.kind!==d.kind)].slice(0,12));
   save('last',d);
  }
  if(!s.profile||state.profile!==s.profile){delete values.atf;delete signals.atf;}
  if(state.profile!==s.profile){delete values.oil;delete signals.oil;}
  for(const item of s.rows){
   const {key,value,utcMs}=item;
   if(item.profile&&item.profile!==s.profile)continue;
   if(value===null)continue;
   const row={key,value,utcMs};
   values[key]=row;
   signals=addSignal(signals,row);
  }
 }
 nativeToken=s.token;stream=s.stream;nativeCursor=s.cursor;monitor=true;
 emit({values,signals,status:s.status,device:s.device,retrying:s.retrying,
  profile:s.profile,supported:live?(s.profile?[...s.supported,'atf']:s.supported):[],
  connectionFuel:s.fuel??emptyFuel(),storageError:state.storageError||s.storageError});
}
function scheduleRefresh(){
 clearTimeout(refreshTimer);
 if(!document.hidden)refreshTimer=window.setTimeout(()=>void refreshAndroid(),400);
}
// This timer only refreshes the UI. The service owns the adapter and the trip log.
async function refreshAndroid(attach=false){
 if(!nativeObd||document.hidden)return;
 if(reading){scheduleRefresh();return;}
 const gen=epoch;
 reading=true;
 try{
  const s=await nativeObd.status({token:nativeToken,after:nativeCursor});
  if(gen!==epoch)return;
  if(s.status==='idle'){
   if(attach){
    const d=load<Device|null>('last',null);
    if(d&&d.kind!=='serial')void connect(d,false,true);
   }else if(nativeToken)emit({status:'lost',values:{},signals:{},supported:[],retrying:false});
   return;
  }
  acceptAndroid(s);
  if(trip){
   const id=trip;
   writes=writes.then(()=>syncNativeFuel(id)).catch(()=>emit({storageError:true}));
   await writes;
  }
  if(gen===epoch&&(s.retrying||['checking','connecting','connected'].includes(s.status)))scheduleRefresh();
 }catch{
  if(gen===epoch){emit({status:'lost',values:{},signals:{},supported:[],retrying:true});scheduleRefresh();}
 }finally{reading=false;}
}
export function resume(){
 if(booted)return;
 booted=true;
 if(nativeObd){
  document.addEventListener('visibilitychange',()=>{
   if(!document.hidden&&state.status!=='disconnecting'&&(monitor||state.status==='idle'))void refreshAndroid(true);
  });
  void refreshAndroid(true);
  return;
 }
 const d=load<Device|null>('last',null);
 if(d&&d.kind!=='serial'&&(d.kind!=='ble'||!('bluetooth' in navigator)||'getDevices' in (navigator.bluetooth as object)))void connect(d,false,true);
}
export async function connect(device?:Device,viaSerial=false,recovery=false){
 if(state.status==='connecting'||state.status==='checking'||state.status==='disconnecting'||state.status==='connected'||current)return;
 clearTimeout(retry);
 const gen=++epoch;
 emit({status:'connecting',device,supported:[],values:{},signals:{},retrying:false});
 if(nativeObd){
  monitor=false;
  clearTimeout(refreshTimer);
  try{
   const d=device??await chooseBle();
   if(gen!==epoch)return;
   await nativeObd.start({...d,language:locale,profile:savedProfile(d),recover:recovery});
   if(gen!==epoch)return;
   nativeToken='';nativeCursor=0;monitor=true;
   scheduleRefresh();
  }catch(error){
   if(gen!==epoch)return;
   const e=error as Error;
   const denied=e.message==='permission'||e.name==='NotAllowedError'||e.name==='SecurityError';
   emit({status:denied?'permission':e.name==='NotFoundError'||e.name==='AbortError'?'idle':'error'});
  }
  return;
 }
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
   if(!/^(AT(Z|E0|L0|H0|H1|AT1|SP0|DPN|SH(7E0|7E1|7DF|701|700|7E2|621|DA1DF1|DB33F1))|01[0-9A-F]{2}|22(1310|1E1C|1627|2201|1940|8042|110C))$/.test(cmd))throw Error('unsupported');
   if(gen!==epoch)throw Error('cancel');
   return link!.send(cmd);
  };
  const {supported,headers}=await detect(send);
  if(gen!==epoch)return;
  const polling:Key[]=[...supported,'atf'];
  const profile=savedProfile(d);
  nextAtf=0;nextOil=0;
  const plan=pollPlan(supported);
  while(gen===epoch){
   const pass=plan.cycle(Date.now(),!!trip);
   const oil=live&&state.profile==='mazda'&&!plan.active.includes('oil')&&!pass.includes('oil')&&Date.now()>=nextOil;
   if(oil)pass.push('oil');
   for(const key of pass.concat('atf')){
    if(gen!==epoch)return;
    if(key==='atf'&&(!live||!state.supported.includes('atf')||Date.now()<nextAtf))continue;
    const start=trip;
    const selected=state.profile;
    const value=oil&&key==='oil'?await readTransmission(send,headers,'mazdaOil'):key==='atf'?await readTransmission(send,headers,selected??''):plan.read(key,await send(command(key)),Date.now());
    if(gen!==epoch)return;
    if(oil&&key==='oil'){
     if(selected!==state.profile)continue;
     nextOil=Date.now()+(value==null?30000:3000);
    }
    if(key==='atf'){
     if(!state.supported.includes('atf')||state.profile!==selected)continue;
     nextAtf=Date.now()+(value===null?15000:2000);
     if(value===null)continue;
    }
    if(value!==null){
     const row={key,value,utcMs:Date.now()};
     if(live&&!state.supported.includes(key))emit({supported:[...state.supported,key]});
     if(!live){
      live=true;
      const sameConnection=recovery&&connectionDevice?.id===d.id&&connectionDevice.kind===d.kind;
      connectionDevice=d;
      if(d.kind!=='serial'){
       save('profiles',[d,...profiles().filter(p=>p.id!==d.id||p.kind!==d.kind)].slice(0,12));
       save('last',d);
      }else save('last',null);
      emit({status:'connected',profile,supported:profile?polling:supported,values:{[key]:row},
       connectionFuel:sameConnection?{...state.connectionFuel,last:undefined}:emptyFuel()});
     }
     if(start&&start===trip&&(key==='speed'||key==='fuel'||key==='fuelRate'||key==='maf')&&!load('fuel-'+start,null)){
      save('fuel-'+start,{price:load('price',''),tank:load('tank',''),baseline:load('baseline','')});
     }
     if(key==='speed'||key==='fuelRate'||key==='maf'||key==='fuelType'){
      const speed=state.values.speed;
      emit({connectionFuel:addFuel(state.connectionFuel,row,speed)});
      if(start&&start===trip)writes=writes.then(()=>{
       if(start===trip&&gen===epoch&&state.status==='connected')emit({tripFuel:addFuel(state.tripFuel,row,speed)});
      });
     }
     emit({values:{...state.values,[key]:row},signals:addSignal(state.signals,row)});
     if(start&&start===trip)writes=writes.then(()=>append(start,[row])).catch(()=>emit({storageError:true}));
    }else{
     if(key==='fuelRate'||(key==='maf'&&state.connectionFuel.source==='maf')){
      emit({connectionFuel:{...state.connectionFuel,last:undefined}});
      writes=writes.then(()=>{
       if(start===trip&&gen===epoch)emit({tripFuel:{...state.tripFuel,last:undefined}});
      });
     }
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
