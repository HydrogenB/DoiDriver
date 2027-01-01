import {useEffect,useRef,useState} from 'react';
import {locale} from '../i18n';
import {angularDelta,attitude,azimuth,correct,mount,predict,upVector,wrap,type Vec} from './attitude';

const l=(th:string,en:string)=>locale==='th'?th:en;
const angle=()=>screen.orientation?.angle??(window.orientation||0);
type Gate={requestPermission?:(absolute?:boolean)=>Promise<string>};
function gates(){return [window.DeviceOrientationEvent,window.DeviceMotionEvent] as Gate[];}
type Frame={roll:number|null,pitch:number|null,heading:number|null,gyro:boolean,zero:boolean};
const blank:Frame={roll:null,pitch:null,heading:null,gyro:false,zero:false};
const format=(n:number|null)=>n===null?'—':(Math.abs(n)<.05?'0.0':(n>0?'+':'')+n.toFixed(1))+'°';

let granted=false;
let reference:{angle:number,axes:NonNullable<ReturnType<typeof mount>>}|undefined;
function useSensors(){
 const [frame,show]=useState(blank);
 const [missing,hide]=useState(false);
 const [status,set]=useState<'ask'|'live'|'denied'>(()=>!granted&&gates().some(g=>g?.requestPermission)?'ask':'live');
 const zero=useRef<ReturnType<typeof mount>>(reference?.angle===angle()?reference.axes:null);
 const current=useRef<Vec|null>(null);
 async function enable(){
  try{
   const results=await Promise.allSettled(gates().map((g,i)=>g?.requestPermission?.(i===0)));
   const orientation=results[0];
   granted=orientation.status==='fulfilled'&&orientation.value!=='denied';
   set(granted?'live':'denied');
  }catch{set('denied');}
 }
 useEffect(()=>{
  if(status!=='live')return;
  let last=-Infinity,rate=-Infinity,north=-Infinity,heading:number|null=null,display=angle(),absolute=-Infinity;
  let start=performance.now();
  function reset(){
   start=performance.now();last=rate=north=absolute=-Infinity;heading=null;current.current=null;
   if(display!==angle()){display=angle();zero.current=null;reference=undefined;}
   show(blank);
  }
  function orient(e:DeviceOrientationEvent & {webkitCompassHeading?:number,webkitCompassAccuracy?:number}){
   if(document.hidden)return;
   const now=performance.now(),{alpha,beta,gamma}=e;
   if(display!==angle())reset();
   if(beta===null||gamma===null||!Number.isFinite(beta)||!Number.isFinite(gamma))return;
   const observed=upVector(beta,gamma);
   current.current=current.current&&now-last<500?correct(current.current,observed):observed;
   last=now;hide(false);
   let h:number|null=null;
   if(e.webkitCompassHeading!=null&&e.webkitCompassHeading>=0&&(e.webkitCompassAccuracy??0)>=0){
    h=wrap(e.webkitCompassHeading+display);
   }else if((e.absolute||e.type==='deviceorientationabsolute')&&alpha!==null&&Number.isFinite(alpha)){
    if(e.type==='deviceorientationabsolute')absolute=now;
    else if(now-absolute<500)return;
    const basis=zero.current??mount(observed,display);
    if(basis)h=azimuth(alpha,beta,gamma,basis.forward);
   }
   if(h!==null&&Number.isFinite(h)){
    heading=heading===null||now-north>1500?h:wrap(heading+.22*angularDelta(heading,h));
    north=now;
   }
  }
  function motion(e:DeviceMotionEvent){
   if(document.hidden||!current.current||!e.rotationRate)return;
   const {alpha,beta,gamma}=e.rotationRate;
   if(![alpha,beta,gamma].every(Number.isFinite))return;
   const now=performance.now(),dt=(now-rate)/1000;
   if(dt>0&&dt<.12)current.current=predict(current.current,[beta!,gamma!,alpha!],dt);
   rate=now;
  }
  function update(){
   if(document.hidden)return;
   const now=performance.now();
   if(display!==angle())reset();
   if(now-last>2000)current.current=null;
   if(!current.current&&now-Math.max(start,last)>4500){hide(true);return;}
   const u=current.current;
   const basis=zero.current??mount([0,0,1],display)!;
   const reading=u?attitude(u,basis):null;
   show({pitch:reading?.pitch??null,roll:reading?.roll??null,heading:now-north<2000?heading:null,gyro:now-rate<1000,zero:!!zero.current});
  }
  const handle=orient as EventListener;
  window.addEventListener('deviceorientation',handle);
  window.addEventListener('deviceorientationabsolute',handle);
  window.addEventListener('devicemotion',motion);
  document.addEventListener('visibilitychange',reset);
  const timer=setInterval(update,66);
  window.addEventListener('orientationchange',reset);
  return ()=>{
   clearInterval(timer);
   window.removeEventListener('orientationchange',reset);
   window.removeEventListener('deviceorientation',handle);
   window.removeEventListener('deviceorientationabsolute',handle);
   window.removeEventListener('devicemotion',motion);
   document.removeEventListener('visibilitychange',reset);
  };
 },[status]);
 return {frame,status,missing,enable,calibrate:()=>{
  if(current.current){
   zero.current=mount(current.current,angle());
   reference=zero.current?{angle:angle(),axes:zero.current}:undefined;
  }
 }};
}

