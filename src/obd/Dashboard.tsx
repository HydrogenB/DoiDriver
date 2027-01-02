import {useEffect,useState,useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import {Fuel,FuelAmount,useFuelSettings} from './Fuel';
import {LiveSignals} from './LiveSignals';
import {Icon} from '../Icon';
import {locale} from '../i18n';
import {android,canBle,canSerial,paired,type Device} from './link';
import {economy,pids,remainingLitres,type Key} from './protocol';
import {connect,disconnect,enableMazdaAtf,lastDevice,load,profiles,save,snapshot,subscribe} from './session';
import {signalKeys,staleMs,temperatures,tileOrder,type Tile} from './signals';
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
 const now=Date.now();
 return {state,now,value:(k:Key)=>{
  const r=state.values[k];return r&&now-r.utcMs<staleMs?r.value:undefined;
 }};
}
export function MapObd(){
 const {state,value}=useLive();
 const k=load<Key|null>('map',null);
 if(!k||!state.supported.includes(k)||value(k)===undefined)return null;
 if(k==='fuel'){
  const tank=load('tank','');
  const capacity=state.trip?load('fuel-'+state.trip,{tank}).tank:tank;
  const left=remainingLitres(value(k),+capacity);
  return left==null?null:<span className="map-obd">{label(k)} <FuelAmount left={left}/></span>;
 }
 return <span className="map-obd">{label(k)} {number(k,value(k))} {pids[k][3]}</span>;
}
export function Dashboard({altitude,bar}:{altitude:number|null;bar:HTMLDivElement|null}){
 const {state:s,value,now}=useLive();
 const [devices,setDevices]=useState<Device[]>();
 const [scan,setScan]=useState<'idle'|'waiting'|'failed'>('idle');
 const [choosing,chooseAdapter]=useState(false);
 const [settings,showSettings]=useState(false);
 const [order,setOrder]=useState(()=>tileOrder(load('tile-order',[])));
 const [draft,setDraft]=useState<Tile[]>();
 const editing=draft!==undefined;
 const [fuelScope,setFuelScope]=useState<{trip:string;scope:'connection'|'trip'}>();
 const [preset,change]=useState(()=>load('preset','mountain'));
 const [custom,choose]=useState<Key[]>(()=>load('custom',['load','coolant','voltage']));
 const [map,setMap]=useState(()=>load('map',''));
 const active=s.status==='connected',busy=s.status==='connecting'||s.status==='checking',closing=s.status==='disconnecting';
 useEffect(()=>{
  if(!active){setDraft(undefined);return;}
  if(!editing)return;
  function cancel(e:KeyboardEvent){
   if(e.key!=='Escape'||e.defaultPrevented||document.querySelector('.telemetry-card[data-dragging=true]'))return;
   e.preventDefault();
   setDraft(undefined);
  }
  document.addEventListener('keydown',cancel);
  return ()=>document.removeEventListener('keydown',cancel);
 },[active,editing]);
 const primaryAction=android||canBle||canSerial;
 const previous=lastDevice();
 const recent=previous&&(previous.kind==='classic'?android:previous.kind==='ble'&&canBle)?previous:undefined;
 const connectionScope=!s.trip||(fuelScope?.trip===s.trip&&fuelScope.scope==='connection');
 const fuelId=connectionScope?'':s.trip;
 const fuel=useFuelSettings(fuelId);
 const total=connectionScope?s.connectionFuel:s.tripFuel;
 const stats=economy(total,value('fuel'),+fuel.price,+fuel.tank,+fuel.baseline);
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
 const signals=signalKeys.filter(k=>s.supported.includes(k)&&(preset!=='custom'||custom.includes(k)));
 const ordered=preset==='custom'?selected:[...new Set([...selected,...available])];
 function metric(k:Key){
  if(k==='fuel')return <div key={k}><dt>{label(k)}</dt><dd><FuelAmount left={stats.left}/></dd></div>;
  const n=value(k)!;
  const runtime=k==='runtime';
  const clock=[Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':');
  return <div key={k}><dt>{label(k)}</dt><dd>{runtime?clock:number(k,n)} {!runtime&&<small>{pids[k][3]}</small>}</dd></div>;
 }
 const [aliases,rename]=useState(()=>load<Record<string,string>>('aliases',{}));
 const profile=s.device?s.device.kind+':'+s.device.id:'';
 const [limits,setLimits]=useState(()=>({
  coolant:load<Record<string,string>>('coolant-limits',{}),
  atf:load<Record<string,string>>('atf-limits',{}),
  oil:load<Record<string,string>>('oil-limits',{})
 }));
 const thermal=temperatures.filter(k=>s.supported.includes(k));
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
  {!active&&<header className="obd-head"><div><strong>{aliases[profile]||s.device?.name||l('ข้อมูลรถ','Vehicle data')}</strong>
    <small role="status">{messages[s.status]}{s.retrying&&' · '+l('จะลองเชื่อมใหม่','Retry scheduled')}</small></div>
  </header>}
  {active&&bar&&createPortal(draft?<aside className="layout-actions" aria-label={l('จัดเรียงหน้าปัด','Edit dashboard')}>
    <button type="button" className="layout-action" onClick={()=>setDraft(undefined)}>{l('ยกเลิก','Cancel')}</button>
    <button type="button" className="layout-action layout-save" onClick={()=>{
     save('tile-order',draft);setOrder(draft);setDraft(undefined);
    }}>{l('บันทึก','Save')}</button>
  </aside>:<>
    <span role="status" data-live={!!available.length}>{available.length?messages.connected:l('รอข้อมูล','Waiting')}</span>
    <button type="button" className="layout-action layout-edit" aria-label={l('แก้ไขหน้าปัด','Edit dashboard')}
     onClick={()=>{
      showSettings(false);setDraft(order);
      document.getElementById('trip-content')?.scrollTo(0,0);
     }}>{l('แก้ไข','Edit')}</button>
    <button type="button" className="obd-settings-button" aria-label={l('ตั้งค่า OBD','OBD settings')}
      aria-expanded={settings} aria-controls="obd-settings" onClick={()=>{
       showSettings(!settings);
       if(!settings)document.getElementById('trip-content')?.scrollTo(0,0);
      }}><Icon name="settings"/></button>
  </>,bar)}
  {active&&settings&&<section id="obd-settings" className="obd-settings">
    <strong>{aliases[profile]||s.device?.name}</strong>
    <label>{l('หน้าปัด','Dashboard')}
     <select value={preset} onChange={e=>{change(e.target.value);save('preset',e.target.value);}}>
      {Object.keys(presets).map((id,i)=><option key={id} value={id}>{names[i]}</option>)}
     </select>
    </label>
    <label className="obd-atf">{l('อ่านอุณหภูมิน้ำมันเกียร์ Mazda 2','Mazda 2 transmission temperature')}
     <input type="checkbox" checked={s.supported.includes('atf')} onChange={e=>enableMazdaAtf(e.target.checked)}/>
    </label>
    <small>{l('สำหรับ Mazda 2 เกียร์อัตโนมัติ ยังไม่ได้ยืนยันกับรุ่นปี 2018','For automatic Mazda 2 vehicles. Unverified on the 2018 model.')}</small>
    {thermal.map(key=><label key={key}>{l('เตือน'+label(key)+'ที่ (°C)',label(key)+' alert (°C)')}
      <input type="number" inputMode="numeric" min="1" max="215" placeholder={l('ปิด','Off')} value={limits[key][profile]??''}
       onChange={e=>{
        const v=e.target.value;
        if(v!==''&&!e.target.validity.valid)return;
        const next={...limits[key],[profile]:v};setLimits({...limits,[key]:next});save(key+'-limits',next);
       }}/>
     </label>)}
    {!!thermal.length&&<small>{l('อุณหภูมิเครื่องวัดจากน้ำหล่อเย็น สีเหลืองเมื่อสูงขึ้น สีแดงเมื่อถึงค่าที่ตั้งแยกแต่ละรายการ ลบตัวเลขเพื่อปิด',
      'Engine temperature uses coolant. Amber indicates a rise. Red marks each configured limit. Clear to disable.')}</small>}
    {s.device?.kind!=='serial'&&<label>{l('ชื่อรถ','Vehicle name')} <input maxLength={40} value={aliases[profile]||''} placeholder={s.device?.name} onChange={e=>{
      const next={...aliases,[profile]:e.target.value};rename(next);save('aliases',next);
    }}/></label>}
    {fuel.field('price',l('ราคา (บาท/ลิตร)','Price (THB/L)'))}
    {fuel.field('tank',l('ความจุถัง (ลิตร)','Tank capacity (L)'))}
    {fuel.field('baseline',l('ค่าเฉลี่ยที่กรอก (กม./ลิตร)','Entered average (km/L)'))}
    <small>{l('ใช้ค่าเฉลี่ยที่กรอกจนกว่าจะวัดความเร็วและอัตราใช้น้ำมันคู่กันได้อย่างน้อย 1 กม. และใช้น้ำมัน 0.01 ลิตร ระยะที่เหลือเป็นค่าประมาณตามการขับ',
      'The entered average is used until paired speed and fuel-rate readings cover 1 km and 0.01 L. Range varies with driving.')}</small>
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
  {active&&draft&&<div className="layout-hint" role="status">
    {l('ลากหรือแตะสองกล่องเพื่อสลับตำแหน่งในกลุ่มเดียวกัน','Drag or tap two tiles to swap them within a group.')}
  </div>}
  {active&&<LiveSignals keys={signals} history={s.signals} now={now}
    layout={{order:draft??order,onReorder:draft?setDraft:undefined}}
    limits={{coolant:+limits.coolant[profile],atf:+limits.atf[profile],oil:+limits.oil[profile]}}
    stats={stats} price={+fuel.price} trip={!!fuelId}
    hasRate={s.supported.includes('fuelRate')&&s.supported.includes('speed')&&(preset!=='custom'||custom.includes('fuelRate'))}/>}
  {active&&ordered.length>0&&<details className="obd-rest"><summary><Icon name="obd"/>{l('ค่าทั้งหมด','All readings')} · {ordered.length}</summary>
    <dl className="obd-grid">{ordered.map(metric)}</dl>
  </details>}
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
  {altitude!=null&&<dl className="obd-terrain">
   <div><dt>{l('ความสูง','Altitude')}</dt><dd>{Math.round(altitude).toLocaleString(locale)} <small>{l('ม.','m')}</small></dd></div>
  </dl>}
  {s.storageError&&<p role="alert">{l('บันทึกข้อมูล OBD ไม่สำเร็จ','OBD storage failed')}</p>}
  <small>{l('อ่านข้อมูลอย่างเดียว · กดบันทึกเพื่อเก็บพร้อมทริป','Read only · Record to save readings with your trip')}</small>
 </section>;
}
