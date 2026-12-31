import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import type {TripSnapshot} from '../recorder/web';
import {t} from '../i18n';
import {seaLevel} from '../core/fixes';
import {openTrip,pack,tripFile,tripZip} from './format';
import {canShare,share} from './share';

function message(e:unknown) {
  if (e instanceof Error && ['archiveVersion','archiveMissing','archiveCollision','archiveSpace','archiveInvalid'].includes(e.message)) return e.message;
  return 'archiveFailed';
}

export function ExportTrip({trip,video}:{trip:TripSnapshot;video?:File}) {
  const [mode,setMode]=useState(video?'video':'raw');
  const [ready,setReady]=useState<File>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const generation=useRef(0);
  useLayoutEffect(()=>{
    generation.current++;
    setReady(undefined);
    setMode(video?'video':'raw');
    setError('');
    setBusy(false);
  },[trip,video]);
  async function send() {
    const token=generation.current;
    setError('');
    setBusy(true);
    try {
      if (ready) await share(ready);
      else {
        const file=mode==='zip' ? await tripZip(trip) :
          mode==='both' && video ? await pack([tripFile(trip),video]) :
          mode==='video' && video ? video : tripFile(trip);
        if (token===generation.current) setReady(file);
      }
    } catch (e) {if (token===generation.current) setError(message(e));}
    finally {if (token===generation.current) setBusy(false);}
  }
  return <fieldset disabled={busy} style={{border:0,padding:0,minWidth:0}}>
    <label>{t('export')} <select style={{maxWidth:'100%'}} value={mode} onChange={e=>{setReady(undefined);setMode(e.target.value);}}>
      <option value="raw">{t('raw')} · trip.json</option>
      <option value="zip">{t('archiveEdit')}</option>
      {video && <option value="video">{t('video')} · {video.name}</option>}
      {video && <option value="both">{t('video')} + {t('raw')} · ZIP</option>}
    </select></label>
    {mode!=='video' && <p>{t('archivePrivacy')}</p>}
    {ready && <p>{ready.name} · {ready.size.toLocaleString()} B</p>}
    {ready && !canShare(ready) && <p>{t('archiveDownload')}</p>}
    <button type="button" className="button secondary" onClick={send}>
      {t(busy?'libraryLoading':!ready?'archivePrepare':canShare(ready)?'archiveShare':'areaDownload')}
    </button>
    {error && <p role="alert">{t(error)}</p>}
  </fieldset>;
}

function Preview({data}:{data:TripSnapshot}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const {fixes}=data;
  useEffect(()=>{
    const ctx=canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0,0,600,180);
    const heights=fixes.map(seaLevel);
    const series=heights.some(h=>h!==null)?heights:fixes.map(f=>f.accuracyM);
    const low=series.reduce<number>((v,h)=>Math.min(v,h??Infinity),Infinity);
    const high=series.reduce<number>((v,h)=>Math.max(v,h??-Infinity),-Infinity);
    ctx.fillStyle=ctx.strokeStyle='#007468';
    ctx.font='22px sans-serif';
    ctx.fillText(Math.round(high)+' m',0,20);
    ctx.fillText(Math.round(low)+' m',0,174);
    ctx.lineWidth=3;
    ctx.beginPath();
    series.forEach((h,i)=>{
      if (h===null) return;
      const x=98+495*i/Math.max(1,fixes.length-1), y=165-150*(h-low)/Math.max(1,high-low);
      if (series[i-1]==null || fixes[i-1].segmentId!==fixes[i].segmentId) {
        ctx.moveTo(x,y);
        ctx.fillRect(x-2,y-2,4,4);
      } else ctx.lineTo(x,y);
    });
    ctx.stroke();
  },[fixes]);
  const label=t(fixes.some(f=>seaLevel(f)!==null)?'elevation':'archiveAccuracy');
  return <section id="archive-preview">
    <strong>{t('archiveTemporary')} · {fixes.length} {t('archivePoints')}</strong>
    <p>{new Date(fixes[0].utcMs).toISOString()} – {new Date(fixes[fixes.length-1].utcMs).toISOString()}</p>
    {label}<canvas width="600" height="180" ref={canvas} aria-label={label} style={{width:'100%',display:'block',background:'#eff8f5'}}/>
  </section>;
}

export function Transfer({trip,save,children}:{trip?:TripSnapshot;save:(snapshot:TripSnapshot)=>Promise<void>;
  children?:(active:TripSnapshot)=>ReactNode}) {
  const [preview,setPreview]=useState<TripSnapshot>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [attachment,setAttachment]=useState<{trip:TripSnapshot;video:File}>();
  function attach(trip:TripSnapshot,file?:File) {
    if (!file) return setAttachment(undefined);
    const suffix=file.name.match(/\.[a-zA-Z0-9]{1,8}$/)?.[0]??'';
    const video=new File([file],'DoiDriver-video'+suffix,{type:file.type});
    setAttachment({trip,video});
  }
  const videoInput=useRef<HTMLInputElement>(null);
  const root=useRef<HTMLFieldSetElement>(null);
  const version=useRef(0);
  function close() {
    version.current++;
    if (videoInput.current) videoInput.current.value='';
    setPreview(undefined);
    setAttachment(undefined);
    setBusy(false);
    setError('');
  }
  useEffect(()=>{
    const dialog=root.current?.closest('dialog');
    dialog?.addEventListener('close',close);
    return ()=>dialog?.removeEventListener('close',close);
  },[]);
  async function change(file?:File) {
    if (busy || root.current?.matches(':disabled')) return;
    const token=++version.current;
    setError('');
    setBusy(true);
    try {
      if (file) {
        const result=await openTrip(file);
        if (token===version.current) {
          if (videoInput.current) videoInput.current.value='';
          setAttachment(undefined);
          setPreview(result);
        }
      } else if (preview) {
        await save(preview);
        if (token===version.current) close();
      }
    } catch (e) {if (token===version.current) setError(message(e));}
    finally {if (token===version.current) setBusy(false);}
  }
  const active=preview??trip;
  return <fieldset ref={root} disabled={busy} style={{minWidth:0,border:0,padding:0}}
    onDragOver={e=>e.preventDefault()} onDrop={e=>{
      e.preventDefault();
      if (e.dataTransfer.files.length===1) void change(e.dataTransfer.files[0]);
      else setError('archiveInvalid');
    }}>
    <label style={{display:'block',border:'1px dashed currentColor',padding:10,marginBlock:12}}>
      {t('archiveOpen')}
      <input id="archive-file" style={{maxWidth:'100%'}} type="file" accept=".zip,.json,application/json,application/zip"
        onChange={e=>{const f=e.target.files?.[0];e.target.value='';if (f) void change(f);}}/>
    </label>
    {busy && <p role="status">{t('libraryLoading')}</p>}
    {error && <p role="alert">{t(error)}</p>}
    {preview && <>
      <Preview data={preview}/>
      <button type="button" className="button primary" onClick={()=>change()}>{t('archiveSave')}</button>
      <button type="button" className="button secondary" onClick={close}>{t('close')}</button>
    </>}
    {active && !!active.fixes.length && <>
      {children?.(active)}
      <label style={{display:'block',marginBlock:10}}>{t('archiveAttach')}
        <input ref={videoInput} key={active.trip.id+String(!!preview)} style={{maxWidth:'100%'}} type="file" accept="video/*"
          onChange={e=>attach(active,e.target.files?.[0])}/>
      </label>
      <ExportTrip trip={active} video={attachment?.trip===active?attachment.video:undefined}/>
    </>}
  </fieldset>;
}
