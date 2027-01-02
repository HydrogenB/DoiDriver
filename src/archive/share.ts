import {Capacitor} from '@capacitor/core';
import {plugin} from '../recorder/native';

export async function stageShare(file:File,send:(args:Record<string,unknown>)=>Promise<unknown>,destination:'shareOpen'|'shareSave'|'shareDownload'='shareOpen') {
  const token=crypto.randomUUID();
  try {
    await send({op:'shareStart',token,name:file.name,size:file.size});
    const chunk=192*1024;
    for (let i=0;i<file.size;i+=chunk) {
      const bytes=new Uint8Array(await file.slice(i,i+chunk).arrayBuffer());
      let binary='';
      for (let j=0;j<bytes.length;j+=8192) binary+=String.fromCharCode(...bytes.subarray(j,j+8192));
      await send({op:'shareChunk',token,data:btoa(binary)});
    }
    const result=await send({op:destination,token,type:file.type.split(';')[0]});
    if(destination==='shareDownload')return (result as {name:string}).name;
  } catch (error) {
    await send({op:'shareCancel',token}).catch(()=>{});
    throw error;
  }
}

export function canShare(file:File) {
  return Capacitor.isNativePlatform() || Boolean(typeof navigator.share==='function' && navigator.canShare?.({files:[file]}));
}

// Call directly in a click handler after preparation. Never retry a dismissed sheet.
export async function share(file:File) {
  if (Capacitor.isNativePlatform()) return stageShare(file,args=>plugin.execute(args));
  if (canShare(file)) {
    try {await navigator.share({files:[file]});}
    catch (error) {if (!(error instanceof DOMException && error.name==='AbortError')) throw error;}
    return;
  }
  download(file);
}

export async function saveDownload(file:File){
  return await stageShare(file,args=>plugin.execute(args),'shareDownload')??file.name;
}

export function saveMedia(file:File){
  if(Capacitor.isNativePlatform())return stageShare(file,args=>plugin.execute(args),'shareSave');
  download(file);
  return Promise.resolve();
}

function download(file:File){
  const link=document.createElement('a');
  link.download=file.name;
  link.href=URL.createObjectURL(file);
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
