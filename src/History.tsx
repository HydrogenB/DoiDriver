import {Comparison} from './obd/Analysis';
import {TripList,GroupTrip,useTripSummaries} from './TripList';
import { Icon } from './Icon';
import { useEffect, useMemo, useRef, useState,type ReactNode } from 'react';
import { Replay } from './Replay';
import {TripDetail} from './TripDetail';
import { Transfer } from './archive/Transfer';
import { kilometers, meters } from './format';
import { locale,t } from './i18n';
import { ExportMedia } from './Export';
import thailand from './thailand.json';
import type { DriveProps } from './Drive';
import type { TripSnapshot } from './recorder/web';
import { group, groups, ungroup, type Group } from './history/library';
import { monthBounds,summarizeDashboard, type Summary } from './history/stats';
import { localPlaces,routeTitle,tripDate } from './history/trip-display';
import { tripName,useTripName } from './history/TripName';
import { tripTime } from './media/story';

// Count route visits rather than samples. Staying in a cell does not add heat.
export function visits(routes:Summary['routes'], project:(lon:number,lat:number)=>number[], size:number) {
  const count = new Uint8Array(size*size);
  for (const route of routes) {
    let last = -1;
    let previous:number[]|undefined;
    for (const point of route) {
      const [x,y] = project(point.lon,point.lat);
      const [a,b] = previous ?? [x,y];
      const steps = Math.max(1,Math.ceil(Math.max(Math.abs(x-a),Math.abs(y-b))));
      for (let i=1;i<=steps;i++) {
        const col = Math.floor(a+(x-a)*i/steps), row = Math.floor(b+(y-b)*i/steps);
        const cell = row*size+col;
        if (col<0 || row<0 || col>=size || row>=size) { last=-1; continue; }
        if (cell!==last && count[cell]<3) count[cell]++;
        last=cell;
      }
      previous=[x,y];
    }
  }
  return count;
}

function Heatmap({routes}:{routes:Summary['routes']}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fit,setFit] = useState(false);
  const dark=document.documentElement.dataset.theme==='dark';
  const palette=useMemo(()=>dark?['#83d9ba','#f3b96e','#f299cc']:['#007468','#c25900','#922066'],[dark]);
  useEffect(()=>{
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const size = 500;
    let west=97,east=106,north=21,south=5;
    if (fit && routes.length) {
      west=south=Infinity;
      east=north=-Infinity;
      for (const route of routes) for (const {lat,lon} of route) {
        west=Math.min(west,lon); east=Math.max(east,lon);
        north=Math.max(north,lat); south=Math.min(south,lat);
      }
    }
    const scale = (size-30)/Math.max(.002,east-west,north-south);
    const project = (lon:number,lat:number)=>[
      size/2+(lon-(west+east)/2)*scale, size/2+((north+south)/2-lat)*scale
    ];
    ctx.fillStyle=dark?'#132923':'#e3edef';
    ctx.fillRect(0,0,size,size);
    ctx.beginPath();
    for (const polygon of thailand) for (const ring of polygon) {
      for (const [i,[lon,lat]] of ring.entries()) {
        const [x,y]=project(lon,lat);
        if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
      }
      ctx.closePath();
    }
    ctx.fillStyle=dark?'#294638':'#fffef8';
    ctx.fill('evenodd');
    ctx.strokeStyle=dark?'#668c76':'#acbcb1';
    ctx.stroke();
    const cells = visits(routes,project,size);
    palette.forEach((color,index)=>{
      ctx.fillStyle=color;
      cells.forEach((n,i)=>{
        if (n===index+1) ctx.fillRect(i%size-2,Math.floor(i/size)-2,5,5);
      });
    });
  },[routes,fit,dark,palette]);
  return <section className="stats-card stats-map">
    <header><h3>{t('statsRoutes')}</h3>
    <button type="button" className="button secondary" onClick={()=>setFit(!fit)}>{t(fit?'allThailand':'fitTrips')}</button></header>
    <canvas ref={canvas} width={500} height={500} aria-label={t(fit?'statsRoutes':'allThailand')}/>
    <ul>{palette.map((color,i)=><li key={color}><i style={{backgroundColor:color}}/>{t(['statsPassOne','statsPassTwo','statsPassMore'][i])}</li>)}</ul>
  </section>;
}

function monthLabel(month:string,short=false){
  return new Date(month+'-01T00:00:00Z').toLocaleDateString(locale,{month:short?'short':'long',year:short?'2-digit':'numeric',timeZone:'UTC'});
}

