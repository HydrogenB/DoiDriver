import {Dashboard,MapObd} from './obd/Dashboard';
import {exportFilename} from './archive/export-name';
import type {PlaceLabel} from './map/current-place';
import {LocalProfile} from './LocalProfile';
import type {Theme} from './theme';
import { Icon } from './Icon';
import {captureLive,liveScene} from './media/scene';
import {SaveDownload} from './archive/Transfer';
import {share,canShare} from './archive/share';
import {Replay} from './Replay';
import { History } from './History';
import type { TripSnapshot } from './recorder/web';
import {pinCategories,pinLabel,localizedPinName,type PinVisibility} from './map/markers';
import type { Pin } from './areas/install';
import { terrainAttribution } from './map/cache';
import { distanceBetween } from '../public/trip.js';
import type { currentPark } from './core/parks';
import type {AreaPack} from './areas/install';
import { locale, t, type Choice } from './i18n';
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactElement } from 'react';
import { gradeLabel, integer, kilometers, meters, percent } from './format';

type ParkName=AreaPack['name'];

export type Snapshot = Readonly<{
  route: {lat:number;lon:number;segment?:number;segmentId?:number}[];
  car: {lat:number;lon:number}|null;
  park: ReturnType<typeof currentPark>;
  boundaryName:ParkName|null;
  idleParkName:ParkName|null;
  currentPlace?:PlaceLabel|null;
  activePin: {area:AreaPack;pin:Pin;choices:Pin[]} | null;
  location: {lat:number; lon:number} | null;
  altitude: number | null;
  gpsAltitude: number | null;
  grade: number | null;
  speed: string;
  heading: number | null;
  mapBearing: number;
  mapView: 'perspective'|'north'|'overview';
  pinVisibility:PinVisibility;
  profilePoint: {distance:number; altitude:number|null; utcMs?:number; grade?:number|null; speed?:number|null}|null;
  profileSeekable: boolean;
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
    settleMap():void;
    refreshVehicle():void;
    theme(value: Theme): void;
    record(): void;
    follow(): void;
    setMapDirection(): void;
    setPinVisibility(category:Pin['category'],visible:boolean):void;
    reset(): void;
    saveTrip(data:TripSnapshot):Promise<void>;
    readTrip(id:string): Promise<TripSnapshot>;
    select(id:string): void;
    resume(): void;
    finish(): void;
    paint(): void;
    profile(): void;
    inspectProfile(fraction:number): void;
    inspectTripSample(point:ReturnType<typeof import('./media/timeline').sample>['point']): void;
    clearProfile(): void;
  };
};

const directions=['N','NE','E','SE','S','SW','W','NW'] as const;

function Compass({ heading, good, mapBearing }: Pick<Snapshot, 'heading' | 'good' | 'mapBearing'>) {
  const ready = heading !== null;
  // Before a course is available orient the scale to the map, leaving degrees blank.
  const continuous = heading ?? mapBearing;
  const degrees = ((Math.round(continuous) % 360) + 360) % 360;
  const direction=directions[Math.round(degrees/45)%directions.length];
  const readout=String(degrees).padStart(3,'0')+'°';
  return <div className="compass" aria-label={t('bearing')} role="group">
    <div id="scale" aria-hidden="true">
      {Array.from({ length: 41 }, (_, i) => {
        const tick = (Math.floor(continuous / 5) + i - 20) * 5;
        const delta = tick - continuous;
        const angle = ((tick % 360) + 360) % 360;
        const major=angle%45===0;
        const size=major?'major':angle%15===0?'mid':'';
        return <span key={tick} className={size+(angle===0?' north':'')}
          style={{transform:'translateX(calc(-50% + '+delta+' * min(4px, 100vw / 150)))'}}>
          {major&&directions[angle/45]}
        </span>;
      })}
    </div>
    <div id="heading" className={ready ? '' : 'waiting'}
      aria-label={ready ? t(direction)+' '+readout : t(good ? 'moving' : 'waiting')}>
      {ready ? readout : '—'}
    </div>
  </div>;
}

