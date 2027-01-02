import {Capacitor,registerPlugin} from '@capacitor/core';
import type {Device} from './link';
import type {Key,Reading,FuelTotal} from './protocol';

export type NativeStatus={
 status:'connecting'|'checking'|'connected'|'lost'|'noECU'|'unsupported'|'permission'|'error';
 token:string;stream:string;cursor:number;device:Device;supported:Key[];profile:string;
 retrying:boolean;storageError:boolean;fuel?:FuelTotal;rows:Array<Omit<Reading,'value'>&{value:number|null;profile?:string}>;
};
type Bridge={
 start(options:Device&{language:string;profile:string;recover:boolean}):Promise<void>;
 stop():Promise<void>;
 configure(options:{token:string;profile:string}):Promise<void>;
 status(options:{token?:string;after?:number}):Promise<NativeStatus|{status:'idle'}>;
 samples(options:{trip:string;after:number;fuel:boolean}):Promise<{rows:Reading[];cursor:number}>;
 trace(options:{trip:string;after:number}):Promise<{lines:string;cursor:number;count:number}>;
 clear(options:{trip:string}):Promise<void>;
};
export const nativeObd=Capacitor.getPlatform()==='android'&&Capacitor.isPluginAvailable('DoiObd')
 ?registerPlugin<Bridge>('DoiObd'):undefined;

export async function nativeSamples(trip:string,after=0,fuel=false){
 const rows:Reading[]=[];
 if(nativeObd)while(true){
  const page=await nativeObd.samples({trip,after,fuel});
  if(!page.rows.length)break;
  if(page.cursor<=after)throw Error('Invalid OBD cursor');
  rows.push(...page.rows);
  after=page.cursor;
  if(page.rows.length<512)break;
 }
 return {rows,cursor:after};
}
