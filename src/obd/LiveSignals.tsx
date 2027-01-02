import {useId} from 'react';
import {locale} from '../i18n';
import {pids,type economy,type Reading} from './protocol';
import {isTemperature,loadPattern,signalTrend,staleMs,visibleSignal,windowMs,type Signal,type SignalHistory,type Temperature} from './signals';
import {TileGrid,type Card,type TileLayout} from './TileGrid';
import {FuelAmount} from './Fuel';

type Props={keys:Signal[];history:SignalHistory;now:number;limits:Record<Temperature,number>;layout:TileLayout;
 stats:ReturnType<typeof economy>;price:number;hasRate:boolean;trip:boolean};
const l=(th:string,en:string)=>locale==='th'?th:en;
const unit=(key:Signal)=>pids[key][3];
const name=(key:Signal)=>key==='atf'?l('น้ำมันเกียร์','AT fluid'):pids[key][locale==='th'?4:5];
const format=(key:Signal,n:number)=>n.toLocaleString(locale,{maximumFractionDigits:key==='voltage'?1:0});
const duration=(seconds:number)=>l(`${seconds} วิ.`,`${seconds} s`);

function chartScale(key:Signal,rows:Reading[]){
 if(key==='load'||key==='throttle')return [0,100];
 const values=rows.map(r=>r.value);
 const low=Math.min(...values),high=Math.max(...values);
 const minimum=key==='rpm'?1000:key==='voltage'?1:key==='fuel'?5:8;
 const margin=Math.max(0,minimum-(high-low))/2;
 return [low-margin,high+margin];
}

function Chart({metric,rows,now,wide=false}:{metric:Signal;rows:Reading[];now:number;wide?:boolean}){
 const gradient=useId();
 const [lo,hi]=chartScale(metric,rows);
 const width=wide?240:80,height=wide?28:44,inset=4;
 const x=(row:Reading)=>inset+(row.utcMs-(now-windowMs))/windowMs*(width-2*inset);
 const y=(row:Reading)=>height-inset-(row.value-lo)/(hi-lo)*(height-2*inset);
 const lines:string[]=[],fills:string[]=[];
 let start=0,path='';
 for(let i=0;i<rows.length;i++){
  const row=rows[i];
  path+=(i===start?'M':'L')+x(row).toFixed(1)+' '+y(row).toFixed(1);
  if(!rows[i+1]||rows[i+1].utcMs-row.utcMs>=staleMs){
   lines.push(path);
   fills.push(path+'V'+height+'H'+x(rows[start]).toFixed(1)+'Z');
   start=i+1;path='';
  }
 }
 const last=rows.at(-1)!;
 return <svg className="telemetry-chart" role="img"
   aria-label={l(`กราฟ${name(metric)} ย้อนหลัง 60 วินาที`,`Last 60 seconds of ${name(metric)}`)}
   viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
   <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
    <stop stopColor="currentColor" stopOpacity=".26"/><stop offset="1" stopColor="currentColor" stopOpacity=".025"/>
   </linearGradient></defs>
   <path d={fills.join('')} fill={`url(#${gradient})`}/>
   <path d={lines.join('')} stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"
    fill="none" strokeLinecap="round" strokeLinejoin="round"/>
   <path d={`M${x(last)} ${y(last)}h0`} stroke="currentColor" strokeWidth={wide?4:5}
    strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
 </svg>;
}

function interpretation(key:Signal,rows:Reading[],now:number,limits:Props['limits']){
 const latest=rows.at(-1);
 if(!latest||now-latest.utcMs>=staleMs)return {trend:'missing',note:l('รอข้อมูล','Waiting')};
 if(key==='fuel'&&latest.value<25)return {trend:'low',tone:'amber',note:l('ต่ำกว่า ¼ ถัง','Below ¼ tank')};
 if(key==='load'){
  const load=loadPattern(rows,now);
  return {trend:load.high?'effort':'live',note:load.sustained?l('โหลดสูง ','High ')+duration(load.seconds):''};
 }
 const temperature=isTemperature(key);
 const limit=temperature?limits[key]:0;
 if(limit>0&&latest.value>=limit){
  return {trend:'threshold',tone:'red',note:l('ถึงเกณฑ์ ','Limit ')+limit+' °C'};
 }
 if(temperature||key==='voltage'){
  const trend=temperature?signalTrend(rows,now,3,2):signalTrend(rows,now,.4,.25);
  if(trend.kind==='rising'||trend.kind==='falling'){
   const delta=(trend.change>0?'+':'')+format(key,trend.change);
   return {trend:trend.kind,tone:temperature&&trend.kind==='rising'?'amber':undefined,
    note:delta+' '+unit(key)+' / '+duration(trend.seconds)};
  }
  return {trend:trend.kind,note:trend.kind==='steady'?l('ทรงตัว','Steady'):''};
 }
 return {trend:'live',note:''};
}