function PinDetails({snapshot:s,choose,close}:{snapshot:Snapshot;choose:(pin:Pin)=>void;close:()=>void}) {
  if (!s.activePin) return null;
  const {pin,choices}=s.activePin;
  const name=localizedPinName(pin);
  const point=pin.access?.point;

  return <section id="pin-details" className="panel" aria-labelledby="pin-name">
    <button className="button secondary" onClick={close}>{t('close')}</button>
    {choices.length>1 && <select aria-label={t('nearbyPins')} value={pin.id}
      onChange={e=>choose(choices[e.target.selectedIndex])}>
      {choices.map((p,i)=><option key={p.id} value={p.id}>{i+1}/{choices.length} · {pinLabel(p)}</option>)}
    </select>}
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
        target="_blank" rel="noreferrer">{t('mapSources')}</a><br/>
        <a href="/places/NOTICE.txt" target="_blank" rel="noreferrer">GeoThai / OCHA COD-AB / RTSD</a></div>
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
    const filename=exportFilename('map-photo','png',{startedUTC:Date.now()});
    setFile(undefined);setError(false);
    const surface=canvas.current!;
    const ctx=surface.getContext('2d')!;
    ctx.setTransform(2,0,0,2,0,0);
    liveScene(ctx,shot,locale);
    preview.current!.showModal();
    surface.toBlob(blob=>{
      if(generation.current!==token)return;
      if(blob)setFile(new File([blob],filename,{type:'image/png'}));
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
      {file&&<SaveDownload file={file}/>}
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
      <svg className="map-compass" aria-hidden="true" width="30" height="30" viewBox="0 0 32 32">
        <circle className="map-compass-ring" cx="16" cy="16" r="13.2" fill="none" stroke="currentColor"/>
        <path d="M16 2.8v3.3M29.2 16h-2.1M16 29.2v-2.1M2.8 16h2.1" fill="none"
          stroke="currentColor" strokeLinecap="round" strokeWidth="1.25" opacity=".58"/>
        <g className="map-north-needle">
          <path d="M16 26.2 10.9 16.5 16 14.6 21.1 16.5Z" fill="currentColor" opacity=".74"/>
          <path className="map-compass-north" d="M16 5.8 21.1 15.6 16 17.5 10.9 15.6Z"/>
          <circle cx="16" cy="16" r="1.65" className="map-compass-pivot"/>
        </g>
      </svg>
    </button>
    <span className="map-direction-caption" role="status" hidden={!show}>{name}</span>
  </div>;
}

function MapPins({visibility,toggle}:{visibility:PinVisibility;toggle:DriveProps['actions']['setPinVisibility']}){
  const [open,setOpen]=useState(false);
  const button=useRef<HTMLButtonElement>(null);
  const control=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(!open)return;
    const dismiss=(event:Event)=>{
      if(event.target instanceof Node&&!control.current?.contains(event.target))setOpen(false);
    };
    document.addEventListener('pointerdown',dismiss,true);
    return ()=>document.removeEventListener('pointerdown',dismiss,true);
  },[open]);
  return <div ref={control} className="map-layers-control" onBlur={event=>{
    if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))setOpen(false);
  }} onKeyDown={event=>{
    if(event.key==='Escape'&&open){event.stopPropagation();setOpen(false);button.current?.focus();}
  }}>
    <button ref={button} id="map-pins" className="button" type="button" aria-label={t('mapPins')}
      aria-controls="map-pin-options" aria-expanded={open} onClick={()=>setOpen(value=>!value)}><Icon name="layers"/></button>
    <div id="map-pin-options" className="map-pin-options" role="group" aria-label={t('mapPins')} hidden={!open}>
      {pinCategories.map(category=><label key={category}>
        {t(category==='park'?'gate':category)}
        <input type="checkbox" checked={visibility[category]} onChange={event=>toggle(category,event.target.checked)} />
      </label>)}
    </div>
  </div>;
}

function ParkSign({id,name}:{id:'park-name'|'boundary-name';name:ParkName}){
  return <span id={id} className="place-label park-sign" aria-live="polite">
    <strong>{name[locale]||t('park')}</strong>
  </span>;
}

function seekProfile(event:PointerEvent<HTMLInputElement>, inspect:(fraction:number)=>void){
  const {left,width}=event.currentTarget.getBoundingClientRect();
  inspect((event.clientX-left)/Math.max(1,width));
}

