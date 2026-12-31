import type {Map as MapLibreMap} from 'maplibre-gl';
import type {AreaPack,Pin} from '../areas/install';
import {locale,t,type Locale} from '../i18n';

declare const maplibregl:typeof import('maplibre-gl');

const symbols={
  toilet:'M6 4h1m-3 8V8h5v4M6.5 9v11M17 4h1m-1 4-4 8h8l-4-8zm0 8v4',
  shops:'M3 10l2-6h14l2 6H3zm2 3v7h14v-7M9 20v-6h5v6',
  park:'M12 3 5 11h3l-5 6h18l-5-6h3L12 3zm0 14v4',
  viewpoint:'M3 8h5l2-3h4l2 3h5v12H3zM16 14a4 4 0 1 1-8 0 4 4 0 1 1 8 0'
};

export function pinLabel(pin:Pin,language:Locale=locale){
  const kind=t(pin.kind??pin.category,language);
  const name=pin.name[language]||pin.name.th||pin.name.en;
  return name && name!==kind ? kind+' · '+name : kind;
}

export function showMarkers(map:MapLibreMap,pack:AreaPack,select?:(area:AreaPack,pin:Pin,choices:Pin[])=>void){
  const markers=pack.pins.map(pin=>{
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
    if(pin.category==='viewpoint' && (pin.name.th||pin.name.en)){
      const caption=document.createElement('span');
      caption.textContent=pin.name[locale]||pin.name.th||pin.name.en;
      element.append(caption);
    }
    element.onclick=()=>{
      // A single tap can cover several distinct points at low zoom or high pitch.
      const origin=map.project(pin.point);
      const choices=pack.pins.filter(p=>origin.dist(map.project(p.point))<40);
      select?.(pack,pin,choices);
    };
    return new maplibregl.Marker({element,anchor:'bottom'}).setLngLat(pin.point).addTo(map);
  });
  return ()=>markers.forEach(marker=>marker.remove());
}
