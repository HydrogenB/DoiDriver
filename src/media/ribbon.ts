import type {SceneState} from './timeline';
import {speedColor,speedRange} from '../map/profile-annotations';
import {meters} from '../format';

type Point=SceneState['points'][number];
type C=CanvasRenderingContext2D;
export type RouteLook={style?:'classic'|'ribbon'|'terrain';color?:string;bySpeed?:boolean;view?:{yaw:number;tilt:number}};
const ranges=new WeakMap<Point[][],ReturnType<typeof speedRange>>();
export function palette(routes:Point[][],look:RouteLook){
 let range=ranges.get(routes);
 if(range===undefined&&look.bySpeed){
  range=speedRange(routes.flat().map(p=>({distance:p.distance,altitude:p.altitude,speed:p.kmh==null?null:p.kmh/3.6})));
  ranges.set(routes,range);
 }
 if(!look.bySpeed)range=null;
 const color=(p:Point)=>range?(p.kmh==null?'#c2caca':speedColor(p.kmh,true,range)):look.color??'#7dffce';
 return {color,range};
}
export function project(routes:Point[][],ribbon:boolean,view={yaw:0,tilt:0}){
 const points=routes.flat(),base=points[0];
 const east=Math.cos(base.lat*Math.PI/180)*111320;
 const angle=ribbon?view.yaw*Math.PI/180:0,cos=Math.cos(angle),sin=Math.sin(angle);
 const xOf=(p:Point)=>(p.lon-base.lon)*east*cos-(p.lat-base.lat)*111320*sin;
 const yOf=(p:Point)=>(p.lon-base.lon)*east*sin+(p.lat-base.lat)*111320*cos;
 let west=Infinity,right=-Infinity,north=-Infinity,south=Infinity,low=Infinity,high=-Infinity;
 for(const p of points){
  const x=xOf(p),y=yOf(p);
  west=Math.min(west,x);right=Math.max(right,x);
  south=Math.min(south,y);north=Math.max(north,y);
  if(p.altitude!=null){low=Math.min(low,p.altitude);high=Math.max(high,p.altitude);}
 }
 const width=right-west,depth=north-south;
 const scale=Math.min(416/Math.max(1,width),(ribbon?690:350)/Math.max(1,depth));
 const pitch=Math.max(.05,Math.min(1.43,Math.asin(Math.min(.56,115/Math.max(1,depth*scale)))+view.tilt*Math.PI/180));
 const tilt=ribbon?Math.sin(pitch):1;
 const rise=ribbon&&high>low?Math.min(215/(high-low),scale*12)*Math.cos(pitch)/.94:0;
 const height=rise?(high-low)*rise:0;
 const fit=Math.min(1,365/Math.max(1,depth*scale*tilt+height));
 return (p:Point)=>{
  const x=270+(xOf(p)-(west+right)/2)*scale*fit;
  const ground=420+(height/2-(yOf(p)-(south+north)/2)*scale*tilt)*fit;
  return {x,ground,y:ground-(rise&&p.altitude!=null?(p.altitude-low)*rise*fit:0),p};
 };
}
type Dot=ReturnType<ReturnType<typeof project>>;
export function ribbon(c:C,routes:Point[][],look:RouteLook,ms:number,head?:Point|null){
 if(!routes.length)return;
 const raised=look.style==='ribbon',pos=project(routes,raised,look.view),{color,range}=palette(routes,look);
 const segments:{a:Dot;b:Dot;ink:string}[]=[];
 const future=new Path2D(),floor=new Path2D(),line=new Path2D();
 let peak:Dot|undefined,valley:Dot|undefined;
 for(const route of routes){
  let last:Dot|undefined;
  for(const p of route){
   if(raised&&p.altitude==null){last=undefined;continue;}
   const b=pos(p);
   if(!last){future.moveTo(b.x,b.y);floor.moveTo(b.x,b.ground);line.moveTo(b.x,b.y);}
   else future.lineTo(b.x,b.y);
   if(last&&last.p.ms<=ms){
    const end=p.ms<=ms?b:head&&head.segment===p.segment&&(!raised||head.altitude!=null)?pos(head):null;
    if(end){
     floor.lineTo(end.x,end.ground);line.lineTo(end.x,end.y);
     segments.push({a:last,b:end,ink:color(end.p)});
    }
   }
   if(p.ms<=ms&&p.altitude!=null){
    if(!peak||p.altitude>peak.p.altitude!)peak=b;
    if(!valley||p.altitude<valley.p.altitude!)valley=b;
   }
   last=b;
  }
 }
 c.save();c.lineJoin=c.lineCap='round';
 c.strokeStyle='#ebffff45';c.lineWidth=1.5;c.stroke(future);
 if(raised){
  c.strokeStyle='#cfefe96b';c.lineWidth=1;c.stroke(floor);
  // A translucent vertical curtain between the GPS trace and its datum.
  const wall=look.color??'#7dffce';
  let spacing=0;
  for(const {a,b} of segments){
   const span=Math.hypot(b.x-a.x,b.ground-a.ground);
   if(span===0)continue;
   c.fillStyle=wall;c.globalAlpha=.17;c.beginPath();c.moveTo(a.x,a.y);
   c.lineTo(b.x,b.y);c.lineTo(b.x,b.ground);c.lineTo(a.x,a.ground);c.fill();
   for(;spacing<span;spacing+=1.55){
    const t=spacing/span,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t,base=a.ground+(b.ground-a.ground)*t;
    if(base-y<.5)continue;
    const g=c.createLinearGradient(x,y,x,base);
    g.addColorStop(0,wall);g.addColorStop(1,wall+'35');
    c.globalAlpha=.8;c.strokeStyle=g;c.lineWidth=.72;c.beginPath();
    c.moveTo(x,y);c.lineTo(x,base);c.stroke();
   }
   spacing-=span;
  }
  c.globalAlpha=1;
 }
 c.lineWidth=7;c.strokeStyle='#001f2880';c.shadowColor='#00151a';c.shadowBlur=10;c.stroke(line);c.shadowBlur=0;
 c.lineWidth=5;c.strokeStyle=look.color??'#7dffce';
 if(!range)c.stroke(line);
 else for(const {a,b,ink} of segments){
  c.strokeStyle=ink;c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();
 }
 c.lineWidth=1;c.strokeStyle='#ffffff70';c.translate(0,-1);c.stroke(line);c.translate(0,1);
 const dot=(d:Dot,r:number)=>{
  c.fillStyle=color(d.p);c.strokeStyle='#fff';c.lineWidth=2;
  c.beginPath();c.arc(d.x,d.y,r,0,Math.PI*2);c.fill();c.stroke();
 };
 if(raised&&peak&&valley&&ms>=routes.at(-1)!.at(-1)!.ms){
  for(const d of peak===valley?[peak]:[peak,valley]){
   dot(d,5);c.textAlign='center';c.fillStyle='#fff';c.shadowColor='#00151a';c.shadowBlur=6;
   c.font='700 16px "Noto Sans Thai",sans-serif';
   c.fillText(meters(d.p.altitude),Math.max(66,Math.min(474,d.x)),d.y+(d===peak?-16:30));
  }
 }
 if(head&&(!raised||head.altitude!=null))dot(pos(head),7);
 c.restore();
}
export function legend(c:C,routes:Point[][],look:RouteLook){
 if(!look.bySpeed)return;
 const {range}=palette(routes,look);
 if(!range)return;
 c.save();c.textAlign='center';c.font='600 13px "Noto Sans Thai",sans-serif';c.fillStyle='#fff';
 if(Math.round(range.min)===Math.round(range.max))c.fillText(Math.round(range.max)+' km/h',270,797);
 else{
  const g=c.createLinearGradient(210,0,330,0);
  for(const f of [0,.5,1])g.addColorStop(f,speedColor(range.min+f*(range.max-range.min),true,range));
  c.fillStyle=g;c.fillRect(210,790,120,4);c.fillStyle='#fff';
  c.fillText(String(Math.round(range.min)),188,797);c.fillText(Math.round(range.max)+' km/h',377,797);
 }
 c.restore();
}
