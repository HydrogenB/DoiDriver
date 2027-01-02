import {useCallback,useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {TripName,subscribeToTripNames,tripName,useTripName} from './history/TripName';
import {Icon} from './Icon';
import type {DriveProps,Snapshot} from './Drive';
import {locale,t} from './i18n';
import {kilometers,meters} from './format';
import type {Summary} from './history/stats';
import {localPlaces,routeTitle,tripDate,tripDetails} from './history/trip-display';
import {tripTime} from './media/story';

type Item=Snapshot['history'][number];

// Project each continuous segment independently onto the same local grid.
function miniature({routes}:Summary){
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
  return lines;
}

function RouteTile({lines}:{lines:string[]}){
  if(!lines.length)return <Icon name="mountain"/>;
  const end=lines.at(-1)!.split(' ').at(-1)!.split(',');
  const start=lines[0].split(' ')[0].split(',');
  return <svg aria-hidden="true" viewBox="0 0 84 64" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
    {lines.map((line,i)=><polyline key={i} points={line} pathLength={1}/>)}
    <circle cx={start[0]} cy={start[1]} r="3.2" fill="var(--white)" strokeWidth="2"/>
    <circle cx={end[0]} cy={end[1]} r="4" fill="#f16a46" stroke="var(--white)" strokeWidth="1.5"/>
  </svg>;
}

type DisplaySummary=Pick<Summary,'routes'|'distance'|'driveMs'|'high'|'ascent'|'descent'|'hasElevationPair'>&{lines:string[]};
type ReadSummary=(id:string)=>Promise<DisplaySummary|null>;
function summarizeForList(trip:Awaited<ReturnType<DriveProps['actions']['readTrip']>>):DisplaySummary{
  const summary=tripDetails(trip);
  const endpoints=[summary.routes[0]?.[0],summary.routes.at(-1)?.at(-1)].filter(p=>p!==undefined);
  return {distance:summary.distance,driveMs:summary.driveMs,high:summary.high,
    ascent:summary.ascent,descent:summary.descent,hasElevationPair:summary.hasElevationPair,
    lines:miniature(summary),routes:endpoints.length?[endpoints]:[]};
}
type LocalPlaces=Awaited<ReturnType<typeof localPlaces>>;
function Row({item,read,summary,places,open,busy}:{item:Item;read:ReadSummary;summary?:DisplaySummary|null;
  places:LocalPlaces;open:(id:string)=>void;busy:boolean}){
  const ref=useRef<HTMLDivElement>(null);
  const data=summary;
  const lines=data?.lines??[];
  useEffect(()=>{
    if(data!==undefined)return;
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting))return;
      observer.disconnect();
      void read(item.id);
    },{rootMargin:'80px'});
    observer.observe(ref.current!);
    return ()=>observer.disconnect();
  },[read,item.id,data]);
  const title=useTripName(item.id)||(data&&routeTitle(data,places));
  return <div ref={ref} className="trip-row" data-trip-id={item.id}>
    <button type="button" className="trip-hit" aria-label={title||tripDate(item.started)||t("oldTrip")} disabled={busy} onClick={()=>open(item.id)}/>
    <span className="route-tile"><RouteTile lines={lines}/></span>
    <span className="row-copy">
      <strong><TripName disabled={busy} id={item.id} fallback={title||tripDate(item.started)||t('oldTrip')}/></strong>
      {title&&item.started!==null&&<time dateTime={new Date(item.started).toISOString()}>{tripDate(item.started)}</time>}
      {item.interrupted&&<small>{t('gap')}</small>}
      {data===undefined&&<small>{t('libraryLoading')}</small>}
      {data===null&&<small>{t('tripReadFailed')}</small>}
    </span>
    {data&&<span className="row-metrics">
      <strong>{kilometers(data.distance)} {t('km')}</strong>
      <small>{[item.started!==null?tripTime(data.driveMs):'',data.high!==null?meters(data.high):''].filter(Boolean).join(' · ')}</small>
    </span>}
    <span className="row-arrow"><Icon name="chevron"/></span>
  </div>;
}

function monthKey(time:number|null){
  if(time===null)return 'legacy';
  const date=new Date(time);
  return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0');
}

function tripCountLabel(count:number){
  return count.toLocaleString(locale)+' '+t(count===1?'tripCountOne':'tripCountUnit');
}

export function useTripSummaries(actions:DriveProps['actions'],visible:boolean){
  const [places,setPlaces]=useState<LocalPlaces>(null);
  const [summaries,setSummaries]=useState<Record<string,DisplaySummary|null>>({});
  const requests=useRef(new Map<string,Promise<DisplaySummary|null>>());
  const live=useRef(true);
  useEffect(()=>{live.current=true;return ()=>{live.current=false;};},[]);
  useEffect(()=>{
    if(!visible)return;
    let active=true;
    void localPlaces().then(value=>{if(active)setPlaces(value);});
    return ()=>{active=false;};
  },[visible]);
  const read=useCallback((id:string)=>{
    const existing=requests.current.get(id);
    if(existing)return existing;
    const request=actions.readTrip(id).then(summarizeForList).catch(()=>null).then(value=>{
      if(live.current)setSummaries(values=>({...values,[id]:value}));
      return value;
    });
    requests.current.set(id,request);
    return request;
  },[actions]);
  return {places,summaries,read};
}

export function GroupTrip({item,cache}:{item:Item;cache:ReturnType<typeof useTripSummaries>}){
  const data=cache.summaries[item.id];
  const name=useTripName(item.id)||(data&&routeTitle(data,cache.places));
  const date=tripDate(item.started);
  return <>
    <span className="route-tile"><RouteTile lines={data?.lines??[]}/></span>
    <span className="group-copy">
      <strong><TripName id={item.id} fallback={name||date||t('oldTrip')}/></strong>
      {name&&date&&<time>{date}</time>}
      {!data&&<small>{t(data===null?'libraryError':'libraryLoading')}</small>}
    </span>
    {data&&<span className="row-metrics">
      <strong>{kilometers(data.distance)} {t('km')}</strong>
      {item.started!==null&&<small>{tripTime(data.driveMs)}</small>}
    </span>}
  </>;
}

