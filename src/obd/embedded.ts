// Synchronous ELM exchange on Android's OBD thread. No WebView callbacks or timers.
import {initialize,scanPage,supportedKeys,command,decode,addRate,emptyFuel,type Key,type Reading} from './protocol';
declare function wire(cmd:string):string;

let available:Key[]=[];
let index=0,misses=0,nextAtf=0;
let speed:Reading|undefined,total=emptyFuel();
function begin(){
 index=misses=nextAtf=0;
 speed=undefined;
 total.last=undefined;
 initialize.forEach(cmd=>wire(cmd));
 const ids=new Set<number>();
 scanPage(ids,0,wire('0100'));
 if(ids.has(32))scanPage(ids,32,wire('0120'));
 if(ids.has(64))scanPage(ids,64,wire('0140'));
 available=supportedKeys(ids);
 return JSON.stringify(available);
}
function transmission(){
 if(!/^A?6$/i.test(wire('ATDPN').trim()))return null;
 const ok=(cmd:string)=>wire(cmd).trim().toUpperCase()==='OK';
 if(!ok('ATH1'))return null;
 try{
  if(!ok('ATSH7E1'))return null;
  return decode('atf',wire(command('atf')));
 }finally{
  const restored=ok('ATSH7DF');
  if(!ok('ATH0')||!restored)throw Error('unsupported');
 }
}
function poll(mazda:boolean){
 if(!mazda)nextAtf=0;
 const atf=mazda&&index===available.length&&Date.now()>=nextAtf;
 if(index===available.length)index=0;
 const key:Key=atf?'atf':available[index++];
 const value=atf?transmission():decode(key,wire(command(key)));
 const utcMs=Date.now();
 if(atf)nextAtf=utcMs+(value===null?15000:2000);
 else if(value!==null)misses=0;
 else if(++misses>=2*available.length)throw Error('noECU');
 if(key==='speed')speed=value==null?undefined:{utcMs,key,value};
 if(key==='fuelRate'){
  if(value==null)total.last=undefined;
  else total=addRate(total,{utcMs,key,value},speed);
 }
 return JSON.stringify({key,utcMs,value,fuel:key==='fuelRate'?total:undefined});
}
export function dispatch(op:string){
 return op==='begin'?begin():poll(op==='mazda');
}
