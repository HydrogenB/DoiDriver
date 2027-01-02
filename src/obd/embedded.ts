// Synchronous ELM exchange on Android's OBD thread. No WebView callbacks or timers.
import {requestFor,temperature,restore,canRead} from './transmission';
import {discovery,pollPlan,command,addFuel,emptyFuel,type Key,type Reading} from './protocol';
declare function wire(cmd:string):string;

let queue:Key[]=[],plan:ReturnType<typeof pollPlan>;
let headers=false,nextAtf=0,nextOil=0,hasOil=false;
let speed:Reading|undefined,total=emptyFuel();
function begin(){
 nextAtf=0;nextOil=0;hasOil=false;
 speed=undefined;
 total.last=undefined;
 if(total.distance)total.distance.last=undefined;
 const scan=discovery();
 for(let cmd=scan.next();cmd;cmd=scan.next())scan.receive(cmd,wire(cmd));
 const result=scan.result();
 headers=result.headers;
 plan=pollPlan(result.supported);
 queue=plan.cycle(Date.now());
 return JSON.stringify(result.supported);
}
function transmission(id:string){
 const p=requestFor(id);
 if(!p||!canRead(p,wire('ATDPN')))return null;
 const ok=(cmd:string)=>wire(cmd).trim().toUpperCase()==='OK';
 if(!ok('ATH1'))return null;
 try{
  if(!ok('ATSH'+p.tx))return null;
  return temperature(p,wire('22'+p.did));
 }finally{
  const restored=ok(restore(p));
  if(!ok(headers?'ATH1':'ATH0')||!restored)throw Error('unsupported');
 }
}
let previous='';
function poll(profile:string,recording:boolean){
 if(previous!==profile){nextAtf=0;nextOil=0;hasOil=false;}
 previous=profile;
 const oilDue=profile==='mazda'&&!plan.active.includes('oil')&&!queue.length&&Date.now()>=nextOil;
 const atf=!!profile&&!queue.length&&Date.now()>=nextAtf&&(!oilDue||nextAtf<=nextOil);
 const oil=oilDue&&!atf;
 if(!queue.length)queue=plan.cycle(Date.now(),recording);
 const key:Key=atf?'atf':oil?'oil':queue.shift()!;
 const count=plan.active.length;
 const value=oil?transmission('mazdaOil'):atf?transmission(profile):plan.read(key,wire(command(key)),Date.now());
 const utcMs=Date.now();
 if(atf)nextAtf=utcMs+(value===null?15000:3000);
 if(oil){nextOil=utcMs+(value===null?30000:3000);if(value!=null)hasOil=true;}
 if(key==='speed')speed=value==null?undefined:{utcMs,key,value};
 const fuel=key==='speed'||key==='fuelRate'||key==='maf'||key==='fuelType';
 if(fuel&&value!=null)total=addFuel(total,{utcMs,key,value},speed);
 else if(value==null&&(key==='fuelRate'||(key==='maf'&&total.source==='maf')))total.last=undefined;
 return JSON.stringify({key,utcMs,value,fuel:fuel?total:undefined,
  oem:oil||atf,supported:hasOil&&!plan.active.includes('oil')?plan.active.concat('oil'):
    plan.active.length!==count||!profile?plan.active:undefined});
}
export function dispatch(op:string){
 return op==='begin'?begin():poll(op.split('-')[0]==='poll'?'':op.split('-')[0],op.indexOf('-record')>=0);
}
