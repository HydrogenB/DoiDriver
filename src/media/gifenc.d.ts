declare module 'gifenc/dist/gifenc.esm.js' {
  type Palette=number[][];
  export function quantize(data:Uint8Array|Uint8ClampedArray,colors:number):Palette;
  export function applyPalette(data:Uint8Array|Uint8ClampedArray,palette:Palette):Uint8Array;
  export function GIFEncoder(options:{auto:false}):{
    writeHeader():void;
    writeFrame(data:Uint8Array,width:number,height:number,options:{first:boolean;repeat:number;delay:number;palette:Palette}):void;
    finish():void;
    bytesView():Uint8Array<ArrayBuffer>;
    reset():void;
  };
}
