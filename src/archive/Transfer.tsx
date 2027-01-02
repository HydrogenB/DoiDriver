import {csv} from '../obd/store';
import { Icon } from '../Icon';
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import type {TripSnapshot} from '../recorder/web';
import {t} from '../i18n';
import {seaLevel} from '../core/fixes';
import {openTrip,pack,tripFile,tripZip} from './format';
import {Capacitor} from '@capacitor/core';
import {canShare,share,saveDownload} from './share';
import {nameExport} from './export-name';

function message(e:unknown) {
  if (e instanceof Error && ['archiveVersion','archiveMissing','archiveCollision','archiveSpace','archiveInvalid'].includes(e.message)) return e.message;
  return 'archiveFailed';
}

export function SaveDownload({file}:{file:File}){
  const [status,setStatus]=useState('');
  const [saving,setSaving]=useState(false);
  useLayoutEffect(()=>{setStatus('');},[file]);
  if(Capacitor.getPlatform()!=='android')return null;
  return <>
    <button type="button" className="button secondary" disabled={saving} onClick={async()=>{
      setSaving(true);setStatus('');
      try{setStatus(t('downloadSaved')+await saveDownload(file));}
      catch{setStatus(t('archiveFailed'));}
      finally{setSaving(false);}
    }}><Icon name="download"/>{t(saving?'libraryLoading':'areaDownload')}</button>
    {status&&<small className="download-status" role="status">{status}</small>}
  </>;
}

export function ExportTrip({trip,media,includeMedia=false}:{trip:TripSnapshot;media?:File;includeMedia?:boolean}) {
  const mediaLabel=media?.type==='image/gif'?'GIF':media?.type==='image/png'?'PNG':t('video');
  const initialMode=media?(includeMedia?'both':'video'):'raw';
  const [mode,setMode]=useState(initialMode);
  const [ready,setReady]=useState<File>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const generation=useRef(0);
  useLayoutEffect(()=>{
    generation.current++;
    setReady(undefined);
    setMode(initialMode);
    setError('');
    setBusy(false);
    return ()=>{generation.current++;};
  },[trip,media,initialMode]);
  async function send() {
    const token=generation.current;
    setError('');
    setBusy(true);
    try {
      if (ready) await share(ready);
      else {
        const file=mode==='csv'&&trip.obd?nameExport(csv(trip.obd),'obd',trip.trip):mode==='zip' ? nameExport(await tripZip(trip),'trip',trip.trip) :
          mode==='both' && media ? nameExport(await pack([tripFile(trip),media]),'media-and-gps',trip.trip) :
          mode==='video' && media ? media : nameExport(tripFile(trip),'gps',trip.trip);
        if (token===generation.current) setReady(file);
      }
    } catch (e) {if (token===generation.current) setError(message(e));}
    finally {if (token===generation.current) setBusy(false);}
  }
  return <fieldset disabled={busy} className="transfer">
    <label>{t('export')} <select value={mode} onChange={e=>{setReady(undefined);setError('');setMode(e.target.value);}}>
      <option value="raw">{t('raw')}{trip.obd?.length?' + OBD':''} · JSON</option>
      {!!trip.obd?.length&&<option value="csv">OBD · CSV</option>}
      <option value="zip">{t('archiveEdit')}{trip.obd?.length?' + OBD':''}</option>
      {media && <option value="video">{mediaLabel} · {media.name}</option>}
      {media && <option value="both">{mediaLabel} + {t('raw')} · ZIP</option>}
    </select></label>
    {mode!=='video' && mode!=='csv' && <p>{t('archivePrivacy')}</p>}
    {ready && <p>{ready.name} · {ready.size.toLocaleString()} B</p>}
    {ready&&<SaveDownload file={ready}/>}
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
    <p className="timestamps">
      <time>{new Date(fixes[0].utcMs).toISOString()}</time>
      <time>{new Date(fixes[fixes.length-1].utcMs).toISOString()}</time>
    </p>
    {label}<canvas width="600" height="180" ref={canvas} aria-label={label}/>
  </section>;
}

export function Transfer({trip,save,children,visible,compact=false}:{compact?:boolean;visible:boolean;trip?:TripSnapshot;save:(snapshot:TripSnapshot)=>Promise<void>;
  children?:(active:TripSnapshot)=>ReactNode}) {
  const [preview,setPreview]=useState<TripSnapshot>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const root=useRef<HTMLFieldSetElement>(null);
  const version=useRef(0);
  function close() {
    version.current++;
    setPreview(undefined);
    setBusy(false);
    setError('');
  }
  useLayoutEffect(()=>{
    if(!visible)close();
  },[visible]);
  async function change(file?:File) {
    if (busy || root.current?.matches(':disabled')) return;
    const token=++version.current;
    setError('');
    setBusy(true);
    try {
      if (file) {
        const result=await openTrip(file);
        if (token===version.current) {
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
  return <fieldset ref={root} disabled={busy} className="import"
    onDragOver={e=>e.preventDefault()} onDrop={e=>{
      e.preventDefault();
      if (e.dataTransfer.files.length===1) void change(e.dataTransfer.files[0]);
      else setError('archiveInvalid');
    }}>
    <label className="dropzone">
      <Icon name="open"/>
      {t(compact?'tripImport':'archiveOpen')}
      {compact&&<small>.ZIP / .JSON</small>}
      <input id="archive-file" aria-label={t('archiveOpen')} type="file" accept=".zip,.json,application/json,application/zip"
        onChange={e=>{const f=e.target.files?.[0];e.target.value='';if (f) void change(f);}}/>
    </label>
    {busy && <p role="status">{t('libraryLoading')}</p>}
    {error && <p role="alert">{t(error)}</p>}
    {preview && <>
      <Preview data={preview}/>
      <div className="actions">
      <button type="button" className="button primary" onClick={()=>change()}>{t('archiveSave')}</button>
      <button type="button" className="button secondary" onClick={close}>{t('close')}</button></div>
    </>}
    {active && !!active.fixes.length && <>
      {children?.(active)??<ExportTrip trip={active}/>}
    </>}
  </fieldset>;
}
