import type {LngLatBoundsLike} from 'maplibre-gl';

type Point={lat:number;lon:number;distance:number;segment?:number};

// A long trip shows the recent approach instead of fitting the entire day.
export function recentRouteBounds(points:readonly Point[], position:{lat:number;lon:number},windowMeters:number):LngLatBoundsLike|null{
  const last=points.at(-1);
  if(!last)return null;
  let west=position.lon,east=west,south=position.lat,north=south;
  const limit=last.distance-windowMeters;
  for(let i=points.length-1;i>=Math.max(0,points.length-1800);i--){
    const point=points[i];
    if(point.segment!==last.segment||point.distance<limit)break;
    west=Math.min(west,point.lon);
    east=Math.max(east,point.lon);
    south=Math.min(south,point.lat);
    north=Math.max(north,point.lat);
  }
  // A dateline crossing needs wrapped bounds. Keep this regional view local.
  if(east-west>1||north-south>1||west===east&&south===north)return null;
  return [[west,south],[east,north]];
}
