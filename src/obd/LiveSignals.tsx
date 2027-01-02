import {useId,useState,type ReactNode} from 'react';
import {locale} from '../i18n';
import {pids,type Reading} from './protocol';
import {isTemperature,loadPattern,signalTrend,staleMs,visibleSignal,windowMs,type Group,type Signal,type SignalHistory,type Temperature} from './signals';
import {TileGrid,type Card,type TileLayout} from './TileGrid';
import {arraySwap} from '@dnd-kit/sortable';
import {FuelOverview,type LiveFuel} from './Fuel';

type Props={keys:Signal[];history:SignalHistory;now:number;limits:Record<Temperature,number>;layout:TileLayout;
 groups:Group[];moveGroup?:(next:Group[])=>void;fuel?:LiveFuel;extra:ReactNode[];altitude:number|null};
const l=(th:string,en:string)=>locale==='th'?th:en;
const unit=(key:Signal)=>pids[key][3];
const name=(key:Signal)=>key==='atf'?l('น้ำมันเกียร์','AT fluid'):pids[key][locale==='th'?4:5];
const format=(key:Signal,n:number)=>n.toLocaleString(locale,{maximumFractionDigits:key==='voltage'?1:0});
const duration=(seconds:number)=>l(`${seconds} วิ.`,`${seconds} s`);

export function ageLabel(now:number,utcMs?:number){
 if(utcMs==null||now-utcMs<staleMs)return '';
 const seconds=Math.floor((now-utcMs)/1000);
 return l('ล่าสุด '+seconds+' วิ. ก่อน',seconds+' s ago');
}

function chartScale(key:Signal,rows:Reading[]){
 if(key==='load'||key==='throttle')return [0,100];
 const values=rows.map(r=>r.value);
 const low=Math.min(...values),high=Math.max(...values);
 const minimum=key==='rpm'?1000:key==='voltage'?1:key==='fuel'?5:8;
 const margin=Math.max(0,minimum-(high-low))/2;
 return [low-margin,high+margin];
}

function Chart({metric,rows,now}:{metric:Signal;rows:Reading[];now:number}){
 const gradient=useId();
 const [lo,hi]=chartScale(metric,rows);
 const width=108,height=26,inset=3;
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
    <stop stopColor="currentColor" stopOpacity=".12"/><stop offset="1" stopColor="currentColor" stopOpacity=".025"/>
   </linearGradient></defs>
   <path d={fills.join('')} fill={`url(#${gradient})`}/>
   <path d={lines.join('')} stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"
    fill="none" strokeLinecap="round" strokeLinejoin="round"/>
   <path d={`M${x(last)} ${y(last)}h0`} stroke="currentColor" strokeWidth={4}
    strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
 </svg>;
}

