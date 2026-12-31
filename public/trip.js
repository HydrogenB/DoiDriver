import { offsets } from './geoid.js';

export function elevation(latitude, longitude, altitude) {
  if (!Number.isFinite(altitude)) return null;
  const x = (longitude - 92) * 4;
  const y = (latitude - 4) * 4;
  if (x < 0 || x > 64 || y < 0 || y > 80) return null;
  const left = Math.min(Math.floor(x), 63);
  const bottom = Math.min(Math.floor(y), 79);
  const fx = x - left;
  const fy = y - bottom;
  const lower = offsets[bottom][left] * (1 - fx) + offsets[bottom][left + 1] * fx;
  const upper = offsets[bottom + 1][left] * (1 - fx) + offsets[bottom + 1][left + 1] * fx;
  return altitude - (lower * (1 - fy) + upper * fy);
}

export function distanceBetween(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 12742017.6 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function travelHeading(coords, previous) {
  if (Number.isFinite(coords.speed) && coords.speed < 1) return null;
  if (Number.isFinite(coords.heading) && coords.heading >= 0 && coords.heading < 360) return coords.heading;
  if (!previous) return null;
  const next = { lat: coords.latitude, lon: coords.longitude };
  const step = distanceBetween(previous, next);
  if (step < Math.max(10, previous.accuracy + coords.accuracy)) return null;
  const rad = Math.PI / 180;
  const east = (next.lon - previous.lon) * Math.cos((next.lat + previous.lat) * rad / 2);
  return (Math.atan2(east, next.lat - previous.lat) / rad + 360) % 360;
}

export function emptyTrip() {
  return { version: 1, distance: 0, low: null, high: null, points: [], segment: 0 };
}

export function recordPoint(trip, point) {
  const last = trip.points.at(-1);
  const newSegment = !last || last.segment !== trip.segment;
  const step = newSegment ? 0 : distanceBetween(last, point);
  if (!newSegment && step < Math.max(10, point.accuracy / 2, last.accuracy / 2)) return false;
  trip.distance += step;
  if (Number.isFinite(point.altitude)) {
    trip.low = trip.low === null ? point.altitude : Math.min(trip.low, point.altitude);
    trip.high = trip.high === null ? point.altitude : Math.max(trip.high, point.altitude);
  }
  trip.points.push({ ...point, distance: trip.distance, segment: trip.segment });
  return true;
}

export function recentGrade(trip) {
  const last = trip.points.at(-1);
  if (!last || last.segment !== trip.segment || !Number.isFinite(last.altitude)) return null;
  for (let i = trip.points.length - 2; i >= 0; i--) {
    const point = trip.points[i];
    const length = last.distance - point.distance;
    if (point.segment !== last.segment || length > 250) return null;
    if (length >= 90 && Number.isFinite(point.altitude)) {
      return (last.altitude - point.altitude) / length * 100;
    }
  }
  return null;
}

// Decimate only the path sent to the renderer. Keep both ends of each segment.
export function drawingPoints(points, spacingM = 10) {
  const drawn = [];
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    const segment = point.segmentId ?? point.segment;
    const next = points[i + 1];
    const prior = drawn.at(-1);
    if (!prior || (prior.segmentId ?? prior.segment) !== segment ||
        !next || (next.segmentId ?? next.segment) !== segment ||
        distanceBetween(prior, point) >= spacingM) drawn.push(point);
  }
  return drawn;
}

export function routeSegments(points) {
  const segments = [];
  let current = null;
  for (const point of points) {
    const id = point.segmentId ?? point.segment;
    if (!current || current.id !== id) {
      current = { id, points: [] };
      segments.push(current.points);
    }
    current.points.push(point);
  }
  return segments;
}

export function demoTrip() {
  const trip = emptyTrip();
  const altitudes = [845, 873, 901, 924, 906, 948, 977, 1030, 1052, 1028, 1059, 1102, 1144, 1174, 1186, 1201];
  const longitudes = [98.481, 98.482, 98.483, 98.482, 98.48, 98.479, 98.478, 98.477, 98.478, 98.480, 98.481, 98.481, 98.480, 98.479, 98.478, 98.478];
  altitudes.forEach((altitude, index) => recordPoint(trip, {
    altitude, lat: 18.579 + index * .001, lon: longitudes[index], accuracy: 6
  }));
  return trip;
}
