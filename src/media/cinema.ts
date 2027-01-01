import {palette} from './ribbon';
import {at} from '../obd/protocol';
import type {StoryVideo} from './story';
import {sample,type SceneState} from './timeline';

type Fix=SceneState['points'][number];
type C=CanvasRenderingContext2D;
const rad=Math.PI/180, mint='#7dffce',paper='#fffaf0',night='#09242b';
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
function smooth(x:number){x=clamp(x);return x*x*(3-2*x);}
const mix=(a:number,b:number,f:number)=>a+(b-a)*f;

// Compare sustained descents over 250 m of recorded travel, never across a gap.
export function descent(routes:Fix[][]){
  let best:Fix|undefined,grade=0;
  for(const route of routes){
    let start=0;
    for(let i=0;i<route.length;i++){
      const p=route[i];
      if(p.altitude===null){start=i+1;continue;}
      while(start<i&&p.distance-route[start+1].distance>=250)start++;
      const a=route[start],distance=p.distance-a.distance;
      if(distance<250||distance>350||a.altitude===null)continue;
      const slope=(p.altitude-a.altitude)*100/distance;
      if(slope<grade){best=p;grade=slope;}
    }
  }
  return best?{point:best,grade}:null;
}
function build(video:StoryVideo,routes:Fix[][]){
  const points=routes.flat(),first=points[0];
  const east=111320*Math.cos(first.lat*rad);
  const X=(p:Fix)=>(p.lon-first.lon)*east,Y=(p:Fix)=>(p.lat-first.lat)*111320;
  let l=0,r=0,b=0,u=0,high=-Infinity,low=Infinity;
  for(const p of points){
    l=Math.min(l,X(p));r=Math.max(r,X(p));u=Math.max(u,Y(p));b=Math.min(b,Y(p));
    if(p.altitude!==null){high=Math.max(high,p.altitude);low=Math.min(low,p.altitude);}
  }
  const midX=(l+r)/2,midY=(u+b)/2,span=Math.max(1600,Math.hypot(r-l,u-b));
  const n=video.terrain?1440:2,size=Math.max(6000,span*2.45),cell=size/n;
  const height=new Float32Array(n*n),shade=new Float32Array(n*n);
  if(video.terrain){
    for(let y=0;y<n;y++){
      const lat=first.lat+(midY+(y-n/2)*cell)/111320;
      for(let x=0;x<n;x++)height[y*n+x]=video.terrain(lat,first.lon+(midX+(x-n/2)*cell)/east);
    }
    for(let i=n+1;i<n*n-n-1;i++){
      const dx=(height[i+1]-height[i-1])/(2*cell),dy=(height[i+n]-height[i-n])/(2*cell);
      const light=(.24+.9*dx-.35*dy)/Math.sqrt(1+dx*dx+dy*dy);
      shade[i]=Number.isFinite(light)?clamp(.18+light*.96):.38;
    }
  }
  const surface=document.createElement('canvas');
  return {surface,X,Y,first,midX,midY,span,cell,n,height,shade,high,low,highlight:descent(routes)};
}
const cache=new WeakMap<StoryVideo,ReturnType<typeof build>>();
const angle=(v:number)=>v*Math.PI/180;
function mascot(c:C,x:number,y:number,size:number,t:number){
  c.save();c.translate(x,y);c.scale(size,size);
  c.lineWidth=5;c.lineJoin='round';c.strokeStyle=night;
  c.translate(0,Math.sin(t*10)*1.3);
  c.beginPath();c.moveTo(-32,-7);c.lineTo(-11,-39);c.quadraticCurveTo(-4,-50,3,-40);
  c.lineTo(13,-25);c.lineTo(18,-30);c.lineTo(33,-7);c.closePath();
  c.fillStyle=mint;c.fill();c.stroke();
  c.fillStyle=paper;c.beginPath();c.moveTo(-17,-30);c.lineTo(-5,-45);c.lineTo(6,-30);c.lineTo(0,-32);c.lineTo(-6,-28);c.lineTo(-12,-33);c.fill();
  for(const i of [-1,1]){
    c.beginPath();c.arc(i*18,-5,8,0,Math.PI*2);c.fillStyle=night;c.fill();
    c.beginPath();c.arc(i*18,-5,3,0,Math.PI*2);c.fillStyle='#ffbd61';c.fill();
    c.beginPath();c.arc(i*8,-21,2.6,0,Math.PI*2);c.fillStyle=night;c.fill();
  }
  c.beginPath();c.arc(0,-19,4,0,Math.PI);c.lineWidth=2;c.stroke();c.restore();
}
function text(c:C,s:string,x:number,y:number,size:number,color=paper,max=472,weight=700){
  c.font=weight+' '+size+'px "Noto Sans Thai","Noto Sans",sans-serif';
  c.fillStyle=color;c.fillText(s,x,y,max);
}

