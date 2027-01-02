import {useEffect,useRef,useState} from 'react';
import {saveDownload,share} from '../archive/share';
import {locale} from '../i18n';
import type {TripSnapshot} from '../recorder/web';
import {nativeObd} from './android';
import {diagnosticZip} from './diagnostics';
import {load} from './session';
import {Icon} from '../Icon';

declare const __PREVIEW__:number;
const l=(th:string,en:string)=>locale==='th'?th:en;

export function DiagnosticExport({trip}:{trip:TripSnapshot}){
 const id=trip.trip.id;
 const [available,setAvailable]=useState(false);
 const [gps,setGps]=useState(!!trip.fixes.length);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const alive=useRef(false);
 useEffect(()=>{
  alive.current=true;
  if(nativeObd&&trip.trip.state!=='recording'){
   nativeObd.trace({trip:id,after:0}).then(p=>{
    if(alive.current)setAvailable(p.count>0);
   }).catch(()=>{if(alive.current)setMessage(l('เปิดข้อมูลดิบ OBD ไม่สำเร็จ','Cannot read OBD trace'));});
  }
  return ()=>{alive.current=false;};
 },[id,trip.trip.state]);
 async function send(save:boolean){
  const bridge=nativeObd;
  if(busy||!bridge)return;
  setBusy(true);
  setMessage('');
  try{
   const file=await diagnosticZip(trip,after=>bridge.trace({trip:id,after}),
    {gps,build:__PREVIEW__,gasoline:load('petrol-trip-'+id,false),fuel:load('fuel-'+id,{})});
   if(!alive.current)return;
   if(save){
    const name=await saveDownload(file);
    setMessage(l('บันทึกแล้ว · ดาวน์โหลด → DoiDriver → ','Saved · Downloads → DoiDriver → ')+name);
   }else await share(file);
  }catch{
   setMessage(l('ส่งออก ZIP ไม่สำเร็จ ตรวจพื้นที่ว่างแล้วลองอีกครั้ง','ZIP export failed. Check free space and retry.'));
  }finally{setBusy(false);}
 }
 if(!available)return message?<small role="alert">{message}</small>:null;
 return <section className="trace-export">
  <div>
   <button type="button" className="button secondary" disabled={busy} onClick={()=>void send(true)}>
    <Icon name="download"/>{busy?l('กำลังเตรียม ZIP…','Preparing ZIP…'):l('ดาวน์โหลด ZIP ทดสอบ OBD','Download OBD test ZIP')}
   </button>
   <button type="button" className="button secondary" disabled={busy} onClick={()=>void send(false)}>{l('แชร์','Share')}</button>
  </div>
  {!!trip.fixes.length&&<label><input type="checkbox" disabled={busy} checked={gps} onChange={e=>setGps(e.target.checked)}/>
   {l('รวมเส้นทาง GPS','Include GPS route')}</label>}
  {message&&<small role="status">{message}</small>}
 </section>;
}
