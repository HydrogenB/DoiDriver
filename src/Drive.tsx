import {VehiclePicker} from './VehiclePicker';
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
import type {AreaPack} from './areas/install';
import { About } from './About';
import { locale, t, choice, type Choice } from './i18n';
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactElement } from 'react';
import { gradeLabel, integer, kilometers, meters, percent } from './format';

export type Snapshot = Readonly<{
  route: {lat:number;lon:number;segment?:number;segmentId?:number}[];
  car: {lat:number;lon:number}|null;
  park: ReturnType<typeof currentPark>;
  boundaryName:string;
  activePin: {area:AreaPack;pin:Pin;choices:Pin[]} | null;
  location: {lat:number; lon:number} | null;
  altitude: number | null;
  gpsAltitude: number | null;
  grade: number | null;
  speed: string;
  heading: number | null;
  mapView: 'perspective'|'north'|'overview';
  profilePoint: {distance:number; altitude:number; utcMs?:number; grade?:number|null; speed?:number|null}|null;
  profileSeekable: boolean;
  profilePlace: string|null;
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
  history: {id:string; label:string; started:number|null; interrupted:boolean; replayable:boolean}[];
  interrupted: boolean;
}>;

export type DriveProps = {
  snapshot: Snapshot;
  actions: {
    choosePin(pin:Pin):void;
    dismissPin(): void;
    language(value: Choice): void;
    resizeMap():void;
    refreshVehicle():void;
    theme(value: Theme): void;
    record(): void;
    follow(): void;
    setMapDirection(): void;
    reset(): void;
    saveTrip(data:TripSnapshot):Promise<void>;
    readTrip(id:string): Promise<TripSnapshot>;
    select(id:string): void;
    resume(): void;
    finish(): void;
    retry(): void;
    paint(): void;
    profile(): void;
    inspectProfile(fraction:number): void;
    clearProfile(): void;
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
          style={{ transform: 'translateX(calc(-50% + ' + delta + ' * min(4px, 100vw / 150)))' }}>
          {ready && major && directions[angle / 45]}
        </span>;
      })}
    </div>
    <div id="heading" className={ready ? '' : 'waiting'}>{ready
      ? directions[index] + ' · ' + t(directions[index]) + '  ' + String(degrees).padStart(3, '0') + '°'
      : good ? t('moving') : t('waiting')}</div>
  </div>;
}

function PinDetails({snapshot:s,choose,close}:{snapshot:Snapshot;choose:(pin:Pin)=>void;close:()=>void}) {
  if (!s.activePin) return null;
  const {pin,choices}=s.activePin;
  const name=pin.name[locale]||pin.name.th||pin.name.en;
  const point=pin.access?.point;

  return <section id="pin-details" className="panel" aria-labelledby="pin-name">
    <button className="button secondary" onClick={close}>{t('close')}</button>
    {choices.length>1 && <select aria-label={t('nearbyPins')} value={pin.id}
      onChange={e=>choose(choices[e.target.selectedIndex])}>
      {choices.map((p,i)=><option key={p.id} value={p.id}>{i+1}/{choices.length} · {pinLabel(p)}</option>)}
    </select>}
    {name && name!==t(pin.category) && <strong>{t(pin.kind??pin.category)}</strong>}
    {pin.closed && <b> · {t('pinClosed')}</b>}
    <h2 id="pin-name">{name||t(pin.kind??pin.category)}</h2>
    {point && s.location && <p>{t('straightLine')} · {meters(distanceBetween(s.location,{lat:point[1],lon:point[0]}))}</p>}
    {pin.hours && <p>{t('pinHours')} · {pin.hours}</p>}
    {pin.fee && <p>{t('pinFee')} · {pin.fee}</p>}
  </section>;
}

