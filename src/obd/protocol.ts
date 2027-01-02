import {readTransmission} from './transmission';
type Decoder=(a:number,b:number)=>number;
const byte:Decoder=a=>a, pct:Decoder=a=>a*100/255,temp:Decoder=a=>a-40;
const word:Decoder=(a,b)=>a*256+b;
export const pids={
 rpm:[12,2,(a,b)=>word(a,b)/4,'rpm','รอบเครื่อง','Engine speed'],
 load:[4,1,pct,'%','โหลดเครื่อง','Load'],
 coolant:[5,1,temp,'°C','น้ำหล่อเย็น','Coolant'],
 speed:[13,1,byte,'km/h','ความเร็วรถ','Speed'],
 throttle:[17,1,pct,'%','ลิ้นปีกผีเสื้อ','Throttle'],
 fuelType:[81,1,byte,'','ชนิดเชื้อเพลิง','Fuel type'],
 fuelRate:[94,2,(a,b)=>word(a,b)/20,'L/h','ใช้น้ำมัน','Fuel rate'],
 fuel:[47,1,pct,'%','น้ำมันคงเหลือ','Fuel level'],
 voltage:[66,2,(a,b)=>word(a,b)/1000,'V','แรงดัน ECU','ECU voltage'],
 oil:[92,1,temp,'°C','น้ำมันเครื่อง','Engine oil'],
 atf:[0x1e1c,2,(a,b)=>((word(a,b)<<16)>>16)/16,'°C','น้ำมันเกียร์','Gearbox fluid'],
 intake:[15,1,temp,'°C','อากาศเข้า','Intake air'],
 maf:[16,2,(a,b)=>word(a,b)/100,'g/s','มวลอากาศ','MAF'],
 map:[11,1,byte,'kPa','แรงดันท่อร่วม','MAP'],
 ambient:[70,1,temp,'°C','อากาศนอก','Outside air'],
 baro:[51,1,byte,'kPa','ความกดอากาศ','Barometer'],
 runtime:[31,2,word,'s','เวลาเดินเครื่อง','Engine time'],
 advance:[14,1,a=>a/2-64,'°','ไฟจุดระเบิด','Ignition advance'],
 fuelPressure:[10,1,a=>a*3,'kPa','แรงดันน้ำมันเชื้อเพลิง','Fuel pressure'],
 catalyst:[60,2,(a,b)=>word(a,b)/10-40,'°C','แคตฯ B1S1','Catalyst B1S1'],
 shortTrim:[6,1,a=>a/1.28-100,'%','ชดเชยสั้น B1','Short trim B1'],
 longTrim:[7,1,a=>a/1.28-100,'%','ชดเชยยาว B1','Long trim B1']
} satisfies Record<string,[number,number,Decoder,string,string,string]>;
export type Key=keyof typeof pids;
export const keys=Object.keys(pids) as Key[];
export type Reading={utcMs:number,key:Key,value:number};
export type Send=(request:string)=>Promise<string>;
const hex=(n:number)=>n.toString(16).toUpperCase().padStart(2,'0');
export const command=(k:Key)=>k==='atf'?'221E1C':'01'+hex(pids[k][0]);

