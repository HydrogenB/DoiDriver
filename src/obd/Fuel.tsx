import {useState} from 'react';
import {locale} from '../i18n';
import {tripTime} from '../media/story';
import {economy,fuelStats,type FuelTotal} from './protocol';
import {load,save} from './session';

const l=(th:string,en:string)=>locale==='th'?th:en;
export function FuelAmount({left}:{left:number|null}){
 return left==null?<>—</>:<>≈{left.toFixed(1)} <small>{l('ลิตร','L')}</small></>;
}
type Props={id:string,total:FuelTotal,level?:number,rate:boolean,history?:boolean,showSettings?:boolean};
export function useFuelSettings(id:string,history=false){
 const key='fuel-'+id;
 const [editing,setEditing]=useState<{id:string;price:string;tank:string;baseline:string}>();
 const defaults={price:load('price',''),tank:load('tank',''),baseline:load('baseline','')};
 const settings=editing?.id===id?editing:id?{...defaults,...load(key,{})}:defaults;
 function field(name:'price'|'tank'|'baseline',title:string){
  return <label>{title}<input type="number" inputMode="decimal" min="0.01" step="0.01" placeholder="—"
   value={settings[name]} onChange={e=>{
    const v=e.target.value;
    if(v!==''&&(!Number.isFinite(+v)||+v<0))return;
    const next={price:settings.price,tank:settings.tank,baseline:settings.baseline,[name]:v};
    if(id)save(key,next);
    if(!history)save(name,v);
    setEditing({id,...next});
   }}/></label>;
 }
 return {...settings,field};
}
export function Fuel({id,total,level,rate,history,showSettings=true,configuration}:Props & {
 configuration:ReturnType<typeof useFuelSettings>;
}){
 const {price,tank,baseline,field}=configuration;
 const litres=total.litres;
 const {cost,left}=fuelStats(litres,level,Number(price),Number(tank));
 const stats=economy(total,level,+price,+tank,+baseline);
 if(!rate&&level==null&&litres==null)return null;
 const measured=litres!=null||level!=null;
 return <section className="obd-fuel">
  {measured&&<>
   <small>{history?l('ทั้งทริป','Trip'):id?l('ทริปนี้','This trip'):l('ตั้งแต่เชื่อมต่อ','Since connection')}
    {litres!=null&&<> · {l('ช่วงที่อ่านอัตราสิ้นเปลืองได้','Fuel-rate coverage')} {tripTime(total.coverage)}</>}
   </small>
   {!showSettings&&left!=null&&<meter className="obd-tank-meter" min={0} max={+tank} value={left}
    aria-label={l('น้ำมันคงเหลือ','Fuel level')} aria-valuetext={'≈'+left.toFixed(1)+' '+l('ลิตร','L')}/>}
   <dl className="obd-grid">
    {litres!=null&&<div><dt>{l('ใช้ไป','Used')}</dt><dd>{litres.toFixed(2)} <small>{l('ลิตร','L')}</small></dd></div>}
    {level!=null&&<div><dt>{history?l('เหลือล่าสุด','Last level'):l('คงเหลือ','Remaining')}</dt>
      <dd>{left==null?<small>{l('ตั้งค่าความจุถัง','Set tank size')}</small>:<FuelAmount left={left}/>}</dd></div>}
    {cost!=null&&<div><dt>{l('ค่าน้ำมันโดยประมาณ','Estimated fuel cost')}</dt><dd>฿{cost.toFixed(2)}</dd></div>}
   </dl>
   {+price>0&&<small>{l('ราคาที่กรอก','Entered price')} · {(+price).toFixed(2)} {l('บาท/ลิตร','THB/L')}</small>}
   {stats.kmPerLitre!=null&&<small className="fuel-basis">
    {stats.measured?l('เฉลี่ยจาก OBD','OBD average'):l('ค่าเฉลี่ยที่กรอก','Entered average')} · {stats.kmPerLitre.toFixed(1)} {l('กม./ลิตร','km/L')}
    {stats.perKm!=null&&<> · {stats.perKm.toFixed(2)} {l('บาท/กม.','THB/km')}</>}
    {stats.range!=null&&<> · {history?l('จากระดับล่าสุด','At last reading'):l('วิ่งได้อีก','Range')} ≈{stats.range.toLocaleString(locale)} {l('กม.','km')}</>}
   </small>}
  </>}
  {showSettings&&<details>
   <summary>{l('ตั้งค่าน้ำมัน','Fuel settings')}{rate&&+price>0?' · ฿'+price+l('/ลิตร','/L'):''}{level!=null&&+tank>0?' · '+tank+l(' ลิตร',' L'):''}</summary>
   {field('price',l('ราคา (บาท/ลิตร)','Price (THB/L)'))}
   {level!=null&&field('tank',l('ความจุถัง (ลิตร)','Tank capacity (L)'))}
   {!stats.measured&&field('baseline',l('ค่าเฉลี่ยที่กรอก (กม./ลิตร)','Entered average (km/L)'))}
  </details>}
 </section>;
}