function DistanceChart({month,periods,months}:{month:string;periods:Map<string,number>;months:string[]}){
  if(!periods.size)return null;
  const [,end]=monthBounds(month||undefined);
  const days=month?new Date(end+7*3600000-1).getUTCDate():0;
  const buckets=month?Array.from({length:days},(_,i)=>month+'-'+String(i+1).padStart(2,'0')):[...months].reverse();
  const max=Math.max(1,...periods.values());
  return <section className="stats-card">
    <h3>{t(month?'statsDaily':'statsMonthly')}</h3>
    <ol className="stats-bars" data-daily={!!month} aria-label={t('distance')}>
      {buckets.map((key,i)=>{
        const distance=periods.get(key)??0;
        const label=month?String(i+1):monthLabel(key,true);
        const value=kilometers(distance)+' '+t('km');
        return <li key={key} title={label+' · '+value}>
          <span className="sr">{label} · {value}</span>
          <i aria-hidden="true" style={{height:(distance/max*100)+'%'}}/>
          <small aria-hidden="true">{!month||i%7===0?label:''}</small>
        </li>;
      })}
    </ol>
  </section>;
}

function LinkedTripName({id,fallback}:{id:string;fallback:string}){
  return <>{useTripName(id)||fallback}</>;
}

function Stats({trips,month,setMonth,open,unread}:{trips:TripSnapshot[];month:string;
  setMonth:(month:string)=>void;open:(id:string)=>void;unread:number}){
  const {summary:s,periods,trips:included}=useMemo(()=>summarizeDashboard(trips,month||undefined),[trips,month]);
  const months=useMemo(()=>{
    const options=new Set<string>();
    for(const {trip,fixes} of trips){
      if(trip.source==='demo'||trip.state==='recording')continue;
      let previousDay:number|undefined;
      for(const {utcMs} of fixes){
        const day=Math.floor((utcMs+7*3600000)/86400000);
        if(day===previousDay)continue;
        previousDay=day;
        options.add(new Date(day*86400000).toISOString().slice(0,7));
      }
    }
    return [...options].sort().reverse();
  },[trips]);
  const [places,setPlaces]=useState<Awaited<ReturnType<typeof localPlaces>>>(null);
  useEffect(()=>{
    let active=true;
    void localPlaces().then(value=>{if(active)setPlaces(value);});
    return ()=>{active=false;};
  },[]);
  const tripById=new Map(trips.map(trip=>[trip.trip.id,trip]));
  const metadata=new Map(included.map(trip=>[trip.id,trip]));
  const title=(id:string)=>{
    const item=metadata.get(id);
    return item&&(routeTitle(item,places)||tripDate(item.started))||t('oldTrip');
  };
  const ranked=[...included].filter(item=>item.distance>0).sort((a,b)=>
    b.distance-a.distance||(b.started??0)-(a.started??0)).slice(0,3);
  const language=locale;
  const recipe=useMemo(()=>({mode:'month' as const,summary:s,width:960,height:540,language,fps:30}),[s,language]);
  return <section className="stats">
    <header className="stats-header">
      <h3>{t('statsTitle')}</h3>
      <select aria-label={t('statsPeriod')} value={month} onChange={e=>setMonth(e.target.value)}>
        <option value="">{t('statsAllTime')}</option>
        {month&&!months.includes(month)&&<option value={month}>{monthLabel(month)}</option>}
        {months.map(key=><option key={key} value={key}>{monthLabel(key)}</option>)}
      </select>
    </header>
    {unread>0&&<p role="status">{t('statsPartial')}</p>}
    {s.tripCount ? <>
      <section className="stats-card stats-overview">
        <dl>
          <div className="stats-distance"><dt>{t('distance')}</dt><dd>{kilometers(s.distance)} <small>{t('km')}</small></dd></div>
        </dl>
        <dl className="stats-data">
          <div><dt>{t('tripCount')}</dt><dd>{s.tripCount}</dd></div>
          <div><dt>{t('driveTime')}</dt><dd>{s.driveMs>0?tripTime(s.driveMs):'—'}</dd></div>
          {s.hasElevationPair&&<div><dt>{t('ascent')}</dt><dd>{meters(s.ascent)}</dd></div>}
        </dl>
        {(s.high!==null||s.maxGrade!==null)&&<details><summary>{t('statsDetails')}</summary>
          <dl className="stats-data">
            {s.high!==null&&<div><dt>{t('peakHeight')}</dt><dd>{meters(s.high)}</dd></div>}
            {s.maxGrade!==null&&<div><dt>{t('steepest')}</dt><dd>{s.maxGrade.toFixed(1)}%</dd></div>}
          </dl>
        </details>}
      </section>
      <DistanceChart month={month} periods={periods} months={months}/>
      {s.routes.length>0 && <Heatmap routes={s.routes}/>}
      <Comparison trips={included.flatMap(row=>{const trip=tripById.get(row.id);return trip?[trip]:[];})}
        range={monthBounds(month||undefined)} tripCount={s.tripCount} open={open} title={id=>tripName(id)||title(id)}/>
      {!!ranked.length&&<section className="stats-card stats-ranking">
        <h3>{t('statsLongest')}</h3>
        {ranked.map(row=><button type="button" key={row.id} onClick={()=>open(row.id)}>
          <strong><LinkedTripName id={row.id} fallback={title(row.id)}/></strong>
          <span>{kilometers(row.distance)} {t('km')}</span><Icon name="chevron"/>
        </button>)}
      </section>}
      {month&&<details className="stats-card stats-export"><summary>{t('statsExport')}</summary><ExportMedia recipe={recipe}/></details>}
    </> : <p>{t(month?'noMonthTrips':'noSavedStats')}</p>}
  </section>;
}