function interpretation(key:Signal,rows:Reading[],now:number,limits:Props['limits']){
 const latest=rows.at(-1);
 if(!latest||now-latest.utcMs>=staleMs)return {trend:'missing',note:''};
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

export function LiveSignals({keys,history,now,limits,layout,groups,moveGroup,fuel,extra,altitude}:Props){
 const [more,showMore]=useState(false);
 const [details,showDetails]=useState(false);
 const thermal:Card[]=[],advanced:Card[]=[];
 const warnings:{id:string;tone:string;text:string}[]=[];
 for(const key of keys){
  if(key==='fuel')continue;
  const rows=visibleSignal(history[key]??[],now);
  const {tone,trend,note}=interpretation(key,rows,now,limits);
  const latest=history[key]?.at(-1);
  const age=ageLabel(now,latest?.utcMs);
  if(isTemperature(key)&&!latest)continue;
  const title=name(key);
  if(tone==='red'&&latest&&isTemperature(key)){
   warnings.push({id:key,tone,text:title+' '+format(key,latest.value)+'°C · '+l('ถึงเกณฑ์ที่ตั้งไว้ ','Limit ')+limits[key]+'°C'});
  }
  const card:Card={id:key,title,tone,trend,content:<>
    <strong style={age?{color:'var(--secondary)'}:undefined}>{latest?<>{format(key,latest.value)} <small>{unit(key)}</small></>:'—'}</strong>
    {age?<span style={{display:'block',height:'clamp(24px,7cqw,34px)',marginTop:4,color:'var(--secondary)'}}>{age}</span>:
      rows.length>0&&<Chart metric={key} rows={rows} now={now}/>}
    {note&&(tone==='amber'||trend==='effort')&&<span>{note}</span>}
  </>};
  (isTemperature(key)?thermal:advanced).push(card);
 }
 if(!fuel?.age&&fuel?.level!=null&&fuel.level<25)warnings.push({id:'fuel',tone:'amber',text:l('น้ำมันต่ำกว่า ¼ ถัง','Less than ¼ tank left')});
 const sorted=layout.order.flatMap(id=>advanced.filter(card=>card.id===id));
 const count=Math.max(0,sorted.length-3)+extra.length+(altitude!=null?1:0);
 const visible=groups.filter(group=>group==='fuel'?!!fuel:group==='temperature'?thermal.length:advanced.length||count);
 const titles={fuel:l('น้ำมันและค่าใช้จ่าย','Fuel & cost'),temperature:l('อุณหภูมิ','Temperatures'),advanced:l('ข้อมูลขั้นสูง','Advanced')};
 const expanded=more||!!moveGroup||!advanced.length;
 const toggle=(open:boolean,set:(v:boolean)=>void,label:string)=><button type="button" aria-expanded={open}
  onClick={()=>set(!open)}>{open?l('ย่อข้อมูล −','Less −'):label+' +'}</button>;
 if(!visible.length)return null;
 return <section className="telemetry" aria-label={l('ภาพรวมการขับ','Driving overview')}>
  {warnings.length>0&&<div className="obd-alerts" role="status">
   {warnings.map(w=><div key={w.id} data-tone={w.tone}>{w.text}</div>)}
  </div>}
  {visible.map((group,i)=>{
   const title=titles[group];
   const shift=(offset:number)=>moveGroup?.(arraySwap(groups,groups.indexOf(group),groups.indexOf(visible[i+offset])));
   return <section key={group} className="obd-section" data-group={group} aria-label={title}>
    <header><h3>{title}</h3>
     {moveGroup?<div className="group-moves">
      {i>0&&<button type="button" aria-label={l('เลื่อนขึ้น ','Move up ')+title} onClick={()=>shift(-1)}>↑</button>}
      {i<visible.length-1&&<button type="button" aria-label={l('เลื่อนลง ','Move down ')+title} onClick={()=>shift(1)}>↓</button>}
     </div>:group==='temperature'?<small>{duration(60)}</small>:
      group==='fuel'&&fuel?toggle(details,showDetails,fuel.price>0?fuel.price.toFixed(2)+l(' บาท/ลิตร',' THB/L'):l('รายละเอียด','Details')):
      count>0&&advanced.length>0?toggle(more,showMore,l('ดูอีก '+count+' ค่า',count+' more')):null}
    </header>
    {group==='fuel'&&fuel&&<FuelOverview data={fuel} layout={layout} hasLevel={keys.includes('fuel')} open={details&&!moveGroup}/>}
    {group==='temperature'&&<TileGrid {...layout} cards={thermal} className="temperature-row"/>}
    {group==='advanced'&&<>
     <TileGrid {...layout} cards={expanded?sorted:sorted.slice(0,3)} className="telemetry-cards"/>
     {expanded&&(!moveGroup||!advanced.length)&&(extra.length>0||altitude!=null)&&<dl className="obd-grid obd-rest">
      {extra}
      {altitude!=null&&<div><dt>{l('ความสูง','Altitude')}</dt><dd>{Math.round(altitude).toLocaleString(locale)} <small>{l('ม.','m')}</small></dd></div>}
     </dl>}
    </>}
   </section>;
  })}
 </section>;
}
