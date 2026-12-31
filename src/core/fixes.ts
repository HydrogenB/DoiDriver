import { distanceBetween, elevation } from '../../public/trip.js';
import type { Fix, State } from './model';

// Haversine sums can miss inclusive grade limits by fractions of a micrometre.
const distanceToleranceM = 1e-6;

export function initialState(): State {
  return {
    accepted: null, last: null, anchor: null, recent: [],
    metrics: {
      count: 0, distance: 0, low: null, high: null, altitude: null,
      grade: null, kmh: null, heading: null, continuousHeading: null
    }
  };
}

export function isStale(state: State, nowMs: number): boolean {
  return !state.last || nowMs - state.last.utcMs >= 16000;
}

function valid(fix: Fix, last: Fix | null) {
  return Number.isFinite(fix.lat) && Math.abs(fix.lat) <= 90
    && Number.isFinite(fix.lon) && Math.abs(fix.lon) <= 180
    && Number.isFinite(fix.utcMs) && fix.utcMs >= 0 && fix.utcMs <= 8.64e15
    && Number.isFinite(fix.accuracyM) && fix.accuracyM >= 0 && fix.accuracyM <= 50
    && Number.isSafeInteger(fix.segmentId) && fix.segmentId >= 1
    && Number.isSafeInteger(fix.seq) && fix.seq >= 0 && !!fix.tripId
    && (!last || (last.tripId === fix.tripId && fix.seq > last.seq));
}

export function seaLevel(fix: Fix): number | null {
  const h = fix.altitudeM;
  if (h == null || !Number.isFinite(h)) return null;
  if (fix.altitudeRef === 'MSL') return h;
  return fix.altitudeRef === 'WGS84' ? elevation(fix.lat, fix.lon, h) : null;
}

function course(fix: Fix, from: Fix | null, kmh: number | null) {
  if (kmh === 0) return null;
  const heading = fix.headingDeg;
  if (heading != null && heading >= 0 && heading < 360) return heading;
  if (!from) return null;
  const rad = Math.PI / 180;
  const delta = ((fix.lon - from.lon + 540) % 360) - 180;
  const east = delta * Math.cos((fix.lat + from.lat) * rad / 2);
  return (Math.atan2(east, fix.lat - from.lat) / rad + 360) % 360;
}

export function reduceFix(state: State, fix: Fix): State {
  const { last, metrics: prev } = state;
  if (!valid(fix, last)) return { ...state, accepted: null };
  const gap = last && (fix.utcMs < last.utcMs || fix.utcMs - last.utcMs > 30000);
  const segmentId = Math.max(fix.segmentId, (last?.segmentId ?? 1) + (gap ? 1 : 0));
  const accepted = segmentId === fix.segmentId ? fix : { ...fix, segmentId };
  const continuous = last?.segmentId === segmentId;
  const anchor = continuous ? state.anchor : null;
  const step = anchor ? distanceBetween(anchor, fix) : 0;
  const moved = anchor && step > anchor.accuracyM + fix.accuracyM;
  const distance = prev.distance + (moved ? step : 0);
  const altitude = seaLevel(fix);
  // Retain only distinct distances in this grade window, never the trip history.
  const recent = continuous && last.altitudeRef === fix.altitudeRef && altitude !== null
    ? state.recent.filter(p => distance - p.distance <= 250 + distanceToleranceM && p.distance !== distance)
    : [];
  let index = recent.length - 1;
  while (index >= 0 && distance - recent[index].distance < 90 - distanceToleranceM) index--;
  const start = recent[index];
  const grade = start && altitude !== null
    ? 100 * (altitude - start.altitude) / (distance - start.distance) : null;
  if (altitude !== null) recent.push({distance, altitude});

  const speed = fix.speedMps;
  const kmh = speed != null && Number.isFinite(speed) && speed >= 0 ? speed * 3.6 : null;
  const heading = course(fix, moved ? anchor : null, kmh);
  const prior = continuous ? prev.continuousHeading : null;
  const continuousHeading = prior == null || heading == null ? heading
    : prior + ((heading - prior % 360 + 540) % 360) - 180;
  return {
    accepted, last: accepted, anchor: !anchor || moved ? accepted : anchor, recent,
    metrics: {
      count: prev.count + 1, distance, altitude, kmh, heading, continuousHeading, grade,
      low: altitude === null ? prev.low : Math.min(prev.low ?? altitude, altitude),
      high: altitude === null ? prev.high : Math.max(prev.high ?? altitude, altitude)
    }
  };
}