export function TripList({snapshot,actions,open,visible=true}:DriveProps & {open:(id:string)=>void;visible?:boolean}){
  const [filter,filterBy]=useState('');
  const [month,chooseMonth]=useState('');
  const {places,summaries,read}=useTripSummaries(actions,visible);
  const ordered=useMemo(()=>[...snapshot.history].sort((a,b)=>(b.started??0)-(a.started??0)),[snapshot.history]);
  const monthOptions=new Map(ordered.map(item=>[monthKey(item.started),item.started===null?t('oldTrip'):
    new Date(item.started).toLocaleDateString(locale==='th'?'th-TH':'en-GB',{month:'long',year:'numeric'})]));
  const query=filter.trim().toLocaleLowerCase(locale);
  const activeMonth=monthOptions.has(month)?month:'';
  const candidates=ordered.filter(item=>!activeMonth||monthKey(item.started)===activeMonth);
  // Renaming a trip can change whether it belongs in the current search.
  const namesSnapshot=useSyncExternalStore(subscribeToTripNames,()=>query?
    JSON.stringify(candidates.map(item=>tripName(item.id))):'[]');
  const names=useMemo(()=>JSON.parse(namesSnapshot) as string[],[namesSnapshot]);
  const ids=JSON.stringify(candidates.map(item=>item.id));
  useEffect(()=>{
    if(!visible)return;
    let cancelled=false;
    const queue=JSON.parse(ids) as string[];
    const worker=async()=>{
      while(!cancelled&&queue.length)await read(queue.shift()!);
    };
    void Promise.all([worker(),worker()]);
    return ()=>{cancelled=true;};
  },[ids,read,visible]);
  const matches=candidates.filter((item,index)=>{
    if(!query)return true;
    const summary=summaries[item.id];
    const date=tripDate(item.started);
    const local=summary&&routeTitle(summary,places);
    const iso=item.started===null?'':new Date(item.started).toISOString().slice(0,10);
    return [names[index],local,date,iso,item.label,item.started===null?t('oldTrip'):''].some(value=>
      typeof value==='string'&&value.toLocaleLowerCase(locale).includes(query));
  });
  const pending=candidates.some(item=>summaries[item.id]===undefined);
  const searching=!!query&&pending;
  const totals={distance:0,ascent:0,descent:0,elevation:false,readable:0};
  for(const item of matches){
    const data=summaries[item.id];
    if(!data)continue;
    totals.distance+=data.distance;
    totals.ascent+=data.ascent;
    totals.descent+=data.descent;
    totals.elevation||=data.hasElevationPair;
    totals.readable++;
  }
  const partial=candidates.some(item=>summaries[item.id]===null);
  const months=new Map<string,Item[]>();
  for(const item of matches){
    const key=monthKey(item.started);
    if(!months.has(key))months.set(key,[]);
    months.get(key)!.push(item);
  }
  function clearFilters(){
    filterBy('');
    chooseMonth('');
  }
  if(!snapshot.history.length)return <div className="empty-trips">
    <img className="trip-empty-art" src="/mountain-drive.webp" alt="" width="260" height="130"/>
    <h3>{t('firstTrip')}</h3><p>{t('firstTripHint')}</p>
  </div>;
  return <>
    <div className="trip-list-filters">
      <div className="trip-search">
        <Icon name="search"/>
        <input type="search" aria-label={t('tripSearch')} placeholder={t('tripSearch')} value={filter}
          onChange={event=>filterBy(event.target.value)}/>
      </div>
      <select aria-label={t('thaiMonth')} value={activeMonth} onChange={event=>chooseMonth(event.target.value)}>
        <option value="">{t('tripAllMonths')}</option>
        {[...monthOptions].map(([key,name])=><option key={key} value={key}>{name}</option>)}
      </select>
    </div>
    {matches.length>0&&<section className="trip-list-totals" aria-labelledby="trip-list-totals-title" aria-busy={pending}>
      <header>
        <h3 id="trip-list-totals-title">{t('tripListTotals')}</h3>
        <span>{tripCountLabel(matches.length)}</span>
      </header>
      <dl>
        <div><dt>{t('distance')}</dt><dd>{pending||!totals.readable?'—':kilometers(totals.distance)+' '+t('km')}</dd></div>
        <div><dt>{t('ascent')}</dt><dd>{pending||!totals.elevation?'—':meters(totals.ascent)}</dd></div>
        <div><dt>{t('descent')}</dt><dd>{pending||!totals.elevation?'—':meters(totals.descent)}</dd></div>
      </dl>
      {!pending&&partial&&<p>{t('tripListPartial')}</p>}
    </section>}
    {searching&&<p role="status">{t('tripSearchWorking')}</p>}
    {!searching&&!matches.length&&<div className="trip-no-results">
      <Icon name="search"/>
      <p role="status">{t('tripNoResults')}</p>
      <button type="button" className="button secondary" onClick={clearFilters}>{t('tripClearFilters')}</button>
    </div>}
    {[...months].map(([key,items])=><section key={key} className="trip-month">
      <h3>{monthOptions.get(key)}<small>{tripCountLabel(items.length)}</small></h3>
      <div>{items.map(item=><Row key={item.id} item={item} summary={summaries[item.id]} places={places}
        read={read} open={open} busy={snapshot.busy}/>)}</div>
    </section>)}
  </>;
}
