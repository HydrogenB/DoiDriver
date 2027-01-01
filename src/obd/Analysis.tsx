import {useMemo} from 'react';
import {at,insights,type Key,pids} from './protocol';
import {label,number} from './Dashboard';
import {Fuel} from './Fuel';
import {locale} from '../i18n';
import type {TripSnapshot} from '../recorder/web';
import {sample} from '../media/timeline';

const l=(th:string,en:string)=>locale==='th'?th:en;
type Mode='load'|'coolant'|'';
export function Analysis({trip,time,mode,change,seek}:{trip:TripSnapshot,time?:number,mode:Mode,change:(mode:Mode)=>void,seek:(ms:number)=>void}){
 const rows=trip.obd!;
 const total=useMemo(()=>insights(rows),[rows]);
 const {peaks,level}=total;
 const values=time==null?{}:at(rows,time);
 const climbs=useMemo(()=>{
  const {routes}=sample(trip,0);
  let ascent=0,used=0;
  for(const route of routes){
   let start=route[0];
   for(const p of route){
    const dt=p.utcMs-start.utcMs;
    if(dt<3000)continue;
    if(dt<=5000&&start.altitude!=null&&p.altitude!=null&&p.altitude-start.altitude>=2){
     const a=at(rows,start.utcMs).fuelRate,b=at(rows,p.utcMs).fuelRate;
     if(a!=null&&b!=null){ascent+=p.altitude-start.altitude;used+=(a+b)*dt/7200000;}
    }
    start=p;
   }
  }
  return ascent>=100?used*100/ascent:null;
 },[trip,rows]);
 return <section className="obd-summary">
  <h3>OBD</h3>
  <Fuel key={trip.trip.id} id={trip.trip.id} total={total} level={level} rate={total.litres!=null} history/>
  {!!Object.keys(values).length&&<dl className="obd-grid">{(Object.keys(values) as Key[]).map(k=><div key={k}><dt>{label(k)}</dt><dd>{number(k,values[k])} <small>{pids[k][3]}</small></dd></div>)}</dl>}
  {(peaks.load||peaks.coolant)&&<label>{l('สีเส้นทาง','Route colour')} <select value={mode} onChange={e=>change(e.target.value as Mode)}>
   <option value="">GPS</option>
   {peaks.load&&<option value="load">{label('load')}</option>}
   {peaks.coolant&&<option value="coolant">{label('coolant')}</option>}
  </select></label>}
  {mode&&<div className="obd-scale">{l('ต่ำ','Low')} <i/> {l('สูง','High')}</div>}
  <h4>{l('ค่าสูงสุด · แตะเพื่อดูย้อนหลัง','Peaks · Tap to replay')}</h4>
  {(['rpm','load','coolant'] as Key[]).map(k=>{
   const r=peaks[k];if(!r)return null;
   const p=sample(trip,0).points.find(p=>p.utcMs>=r.utcMs&&p.utcMs-r.utcMs<5000);
   return <button className="button secondary" key={k} disabled={!p} onClick={()=>p&&seek(p.ms)}>{label(k)} {number(k,r.value)} {pids[k][3]}</button>;
  })}
  {climbs!==null&&<p>{l('ช่วงไต่ระดับโดยประมาณ','Estimated climbing fuel')} · {climbs.toFixed(2)} L / 100 m ↑</p>}
 </section>;
}
export function Comparison({trips}:{trips:TripSnapshot[]}){
 const data=useMemo(()=>trips.filter(t=>t.obd?.length).map(t=>({trip:t.trip,...insights(t.obd!)})),[trips]);
 if(data.length<2)return null;
 return <details className="obd-summary"><summary>{l('เปรียบเทียบทริป','Compare trips')} · OBD</summary>
 <table><thead><tr><th>{l('ทริป','Trip')}</th><th>RPM ↑</th><th>{label('load')} ↑</th><th>°C ↑</th></tr></thead>
 <tbody>{data.map(({trip,peaks})=><tr key={trip.id}><td>{new Date(trip.startedUTC!).toLocaleString(locale,{dateStyle:'short',timeStyle:'short'})}</td>
 {(['rpm','load','coolant'] as Key[]).map(k=><td key={k}>{number(k,peaks[k]?.value)}</td>)}</tr>)}</tbody></table></details>;
}
