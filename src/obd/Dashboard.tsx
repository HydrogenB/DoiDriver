import {useEffect,useState,useSyncExternalStore} from 'react';
import {Fuel} from './Fuel';
import {Sensors} from './Sensors';
import {locale} from '../i18n';
import {android,canBle,canSerial,paired,type Device} from './link';
import {pids,type Key} from './protocol';
import {connect,disconnect,load,profiles,save,snapshot,subscribe} from './session';
const l=(th:string,en:string)=>locale==='th'?th:en;
export const label=(key:Key)=>pids[key][locale==='th'?4:5];
export const number=(k:Key,n?:number)=>n===undefined?'—':n.toLocaleString(locale,{maximumFractionDigits:['voltage','fuelRate','maf'].includes(k)?1:0});
const presets:Record<string,Key[]>={
 mountain:['load','coolant','oil','intake','voltage','ambient','baro','fuelRate','fuel'],
 touring:['fuel','fuelRate','coolant','ambient','runtime','voltage','load','intake','oil'],
 performance:['load','throttle','map','maf','intake','coolant','advance','fuelPressure','baro'],
 health:['coolant','oil','voltage','intake','load','fuel','catalyst','shortTrim','longTrim'],
 custom:[]
};
function useLive(){
 const state=useSyncExternalStore(subscribe,snapshot);
 const [,tick]=useState(0);
 useEffect(()=>{
  if(state.status!=='connected')return;
  const timer=setInterval(()=>tick(Date.now()),1000);
  return ()=>clearInterval(timer);
 },[state.status]);
 return {state,value:(k:Key)=>{
  const r=state.values[k];return r&&Date.now()-r.utcMs<5000?r.value:undefined;
 }};
}
export function MapObd(){
 const {state,value}=useLive();
 const k=load<Key|null>('map',null);
 if(!k||!state.supported.includes(k)||value(k)===undefined)return null;
 return <span className="map-obd">{label(k)} {number(k,value(k))} {pids[k][3]}</span>;
}
function Trend({row,altitude}:{row?:{utcMs:number,value:number},altitude:number|null}){
 const [points,setPoints]=useState<{t:number,load:number,alt:number|null}[]>([]);
 useEffect(()=>{
  if(!row||Date.now()-row.utcMs>5000)return;
  setPoints(prev=>prev.at(-1)?.t===row.utcMs?prev:[...prev.filter(p=>row.utcMs-p.t<=60000),{t:row.utcMs,load:row.value,alt:altitude}]);
 },[row,altitude]);
 const end=points.at(-1)?.t??0;
 if(!end||points.length<2||Date.now()-end>5000)return null;
 const elevations=altitude==null?[]:points.flatMap(p=>p.alt===null?[]:[p.alt]);
 const min=Math.min(...elevations),max=Math.max(...elevations),range=Math.max(1,max-min);
 const duration=Math.max(1000,end-points[0].t);
 function path(key:'load'|'alt'){
  let last=0,d='';
  for(const p of points){
   const value=p[key];if(value===null){last=0;continue;}
   const y=key==='load' ? value/100 : max===min ? 0.5 : (value-min)/range;
   d+=(p.t-last>5000?'M':'L')+(300+300*(p.t-end)/duration)+' '+(65-60*y);
   last=p.t;
  }
  return d;
 }
 return <div className="obd-trend">
  <div><small>{label('load')}</small>{elevations.length>1&&<small>{l('ความสูง','Elevation')} · {Math.round(min)}{max-min>=1?'–'+Math.round(max):''} m</small>}<time>{Math.round(duration/1000)} s</time></div>
  <svg viewBox="0 0 300 70" preserveAspectRatio="none" fill="none" strokeWidth={1.6}>
    <path d="M0 5H300 M0 35H300 M0 65H300" stroke="var(--divider)" strokeWidth="1"/>
    <path d={path('load')} stroke="var(--active)" vectorEffect="non-scaling-stroke"/>
    {elevations.length>1&&<path d={path('alt')} stroke="#cb9039" strokeDasharray="4 3" vectorEffect="non-scaling-stroke"/>}
  </svg>
 </div>;
}
export function Dashboard({grade,altitude}:{grade:number|null,altitude:number|null}){
 const {state:s,value}=useLive();
 const [devices,setDevices]=useState<Device[]>();
 const [failed,setFailed]=useState(false);
 const [preset,change]=useState(()=>load('preset','mountain'));
 const [custom,choose]=useState<Key[]>(()=>load('custom',['load','coolant','voltage']));
 const [map,setMap]=useState(()=>load('map',''));
 const active=s.status==='connected',busy=s.status==='connecting';
 const names=[l('ขึ้นดอย','Mountain'),l('เดินทาง','Touring'),l('สมรรถนะ','Performance'),l('สุขภาพรถ','Health'),l('กำหนดเอง','Custom')];
 const messages={
  idle:l('ยังไม่ได้เชื่อมต่อ','Disconnected'),connecting:l('กำลังตรวจสอบรถ…','Checking vehicle…'),
  connected:l('เชื่อมต่อแล้ว','Connected'),lost:l('การเชื่อมต่อขาดหาย','Connection lost'),
  noECU:l('อ่านข้อมูลรถไม่ได้ ตรวจสอบสวิตช์กุญแจและหัวอ่าน','No ECU response. Check ignition and adapter.'),
  unsupported:l('ไม่พบช่องรับส่งข้อมูล OBD ที่รองรับ','No supported OBD service found'),
  error:l('เชื่อมต่อไม่สำเร็จ ตรวจสอบ Bluetooth และสิทธิ์เข้าถึง','Connection failed. Check Bluetooth and permissions.')
 };
 const available=s.supported.filter(k=>value(k)!==undefined);
 const selected=(preset==='custom'?custom:presets[preset]??[]).filter(k=>available.includes(k));
 const secondary:Key[]=available.filter(k=>k==='rpm'||k==='speed');
 const primary=(preset==='custom'?selected:[...new Set([...selected,...available])]).filter(k=>!secondary.includes(k));
 const shown=preset==='custom'?primary:primary.slice(0,9);
 const remaining=primary.slice(shown.length);
 const percent=shown.filter(k=>pids[k][3]==='%'&&k!=='shortTrim'&&k!=='longTrim');
 const sensors=shown.filter(k=>!percent.includes(k));
 const showCoolant=active&&sensors.includes('coolant');
 function metric(k:Key){
  const n=value(k)!;
  const runtime=k==='runtime';
  const clock=[Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':');
  return <div key={k}><dt>{label(k)}</dt><dd>{runtime?clock:number(k,n)} {!runtime&&<small>{pids[k][3]}</small>}</dd></div>;
 }
 const extra=preset==='custom'?secondary.filter(k=>selected.includes(k)):secondary;
 const [aliases,rename]=useState(()=>load<Record<string,string>>('aliases',{}));
 const profile=s.device?s.device.kind+':'+s.device.id:'';
 return <section className="obd-status obd-dash">
  <header><div><strong>{aliases[profile]||s.device?.name||l('รถของฉัน','My vehicle')}</strong>
    <small role="status" data-linked={active}>{messages[s.status]}</small></div>
    {active&&<label className="obd-preset">
     <select aria-label={l('หน้าปัด','Dashboard')} value={preset} onChange={e=>{change(e.target.value);save('preset',e.target.value);}}>
      {Object.keys(presets).map((id,i)=><option key={id} value={id}>{names[i]}</option>)}
     </select><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8"/></svg>
    </label>}
  </header>
  <Sensors/>
  {(altitude!=null||grade!=null||showCoolant)&&<dl className="obd-terrain">
   {altitude!=null&&<div><dt>{l('ความสูง','Altitude')}</dt><dd>{Math.round(altitude).toLocaleString(locale)} <small>{l('ม.','m')}</small></dd></div>}
   {grade!=null&&<div><dt>{l('ความชัน GPS','GPS grade')}</dt><dd>{(grade>0?'+':'')+grade.toFixed(1)} <small>%</small></dd></div>}
   {showCoolant&&metric('coolant')}
  </dl>}
  {active&&<>
    {!!percent.length&&<div className="obd-bars">{percent.map(k=><div key={k}>
      <span>{label(k)}</span>
      <div className="obd-track"><i style={{width:Math.max(0,Math.min(100,value(k)??0))+'%'}}/></div>
      <strong>{number(k,value(k))}{value(k)!=null?'%':''}</strong>
    </div>)}</div>}
    <Fuel key={s.trip} id={s.trip} total={s.total} level={value('fuel')} rate={available.includes('fuelRate')}/>
    {sensors.some(k=>k!=='coolant')&&<dl className="obd-grid">{sensors.filter(k=>k!=='coolant').map(metric)}</dl>}
    {preset==='mountain'&&available.includes('load')&&<Trend row={s.values.load} altitude={altitude}/>}
    {!!extra.length&&<div className="obd-extra">{extra.map(k=><span key={k}><b>{number(k,value(k))}</b> {pids[k][3]}</span>)}</div>}
    {!!remaining.length&&<details className="obd-rest"><summary>{l('ข้อมูลรถเพิ่มเติม','More readings')} · {remaining.length}</summary><dl className="obd-grid">{remaining.map(metric)}</dl></details>}
    {preset==='custom'&&available.length>0&&<div className="obd-choices">{available.map(k=><label key={k}>
      <input type="checkbox" checked={custom.includes(k)} onChange={e=>{
       const v=e.target.checked?[...custom,k]:custom.filter(it=>it!==k);choose(v);save('custom',v);
      }}/>{label(k)}</label>)}</div>}
    {s.device?.kind!=='serial'&&<label>{l('ชื่อรถ','Vehicle name')} <input maxLength={40} value={aliases[profile]||''} placeholder={s.device?.name} onChange={e=>{
      const next={...aliases,[profile]:e.target.value};rename(next);save('aliases',next);
    }}/></label>}
    {available.length>0&&<label>{l('แสดงบนแผนที่','Show on map')} <select value={available.some(k=>k===map)?map:''} onChange={e=>{setMap(e.target.value);save('map',e.target.value);}}>
     <option value="">{l('ปิด','Off')}</option>{available.map(k=><option key={k} value={k}>{label(k)}</option>)}</select></label>}
    <div className="obd-actions">
     <button className="button secondary" onClick={()=>void disconnect()}>{l('ตัดการเชื่อมต่อ','Disconnect')}</button>
    </div>
  </>}
  {s.storageError&&<p role="alert">{l('บันทึกข้อมูล OBD ไม่สำเร็จ','OBD storage failed')}</p>}
  {busy&&<button className="button secondary" onClick={()=>void disconnect()}>{l('ตัดการเชื่อมต่อ','Disconnect')}</button>}
  {!active&&!busy&&<>
   {profiles().map(d=><button className="button secondary" key={d.kind+d.id} onClick={()=>void connect(d)}>{aliases[d.kind+':'+d.id]||d.name} · {d.kind}</button>)}
   {android&&<>
    <button className="button primary" onClick={async()=>{setFailed(false);try{setDevices(await paired());}catch{setFailed(true);}}}>Bluetooth Classic</button>
    {devices?.map(d=><button key={d.id} className="button secondary" onClick={()=>void connect(d)}>{d.name} · {d.id.slice(-5)}</button>)}
    {(failed||!devices?.length)&&<small>{l('จับคู่หัว OBD ในการตั้งค่า Bluetooth ของโทรศัพท์ก่อน','Pair your adapter in Bluetooth settings first.')}</small>}
   </>}
   {canBle&&<button className="button primary" onClick={()=>void connect()}>{l('เชื่อมต่อ','Connect')} Bluetooth LE</button>}
   {canSerial&&<button className="button secondary" onClick={()=>void connect(undefined,true)}>Bluetooth Classic · Web Serial</button>}
   {!android&&!canSerial&&!canBle&&<p>{l('เบราว์เซอร์นี้เชื่อมต่อ OBD ไม่ได้ ยังบันทึก GPS ได้ตามปกติ','This browser cannot connect to OBD. GPS recording is available.')}</p>}
   {(s.status==='lost'||s.status==='error'||s.status==='noECU')&&<button className="button secondary" onClick={()=>void disconnect()}>{l('หยุดลองเชื่อมต่อ','Stop reconnecting')}</button>}
  </>}
  <small>{l('อ่านข้อมูลอย่างเดียว · กดบันทึกเพื่อเก็บพร้อมทริป','Read only · Record to save readings with your trip')}</small>
 </section>;
}
