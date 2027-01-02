import { Icon } from './Icon';
import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {ExportTrip,SaveDownload} from './archive/Transfer';
import {share,canShare} from './archive/share';
import {t} from './i18n';
import {render} from './media/export';
import {paintScene,type Layers,type Recipe} from './media/scene';
import {frameCount} from './media/timeline';

export const defaultLayers={speed:{x:.02,y:.04},altitude:{x:.24,y:.04},grade:{x:.46,y:.04},map:{x:.69,y:.04}};
export const verticalLayers={speed:{x:.03,y:.04},altitude:{x:.35,y:.04},grade:{x:.67,y:.04},map:{x:.03,y:.17}};
export function LayerControls({layers,setLayers,vertical=false}:{vertical?:boolean;layers:Layers;setLayers:(value:Layers)=>void}){
  return <div className="layers">
    {(['speed','altitude','grade','map'] as const).map(key=>{
      const pos=layers[key];
      const label=t(key==='map'?'mapInset':key);
      return <div key={key}>
        <label><input type="checkbox" checked={!!pos}
          onChange={()=>setLayers({...layers,[key]:pos?undefined:(vertical?verticalLayers:defaultLayers)[key]})}/> {label}</label>
        {pos&&<div className="axes">
          {(['x','y'] as const).map(axis=><label key={axis}>
            {axis.toUpperCase()}
            <input type="range" aria-label={label+' '+axis} min={0}
              max={vertical?(axis==='x'?(key==='map'?48:69):(key==='map'?72:83)):axis==='x'?(key==='map'?71:79):(key==='map'?52:73)} step={1}
              value={Math.round(pos[axis]*100)}
              onChange={e=>setLayers({...layers,[key]:{...pos,[axis]:e.target.valueAsNumber/100}})}/>
          </label>)}
        </div>}
      </div>;
    })}
  </div>;
}

function message(e:unknown){
  if(e instanceof DOMException&&e.name==='QuotaExceededError')return 'archiveSpace';
  if(e instanceof Error&&['mediaMemory','mediaSettings','mediaDecode','terrainMissing','gifLimit'].includes(e.message))return e.message;
  return 'mediaFailed';
}

export function ExportMedia({recipe,onStart,advanced=true}:{recipe:Recipe;advanced?:boolean;onStart?:()=>void}){
  const [format,setFormat]=useState<Recipe['format']>(recipe.mode==='month'?'png':'video');
  const [width,setWidth]=useState(1920);
  const vertical=recipe.height>recipe.width;
  const job=useMemo(()=>({...recipe,format,width:vertical?width*9/16:width,height:vertical?width:width*9/16}),[recipe,width,format,vertical]);
  const preview=useRef<HTMLCanvasElement>(null);
  const [file,setFile]=useState<File>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const active=useRef<AbortController|null>(null);
  const invalid=format==='gif'&&job.mode!=='month'&&(frameCount(job)<2||frameCount(job)>15*job.fps);
  useLayoutEffect(()=>{
    if(preview.current)paintScene(preview.current.getContext('2d')!,null,recipe);
    setBusy(false);
    setFile(undefined);
    setError('');
    return ()=>{active.current?.abort();active.current=null;};
  },[job,recipe]);

  async function create(){
    if(active.current)return;
    onStart?.();
    setBusy(true);
    setFile(undefined);
    setError('');
    const ctrl=active.current=new AbortController();
    try{
      const result=await render(job,ctrl.signal);
      if(!ctrl.signal.aborted)setFile(result);
    }catch(e){if(!ctrl.signal.aborted)setError(message(e));}
    finally{
      if(active.current===ctrl){active.current=null;setBusy(false);}
    }
  }
  return <div className="export-media">
    {job.mode==='month'&&<canvas ref={preview} width={960} height={540}/>}
    <div className="formats" hidden={!advanced&&!invalid}>
      <label>{t('mediaSize')}<br/>
        <select disabled={busy} value={width} onChange={e=>setWidth(Number(e.target.value))}>
          <option value={1920}>1080p · {vertical?'1080×1920':'1920×1080'}</option>
          <option value={3840}>4K · {vertical?'2160×3840':'3840×2160'}</option>
        </select>
      </label>
      <label>{t('mediaFormat')}<br/>
        <select disabled={busy} value={format} onChange={e=>setFormat(e.target.value as Recipe['format'])}>
          <option value="video">{recipe.mode==='C'?'WebM α':recipe.mode==='month'?'MP4 · 5 s':'MP4'}</option>
          {recipe.mode==='month'?<option value="png">PNG</option>:recipe.mode!=='C'&&<option value="gif">GIF</option>}
        </select>
      </label>
    </div>
    {invalid&&<p role="alert">{t('gifLimit')}</p>}
    {busy?<><p role="status">{t('mediaBusy')}</p>
      <button type="button" className="button secondary" onClick={()=>active.current?.abort()}>{t('mediaCancel')}</button></>:
      <button type="button" className="button primary" aria-label={t('mediaCreate')} disabled={invalid} onClick={create} ><Icon name="download"/>{t('mediaCreate')}{!advanced&&<small>{format==='gif'?'GIF':recipe.mode==='C'?'WebM':'MP4'} · {width===3840?'4K':'1080p'}</small>}</button>}
    {error&&<p role="alert">{t(error)}</p>}
    {recipe.mode!=='month'&&advanced?<ExportTrip trip={recipe.trip} media={file}/>:file&&<>
      <SaveDownload file={file}/>
      <p>{file.name} · {file.size.toLocaleString()} B</p>
      <button type="button" className="button secondary" onClick={()=>share(file).catch(()=>setError('archiveFailed'))}>
        {t(canShare(file)?'archiveShare':'areaDownload')}
      </button>
    </>}
  </div>;
}
