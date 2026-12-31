import { Icon } from './Icon';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Replay } from './Replay';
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

export function History({snapshot,actions,visible}:DriveProps & {visible:boolean}) {
  const [open,setOpen] = useState(false);
  const key = JSON.stringify(snapshot.history.map(h=>[h.id,h.replayable]));
  return <details id="library" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary><Icon name="route"/>{t('tripLibrary')}</summary>
    {open && <Library visible={visible} key={key} snapshot={snapshot} actions={actions}/>}
  </details>;
}

function Library({snapshot,actions,visible}:DriveProps & {visible:boolean}) {
  const [trips,setTrips] = useState<TripSnapshot[]>([]);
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
      for (const id of JSON.parse(key) as string[]) {
        if (cancelled) return;
        data.push(await actions.readTrip(id));
      }
      const saved = await groups();
      if (!cancelled) { setTrips(data); setRows(saved); }
    }
    load().catch(()=>{if (!cancelled) setError(true);}).finally(()=>{if (!cancelled) setWaiting(false);});
    return ()=>{cancelled=true;};
  },[key,actions]);
  async function change(work:()=>Promise<void>) {
    setWaiting(true);
    setError(false);
    try { await work(); setRows(await groups()); }
    catch { setError(true); }
    finally { setWaiting(false); }
  }
  const labels = new Map(snapshot.history.map(h=>[h.id,h.label]));
  return <fieldset disabled={snapshot.busy || waiting}>
    {error && <p role="alert">{t('libraryError')}</p>}
    {waiting && <p role="status">{t('libraryLoading')}</p>}
    <Transfer visible={visible} trip={trips.find(x=>x.trip.id===snapshot.selected)} save={actions.saveTrip}>
      {active=><Replay trip={active}/>}
    </Transfer>
    {!!trips.length && <>
      <Stats trips={trips}/>
      <section className="panel groups">
      <h3><Icon name="layers"/>{t('tripGroups')}</h3>
      {rows.map(row=><div key={row.id}>
        <strong>{row.name}</strong>
        {row.ids.filter(id=>labels.has(id)).map(id=><div className="actions" key={id}>
          <button className="button secondary" aria-pressed={snapshot.selected===id}
            onClick={()=>actions.select(id)}>{labels.get(id)}</button>
          <button className="button secondary" onClick={()=>change(()=>ungroup(row.id,id))}>{t('ungroupTrip')}</button>
        </div>)}
      </div>)}
      <form onSubmit={e=>{
        e.preventDefault();
        void change(async()=>{await group(name,ids); setIds([]); setName('');});
      }}>
        <label>{t('groupName')} <input value={name} required onChange={e=>setName(e.target.value)}/></label>
        {snapshot.history.map(({id,label})=><label key={id}>
          <input type="checkbox" checked={ids.includes(id)} onChange={e=>setIds(e.target.checked?[...ids,id]:ids.filter(v=>v!==id))}/> {label}
        </label>)}
        <button className="button primary" disabled={!name.trim() || !ids.length}>{t('createGroup')}</button>
      </form>
      </section>
    </>}
  </fieldset>;
}
