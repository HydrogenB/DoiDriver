import type {Pin} from './install';

export const categories=['toilet','shops','viewpoint','park'] as const;
type PublicPoint={
  name:string; category:Pin['category']; lat:number; lng:number; source:string; details:string;
};
type Previous=PublicPoint & {area:string; version:string; id:string; closed:boolean};
export type PublicPointChange=
  | {action:'add'; proposed:PublicPoint}
  | {action:'edit'|'close'; previous:Previous; proposed:PublicPoint};

// Only these public fields may cross the boundary, even if the caller has extra properties.
function describe({name,category,lat,lng,source,details}:PublicPoint) {
  if (!name.trim() || !source.trim() || !categories.includes(category) ||
    !Number.isFinite(lat) || Math.abs(lat)>90 || !Number.isFinite(lng) || Math.abs(lng)>180)
    throw Error('Invalid public point');
  return [name.trim(), category, lat+', '+lng, source.trim(),details.trim()].filter(Boolean).join(' · ');
}

export function issueUrl(draft:PublicPointChange):URL {
  const url=new URL('https://github.com/HydrogenB/DoiDriver/issues/new');
  const lines:string[]=[draft.action];
  if (draft.action!=='add') {
    const old=draft.previous;
    lines.push(old.area+' / '+old.version+' / '+old.id,
      'เดิม / Current · '+describe(old)+(old.closed?' · closed':''));
  }
  lines.push('เสนอ / Proposed · '+describe(draft.proposed));
  url.searchParams.set('template','poi.yml');
  url.searchParams.set('title','[POI] '+draft.action+' · '+draft.proposed.name.trim());
  url.searchParams.set('proposal',lines.join('\n'));
  return url;
}
