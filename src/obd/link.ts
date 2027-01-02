import {Capacitor,registerPlugin} from '@capacitor/core';
import {BleClient} from '@capacitor-community/bluetooth-le';
import type {Send} from './protocol';

export type Device={id:string,name:string,kind:'classic'|'ble'|'serial'};
export type Link={device:Device,send:Send,close:()=>Promise<void>};
const classic=registerPlugin<{
 devices():Promise<{list:{id:string,name:string}[]}>;
}>('ObdClassic');
export const paired=async()=> (await classic.devices()).list.map(d=>({...d,name:d.name||d.id,kind:'classic' as const}));
type Port={
 open(o:{baudRate:number}):Promise<void>;close():Promise<void>;
 readable:ReadableStream<Uint8Array>;writable:WritableStream<Uint8Array>;
};
const serial=(navigator as Navigator&{serial?:{requestPort(o:object):Promise<Port>}}).serial;
export const android=Capacitor.getPlatform()==='android';
export const canSerial=!Capacitor.isNativePlatform()&&!!serial;
export const canBle=Capacitor.isNativePlatform()||'bluetooth' in navigator;
const services=['fff0','ffe0','ffb0','18f0'].map(id=>'0000'+id+'-0000-1000-8000-00805f9b34fb').concat('6e400001-b5a3-f393-e0a9-e50e24dcca9e');
export function channel(){
 let pending:{ok:(s:string)=>void,fail:(e:Error)=>void}|undefined,buffer='';
 function lost(){pending?.fail(Error('bluetooth'));pending=undefined;}
 function receive(bytes:Uint8Array){
  if(!pending)return;
  buffer+=new TextDecoder().decode(bytes);
  if(buffer.length>4096)return lost();
  if(buffer.includes('>')){pending.ok(buffer.split('>')[0]);pending=undefined;}
 }
 const bind=(write:(bytes:Uint8Array)=>Promise<void>):Send=>cmd=>new Promise((resolve,reject)=>{
  if(pending)return reject(Error('busy'));
  buffer='';
  const timer=setTimeout(lost,cmd==='0100'?20000:12000);
  pending={ok:s=>{clearTimeout(timer);resolve(s);},fail:e=>{clearTimeout(timer);reject(e);}};
  write(new TextEncoder().encode(cmd+'\r')).catch(lost);
 });
 return {receive,lost,bind};
}
export async function chooseBle():Promise<Device>{
 await BleClient.initialize({androidNeverForLocation:true});
 const d=await BleClient.requestDevice({optionalServices:services});
 return {kind:'ble',name:d.name||'OBD BLE',id:d.deviceId};
}
export async function open(device?:Device,viaSerial=false):Promise<Link>{
 if(device?.kind==='classic')throw Error('unsupported');
 const pipe=channel();
 if(viaSerial&&serial){
  const port=await serial.requestPort({filters:[{bluetoothServiceClassId:'00001101-0000-1000-8000-00805f9b34fb'}]});
  await port.open({baudRate:38400});
  if(!port.readable||!port.writable){await port.close();throw Error('bluetooth');}
  const reader=port.readable.getReader(),writer=port.writable.getWriter();
  void (async()=>{try{while(true){const r=await reader.read();if(r.done)break;pipe.receive(r.value);}}finally{pipe.lost();}})().catch(pipe.lost);
  return {device:{id:'serial',name:'OBD · RFCOMM',kind:'serial'},send:pipe.bind(b=>writer.write(b)),close:async()=>{
   await reader.cancel().catch(()=>{});reader.releaseLock();writer.releaseLock();await port.close();
  }};
 }
 await BleClient.initialize({androidNeverForLocation:true});
 const d=device?(await BleClient.getDevices([device.id])).find(v=>v.deviceId===device.id):
  await BleClient.requestDevice({optionalServices:services});
 if(!d)throw Error('bluetooth');
 const id=d.deviceId;
 const close=async()=>{pipe.lost();await BleClient.disconnect(id);};
 try{
  await BleClient.connect(id,pipe.lost);
  for(const service of await BleClient.getServices(id)){
   const uuid=service.uuid.toLowerCase();
   if(!services.includes(uuid))continue;
   const rx=service.characteristics.find(c=>c.properties.notify||c.properties.indicate);
   const tx=service.characteristics.find(c=>c.properties.write||c.properties.writeWithoutResponse);
   if(!rx||!tx)continue;
   await BleClient.startNotifications(id,uuid,rx.uuid,v=>pipe.receive(new Uint8Array(v.buffer,v.byteOffset,v.byteLength)));
   return {device:{kind:'ble',name:d.name||device?.name||'OBD BLE',id},close,
    send:pipe.bind(b=>BleClient[tx.properties.write?'write':'writeWithoutResponse'](id,uuid,tx.uuid,new DataView(b.buffer)))};
  }
  throw Error('unsupported');
 }catch(e){await close().catch(()=>{});throw e;}
}