export function LiveSignals({keys,history,now,limits,stats,price,hasRate,trip,layout}:Props){
 const {left,kmPerLitre,measured,perKm,range}=stats;
 const signals=keys.map(key=>{
  const rows=visibleSignal(history[key]??[],now);
  const status=interpretation(key,rows,now,limits);
  const latest=status.trend==='missing'?undefined:rows.at(-1);
  return {key,rows,latest,...status};
 }).filter(({key,latest})=>!isTemperature(key)||latest!==undefined);
 const level=signals.find(s=>s.key==='fuel')?.latest?.value;
 const tankLabel=level==null?name('fuel'):level<25?l('น้ำมันต่ำกว่า ¼','Fuel below ¼'):
   level>=90?l('น้ำมันใกล้เต็ม','Almost full'):level>=45&&level<=55?l('น้ำมันครึ่งถัง','Half tank'):name('fuel');
 const cards:Card[]=signals.map(({key,rows,latest,tone,trend,note})=>({
  id:key,title:key==='fuel'?tankLabel:name(key),tone,trend,content:<>
   <div className="tile-reading">
    <strong>{!latest?'—':key==='fuel'?<FuelAmount left={left}/>:<>{format(key,latest.value)}<small>{unit(key)}</small></>}</strong>
    {key==='fuel'&&latest&&left==null?<span>{l('ตั้งค่าความจุถัง','Set tank size')}</span>:note&&trend!=='low'&&<span>{note}</span>}
   </div>
   {latest&&(key!=='fuel'||left!=null)&&<Chart metric={key} rows={rows} now={now}/>}
  </>
 }));
 if(keys.includes('fuel')||hasRate){
  const source=measured?(trip?l('เฉลี่ยทริปนี้','Trip average'):l('เฉลี่ยจาก OBD','OBD average')):
    kmPerLitre!=null?l('ค่าเฉลี่ยที่กรอก','Entered avg.'):l('อัตราสิ้นเปลือง','Economy');
  cards.push({id:'economy',title:source,content:<div className="tile-estimate">
   <strong>{kmPerLitre?.toFixed(1)??'—'} <small>{l('กม./ลิตร','km/L')}</small></strong>
   <span>{kmPerLitre==null?(hasRate?l('กำลังเก็บข้อมูล','Collecting data'):l('ตั้งค่า กม./ลิตร','Set km/L in settings')):
    price>0?`${price.toFixed(2)} ${l('บาท/ลิตร','THB/L')}`:l('กรอกราคาน้ำมัน','Set fuel price')}</span>
  </div>});
  if(keys.includes('fuel'))cards.push({id:'range',title:l('วิ่งได้อีก','Est. range'),content:<div className="tile-estimate">
   <strong>{range!=null?'≈'+range.toLocaleString(locale):'—'} <small>{l('กม.','km')}</small></strong>
   <span>{level==null?l('รอระดับน้ำมัน','Waiting for level'):left==null?l('ตั้งค่าความจุถัง','Set tank size'):
    range==null?l('รอค่า กม./ลิตร','Waiting for km/L'):perKm!=null?
     `≈${perKm.toFixed(2)} ${l('บาท/กม.','THB/km')}`:l('ระยะโดยประมาณ','Estimated distance')}</span>
  </div>});
 }
 if(!cards.length)return null;
 const recent=signals.filter(s=>isTemperature(s.key)||s.key==='load');
 return <section className="telemetry" aria-label={l('ภาพรวมการขับ','Driving overview')}>
  <TileGrid cards={cards} {...layout}/>
  {recent.length>0&&<section className="telemetry-recent">
   <header><strong>{l('แนวโน้มล่าสุด','Recent activity')}</strong><small>{duration(60)}</small></header>
   {recent.map(({key,rows,latest,tone})=><div key={key} data-tone={tone}>
    <span>{name(key)}</span>
    {latest?<Chart metric={key} rows={rows} now={now} wide/>:<span>—</span>}
   </div>)}
  </section>}
 </section>;
}
