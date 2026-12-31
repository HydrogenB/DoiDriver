import {GIFEncoder,quantize,applyPalette} from 'gifenc/dist/gifenc.esm.js';
import type {Frame} from './encode';
import type {Recipe} from './scene';

function invalid():never{throw Error('mediaDecode');}

// Each gifenc frame is full-screen. Later frames have their own local palette.
// Reopen the finished file one frame at a time using its logical screen header.
// This also works where ImageDecoder and its animated-image API are absent.
async function verify(file:File,ends:number[],{width,height}:Recipe,signal:AbortSignal){
  if(file.size!==ends.at(-1)!+1||new Uint8Array(await file.slice(-1).arrayBuffer())[0]!==0x3b)invalid();
  const header=new Uint8Array(await file.slice(0,13).arrayBuffer());
  const screen=file.slice(0,13+3*(2<<(header[10]&7)));
  const trailer=file.slice(-1);
  let start=0;
  for(const end of ends){
    signal.throwIfAborted();
    const frame=file.slice(start,end);
    // A complete image has a zero-length data sub-block at its boundary.
    if(new Uint8Array(await frame.slice(-1).arrayBuffer())[0]!==0)invalid();
    const single=new Blob(start?[screen,frame,trailer]:[frame,trailer],{type:file.type});
    const bitmap=await createImageBitmap(single).catch(invalid);
    try{
      if(bitmap.width!==width||bitmap.height!==height)invalid();
    }finally{bitmap.close();}
    start=end;
  }
}

export async function gif(frames:AsyncIterable<Frame>,r:Recipe,signal:AbortSignal,budget:number,count:number){
  const {width,height,fps}=r;
  const encoder=GIFEncoder({auto:false});
  const parts:Blob[]=[];
  const ends:number[]=[];
  let bytes=0;
  function append(){
    const data=encoder.bytesView();
    if(data.byteLength>budget-bytes)throw new DOMException('archiveSpace','QuotaExceededError');
    parts.push(new Blob([data]));
    bytes+=data.byteLength;
    encoder.reset();
  }
  // GIF stores centiseconds. Round cumulative time to avoid drift at 30 fps.
  const cs=(i:number)=>Math.round(100*i/fps);
  encoder.writeHeader();
  for await(const {rgba} of frames){
    signal.throwIfAborted();
    const i=ends.length;
    const palette=quantize(rgba,256);
    const indices=applyPalette(rgba,palette);
    encoder.writeFrame(indices,width,height,{first:i===0,repeat:0,delay:10*(cs(i+1)-cs(i)),palette});
    append();
    ends.push(bytes);
  }
  if(ends.length!==count)invalid();
  encoder.finish();
  append();
  const file=new File(parts,'DoiDriver.gif',{type:'image/gif'});
  await verify(file,ends,r,signal);
  return file;
}
