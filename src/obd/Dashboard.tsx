import {useEffect,useState,useSyncExternalStore} from 'react';
import {Fuel,useFuelSettings} from './Fuel';
import {Sensors} from './Sensors';
import {Icon} from '../Icon';
import {locale} from '../i18n';
import {android,canBle,canSerial,paired,type Device} from './link';
import {pids,type Key} from './protocol';
import {connect,disconnect,lastDevice,load,profiles,save,snapshot,subscribe} from './session';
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
 const [scan,setScan]=useState<'idle'|'waiting'|'failed'>('idle');
 const [choosing,chooseAdapter]=useState(false);
 const [settings,showSettings]=useState(false);
 const [fuelScope,setFuelScope]=useState<{trip:string;scope:'connection'|'trip'}>();
 const [preset,change]=useState(()=>load('preset','mountain'));
 const [custom,choose]=useState<Key[]>(()=>load('custom',['load','coolant','voltage']));
 const [map,setMap]=useState(()=>load('map',''));
 const active=s.status==='connected',busy=s.status==='connecting'||s.status==='checking',closing=s.status==='disconnecting';
 const primaryAction=android||canBle||canSerial;
 const previous=lastDevice();
 const recent=previous&&(previous.kind==='classic'?android:previous.kind==='ble'&&canBle)?previous:undefined;
 const connectionScope=!s.trip||(fuelScope?.trip===s.trip&&fuelScope.scope==='connection');
 const fuelId=connectionScope?'':s.trip;
 const fuel=useFuelSettings(fuelId);
 const total=connectionScope?s.connectionFuel:s.tripFuel;
 const names=[l('ขึ้นดอย','Mountain'),l('เดินทาง','Touring'),l('สมรรถนะ','Performance'),l('สุขภาพรถ','Health'),l('กำหนดเอง','Custom')];
 const messages={
  idle:l('ยังไม่ได้เชื่อมต่อ','Disconnected'),connecting:l('กำลังเชื่อมหัวอ่าน…','Connecting to adapter…'),
  checking:l('กำลังอ่านข้อมูลรถ…','Checking vehicle data…'),
  disconnecting:l('กำลังตัดการเชื่อมต่อ…','Disconnecting…'),
  connected:l('ข้อมูลสด','Live'),lost:l('การเชื่อมต่อขาดหาย','Connection lost'),
  noECU:l('อ่านข้อมูลรถไม่ได้ ตรวจสอบสวิตช์กุญแจและหัวอ่าน','No ECU response. Check ignition and adapter.'),
  unsupported:l('ไม่พบช่องรับส่งข้อมูล OBD ที่รองรับ','No supported OBD service found'),
  permission:l('เปิดสิทธิ์ Bluetooth ในการตั้งค่าก่อนเชื่อมใหม่','Allow Bluetooth access in settings, then try again.'),
  error:l('เชื่อมต่อไม่สำเร็จ ตรวจสอบว่า Bluetooth เปิดอยู่และหัวอ่านมีไฟ','Check that Bluetooth is on and the adapter has power.')
 };
 const available=s.supported.filter(k=>value(k)!==undefined);
 const selected=(preset==='custom'?custom:presets[preset]??[]).filter(k=>available.includes(k));
 const secondary:Key[]=available.filter(k=>k==='rpm'||k==='speed');
 const primary=(preset==='custom'?selected:[...new Set([...selected,...available])]).filter(k=>!secondary.includes(k)&&k!=='fuel');
 const shown=preset==='custom'?primary:primary.slice(0,6);
 const remaining=primary.slice(shown.length);
 const percent=shown.filter(k=>pids[k][3]==='%'&&k!=='shortTrim'&&k!=='longTrim');
 const sensors=shown.filter(k=>!percent.includes(k));
 function metric(k:Key){
  const n=value(k)!;
  const runtime=k==='runtime';
  const clock=[Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':');
  return <div key={k}><dt>{label(k)}</dt><dd>{runtime?clock:number(k,n)} {!runtime&&<small>{pids[k][3]}</small>}</dd></div>;
 }
 const extra=preset==='custom'?secondary.filter(k=>selected.includes(k)):secondary;
 const [aliases,rename]=useState(()=>load<Record<string,string>>('aliases',{}));
 const profile=s.device?s.device.kind+':'+s.device.id:'';
 const reconnect=s.status!=='idle'&&s.device?.kind!=='serial'?s.device??recent:recent;
 function start(device?:Device,serial=false){
  chooseAdapter(false);
  const recovering=!!device&&device.id===s.device?.id&&device.kind===s.device.kind&&s.status!=='idle';
  void connect(device,serial,recovering);
 }
 async function scanClassic(){
  setScan('waiting');
  try{setDevices(await paired());setScan('idle');}
  catch{setDevices(undefined);setScan('failed');}
 }
 return <section className="obd-status obd-dash">
  <header className="obd-head"><div><strong>{aliases[profile]||s.device?.name||l('ข้อมูลรถ','Vehicle data')}</strong>
    <small role="status" data-linked={active}>{messages[s.status]}{s.retrying&&' · '+l('จะลองเชื่อมใหม่','Retry scheduled')}</small></div>
    <div className="obd-head-actions">{active&&<label className="obd-preset">
     <select aria-label={l('หน้าปัด','Dashboard')} value={preset} onChange={e=>{change(e.target.value);save('preset',e.target.value);}}>
      {Object.keys(presets).map((id,i)=><option key={id} value={id}>{names[i]}</option>)}
     </select><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8"/></svg>
    </label>}
    {active&&<button type="button" className="obd-settings-button" aria-label={l('ตั้งค่า OBD','OBD settings')}
      aria-expanded={settings} aria-controls="obd-settings" onClick={()=>showSettings(!settings)}><Icon name="settings"/></button>}</div>
  </header>
  {active&&settings&&<section id="obd-settings" className="obd-settings">
    {s.device?.kind!=='serial'&&<label>{l('ชื่อรถ','Vehicle name')} <input maxLength={40} value={aliases[profile]||''} placeholder={s.device?.name} onChange={e=>{
      const next={...aliases,[profile]:e.target.value};rename(next);save('aliases',next);
    }}/></label>}
    {fuel.field('price',l('ราคา (บาท/ลิตร)','Price (THB/L)'))}
    {fuel.field('tank',l('ความจุถัง (ลิตร)','Tank capacity (L)'))}
    {s.supported.length>0&&<label>{l('แสดงบนแผนที่','Show on map')} <select value={s.supported.includes(map as Key)?map:''} onChange={e=>{setMap(e.target.value);save('map',e.target.value);}}>
     <option value="">{l('ปิด','Off')}</option>{s.supported.map(k=><option key={k} value={k}>{label(k)}</option>)}</select></label>}
    {preset==='custom'&&s.supported.length>0&&<div className="obd-choices">{s.supported.map(k=><label key={k}>
      <input type="checkbox" checked={custom.includes(k)} onChange={e=>{
       const v=e.target.checked?[...custom,k]:custom.filter(it=>it!==k);choose(v);save('custom',v);
      }}/>{label(k)}</label>)}</div>}
    <button className="button secondary" onClick={()=>{showSettings(false);void disconnect();}}>{l('ตัดการเชื่อมต่อ','Disconnect')}</button>
  </section>}
  {!active&&!closing&&<div className="obd-connect">
    {busy?<button className="button secondary" onClick={()=>void disconnect()}>{l('ยกเลิก','Cancel')}</button>:<>
      {!choosing&&primaryAction&&<>
        {reconnect&&<button className="button primary" onClick={()=>start(reconnect)}>
          {l('เชื่อมใหม่','Reconnect')} · {aliases[reconnect.kind+':'+reconnect.id]||reconnect.name}</button>}
        <button className={reconnect?'button secondary':'button primary'} onClick={()=>chooseAdapter(true)}>
          {reconnect?l('เลือกหัวอ่านอื่น','Choose another adapter'):l('เชื่อมต่อหัวอ่าน','Connect adapter')}</button>
      </>}
      {choosing&&<section className="obd-methods" aria-label={l('เลือกหัวอ่าน','Choose adapter')}>
        {profiles().filter(d=>d.kind==='classic'?android:d.kind==='ble'&&canBle).map(d=>
          <button className="button secondary" key={d.kind+d.id} onClick={()=>start(d)}>{aliases[d.kind+':'+d.id]||d.name} · {d.kind==='ble'?'BLE':'Classic'}</button>)}
        {android&&<>
          <button className="button secondary" disabled={scan==='waiting'} onClick={()=>void scanClassic()}>Bluetooth Classic</button>
          {scan==='waiting'&&<small role="status">{l('กำลังค้นหาอุปกรณ์ที่จับคู่…','Looking for paired devices…')}</small>}
          {devices?.map(d=><button key={d.id} className="button secondary" onClick={()=>start(d)}>{d.name}</button>)}
          {(scan==='failed'||devices?.length===0)&&<small>{l('เปิด Bluetooth และจับคู่หัวอ่านในการตั้งค่าโทรศัพท์','Turn on Bluetooth and pair your adapter in phone settings.')}</small>}
        </>}
        {canBle&&<button className="button secondary" onClick={()=>start()}>{l('เชื่อมต่อ','Connect')} Bluetooth LE</button>}
        {canSerial&&<button className="button secondary" onClick={()=>start(undefined,true)}>Bluetooth Classic · Web Serial</button>}
        <button className="button secondary" onClick={()=>chooseAdapter(false)}>{l('ปิด','Close')}</button>
      </section>}
      {!primaryAction&&<p>{l('เบราว์เซอร์นี้เชื่อมต่อ OBD ไม่ได้ ยังบันทึก GPS ได้ตามปกติ','This browser cannot connect to OBD. GPS recording is available.')}</p>}
      {s.retrying&&<button className="button secondary" onClick={()=>void disconnect()}>{l('หยุดลองเชื่อมต่อ','Stop reconnecting')}</button>}
    </>}
  </div>}
  <Sensors/>
  {(altitude!=null||grade!=null)&&<dl className="obd-terrain">
   {altitude!=null&&<div><dt>{l('ความสูง','Altitude')}</dt><dd>{Math.round(altitude).toLocaleString(locale)} <small>{l('ม.','m')}</small></dd></div>}
   {grade!=null&&<div><dt>{l('ความชัน GPS','GPS grade')}</dt><dd>{(grade>0?'+':'')+grade.toFixed(1)} <small>%</small></dd></div>}
  </dl>}
  {active&&<>
    {!!percent.length&&<div className="obd-bars">{percent.map(k=><div key={k}>
      <span>{label(k)}</span>
      <div className="obd-track"><i style={{width:Math.max(0,Math.min(100,value(k)??0))+'%'}}/></div>
      <strong>{number(k,value(k))}{value(k)!=null?'%':''}</strong>
    </div>)}</div>}
    {sensors.length>0&&<dl className="obd-grid">{sensors.map(metric)}</dl>}
  </>}
  {(available.includes('fuel')||available.includes('fuelRate')||total.litres!=null||s.connectionFuel.litres!=null||s.tripFuel.litres!=null)&&
    <section className="obd-fuel-panel">
      <header><h3>{l('น้ำมัน','Fuel')}</h3>
        {!!s.trip&&<div className="obd-scope" role="group" aria-label={l('ช่วงข้อมูลน้ำมัน','Fuel period')}>
          <button type="button" aria-pressed={!connectionScope} onClick={()=>setFuelScope({trip:s.trip,scope:'trip'})}>{l('ทริปนี้','This trip')}</button>
          <button type="button" aria-pressed={connectionScope} onClick={()=>setFuelScope({trip:s.trip,scope:'connection'})}>{l('ตั้งแต่เชื่อมต่อ','Since connection')}</button>
        </div>}
      </header>
      <Fuel id={fuelId} total={total} configuration={fuel} level={value('fuel')} rate={available.includes('fuelRate')} showSettings={false}/>
      {total.litres==null&&value('fuel')==null&&<small>{l('ยังไม่มีข้อมูลน้ำมันในช่วงนี้','No fuel readings for this period yet.')}</small>}
    </section>}
  {active&&preset==='mountain'&&available.includes('load')&&<Trend row={s.values.load} altitude={altitude}/>}
  {active&&(extra.length>0||remaining.length>0)&&<details className="obd-rest"><summary>{l('ข้อมูลรถเพิ่มเติม','More readings')} · {extra.length+remaining.length}</summary>
    <dl className="obd-grid">{[...extra,...remaining].map(metric)}</dl>
  </details>}
  {s.storageError&&<p role="alert">{l('บันทึกข้อมูล OBD ไม่สำเร็จ','OBD storage failed')}</p>}
  <small>{l('อ่านข้อมูลอย่างเดียว · กดบันทึกเพื่อเก็บพร้อมทริป','Read only · Record to save readings with your trip')}</small>
 </section>;
}