// Back-to-front depth slices of the cached height field. The GPS ribbon and
// terrain share one orthographic camera. Missing cells remain transparent.
function landscape(c:C,v:ReturnType<typeof build>,cx:number,cy:number,z:number,scale:number,
  yaw:number,pitch:number,ex:number,blue:number,preview:boolean){
  const {n,cell,height,shade,midX,midY,surface}=v;
  const w=preview?270:720,h=Math.round(w*16/9),s=w/540;
  if(surface.width!==w){surface.width=w;surface.height=h;}
  const ctx=surface.getContext('2d')!,image=ctx.createImageData(w,h),out=image.data;
  const sin=Math.sin(yaw),cos=Math.cos(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
  const dx=cos/(cell*scale*s),dy=-sin/(cell*scale*s);
  const top=new Int32Array(w);top.fill(h);
  const step=Math.max(.68,cell*scale*s*cp*.55);
  for(let row=h*1.55;row>-h*.55;row-=step){
    const depth=(h*.52-row)/(cp*scale*s);
    let x=n/2+(cx-midX+sin*depth)/cell-dx*w/2;
    let y=n/2+(cy-midY+cos*depth)/cell-dy*w/2;
    const fog=smooth((.58-row/h)*1.4)*.86;
    for(let i=0;i<w;i++,x+=dx,y+=dy){
      if(x<1||y<1||x>=n-2||y>=n-2)continue;
      const a=x|0,b=y|0,k=b*n+a,f=x-a,g=y-b;
      const alt=mix(mix(height[k],height[k+1],f),mix(height[k+n],height[k+n+1],f),g);
      if(!Number.isFinite(alt))continue;
      const sy=Math.max(0,Math.floor(row-(alt-z)*scale*s*sp*ex));
      if(sy>=top[i])continue;
      const light=mix(mix(shade[k],shade[k+1],f),mix(shade[k+n],shade[k+n+1],f),g);
      const glow=light*light,high=clamp(alt/2600);
      const R=mix(6+155*glow+20*high,251,fog)*(1-.58*blue);
      const G=mix(33+113*light+25*high,206,fog)*(1-.25*blue);
      const B=mix(39+46*light,159,fog)+blue*(25+fog*44);
      for(let j=sy;j<top[i];j++){
        const q=(j*w+i)*4;out[q]=R;out[q+1]=G;out[q+2]=B;out[q+3]=255;
      }
      top[i]=sy;
    }
  }
  ctx.putImageData(image,0,0);c.drawImage(surface,0,0,540,960);
}

export function cinema(c:C,video:StoryVideo,routes:Fix[][],state:SceneState,progress:number,preview:boolean,
  title:string,thai:boolean,total:number,still=false){
  const t=progress*45,clock=progress*video.seconds;
  const ease=(start:number,end:number)=>smooth((t-start)/(end-start));
  if(routes.length&&!cache.has(video))cache.set(video,build(video,routes));
  const event=cache.get(video)?.highlight;
  const replay=event&&event.grade<=-3&&t>=18&&t<25;
  if(replay){
    const ms=event.point.ms;
    const route=routes.find(r=>r[0].segment===event.point.segment)!;
    state=sample(video.cut.trip,mix(Math.max(route[0].ms,ms-44000),Math.min(route.at(-1)!.ms,ms+24000),(t-18)/7));
  }
  const point=state.point;
  c.save();c.textAlign='center';c.lineJoin=c.lineCap='round';
  const local=new Date((point??routes[0]?.[0])?.utcMs+7*3600000);
  const minutes=local.getUTCHours()*60+local.getUTCMinutes()+local.getUTCSeconds()/60;
  const blue=minutes<720?1-smooth((minutes-325)/70):smooth((minutes-1080)/70);
  const sky=c.createLinearGradient(0,0,0,960);
  sky.addColorStop(0,'#274854');sky.addColorStop(.27,'#ffcd96');sky.addColorStop(.55,'#386863');sky.addColorStop(1,night);
  c.fillStyle=sky;c.fillRect(0,0,540,960);
  c.fillStyle='rgba(13,44,95,'+blue*.8+')';c.fillRect(0,0,540,960);
  if(!routes.length){text(c,thai?'ไม่มีสัญญาณ GPS':'GPS gap',270,480,24);c.restore();return;}
  const v=cache.get(video)!;
  const {first,X,Y,midX,midY,span,high,low,highlight}=v;
  const inthanon=Math.hypot(first.lat-18.588,first.lon-98.487)<.018;
  const fly=ease(1,8),wide=ease(23,28)*(1-ease(30,34)),end=ease(36,42);
  const follow=point?1-Math.max(wide,end):0;
  const target=point??first;
  const cx=mix(midX,X(target),follow),cy=mix(midY,Y(target),follow);
  const yaw=angle(video.camera.bearing+ (video.terrain?mix(-32,24,ease(0,23))-40*ease(24,42):0));
  const pitch=video.terrain?angle(Math.min(73,mix(28,video.camera.pitch+12*(1-fly)+10*ease(17,22),follow))):0;
  const full=425/span,close=video.terrain?Math.min(.24,Math.max(full*2.3,.093*760/video.camera.distance)):full*1.6;
  const scale=full*Math.pow(close/full,follow*(.31+.69*fly))*(replay?1.6:1);
  const ex=mix(1.8,1.12,follow*fly);
  const alt=(p:Fix)=>video.terrain?.(p.lat,p.lon)??0;
  const z=mix((Number.isFinite(low)?(low+high)/2:0),alt(target),follow);
  if(video.terrain)landscape(c,v,cx,cy,z,scale,yaw,pitch,ex,blue,preview);
  const pos=(p:Fix)=>{
    const x=X(p)-cx,y=Y(p)-cy;
    return [270+scale*(x*Math.cos(yaw)-y*Math.sin(yaw)),
      499.2-scale*((x*Math.sin(yaw)+y*Math.cos(yaw))*Math.cos(pitch)+(alt(p)-z)*Math.sin(pitch)*ex)];
  };
  const horizon=c.createLinearGradient(0,0,0,190);
  horizon.addColorStop(0,'#163348');horizon.addColorStop(.5,'#163348c9');horizon.addColorStop(1,'#16334800');
  if(wide+end>0){c.globalAlpha=wide+end;c.fillStyle=horizon;c.fillRect(0,0,540,190);c.globalAlpha=1;}
  const mist=c.createLinearGradient(0,0,0,720);
  mist.addColorStop(0,'#081e31cd');mist.addColorStop(.34,blue>.65?'#78a6cc66':'#ffdcab66');mist.addColorStop(.73,'#ffffff00');
  c.fillStyle=mist;c.fillRect(0,0,540,720);
  if(t<5){
    c.globalAlpha=.75*(1-ease(0,5));
    for(let i=0;i<7;i++){
      const x=(i*151+t*28)%900-200,y=380+120*Math.sin(i*46);
      const fog=c.createRadialGradient(x,y,0,x,y,310);
      fog.addColorStop(0,'#fff6dd');fog.addColorStop(1,'#fff3d800');c.fillStyle=fog;c.fillRect(0,0,540,960);
    }
    c.globalAlpha=1;
  }
  c.save();c.globalAlpha=ease(3,6);
  const path=new Path2D(),done=new Path2D();
  const {color,range}=palette(routes,video);
  const strokes=new Map<string,Path2D>();
  const ink=video.color??mint;
  for(const route of routes){
    let initial=true,px=0,py=0;
    function add(p:Fix,x:number,y:number){
      done.lineTo(x,y);
      if(!range)return;
      const key=color(p),part=strokes.get(key)??new Path2D();
      part.moveTo(px,py);part.lineTo(x,y);strokes.set(key,part);
    }
    for(const p of route){
      const [x,y]=pos(p);
      if(initial){path.moveTo(x,y);done.moveTo(x,y);initial=false;}
      else {path.lineTo(x,y);if(p.ms<=state.ms)add(p,x,y);}
      if(p.ms<=state.ms){px=x;py=y;}
    }
    if(point&&point.segment===route[0].segment&&point.ms<=route.at(-1)!.ms){
      const [x,y]=pos(point);add(point,x,y);
    }
  }
  c.strokeStyle='#0d242b88';c.lineWidth=7;c.stroke(path);
  c.strokeStyle='#fffcdf99';c.lineWidth=2;c.setLineDash([3,7]);c.stroke(path);c.setLineDash([]);
  c.lineWidth=5;
  if(range){for(const [key,path] of strokes){c.strokeStyle=key;c.stroke(path);}}
  else{c.shadowColor=ink;c.shadowBlur=12;c.strokeStyle=ink;c.stroke(done);}
  c.shadowBlur=0;c.strokeStyle='#ffffff66';c.lineWidth=1.5;c.stroke(done);
  if(point){
    const [x,y]=pos(point);
    c.beginPath();c.arc(x,y,7,0,Math.PI*2);c.fillStyle=color(point);c.fill();c.stroke();
    if(t>5&&t<42)mascot(c,x,y-5,ease(5,6.2)*(.88-.35*end)*(1-ease(41,42)),clock);
  }
  c.restore();
  const bottom=c.createLinearGradient(0,521,0,945);
  bottom.addColorStop(0,'#06192300');bottom.addColorStop(.68,'#051925e8');bottom.addColorStop(1,'#061922');
  c.fillStyle=bottom;c.fillRect(0,521,540,440);
  if(still){c.restore();return;}
  c.shadowColor='#00141ac9';c.shadowBlur=10;
  const label=inthanon?'DOI INTHANON':title;
  if(t<6){
    c.fillStyle='rgba(8,28,30,'+(.34*(1-ease(5,6)))+')';c.fillRect(0,0,540,960);
    c.globalAlpha=1-ease(5.1,6);
    text(c,inthanon?'C H I A N G   M A I    /    T H':'D O I D R I V E R',270,240,17,mint);
    text(c,label,270,318-15*ease(0,5),58,paper,464,800);
    text(c,inthanon?(thai?'จากยอดดอยสู่พื้นราบ':'From summit to valley'):'',270,359,27);
    c.globalAlpha=1;
  }else{
    c.globalAlpha=ease(6,7);
    text(c,label,270,130,21,paper);
    c.globalAlpha=1;
  }
  const last=routes.at(-1)!.at(-1)!;
  if(t>=6&&t<38){
    c.globalAlpha=ease(6,6.7)*(1-ease(37,38));
    if(!point)text(c,thai?'สัญญาณ GPS ขาดช่วง':'GPS gap',270,695,24);
    else{
      const elevation=point.altitude==null?'—':Math.round(point.altitude*ease(6,7.5)).toLocaleString('en-US');
      c.textAlign='left';
      text(c,elevation,37,718,70,paper,268,800);
      text(c,thai?'ความสูง  /  ม.':'ELEVATION  /  M',40,751,17,mint);
      c.textAlign='right';
      text(c,point.kmh==null?'—':String(Math.round(point.kmh)),500,718,56,paper,152);
      text(c,'KM/H',500,751,17,mint);c.textAlign='center';
    }
    c.globalAlpha=1;
  }
  if(video.performanceOverlay&&video.cut.trip.obd&&point&&t>=7&&t<38){
    const data=at(video.cut.trip.obd,point.utcMs);
    const parts=[data.rpm==null?'':Math.round(data.rpm)+' RPM',data.load==null?'':Math.round(data.load)+'% LOAD',data.coolant==null?'':Math.round(data.coolant)+'°C'].filter(Boolean);
    if(parts.length)text(c,parts.join('   ·   '),270,634,22,paper);
  }
  if(highlight&&highlight.grade<=-3&&t>18&&t<25){
    c.globalAlpha=ease(18,19)*(1-ease(23.5,25));
    text(c,'STEEPEST DESCENT',270,196,19,mint);
    text(c,(thai?'ย้อนหลัง  ·  กม. ':'REPLAY  ·  KM ')+((highlight.point.distance-first.distance)/1000).toFixed(2),270,293,16,paper);
    text(c,highlight.grade.toFixed(1)+'%',270,259,54);
    const [x,y]=pos(highlight.point);
    if(x>10&&x<530&&y>270&&y<645){
      c.strokeStyle='#ffca73';c.lineWidth=3;c.beginPath();c.arc(x,y,14+4*Math.sin(t*4),0,Math.PI*2);c.stroke();
    }
    c.globalAlpha=1;
  }
  if(t>38){
    c.globalAlpha=ease(38,39);
    text(c,(total/1000).toFixed(2)+' KM',270,714,65,mint);
    text(c,title,270,756,24);
    if(first.altitude!=null&&last.altitude!=null){
      text(c,Math.round(first.altitude).toLocaleString('en-US')+' m  →  '+Math.round(last.altitude).toLocaleString('en-US')+' m',270,303,22,paper);
    }
    c.globalAlpha=1;
  }
  if(t>=42){
    c.globalAlpha=ease(42,42.55);
    mascot(c,270,220,1.45,clock);text(c,'DoiDriver',270,265,33);
    c.globalAlpha=1;
  }
  c.shadowBlur=0;
  if(Number.isFinite(high)&&last.ms>first.ms&&t>6){
    const gx=(p:Fix)=>40+460*(p.ms-first.ms)/(last.ms-first.ms);
    const gy=(p:Fix)=>825-46*(p.altitude!-low)/Math.max(1,high-low);
    c.globalAlpha=ease(6,7);
    for(const route of routes){
      c.beginPath();let drawing=false;
      for(const p of route){
        if(p.altitude==null){drawing=false;continue;}
        if(drawing)c.lineTo(gx(p),gy(p));else c.moveTo(gx(p),gy(p));
        drawing=true;
      }
      c.strokeStyle='#d2f8f475';c.lineWidth=2.5;c.stroke();
      drawing=false;
      const played=new Path2D();
      for(const p of route){
        if(p.ms>state.ms)break;
        if(p.altitude==null){drawing=false;continue;}
        if(drawing)played.lineTo(gx(p),gy(p));else played.moveTo(gx(p),gy(p));
        drawing=true;
      }
      c.strokeStyle=mint;c.stroke(played);
    }
    if(point?.altitude!=null){c.beginPath();c.arc(gx(point),gy(point),5,0,Math.PI*2);c.fillStyle=paper;c.fill();}
    c.globalAlpha=1;
  }
  if(event&&event.grade<=-3){
    const flash=Math.max(0,1-Math.min(Math.abs(t-18),Math.abs(t-25))/.29);
    if(flash){c.globalAlpha=flash*.84;c.fillStyle=paper;c.fillRect(0,0,540,960);}
  }
  c.restore();
}