type HistoryProps=DriveProps & {visible:boolean;detail:boolean;story:boolean;showDetail:(open:boolean)=>void;
  importOpen:boolean;closeImport:()=>void;
  stepTrip:(direction:1|-1)=>void;slide?:1|-1;
  chart:ReactNode;management:ReactNode;openStory:()=>void};
export function History({snapshot,actions,visible,detail,showDetail,story,chart,management,openStory,importOpen,closeImport,stepTrip,slide}:HistoryProps) {
  const [view,change]=useState<'list'|'stats'|'groups'>('list');
  const [statsMonth,setStatsMonth]=useState('');
  const showImport=visible&&!detail&&importOpen;
  const key=JSON.stringify(snapshot.history.map(h=>[h.id,h.replayable]));
  const entry=snapshot.history.find(item=>item.id===snapshot.selected);
  function open(id:string){
    closeImport();
    actions.select(id);
    showDetail(true);
  }
  return <section id="library">
    <div id="trip-import-panel" hidden={!showImport} aria-label={t('tripImportMenu')} role="region">
      <Transfer compact visible={showImport} save={async data=>{
        await actions.saveTrip(data);
        closeImport();
        showDetail(true);
      }}>
        {active=><Replay trip={active}/>}
      </Transfer>
    </div>
    {!detail&&<div className="trip-tabs" role="group" aria-label={t('myTrip')}>
      {([['list','listTrips','route'],['stats','listStats','stats'],['groups','listGroups','layers']] as const).map(([id,label,icon])=>
        <button key={id} id={'trips-'+id} aria-pressed={view===id} onClick={()=>change(id)}>
          <Icon name={icon}/>{t(label)}
        </button>)}
    </div>}
    <div className="trip-index" hidden={detail||view!=='list'}>
      {visible&&<TripList visible={!detail&&view==='list'} snapshot={snapshot} actions={actions} open={open}/>}
    </div>
    {detail&&<Selected key={snapshot.selected+':'+entry?.interrupted} snapshot={snapshot} actions={actions}
      story={story} chart={chart} management={management} openStory={openStory} stepTrip={stepTrip} slide={slide}/>}
    {!detail&&view!=='list'&&(snapshot.history.length?
      <Library key={key+view} snapshot={snapshot} actions={actions} view={view} open={open}
        statsMonth={statsMonth} setStatsMonth={setStatsMonth}/>:
      <p className="empty-trips">{t('noSavedStats')}</p>)}
  </section>;
}

function Selected({snapshot,actions,story,chart,management,openStory,stepTrip,slide}:DriveProps &
  Pick<HistoryProps,'story'|'chart'|'management'|'openStory'|'stepTrip'|'slide'>){
  const [trip,set]=useState<TripSnapshot|null>();
  useEffect(()=>{
    let live=true;
    actions.readTrip(snapshot.selected).then(data=>{if(live)set(data);}).catch(()=>{if(live)set(null);});
    return ()=>{live=false;};
  },[snapshot.selected,actions]);
  if(snapshot.busy||trip===undefined)return <p role="status">{t('libraryLoading')}</p>;
  if(!trip)return <p role="alert">{t('libraryError')}</p>;
  return <TripDetail trip={trip} story={story} chart={chart} management={management}
    openStory={openStory} profilePoint={snapshot.profilePoint} inspect={actions.inspectTripSample} paintChart={actions.profile}
    stepTrip={stepTrip} slide={slide}/>;
}

