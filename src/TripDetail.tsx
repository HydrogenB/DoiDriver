import {TripName,useTripName} from './history/TripName';
import {Analysis} from './obd/Analysis';
import {at} from './obd/protocol';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Icon} from './Icon';
import {Replay} from './Replay';
import {ReplayTimeline} from './ReplayTimeline';
import {StoryEditor} from './StoryEditor';
import {ExportTrip} from './archive/Transfer';
import {kilometers,meters} from './format';
import {t} from './i18n';
import {localPlaces,routeTitle,tripDate,tripDetails} from './history/trip-display';
import {drawVehicle} from './map/vehicle';
import {terrainAttribution} from './map/cache';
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
  profilePoint:DriveProps['snapshot']['profilePoint'];
  inspect:DriveProps['actions']['inspectTripSample'];
  paintChart:DriveProps['actions']['profile'];
};

export function TripDetail({trip,story,chart,management,openStory,profilePoint,inspect,paintChart}:Props){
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
  const title=useTripName(trip.trip.id)||routeTitle(summary,places)||tripDate(trip.trip.startedUTC)||t('oldTrip');
  const date=tripDate(trip.trip.startedUTC);
  const state=total>0?sample(trip,ms):null;
  const point=state?.point;
  const average=tripAverage(summary);
  const extent=useMemo(()=>{
    const start=summary.routes[0]?.[0];
    if(!start)return Infinity;
    let far=0;
    for(const route of summary.routes)for(const p of route)
      far=Math.max(far,Math.hypot((p.lat-start.lat)*111320,(p.lon-start.lon)*111320*Math.cos(start.lat*Math.PI/180)));
    return far;
  },[summary]);

  useEffect(()=>{
    let active=true;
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
    const fill=c.createLinearGradient(0,0,850,440);
    fill.addColorStop(0,'#12352c');fill.addColorStop(1,'#306757');
    c.fillStyle=fill;c.fillRect(0,0,960,440);
    if(!colours&&terrain&&point&&(engaged||extent<=540)){
      const camera=engaged?{bearing:point.heading??0,pitch:49,distance:440}:storyCamera;
      const focus=engaged?point:sample(trip,0).point??point;
      c.save();c.translate(0,-33);
      relief(c,terrain,camera,focus,state?.routes??[],dragging?10:16,
        engaged?{ms,segment:point.segment}:undefined);
      if(engaged)drawVehicle(c,480,245,46,0,camera.pitch);
      c.restore();
      c.fillStyle='#102a23eb';c.fillRect(0,406,960,34);
      c.fillStyle='#fff';c.font='600 17px sans-serif';c.fillText(terrainAttribution,16,429,928);
    }else{
      c.fillStyle='#e5fff035';
      for(let y=22;y<440;y+=24)for(let x=22;x<960;x+=24)c.fillRect(x,y,2,2);
      trace(c,colours&&state?state.routes:summary.routes,engaged?point??null:null,112,14,736,410,engaged&&state?state:undefined,1e-7,colours);
    }
  },[colours,terrain,ms,trip,summary,engaged,story,advanced,dragging,extent]);

  if(story)return <StoryEditor trip={trip} title={title} summary={summary}/>;
  return <article className="trip-detail">
    <section className="trip-hero" id={advanced?undefined:'replay'} aria-label={t('storyRoute')}>
      <div className="trip-hero-map">
        <canvas ref={canvas} width={960} height={440} role="img" aria-label={t('storyRoute')}/>
        <div className="trip-hero-copy"><h2><TripName id={trip.trip.id} fallback={title}/></h2>{date&&title!==date&&<p>{date}</p>}</div>
      </div>
      {total>0&&<div className="trip-player player">
        <ReplayTimeline start={0} end={total} value={ms} clock={tripTime(ms)+' / '+tripTime(total)}
          keyboardStep={Math.max(1000,total/100)} pause={()=>setPlaying(false)}
          seek={(value,drag)=>seek(value,drag)} finish={()=>setDragging(false)}/>
        <div className="transport">
          <button type="button" className="button secondary" onClick={()=>{engage(true);setPlaying(!playing);}}>
            <Icon name={playing?'pause':'play'}/>{t(playing?'pauseReplay':'playReplay')}
          </button>
          <output>{tripTime(ms)} / {tripTime(total)}</output>
        </div>
        {engaged&&<p className="trip-point-values">{point
          ? [meters(point.altitude),point.kmh===null?'—':Math.round(point.kmh)+' km/h'].join(' · ')
          :t('replayGap')}</p>}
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
