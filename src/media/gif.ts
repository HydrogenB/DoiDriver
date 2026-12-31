import {GIFEncoder,quantize,applyPalette} from 'gifenc/dist/gifenc.esm.js';
import type {Frame} from './encode';
import type {Recipe} from './scene';

export async function gif(frames:AsyncIterable<Frame>,{width,height,fps}:Recipe,signal:AbortSignal){
  const encoder=GIFEncoder({auto:false});
  const parts:Blob[]=[];
  // GIF stores centiseconds. Round cumulative time to avoid drift at 30 fps.
  const cs=(i:number)=>Math.round(100*i/fps);
  let i=0;
  encoder.writeHeader();
  for await(const {rgba} of frames){
    signal.throwIfAborted();
    const palette=quantize(rgba,256);
    const indices=applyPalette(rgba,palette);
    encoder.writeFrame(indices,width,height,{first:i===0,repeat:0,delay:10*(cs(i+1)-cs(i)),palette});
    parts.push(new Blob([encoder.bytesView()]));
    encoder.reset();
    i++;
  }
  encoder.finish();
  return new File([...parts,encoder.bytesView()],'DoiDriver.gif',{type:'image/gif'});
}