const compass=['N','NE','E','SE','S','SW','W','NW'];
function Tape({heading:h}:{heading:number|null}){
 const centre=Math.round((h??0)/5);
 return <svg className="imu-tape" viewBox="0 0 340 35" aria-hidden="true">
  {h!==null&&Array.from({length:37},(_,i)=>centre+i-18).map(k=>{
   const x=170+(k*5-h)*2.15;
   if(Math.abs(x-170)<35)return null;
   return <g key={k} transform={'translate('+x+' 0)'} opacity={Math.max(0,Math.min(1,x/34,(340-x)/34))} fill={wrap(k*5)===0?'#ffce78':'currentColor'}>
    <rect x="-.75" y={k%9===0?18:23} width="1.5" height={k%9===0?12:6} opacity={k%9===0?1:.55}/>
    {k%9===0&&<text y="15" textAnchor="middle" fontSize="11" fontWeight="650">{compass[wrap(k*5)/45]}</text>}
   </g>;
  })}
  <text x="170" y="23" fill="currentColor" fontSize="19" fontWeight="700" textAnchor="middle">{h===null?'—':String(Math.round(h)%360).padStart(3,'0')+'°'}</text>
  <path d="M170 27v7" stroke="#ffce78" strokeWidth="2.5"/>
 </svg>;
}
function Horizon({frame:f}:{frame:Frame}){
 const pitch=Math.max(-30,Math.min(30,f.pitch??0));
 return <svg className="imu-dial" viewBox="-64 -64 128 128" aria-hidden="true">
  <defs>
   <clipPath id="obd-window"><circle r="49"/></clipPath>
   <linearGradient id="obd-sky" x2="0" y2="1"><stop stopColor="#266260"/><stop offset="1" stopColor="#5da696"/></linearGradient>
  </defs>
  <circle r="49" fill="url(#obd-sky)"/>
  <g clipPath="url(#obd-window)">
   <g transform={'rotate('+(-(f.roll??0))+') translate(0 '+pitch*1.25+')'}>
    <path fill="#286454" d="M-100 0L-57 -15 -45 -12 -32 -25 -26 -20 -20 -22 -3 -9 16 -18 24 -12 46 -24 100 -9V0Z"/>
    <path fill="#19463f" d="M-100 0L-52 -15 -30 -8 -18 -13 7 -4 28 -10 38 -7 67 -18 100 0Z"/>
    <path d="M-100 0H100V110H-100Z" fill="#092b28"/>
    <path d="M-100 0H100" stroke="#95f2c6" strokeWidth="1.6"/>
    {f.zero&&[-20,-10,10,20].map(n=><path key={n} d={'M-12 '+(-n*1.25)+'h24'} stroke="#e4fff4" opacity=".65" strokeDasharray={n<0?'3 2':undefined}/>)}
   </g>
  </g>
  <circle r="49" fill="none" stroke="#b9e5da" opacity=".4"/>
  {Array.from({length:37},(_,i)=><path key={i} transform={'rotate('+(i-18)*5+')'} d={i%3?'M0 -54v2':'M0 -59v7'} stroke="#b9e5da" strokeWidth={i%3?1:1.6} opacity={i%3?.55:1}/>)}
  <path d="M-36 0h22l6 6M36 0H14L8 6" fill="none" stroke="#ffce78" strokeWidth="3" strokeLinecap="round"/>
  <circle r="3" stroke="#0d312c" fill="#ffce78"/>
 </svg>;
}
function Car({side,angle}:{side?:boolean,angle:number}){
 return <svg className="imu-car" viewBox="0 0 48 28" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
  <g transform={'rotate('+(side?-angle:angle)+' 24 14)'}>
   {side?<><path d="M5 18v-7l3-1 4-5h14l8 6 7 2 2 5h-5m-8 0H17m-8 0H5M11 11h22M21 5v6"/><circle cx="13" cy="18" r="3.5"/><circle cx="34" cy="18" r="3.5"/></>:
    <><path d="M10 20v-6l3-4 3-6h16l3 6 3 4v6ZM13 11h22M14 15h4m12 0h4M12 20v3h4v-3m16 0v3h4v-3M10 10H7m31 0h3"/></>}
  </g>
 </svg>;
}
export function Sensors(){
 const {frame,status,missing,enable,calibrate}=useSensors();
 const ready=frame.pitch!==null;
 if(missing)return null;
 return <div className="imu">
  {ready&&<>
   {frame.heading!==null&&<Tape heading={frame.heading}/>}
   {frame.zero&&<div className="imu-readings">
    <span><Car angle={frame.zero?frame.roll??0:0}/><b>{format(frame.zero?frame.roll:null)}</b>{l('เอียงซ้าย / ขวา','Roll')}</span>
    <Horizon frame={frame.zero?frame:{...frame,pitch:null,roll:null}}/>
    <span><Car side angle={frame.zero?frame.pitch??0:0}/><b>{format(frame.zero?frame.pitch:null)}</b>{l('ก้ม / เงย','Pitch')}</span>
   </div>}
  </>}
  <div className="imu-tools">
   <span>{ready?(frame.gyro?'Gyro · ':'')+(frame.heading===null?l('มุมเอียง','Tilt'):l('เข็มทิศมือถือ','Phone compass')):
    status==='denied'?l('ไม่ได้รับสิทธิ์เซนเซอร์','Motion access denied'):l('เซนเซอร์มือถือ','Phone sensors')}
    {ready&&<small className="sr">{frame.heading===null?l('ไม่มีทิศแม่เหล็ก','Compass unavailable'):Math.round(frame.heading)%360+'°'}</small>}</span>
   {ready?<button type="button" onClick={calibrate}>{frame.zero?l('ตั้งศูนย์ใหม่','Re-zero'):l('ตั้งศูนย์','Set zero')}</button>:
    status!=='live'&&<button type="button" onClick={enable}>{status==='ask'?l('เปิดใช้','Enable'):l('ลองอีกครั้ง','Retry')}</button>}
  </div>
  {ready&&!frame.zero&&<div className="imu-help">{l('จอดบนพื้นราบ จัดมือถือหันตรง แล้วตั้งศูนย์','Park on level ground, align the phone and set zero.')}</div>}
 </div>;
}
