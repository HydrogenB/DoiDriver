import type {AreaPack, Pin, Point} from './install';

export const slug = (s:string) => typeof s==='string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(s);
const text = (s:unknown) => typeof s==='string' && !!s.trim();
const named = (n:Pin['name']) => typeof n?.th==='string' && typeof n.en==='string';
const same = (p:Point,q:Point) => p[0]===q[0] && p[1]===q[1];
const unique = (items:{id:string}[]) => {
  if (!items.length || items.some(i=>!text(i.id)) || new Set(items.map(i=>i.id)).size!==items.length)
    throw Error('Missing or duplicate reference');
};

function onPath(path:Point[],[x,y]:Point) {
  return path.some(([a,b],i)=>{
    if (!i) return false;
    const [u,v]=path[i-1];
    const length=Math.hypot(u-a,v-b);
    if (!length) return x===a && y===b;
    return Math.abs((x-a)*(v-b)-(y-b)*(u-a))<=length*1e-9 &&
      (x-a)*(x-u)+(y-b)*(y-v)<=1e-12;
  });
}

export function verify(pack:AreaPack,rejected?:{id:string;reason:string}[]) {
  if (pack.schema!==1 || !slug(pack.id) || !slug(pack.version) || !named(pack.name) ||
      !text(pack.name.th) || !text(pack.name.en) || !text(pack.source) || pack.license!=='ODbL-1.0' ||
      !['preview','approved'].includes(pack.channel) || !/^\d{4}-\d\d-\d\d$/.test(pack.checked) ||
      new Date(pack.checked).toISOString().slice(0,10)!==pack.checked) throw Error('Area metadata');
  const [w,s,e,n]=pack.bounds;
  if (pack.bounds.length!==4 || !pack.bounds.every(Number.isFinite) ||
      !(w>=-180 && w<e && e<=180 && s>=-90 && s<n && n<=90)) throw Error('Area bounds');
  const valid=(p:Point)=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite) &&
    w<=p[0] && p[0]<=e && s<=p[1] && p[1]<=n;
  unique(pack.edges);
  unique(pack.parks);
  const edges=new Map(pack.edges.map(edge=>[edge.id,edge.path]));
  for (const {path,oneway} of pack.edges)
    if (path.length<2 || !path.every(valid) || typeof oneway!=='boolean') throw Error('Road');
  for (const {from,to,via,rule} of pack.restrictions)
    if (!valid(via) || !edges.get(from)?.some(p=>same(p,via)) || !edges.get(to)?.some(p=>same(p,via)) ||
        !/^(no|only)_[a-z_]+$/.test(rule)) throw Error('Restriction');
  for (const {polygon,name} of pack.parks)
    if (!named(name) || !polygon.length || polygon.some(r=>r.length<4 || !r.every(valid) ||
        !same(r[0],r[r.length-1]))) throw Error('Park');
  const ids=new Map<string,string>(), markets=new Set<string>(), entrances=new Map<string,string>();
  const pins:Pin[]=[];
  function problem(p:Pin) {
    if (!text(p?.id) || !named(p.name) || !valid(p.point)) return 'coordinates or identity';
    if (!text(p.source) || p.license!==pack.license) return 'rights or source';
    if (!['park','viewpoint','shops','toilet'].includes(p.category)) return 'category';
    if (p.category==='park' ? !['gate','crossing'].includes(p.kind!) || !pack.parks.some(r=>r.id===p.parkId)
        : p.kind!==undefined || p.parkId!==undefined) return 'park link';
    if (typeof p.closed!=='boolean' || [p.hours,p.fee].some(v=>v!==null&&!text(v))) return 'schedule';
    const a=p.access;
    if (a!==null && (!text(a?.id) || !valid(a.point) || !onPath(edges.get(a.edge)??[],a.point) ||
        entrances.has(a.id) && entrances.get(a.id)!==JSON.stringify(a))) return 'entrance';
    if (ids.has(p.id) && ids.get(p.id)!==JSON.stringify(p)) return 'conflicting id';
  }
  for (const p of pack.pins) {
    const reason=problem(p);
    if (reason) {
      if (!rejected) throw Error(reason);
      rejected.push({id:p?.id,reason});
      continue;
    }
    const market=p.category==='shops' && p.access?.id;
    if (ids.has(p.id) || market && markets.has(market)) {
      if (!rejected) throw Error('Duplicate point');
      continue;
    }
    ids.set(p.id,JSON.stringify(p));
    if (market) markets.add(market);
    if (p.access) entrances.set(p.access.id,JSON.stringify(p.access));
    pins.push(p);
  }
  return {...pack,pins};
}
