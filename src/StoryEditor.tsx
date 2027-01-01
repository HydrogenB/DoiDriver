import {useEffect,useMemo,useRef,useState,type PointerEvent} from 'react';
import {locale,t} from './i18n';
import {TripName} from './history/TripName';
import {Icon} from './Icon';
import {canShare,saveMedia,share} from './archive/share';
import {ExportTrip} from './archive/Transfer';
import {nameExport} from './archive/export-name';
import {duration,sample} from './media/timeline';
import {paintStoryImage,paintStoryVideo,prepareStoryTerrain,renderStory,storyCamera,storySummary,
  type Crop,type StoryDesign,type StoryVideo} from './media/story';
import type {Terrain} from './media/terrain';
import type {Summary} from './history/stats';
import type {TripSnapshot} from './recorder/web';

const center:Crop={x:.5,y:.5,zoom:1};
type Props={trip:TripSnapshot;title:string;summary:Summary};
type Format='image'|'video';
type Progress={controller:AbortController;amount:number};

export function StoryEditor({trip,title,summary}:Props){
  const total=duration(trip);
  const [mode,setMode]=useState<Format>(total>0?'video':'image');
  const [seconds,setSeconds]=useState<StoryVideo['seconds']>(15);
  const [advanced,setAdvanced]=useState(false);
  const [performanceOverlay,setPerformance]=useState(false);
  const [music,setMusic]=useState(true);
  const audio=useRef<HTMLAudioElement>(null);
  const [look,setLook]=useState<StoryVideo['style']>();
  const [view,setView]=useState({yaw:0,tilt:0});
  const [movePhoto,setMovePhoto]=useState(false);
  const [color,setColor]=useState('#7dffce');
  const [bySpeed,setBySpeed]=useState(false);
  const th=locale==='th';
  const [camera,setCamera]=useState(storyCamera);
  const [range,setRange]=useState({start:0,end:total});
  const [image,setImage]=useState<ImageBitmap>();
  const [photoLoading,setPhotoLoading]=useState(false);
  const [crop,setCrop]=useState(center);
  const [logo,setLogo]=useState<HTMLImageElement|null>(null);
  const [now,setNow]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [job,setJob]=useState<Progress>();
  const [file,setFile]=useState<File>();
  const [error,setError]=useState('');
  const [saved,setSaved]=useState(false);
  const [delivering,setDelivering]=useState(false);
  const [fontReady,fontsLoaded]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null);
  const current=useRef(0);
  const controller=useRef<AbortController|null>(null);
  const photoGeneration=useRef(0);
  const drag=useRef<{id:number;x:number;y:number;crop:Crop;view:typeof view}|null>(null);
  const terrainRequest=useMemo(()=>({
    cut:{trip,startMs:mode==='image'?0:range.start,endMs:mode==='image'?total:range.end,speed:1,fps:30},camera
  }),[trip,range,camera,mode,total]);
  const [prepared,setPrepared]=useState<{request:typeof terrainRequest;terrain:Terrain|null}>();
  const terrain=prepared?.request===terrainRequest?prepared.terrain:undefined;
  const style=look??(mode==='video'&&terrain!==null?'terrain':'classic');
  const rotate=style==='ribbon'&&!(image&&movePhoto);
  const use3D=style==='terrain';
  const available=useMemo(()=>{
    if(!total)return {height:false,speed:false};
    const {cut}=terrainRequest;
    if(cut.startMs>=cut.endMs)return {height:false,speed:false};
    const start=sample(trip,cut.startMs),end=sample(trip,cut.endMs);
    const points=[start.point,...start.points.filter(p=>p.ms>cut.startMs&&p.ms<cut.endMs),end.point].filter(p=>p!==null);
    return {height:points.some((p,i)=>i>0&&p.altitude!=null&&points[i-1].altitude!=null&&points[i-1].segment===p.segment),
      speed:points.some(p=>p.kmh!=null)};
  },[terrainRequest,total,trip]);
  const scene=useMemo<StoryVideo>(()=>({
    ...terrainRequest,style,view,color,bySpeed:bySpeed&&available.speed,seconds,music,performanceOverlay,terrain:use3D?terrain??undefined:undefined
  }),[terrainRequest,seconds,terrain,use3D,music,performanceOverlay,style,view,color,bySpeed,available]);
  const validVideo=total>0&&range.start<range.end;
  const videoSummary=useMemo(()=>validVideo?storySummary(trip,scene):summary,[validVideo,trip,scene,summary]);
  const design=useMemo<StoryDesign>(()=>({title,language:locale,image,crop,still:mode==='image'&&total?scene:undefined,summary:mode==='video'?videoSummary:summary,logo}),
    [title,mode,videoSummary,summary,logo,locale,scene,image,crop,total]);
  const locked=!!job||delivering||photoLoading;

  useEffect(()=>{
    const localLogo=new Image();
    localLogo.onload=()=>setLogo(localLogo);
    localLogo.src='/brand-192.png';
    let live=true;
    void document.fonts.ready.then(()=>{if(live)fontsLoaded(true);});
    return ()=>{
      live=false;
      localLogo.onload=null;
      photoGeneration.current++;
      controller.current?.abort();
    };
  },[]);
  useEffect(()=>()=>image?.close(),[image]);
  useEffect(()=>{
    if(!use3D||!total||(mode==='video'&&!validVideo))return;
    const abort=new AbortController();
    prepareStoryTerrain(terrainRequest.cut,terrainRequest.camera,abort.signal)
      .then(value=>{if(!abort.signal.aborted)setPrepared({request:terrainRequest,terrain:value});})
      .catch(()=>{if(!abort.signal.aborted)setPrepared({request:terrainRequest,terrain:null});});
    return ()=>abort.abort();
  },[mode,terrainRequest,validVideo,use3D,total]);
  useEffect(()=>{
    const ctx=canvas.current?.getContext('2d');
    if(!ctx)return;
    if(mode==='image'||!validVideo)paintStoryImage(ctx,design,image,crop);
    else paintStoryVideo(ctx,design,scene,now,true);
  },[mode,validVideo,design,image,crop,scene,now,fontReady]);
  useEffect(()=>{
    if(!playing)return;
    const time=performance.now(),start=current.current>=1?0:current.current;
    let id=0;
    function tick(stamp:number){
      const position=Math.min(1,start+(stamp-time)/(seconds*1000));
      current.current=position;
      setNow(position);
      if(position>=1)setPlaying(false);
      else id=requestAnimationFrame(tick);
    }
    id=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(id);
  },[playing,seconds]);

  useEffect(()=>{
    const player=audio.current;
    if(!playing||!player||!music)return;
    player.currentTime=current.current>=1?0:current.current*seconds;
    void player.play().catch(()=>{});
    return ()=>player.pause();
  },[playing,mode,seconds,music]);
  function invalidate(){
    setFile(undefined);setError('');setSaved(false);
  }
  function seek(value:number){setPlaying(false);current.current=value;setNow(value);}
  function changeMode(format:Format){if(format===mode)return;seek(0);invalidate();setMode(format);}
  async function photo(file:File|undefined){
    if(!file)return;
    const request=++photoGeneration.current;
    setPhotoLoading(true);invalidate();
    try{
      const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
      if(request!==photoGeneration.current){bitmap.close();return;}
      setImage(bitmap);setCrop(center);invalidate();
    }catch{if(request===photoGeneration.current)setError('storyPhotoError');}
    finally{if(request===photoGeneration.current)setPhotoLoading(false);}
  }
  function pointer(event:PointerEvent<HTMLCanvasElement>){
    if(locked||!event.isPrimary)return;
    if(event.type==='pointerdown'&&(mode==='image'||!use3D)){
      const rect=event.currentTarget.getBoundingClientRect();
      const y=(event.clientY-rect.top)/rect.height;
      if(y>.105&&y<.18){
        event.preventDefault();
        event.currentTarget.closest('.story-controls')?.querySelector<HTMLButtonElement>('.story-title button')?.click();
        return;
      }
    }
    if(use3D||(!rotate&&!image))return;
    if(event.type==='pointerdown'){
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current={id:event.pointerId,x:event.clientX,y:event.clientY,crop,view};
      return;
    }
    const start=drag.current;
    if(!start||start.id!==event.pointerId)return;
    if(event.type!=='pointermove'){drag.current=null;return;}
    const {width,height}=event.currentTarget.getBoundingClientRect();
    if(rotate){
      invalidate();
      setView({yaw:(start.view.yaw+(event.clientX-start.x)*280/width)%360,
        tilt:Math.max(-30,Math.min(70,start.view.tilt+(start.y-event.clientY)*100/height))});
      return;
    }
    if(!image)return;
    const scale=Math.max(width/image.width,height/image.height)*crop.zoom;
    const overflowX=image.width*scale-width,overflowY=image.height*scale-height;
    const clamp=(value:number)=>Math.max(0,Math.min(1,value));
    invalidate();
    setCrop({...crop,
      x:overflowX>1?clamp(start.crop.x-(event.clientX-start.x)/overflowX):crop.x,
      y:overflowY>1?clamp(start.crop.y-(event.clientY-start.y)/overflowY):crop.y});
  }
  async function render(resolution:1080|720=1080){
    if(controller.current||locked)return;
    const abort=new AbortController();
    controller.current=abort;
    setPlaying(false);invalidate();
    setJob({controller:abort,amount:0});
    try{
      const result=await renderStory(design,mode==='video'?scene:undefined,image,crop,abort.signal,
        amount=>{if(!abort.signal.aborted)setJob({controller:abort,amount});},resolution);
      if(!abort.signal.aborted)setFile(nameExport(result,mode==='video'?'story-'+seconds+'s':'story-photo',trip.trip));
    }catch(e){
      if(!abort.signal.aborted)setError(e instanceof Error&&['mediaSettings','archiveSpace','mediaMemory','mediaDecode','storyOfferHD'].includes(e.message)
        ? e.message:'archiveFailed');
    }finally{
      if(controller.current===abort){controller.current=null;setJob(undefined);}
    }
  }
  async function send(save:boolean){
    if(!file||locked)return;
    setDelivering(true);setError('');
    try{if(save){await saveMedia(file);setSaved(true);}else await share(file);}
    catch(e){
      const message=e instanceof Error?e.message:'';
      if(message!=='saveCancelled')setError(message==='mediaPermission'?'storySavePermission':'archiveFailed');
    }finally{setDelivering(false);}
  }

  const checking=use3D&&terrain===undefined;
  const blocked=(use3D&&!terrain)||(style==='ribbon'&&!available.height);
  const renderLabel=mode==='image'?t('storyMakeImage'):
    checking?t('storyCheckingTerrain'):
    [t('storyMakeVideo'),scene.terrain?'3D':style==='ribbon'?'3D Ribbon':'2D','·',seconds+t('storySeconds')].join(' ');
  return <section className="story-editor" aria-label={t('storyCreate')}>
    <fieldset disabled={locked} className="story-controls">
      <div className="trip-tabs" role="group" aria-label={t('export')}>
        <button type="button" aria-pressed={mode==='image'} onClick={()=>changeMode('image')}>{t('storyImage')}</button>
        <button type="button" aria-pressed={mode==='video'} onClick={()=>changeMode('video')}>{t('storyVideo')}</button>
      </div>
      {total>0&&<><div className="trip-tabs story-looks">
        {(['classic','ribbon','terrain'] as const).map((id,i)=><button type="button" key={id}
          aria-pressed={style===id} onClick={()=>{invalidate();seek(mode==='video' ? .55 : 0);setMovePhoto(false);setLook(id);}}>
          {['Classic','3D Ribbon','3D Terrain'][i]}</button>)}
      </div>
      <div className="story-ink">
       <label>{scene.bySpeed&&style==='ribbon'?(th?'สีความสูง':'Ribbon colour'):(th?'สีเส้น':'Line colour')} <input type="color" disabled={scene.bySpeed&&style!=='ribbon'} value={color}
        onChange={e=>{invalidate();setColor(e.target.value);}}/></label>
       {available.speed&&<label className="story-music"><input type="checkbox" checked={bySpeed}
        onChange={e=>{invalidate();setBySpeed(e.target.checked);}}/>{th?'ไล่สีตามความเร็ว':'Colour by speed'}</label>}
      </div>
      {blocked&&<p role="status">{checking?t('storyCheckingTerrain'):use3D?
        (th?'ไม่มีข้อมูลภูมิประเทศ ลองเลือก Classic หรือ 3D Ribbon':'Terrain unavailable. Choose Classic or 3D Ribbon.'):
        (th?'ช่วงนี้ไม่มีข้อมูลความสูง GPS ต่อเนื่อง':'No continuous GPS elevations in this range.')}</p>}</>}
      <div className="story-title"><TripName id={trip.trip.id} fallback={title} disabled={locked}
        onEdit={()=>{setPlaying(false);invalidate();}}/></div>
      <div className="story-preview">
        <canvas ref={canvas} width={360} height={640} role="img" aria-label={title} data-crop={rotate||(!use3D&&!!image)}
          onPointerDown={pointer} onPointerMove={pointer} onPointerCancel={pointer} onPointerUp={pointer} onLostPointerCapture={pointer}/>
      </div>
      {style==='ribbon'&&<div className="ribbon-tools">
        <span>{rotate?(th?'ลากเพื่อหมุนและปรับมุม':'Drag to rotate and tilt'):(th?'ลากเพื่อจัดรูป':'Drag to move photo')}</span>
        {image&&<button type="button" onClick={()=>setMovePhoto(!movePhoto)}>
          {rotate?(th?'จัดรูป':'Move photo'):(th?'หมุนเส้น':'Rotate route')}</button>}
        <button type="button" onClick={()=>{invalidate();setView({yaw:0,tilt:0});setMovePhoto(false);}}>{th?'คืนมุมเดิม':'Reset view'}</button>
      </div>}
      {!use3D&&<>
        <div className="actions story-photo">
          <label className="button secondary">{t('storyPhoto')}<input type="file" accept="image/*"
            aria-label={t('storyPhoto')} onChange={event=>{void photo(event.currentTarget.files?.[0]);event.currentTarget.value='';}}/></label>
          {image&&<button type="button" className="button secondary" onClick={()=>{photoGeneration.current++;setImage(undefined);invalidate();}}>{t('storyGradient')}</button>}
        </div>
        {image&&<div className="story-sliders">
          <label>{t('storyZoom')}
            <input type="range" min={1} max={3} step={.01} value={crop.zoom}
              onChange={event=>{invalidate();setCrop({...crop,zoom:event.currentTarget.valueAsNumber});}}/></label>
          <details><summary>{t('storyMove')}</summary>
            {(['x','y'] as const).map(key=><label key={key}>{t(key==='x'?'storyCropX':'storyCropY')}
              <input type="range" min={0} max={1} step={.01} value={crop[key]}
                onChange={event=>{invalidate();setCrop({...crop,[key]:event.currentTarget.valueAsNumber});}}/></label>)}
          </details>
        </div>}
      </>}
      {mode==='image'?null:total<=0?<p role="status">{t('storyVideoUnavailable')}</p>:<>
        <div className="durations" role="group" aria-label={t('clipLength')}>
          {([15,30,45,60] as const).map(value=><button key={value} type="button" aria-pressed={seconds===value}
            onClick={()=>{if(seconds!==value){seek(0);invalidate();setSeconds(value);}}}>{value}{t('storySeconds')}</button>)}
          <button type="button" aria-expanded={advanced} onClick={()=>setAdvanced(!advanced)}>{t('customCut')}</button>
        </div>
        {!!trip.obd?.length&&<label className="story-music"><input type="checkbox" checked={performanceOverlay} onChange={e=>{invalidate();setPerformance(e.target.checked);}}/>{locale==='th'?'แสดงข้อมูลรถ':'Performance overlay'} · OBD</label>}
        {seconds===45&&<label className="story-music">
          <input type="checkbox" checked={music} onChange={event=>{invalidate();setMusic(event.currentTarget.checked);}}/>
          {t('storyMusic')}
          <audio ref={audio} preload="none" src="/doi-journey.m4a"/>
        </label>}
        <div className="story-play">
          <button type="button" className="button secondary" disabled={!validVideo} onClick={()=>setPlaying(!playing)}
            aria-label={t(playing?'pauseReplay':'playReplay')}><Icon name={playing?'pause':'play'}/></button>
          <input type="range" min={0} max={1} step={.001} value={now} aria-label={t('storyScrub')}
            onChange={event=>seek(event.currentTarget.valueAsNumber)}/>
        </div>
        {!look&&terrain===null&&validVideo&&<p className="story-note" role="status">{t('story2DNotice')}</p>}
        {advanced&&<div className="story-adjust">
          <div className="story-sliders">
            {(['start','end'] as const).map(key=><label key={key}>{t(key==='start'?'inTime':'outTime')}
              <input type="number" min={0} max={total/1000} step={.001} value={range[key]/1000}
                onChange={event=>{const value=event.currentTarget.valueAsNumber;
                  if(Number.isFinite(value)){seek(0);invalidate();setRange({...range,[key]:Math.max(0,Math.min(total,value*1000))});}}}/>
            </label>)}
            {use3D&&(['bearing','pitch','distance'] as const).map((key,i)=><label key={key}>{t('camera_'+key)} · {camera[key]}
              <input type="range" min={[0,10,300][i]} max={[360,65,760][i]} value={camera[key]}
                onChange={event=>{seek(0);invalidate();setCamera({...camera,[key]:event.currentTarget.valueAsNumber});}}/></label>)}
          </div>
        </div>}
        {!validVideo&&<p role="alert">{t('invalidReplay')}</p>}
      </>}
    </fieldset>
    {file&&!!trip.fixes.length&&<details className="trip-data">
      <summary>{t('storyZipWithGps')}</summary>
      <small className="story-file-name">{file.name}</small>
      <ExportTrip trip={trip} media={file} includeMedia/>
    </details>}
    <div className="story-actions">
      {job?<><label>{t('storyRendering')} · {Math.floor(job.amount*100)}% <progress max={1} value={job.amount}/></label>
        <button type="button" className="button secondary" onClick={()=>job.controller.abort()}>{t('storyCancel')}</button></>:
        file?<><p role="status">{t(saved?'storySaved':'storyResult')} · {file.type==='video/mp4'?'MP4':'PNG'}</p>

          <div className="actions">
            {canShare(file)&&<button type="button" className="button primary" disabled={delivering} onClick={()=>void send(false)}>{t('storyShare')}</button>}
            <button type="button" className={canShare(file)?'button secondary':'button primary'} disabled={delivering} onClick={()=>void send(true)}>{t('storySave')}</button>
          </div>{saved&&<small>{t('storyOpenInstagram')}</small>}</>:
          <button type="button" className="button primary" disabled={locked||blocked||(mode==='video'&&!validVideo)}
            onClick={()=>void render(error==='storyOfferHD'?720:1080)}><Icon name="download"/>
            {error==='storyOfferHD'?t('storyExportHD'):renderLabel}</button>}
      {error&&<p role="alert">{t(error)}</p>}
    </div>
  </section>;
}
