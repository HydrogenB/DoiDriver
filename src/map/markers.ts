import type {Map as MapLibreMap} from 'maplibre-gl';
import type {AreaPack,Pin} from '../areas/install';
import {locale,t,type Locale} from '../i18n';

declare const maplibregl:typeof import('maplibre-gl');

const symbols={
  toilet:'M6 4h1m-3 8V8h5v4M6.5 9v11M17 4h1m-1 4-4 8h8l-4-8zm0 8v4',
  shops:'M3 10l2-6h14l2 6H3zm2 3v7h14v-7M9 20v-6h5v6',
  park:'M3 7h18M5 7v14M19 7v14M2 7l10-4 10 4M9 21v-8h6v8',
  viewpoint:'M3 8h5l2-3h4l2 3h5v12H3zM16 14a4 4 0 1 1-8 0 4 4 0 1 1 8 0'
};

export const pinCategories = ['toilet','shops','viewpoint','park'] as const satisfies readonly Pin['category'][];
export type PinVisibility = Record<Pin['category'],boolean>;
const visibilityKey = 'doidriver-map-pins';

export function readPinVisibility():PinVisibility{
  const defaults={toilet:true,shops:true,viewpoint:true,park:true};
  try{
    const saved=JSON.parse(localStorage.getItem(visibilityKey)??'null');
    for(const category of pinCategories){
      if(typeof saved?.[category]==='boolean')defaults[category]=saved[category];
    }
  }catch{ /* Keep the default selection. */ }
  return defaults;
}

export function savePinVisibility(visibility:PinVisibility){
  try{localStorage.setItem(visibilityKey,JSON.stringify(visibility));}
  catch{ /* Keep the current session's preferences. */ }
}

const thaiPinNames:Readonly<Record<string,string>>={
  // Thai name used by the Department of Mineral Resources' Chiang Mai survey.
  'Sirithan Waterfall viewing platform':'จุดชมวิวน้ำตกสิริธาร',
  'Sunset viewpoint':'จุดชมพระอาทิตย์ตก',
  'Waterfall view to East':'จุดชมวิวน้ำตกทางทิศตะวันออก'
};

export function localizedPinName(pin:Pin,language:Locale=locale){
  if(language==='th'){
    if(/\p{Script=Thai}/u.test(pin.name.th))return pin.name.th;
    return thaiPinNames[pin.name.en]??thaiPinNames[pin.name.th]??'';
  }
  return /\p{Script=Latin}/u.test(pin.name.en) ? pin.name.en : '';
}

export function pinLabel(pin:Pin,language:Locale=locale){
  const kind=t(pin.kind??pin.category,language);
  const name=localizedPinName(pin,language);
  return name && name!==kind ? kind+' · '+name : kind;
}

export function showMarkers(map:MapLibreMap,pack:AreaPack,visibility:PinVisibility,select?:(area:AreaPack,pin:Pin,choices:Pin[])=>void){
  const stops=pack.pins.filter(pin=>visibility[pin.category]&&(pin.category!=='park'||pin.kind==='gate'));
  const markers=stops.map(pin=>{
    const element=document.createElement('button');
    element.className='poi '+pin.category;
    element.title=pinLabel(pin)+(pack.channel==='preview'?' · '+t('areaPreview'):'');
    element.setAttribute('aria-label',element.title);
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    const path=document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',symbols[pin.category]);
    svg.append(path);
    element.append(svg);
    const name=localizedPinName(pin);
    if(pin.category==='viewpoint' && name){
      const caption=document.createElement('span');
      caption.textContent=name;
      element.append(caption);
    }
    element.onclick=()=>{
      // A single tap can cover several distinct points at low zoom or high pitch.
      const origin=map.project(pin.point);
      const choices=stops.filter(p=>origin.dist(map.project(p.point))<40);
      select?.(pack,pin,choices);
    };
    return new maplibregl.Marker({element,anchor:'bottom'}).setLngLat(pin.point).addTo(map);
  });
  return ()=>markers.forEach(marker=>marker.remove());
}
