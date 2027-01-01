import {nameExport} from '../archive/export-name';
import {draw,paintScene,type Recipe} from './scene';
import {sample,frameCount,frameTime} from './timeline';
import {encode,type VideoSpec} from './encode';
import {probe} from './probe';
import {gif} from './gif';

async function png(r:Recipe){
  const canvas=document.createElement('canvas');
  canvas.width=r.width;
  canvas.height=r.height;
  try{
    paintScene(canvas.getContext('2d')!,null,r);
    const image=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!image)throw Error('mediaMemory');
    return new File([image],'DoiDriver.png',{type:'image/png'});
  }finally{canvas.width=0;}
}

export async function verifyVideo(file:File,r:Pick<Recipe,'width'|'height'|'fps'> & {mode:Recipe['mode']|'story'},count:number,signal:AbortSignal){
  const video=document.createElement('video');
  const url=URL.createObjectURL(file);
  video.muted=true;
  video.playsInline=true;
  const canvas=document.createElement('canvas');
  canvas.width=96;canvas.height=54;
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
  try{
    for(const index of new Set([0,Math.floor(count/2),count-1])){
      signal.throwIfAborted();
      await new Promise<void>((resolve,reject)=>{
        const fail=()=>finish(Error('mediaDecode'));
        const abort=()=>finish(signal.reason);
        const timeout=setTimeout(fail,15000);
        function finish(error?:unknown){
          clearTimeout(timeout);
          signal.removeEventListener('abort',abort);
          video.onerror=null;
          if(error)reject(error);
          else resolve();
        }
        signal.addEventListener('abort',abort,{once:true});
        video.onerror=fail;
        video.requestVideoFrameCallback(()=>finish());
        if(!index){video.src=url;video.load();}
        else video.currentTime=(index+.25)/r.fps;
      });
      if(video.videoWidth!==r.width||video.videoHeight!==r.height||
        !Number.isFinite(video.duration)||Math.abs(video.duration-count/r.fps)>.003)throw Error('mediaDecode');
      ctx.clearRect(0,0,96,54);
      ctx.drawImage(video,0,0,96,54);
      // The logo and the clear space to its right are reserved on every overlay.
      if((r.mode!=='story'&&ctx.getImageData(4,51,1,1).data[3]<245) ||
        (r.mode==='C'&&ctx.getImageData(50,51,1,1).data[3]>2))throw Error('mediaDecode');
    }
  }finally{
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function render(r:Recipe,signal:AbortSignal):Promise<File>{
  signal.throwIfAborted();
  const {width,height,fps,mode,format='video'}=r;
  if(![width,height,fps].every(Number.isInteger)||width<2||height<2||Math.max(width,height)>3840||Math.min(width,height)>2160||
    fps<1||fps>30)throw RangeError('mediaSettings');
  if(r.mode==='month'&&(!r.summary.month||!r.summary.tripCount))throw Error('noMonthTrips');
  if(r.mode==='A'&&!r.terrain)throw Error('terrainMissing');
  const count=r.mode==='month'?fps*5:frameCount(r);
  if(format==='gif'&&(r.mode==='month'||mode==='C'||count<2||count>fps*15))throw RangeError('gifLimit');
  if(format==='png'&&mode!=='month')throw RangeError('mediaSettings');

  const uhd=width*height>1920*1080;
  const storage=await navigator.storage?.estimate?.();
  const available=(storage?.quota??Infinity)-(storage?.usage??0);
  // GIF checks each encoded block against this budget before retaining it.
  const bytes=format==='video'?(uhd?32:10)*1e6/8*count/fps:format==='png'?width*height*4:1;
  if(available<bytes)
    throw new DOMException('archiveSpace','QuotaExceededError');
  // A successful control encode/decode at the exact size also exercises the
  // working buffers. deviceMemory alone cannot predict available memory.
  async function* frames(){
    for(let i=0;i<count;i++){
      if(i%2===0)await new Promise(resolve=>setTimeout(resolve,0));
      signal.throwIfAborted();
      const state=r.mode==='month'?null:sample(r.trip,frameTime(r,i));
      const frame=draw(state,r);
      frame.timestamp=Math.round(i*1e6/fps);
      yield frame;
    }
  }
  let file:File;
  if(format==='video'){
    const spec:VideoSpec=mode==='C'?{width,height,fps,kind:'C',alpha:true}:
      {width,height,fps,kind:mode==='month'?'B':mode,alpha:false};
    signal.throwIfAborted();
    const result=await probe(spec);
    signal.throwIfAborted();
    if(!result.supported){
      if(result.reason.includes('QuotaExceededError'))throw new DOMException('archiveSpace','QuotaExceededError');
      throw Error('mediaSettings');
    }
    file=await encode(frames(),spec,signal);
    await verifyVideo(file,r,count,signal);
  }else if(format==='gif'){
    file=await gif(frames(),r,signal,available,count);
  }else{
    file=await png(r);
    const bitmap=await createImageBitmap(file);
    try{
      if(bitmap.width!==width||bitmap.height!==height)throw Error('mediaDecode');
    }finally{bitmap.close();}
  }
  signal.throwIfAborted();
  if(mode==='month'){
    const month=r.summary.month;
    return nameExport(file,'summary-'+month,{startedUTC:Date.parse(month+'-01T00:00:00+07:00')});
  }
  const kind={A:'terrain',B:'route',C:'overlay'}[mode];
  return nameExport(file,kind+'-'+Math.round(count/fps)+'s-'+Math.min(width,height)+'p',r.trip.trip);
}
