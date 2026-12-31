import {MapVehicle,VehiclePicker} from './VehiclePicker';
import {Updates} from './Updates';
import {theme,type Theme} from './theme';
import { Icon } from './Icon';
import {captureLive,liveScene} from './media/scene';
import {share,canShare} from './archive/share';
import {Replay} from './Replay';
import { History } from './History';
import type { TripSnapshot } from './recorder/web';
import { pinLabel } from './map/markers';
import type { Pin } from './areas/install';
import { terrainAttribution } from './map/cache';
import { distanceBetween } from '../public/trip.js';
import type { currentPark } from './core/parks';
import { Report, type ReportSelection } from './Report';
import { About } from './About';
import { locale, t, choice, type Choice } from './i18n';
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactElement } from 'react';
import { gradeLabel, integer, kilometers, meters, percent } from './format';

export type Snapshot = Readonly<{
  route: {lat:number;lon:number;segment?:number;segmentId?:number}[];
  markerElement?:HTMLElement;
  car: {lat:number;lon:number}|null;
  park: ReturnType<typeof currentPark>;
  previewPins: boolean;
  activePin: (ReportSelection & {choices:Pin[]}) | null;
  location: {lat:number; lon:number} | null;
  altitude: number | null;
  gpsAltitude: number | null;
  grade: number | null;
  speed: string;
  heading: number | null;
  distance: number;
  count: number;
  low: number | null;
  high: number | null;
  datum: string;
  source: string;
  gps: string;
  good: boolean;
  recording: boolean;
  demo: boolean;
  online: boolean;
  offlineReady?: boolean;
  mapVisible: boolean;
  canFollow: boolean;
  following: boolean;
  retry: boolean;
  notice: string;
  busy: boolean;
  tip: boolean;
  selected: string;
  history: {id:string; label:string; replayable:boolean}[];
  interrupted: boolean;
}>;

export type DriveProps = {
  snapshot: Snapshot;
  actions: {
    choosePin(pin:Pin):void;
    dismissPin(): void;
    language(value: Choice): void;
    refreshVehicle():void;
    theme(value: Theme): void;
    record(): void;
    follow(): void;
    demo(): void;
    reset(): void;
    saveTrip(data:TripSnapshot):Promise<void>;
    readTrip(id:string): Promise<TripSnapshot>;
    select(id:string): void;
    resume(): void;
    finish(): void;
    retry(): void;
    paint(): void;
    profile(): void;
  };
};

const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];


function Compass({ heading, good }: Pick<Snapshot, 'heading' | 'good'>) {
  const ready = heading !== null;
  const continuous = heading ?? 0;
  const degrees = ((Math.round(continuous) % 360) + 360) % 360;
  const index = Math.round(degrees / 45) % 8;
  return <div className="compass" aria-label={t('bearing')} role="group">
    <div id="scale" aria-hidden="true">
      {Array.from({ length: 41 }, (_, i) => {
        const tick = (Math.floor(continuous / 5) + i - 20) * 5;
        const delta = tick - continuous;
        const angle = ((tick % 360) + 360) % 360;
        const major = angle % 45 === 0;
        const size = major ? 'major' : angle % 15 === 0 ? 'mid' : '';
        return <span key={tick} className={size + (ready && angle === 0 ? ' north' : '')}
          style={{ left: 'calc(50% + ' + delta + ' * min(4px, 100% / 150))' }}>
          {ready && major && directions[angle / 45]}
        </span>;
      })}
    </div>
    <div id="heading" className={ready ? '' : 'waiting'}>{ready
      ? directions[index] + ' · ' + t(directions[index]) + '  ' + String(degrees).padStart(3, '0') + '°'
      : good ? t('moving') : t('waiting')}</div>
  </div>;
}

