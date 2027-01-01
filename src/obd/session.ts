import {open,type Device,type Link} from './link';
import {addRate,emptyFuel,insights,type FuelTotal,command,decode,discover,type Key,type Reading} from './protocol';
import {append,recordedFuel} from './store';

export function load<T>(key:string,value:T):T{
 try{return JSON.parse(localStorage.getItem('doi-obd-'+key)??'null')??value;}catch{return value;}
}
export function save(key:string,value:unknown){
 try{localStorage.setItem('doi-obd-'+key,JSON.stringify(value));}catch{/* Session remains usable without preferences. */}
}
type Status='idle'|'connecting'|'connected'|'lost'|'noECU'|'unsupported'|'error';
type Snapshot={trip:string,total:FuelTotal,status:Status,device?:Device,supported:Key[],values:Partial<Record<Key,Reading>>,storageError?:boolean};
let state:Snapshot={trip:"",total:emptyFuel(),status:'idle',supported:[],values:{}};
const listeners=new Set<()=>void>();
export const snapshot=()=>state;
export function subscribe(cb:()=>void){listeners.add(cb);return ()=>{listeners.delete(cb);};}
function emit(change:Partial<Snapshot>){state={...state,...change};listeners.forEach(cb=>cb());}
let current:Link|undefined,epoch=0,retry=0,trip='',booted=false;
let writes=Promise.resolve();
export function recording(id:string){
 if(trip===id)return writes;
 trip=id;
 emit({trip,total:emptyFuel()});
 if(id){
  writes=writes.then(async()=>{
   const rows=await recordedFuel(id);
   if(trip===id&&rows.length)emit({total:insights(rows)});
  }).catch(()=>emit({storageError:true}));
 }
 return writes;
}
export function profiles(){return load<Device[]>('profiles',[]);}
export async function disconnect(){
 ++epoch;clearTimeout(retry);
 const old=current;current=undefined;
 save('last',null);
 emit({status:'idle',device:undefined,supported:[],values:{}});
 await old?.close().catch(()=>{});
}
export function resume(){
 if(booted)return;
 booted=true;
 const d=load<Device|null>('last',null);
 if(d&&d.kind!=='serial'&&(d.kind!=='ble'||!('bluetooth' in navigator)||'getDevices' in (navigator.bluetooth as object)))void connect(d,false,true);
}
export async function connect(device?:Device,viaSerial=false,auto=false){
 if(state.status==='connecting'||current)return;
 clearTimeout(retry);
 const gen=++epoch;
 emit({status:'connecting',device,supported:[],values:{},storageError:false});
 let link:Link|undefined;
 try{
  link=await open(device,viaSerial);
  if(gen!==epoch){await link.close();return;}
  current=link;
  const send=async(cmd:string)=>{
   if(!/^(AT(Z|E0|L0|H0|SP0)|01[0-9A-F]{2})$/.test(cmd))throw Error('unsupported');
   if(gen!==epoch)throw Error('cancel');
   return link!.send(cmd);
  };
  const supported=await discover(send);
  if(gen!==epoch)return;
  const d=link.device;
  if(d.kind!=='serial'){
   save('profiles',[d,...profiles().filter(p=>p.id!==d.id||p.kind!==d.kind)].slice(0,12));
   save('last',d);
  }
  emit({status:'connected',device:d,supported,total:trip?{...state.total,last:undefined}:emptyFuel()});
  let misses=0;
  while(gen===epoch){
   for(const key of supported){
    if(gen!==epoch)return;
    const start=trip;
    const value=decode(key,await send(command(key)));
    if(gen!==epoch)return;
    if(value!==null){
     misses=0;
     const row={key,value,utcMs:Date.now()};
     if(start&&start===trip&&(key==='fuel'||key==='fuelRate')&&!load('fuel-'+start,null)){
      save('fuel-'+start,{price:load('price',''),tank:load('tank','')});
     }
     if(start===trip&&key==='fuelRate'){
      const update=()=>{if(start===trip)emit({total:addRate(state.total,row)});};
      if(start)writes=writes.then(update);else update();
     }
     emit({values:{...state.values,[key]:row}});
     if(start&&start===trip)writes=writes.then(()=>append(start,[row])).catch(()=>emit({storageError:true}));
    }else{
     const values={...state.values};delete values[key];emit({values,total:key==='fuelRate'?{...state.total,last:undefined}:state.total});
     if(++misses>=supported.length*2)throw Error('noECU');
    }
    await new Promise(resolve=>setTimeout(resolve,90));
   }
  }
 }catch(e){
  if(gen!==epoch)return;
  const connected=!!current&&state.status==='connected';
  const msg=e instanceof Error?e.message:'';
  emit({status:msg==='noECU'||msg==='unsupported'?msg:connected?'lost':'error',values:{},supported:[]});
  await link?.close().catch(()=>{});
  if(gen!==epoch)return;
  current=undefined;
  const last=load<Device|null>('last',null);
  if(last&&(connected||auto)&&link?.device.kind!=='serial'){
   retry=window.setTimeout(()=>{if(gen===epoch)void connect(last,false,true);},15000);
  }
 }
}
