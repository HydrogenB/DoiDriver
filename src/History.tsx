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
import { summarize, type Summary } from './history/stats';

const palette = ['#007468','#c25900','#922066'];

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
    ctx.fillStyle='#e3edef';
    ctx.fillRect(0,0,size,size);
    ctx.beginPath();
    for (const polygon of thailand) for (const ring of polygon) {
      for (const [i,[lon,lat]] of ring.entries()) {
        const [x,y]=project(lon,lat);
        if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
      }
      ctx.closePath();
    }
    ctx.fillStyle='#fffef8';
    ctx.fill('evenodd');
    ctx.strokeStyle='#acbcb1';
    ctx.stroke();
    const cells = visits(routes,project,size);
    palette.forEach((color,index)=>{
      ctx.fillStyle=color;
      cells.forEach((n,i)=>{
        if (n===index+1) ctx.fillRect(i%size-2,Math.floor(i/size)-2,5,5);
      });
    });
  },[routes,fit]);
  return <>
    <button type="button" className="button secondary" onClick={()=>setFit(!fit)}>{t(fit?'allThailand':'fitTrips')}</button>
    <canvas ref={canvas} width={500} height={500} aria-label={t('allThailand')}/>
    <p>{t('visits')} {palette.map((color,i)=><strong key={color} style={{color}}> ▰ {i+1}{i===2?'+':''} </strong>)}</p>
  </>;
}

function Stats({trips}:{trips:TripSnapshot[]}) {
  const [month,setMonth] = useState('');
  const valid = !month || /^\d{4}-(0[1-9]|1[012])$/.test(month);
  const s = useMemo(()=>summarize(trips,valid && month || undefined),[trips,month,valid]);
  const language=locale;
  const recipe=useMemo(()=>({mode:'month' as const,summary:s,width:960,height:540,language,fps:30}),[s,language]);
  const seconds = Math.floor(s.driveMs/1000);
  const time = [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
  return <section className="panel stats">
    <h3><Icon name="stats"/>{t('statsTitle')}</h3>
    <div className="month-filter">
    <label>{t('thaiMonth')} <input type="month" placeholder="YYYY-MM" aria-invalid={!valid} value={month} onChange={e=>setMonth(e.target.value)}/></label>
    <button className="button secondary" onClick={()=>setMonth('')}>{t('allTime')}</button>
    </div>
    {!valid ? <p>YYYY-MM</p> : s.tripCount ? <>
      <dl className="metrics">
        {[
          ['tripCount',s.tripCount],['distance',kilometers(s.distance)+' '+t('km')],['driveTime',time],
          ['peakHeight',meters(s.high)],['steepest',s.maxGrade===null?'—':s.maxGrade.toFixed(1)+'%'],['ascent',meters(s.ascent)]
        ].map(([key,value])=><div key={key}><dt>{t(String(key))}</dt><dd>{value}</dd></div>)}
      </dl>
      {s.routes.length>0 && <Heatmap routes={s.routes}/>}
      {month && <ExportMedia recipe={recipe}/>}
    </> : <p>{t('noMonthTrips')}</p>}
  </section>;
}

type HistoryProps=DriveProps & {visible:boolean;detail:boolean;story:boolean;showDetail:(open:boolean)=>void;
  chart:ReactNode;management:ReactNode;openStory:()=>void};
export function History({snapshot,actions,visible,detail,showDetail,story,chart,management,openStory}:HistoryProps) {
  const [view,change]=useState<'list'|'stats'|'groups'>('list');
  const importMenu=useRef<HTMLDetailsElement>(null);
  const key=JSON.stringify(snapshot.history.map(h=>[h.id,h.replayable]));
  const entry=snapshot.history.find(item=>item.id===snapshot.selected);
  function open(id:string){
    actions.select(id);
    showDetail(true);
  }
  return <section id="library">
    {!detail&&<div className="trip-tabs" role="group" aria-label={t('myTrip')}>
      {([['list','listTrips','route'],['stats','listStats','stats'],['groups','listGroups','layers']] as const).map(([id,label,icon])=>
        <button key={id} id={'trips-'+id} aria-pressed={view===id} onClick={()=>change(id)}>
          <Icon name={icon}/>{t(label)}
        </button>)}
    </div>}
    <div className="trip-index" hidden={detail||view!=='list'}>
      <details className="trip-import" ref={importMenu}><summary>{t('tripImportMenu')}</summary>
        <Transfer compact visible={visible&&!detail&&view==='list'} save={async data=>{
          await actions.saveTrip(data);
          if(importMenu.current)importMenu.current.open=false;
          showDetail(true);
        }}>
          {active=><Replay trip={active}/>}
        </Transfer>
      </details>
      {visible&&<TripList visible={!detail&&view==='list'} snapshot={snapshot} actions={actions} open={open}/>}
    </div>
    {detail&&<Selected key={snapshot.selected+':'+entry?.interrupted} snapshot={snapshot} actions={actions}
      story={story} chart={chart} management={management} openStory={openStory}/>}
    {!detail&&view!=='list'&&(snapshot.history.length?
      <Library key={key+view} snapshot={snapshot} actions={actions} view={view} open={open}/>:
      <p className="empty-trips">{t('noSavedStats')}</p>)}
  </section>;
}

function Selected({snapshot,actions,story,chart,management,openStory}:DriveProps &
  Pick<HistoryProps,'story'|'chart'|'management'|'openStory'>){
  const [trip,set]=useState<TripSnapshot|null>();
  useEffect(()=>{
    let live=true;
    actions.readTrip(snapshot.selected).then(data=>{if(live)set(data);}).catch(()=>{if(live)set(null);});
    return ()=>{live=false;};
  },[snapshot.selected,actions]);
  if(snapshot.busy||trip===undefined)return <p role="status">{t('libraryLoading')}</p>;
  if(!trip)return <p role="alert">{t('libraryError')}</p>;
  return <TripDetail trip={trip} story={story} chart={chart} management={management}
    openStory={openStory} profilePoint={snapshot.profilePoint} inspect={actions.inspectTripSample} paintChart={actions.profile}/>;
}

function Library({snapshot,actions,view,open}:DriveProps & {view:'stats'|'groups';open:(id:string)=>void}) {
  const [trips,setTrips] = useState<TripSnapshot[]>([]);
  const cache=useTripSummaries(actions,view==='groups');
  const [rows,setRows] = useState<Group[]>([]);
  const [error,setError] = useState(false);
  const [waiting,setWaiting] = useState(true);
  const [name,setName] = useState('');
  const [ids,setIds] = useState<string[]>([]);
  const key = JSON.stringify(snapshot.history.map(h=>h.id));
  useEffect(()=>{
    let cancelled = false;
    async function load() {
      const data:TripSnapshot[]=[];
      if(view==='stats')for (const id of JSON.parse(key) as string[]) {
        if (cancelled) return;
        data.push(await actions.readTrip(id));
      }
      if(view==='groups')void (async()=>{
        for(const id of JSON.parse(key) as string[]){
          if(cancelled)return;
          await cache.read(id);
        }
      })();
      const saved = view==='groups'?await groups():[];
      if (!cancelled) { setTrips(data); setRows(saved); }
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
    {view==='stats' ? !!trips.length&&<><Stats trips={trips}/><Comparison trips={trips}/></> :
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