function PinDetails({snapshot:s,choose,close,edit}:{snapshot:Snapshot;choose:(pin:Pin)=>void;close:()=>void;edit:()=>void}) {
  if (!s.activePin) return null;
  const {area,pin,choices}=s.activePin;
  const name=pin.name[locale]||pin.name.th||pin.name.en;
  const point=pin.access?.point;
  const unknown=t('pinUnknown');
  return <section id="pin-details" className="panel" aria-labelledby="pin-name">
    <button className="button secondary" onClick={close}>{t('close')}</button>
    {choices.length>1 && <select aria-label={t('nearbyPins')} value={pin.id}
      onChange={e=>choose(choices[e.target.selectedIndex])}>
      {choices.map((p,i)=><option key={p.id} value={p.id}>{i+1}/{choices.length} · {pinLabel(p)}</option>)}
    </select>}
    {name && name!==t(pin.category) && <strong>{t(pin.kind??pin.category)}</strong>}
    {pin.closed && <b> · {t('pinClosed')}</b>}
    <h2 id="pin-name">{name||t(pin.kind??pin.category)}</h2>
    {area.channel==='preview' && <b>{t('areaPreview')}</b>}
    <p>{t('entrance')} · {point ? point[1].toFixed(5)+', '+point[0].toFixed(5) : unknown}
      {point && s.location && <><br/>{t('straightLine')} · {meters(distanceBetween(s.location,{lat:point[1],lon:point[0]}))}</>}</p>
    <p>{t('pinHours')} · {pin.hours||unknown}<br/>{t('pinFee')} · {pin.fee||unknown}</p>
    <small>{area.name[locale]} · {area.version} · {pin.source} · {pin.license}</small>
    <button className="button secondary" onClick={edit}>{t('editPin')}</button>
  </section>;
}

function MapCredits(){
  return <div id="credits">
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
    <details><summary aria-label={t('mapSources')}>Mapzen / AWS</summary>
      <div>{terrainAttribution} · <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md"
        target="_blank" rel="noreferrer">{t('mapSources')}</a></div>
    </details>
  </div>;
}

function LivePhoto({snapshot:s}:{snapshot:Snapshot}){
  const preview=useRef<HTMLDialogElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const generation=useRef(0);
  const [file,setFile]=useState<File>();
  const [error,setError]=useState(false);
  function capture(){
    const shot=captureLive(s);
    const token=++generation.current;
    setFile(undefined);setError(false);
    const surface=canvas.current!;
    const ctx=surface.getContext('2d')!;
    ctx.setTransform(2,0,0,2,0,0);
    liveScene(ctx,shot,locale);
    preview.current!.showModal();
    surface.toBlob(blob=>{
      if(generation.current!==token)return;
      if(blob)setFile(new File([blob],'DoiDriver.png',{type:'image/png'}));
      else setError(true);
    },'image/png');
  }
  return <>
    <button type="button" id="capture" aria-label={t('photo')} className="button secondary"
      disabled={!s.car} onClick={capture}>
      <svg width="24" height="20" viewBox="0 0 24 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M2 5H7L9 2H15L17 5H22V18H2Z"/><circle cx="12" cy="11" r="4"/>
      </svg>
    </button>
    <dialog ref={preview} id="photo-preview" aria-label={t('photo')} onClose={()=>{generation.current++;setFile(undefined);}}>
      <p>{t('photoPreview')}</p>
      <canvas ref={canvas} width="1920" height="1080"/>
      <div className="actions">
        <button className="button primary" disabled={!file} onClick={()=>file&&share(file).catch(()=>setError(true))}>
          {t(!file?'libraryLoading':canShare(file)?'archiveShare':'areaDownload')}
        </button>
        <button className="button secondary" onClick={()=>preview.current?.close()}>{t('close')}</button>
      </div>
      {error&&<p role="alert">{t('archiveFailed')}</p>}
    </dialog>
  </>;
}

