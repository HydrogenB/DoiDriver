import {placeAt,type ThaiPlaces} from '../map/current-place';
import {locale} from '../i18n';
import {summarize,type Summary} from './stats';
import type {TripSnapshot} from '../recorder/web';

let pending:Promise<ThaiPlaces|null>|undefined;
export function localPlaces(){
  return pending??=fetch('/places/th.json').then(response=>{
    if(!response.ok)throw Error('Places unavailable');
    return response.json() as Promise<ThaiPlaces>;
  }).catch(()=>{pending=undefined;return null;});
}

export function routeTitle(summary:Pick<Summary,'routes'>,places:ThaiPlaces|null){
  if(!places)return '';
  const ends=[summary.routes[0]?.[0],summary.routes.at(-1)?.at(-1)];
  return Array.from(new Set(ends.flatMap(p=>{
    const name=p&&placeAt(places,p.lon,p.lat)?.title;
    return name?[name]:[];
  }))).join(' → ');
}
export function tripDate(start:number|null){
  return start===null?'':new Intl.DateTimeFormat(locale==='th'?'th-TH':'en-GB',
    {dateStyle:'medium',timeStyle:'short',hourCycle:'h23'}).format(start);
}
export function tripDetails(trip:TripSnapshot){
  return summarize([trip]);
}