// Current live PIDs all fit in one frame. Validate the response boundary,
// PCI length and echoed service/PID before interpreting any data bytes.
function frames(reply:string,prefix:string,size:number){
 const frames:{source:string;data:string;pci:boolean}[]=[];
 const bytes=prefix.length/2+size;
 reply.toUpperCase().split(/[\r\n>]/).forEach(raw=>{
  let line=raw.replace(/[\s:]/g,'').replace(/^(?:SEARCHING\.{3}|BUSINIT\.{3}OK)/,'');
  if(!/^[A-F0-9]+$/.test(line))return;
  let source='';
  const can=/^(7E[89A-F]|18DAF1[0-9A-F]{2})/.exec(line);
  const legacy=/^(?:486B|416B|[89A-C][0-9A-F]F1)([0-9A-F]{2})/.exec(line);
  if(can){
   source=can[1];
   line=line.slice(source.length);
   // Some adapters print the CAN data length in addition to the PCI byte.
   if(line.length%2&&parseInt(line[0],16)===(line.length-1)/2)line=line.slice(1);
   if(line.startsWith('08')&&line.length===18)line=line.slice(2);
   if(line.length>16)return;
  }else if(legacy){
   source=legacy[1];
   line=line.slice(6);
   if(line.length!==bytes*2&&line.length!==bytes*2+2)return;
  }
  if(line.length%2)return;
  const pci=!legacy&&line.startsWith(hex(bytes));
  if(pci)line=line.slice(2);
  if(!line.startsWith(prefix)||line.length<bytes*2||line.length>16)return;
  frames.push({source,data:line.slice(prefix.length,bytes*2),pci});
 });
 return frames;
}
export type Sources=Partial<Record<Key,string>>;
export function decode(key:Key,reply:string,sources?:Sources){
 const [id,n,read]=pids[key];
 if(key==='atf'){
  // Only accept the addressed TCM, never a different ECU's copy of the DID.
  const matches=frames(reply,'621E1C',2).filter(f=>f.source==='7E9'&&f.pci);
  if(matches.length!==1)return null;
  const data=matches[0].data;
  const value=read(parseInt(data.slice(0,2),16),parseInt(data.slice(2),16));
  return value>=-40&&value<=215?value:null;
 }
 const replies=frames(reply,'41'+hex(id),n);
 const pinned=sources?.[key];
 // Keep a stable responder per signal across reversed reply order or a missing ECU.
 const source=pinned??replies.map(r=>r.source).filter(Boolean).sort()[0]??'';
 const matches=replies.filter(r=>r.source===source);
 if(!matches.length||matches.some(r=>r.data!==matches[0].data))return null;
 if(sources&&source)sources[key]=source;
 const data=matches[0].data;
 return Number(read(parseInt(data.slice(0,2),16),parseInt(data.slice(2),16)).toFixed(3));
}
export function readMazdaAtf(send:Send,headers=false){return readTransmission(send,headers,'mazda');}
// The async browser and synchronous Android service advance the same discovery
// sequence. Probe only read-only standard PIDs if a capability page is broken.
export function discovery(){
 const queue=['ATZ','ATE0','ATL0','ATH1','ATAT1','ATSP0','0100'];
 const ids=new Set<number>();
 let headers=true;
 const attempts:Record<string,number>={};
 const probes:Record<string,Key>={};
 function probe(from:number,to:number){
  keys.forEach(key=>{
   const id=pids[key][0];
   if(id>from&&id<=to&&!ids.has(id)){
    probes[command(key)]=key;
    queue.push(command(key));
   }
  });
 }
 function receive(cmd:string,reply:string){
  if(cmd==='ATH0')headers=false;
  if(cmd==='ATH1'&&reply.includes('?'))headers=false;
  if(!cmd.startsWith('01'))return;
  const probeKey=probes[cmd];
  if(probeKey){
   if(decode(probeKey,reply)!=null)ids.add(pids[probeKey][0]);
   return;
  }
  const base=parseInt(cmd.slice(2),16);
  const rows=frames(reply,'41'+hex(base),4);
  if(!rows.length){
   if(!attempts[cmd]){
    attempts[cmd]=1;
    if(base===0)queue.push('ATH0');
    queue.push(cmd);
   }else if(base===0){
    // Verify a responding ECU before spending time on a full direct scan.
    queue.push('010C','010D','0105');
    probes['010C']='rpm';probes['010D']='speed';probes['0105']='coolant';
    direct=true;
   }else probe(base,96);
   return;
  }
  rows.forEach(({data})=>{
   const bitmap=parseInt(data,16);
   for(let bit=0;bit<32;bit++)if(bitmap&(1<<(31-bit)))ids.add(base+bit+1);
  });
  if(base<64&&ids.has(base+32))queue.push('01'+hex(base+32));
 }
 let direct=false,checkedEmpty=false;
 function next(){
  if(!queue.length&&!checkedEmpty&&!direct&&!keys.some(k=>ids.has(pids[k][0]))){
   checkedEmpty=true;
   direct=true;
   probe(4,5);probe(11,13);
  }
  if(direct&&!queue.length&&ids.size){
   direct=false;
   probe(0,96);
  }
  return queue.shift();
 }
 function result(){
  const supported=keys.filter(k=>k!=='atf'&&ids.has(pids[k][0]));
  if(!supported.length)throw Error('noECU');
  return {supported,headers};
 }
 return {next,receive,result};
}
export async function detect(send:Send){
 const scan=discovery();
 for(let cmd=scan.next();cmd;cmd=scan.next())scan.receive(cmd,await send(cmd));
 return scan.result();
}
export async function discover(send:Send){
 return (await detect(send)).supported;
}