function Library({snapshot,actions,view,open,statsMonth,setStatsMonth}:DriveProps & {
  view:'stats'|'groups';open:(id:string)=>void;statsMonth:string;setStatsMonth:(month:string)=>void;
}){
  const [trips,setTrips] = useState<TripSnapshot[]>([]);
  const cache=useTripSummaries(actions,view==='groups');
  const [rows,setRows] = useState<Group[]>([]);
  const [error,setError] = useState(false);
  const [unread,setUnread]=useState(0);
  const [waiting,setWaiting] = useState(true);
  const [name,setName] = useState('');
  const [ids,setIds] = useState<string[]>([]);
  const key = JSON.stringify(snapshot.history.map(h=>h.id));
  useEffect(()=>{
    let cancelled = false;
    async function load() {
      const data:TripSnapshot[]=[];
      let failed=0;
      if(view==='stats')for (const id of JSON.parse(key) as string[]) {
        if (cancelled) return;
        try{data.push(await actions.readTrip(id));}catch{failed++;}
      }
      if(view==='groups')void (async()=>{
        for(const id of JSON.parse(key) as string[]){
          if(cancelled)return;
          await cache.read(id);
        }
      })();
      const saved = view==='groups'?await groups():[];
      if (!cancelled) { setTrips(data); setRows(saved); setUnread(failed); }
    }
    load().catch(()=>{if (!cancelled) setError(true);}).finally(()=>{if (!cancelled) setWaiting(false);});
    return ()=>{cancelled=true;};
  },[key,actions,view]);
  async function change(work:()=>Promise<void>) {
    setWaiting(true);
    setError(false);
    try { await work(); setRows(await groups()); }
    catch { setError(true); }
    finally { setWaiting(false); }
  }
  const items=new Map(snapshot.history.map(h=>[h.id,h]));
  const selected=ids.filter(id=>items.has(id));
  const distance=selected.reduce((sum,id)=>sum+(cache.summaries[id]?.distance??0),0);
  const th=locale==='th';
  return <fieldset disabled={snapshot.busy || waiting}>
    {error && <p role="alert">{t('libraryError')}</p>}
    {waiting && <p role="status">{t('libraryLoading')}</p>}
    {view==='stats' ? !waiting&&<Stats trips={trips} month={statsMonth} setMonth={setStatsMonth} open={open} unread={unread}/> :
      <section className="groups">
      {rows.map(row=><section key={row.id} className="saved-group">
        <h3><Icon name="layers"/>{row.name}</h3>
        {row.ids.filter(id=>items.has(id)).map(id=><div className="group-member" key={id}>
          <div className="group-route"><button className="trip-hit" aria-label={t('myTrip')} aria-pressed={snapshot.selected===id}
            onClick={()=>open(id)}/><GroupTrip item={items.get(id)!} cache={cache}/></div>
          <button className="group-remove" aria-label={t('ungroupTrip')} title={t('ungroupTrip')}
            onClick={()=>change(()=>ungroup(row.id,id))}><Icon name="close"/></button>
        </div>)}
      </section>)}
      <form onSubmit={e=>{
        e.preventDefault();
        void change(async()=>{await group(name,selected); setIds([]); setName('');});
      }}>
        <h3>{th?'สร้างกลุ่มทริป':'Create a trip group'}</h3>
        <label>{t('groupName')} <input value={name} placeholder={th?'เช่น เที่ยวดอยอินทนนท์':'e.g. Doi Inthanon weekend'} required onChange={e=>setName(e.target.value)}/></label>
        <div className="group-selection" aria-live="polite">
          <strong>{th?'เลือกทริปเข้ากลุ่ม':'Select trips'}</strong>
          {!!selected.length&&<span>{selected.length} {th?'ทริป':selected.length===1?'trip':'trips'}{selected.every(id=>cache.summaries[id])?' · '+kilometers(distance)+' '+t('km'):''}</span>}
        </div>
        <div>{snapshot.history.map(item=><div className="group-route" key={item.id}>
          <label className="trip-hit" htmlFor={'pick-'+item.id} aria-label={th?'เลือกทริป':'Select trip'}/>
          <input id={'pick-'+item.id} type="checkbox" checked={ids.includes(item.id)} onChange={e=>setIds(e.target.checked?[...ids,item.id]:ids.filter(v=>v!==item.id))}/>
          <GroupTrip item={item} cache={cache}/>
        </div>)}</div>
        <button className="button primary" disabled={!name.trim() || !selected.length}>{th?'สร้างกลุ่ม':'Create group'}</button>
      </form>
      </section>}
  </fieldset>;
}
