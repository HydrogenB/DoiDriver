import {coverage,readTerrain} from '../map/cache';
import {sample,type Cut,type Location} from './timeline';

export type Camera={bearing:number;pitch:number;distance:number};
export type Terrain=(lat:number,lon:number)=>number;
const rad=Math.PI/180, metres=111320;
const tileX=(lon:number,n:number)=>(lon+180)/360*n;
const tileY=(lat:number,n:number)=>(1-Math.asinh(Math.tan(lat*rad))/Math.PI)*n/2;
export const terrainHeight=(r:number,g:number,b:number)=>256*r+g+b/256-32768;

// Cover the rotated mesh at every possible point between consecutive fixes.
// Never ask a network-backed map to fill gaps in the cache.
export async function loadTerrain(cut:Cut,camera:Camera,signal:AbortSignal,panorama=false):Promise<Terrain>{
  const {routes}=sample(cut.trip,cut.startMs);
  const radius=camera.distance*1.7/metres;
  let missing='';
  for(let z=14;z>=8;z--){
    const n=2**z, tiles=new Map<number,Float32Array>();
    async function load(x:number,y:number){
      const data=await readTerrain(z,x,y);
      if(!data)return false;
      const key=x*n+y;
      const image=await createImageBitmap(new Blob([data],{type:'image/png'}),{colorSpaceConversion:'none'});
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=256;
      const ctx=canvas.getContext('2d')!;
      ctx.drawImage(image,0,0);
      image.close();
      const pixels=ctx.getImageData(0,0,256,256).data;
      const heights=new Float32Array(256*256);
      for(let j=0;j<heights.length;j++)heights[j]=terrainHeight(pixels[j*4],pixels[j*4+1],pixels[j*4+2]);
      tiles.set(key,heights);
      return true;
    }
    let complete=true;
    outer:for(const route of routes)for(let i=0;i<route.length;i++){
      const a=route[i],b=route[i+1]??a;
      if(a.ms>cut.endMs||b.ms<cut.startMs)continue;
      const south=Math.min(a.lat,b.lat)-radius,north=Math.max(a.lat,b.lat)+radius;
      const delta=radius/Math.cos(north*rad);
      const west=Math.min(a.lon,b.lon)-delta,east=Math.max(a.lon,b.lon)+delta;
      const status=coverage({west,east,south,north,zoom:z});
      if(!status.complete){
        const m=status.missing[0];
        if(!missing&&m)missing=[m.z,m.x,m.y].join('/');
        complete=false;
        break outer;
      }
      for(let x=Math.floor(tileX(west,n));x<=tileX(east,n);x++){
        for(let y=Math.floor(tileY(north,n));y<=tileY(south,n);y++){
          const key=x*n+y;
          if(tiles.has(key))continue;
          if(tiles.size>=128){complete=false;break outer;}
          signal.throwIfAborted();
          if(!await load(x,y)){complete=false;break outer;}
        }
      }
    }
    // Fill the surrounding view only from already cached relief, within the same memory budget.
    if(panorama&&complete&&tiles.size){
      let edge=[...tiles.keys()];
      const seen=new Set(edge);
      while(edge.length&&tiles.size<128){
        const next:number[]=[];
        for(const k of edge)for(const key of [k-1,k+1,k-n,k+n]){
          if(seen.has(key)||tiles.size>=128)continue;
          seen.add(key);signal.throwIfAborted();
          if(await load(Math.floor(key/n),key%n))next.push(key);
        }
        edge=next;
      }
    }
    if(complete&&tiles.size)return (lat,lon)=>{
      const x=tileX(lon,n),y=tileY(lat,n);
      const values=tiles.get(Math.floor(x)*n+Math.floor(y));
      if(!values){if(panorama)return NaN;throw Error('Outside prepared terrain');}
      const u=(x%1)*256,v=(y%1)*256;
      const col=Math.floor(u),row=Math.floor(v),i=row*256+col;
      if(!panorama)return values[i];
      const dx=col===255?0:1,dy=row===255?0:256;
      const a=values[i]+(values[i+dx]-values[i])*(u-col);
      const b=values[i+dy]+(values[i+dy+dx]-values[i+dy])*(u-col);
      return a+(b-a)*(v-row);
    };
  }
  throw Error(missing);
}

