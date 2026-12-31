import {atomic, type Store} from './web';

export type LegacyTrip = {
  version: 1;
  points: {lat:number; lon:number; altitude:number|null; distance:number; segment:number}[];
};
export const legacyKey = 'doi-trip-v1';

export async function migrate(db: Store, raw: string|null) {
  if (!raw || await db.get('requests','migration')) return;
  const data: LegacyTrip = JSON.parse(raw);
  if (data?.version !== 1 || !Array.isArray(data.points) ||
      data.points.some(p => !Number.isFinite(p.lat) || Math.abs(p.lat)>90 ||
        !Number.isFinite(p.lon) || Math.abs(p.lon)>180 || !Number.isFinite(p.distance))) {
    throw Error('invalid legacy trip');
  }
  if (!data.points.length) return;
  await atomic(db,async tx => {
    const markers = tx.objectStore('requests');
    if (await markers.get('migration')) return;
    // Keep the original MSL coordinates and distance. Untimed samples are not Fixes.
    const legacy = tx.objectStore('legacy');
    await legacy.add(data,legacyKey);
    if ((await legacy.get(legacyKey))?.points.length !== data.points.length) throw Error('count mismatch');
    await tx.objectStore('trips').add({
      id:legacyKey, source:'legacy', state:'stopped', schemaVersion:1,
      startedUTC:null,endedUTC:null,lastUTC:null,seq:0,segment:0
    });
    await markers.add(legacyKey,'migration');
  });
}
