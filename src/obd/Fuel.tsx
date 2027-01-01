import {useState} from 'react';
import {locale} from '../i18n';
import {fuelStats,type FuelTotal} from './protocol';
import {load,save} from './session';

const l=(th:string,en:string)=>locale==='th'?th:en;
type Props={id:string,total:FuelTotal,level?:number,rate:boolean,history?:boolean};
export function Fuel({id,total,level,rate,history}:Props){
 const key='fuel-'+id;
 const [settings,set]=useState(()=>load(key,{price:load('price',''),tank:load('tank','')}));
 const {price,tank}=settings;
 const litres=rate?total.litres:null;
 const {cost,left}=fuelStats(litres,level,Number(price),Number(tank));
 function field(name:'price'|'tank',title:string){
  return <label>{title}<input type="number" inputMode="decimal" min="0.01" step="0.01" placeholder="—"
   value={settings[name]} onChange={e=>{
    const v=e.target.value;
    if(v!==''&&(!Number.isFinite(+v)||+v<0))return;
    const next={...settings,[name]:v};
    set(next);
    if(id)save(key,next);
    if(!history)save(name,v);
   }}/></label>;
 }
 if(!rate&&level==null)return null;
 const measured=litres!=null||left!=null;
 return <section className="obd-fuel">
  {measured&&<>
   <small>{history?l('ทั้งทริป','Trip'):id?l('ทริปนี้','This trip'):l('ตั้งแต่เชื่อมต่อ','Since connection')}
    {litres!=null&&<> · {l('เฉพาะช่วงที่วัดได้','Sampled only')} {Math.floor(total.coverage/60000)}:{String(Math.floor(total.coverage/1000)%60).padStart(2,'0')}</>}
   </small>
   <dl className="obd-grid">
    {litres!=null&&<div><dt>{l('ใช้ไป','Used')}</dt><dd>{litres.toFixed(2)} <small>{l('ลิตร','L')}</small></dd></div>}
    {left!=null&&<div><dt>{history?l('เหลือล่าสุด','Last level'):l('คงเหลือ','Remaining')}</dt><dd>≈{left.toFixed(1)} <small>{l('ลิตร','L')}</small></dd></div>}
    {cost!=null&&<div><dt>{l('ค่าน้ำมัน','Fuel cost')}</dt><dd>฿{cost.toFixed(2)}</dd></div>}
   </dl>
  </>}
  <details>
   <summary>{l('ตั้งค่าน้ำมัน','Fuel settings')}{rate&&+price>0?' · ฿'+price+l('/ลิตร','/L'):''}{level!=null&&+tank>0?' · '+tank+l(' ลิตร',' L'):''}</summary>
   {rate&&field('price',l('ราคา (บาท/ลิตร)','Price (THB/L)'))}
   {level!=null&&field('tank',l('ความจุถัง (ลิตร)','Tank capacity (L)'))}
  </details>
 </section>;
}