export function Drive({ snapshot: s, actions }: DriveProps): ReactElement {
  const details = useRef<HTMLElement>(null);
  const [obdBar,setObdBar]=useState<HTMLDivElement|null>(null);
  const [page,setPage]=useState<'map'|'obd'|'myTrip'|'more'>('map');
  const [tripDetail,setTripDetail]=useState(false);
  const [importOpen,setImportOpen]=useState(false);
  const [tripSlide,setTripSlide]=useState<{id:string;direction:1|-1}>();
  const [story,setStory]=useState(false);
  const listScroll=useRef(0),tripScroll=useRef(0);
  const [editMarker,setEditMarker]=useState(false);
  const markerFocus=useRef(false);
  const [level,setLevel]=useState(0);
  const drag=useRef<{id:number;y:number;height:number;nextHeight:number;frame:number}|null>(null);
  const moved=useRef(false);
  const scrub=useRef<{x:number;y:number;horizontal:boolean}|null>(null);
  const onMap=page==='map';
  const expanded=!onMap||level>0;
  const inspecting=onMap?s.profilePoint:null;
  const hudAltitude=inspecting?inspecting.altitude:s.altitude;
  const hudGrade=inspecting?inspecting.grade??null:s.grade;
  const hudSpeed=inspecting?(inspecting.speed==null?'—':integer.format(inspecting.speed*3.6)):s.speed;
  const inTrip=page==='myTrip'&&tripDetail&&!s.recording&&!s.demo&&!!s.history.length;
  const detailTripId=inTrip?s.selected:null;
  const orderedTrips=useMemo(()=>[...s.history].sort((a,b)=>(b.started??0)-(a.started??0)),[s.history]);
  const tripIndex=orderedTrips.findIndex(item=>item.id===s.selected);
  const previousTrip=tripIndex>0?orderedTrips[tripIndex-1]:undefined;
  const nextTrip=tripIndex>=0?orderedTrips[tripIndex+1]:undefined;
  function selectTrip(id:string,direction?:1|-1){
    if(s.busy||id===s.selected)return;
    actions.clearProfile();
    tripScroll.current=0;
    setTripSlide(direction?{id,direction}:undefined);
    actions.select(id);
  }
  function stepTrip(direction:1|-1){
    if(!inTrip||story)return;
    const target=direction===1?nextTrip:previousTrip;
    if(target)selectTrip(target.id,direction);
  }
  const title=t(story&&inTrip?'storyCreate':onMap||inTrip?'details':
    page==='more'?(editMarker?'markerStyle':'localProfileTitle'):page);
  function clearSheetDrag() {
    if(drag.current)cancelAnimationFrame(drag.current.frame);
    drag.current=null;
    const panel=details.current!;
    document.getElementById('root')!.style.removeProperty('--drag-height');
    delete panel.dataset.dragging;
  }
  function go(next:typeof page){
    actions.clearProfile();
    clearSheetDrag();
    delete details.current!.dataset.snap;
    setTripDetail(false);
    setImportOpen(false);
    setTripSlide(undefined);
    setStory(false);
    setEditMarker(false);
    markerFocus.current=false;
    setLevel(0);
    setPage(next);
  }
  const close=()=>go('map');
  const back=()=>{
    if(inTrip&&story)setStory(false);
    else if(inTrip){actions.clearProfile();setTripDetail(false);}
    else if(page==='more'&&editMarker){
      markerFocus.current=true;
      setEditMarker(false);
    }else close();
  };
  const step=(up:boolean)=>{
    if(!onMap)return;
    details.current!.dataset.snap='true';
    setLevel(n=>Math.max(0,Math.min(2,n+(up?1:-1))));
  };
  useLayoutEffect(()=>{
    if(onMap)actions.resizeMap();
  },[onMap,actions]);
  useLayoutEffect(()=>{
    if(onMap&&level<2)actions.settleMap();
    const panel=details.current!;
    panel.scrollTop=0;
    panel.querySelector('.sheet')!.scrollTop=page==='myTrip'?(inTrip?(story?0:tripScroll.current):listScroll.current):0;

  },[page,level,actions,inTrip,editMarker,story,detailTripId]);
  useLayoutEffect(()=>{
    if(page!=='more'||!markerFocus.current)return;
    markerFocus.current=false;
    details.current?.querySelector<HTMLElement>(editMarker?'#close':'#marker-settings')?.focus({preventScroll:true});
  },[page,editMarker]);
  useLayoutEffect(()=>{
    if(onMap||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const sheet=details.current?.querySelector('.sheet');
    const entrance=sheet?.animate(
      [{opacity:.72,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],
      {duration:170,easing:'cubic-bezier(.2,.75,.25,1)'}
    );
    return ()=>entrance?.cancel();
  },[onMap,page,inTrip,story]);
  useLayoutEffect(()=>{
    if(!expanded)return;
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented&&!document.querySelector('dialog:modal')){if(onMap)step(false);else back();}};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[page,level,inTrip]);
  function release(e:PointerEvent<HTMLElement>){
    const start=drag.current;
    if(start?.id!==e.pointerId)return;
    const delta=e.clientY-start.y;
    const panel=details.current!;
    panel.dataset.snap='true';
    clearSheetDrag();
    if(e.type==='pointercancel'||Math.abs(delta)<30)return;
    const viewport=panel.parentElement!.clientHeight;
    const target=start.height-delta;
    if(level===0&&target>viewport*.74)setLevel(2);
    else if(level===2&&target<viewport*.36)setLevel(0);
    else step(delta<0);
  }
  const gesture={
    onPointerDown(e:PointerEvent<HTMLElement>){
      if(!e.isPrimary||e.button!==0||drag.current||(e.target as Element).closest('#close,#record'))return;
      moved.current=false;
      const height=details.current!.getBoundingClientRect().height;
      drag.current={id:e.pointerId,y:e.clientY,height,nextHeight:height,frame:0};
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e:PointerEvent<HTMLElement>){
      const start=drag.current;
      if(start?.id!==e.pointerId)return;
      const delta=e.clientY-start.y;
      if(Math.abs(delta)>5)moved.current=true;
      if(!moved.current)return;
      start.nextHeight=start.height-delta;
      if(start.frame)return;
      start.frame=requestAnimationFrame(()=>{
        start.frame=0;
        const panel=details.current!;
        const reveal=level===0&&!panel.dataset.dragging;
        panel.dataset.dragging='true';
        document.getElementById('root')!.style.setProperty('--drag-height',start.nextHeight+'px');
        if(reveal)actions.profile();
      });
    },
    onPointerUp:release,onPointerCancel:release
  };
  useLayoutEffect(() => {
    if(expanded&&!story&&(onMap||(page==='myTrip'&&(inTrip||s.demo||s.recording))))actions.profile();
    if(onMap&&level<2)actions.paint();
  }, [actions, s, page, level, inTrip,story]);

  const elevation=(
      <section id="profile" tabIndex={-1} className="panel" aria-label={t('chart')}>
        <div className="panel-head"><Icon name="mountain"/><div><h2>{t('elevation')}</h2><p>{t('recorded')}</p></div>
          {s.profilePoint&&<div className="profile-actions">
            {(!onMap||level===2)&&<button className="button secondary" aria-label={t('profileMap')} title={t('profileMap')} onClick={()=>{
              setTripDetail(false);setPage('map');setLevel(1);
            }}><Icon name="map"/></button>}
            <button className="button secondary" aria-label={t('profileLatest')} title={t('profileLatest')}
              onClick={actions.clearProfile}><Icon name="target"/></button>
          </div>}
        </div>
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
              scrub.current={x:event.clientX,y:event.clientY,horizontal:event.pointerType==='mouse'};
              if(scrub.current.horizontal)seekProfile(event,actions.inspectProfile);
            }}
            onPointerMove={event=>{
              const start=scrub.current;
              if(!start||!event.currentTarget.hasPointerCapture(event.pointerId))return;
              if(!start.horizontal){
                const dx=Math.abs(event.clientX-start.x),dy=Math.abs(event.clientY-start.y);
                if(dy>7&&dy>dx){scrub.current=null;return;}
                if(dx<=7||dx<=dy)return;
                start.horizontal=true;
              }
              seekProfile(event,actions.inspectProfile);
            }}
            onLostPointerCapture={()=>{scrub.current=null;}}/>}
        </div>
      </section>
  );
  const tripDeletion=<button id="reset" disabled={s.busy} className="button secondary"
    hidden={s.recording||s.demo||!s.count} onClick={actions.reset}>{t('deleteTrip')}</button>;

  return <>
    <svg width="0" height="0" aria-hidden="true" style={{position:'absolute'}}>
      <filter id="night-map" colorInterpolationFilters="sRGB">
        <feColorMatrix in="SourceGraphic" type="matrix" result="forest"
          values="1.14 -.96 0 0 .05  .34 -.14 .12 0 .07  .28 -.10 .027 0 .07  0 0 0 1 0"/>
        <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .4 .85 -.8 0 -.03"/>
        <feComponentTransfer result="warm-roads"><feFuncA type="linear" slope="7.7" intercept="-3.75"/></feComponentTransfer>
        <feFlood floodColor="#c5ab78" floodOpacity=".88"/>
        <feComposite in2="warm-roads" operator="in" result="main-roads"/>
        <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .24 .66 .10 0 0"/>
        <feComponentTransfer result="white-roads"><feFuncA type="linear" slope="24" intercept="-22.6"/></feComponentTransfer>
        <feFlood floodColor="#b6c6b1" floodOpacity=".93"/>
        <feComposite in2="white-roads" operator="in" result="local-roads"/>
        <feMerge><feMergeNode in="forest"/><feMergeNode in="main-roads"/><feMergeNode in="local-roads"/></feMerge>
      </filter>
    </svg>
    {onMap&&<Compass mapBearing={s.mapBearing} heading={s.heading} good={s.good}/>}
    <div id="drive" inert={expanded} style={onMap?undefined:{visibility:"hidden"}}>
      <div id="map" hidden={!s.mapVisible}/>
      <div id="trace" hidden={s.mapVisible}><canvas id="trace-canvas"/><p id="trace-text">{t('trace')}</p></div>
      {onMap&&s.mapVisible&&!expanded&&<MapPins visibility={s.pinVisibility} toggle={actions.setPinVisibility}/>}
      {onMap&&s.mapVisible&&<MapDirection mode={s.mapView} cycle={actions.setMapDirection}/>}
      <button id="follow" className="button" aria-label={t('follow')} title={t('follow')} hidden={!s.mapVisible}
        data-following={s.following} disabled={!s.canFollow} onClick={actions.follow}><Icon name="target"/></button>
      {onMap&&s.mapVisible&&<MapObd/>}
      <div id="map-footer">
        <span id="gps" role="status" className={s.good?'good':''} hidden={!s.recording}>{s.gps}</span>
        {s.mapVisible && <MapCredits/>}
      </div>
      <div id="alerts">
        {(s.park||s.boundaryName||s.idleParkName||s.currentPlace)&&<div className="map-place">
          {s.park==='uncertain' ? <span id="park-name" className="place-label">{t('unsurePark')}</span> :
          s.park ? <ParkSign key={s.park.park.name.th||s.park.park.name.en} id="park-name" name={s.park.park.name}/> :
          s.boundaryName ? <ParkSign key={s.boundaryName.th||s.boundaryName.en} id="boundary-name" name={s.boundaryName}/> :
          s.idleParkName ? <ParkSign key={s.idleParkName.th||s.idleParkName.en} id="park-name" name={s.idleParkName}/> : null}
          {s.currentPlace && <div id="current-place" className="place-label" aria-live="polite">
            <strong>{s.currentPlace.title}</strong>
            {s.currentPlace.detail && <span>{s.currentPlace.detail}</span>}
          </div>}
        </div>}
        <span id="mode" hidden={!s.demo}>{t('demo')}</span>
        <span id="network" hidden={s.online}>{t('offline')}</span>
        <span id="notice" role="status" hidden={!s.notice}>{s.notice}</span>
      </div>
      {s.mapVisible && <PinDetails snapshot={s} choose={actions.choosePin} close={actions.dismissPin}/>}
    </div>
    {onMap && s.tip && !s.notice && <small role="status" style={{position:'fixed',bottom:'4.5rem',left:'50%',
      transform:'translateX(-50%)',whiteSpace:'nowrap',background:'#14352e',color:'white',padding:'4px 8px',zIndex:5}}>
      {t('tip')}</small>}
    <nav id="tabs" aria-label="DoiDriver">
      {([['map','mapTab','map'],['obd','obd','obd'],['record'],['myTrip','myTrip','route'],['more','moreTab','apps']] as const).map(([id,label,icon])=>
        id==='record' ?
          <button key={id} id="record" data-active={s.recording} aria-label={t(s.recording?'stopRecord':'startRecord')} disabled={s.busy} onClick={()=>{
            close();
            actions.record();
          }}>
            <span className="record-disc" aria-hidden="true"><span className="shutter"/></span>
            <span id="record-label">{t(s.recording?'stopRecord':'recordTab')}</span>
          </button> :
          <button id={id==='map'?id+'-tab':id} key={id} aria-current={page===id?'page':undefined}
            onClick={()=>go(id)}><Icon name={icon}/>{t(label)}</button>)}
      <span className="sr" role="status">{s.recording?t('recordingNow'):''}</span>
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
        <button id="close" aria-label={t(inTrip?'myTrip':page==='more'&&editMarker?'localProfileTitle':'mapTab')} onClick={back}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7"/></svg>
        </button>
        {inTrip&&!story?<select id="history" aria-label={t('history')} disabled={s.busy} value={s.selected}
          onChange={e=>selectTrip(e.target.value)}>
          {orderedTrips.map(item=><option key={item.id} value={item.id}>{item.started==null?item.label:
            new Date(item.started).toLocaleString(locale==='th'?'th-TH':'en-GB',{dateStyle:'medium',timeStyle:'short',hourCycle:'h23'})}</option>)}
        </select>:<h2>{page==='obd'?'DoiDriver OBD':title}</h2>}
        {page==='obd'&&<div className="obd-bar" ref={setObdBar}/>}
        {inTrip&&!story&&orderedTrips.length>1&&<div className="trip-nav">
          <button type="button" aria-label={t('tripPrevious')} disabled={s.busy||!previousTrip} onClick={()=>stepTrip(-1)}>
            <Icon name="chevron"/>
          </button>
          <button type="button" aria-label={t('tripNext')} disabled={s.busy||!nextTrip} onClick={()=>stepTrip(1)}>
            <Icon name="chevron"/>
          </button>
        </div>}
        {page==='myTrip'&&!inTrip&&!s.demo&&!s.recording&&
          <button id="trip-import-toggle" type="button" aria-label={t('tripImportMenu')}
            aria-expanded={importOpen} aria-controls="trip-import-panel" onClick={()=>{
              if(!importOpen)details.current?.querySelector('.sheet')?.scrollTo(0,0);
              setImportOpen(!importOpen);
            }}>
            <Icon name="download"/>{t('tripImportAction')}
          </button>}
      </header>}
      <div className="sheet" id="trip-content" hidden={!expanded} inert={!expanded}>
      {page==='obd'&&<Dashboard bar={obdBar} altitude={s.good?s.gpsAltitude:null}/>}
      <div className="page-group trip-summary" hidden={page==='more'||page==='obd'||inTrip||(page==='myTrip'&&!s.demo&&!s.recording)}>
      <section className="panel overview">
      <p className="distance">{t('distance')} <strong id="distance">{kilometers(s.distance)}</strong> {t('km')} · <span id="map-subtitle">
        {s.mapVisible ? t('terrain') : t('noMap')}</span></p>
      <p className="datum"><span id="datum">{s.datum}</span> <span id="source">{s.source}</span></p>
      <div className="trip-readings"><span>{t('fixesLabel')} <b>{integer.format(s.count)}</b></span><span>{s.gps}</span></div>
      </section>
      {!inTrip&&elevation}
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
        <History visible={page==='myTrip'} snapshot={s} actions={actions} detail={inTrip} story={story}
          importOpen={importOpen} closeImport={()=>setImportOpen(false)}
          stepTrip={stepTrip} slide={tripSlide?.id===s.selected?tripSlide.direction:undefined}
          chart={elevation} management={tripDeletion}
          openStory={()=>{
            tripScroll.current=details.current?.querySelector('.sheet')?.scrollTop??0;
            setTripSlide(undefined);
            setStory(true);
          }}
          showDetail={show=>{
            setTripSlide(undefined);
            if(show){listScroll.current=details.current?.querySelector('.sheet')?.scrollTop??0;tripScroll.current=0;}
            setTripDetail(show);
          }}/>
      </section>}
      </div>
      <LocalProfile visible={page==='more'} editMarker={editMarker} recording={s.recording}
        openMarker={()=>{markerFocus.current=true;setEditMarker(true);}} actions={actions}/>
      </div>
    </main>
  </>;
}
