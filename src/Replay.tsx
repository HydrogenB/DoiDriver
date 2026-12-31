import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {locale,t} from './i18n';
import type {TripSnapshot} from './recorder/web';
import {duration,sample,frameCount,frameTime} from './media/timeline';
import {loadTerrain,type Camera,type Terrain} from './media/terrain';
import {ExportMedia,LayerControls,defaultLayers} from './Export';
import {ExportTrip} from './archive/Transfer';
import {paintScene,type ReplayRecipe,type Layers} from './media/scene';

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
  const [speed,setSpeed]=useState(1),[playing,setPlaying]=useState(false);
  // Completion holds the final frame. A manual seek to the out point remains exact.
  const [ms,seek]=useState<number|'finished'>(0);
  const [mode,setMode]=useState<ReplayRecipe['mode']>('B');
  const [layers,setLayers]=useState<Layers>(defaultLayers);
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
    {...cut,camera,mode,terrain,layers,language,width:960,height:540}:undefined,
    [valid,mode,terrain,cut,camera,layers,language]);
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
    if(recipe&&canvas.current)paintScene(canvas.current.getContext('2d')!,sample(trip,frame),recipe);
  },[frame,recipe,trip]);
  useEffect(()=>{
    if(!playing||!recipe)return;
    const initial=current>=endMs?startMs:current;
    const origin=performance.now();
    let id=0;
    function tick(now:number){
      if(!canvas.current?.getClientRects().length){setPlaying(false);return;}
      const next=initial+Math.max(0,now-origin)*speed;
      if(next>=endMs){seek('finished');setPlaying(false);return;}
      seek(next);
      id=requestAnimationFrame(tick);
    }
    id=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(id);
    // current is the playhead at the moment playback starts.
  },[playing,recipe]);
  if(!total)return <><p>{t('shortReplay')}</p>{!readOnly&&<ExportTrip trip={trip}/>}</>;
  const modeButton=(value:ReplayRecipe['mode'],label:string)=><button type="button" aria-current={mode===value}
    className={'button '+(mode===value?'primary':'secondary')} onClick={()=>{setPlaying(false);setMode(value);}}>{label}</button>;
  function control(key:keyof Camera,min:number,max:number,step:number){
    return <label>{t('camera_'+key)} · {camera[key]}{key==='distance'?' m':'°'}
      <input type="range" style={{margin:0,width:'100%',minHeight:36}} min={min} max={max} step={step} value={camera[key]}
        onChange={e=>{setPlaying(false);setCamera({...camera,[key]:e.target.valueAsNumber});}}/>
    </label>;
  }
  return <section id="replay" className="panel" data-readonly={readOnly}>
    <h3>{t('replay')}</h3>
    <div className="actions">{modeButton('B',t('flatReplay'))}{modeButton('A',t('terrain'))}
      {!readOnly&&modeButton('C',t('overlayMode'))}</div>
    {mode==='A'&&<>{control('bearing',0,360,1)}{control('pitch',10,65,1)}{control('distance',100,1200,25)}</>}
    <div style={{display:'flex',flexWrap:'wrap',gap:8,marginBlock:10}}>
      {([['inTime',start,setStart],['outTime',end,setEnd]] as const).map(([label,value,set])=>
        <label key={label}>{t(label)}<br/><input type="number" style={{width:'7em',minHeight:42}} min={0} max={total/1000}
          step={.001} value={value} onChange={e=>{setPlaying(false);set(e.target.value);}}/></label>)}
      <label>{t('playSpeed')}<br/><select style={{minHeight:42}} value={speed}
        onChange={e=>{setPlaying(false);setSpeed(Number(e.target.value));}}>
        {[.25,.5,1,2,4,6,8,16,32].map(v=><option key={v} value={v}>{v}×</option>)}
      </select></label>
    </div>
    {!valid?<p role="alert">{t('invalidReplay')} · 0 – {total/1000} s</p>:!recipe?
      ready?<div role="alert"><p>{t('terrainMissing')} {ready.error}</p>
        {modeButton('B',t('flatReplay'))}
        <button type="button" className="button secondary" onClick={()=>retry(attempt+1)}>{t('retry')}</button></div>
      :<p role="status">{t('libraryLoading')}</p>
      :<>
        <canvas width="960" height="540" ref={canvas} aria-label={t('replay')} style={{height:'auto',borderRadius:8,background:mode==='C'?'repeating-conic-gradient(#899 0 25%,#cdd 0 50%) 0 0 / 20px 20px':undefined}}/>
        <input type="range" aria-label={t('replay')} min={startMs} max={endMs} step={1} value={Math.round(frame)}
          style={{margin:0,width:'100%',minHeight:40}} onChange={e=>{setPlaying(false);seek(e.target.valueAsNumber);}}/>
        <button type="button" className="button primary" onClick={()=>{
          if(!playing&&current>=endMs)seek(startMs);
          setPlaying(!playing);
        }}>{t(playing?'pauseReplay':'playReplay')}</button>
        <output> {(frame/1000).toFixed(2)} s · {t('clipLength')} {((endMs-startMs)/speed/1000).toFixed(2)} s</output>
      </>}
    {!readOnly&&mode==='C'&&<LayerControls layers={layers} setLayers={setLayers}/>}
    {!readOnly&&(recipe?<ExportMedia key={mode} recipe={recipe} onStart={()=>setPlaying(false)}/>:<ExportTrip trip={trip}/>)}
  </section>;
}
