import {cleanReadings} from '../obd/store';
import type {TripSnapshot} from '../recorder/web';
import type {Fix} from '../core/model';

export const units = {time:'UTC ms',coordinates:'deg',distance:'m',speed:'m/s',heading:'deg'};
export const invalid = ():never=>{throw Error('archiveInvalid');};
const timestamp = (x:unknown)=>typeof x==='number' && Number.isFinite(x) && x>=0 && x<=8.64e15;

// Strip internal writer fields, platform metadata and unknown properties. Stable field
// order makes duplicate detection independent of SQLite/IndexedDB serialization.
export function canonical({trip,segments,fixes,obd}:TripSnapshot):TripSnapshot {
  if (!trip || trip.schemaVersion!==1) throw Error('archiveVersion');
  if (!Array.isArray(fixes) || !fixes.length) throw Error('archiveMissing');
  const {id,startedUTC,endedUTC,state,source,schemaVersion}=trip;
  if (typeof id!=='string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id) || id==='doi-trip-v1' ||
      !['web','android','ios'].includes(source) || !timestamp(startedUTC) ||
      !(state==='stopped' && timestamp(endedUTC) || state==='interrupted' && endedUTC===null) ||
      !Array.isArray(segments) || segments.length>fixes.length) invalid();
  const cleanSegments=segments.map((s,i)=>{
    if (s?.id!==i+1 || s.tripId!==id || typeof s.reason!=='string' || !s.reason || s.reason.length>64) invalid();
    return {id:s.id,tripId:id,reason:s.reason};
  });
  let segment=0, time=0;
  const cleanFixes=fixes.map((f,i)=>{
    if (!f || f.tripId!==id || f.seq!==i+1 || !timestamp(f.utcMs) ||
        (f.segmentId!==segment && f.segmentId!==segment+1) || !f.segmentId ||
        (f.segmentId===segment && (f.utcMs<time || f.utcMs-time>30000)) ||
        !Number.isFinite(f.lat) || Math.abs(f.lat)>90 || !Number.isFinite(f.lon) || Math.abs(f.lon)>180 ||
        !Number.isFinite(f.accuracyM) || f.accuracyM<0 || f.accuracyM>50 ||
        !['MSL','WGS84','unknown'].includes(f.altitudeRef)) invalid();
    segment=f.segmentId;
    time=f.utcMs;
    const point:Fix={tripId:id,seq:f.seq,segmentId:segment,utcMs:time,lat:f.lat,lon:f.lon,
      accuracyM:f.accuracyM,altitudeRef:f.altitudeRef};
    for (const key of ['altitudeM','verticalAccuracyM','speedMps','headingDeg'] as const) {
      if (f[key]===undefined) continue;
      if (f[key]!==null && !Number.isFinite(f[key])) invalid();
      Object.assign(point,{[key]:f[key]});
    }
    return point;
  });
  if (segment!==segments.length) invalid();
  return {trip:{id,startedUTC,endedUTC,state,source,schemaVersion},segments:cleanSegments,fixes:cleanFixes,...(obd===undefined?{}:{obd:cleanReadings(obd)})};
}