// Keep playback selection independent of the recording ID and the live map.
function RecordingReplay({snapshot,actions}:DriveProps){
  const choices=snapshot.history.filter(item=>item.replayable&&item.id!==snapshot.selected);
  const [id,select]=useState('');
  const [trip,setTrip]=useState<TripSnapshot>();
  const [error,setError]=useState(false);
  useLayoutEffect(()=>{
    if(!id)return;
    let cancelled=false;
    actions.readTrip(id).then(data=>{
      if(cancelled)return;
      if(data.trip.id===id&&data.trip.state==='stopped')setTrip(data);
      else setError(true);
    }).catch(()=>{if(!cancelled)setError(true);});
    return ()=>{cancelled=true;};
  },[id,actions]);
  if(!choices.length)return null;
  return <section>
    <label>{t('replay')} <select id="recording-replay" value={id}
      onChange={e=>{select(e.target.value);setTrip(undefined);setError(false);}}>
      <option value="">—</option>
      {choices.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
    </select></label>
    {error?<p role="alert">{t('libraryError')}</p>:trip?<Replay trip={trip} readOnly/>:
      id&&<p role="status">{t('libraryLoading')}</p>}
  </section>;
}

export function Drive({ snapshot: s, actions }: DriveProps): ReactElement {
  const [editing,setEditing]=useState<ReportSelection|null>(null);
  const editDialog=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{ if(editing)editDialog.current?.showModal(); },[editing]);
  const details = useRef<HTMLDialogElement>(null);
  const [page,setPage]=useState<'map'|'details'|'myTrip'|'more'>('map');
  const drag=useRef<{id:number;y:number}|null>(null);
  const expanded=page!=='map';
  const close=()=>setPage('map');
  useLayoutEffect(()=>{
    const panel=details.current!;
    if(page==='map') panel.close();
    else {
      if(!panel.open)panel.show();
      panel.scrollTop=0;
      actions.profile();
    }
  },[page,actions]);
  useLayoutEffect(()=>{
    if(!expanded)return;
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('dialog:modal'))close();};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[expanded]);
  function release(e:PointerEvent<HTMLElement>) {
    if(drag.current?.id!==e.pointerId)return;
    const delta=e.clientY-drag.current.y;
    drag.current=null;
    (details.current?.open?details.current:e.currentTarget)?.style.removeProperty('--pull');
    if(e.type==='pointercancel')return;
    if(expanded && delta>44)close();
    if(!expanded && delta< -32)setPage('details');
  }
  const gesture={
    onPointerDown(e:PointerEvent<HTMLElement>){
      if(!e.isPrimary||e.button!==0||(e.target as Element).closest('#close,#record'))return;
      drag.current={id:e.pointerId,y:e.clientY};
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e:PointerEvent<HTMLElement>){
      if(drag.current?.id!==e.pointerId)return;
      const dy=e.clientY-drag.current.y;
      const offset=expanded?Math.max(0,dy):Math.max(-100,Math.min(0,dy));
      (details.current?.open?details.current:e.currentTarget)?.style.setProperty('--pull',offset+'px');
    },
    onPointerUp:release,onPointerCancel:release
  };
  useLayoutEffect(() => actions.paint(), [actions, s, page]);

  return <>
    <svg width="0" height="0" aria-hidden="true" style={{position:'absolute'}}>
      <filter id="night-map" colorInterpolationFilters="sRGB">
        <feColorMatrix type="matrix" values="1.14 -.96 0 0 .05  .34 -.14 .12 0 .07  .28 -.10 .027 0 .07  0 0 0 1 0"/>
      </filter>
    </svg>
    <MapVehicle element={s.markerElement}/>
    <Compass heading={s.heading} good={s.good}/>
    <div id="drive" inert={expanded}>
      <div id="map" hidden={!s.mapVisible}/>
      <div id="trace" hidden={s.mapVisible}><canvas id="trace-canvas"/><p id="trace-text">{t('trace')}</p></div>
      <LivePhoto snapshot={s}/>
      <button id="follow" className="button" aria-label={t('follow')} title={t('follow')} hidden={!s.mapVisible}
        data-following={s.following} disabled={!s.canFollow} onClick={actions.follow}><Icon name="target"/></button>
      {s.recording && <div className="live-chip">{t('tracking')} · {kilometers(s.distance)} {t('km')}</div>}
      {s.mapVisible && <MapCredits/>}
      <div id="alerts">
        {s.park && <span id="park-name">{s.park==='uncertain' ? t('unsurePark') : <>
          {s.park.area.channel==='preview' && <small>{t('previewPark')}</small>}
          <strong>{s.park.park.name[locale]||s.park.park.name.th||s.park.park.name.en}</strong>
        </>}</span>}
        {s.previewPins && s.mapVisible && <span id="preview-pins">{t('previewPins')}</span>}
        <span id="mode" hidden={!s.demo}>{t('demo')}</span>
        <span id="network" hidden={s.online}>{t('offline')}</span>
        <span id="notice" role="status" hidden={!s.notice}>{s.notice}</span>
        <button id="map-retry" hidden={!s.retry} onClick={actions.retry}>{t('retry')}</button>
      </div>
      {s.mapVisible && <PinDetails snapshot={s} choose={actions.choosePin} close={actions.dismissPin} edit={()=>setEditing(s.activePin)}/>}
    </div>
    {editing && <dialog id="edit-pin" ref={editDialog} onClose={()=>setEditing(null)} aria-label={t('editPin')}>
      <button className="button secondary" onClick={()=>editDialog.current?.close()}>{t('close')}</button>
      <Report key={editing.area.id+'/'+editing.pin.id} online={s.online} selected={editing}/>
    </dialog>}
    {s.tip && !s.notice && <small role="status" style={{position:'fixed',bottom:'4.5rem',left:'50%',
      transform:'translateX(-50%)',whiteSpace:'nowrap',background:'#14352e',color:'white',padding:'4px 8px',zIndex:5}}>
      {t('tip')}</small>}
    <section id="dock" inert={expanded} {...gesture} onClick={()=>setPage('details')}>
    <button id="pull-up" aria-controls="details" aria-label={t('details')}/>
    <div id="hud">
      <div><b id="altitude">{s.altitude == null ? '—' : integer.format(s.altitude)}</b><span>{t('altitude')}</span></div>
      <div><b id="grade">{s.grade === null ? '—' : percent.format(Math.round(s.grade))}</b>
        <span id="grade-label">{s.grade === null ? t('grade') : gradeLabel(s.grade)} (%)</span></div>
      <div><b id="speed">{s.speed}</b><span>km/h</span></div>
    </div>
    <canvas id="mini" aria-label={t('profile')}/>
    <div id="bar">
      <span id="gps" role="status" className={s.good ? 'good' : ''}>{s.gps}</span>
    </div>
    </section>
    <nav id="tabs" aria-label="DoiDriver">
      {([['map','mapTab','map'],['myTrip','myTrip','route'],['record'],['details','profileTab','profile'],['more','more','apps']] as const).map(([id,label,icon])=>
        id==='record' ?
          <button key={id} id="record" data-active={s.recording} disabled={s.busy} onClick={()=>{
            close();
            actions.record();
          }}><span className="shutter" aria-hidden="true"/><span className="sr">{t(s.recording?'stop':'start')}</span></button> :
          <button id={id==='map'||id==='details'?id+'-tab':id} key={id} aria-current={page===id?'page':undefined}
            onClick={()=>setPage(id)}><Icon name={icon}/>{t(label)}</button>)}
    </nav>
    {expanded && <div className="scrim" onClick={close}/>}
    <dialog id="details" data-page={page} ref={details} aria-label={t(page==='map'?'details':page)}>
      <header className="masthead" {...gesture}>
        <img src="/icon.svg" width="36" height="36" alt=""/>
        <h2>{t(page==='map'?'details':page)}</h2>
        <button id="close" aria-label={t('close')} onClick={close}>
          <Icon name="close"/>
        </button>
      </header>
      <div className="sheet">
      <div className="page-group" hidden={page==='more'}>
      <section className="panel overview">
      <p className="distance">{t('distance')} <strong id="distance">{kilometers(s.distance)}</strong> {t('km')} · <span id="map-subtitle">
        {s.mapVisible ? t('terrain') : t('noMap')}</span></p>
      <p className="datum"><span id="datum">{s.datum}</span> <span id="source">{s.source}</span></p>
      <div className="trip-readings"><span>{t('fixesLabel')} <b>{integer.format(s.count)}</b></span><span>{s.gps}</span></div>
      </section>
      <section id="profile" tabIndex={-1} className="panel" aria-label={t('chart')}>
        <div className="panel-head"><Icon name="mountain"/><div><h2>{t('elevation')}</h2><p>{t('recorded')}</p></div></div>
        <div className="chart-wrap"><canvas id="chart" role="img" aria-label={t('profile')}/><p id="chart-empty">{t('empty')}</p></div>
        <div className="summary"><div>{t('low')} <strong id="low">{meters(s.low)}</strong></div><div>{t('high')} <strong id="high">{meters(s.high)}</strong></div></div>
      </section>
      {page==='details' && <button className="button primary" onClick={()=>setPage('myTrip')}><Icon name="route"/>{t('myTrip')}</button>}
      </div>
      <div className="page-group" hidden={page!=='myTrip'}>
      {s.recording && <RecordingReplay snapshot={s} actions={actions}/>}
      {!s.demo && !s.recording && <section>
        {s.history.length > 0 && <label>{t('history')} <select id="history" disabled={s.busy} value={s.selected}
          onChange={e => actions.select(e.target.value)}>
          {s.history.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>}
        <History snapshot={s} actions={actions}/>
        {s.interrupted && <div className="actions">
          <button className="button primary" disabled={s.busy} onClick={() => {
            close();
            actions.resume();
          }}>{t('resume')}</button>
          <button className="button secondary" disabled={s.busy} onClick={actions.finish}>{t('finish')}</button>
        </div>}
      </section>}
      <div className="actions">
        <button id="reset" disabled={s.busy} className="button secondary" hidden={s.recording || s.demo || !s.count} onClick={actions.reset}>{t('deleteTrip')}</button>
      </div>
      </div>
      <div className="page-group" hidden={page!=='more'}>
      <details className="panel settings">
        <summary id="settings"><Icon name="settings"/>{t('settings')}</summary>
      <label>{t('language')} <select id="language" value={choice} onChange={e=>actions.language(e.target.value as Choice)}>
        <option value="auto">{t('auto')}</option><option lang="th" value="th">ไทย</option><option lang="en" value="en">English</option>
      </select></label>
      <label>{t('theme')} <select id="theme" value={theme} onChange={e=>actions.theme(e.target.value as Theme)}>
        {(['auto','light','dark'] as const).map(mode=><option key={mode} value={mode}>{t(mode)}</option>)}
      </select></label>
      <p>{t('themeHint')}</p>
      <VehiclePicker refresh={actions.refreshVehicle}/>
      <Updates recording={s.recording} visible={page==='more'}/>
      <p id="cache-status">{s.offlineReady ? t('ready') : t('notReady')} · {t('cache')}</p>
      </details>
        <button id="demo" disabled={s.busy} className="button secondary" hidden={s.recording} onClick={() => {
          close();
          actions.demo();
        }}>{s.demo ? t('exitDemo') : t('tryDemo')}</button>
      {!editing && <Report online={s.online}/>}
      <About/>
      </div>
      <footer>{t('safety')}</footer>
      </div>
    </dialog>
  </>;
}
