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
import { Areas } from './areas/Areas';
import { About } from './About';
import { locale, t, choice, type Choice } from './i18n';
import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { answer, gradeLabel, integer, kilometers, meters, percent } from './assistant';

export type Snapshot = Readonly<{
  route: {lat:number;lon:number;segment?:number;segmentId?:number}[];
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
  const log = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<string[]>([]);
  function ask(text: string) {
    const question = text.trim();
    if (!question) return;
    const reply = (s.demo ? t('demo') + ' · ' : '') + answer(s, question);
    setMessages(previous => [...previous.slice(-38), question, reply]);
  }
  useLayoutEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);
  useLayoutEffect(() => actions.paint(), [actions, s]);

  return <>
    <Compass heading={s.heading} good={s.good}/>
    <div id="drive">
      <div id="map" hidden={!s.mapVisible}/>
      <div id="trace" hidden={s.mapVisible}><canvas id="trace-canvas"/><p id="trace-text">{t('trace')}</p></div>
      <LivePhoto snapshot={s}/>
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
    <div id="hud">
      <div><b id="altitude">{s.altitude == null ? '—' : integer.format(s.altitude)}</b><span>{t('altitude')}</span></div>
      <div><b id="grade">{s.grade === null ? '—' : percent.format(Math.round(s.grade))}</b>
        <span id="grade-label">{s.grade === null ? t('grade') : gradeLabel(s.grade)} (%)</span></div>
      <div><b id="speed">{s.speed}</b><span>km/h</span></div>
    </div>
    <canvas id="mini" aria-label={t('profile')}/>
    <div id="bar">
      <button id="record" data-active={s.recording} disabled={s.busy} onClick={actions.record}>{s.recording ? t('stop') : t('start')}</button>
      <button id="follow" hidden={!s.mapVisible} disabled={!s.canFollow} onClick={actions.follow}><Icon name="target"/>{t('follow')}</button>
      <span id="gps" role="status" className={s.good ? 'good' : ''}>{s.gps}</span>
      <button id="more" aria-label={t('more')} onClick={() => {
        details.current?.showModal();
        actions.profile();
      }}>•••</button>
    </div>
    <dialog id="details" ref={details} aria-label={t('details')}>
      <header className="masthead">
        <img src="/icon.svg" width="36" height="36" alt=""/>
        <h2>DoiDriver-ขับดอย</h2>
        <button id="close" aria-label={t('close')} onClick={() => details.current?.close()}>
          <Icon name="close"/>
        </button>
      </header>
      <div className="sheet">
      <nav className="shortcuts">
        {([['profile','profileLink','mountain'],['chat','chat','chat'],['areas','areaLink','download']] as const).map(([id,key,icon])=>
          <button key={id} onClick={()=>{
            const section=document.getElementById(id);
            section?.focus({preventScroll:true});
            section?.scrollIntoView({block:'start'});
          }}>
            <Icon name={icon}/>{t(key)}
          </button>)}
      </nav>
      <section className="panel overview">
      <p className="distance">{t('distance')} <strong id="distance">{kilometers(s.distance)}</strong> {t('km')} · <span id="map-subtitle">
        {s.mapVisible ? t('terrain') : t('noMap')}</span></p>
      <p className="datum"><span id="datum">{s.datum}</span> <span id="source">{s.source}</span></p>
      <label>{t('language')} <select id="language" value={choice} onChange={e=>actions.language(e.target.value as Choice)}>
        <option value="auto">{t('auto')}</option><option lang="th" value="th">ไทย</option><option lang="en" value="en">English</option>
      </select></label>
      <p id="cache-status">{s.offlineReady ? t('ready') : t('notReady')} · {t('cache')}</p>
      </section>
      {s.recording && <RecordingReplay snapshot={s} actions={actions}/>}
      {!s.demo && !s.recording && <section>
        {s.history.length > 0 && <label>{t('history')} <select id="history" disabled={s.busy} value={s.selected}
          onChange={e => actions.select(e.target.value)}>
          {s.history.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>}
        <History snapshot={s} actions={actions}/>
        {s.interrupted && <div className="actions">
          <button className="button primary" disabled={s.busy} onClick={() => {
            details.current?.close();
            actions.resume();
          }}>{t('resume')}</button>
          <button className="button secondary" disabled={s.busy} onClick={actions.finish}>{t('finish')}</button>
        </div>}
      </section>}
      <div className="actions">
        <button id="demo" disabled={s.busy} className="button secondary" hidden={s.recording} onClick={() => {
          details.current?.close();
          actions.demo();
        }}>{s.demo ? t('exitDemo') : t('tryDemo')}</button>
        <button id="reset" disabled={s.busy} className="button secondary" hidden={s.recording || s.demo || !s.count} onClick={actions.reset}>{t('deleteTrip')}</button>
      </div>
      <section id="profile" tabIndex={-1} className="panel" aria-label={t('chart')}>
        <div className="panel-head"><Icon name="mountain"/><div><h2>{t('elevation')}</h2><p>{t('recorded')}</p></div></div>
        <div className="chart-wrap"><canvas id="chart" role="img" aria-label={t('profile')}/><p id="chart-empty">{t('empty')}</p></div>
        <div className="summary"><div>{t('low')} <strong id="low">{meters(s.low)}</strong></div><div>{t('high')} <strong id="high">{meters(s.high)}</strong></div></div>
      </section>
      <section id="chat" tabIndex={-1} className="panel" aria-label={t('chat')}>
        <div className="panel-head"><Icon name="chat"/><div><h2>{t('ask')}</h2><p>{t('assistant')}</p></div></div>
        <div id="messages" ref={log} className="messages" role="log" aria-label={t('messages')}>
          <p className="bubble">{t('intro')}</p>
          {messages.map((message, i) => <p key={i} className={i % 2 ? 'bubble' : 'bubble mine'}>{message}</p>)}
        </div>
        <div className="suggestions">
          {[t('askAltitude'), t('askGrade'), t('summary')].map(q =>
            <button key={q} type="button" onClick={() => ask(q)}>{q}</button>)}
        </div>
        <form id="chat-form" onSubmit={event => {
          event.preventDefault();
          ask(event.currentTarget.question.value);
          event.currentTarget.reset();
        }}>
          <label className="sr" htmlFor="question">{t('question')}</label>
          <input id="question" name="question" required maxLength={160} placeholder={t('placeholder')} autoComplete="off"/>
          <button className="button primary" type="submit">{t('send')}</button>
        </form>
      </section>
      <Areas locked={s.busy || s.recording}/>
      {!editing && <Report online={s.online}/>}
      <About/>
      <footer>{t('safety')}</footer>
      </div>
    </dialog>
  </>;
}
