import {useMemo} from 'react';
import {at,insights,type Key,pids,remainingLitres} from './protocol';
import {label,number} from './Dashboard';
import {Fuel,FuelAmount,useFuelSettings} from './Fuel';
import {locale} from '../i18n';
import type {TripSnapshot} from '../recorder/web';
import {sample} from '../media/timeline';
import {tripTime} from '../media/story';

const l=(th:string,en:string)=>locale==='th'?th:en;
type Mode='load'|'coolant'|'';
export function Analysis({trip,time,mode,change,seek}:{trip:TripSnapshot,time?:number,mode:Mode,change:(mode:Mode)=>void,seek:(ms:number)=>void}){
 const rows=trip.obd!;
 const total=useMemo(()=>insights(rows),[rows]);
 const {peaks,level}=total;
 const fuel=useFuelSettings(trip.trip.id,true);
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
  <Fuel key={trip.trip.id} id={trip.trip.id} total={total} level={level} rate={total.litres!=null} history configuration={fuel}/>
  {!!Object.keys(values).length&&<dl className="obd-grid">{(Object.keys(values) as Key[]).map(k=><div key={k}><dt>{label(k)}</dt>
   <dd>{k==='fuel'?<FuelAmount left={remainingLitres(values[k],+fuel.tank)}/>:<>{number(k,values[k])} <small>{pids[k][3]}</small></>}</dd>
  </div>)}</dl>}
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
export function Comparison({trips,range,tripCount,open,title}:{trips:TripSnapshot[];range:[number,number];
 tripCount:number;open:(id:string)=>void;title:(id:string)=>string}){
 const [from,to]=range;
 const data=useMemo(()=>trips.flatMap(t=>{
  if(!t.obd?.length)return [];
  const result=insights(t.obd,[from,to]);
  return result.coverage||Object.keys(result.peaks).length?[{id:t.trip.id,...result}]:[];
 }),[trips,from,to]);
 if(!data.length)return null;
 const coverage=data.reduce((sum,row)=>sum+row.coverage,0);
 const litres=data.reduce((sum,row)=>sum+(row.litres??0),0);
 const metrics=(['load','coolant'] as Key[]).filter(k=>data.some(row=>row.peaks[k]));
 const comparable=data.filter(row=>metrics.some(k=>row.peaks[k]));
 return <section className="stats-card stats-obd">
  <h3>{l('ข้อมูลรถ','Vehicle data')}</h3>
  <p>{l(`${data.length} จาก ${tripCount} ทริปมีข้อมูล OBD`,`${data.length} of ${tripCount} trips have OBD data`)}</p>
  {coverage>0&&<dl className="stats-data">
   <div><dt>{l('ใช้น้ำมัน','Fuel used')}</dt><dd>{litres.toFixed(2)} {l('ลิตร','L')}</dd></div>
   <div><dt>{l('ช่วงที่อ่านอัตราสิ้นเปลืองได้','Fuel-rate coverage')}</dt><dd>{tripTime(coverage)}</dd></div>
  </dl>}
  {comparable.length>0&&<details><summary>{l('เทียบค่าสูงสุดของแต่ละทริป','Compare trip peaks')}</summary>
   <table><thead><tr><th scope="col">{l('ทริป','Trip')}</th>
    {metrics.map(k=><th key={k} scope="col">{label(k)}</th>)}</tr></thead>
    <tbody>{comparable.map(({id,peaks})=><tr key={id}><th scope="row"><button type="button" onClick={()=>open(id)}>{title(id)}</button></th>
     {metrics.map(k=><td key={k}>{peaks[k]?number(k,peaks[k]?.value)+' '+pids[k][3]:'—'}</td>)}</tr>)}</tbody></table>
  </details>}
 </section>;
}
