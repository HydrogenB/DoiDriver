import {mesh,type Point} from './models';
export const kinds=['arrow','sedan','pickup','motorcycle','bigBike'] as const;
export const paints={auto:'',emerald:'#009965',ocean:'#237bff',coral:'#f43c32',sunrise:'#ffae00',tangerine:'#ff7029',violet:'#8c5aff',pink:'#ef509b',snow:'#f5f8fc',carbon:'#414954'};
export type Kind=typeof kinds[number];
export const arrowPath='M16 3 L28 27 L16 22 L4 27 Z';
export type Paint=keyof typeof paints;
type Selection={kind:Kind;paint:Paint};
const key='doidriver-marker-v1';
function read():Selection{
  try{
    const value=JSON.parse(window.localStorage.getItem(key)??'null');
    if(kinds.includes(value?.kind)&&typeof value.paint==='string'&&Object.hasOwn(paints,value.paint))return value;
  }catch{ /* Local storage may be disabled. */ }
  return {kind:'arrow',paint:'coral'};
}
export let vehicle=read();
export function chooseVehicle(value:Selection){
  vehicle=value;
  try{window.localStorage.setItem(key,JSON.stringify(value));}catch{ /* Keep this session's choice. */ }
}
export function color(paint:Paint){
  return paints[paint] || (document.documentElement.dataset.theme==='dark'?'#00815d':'#237bff');
}

// Orthographic mesh projection with a depth buffer. Render only when the
// relative heading, camera tilt, model or paint changes.
const N=204;
const depth=new Float32Array(N*N);
const sprites=new Map<string,HTMLCanvasElement>();
function sprite(kind:Kind,tint:string,yaw:number,pitch:number){
  // The raised arrow retains a readable tip even at a steep map pitch.
  const angle=Math.round(yaw)%360,tilt=kind==='arrow'?0:Math.round(pitch);
  const key=[kind,tint,angle,tilt].join(':');
  const cached=sprites.get(key);
  if(cached)return cached;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=N;
  const ctx=canvas.getContext('2d')!;
  if(kind==='arrow'){
    const path=new Path2D(arrowPath);
    ctx.translate(N/2,N/2);
    ctx.rotate(angle*Math.PI/180);
    ctx.scale(N/42,N/42);
    ctx.translate(-16,-16);
    ctx.lineWidth=1.4;
    ctx.lineJoin='round';
    ctx.fillStyle=tint;
    ctx.strokeStyle='#fff';
    ctx.fill(path);
    ctx.stroke(path);
    cacheSprite(key,canvas);
    return canvas;
  }
  const image=ctx.createImageData(N,N),pixels=image.data;
  depth.fill(-Infinity);
  const a=angle*Math.PI/180,p=tilt*Math.PI/180;
  const ca=Math.cos(a),sa=Math.sin(a),cp=Math.cos(p),sp=Math.sin(p);
  const bike=kind==='bigBike'||kind==='motorcycle';
  const scale=N/(bike?4.95:5.68);
  const project=([x,y,z]:Point):Point=>{
    const forward=y*ca-x*sa, up=z-(bike ? 1.25 : .92);
    return [N/2+scale*(x*ca+y*sa),N/2-scale*(forward*cp+up*sp),up*cp-forward*sp];
  };
  for(const {points,material} of mesh(kind)){
    const vertices=points.map(project);
    const [x,y,z]=vertices[0];
    const rgb=parseInt((material==='paint'?tint:material).slice(1),16);
    for(let j=2;j<vertices.length;j++){
      const [bx,by,bz]=vertices[j-1],[cx,cy,cz]=vertices[j];
      const dx=bx-x,dy=by-y,ex=cx-x,ey=cy-y;
      const det=dx*ey-dy*ex;
      if(Math.abs(det)<.001)continue;
      const nx=((bz-z)*ey-(cz-z)*dy)*scale/det;
      const ny=((cz-z)*dx-(bz-z)*ex)*scale/det;
      const light=Math.max(0,(.52*nx+.69*ny+.48)/Math.hypot(nx,ny,1));
      const factor=.57+.62*light,gloss=light**6*32;
      const r=(rgb>>16)*factor+gloss,g=((rgb>>8)&255)*factor+gloss,b=(rgb&255)*factor+gloss;
      const left=Math.max(0,Math.floor(Math.min(x,bx,cx))),right=Math.min(N-1,Math.ceil(Math.max(x,bx,cx)));
      const top=Math.max(0,Math.floor(Math.min(y,by,cy))),bottom=Math.min(N-1,Math.ceil(Math.max(y,by,cy)));
      for(let v=top;v<=bottom;v++)for(let u=left;u<=right;u++){
        const f=((u-x)*ey-(v-y)*ex)/det,h=((v-y)*dx-(u-x)*dy)/det;
        if(f<0||h<0||f+h>1)continue;
        const i=v*N+u,d=z+f*(bz-z)+h*(cz-z);
        if(d<depth[i])continue;
        depth[i]=d;
        pixels[i*4]=r;pixels[i*4+1]=g;pixels[i*4+2]=b;pixels[i*4+3]=255;
      }
    }
  }
  // Pale silhouette keeps dark paint legible over shaded terrain.
  for(let i=0;i<depth.length;i++){
    if(depth[i]===-Infinity)continue;
    if(depth[i-1]!==-Infinity&&depth[i+1]!==-Infinity&&depth[i-N]!==-Infinity&&depth[i+N]!==-Infinity)continue;
    const col=i%N;
    for(let y=-4;y<=4;y++)for(let x=-4;x<=4;x++){
      const k=i+x+y*N;
      if(x*x+y*y>16||col+x<0||col+x>=N||depth[k]!==-Infinity)continue;
      pixels[4*k]=246;pixels[4*k+1]=252;pixels[4*k+2]=255;pixels[4*k+3]=255;
    }
  }
  ctx.putImageData(image,0,0);
  cacheSprite(key,canvas);
  return canvas;
}

function cacheSprite(key:string,canvas:HTMLCanvasElement){
  if(sprites.size>=32)sprites.delete(sprites.keys().next().value!);
  sprites.set(key,canvas);
}

export function paintModel(canvas:HTMLCanvasElement,kind:Kind,tint:string,yaw:number,pitch:number){
  const key=kind+':'+tint+':'+Math.round(yaw)+':'+Math.round(pitch);
  if(canvas.dataset.view===key)return;
  canvas.dataset.kind=kind;
  canvas.dataset.view=key;
  canvas.style.color=tint;
  const model=sprite(kind,tint,yaw,pitch);
  if(canvas.width!==N||canvas.height!==N)canvas.width=canvas.height=N;
  const ctx=canvas.getContext('2d')!;
  ctx.clearRect(0,0,N,N);
  ctx.drawImage(model,0,0);
}

export function drawVehicle(ctx:CanvasRenderingContext2D,x:number,y:number,size:number,bearing=0,pitch=0){
  ctx.drawImage(sprite(vehicle.kind,color(vehicle.paint),bearing,pitch),x-size/2,y-size/2,size,size);
}
