import { Icon } from './Icon';
import {memo,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {ReplayTimeline} from './ReplayTimeline';
import {locale,t} from './i18n';
import type {TripSnapshot} from './recorder/web';
import {duration,sample,frameCount,frameTime} from './media/timeline';
import {loadTerrain,type Camera,type Terrain} from './media/terrain';
import {ExportMedia,LayerControls,defaultLayers,verticalLayers} from './Export';
import {ExportTrip} from './archive/Transfer';
import {paintScene,type ReplayRecipe,type Layers} from './media/scene';

function clock(ms:number){
  const sec=Math.floor(ms/1000+1e-7);
  return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].slice(sec>=3600?0:1).map(v=>String(v).padStart(2,'0')).join(':');
}

const ReplayExport=memo(ExportMedia);
const ids=new WeakMap<TripSnapshot,number>();
let serial=0;
export function Replay({trip,readOnly=false}:{trip:TripSnapshot;readOnly?:boolean}){
  if(!ids.has(trip))ids.set(trip,++serial);
  return <Session key={ids.get(trip)} source={trip} readOnly={readOnly}/>;
}

function Session({source,readOnly}:{source:TripSnapshot;readOnly:boolean}){
  const trip=useMemo(()=>structuredClone(source),[source]);
  const total=duration(trip);
  const [start,setStart]=useState('0'),[end,setEnd]=useState(String(total/1000));
  const [preset,setPreset]=useState(total>30000?30:0);
  const [advanced,expand]=useState(false);
  const [customSpeed,setSpeed]=useState(1),[playing,setPlaying]=useState(false);
  const [scrubbing,setScrubbing]=useState(false);
  const playFrame=useRef(0);
  const pause=useCallback(()=>{
    cancelAnimationFrame(playFrame.current);
    playFrame.current=0;
    setPlaying(false);
    setScrubbing(false);
  },[]);
  const speed=preset>0?total/(preset*1000):preset===0?1:customSpeed;
  function choose(seconds:number){
    pause();
    setStart('0');setEnd(String(total/1000));setPreset(seconds);setSpeed(1);
    seek(0);
  }
  // Completion holds the final frame. A manual seek to the out point remains exact.
  const [ms,seek]=useState<number|'finished'>(0);
  const [mode,setMode]=useState<ReplayRecipe['mode']>('B');
  const [vertical,orient]=useState(true);
  const [wide,setWide]=useState<Layers>(defaultLayers);
  const [tall,setTall]=useState<Layers>(verticalLayers);
  const layers=vertical?tall:wide;
  const [camera,setCamera]=useState<Camera>({bearing:0,pitch:42,distance:400});
  const [attempt,retry]=useState(0);
  const startMs=Math.round(Number(start)*1000),endMs=Math.round(Number(end)*1000);
  const valid=!!start&&!!end&&startMs>=0&&startMs<endMs&&endMs<=total;
  const cut=useMemo(()=>({trip,startMs,endMs,speed,fps:30}),[trip,startMs,endMs,speed]);
  const request=useMemo(()=>({cut,camera,mode,attempt}),[cut,camera,mode,attempt]);
  const [prepared,setPrepared]=useState<{request:typeof request;terrain?:Terrain;error?:string}>();
  const ready=prepared?.request===request?prepared:undefined;
  const terrain=ready?.terrain;
  const language=locale;
  const recipe=useMemo<ReplayRecipe|undefined>(()=>valid&&(mode!=='A'||terrain)?
    {...cut,camera,mode,terrain,layers,language,width:vertical?540:960,height:vertical?960:540}:undefined,
    [valid,mode,terrain,cut,camera,layers,language,vertical]);
  const canvas=useRef<HTMLCanvasElement>(null);
  const current=ms==='finished'?endMs:Math.max(startMs,Math.min(ms,endMs));
  const frame=(playing||ms==='finished')&&valid
    ?frameTime(cut,Math.min(frameCount(cut)-1,Math.floor((current-startMs)*cut.fps/(speed*1000))))
    :current;
  useEffect(()=>{
    if(!valid||request.mode!=='A')return;
    const ctrl=new AbortController();
    const timer=setTimeout(()=>{
      loadTerrain(request.cut,request.camera,ctrl.signal).then(data=>{
        if(!ctrl.signal.aborted)setPrepared({request,terrain:data});
      }).catch(e=>{
        if(!ctrl.signal.aborted)setPrepared({request,error:/^\d+\/\d+\/\d+$/.test(e.message)?e.message:''});
      });
    },150);
    return ()=>{clearTimeout(timer);ctrl.abort();};
  },[request,valid]);
  useLayoutEffect(()=>{
    if(recipe&&canvas.current)paintScene(canvas.current.getContext('2d')!,sample(trip,frame),recipe,scrubbing);
  },[frame,recipe,trip,scrubbing]);
  useEffect(()=>{
    if(!playing||!recipe)return;
    const initial=current>=endMs?startMs:current;
    const origin=performance.now();
    function tick(now:number){
      if(!canvas.current?.getClientRects().length){pause();return;}
      const next=initial+Math.max(0,now-origin)*speed;
      if(next>=endMs){seek('finished');setPlaying(false);return;}
      seek(next);
      playFrame.current=requestAnimationFrame(tick);
    }
    playFrame.current=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(playFrame.current);
    // current is the playhead at the moment playback starts.
  },[playing,recipe,pause]);
  const played=clock(((ms==='finished'?endMs:frame)-startMs)/speed)+' / '+clock((endMs-startMs)/speed);
  if(!total)return <><p>{t('shortReplay')}</p>{!readOnly&&<ExportTrip trip={trip}/>}</>;
  const modeButton=(value:ReplayRecipe['mode'],label:string,short=false)=><button aria-label={label} type="button" aria-current={mode===value}
    className={'button '+(mode===value?'primary':'secondary')} onClick={()=>{pause();setMode(value);}}>
      {short?<><Icon name={value==='A'?'mountain':value==='B'?'route':'layers'}/>
        {t(value==='A'?'mode3d':value==='B'?'modeRoute':'modeAlpha')}</>:label}
    </button>;
  function control(key:keyof Camera,min:number,max:number,step:number){
    return <label>{t('camera_'+key)} · {camera[key]}{key==='distance'?' m':'°'}
      <input type="range" min={min} max={max} step={step} value={camera[key]}
        onChange={e=>{pause();setCamera({...camera,[key]:e.target.valueAsNumber});}}/>
    </label>;
  }
  return <section id="replay" className="panel" data-readonly={readOnly}>
    <div className="frame-picker">
      <h3>{t('replay')}</h3>
      {[true,false].map(tall=><button key={String(tall)} type="button" aria-label={t(tall?'portrait':'landscape')}
        aria-pressed={vertical===tall} onClick={()=>orient(tall)}>
        <span aria-hidden="true"/>{tall?'9:16':'16:9'}
      </button>)}
    </div>
    <div className="modes">{modeButton('B',t('flatReplay'),true)}{modeButton('A',t('terrain'),true)}
      {!readOnly&&modeButton('C',t('overlayMode'),true)}</div>
    <div className="durations" role="group" aria-label={t('clipLength')}>
      {[15,30,60,0].filter(n=>n*1000<total).map(n=>
        <button key={n} aria-pressed={preset===n} onClick={()=>choose(n)}>{t('length'+n)}</button>)}
      <button aria-expanded={advanced} aria-controls="custom-cut" onClick={()=>expand(!advanced)}>
        <Icon name="settings"/>{t('customCut')}
      </button>
    </div>
    {!valid?<p role="alert">{t('invalidReplay')} · 0 – {total/1000} s</p>:!recipe?
      ready?<div role="alert"><p>{t('terrainMissing')} {ready.error}</p>
        {modeButton('B',t('flatReplay'),true)}
        <button type="button" className="button secondary" onClick={()=>retry(attempt+1)}>{t('retry')}</button></div>
      :<p role="status">{t('libraryLoading')}</p>
      :<>
        <div className="player" data-portrait={vertical}>
        <canvas width={recipe.width} height={recipe.height} ref={canvas} aria-label={t('replay')} className={mode==='C'?'alpha':''}/>
        <ReplayTimeline start={startMs} end={endMs} value={ms==='finished'?endMs:frame} clock={played}
          keyboardStep={5000*speed} pause={pause}
          seek={(position,dragging)=>{seek(position);setScrubbing(dragging);}} finish={()=>setScrubbing(false)}/>
        <div className="transport"><button type="button" className="button primary" onClick={()=>{
          if(playing){pause();return;}
          if(current>=endMs)seek(startMs);
          setPlaying(true);
        }}><Icon name={playing?'pause':'play'}/>{t(playing?'pauseReplay':'playReplay')}</button>
        <output>{advanced?(frame/1000).toFixed(2)+' s · '+t('clipLength')+' '+((endMs-startMs)/speed/1000).toFixed(2)+' s':
          played}</output></div></div>
      </>}
    <div id="custom-cut" hidden={!advanced}>
    {mode==='A'&&<div className="camera">{control('bearing',0,360,1)}{control('pitch',10,65,1)}{control('distance',100,1200,25)}</div>}
    <div className="timing">
      {([['inTime',start,setStart],['outTime',end,setEnd]] as const).map(([label,value,set])=>
        <label key={label}>{t(label)}<br/><input type="number" min={0} max={total/1000}
          step={.001} value={value} onChange={e=>{pause();setSpeed(speed);setPreset(-1);set(e.target.value);}}/></label>)}
      <label>{t('playSpeed')}<br/><select value={speed}
        onChange={e=>{pause();setPreset(-1);setSpeed(Number(e.target.value));}}>
        {Array.from(new Set([.25,.5,1,2,4,6,8,16,32,speed])).sort((a,b)=>a-b).map(v=><option key={v} value={v}>{Number(v.toFixed(2))}×</option>)}
      </select></label>
    </div>
    {!readOnly&&mode==='C'&&<LayerControls layers={layers} vertical={vertical} setLayers={vertical?setTall:setWide}/>}
    </div>
    {!readOnly&&(recipe?<ReplayExport advanced={advanced} key={mode} recipe={recipe} onStart={pause}/>:<ExportTrip trip={trip}/>)}
  </section>;
}
