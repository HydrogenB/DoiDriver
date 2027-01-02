import {TripName,useTripName} from './history/TripName';
import {DiagnosticExport} from './obd/DiagnosticExport';
import {Analysis} from './obd/Analysis';
import {at} from './obd/protocol';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode,type TouchEvent} from 'react';
import {Icon} from './Icon';
import {Replay} from './Replay';
import {ReplayTimeline} from './ReplayTimeline';
import {StoryEditor} from './StoryEditor';
import {ExportTrip} from './archive/Transfer';
import {kilometers,meters} from './format';
import {t} from './i18n';
import {localPlaces,routeTitle,tripDate,tripDetails} from './history/trip-display';
import {drawVehicle} from './map/vehicle';
import {installedAreas,type AreaPack} from './areas/install';
import {tripRelief} from './map/trip-relief';
import {trace} from './media/scene';
import {prepareStoryTerrain,storyCamera,tripAverage,tripTime} from './media/story';
import {relief,type Terrain} from './media/terrain';
import {duration,sample} from './media/timeline';
import type {TripSnapshot} from './recorder/web';
import type {DriveProps} from './Drive';

type Props={
  trip:TripSnapshot;
  story:boolean;
  chart:ReactNode;
  management:ReactNode;
  openStory:()=>void;
  stepTrip:(direction:1|-1)=>void;
  slide?:1|-1;
  profilePoint:DriveProps['snapshot']['profilePoint'];
  inspect:DriveProps['actions']['inspectTripSample'];
  paintChart:DriveProps['actions']['profile'];
};

