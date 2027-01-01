import {useEffect,useMemo,useRef,useState,type PointerEvent} from 'react';
import {locale,t} from './i18n';
import {Icon} from './Icon';
import {canShare,saveMedia,share} from './archive/share';
import {ExportTrip} from './archive/Transfer';
import {nameExport} from './archive/export-name';
import {duration} from './media/timeline';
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
  const [use3D,setUse3D]=useState(true);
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
  const drag=useRef<{id:number;x:number;y:number;crop:Crop}|null>(null);
  const terrainRequest=useMemo(()=>({
    cut:{trip,startMs:range.start,endMs:range.end,speed:1,fps:30},camera
  }),[trip,range,camera]);
  const [prepared,setPrepared]=useState<{request:typeof terrainRequest;terrain:Terrain|null}>();
  const terrain=prepared?.request===terrainRequest?prepared.terrain:undefined;
  const scene=useMemo<StoryVideo>(()=>({
    ...terrainRequest,seconds,terrain:use3D?terrain??undefined:undefined
  }),[terrainRequest,seconds,terrain,use3D]);
  const validVideo=total>0&&range.start<range.end;
  const videoSummary=useMemo(()=>validVideo?storySummary(trip,scene):summary,[validVideo,trip,scene,summary]);
  const design=useMemo<StoryDesign>(()=>({title,language:locale,summary:mode==='video'?videoSummary:summary,logo}),
    [title,mode,videoSummary,summary,logo,locale]);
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
    if(mode!=='video'||!validVideo)return;
    const abort=new AbortController();
    prepareStoryTerrain(terrainRequest.cut,terrainRequest.camera,abort.signal)
      .then(value=>{if(!abort.signal.aborted)setPrepared({request:terrainRequest,terrain:value});})
      .catch(()=>{if(!abort.signal.aborted)setPrepared({request:terrainRequest,terrain:null});});
    return ()=>abort.abort();
  },[mode,terrainRequest,validVideo]);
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
    if(mode!=='image'||!image||locked||!event.isPrimary)return;
    if(event.type==='pointerdown'){
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current={id:event.pointerId,x:event.clientX,y:event.clientY,crop};
      return;
    }
    const start=drag.current;
    if(!start||start.id!==event.pointerId)return;
    if(event.type!=='pointermove'){drag.current=null;return;}
    const {width,height}=event.currentTarget.getBoundingClientRect();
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

  const checking=mode==='video'&&validVideo&&terrain===undefined&&use3D;
  const renderLabel=mode==='image'?t('storyMakeImage'):
    checking?t('storyCheckingTerrain'):
    [t('storyMakeVideo'),scene.terrain?'3D':'2D','·',seconds+t('storySeconds')].join(' ');
  return <section className="story-editor" aria-label={t('storyCreate')}>
    <fieldset disabled={locked} className="story-controls">
      <div className="trip-tabs" role="group" aria-label={t('export')}>
        <button type="button" aria-pressed={mode==='image'} onClick={()=>changeMode('image')}>{t('storyImage')}</button>
        <button type="button" aria-pressed={mode==='video'} onClick={()=>changeMode('video')}>{t('storyVideo')}</button>
      </div>
      <div className="story-preview">
        <canvas ref={canvas} width={360} height={640} role="img" aria-label={title} data-crop={mode==='image'&&!!image}
          onPointerDown={pointer} onPointerMove={pointer} onPointerUp={pointer} onLostPointerCapture={pointer}/>
      </div>
      {mode==='image'?<>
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
      </>:total<=0?<p role="status">{t('storyVideoUnavailable')}</p>:<>
        <div className="durations" role="group" aria-label={t('clipLength')}>
          {([15,30,60] as const).map(value=><button key={value} type="button" aria-pressed={seconds===value}
            onClick={()=>{if(seconds!==value){seek(0);invalidate();setSeconds(value);}}}>{value}{t('storySeconds')}</button>)}
          <button type="button" aria-expanded={advanced} onClick={()=>setAdvanced(!advanced)}>{t('customCut')}</button>
        </div>
        <div className="story-play">
          <button type="button" className="button secondary" disabled={!validVideo} onClick={()=>setPlaying(!playing)}
            aria-label={t(playing?'pauseReplay':'playReplay')}><Icon name={playing?'pause':'play'}/></button>
          <input type="range" min={0} max={1} step={.001} value={now} aria-label={t('storyScrub')}
            onChange={event=>seek(event.currentTarget.valueAsNumber)}/>
        </div>
        {terrain===null&&validVideo&&<p className="story-note" role="status">{t('story2DNotice')}</p>}
        {advanced&&<div className="story-adjust">
          {terrain&&<button type="button" className="button secondary" onClick={()=>{invalidate();setUse3D(!use3D);}}>
            {t(use3D?'storyUse2D':'storyUse3D')}
          </button>}
          <div className="story-sliders">
            {(['start','end'] as const).map(key=><label key={key}>{t(key==='start'?'inTime':'outTime')}
              <input type="number" min={0} max={total/1000} step={.001} value={range[key]/1000}
                onChange={event=>{const value=event.currentTarget.valueAsNumber;
                  if(Number.isFinite(value)){seek(0);invalidate();setRange({...range,[key]:Math.max(0,Math.min(total,value*1000))});}}}/>
            </label>)}
            {(['bearing','pitch','distance'] as const).map((key,i)=><label key={key}>{t('camera_'+key)} · {camera[key]}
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
          <button type="button" className="button primary" disabled={locked||checking||(mode==='video'&&!validVideo)}
            onClick={()=>void render(error==='storyOfferHD'?720:1080)}><Icon name="download"/>
            {error==='storyOfferHD'?t('storyExportHD'):renderLabel}</button>}
      {error&&<p role="alert">{t(error)}</p>}
    </div>
  </section>;
}
