// Synchronous ELM exchange on Android's OBD thread. No WebView callbacks or timers.
import {discovery,pollPlan,command,decode,addRate,emptyFuel,type Key,type Reading} from './protocol';
declare function wire(cmd:string):string;

let queue:Key[]=[],plan:ReturnType<typeof pollPlan>;
let headers=false,nextAtf=0;
let speed:Reading|undefined,total=emptyFuel();
function begin(){
 nextAtf=0;
 speed=undefined;
 total.last=undefined;
 const scan=discovery();
 for(let cmd=scan.next();cmd;cmd=scan.next())scan.receive(cmd,wire(cmd));
 const result=scan.result();
 headers=result.headers;
 plan=pollPlan(result.supported);
 queue=plan.cycle(Date.now());
 return JSON.stringify(result.supported);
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
  if(!ok(headers?'ATH1':'ATH0')||!restored)throw Error('unsupported');
 }
}
function poll(mazda:boolean,recording:boolean){
 if(!mazda)nextAtf=0;
 const atf=mazda&&!queue.length&&Date.now()>=nextAtf;
 if(!queue.length)queue=plan.cycle(Date.now(),recording);
 const key:Key=atf?'atf':queue.shift()!;
 const count=plan.active.length;
 const value=atf?transmission():plan.read(key,wire(command(key)),Date.now());
 const utcMs=Date.now();
 if(atf)nextAtf=utcMs+(value===null?15000:2000);
 if(key==='speed')speed=value==null?undefined:{utcMs,key,value};
 if(key==='fuelRate'){
  if(value==null)total.last=undefined;
  else total=addRate(total,{utcMs,key,value},speed);
 }
 return JSON.stringify({key,utcMs,value,fuel:key==='fuelRate'?total:undefined,
  supported:plan.active.length!==count?plan.active:undefined});
}
export function dispatch(op:string){
 return op==='begin'?begin():poll(op.indexOf('mazda')===0,op.indexOf('-record')>=0);
}
