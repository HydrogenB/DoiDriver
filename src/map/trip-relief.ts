import type {AreaPack} from '../areas/install';
import type {Location} from '../media/timeline';
import type {Terrain} from '../media/terrain';

// Use the same north-up projection and 20px inset as trace(). Bake once per
// trip, so moving the playhead never reads tiles or rebuilds the relief.
export function tripRelief(routes:Location[][],terrain:Terrain|undefined,dark:boolean,areas:AreaPack[]){
  if(!routes.some(route=>route.length))return null;
  let west=Infinity,east=-Infinity,north=-Infinity,south=Infinity;
  for(const route of routes)for(const p of route){
    west=Math.min(west,p.lon);east=Math.max(east,p.lon);
    south=Math.min(south,p.lat);north=Math.max(north,p.lat);
  }
  const midLat=(north+south)/2,midLon=(west+east)/2;
  const cos=Math.cos(midLat*Math.PI/180);
  const step=Math.max((east-west)*cos/800,(north-south)/420,.003/420);
  const image=document.createElement('canvas');
  image.width=960;image.height=600;
  const c=image.getContext('2d')!,pixels=c.createImageData(960,600);
  if(terrain){
    const heights=new Float32Array(960*600);
    for(let y=0;y<600;y++)for(let x=0;x<960;x++)
      heights[y*960+x]=terrain(midLat+(330-y)*step,midLon+(x-480)*step/cos);
    const scale=1/(2*111320*step);
    for(let i=960;i<heights.length-960;i++){
      const h=heights[i];
      if(!Number.isFinite(h)||i%960===0||i%960===959)continue;
      const slope=((heights[i+1]-heights[i-1])+(heights[i+960]-heights[i-960]))*scale;
      if(!Number.isFinite(slope))continue;
      const light=Math.tanh(slope*2.3),high=Math.min(1,Math.max(0,h/2700));
      const offset=i*4;
      pixels.data[offset]=(dark?23:149)+high*52+light*66;
      pixels.data[offset+1]=(dark?67:188)+high*32+light*61;
      pixels.data[offset+2]=(dark?58:149)+high*25+light*55;
      pixels.data[offset+3]=245;
    }
    // Feather the outermost pixels of cached coverage without inventing heights.
    const alpha=pixels.data;
    for(let i=4*960;i<alpha.length-4*960;i+=4)
      alpha[i+3]=Math.min(alpha[i+3],alpha[i-1]+3,alpha[i+3-3840]+3);
    for(let i=alpha.length-3844;i>=3840;i-=4)
      alpha[i+3]=Math.min(alpha[i+3],alpha[i+7]+3,alpha[i+3+3840]+3);
    c.putImageData(pixels,0,0);
  }
  c.beginPath();
  const roads:[number,number][][]=[];
  for(const area of areas){
    const [w,s,e,n]=area.bounds;
    if(w>midLon+480*step/cos||e<midLon-480*step/cos||s>midLat+330*step||n<midLat-270*step)continue;
    for(const edge of area.edges){
      roads.push(edge.path);
      edge.path.forEach(([lon,lat],i)=>{
        const x=480+(lon-midLon)*cos/step,y=330-(lat-midLat)/step;
        if(i)c.lineTo(x,y);else c.moveTo(x,y);
      });
    }
  }
  if(roads.length){
    c.lineJoin='round';
    c.lineWidth=step<.0001?6:2.5;c.strokeStyle=dark?'#122b2ca6':'#617b7170';c.stroke();
    c.lineWidth=step<.0001?4:1.5;c.strokeStyle=dark?'#aec8b78c':'#ffffffde';c.stroke();
  }
  return terrain||roads.length?{image,roads}:null;
}
