import {distanceBetween} from '../../public/trip.js';
import type {AreaPack} from '../areas/install';
import type {Locale} from '../i18n';
import {localizedPinName} from './markers';

type RoutePoint = {lat:number;lon:number;distance:number};
type Landmark = {name:string;lat:number;lon:number;point?:RoutePoint;offset:number};
const nearMeters=120;
let cache:{
  points:readonly RoutePoint[];
  packs:readonly AreaPack[];
  language:Locale;
  checked:number;
  labels:Landmark[];
}|undefined;

export function profileLandmarks(points:readonly RoutePoint[],packs:readonly AreaPack[],language:Locale) {
  if(!cache||cache.points!==points||cache.packs!==packs||cache.language!==language||cache.checked>points.length){
    const labels:Landmark[]=[];
    for(const pack of packs)for(const pin of pack.pins){
      if(pin.category!=='viewpoint'&&pin.kind!=='gate')continue;
      const name=localizedPinName(pin,language);
      if(name)labels.push({name,lon:pin.point[0],lat:pin.point[1],offset:nearMeters});
    }
    cache={points,packs,language,checked:0,labels};
  }
  for(;cache.checked<points.length;cache.checked++){
    const point=points[cache.checked];
    for(const label of cache.labels){
      if(Math.abs(point.lat-label.lat)>.0012||Math.abs(point.lon-label.lon)>.0014)continue;
      const offset=distanceBetween(point,label);
      if(offset<label.offset){
        label.offset=offset;
        label.point=point;
      }
    }
  }
  return cache.labels.filter(label=>label.point).map(({name,point,offset})=>({name,point:point!,offset}));
}

type AxisLabel = {name:string;point:RoutePoint};

export function profileAxisCandidates(
  points:readonly RoutePoint[],
  landmarks:readonly AxisLabel[],
  areaName:(point:RoutePoint)=>string|null
): AxisLabel[] {
  if (!points.length) return [];
  const first = points[0], last = points[points.length-1];
  const label = (point:RoutePoint) => {
    const name = areaName(point);
    return name ? [{name,point}] : [];
  };
  const atDistance = (distance:number) => {
    let left = 0, right = points.length-1;
    while (right-left>1) {
      const mid = Math.floor((left+right)/2);
      if (points[mid].distance < distance) left = mid;
      else right = mid;
    }
    return distance-points[left].distance <= points[right].distance-distance ? points[left] : points[right];
  };
  const span = last.distance-first.distance;
  // Prefer the two ends, then named landmarks and evenly distributed actual fixes.
  return [...label(first), ...label(last), ...landmarks,
    ...(span>0 ? [.5,.25,.75,.125,.375,.625,.875]
      .flatMap(fraction=>label(atDistance(first.distance+span*fraction))) : [])];
}