// Always sample speed before rate. With a large PID set, spread slower metrics
// across rounds. Repeatedly absent sensors cannot block the others forever.
export function pollPlan(supported:Key[]){
 const priority:Key[]=['rpm','load','coolant','speed','fuelRate','fuel','voltage','oil'];
 const active=supported.slice();
 const unlisted=priority.filter(k=>!active.includes(k));
 const additional=keys.filter(k=>k!=='atf'&&!priority.includes(k)&&!active.includes(k));
 const sources:Sources={};
 const failures:Partial<Record<Key,number>>={},retry:Partial<Record<Key,number>>={};
 const verify=priority.filter(k=>!active.includes(k)&&(k==='fuelRate'||k==='oil'));
 let round=0,misses=0,live=false,traced=false;
 function cycle(now:number,recording=false){
  const fast=priority.filter(k=>active.includes(k));
  if(active.includes('maf')&&!active.includes('fuelRate'))fast.splice(fast.indexOf('speed')+1,0,'maf');
  const slow=active.filter(k=>!fast.includes(k));
  const list=fast.concat(slow.filter((_,i)=>active.length<=12||i%2===round%2));
  round++;
  if(recording&&!traced&&active.includes('fuelType'))retry.fuelType=0;
  const due=list.filter(k=>(retry[k]??0)<=now);
  if(!due.length)due.push(active.find(k=>(retry[k]??0)<=now)??active[0]);
  // A few ECUs omit a working standard PID from the advertised bitmap.
  // Only try one missing dashboard PID per pass, once per connection.
  if(recording&&!traced){
   traced=true;
   verify.forEach(k=>{if(!active.includes(k)&&!unlisted.includes(k))unlisted.push(k);});
  }
  if(live&&round>2){
   if(unlisted.length)due.push(unlisted.shift()!);
   // Collect one extra standard dashboard PID per pass while tracing.
   else if(recording&&additional.length)due.push(additional.shift()!);
  }
  return due;
 }
 function read(key:Key,reply:string,now:number){
  const value=decode(key,reply,sources);
  if(value!=null){
   live=true;
   if(!active.includes(key))active.push(key);
   misses=0;failures[key]=0;retry[key]=key==='fuelType'?now+30000:0;
  }else if(active.includes(key)){
   const count=failures[key]=(failures[key]??0)+1;
   if(count>=2)retry[key]=now+Math.min(30000,1000*2**Math.min(5,count-2));
   if(++misses>=active.length*2)throw Error('noECU');
  }
  return value;
 }
 return {cycle,read,active};
}
export function at(rows:Reading[],utcMs:number){
 const values:Partial<Record<Key,number>>={};
 let lo=0,hi=rows.length;
 while(lo<hi){const m=(lo+hi)>>1;if(rows[m].utcMs<=utcMs)lo=m+1;else hi=m;}
 for(let i=lo-1;i>=0&&utcMs-rows[i].utcMs<=5000;i--)values[rows[i].key]??=rows[i].value;
 return values;
}
export type FuelTotal={source?:'direct'|'maf'|'baseline';distance?:FuelTotal;fuelType?:number;days?:Record<string,number>;litres:number|null,coverage:number,last?:Reading,previousKph?:number,pairedKm:number,pairedLitres:number};
export function emptyFuel():FuelTotal{return {litres:null,coverage:0,pairedKm:0,pairedLitres:0};}
export const fuelDay=(ms:number)=>Math.floor((ms+7*3600000)/86400000);
export function fuelDate(day:number){return new Date(day*86400000).toISOString().slice(0,10);}
// Gasoline model at lambda=1. Keep raw air flow and direct fuel readings distinct.
export const gasolineRate=(gramsPerSecond:number)=>gramsPerSecond*3600/(14.7*745);
export function fuelForDisplay(total:FuelTotal,gasoline:boolean,baseline=0):FuelTotal{
 const usable=total.source!=='maf'||total.fuelType===1||(!total.fuelType&&gasoline);
 if(usable&&total.litres!=null)return total;
 const distance=total.distance;
 if(baseline>0&&Number.isFinite(baseline)&&distance?.litres!=null){
  const days:Record<string,number>={};
  for(const day in distance.days)days[day]=distance.days[day]/baseline;
  return {...emptyFuel(),source:'baseline',litres:distance.litres/baseline,coverage:distance.coverage,days,last:distance.last};
 }
 return usable?total:emptyFuel();
}
export function addFuel(total:FuelTotal,r:Reading,speed?:Reading,start=-Infinity,end=Infinity):FuelTotal{
 // The same trapezoidal integration of km/h over hours yields km.
 if(r.key==='speed')return {...total,distance:addRate(total.distance??emptyFuel(),r,undefined,start,end)};
 if(r.key==='fuelType')return {...total,fuelType:r.value};
 if(r.key==='maf'){
  if(total.source==='direct')return total;
  return addRate({...total,source:'maf'},{key:'fuelRate',utcMs:r.utcMs,value:gasolineRate(r.value)},speed,start,end);
 }
 if(r.key!=='fuelRate')return total;
 // Never sum two estimates of the same interval. Direct rate wins for the trip.
 const raw=total.source==='maf'?{...emptyFuel(),fuelType:total.fuelType,distance:total.distance}:total;
 return addRate({...raw,source:'direct'},r,speed,start,end);
}
export function filteredLevel(rows:readonly Reading[]){
 const last=rows.at(-1);
 if(!last)return undefined;
 const recent=rows.filter(r=>last.utcMs-r.utcMs<=30000).map(r=>r.value).sort((a,b)=>a-b);
 const mid=recent.length>>1;
 return recent.length%2?recent[mid]:(recent[mid]+recent[mid-1])/2;
}
export function addRate(total:FuelTotal,row:Reading,speed?:Reading,start=-Infinity,end=Infinity):FuelTotal{
 const prev=total.last;
 if(!Number.isFinite(row.value)||row.value<0)return {...total,last:undefined};
 // Polling reads speed before fuel rate. Require a fresh speed from this cycle.
 const kph=speed?.key==='speed'&&speed.utcMs>(prev?.utcMs??-Infinity)&&speed.utcMs<=row.utcMs&&
   row.utcMs-speed.utcMs<5000&&speed.value>=0&&speed.value<=255?speed.value:undefined;
 const next={...total,last:row,previousKph:kph};
 if(!prev)return next;
 const dt=row.utcMs-prev.utcMs,a=Math.max(start,prev.utcMs),b=Math.min(end,row.utcMs);
 if(dt<=0||dt>(total.source==="maf"?8000:5000)||b<=a)return next;
 const integral=(from:number,to:number)=>(from+(to-from)*((a-prev.utcMs)+(b-prev.utcMs))/(2*dt))*(b-a)/3600000;
 const litres=integral(prev.value,row.value);
 const day=fuelDay(a),midnight=(day+1)*86400000-7*3600000;
 const before=b<=midnight?litres:(prev.value+(row.value-prev.value)*((a-prev.utcMs)+(midnight-prev.utcMs))/(2*dt))*(midnight-a)/3600000;
 next.days={...total.days};
 next.days[day]=(total.days?.[day]??0)+before;
 if(b>midnight)next.days[day+1]=(total.days?.[day+1]??0)+litres-before;
 next.coverage+=b-a;
 next.litres=(total.litres??0)+litres;
 if(kph!=null&&total.previousKph!=null){
  next.pairedKm+=integral(total.previousKph,kph);
  next.pairedLitres+=litres;
 }
 return next;
}
export function remainingLitres(percent:number|undefined,tank:number){
 return percent!=null&&percent>=0&&percent<=100&&tank>0&&Number.isFinite(tank)?tank*percent/100:null;
}
export function fuelStats(litres:number|null,percent:number|undefined,price:number,tank:number){
 return {
  cost:litres!==null&&price>0&&Number.isFinite(price)?litres*price:null,
  left:remainingLitres(percent,tank)
 };
}
export function economy(total:FuelTotal,level:number|undefined,price:number,tank:number,baseline:number){
 const {left}=fuelStats(total.litres,level,price,tank);
 const measured=total.pairedKm>=1&&total.pairedLitres>=.01;
 const kmPerLitre=measured?total.pairedKm/total.pairedLitres:
   Number.isFinite(baseline)&&baseline>0?baseline:null;
 const range=left===0?0:left!=null&&kmPerLitre!=null?Math.round(left*kmPerLitre):null;
 const perKm=kmPerLitre!=null&&Number.isFinite(price)&&price>0?price/kmPerLitre:null;
 return {left,kmPerLitre,perKm,range,measured};
}
export function insights(rows:Reading[],[start,end]:readonly [number,number]=[-Infinity,Infinity]){
 let total=emptyFuel(),speed:Reading|undefined;
 const levels:Reading[]=[];
 const peaks:Partial<Record<Key,Reading>>={};
 for(const r of rows){
  if(r.utcMs>=start&&r.utcMs<end){
   if(r.value>(peaks[r.key]?.value??-Infinity))peaks[r.key]=r;
   if(r.key==='fuel')levels.push(r);
  }
  if(r.key==='speed')speed=r;
  total=addFuel(total,r,speed,start,end);
 }
 return {peaks,level:filteredLevel(levels),...total};
}
