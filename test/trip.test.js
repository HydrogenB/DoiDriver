import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offsets } from '../public/geoid.js';
import { elevation, emptyTrip, recordPoint, recentGrade, routeSegments, travelHeading } from '../public/trip.js';

test('GPS course handles north, stopped vehicles, drift and missing heading', () => {
  const fix = { latitude: 18, longitude: 98, speed: 10, accuracy: 6 };
  const previous = { lat: 18, lon: 98.001, accuracy: 6 };
  assert.equal(travelHeading({ ...fix, heading: 0 }), 0);
  assert.equal(travelHeading({ ...fix, heading: 90, speed: 0 }, previous), null);
  assert.equal(travelHeading(fix, { ...previous, lon: 98.00001 }), null);
  assert.equal(travelHeading(fix, previous), 270);
});

test('height conversion preserves zero, handles missing data and interpolates the geoid', () => {
  assert.equal(elevation(4, 92, offsets[0][0]), 0);
  assert.equal(elevation(18.5, 98.5, null), null);
  assert.equal(elevation(30, 98.5, 100), null);
  const mean = (offsets[0][0] + offsets[0][1] + offsets[1][0] + offsets[1][1]) / 4;
  assert.equal(elevation(4.125, 92.125, 100), 100 - mean);
  assert.equal(elevation(24, 108, 100), 100 - offsets[80][64]);
});

test('travel statistics ignore stationary drift and skip recording gaps', () => {
  const trip = emptyTrip();
  const start = { lat: 18, lon: 98, altitude: 100, accuracy: 10 };
  assert.equal(recordPoint(trip, start), true);
  assert.equal(recordPoint(trip, { ...start, lat: 18.00001 }), false);
  recordPoint(trip, { ...start, lat: 18.001, altitude: 115 });
  assert.ok(trip.distance > 110 && trip.distance < 112);
  assert.ok(recentGrade(trip) > 13 && recentGrade(trip) < 14);
  trip.segment++;
  recordPoint(trip, { ...start, lat: 18.1, altitude: null });
  assert.ok(trip.distance < 112);
  assert.equal(recentGrade(trip), null);
  assert.deepEqual(routeSegments(trip.points).map(segment => segment.length), [2, 1]);
  assert.deepEqual([trip.low, trip.high], [100, 115]);
});