export function TripDetail({trip,story,chart,management,openStory,profilePoint,inspect,paintChart,stepTrip,slide}:Props){
  const summary=useMemo(()=>tripDetails(trip),[trip]);
  const total=duration(trip);
  const [places,setPlaces]=useState<Awaited<ReturnType<typeof localPlaces>>>(null);
  const [terrain,setTerrain]=useState<Terrain>();
  const [metric,setMetric]=useState<'load'|'coolant'|''>('');
  const colours=useMemo(()=>{
    if(!metric||!trip.obd?.length)return;
    let min=Infinity,max=-Infinity;
    for(const row of trip.obd)if(row.key===metric){min=Math.min(min,row.value);max=Math.max(max,row.value);}
    const lookup=new Map<object,string>();
    for(const p of sample(trip,0).points){
      const v=at(trip.obd,p.utcMs)[metric];
      lookup.set(p,v===undefined?'#82928f':'hsl('+(170-160*(v-min)/Math.max(1,max-min))+' 85% 60%)');
    }
    return (p:object)=>lookup.get(p)??'#82928f';
  },[metric,trip]);
  const [ms,setTime]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [engaged,engage]=useState(false);
  const [dragging,setDragging]=useState(false);
  const [advanced,showAdvanced]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null);
  const current=useRef(0);
  const sent=useRef<number|undefined>(undefined);
  const swipe=useRef<{x:number;y:number;id:number}|null>(null);
  const title=useTripName(trip.trip.id)||routeTitle(summary,places)||tripDate(trip.trip.startedUTC)||t('oldTrip');

  const state=total>0?sample(trip,ms):null;
  const point=state?.point;
  const average=tripAverage(summary);
  const [follow,setFollow]=useState(false);
  const dark=document.documentElement.dataset.theme==='dark';
  const [areas,setAreas]=useState<AreaPack[]>([]);
  const background=useMemo(()=>tripRelief(summary.routes,terrain,dark,areas),[terrain,summary,dark,areas]);
  const perspective=follow&&!!point&&!colours&&!!terrain;

  useEffect(()=>{
    let active=true;
    void installedAreas().then(value=>{if(active)setAreas(value);}).catch(()=>{});
    void localPlaces().then(value=>{if(active)setPlaces(value);});
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    if(!total)return;
    const abort=new AbortController();
    prepareStoryTerrain({trip,startMs:0,endMs:total,speed:1,fps:30},storyCamera,abort.signal)
      .then(value=>{if(!abort.signal.aborted)setTerrain(()=>value);})
      .catch(()=>{});
    return ()=>abort.abort();
  },[trip,total]);

  function seek(value:number,drag=false,notify=true){
    current.current=value;
    setTime(value);engage(true);setDragging(drag);
    if(notify&&total>0){
      const selected=sample(trip,value).point;
      sent.current=selected?.utcMs;
      inspect(selected);
    }
  }
  useEffect(()=>{
    const utc=profilePoint?.utcMs;
    if(story||!total||!profilePoint||utc===undefined||utc===sent.current)return;
    const {distance}=profilePoint;
    const indexed=sample(trip,0).points;
    const target=indexed.find(p=>p.utcMs===utc&&Math.abs(p.distance-distance)<1);
    if(!target)return;
    setPlaying(false);
    seek(target.ms,false,false);
  },[profilePoint,total,trip,story]);
  useEffect(()=>{
    if(!playing||story||advanced)return;
    const origin=performance.now(),initial=current.current>=total?0:current.current;
    // Keep very long saved trips explorable without replaying them in real time.
    const speed=Math.max(1,total/45000);
    let frame=0,last=-Infinity;
    function tick(stamp:number){
      if(!canvas.current?.getClientRects().length){setPlaying(false);return;}
      const next=Math.min(total,initial+(stamp-origin)*speed);
      if(stamp-last>=45||next===total){seek(next);last=stamp;}
      if(next>=total)setPlaying(false);
      else frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[playing,total,trip,story,advanced]);
  useLayoutEffect(()=>{
    if(!story)paintChart();
  },[story,trip,paintChart]);
  useLayoutEffect(()=>{
    const c=canvas.current?.getContext('2d');
    if(!c||story)return;
    c.setTransform(1,0,0,1,0,0);
    const fill=c.createLinearGradient(0,0,840,600);
    fill.addColorStop(0,dark?'#183a34':'#e4f0df');
    fill.addColorStop(1,dark?'#265349':'#b9d5c5');
    c.fillStyle=fill;c.fillRect(0,0,960,600);
    c.save();
    if(perspective&&terrain&&point){
      const camera={bearing:point.heading??0,pitch:41,distance:620};
      c.translate(-96,40);c.scale(1.2,1.2);
      relief(c,terrain,camera,point,state?.routes??[],dragging?20:30,
        {ms,segment:point.segment},{dark,roads:background?.roads??[]});
      c.shadowBlur=0;
      drawVehicle(c,480,245,60,0,camera.pitch);
    }else{
      if(background)c.drawImage(background.image,0,0);
      else {
        c.fillStyle=dark?'#cef9e52b':'#22564230';
        for(let y=8;y<600;y+=32)for(let x=16;x<960;x+=32)c.fillRect(x,y,3,3);
      }
      c.shadowColor='#032d27aa';c.shadowBlur=6;
      trace(c,state?.routes??summary.routes,engaged?point??null:null,60,100,840,460,state??undefined,.003,colours,true);
    }
    c.restore();
  },[colours,terrain,ms,trip,summary,engaged,story,advanced,dragging,background,perspective,dark]);

  function startSwipe(event:TouchEvent<HTMLElement>){
    swipe.current=null;
    if(event.touches.length!==1||!(event.target instanceof Element)||
      event.target.closest('button,input,select,textarea,summary,a,[contenteditable],.trip-player,.chart-wrap,.trip-advanced'))return;
    const {clientX:x,clientY:y,identifier:id}=event.touches[0];
    if(x<24||x>document.documentElement.clientWidth-24)return;
    swipe.current={x,y,id};
  }
  function endSwipe(event:TouchEvent<HTMLElement>){
    const start=swipe.current;
    swipe.current=null;
    if(!start||event.touches.length||event.changedTouches.length!==1)return;
    const touch=event.changedTouches[0];
    if(touch.identifier!==start.id)return;
    const dx=touch.clientX-start.x,dy=touch.clientY-start.y;
    if(Math.abs(dx)>=55&&Math.abs(dx)>Math.abs(dy)*1.6)stepTrip(dx<0?1:-1);
  }

  if(story)return <StoryEditor trip={trip} title={title} summary={summary}/>;
  return <article className="trip-detail" data-slide={slide} onTouchStart={startSwipe}
    onTouchCancel={()=>{swipe.current=null;}} onTouchEnd={endSwipe}>
    <section className="trip-hero" id={advanced?undefined:'replay'} aria-label={t('storyRoute')}>
      <div className="trip-hero-map">
        <canvas ref={canvas} width={960} height={600} role="img" aria-label={t('storyRoute')}/>
        <div className="trip-hero-copy"><h2><TripName id={trip.trip.id} fallback={title}/></h2></div>
        <div className="trip-credit">
          {!!background?.roads.length&&<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>}
          {terrain&&<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noreferrer">Mapzen / AWS</a>}
        </div>
        {terrain&&!colours&&<button type="button" className="trip-view" aria-pressed={follow}
          aria-label={t(follow?'storyRoute':'mode3d')} onClick={()=>setFollow(!follow)}>
          <Icon name={follow?'route':'target'}/>
        </button>}
      </div>
      {total>0&&<div className="trip-player">
        <button type="button" className="trip-play" aria-label={t(playing?'pauseReplay':'playReplay')}
          onClick={()=>{engage(true);setPlaying(!playing);}}>
          <Icon name={playing?'pause':'play'}/>
        </button>
        <div className="trip-scrub">
          <ReplayTimeline start={0} end={total} value={ms} clock={tripTime(ms)+' / '+tripTime(total)}
            keyboardStep={Math.max(1000,total/100)} pause={()=>setPlaying(false)}
            seek={(value,drag)=>seek(value,drag)} finish={()=>setDragging(false)}/>
          <div className="trip-times">
            <time>{tripTime(ms)}</time>
            <span className="trip-point-values">{point
              ? [meters(point.altitude),point.kmh===null?'—':Math.round(point.kmh)+' km/h'].join(' · ')
              :t('replayGap')}</span>
            <time>{tripTime(total)}</time>
          </div>
        </div>
      </div>}
    </section>
    <dl className="trip-detail-metrics">
      {[
        ['distance',kilometers(summary.distance)+' '+t('km')],
        ['driveTime',summary.driveMs?tripTime(summary.driveMs):'—'],
        ['storyAverage',average===null?'—':Math.round(average)+' km/h'],
        ['high',meters(summary.high)]
      ].map(([key,value])=><div key={key}><dt>{t(key)}</dt><dd>{value}</dd></div>)}
    </dl>
    <DiagnosticExport key={trip.trip.id} trip={trip}/>
    <div className="trip-story-entry">
      <button type="button" className="button primary" disabled={!summary.routes.length}
        onClick={()=>{setPlaying(false);openStory();}}><Icon name="download"/>{t('storyCreate')}</button>
    </div>
    {!!trip.fixes.length&&<details className="trip-data">
      <summary>{t('gpsFileExport')}</summary>
      <ExportTrip trip={trip}/>
    </details>}
    {!!trip.obd?.length&&<Analysis trip={trip} time={point?.utcMs} mode={metric} change={setMetric}
      seek={v=>{setPlaying(false);seek(v);}}/>}
    {chart}
    <details className="trip-management" onToggle={event=>{
      if(!event.currentTarget.open)showAdvanced(false);
    }}>
      <summary>{t('tripTools')}</summary>
      {total>0&&<button type="button" className="button secondary" aria-expanded={advanced} onClick={()=>{
        setPlaying(false);showAdvanced(!advanced);
      }}>{t('tripAdvanced')}</button>}
      {advanced&&<div className="trip-advanced"><Replay trip={trip}/></div>}
      {management}
    </details>
  </article>;
}
