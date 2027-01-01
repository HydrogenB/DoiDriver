import {distanceBetween} from '../../public/trip.js';
import type {AreaPack} from '../areas/install';
import type {Locale} from '../i18n';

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
      const name=pin.name[language]||pin.name.th||pin.name.en;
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
