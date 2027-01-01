import {readTerrain, storeTerrain} from './cache';

type State = 'local'|'stored'|'missing'|'online';
export async function terrainRequest({url}:{url:string}, controller:AbortController, report?:(state:State)=>void, beforeFetch?:()=>Promise<void>) {
  const match = /^doi:\/\/(\d+)\/(\d+)\/(\d+)$/.exec(url);
  if (!match) throw Error('Invalid terrain key');
  const [z,x,y] = match.slice(1).map(Number);
  const local = await readTerrain(z,x,y).catch(()=>undefined);
  controller.signal.throwIfAborted();
  if (local) {
    report?.('local');
    return {data:local};
  }
  try {
    if (beforeFetch) await beforeFetch();
    if (navigator.onLine===false) throw Error('Terrain unavailable offline');
    const response = await fetch('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'+[z,x,y].join('/')+'.png',
      {signal:controller.signal,credentials:'omit'});
    if (!response.ok) throw Object.assign(Error('Terrain HTTP '+response.status),{status:response.status});
    const data = await response.arrayBuffer();
    const view = new DataView(data);
    if (view.byteLength<33 || view.getUint32(0)!==0x89504e47 || view.getUint32(16)!==256 ||
        view.getUint32(20)!==256 || view.getUint32(data.byteLength-8)!==0x49454e44) throw Error('Invalid Terrarium PNG');
    const stored = await storeTerrain(z,x,y,data).catch(()=>false);
    if (!controller.signal.aborted) report?.(stored?'stored':'online');
    return {data};
  } catch (error) {
    if (!controller.signal.aborted) report?.('missing');
    throw error;
  }
}
