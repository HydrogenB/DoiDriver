import {useEffect,useRef,useState} from 'react';
import {Icon} from './Icon';
import type {DriveProps,Snapshot} from './Drive';
import {locale,t} from './i18n';
import {kilometers,meters} from './format';
import {summarize,type Summary} from './history/stats';

type Item=Snapshot['history'][number];

// Project each continuous segment independently onto the same local grid.
function miniature({routes,distance,driveMs,high}:Summary){
  let west=Infinity,east=-Infinity,north=-Infinity,south=Infinity;
  for(const route of routes)for(const p of route){
    west=Math.min(west,p.lon);east=Math.max(east,p.lon);
    south=Math.min(south,p.lat);north=Math.max(north,p.lat);
  }
  const cos=Math.cos((south+north)*Math.PI/360);
  const scale=Math.min(66/((east-west)*cos),48/(north-south));
  const lines:string[]=[];
  if(Number.isFinite(scale))for(const route of routes){
    const path:string[]=[];
    const step=Math.max(1,Math.ceil(route.length/180));
    for(let i=0;i<route.length;i++){
      if(i%step&&i!==route.length-1)continue;
      const p=route[i];
      path.push((42+(p.lon-(east+west)/2)*scale*cos).toFixed(1)+','+(32-(p.lat-(south+north)/2)*scale).toFixed(1));
    }
    if(path.length>1)lines.push(path.join(' '));
  }
  return {lines,distance,driveMs,high};
}

function RouteTile({lines}:{lines:string[]}){
  if(!lines.length)return <Icon name="mountain"/>;
  const end=lines.at(-1)!.split(' ').at(-1)!.split(',');
  const start=lines[0].split(' ')[0].split(',');
  return <svg aria-hidden="true" viewBox="0 0 84 64" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
    {lines.map((line,i)=><polyline key={i} points={line}/>)}
    <circle cx={start[0]} cy={start[1]} r="3.2" fill="var(--white)" strokeWidth="2"/>
    <circle cx={end[0]} cy={end[1]} r="4" fill="#f16a46" stroke="var(--white)" strokeWidth="1.5"/>
  </svg>;
}

function duration(ms:number){
  const s=Math.floor(ms/1000);
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(x=>String(x).padStart(2,'0')).join(':');
}

function Row({item,actions,open,busy}:{item:Item;actions:DriveProps['actions'];open:(id:string)=>void;busy:boolean}){
  const ref=useRef<HTMLButtonElement>(null);
  const [data,set]=useState<ReturnType<typeof miniature>|null>();
  useEffect(()=>{
    let active=true;
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting))return;
      observer.disconnect();
      actions.readTrip(item.id).then(trip=>{
        if(active)set(miniature(summarize([trip])));
      }).catch(()=>{if(active)set(null);});
    },{rootMargin:'80px'});
    observer.observe(ref.current!);
    return ()=>{active=false;observer.disconnect();};
  },[actions,item.id]);
  const dateLocale=locale==='th'?'th-TH':'en-GB';
  const day=item.started==null?'—':new Intl.DateTimeFormat(dateLocale,{day:'2-digit'}).format(item.started);
  const weekday=item.started==null?'':new Intl.DateTimeFormat(dateLocale,{weekday:'short'}).format(item.started);
  const time=item.started==null?t('oldTrip'):new Intl.DateTimeFormat(dateLocale,
    {hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(item.started);
  return <button ref={ref} className="trip-row" data-trip-id={item.id} disabled={busy} onClick={()=>open(item.id)}>
    <time className="trip-day" dateTime={item.started==null?undefined:new Date(item.started).toISOString()}>
      <strong>{day}</strong><small>{weekday}</small>
    </time>
    <span className="row-copy"><strong>{time}</strong>
    {data?<><span>{kilometers(data.distance)} {t('km')}{item.started!=null&&' · '+duration(data.driveMs)}</span>
      <small>{item.interrupted?t('gap'):data.high==null?t('history'):t('high')+' '+meters(data.high)}</small></>:
      <small>{data===null?t('libraryError'):t('libraryLoading')}</small>}</span>
    <span className="route-tile"><RouteTile lines={data?.lines??[]}/></span>
    <span className="row-arrow" aria-hidden="true">›</span>
  </button>;
}

export function TripList({snapshot,actions,open}:DriveProps & {open:(id:string)=>void}){
  if(!snapshot.history.length)return <div className="empty-trips">
    <svg width="210" viewBox="0 0 240 125" aria-hidden="true">
      <circle cx="155" cy="43" r="28" fill="#ffc755"/>
      <path d="M12 98 87 19 131 66 156 45 227 98Z" fill="#91c4ad"/>
      <path d="m66 41 21-22 24 26-19-8-8 7-8-6Z" fill="#fffefa"/>
      <path d="M8 99Q48 63 94 76T177 67Q202 68 232 99Z" fill="#39896e"/>
      <path d="M9 99Q44 81 102 91T221 88L232 99Z" fill="#16614e"/>
      <path d="M74 113C85 87 176 106 133 83S126 61 147 60" fill="none" stroke="#fff7cf" strokeWidth="4" strokeLinecap="round"/>
      <path d="M147 63Q125 42 147 37Q169 42 147 63" fill="#ee5d45"/><circle cx="147" cy="47" r="4" fill="white"/>
    </svg>
    <h3>{t('firstTrip')}</h3><p>{t('firstTripHint')}</p>
  </div>;
  const months=new Map<string,Item[]>();
  for(const item of [...snapshot.history].sort((a,b)=>(b.started??0)-(a.started??0))){
    const month=item.started==null?t('oldTrip'):new Date(item.started).toLocaleDateString(locale==='th'?'th-TH':'en-GB',{month:'long',year:'numeric'});
    if(!months.has(month))months.set(month,[]);
    months.get(month)!.push(item);
  }
  return <>{[...months].map(([month,items])=><section key={month} className="trip-month">
    <h3>{month}</h3>
    <div>{items.map(item=><Row key={item.id} item={item} actions={actions} open={open} busy={snapshot.busy}/>)}</div>
  </section>)}</>;
}
