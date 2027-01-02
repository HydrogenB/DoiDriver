type Decoder=(a:number,b:number)=>number;
const byte:Decoder=a=>a, pct:Decoder=a=>a*100/255,temp:Decoder=a=>a-40;
const word:Decoder=(a,b)=>a*256+b;
export const pids={
 rpm:[12,2,(a,b)=>word(a,b)/4,'rpm','รอบเครื่อง','Engine speed'],
 load:[4,1,pct,'%','โหลดเครื่อง','Load'],
 coolant:[5,1,temp,'°C','น้ำหล่อเย็น','Coolant'],
 speed:[13,1,byte,'km/h','ความเร็วรถ','Speed'],
 throttle:[17,1,pct,'%','ลิ้นปีกผีเสื้อ','Throttle'],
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

// Headers and echoes are disabled during initialization. Ignore incomplete replies.
function payload(reply:string,prefix:string){
 return reply.toUpperCase().split(/[\r\n>]/).map(line=>line.replace(/\s/g,'').replace(/^SEARCHING\.{3}/,''))
  .filter(line=>line.startsWith(prefix)&&/^(?:[0-9A-F]{2})+$/.test(line))
  .map(line=>(line.slice(prefix.length).match(/../g)??[]).map(pair=>parseInt(pair,16)));
}
export function decode(key:Key,reply:string){
 const [id,n,read]=pids[key];
 if(key==='atf'){
  // Mazda TCM only. Require one 5-byte positive reply with the expected CAN ID and DID.
  const frame=/^7E905621E1C([0-9A-F]{2})([0-9A-F]{2})(?:[0-9A-F]{2}){0,2}$/.exec(
    reply.trim().toUpperCase().replace(/[ \t]/g,''));
  if(!frame)return null;
  const value=read(parseInt(frame[1],16),parseInt(frame[2],16));
  return value>=-40&&value<=215?value:null;
 }
 const bytes=payload(reply,'41'+hex(id)).find(row=>row.length>=n);
 return bytes?Number(read(bytes[0],bytes[1]).toFixed(3)):null;
}
export async function readMazdaAtf(send:Send){
 // Only 11-bit ISO 15765-4 at 500 kbit/s. Never send the OEM request by broadcast.
 if(!/^A?6$/i.test((await send('ATDPN')).trim()))return null;
 const ok=async(cmd:string)=>(await send(cmd)).trim().toUpperCase()==='OK';
 if(!await ok('ATH1'))return null;
 try{
  if(!await ok('ATSH7E1'))return null;
  return decode('atf',await send(command('atf')));
 }finally{
  const restored=await ok('ATSH7DF');
  if(!await ok('ATH0')||!restored)throw Error('unsupported');
 }
}
export const initialize=['ATZ','ATE0','ATL0','ATH0','ATSP0'];
export function scanPage(supported:Set<number>,base:number,reply:string){
 payload(reply,'41'+hex(base)).forEach(row=>{
  if(row.length<4)return;
  for(let bit=0;bit<32;bit++)if(row[bit>>3]&(128>>(bit%8)))supported.add(base+bit+1);
 });
}
export function supportedKeys(supported:Set<number>){
 const found=keys.filter(k=>k!=='atf'&&supported.has(pids[k][0]));
 if(!found.length)throw Error('noECU');
 return found;
}
export async function discover(send:Send){
 for(const cmd of initialize)await send(cmd);
 const supported=new Set<number>();
 for(const base of [0,32,64]){
  if(base&&!supported.has(base))break;
  scanPage(supported,base,await send('01'+hex(base)));
 }
 return supportedKeys(supported);
}
export function at(rows:Reading[],utcMs:number){
 const values:Partial<Record<Key,number>>={};
 let lo=0,hi=rows.length;
 while(lo<hi){const m=(lo+hi)>>1;if(rows[m].utcMs<=utcMs)lo=m+1;else hi=m;}
 for(let i=lo-1;i>=0&&utcMs-rows[i].utcMs<=5000;i--)values[rows[i].key]??=rows[i].value;
 return values;
}
export type FuelTotal={litres:number|null,coverage:number,last?:Reading,previousKph?:number,pairedKm:number,pairedLitres:number};
export function emptyFuel():FuelTotal{return {litres:null,coverage:0,pairedKm:0,pairedLitres:0};}
export function addRate(total:FuelTotal,row:Reading,speed?:Reading,start=-Infinity,end=Infinity):FuelTotal{
 const prev=total.last;
 if(!Number.isFinite(row.value)||row.value<0)return {...total,last:undefined};
 // Polling reads speed before fuel rate. Require a fresh speed from this cycle.
 const kph=speed?.key==='speed'&&speed.utcMs>(prev?.utcMs??-Infinity)&&speed.utcMs<=row.utcMs&&
   row.utcMs-speed.utcMs<5000&&speed.value>=0&&speed.value<=255?speed.value:undefined;
 const next={...total,last:row,previousKph:kph};
 if(!prev)return next;
 const dt=row.utcMs-prev.utcMs,a=Math.max(start,prev.utcMs),b=Math.min(end,row.utcMs);
 if(dt<=0||dt>5000||b<=a)return next;
 const integral=(from:number,to:number)=>(from+(to-from)*((a-prev.utcMs)+(b-prev.utcMs))/(2*dt))*(b-a)/3600000;
 const litres=integral(prev.value,row.value);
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
 let total=emptyFuel(),level:number|undefined,speed:Reading|undefined;
 const peaks:Partial<Record<Key,Reading>>={};
 for(const r of rows){
  if(r.utcMs>=start&&r.utcMs<end){
   if(r.value>(peaks[r.key]?.value??-Infinity))peaks[r.key]=r;
   if(r.key==='fuel')level=r.value;
  }
  if(r.key==='speed')speed=r;
  if(r.key==='fuelRate')total=addRate(total,r,speed,start,end);
 }
 return {peaks,level,...total};
}