function MapCredits(){
  return <div id="credits">
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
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
    <button type="button" id="capture" className="button secondary" disabled={!s.car} onClick={capture}>
      {t('photo')}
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

function MapDirection({mode,cycle}:{mode:Snapshot['mapView'];cycle:()=>void}){
  const [show,setShow]=useState(false);
  const timer=useRef<number|undefined>(undefined);
  const name=t(mode==='perspective'?'headingMode':mode==='north'?'northMode':'overviewMode');
  useLayoutEffect(()=>()=>window.clearTimeout(timer.current),[]);
  function change(){
    cycle();
    window.clearTimeout(timer.current);
    setShow(true);
    timer.current=window.setTimeout(()=>setShow(false),1500);
  }
  return <div className="map-direction-control">
    <button id="map-direction" type="button" className="button" data-mode={mode}
      aria-label={t('mapView')+' · '+name} onClick={change}>
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
        {mode==='overview'?<>
          <path d="M5 18h3a3 3 0 0 0 0-6H7a3 3 0 1 1 0-6h10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
          <circle cx="18" cy="6" r="2.5" fill="#a65045"/>
          <circle cx="5" cy="18" r="1.8" fill="currentColor"/>
        </>:<g transform={mode==='perspective'?'rotate(-35 12 12)':undefined}>
          <path d="M12 2.5 18 13l-6-2.5L6 13Z" fill="#a65045"/>
          <path d="M12 21.5 6 13l6 2.5 6-2.5Z" fill="currentColor"/>
          {mode==='north'&&<circle cx="12" cy="13" r="1.15" fill="currentColor"/>}
        </g>}
      </svg>
    </button>
    <span className="map-direction-caption" role="status" hidden={!show}>{name}</span>
  </div>;
}

function seekProfile(event:PointerEvent<HTMLInputElement>, inspect:(fraction:number)=>void){
  const {left,width}=event.currentTarget.getBoundingClientRect();
  inspect((event.clientX-left)/Math.max(1,width));
}

export function Drive({ snapshot: s, actions }: DriveProps): ReactElement {
  const details = useRef<HTMLElement>(null);
  const [page,setPage]=useState<'map'|'details'|'myTrip'|'more'>('map');
  const [tripDetail,setTripDetail]=useState(false);
  const [level,setLevel]=useState(0);
  const drag=useRef<{id:number;y:number;height:number}|null>(null);
  const moved=useRef(false);
  const onMap=page==='map';
  const expanded=!onMap||level>0;
  const inspecting=onMap?s.profilePoint:null;
  const hudAltitude=inspecting?inspecting.altitude:s.altitude;
  const hudGrade=inspecting?inspecting.grade??null:s.grade;
  const hudSpeed=inspecting?(inspecting.speed==null?'—':integer.format(inspecting.speed*3.6)):s.speed;
  const inTrip=page==='myTrip'&&tripDetail&&!s.recording&&!s.demo&&!!s.history.length;
  const title=t(onMap||inTrip?'details':page==='details'?'profileTab':page);
  function go(next:typeof page){
    actions.clearProfile();
    drag.current=null;
    const panel=details.current!;
    panel.style.removeProperty('--drag-height');
    delete panel.dataset.dragging;
    delete panel.dataset.snap;
    setTripDetail(false);
    setLevel(0);
    setPage(next);
  }
  const close=()=>go('map');
  const back=()=>inTrip?setTripDetail(false):close();
  const step=(up:boolean)=>{
    if(!onMap)return;
    details.current!.dataset.snap='true';
    setLevel(n=>Math.max(0,Math.min(2,n+(up?1:-1))));
  };
  useLayoutEffect(()=>{
    const panel=details.current!;
    if(onMap&&level<2)actions.resizeMap();
    panel.scrollTop=0;
    panel.querySelector('.sheet')!.scrollTop=0;

  },[page,level,actions,inTrip]);
  useLayoutEffect(()=>{
    if(onMap||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const sheet=details.current?.querySelector('.sheet');
    const entrance=sheet?.animate(
      [{opacity:.72,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],
      {duration:170,easing:'cubic-bezier(.2,.75,.25,1)'}
    );
    return ()=>entrance?.cancel();
  },[onMap,page,inTrip]);
  useLayoutEffect(()=>{
    if(!expanded)return;
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('dialog:modal')){if(onMap)step(false);else back();}};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[page,level,inTrip]);
  function release(e:PointerEvent<HTMLElement>){
    const start=drag.current;
    if(start?.id!==e.pointerId)return;
    const delta=e.clientY-start.y;
    drag.current=null;
    const panel=details.current!;
    panel.dataset.snap='true';
    panel.style.removeProperty('--drag-height');
    delete panel.dataset.dragging;
    if(e.type==='pointercancel'||Math.abs(delta)<30)return;
    step(delta<0);
  }
  const gesture={
    onPointerDown(e:PointerEvent<HTMLElement>){
      if(!e.isPrimary||e.button!==0||(e.target as Element).closest('#close,#record'))return;
      moved.current=false;
      drag.current={id:e.pointerId,y:e.clientY,height:details.current!.offsetHeight};
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e:PointerEvent<HTMLElement>){
      if(drag.current?.id!==e.pointerId)return;
      const delta=e.clientY-drag.current.y;
      if(Math.abs(delta)>5)moved.current=true;
      const panel=details.current!;
      panel.dataset.dragging='true';
      panel.style.setProperty('--drag-height',(drag.current.height-delta)+'px');
    },
    onPointerUp:release,onPointerCancel:release
  };
  useLayoutEffect(() => {
    if(expanded&&page!=='more'&&(page!=='myTrip'||inTrip||s.demo||s.recording))actions.profile();
    if(onMap&&level<2)actions.paint();
  }, [actions, s, page, level, inTrip]);

  return <>
    <svg width="0" height="0" aria-hidden="true" style={{position:'absolute'}}>
      <filter id="night-map" colorInterpolationFilters="sRGB">
        <feColorMatrix type="matrix" values="1.14 -.96 0 0 .05  .34 -.14 .12 0 .07  .28 -.10 .027 0 .07  0 0 0 1 0"/>
      </filter>
    </svg>
    {onMap&&<Compass heading={s.heading} good={s.good}/>}
    <div id="drive" inert={expanded} style={onMap?undefined:{visibility:"hidden"}}>
      <div id="map" hidden={!s.mapVisible}/>
      <div id="trace" hidden={s.mapVisible}><canvas id="trace-canvas"/><p id="trace-text">{t('trace')}</p></div>
      {onMap&&s.mapVisible&&<MapDirection mode={s.mapView} cycle={actions.setMapDirection}/>}
      <button id="follow" className="button" aria-label={t('follow')} title={t('follow')} hidden={!s.mapVisible}
        data-following={s.following} disabled={!s.canFollow} onClick={actions.follow}><Icon name="target"/></button>
      <span id="gps" role="status" className={s.good?'good':''} hidden={!s.recording}>{s.gps}</span>
      {s.mapVisible && <MapCredits/>}
      <div id="alerts">
        {s.park && <span id="park-name">{s.park==='uncertain' ? t('unsurePark') : <>

          <strong>{s.park.park.name[locale]||s.park.park.name.th||s.park.park.name.en}</strong>
        </>}</span>}
        {s.boundaryName&&!s.park&&<span id="boundary-name">{s.boundaryName}</span>}
        <span id="mode" hidden={!s.demo}>{t('demo')}</span>
        <span id="network" hidden={s.online}>{t('offline')}</span>
        <span id="notice" role="status" hidden={!s.notice}>{s.notice}</span>
        <button id="map-retry" hidden={!s.retry} onClick={actions.retry}>{t('retry')}</button>
      </div>
      {s.mapVisible && <PinDetails snapshot={s} choose={actions.choosePin} close={actions.dismissPin}/>}
    </div>
    {onMap && s.tip && !s.notice && <small role="status" style={{position:'fixed',bottom:'4.5rem',left:'50%',
      transform:'translateX(-50%)',whiteSpace:'nowrap',background:'#14352e',color:'white',padding:'4px 8px',zIndex:5}}>
      {t('tip')}</small>}
    <nav id="tabs" aria-label="DoiDriver">
      {([['map','mapTab','map'],['myTrip','myTrip','route'],['record'],['details','profileTab','profile'],['more','more','apps']] as const).map(([id,label,icon])=>
        id==='record' ?
          <button key={id} id="record" data-active={s.recording} disabled={s.busy} onClick={()=>{
            close();
            actions.record();
          }}><span className="shutter" aria-hidden="true"/><span className="sr">{t(s.recording?'stop':'start')}</span></button> :
          <button id={id==='map'||id==='details'?id+'-tab':id} key={id} aria-current={page===id?'page':undefined}
            onClick={()=>go(id)}><Icon name={icon}/>{t(label)}</button>)}
    </nav>
    {onMap&&expanded && <div className="scrim" onClick={close}/>}
    <main id="details" data-offline-ready={Boolean(s.offlineReady)} data-page={page} data-level={onMap?level:undefined} ref={details} aria-label={title}>
      <section id="dock" hidden={!onMap} {...gesture} onClick={e=>{
        if(!moved.current||e.detail===0)step(level!==2);
        moved.current=false;
      }}>
        <button id="pull-up" aria-controls="trip-content" aria-label={t(level===2?'close':'details')} aria-expanded={expanded}/>
    <div id="hud">
      <div><b id="altitude">{hudAltitude == null ? '—' : integer.format(hudAltitude)}</b><span>{t('altitude')}</span></div>
      <div><b id="grade">{hudGrade === null ? '—' : percent.format(Math.round(hudGrade))}</b>
        <span id="grade-label">{hudGrade === null ? t('grade') : gradeLabel(hudGrade)} (%)</span></div>
      <div><b id="speed">{hudSpeed}</b><span>km/h</span></div>
    </div>
      </section>
      {!onMap&&<header className="masthead">
        <button id="close" aria-label={t(inTrip?'myTrip':'mapTab')} onClick={back}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7"/></svg>
        </button>
        {inTrip?<select id="history" aria-label={t('history')} disabled={s.busy} value={s.selected}
          onChange={e=>actions.select(e.target.value)}>
          {s.history.map(item=><option key={item.id} value={item.id}>{item.started==null?item.label:
            new Date(item.started).toLocaleString(locale==='th'?'th-TH':'en-GB',{dateStyle:'medium',timeStyle:'medium',hourCycle:'h23'})}</option>)}
        </select>:<h2>{title}</h2>}
      </header>}
      <div className="sheet" id="trip-content" hidden={!expanded}>
      <div className="page-group trip-summary" hidden={page==='more'||(page==='myTrip'&&!inTrip&&!s.demo&&!s.recording)}>
      <section className="panel overview">
      <p className="distance">{t('distance')} <strong id="distance">{kilometers(s.distance)}</strong> {t('km')} · <span id="map-subtitle">
        {s.mapVisible ? t('terrain') : t('noMap')}</span></p>
      <p className="datum"><span id="datum">{s.datum}</span> <span id="source">{s.source}</span></p>
      <div className="trip-readings"><span>{t('fixesLabel')} <b>{integer.format(s.count)}</b></span><span>{s.gps}</span></div>
      </section>
      <section id="profile" tabIndex={-1} className="panel" aria-label={t('chart')}>
        <div className="panel-head"><Icon name="mountain"/><div><h2>{t('elevation')}</h2><p>{t('recorded')}</p></div></div>
        <div className="chart-wrap">
          <canvas id="chart" role="img" aria-label={t('profile')}/>
          <p id="chart-empty">{t('empty')}</p>
          {s.profileSeekable&&<input type="range" className="profile-seek" min={0} max={1000}
            value={s.profilePoint?Math.round(s.profilePoint.distance/Math.max(1,s.distance)*1000):1000}
            aria-label={t('profileInspect')}
            aria-valuetext={s.profilePoint?kilometers(s.profilePoint.distance)+' '+t('km')+' · '+meters(s.profilePoint.altitude):t('profileLatest')}
            onChange={event=>actions.inspectProfile(event.currentTarget.valueAsNumber/1000)}
            onPointerDown={event=>{
              if(!event.isPrimary||event.button!==0)return;
              event.preventDefault();
              event.currentTarget.focus({preventScroll:true});
              event.currentTarget.setPointerCapture(event.pointerId);
              seekProfile(event,actions.inspectProfile);
            }}
            onPointerMove={event=>{
              if(event.currentTarget.hasPointerCapture(event.pointerId))seekProfile(event,actions.inspectProfile);
            }}/>}
        </div>
        {s.profileSeekable&&<div className="profile-meta">
          {s.profilePoint?<output className="profile-value">
            <strong>{t('profileHistory')} · {meters(s.profilePoint.altitude)}</strong>
            <span>{kilometers(s.profilePoint.distance)} {t('km')}</span>
            {s.profilePoint.utcMs!=null&&<time>{new Date(s.profilePoint.utcMs).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}</time>}
            {s.profilePoint.grade!=null&&<span>{percent.format(Math.round(s.profilePoint.grade))}%</span>}
            {s.profilePlace&&<span>{t('profileNear')} {s.profilePlace}</span>}
            {s.profilePoint.speed!=null&&<span>{integer.format(s.profilePoint.speed*3.6)} km/h</span>}
          </output>:<span className="profile-legend"><span>↗ {t('up')}</span><span>↘ {t('down')}</span><span>● {t('high')}</span></span>}
          {s.profilePoint&&(!onMap||level===2)&&<button className="button secondary" onClick={()=>{
            setTripDetail(false);setPage('map');setLevel(1);
          }}>{t('profileMap')}</button>}
          {s.profilePoint&&<button className="button secondary" onClick={actions.clearProfile}>{t('profileLatest')}</button>}
        </div>}
        <div className="summary"><div>{t('low')} <strong id="low">{meters(s.low)}</strong></div><div>{t('high')} <strong id="high">{meters(s.high)}</strong></div></div>
      </section>
      {onMap&&level===2 && <LivePhoto snapshot={s}/>}
      </div>
      <div className="page-group" hidden={page!=='myTrip'}>
      {s.recording && <RecordingReplay snapshot={s} actions={actions}/>}
      {!s.demo && !s.recording && <section>
        {inTrip&&s.interrupted && <div className="actions">
          <button className="button primary" disabled={s.busy} onClick={() => {
            close();
            actions.resume();
          }}>{t('resume')}</button>
          <button className="button secondary" disabled={s.busy} onClick={actions.finish}>{t('finish')}</button>
        </div>}
        <History visible={page==='myTrip'} snapshot={s} actions={actions} detail={inTrip} showDetail={setTripDetail}/>
      </section>}
      <div className="actions" hidden={!inTrip}>
        <button id="reset" disabled={s.busy} className="button secondary" hidden={s.recording || s.demo || !s.count} onClick={actions.reset}>{t('deleteTrip')}</button>
      </div>
      </div>
      <div className="page-group" hidden={page!=='more'}>
      <section className="panel settings">
        <h2 id="settings"><Icon name="settings"/>{t('settings')}</h2>
      <label>{t('language')} <select id="language" value={choice} onChange={e=>actions.language(e.target.value as Choice)}>
        <option value="auto">{t('auto')}</option><option lang="th" value="th">ไทย</option><option lang="en" value="en">English</option>
      </select></label>
      <label>{t('theme')} <select id="theme" value={theme} onChange={e=>actions.theme(e.target.value as Theme)}>
        {(['auto','light','dark'] as const).map(mode=><option key={mode} value={mode}>{t(mode)}</option>)}
      </select></label>
      <VehiclePicker refresh={actions.refreshVehicle}/>
      <Updates recording={s.recording} visible={page==='more'}/>
      </section>
      <About/>
      </div>
      </div>
    </main>
  </>;
}
