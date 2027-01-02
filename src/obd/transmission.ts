// Model-specific, read-only DIDs. Sources: Pelican/OBDb Mazda-2, Toyota-Camry,
// Honda-Civic, Nissan-Versa and ScanGauge Australia Isuzu X-Gauges.
export const profiles=[
 {id:'mazda',name:'Mazda 2 SKYACTIV-G AT · 2018*',tx:'7E1',rx:'7E9',did:'1E1C'},
 {id:'toyota',name:'Toyota Camry AT · 2018–24',tx:'701',rx:'709',did:'1627'},
 {id:'toyota700',name:'Toyota Camry · 700 / 708',tx:'700',rx:'708',did:'1627'},
 {id:'honda',name:'Honda Civic AT · 2008–11',tx:'DA1DF1',rx:'18DAF11D',did:'2201'},
 {id:'isuzu',name:'Isuzu D-Max / MU-X · 2008–20',tx:'7E2',rx:'7EA',did:'1940'},
 {id:'isuzu21',name:'Isuzu D-Max / MU-X · 2021+',tx:'621',rx:'6A1',did:'8042'},
 {id:'nissan',name:'Nissan Versa · 2021',tx:'7E1',rx:'7E9',did:'110C'}
];
const mazdaOil={id:'mazdaOil',name:'Mazda 2 · oil',tx:'7E0',rx:'7E8',did:'1310'};
export const profileFor=(id:string)=>profiles.find(p=>p.id===id);
export const requestFor=(id:string)=>id==='mazdaOil'?mazdaOil:profileFor(id);
type Profile=typeof profiles[number];
export function temperature(p:Profile,reply:string){
 const lines=reply.toUpperCase().split(/[\r\n>]/).map(s=>s.replace(/\s/g,'')).filter(s=>s.startsWith(p.rx)).map(s=>s.slice(p.rx.length));
 if(!lines.length||lines.some(s=>!/^(?:[0-9A-F]{2}){2,8}$/.test(s)))return null;
 const first=lines[0];
 let size=parseInt(first.slice(0,2),16),body=first.slice(2);
 if(size>=16&&size<32){
  size=parseInt(first.slice(1,4),16);
  if(size<=7||first.length!==16||lines.length!==1+Math.ceil((size-6)/7))return null;
  body=first.slice(4);
  for(let i=1;i<lines.length;i++){
   if(parseInt(lines[i].slice(0,2),16)!==32+i%16||(i<lines.length-1&&lines[i].length!==16))return null;
   body+=lines[i].slice(2);
  }
 }else if(size>7||lines.length!==1)return null;
 if(body.length<size*2||!body.startsWith('62'+p.did))return null;
 const bytes=body.slice(6,size*2);
 if(p.id==='mazdaOil'){
  const oil=parseInt(bytes,16)/100-40;
  return bytes.length===4&&oil>=-40&&oil<=215?Math.round(oil*100)/100:null;
 }
 if(p.id==='mazda'){
  if(bytes.length!==4)return null;
  const t=((parseInt(bytes,16)<<16)>>16)/16;
  return t>=-40&&t<=215?t:null;
 }
 if(p.did==='1627')return bytes.length>=4?parseInt(bytes.slice(0,4),16)/256-40:null;
 const pos=p.id==='honda'?52:0;
 return bytes.length>=pos+2?parseInt(bytes.slice(pos,pos+2),16)-40:null;
}
export function canRead(p:Profile,protocol:string){
 return protocol.trim().toUpperCase().replace(/^A/,'')===(p.rx.length===8?'7':'6');
}
export const restore=(p:Profile)=>p.rx.length===8?'ATSHDB33F1':'ATSH7DF';
export async function readTransmission(send:(s:string)=>Promise<string>,headers:boolean,id:string){
 const p=requestFor(id);
 if(!p||!canRead(p,await send('ATDPN')))return null;
 const ok=async(c:string)=>(await send(c)).trim().toUpperCase()==='OK';
 if(!await ok('ATH1'))return null;
 try{
  if(!await ok('ATSH'+p.tx))return null;
  return temperature(p,await send('22'+p.did));
 }finally{
  const restored=await ok(restore(p));
  if(!await ok(headers?'ATH1':'ATH0')||!restored)throw Error('unsupported');
 }
}
