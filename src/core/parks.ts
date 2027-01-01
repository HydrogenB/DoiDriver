import type {AreaPack,Point} from '../areas/install';
import type {Fix} from './model';

type Location = Pick<Fix, 'lat' | 'lon' | 'accuracyM'>;

type Match={area:AreaPack; park:AreaPack['parks'][number]}|'uncertain'|null;

// Work in a local tangent plane around the fix. Test the entire accuracy
// circle against each edge, including inner rings and the ends of segments.
function ringAt(ring:Point[],fix:Location):boolean|'uncertain' {
  const east=111320*Math.cos(fix.lat*Math.PI/180);
  let inside=false;
  for(let i=1;i<ring.length;i++){
    const x=(ring[i-1][0]-fix.lon)*east, y=(ring[i-1][1]-fix.lat)*110574;
    const dx=(ring[i][0]-ring[i-1][0])*east, dy=(ring[i][1]-ring[i-1][1])*110574;
    const length2=dx*dx+dy*dy;
    const u=length2 ? Math.min(1,Math.max(0,-(x*dx+y*dy)/length2)) : 0;
    if((x+u*dx)**2+(y+u*dy)**2<=fix.accuracyM**2)return 'uncertain';
    if((y>0)!==(ring[i][1]>fix.lat) && x-y*dx/dy>0)inside=!inside;
  }
  return inside;
}

function locate(areas:AreaPack[],fix:Location):Match {
  if(!(fix.accuracyM>=0 && fix.accuracyM<=50))return null;
  let found:Match=null;
  for(const area of areas){
    if(area.bounds){
      const [west,south,east,north]=area.bounds;
      const dy=fix.accuracyM/110574,dx=dy/Math.cos(fix.lat*Math.PI/180);
      if(fix.lat<south-dy||fix.lat>north+dy||fix.lon<west-dx||fix.lon>east+dx)continue;
    }
    for(const park of area.parks){
      const [outer,...holes]=park.polygon;
      const inOuter=ringAt(outer,fix);
      if(inOuter==='uncertain')return 'uncertain';
      if(!inOuter)continue;
      const inner=holes.map(hole=>ringAt(hole,fix));
      if(inner.includes('uncertain'))return 'uncertain';
      if(inner.includes(true))continue;
      if(found)return 'uncertain';
      found={area,park};
    }
  }
  return found;
}

export function parkForPosition(areas:AreaPack[], fix:Location) {
  const match = locate(areas, fix);
  return match && match !== 'uncertain' ? match.park : null;
}

// During replay the clock is the last sample. The drive screen also gates
// samples on the recorder's monotonic receipt time.
export function currentPark(areas:AreaPack[],fixes:Fix[],now=fixes.at(-1)?.utcMs):Match {
  const previous=fixes.at(-2), last=fixes.at(-1);
  if(!last || now===undefined || now-last.utcMs>=16000)return null;
  const here=locate(areas,last);
  if(!here || here==='uncertain')return here;
  if(!previous || previous.tripId!==last.tripId || previous.segmentId!==last.segmentId ||
    last.seq<=previous.seq || last.utcMs<=previous.utcMs || last.utcMs-previous.utcMs>=16000)return null;
  const before=locate(areas,previous);
  return before && before!=='uncertain' && before.park===here.park ? here : null;
}

export function parkAt(pack:AreaPack,fixes:Fix[]):string|null {
  const match=currentPark([pack],fixes);
  return match && match!=='uncertain' ? match.park.name.th || match.park.name.en : null;
}
