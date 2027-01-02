import {useState} from 'react';
import {locale} from '../i18n';
import {tripTime} from '../media/story';
import {fuelStats,type FuelTotal} from './protocol';
import {load,save} from './session';

const l=(th:string,en:string)=>locale==='th'?th:en;
type Props={id:string,total:FuelTotal,level?:number,rate:boolean,history?:boolean,showSettings?:boolean};
export function useFuelSettings(id:string,history=false){
 const key='fuel-'+id;
 const [editing,setEditing]=useState<{id:string;price:string;tank:string}>();
 const defaults={price:load('price',''),tank:load('tank','')};
 const settings=editing?.id===id?editing:id?load(key,defaults):defaults;
 function field(name:'price'|'tank',title:string){
  return <label>{title}<input type="number" inputMode="decimal" min="0.01" step="0.01" placeholder="—"
   value={settings[name]} onChange={e=>{
    const v=e.target.value;
    if(v!==''&&(!Number.isFinite(+v)||+v<0))return;
    const next={price:settings.price,tank:settings.tank,[name]:v};
    if(id)save(key,next);
    if(!history)save(name,v);
    setEditing({id,...next});
   }}/></label>;
 }
 return {...settings,field};
}
export function Fuel({id,total,level,rate,history,showSettings=true,configuration}:Props & {
 configuration?:ReturnType<typeof useFuelSettings>;
}){
 const stored=useFuelSettings(id,history);
 const {price,tank,field}=configuration??stored;
 const litres=total.litres;
 const {cost,left}=fuelStats(litres,level,Number(price),Number(tank));
 if(!rate&&level==null&&litres==null)return null;
 const measured=litres!=null||level!=null;
 return <section className="obd-fuel">
  {measured&&<>
   <small>{history?l('ทั้งทริป','Trip'):id?l('ทริปนี้','This trip'):l('ตั้งแต่เชื่อมต่อ','Since connection')}
    {litres!=null&&<> · {l('ช่วงที่อ่านอัตราสิ้นเปลืองได้','Fuel-rate coverage')} {tripTime(total.coverage)}</>}
   </small>
   <dl className="obd-grid">
    {litres!=null&&<div><dt>{l('ใช้ไป','Used')}</dt><dd>{litres.toFixed(2)} <small>{l('ลิตร','L')}</small></dd></div>}
    {level!=null&&<div><dt>{history?l('เหลือล่าสุด','Last level'):l('คงเหลือ','Remaining')}</dt>
      <dd>{left!=null?<><span>≈{left.toFixed(1)} <small>{l('ลิตร','L')}</small></span>
        <small className="fuel-level-percent">{Math.round(level)}%</small></>:Math.round(level)+'%'}</dd></div>}
    {cost!=null&&<div><dt>{l('ค่าน้ำมันโดยประมาณ','Estimated fuel cost')}</dt><dd>฿{cost.toFixed(2)}</dd></div>}
   </dl>
  </>}
  {showSettings&&<details>
   <summary>{l('ตั้งค่าน้ำมัน','Fuel settings')}{rate&&+price>0?' · ฿'+price+l('/ลิตร','/L'):''}{level!=null&&+tank>0?' · '+tank+l(' ลิตร',' L'):''}</summary>
   {rate&&field('price',l('ราคา (บาท/ลิตร)','Price (THB/L)'))}
   {level!=null&&field('tank',l('ความจุถัง (ลิตร)','Tank capacity (L)'))}
  </details>}
 </section>;
}