// Camera-facing orthographic projection. The mesh is sampled in view order,
// from the far edge to the near edge, to hide slopes behind nearer ridges.
export function project(c:Camera,east:number,north:number,height:number){
  const b=c.bearing*rad,p=c.pitch*rad,s=440/c.distance;
  return [480+s*(east*Math.cos(b)-north*Math.sin(b)),
    245-s*((east*Math.sin(b)+north*Math.cos(b))*Math.cos(p)+height*Math.sin(p))];
}
export function relief(ctx:CanvasRenderingContext2D,terrain:Terrain,c:Camera,car:Location,routes:(Location & {ms?:number;segment?:number})[][],subdivisions=24,progress?:{ms:number;segment:number},preview?:{dark:boolean;roads:[number,number][][]}){
  const base=terrain(car.lat,car.lon),scale=metres*Math.cos(car.lat*rad);
  const sin=Math.sin(c.bearing*rad),cos=Math.cos(c.bearing*rad);
  const step=c.distance/subdivisions;
  const radius=Math.ceil(subdivisions*28/24);
  let prev:number[][]=[];
  for(let j=radius;j>=-radius;j--){
    const row:number[][]=[];
    for(let i=-radius;i<=radius;i++){
      const e=(i*cos+j*sin)*step,n=(j*cos-i*sin)*step;
      const h=terrain(car.lat+n/metres,car.lon+e/scale)-base;
      const pt=[...project(c,e,n,h),h];
      const k=row.length;
      if(k&&prev.length){
        const left=row[k-1],up=prev[k];
        const light=Math.max(18,Math.min(74,42+h/12+15*(left[2]-up[2])/step));
        ctx.fillStyle=ctx.strokeStyle='hsl('+(150-light/2)+' 29% '+light+'%)';
        if(preview)ctx.fillStyle=ctx.strokeStyle=preview.dark
          ? 'hsl(161 35% '+(light*.54)+'%)'
          : 'hsl(118 24% '+(light*.85+27)+'%)';
        ctx.lineWidth=1;
        ctx.beginPath();
        ctx.moveTo(pt[0],pt[1]);
        for(const v of [left,prev[k-1],up])ctx.lineTo(v[0],v[1]);
        ctx.closePath();ctx.fill();ctx.stroke();
      }
      row.push(pt);
    }
    prev=row;
  }
  if(preview){
    ctx.save();
    ctx.resetTransform();
    ctx.filter='blur(4px)';
    ctx.drawImage(ctx.canvas,0,0);
    ctx.restore();
    ctx.beginPath();
    for(const path of preview.roads){
      let line=false;
      for(const [lon,lat] of path){
        const e=(lon-car.lon)*scale,n=(lat-car.lat)*metres;
        if(Math.abs(e)>c.distance||Math.abs(n)>c.distance){line=false;continue;}
        const [x,y]=project(c,e,n,terrain(lat,lon)-base);
        if(line)ctx.lineTo(x,y);else ctx.moveTo(x,y);
        line=true;
      }
    }
    ctx.lineJoin='round';
    ctx.strokeStyle='#17382b66';ctx.lineWidth=10;ctx.stroke();
    ctx.strokeStyle=preview.dark?'#a6bfb4':'#fffdf2';ctx.lineWidth=7;ctx.stroke();
  }
  ctx.strokeStyle=preview?'#ff523c':'#ffdc67';ctx.lineWidth=preview?10:5;
  if(preview){ctx.lineCap=ctx.lineJoin='round';ctx.shadowColor='#08261e';ctx.shadowBlur=5;}
  for(const route of routes){
    let line=false;
    ctx.beginPath();
    for(const point of route){
      if(progress && point.ms!==undefined && point.ms>progress.ms)break;
      const e=(point.lon-car.lon)*scale,n=(point.lat-car.lat)*metres;
      if(Math.hypot(e,n)>c.distance*1.15){line=false;continue;}
      const [x,y]=project(c,e,n,terrain(point.lat,point.lon)-base);
      if(line)ctx.lineTo(x,y);
      else ctx.moveTo(x,y);
      line=true;
    }
    if(line&&progress&&route[0]?.segment===progress.segment&&(route.at(-1)?.ms??-1)>=progress.ms){
      const [x,y]=project(c,0,0,0);
      ctx.lineTo(x,y);
    }
    ctx.stroke();
  }
}
