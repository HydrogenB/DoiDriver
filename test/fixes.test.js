import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elevation, drawingPoints, routeSegments } from '../public/trip.js';
import { initialState, reduceFix, isStale } from '../src/core/fixes.ts';
import { driveMetrics, metrics } from '../src/core/metrics.ts';

const fix = (seq, meters = 0, options = {}) => ({
  tripId: 'fixture', seq, segmentId: 1, utcMs: seq * 1000,
  lat: 10 + meters / 6371008.8 * 180 / Math.PI, lon: 100,
  accuracyM: 3, altitudeM: 100, altitudeRef: 'MSL', speedMps: 10, ...options
});
const run = (...points) => points.reduce(reduceFix, initialState());

test('12,001 distinct samples survive ties, invalid callbacks and drawing simplification', () => {
  let state = initialState();
  const saved = [];
  for (let seq = 1; seq <= 12001; seq++) {
    if (seq % 25 === 0) {
      state = reduceFix(state, fix(seq, 0, { accuracyM: 51 }));
      assert.equal(state.accepted, null);
    }
    state = reduceFix(state, fix(seq, seq * 2, { utcMs: Math.floor(seq / 2) * 1000 }));
    saved.push(state.accepted);
  }
  assert.deepEqual([saved.length, saved[0].seq, saved.at(-1).seq], [12001, 1, 12001]);
  assert.ok(Math.abs(state.metrics.distance - 24000) < 7);
  assert.ok(state.recent.length < 130);
  const drawn = drawingPoints(saved);
  assert.ok(drawn.length < saved.length);
  assert.equal(drawn[0], saved[0]);
  assert.equal(drawn.at(-1), saved[12000]);
  assert.deepEqual(metrics(saved), state.metrics);
});

test('limits, duplicate sequence and invalid values leave live measurements untouched', () => {
  const state = run(fix(1, 0, {accuracyM: 50}));
  assert.equal(state.metrics.count, 1);
  for (const invalid of [{accuracyM: 51}, {accuracyM: -1}, {accuracyM: NaN}, {lat: 91},
    {lon: -181}, {utcMs: Infinity}, {utcMs: -1}, {seq: 1}, {tripId: 'other'}]) {
    const next = reduceFix(state, fix(2, 100, invalid));
    assert.equal(next.accepted, null);
    assert.equal(next.last, state.last);
    assert.deepEqual(next.metrics, state.metrics);
  }
});

test('gaps, reversed time and explicit segment boundaries break distance and grade', () => {
  const state = run(fix(1), fix(2, 100, {utcMs: 31000}));
  assert.equal(state.last.segmentId, 1);
  for (const options of [{utcMs: 62000}, {utcMs: 30000}, {utcMs: 32000, segmentId: 2}]) {
    const next = reduceFix(state, fix(3, 200, options));
    assert.equal(next.last.segmentId, 2);
    assert.equal(next.metrics.distance, state.metrics.distance);
    assert.equal(next.metrics.grade, null);
    assert.equal(next.metrics.heading, null);
    assert.equal(reduceFix(next, fix(4, 300, {utcMs: options.utcMs + 1})).last.segmentId, 2);
  }
});

test('GPS grade, missing heights, mixed datum and single conversion', () => {
  const up = run(fix(1), fix(2, 100, {altitudeM: 110}));
  const down = reduceFix(up, fix(3, 200, {altitudeM: 106}));
  assert.deepEqual([Math.round(up.metrics.grade), Math.round(down.metrics.grade), down.metrics.kmh], [10,-4,36]);
  for (const options of [{altitudeM: null}, {altitudeRef: 'unknown'}, {altitudeRef:'WGS84',lat: 30}]) {
    const gap = reduceFix(down, fix(4, 300, options));
    assert.deepEqual([gap.metrics.altitude, gap.metrics.grade, gap.metrics.low, gap.metrics.high], [null,null,100,110]);
  }
  const raw = fix(2,100,{altitudeRef:'WGS84'});
  assert.equal(metrics([raw]).altitude, elevation(raw.lat, raw.lon, 100));
  assert.equal(metrics([fix(1), raw]).grade, null);
  for (const length of [90,250]) assert.equal(metrics([fix(1),fix(2,length)]).grade,0);
  for (const length of [89,251]) assert.equal(metrics([fix(1),fix(2,length)]).grade,null);
});

test('stationary drift, heading fallback, north crossing, stop and stale Snapshot', () => {
  const drift = run(fix(1),fix(2,2),fix(3,4));
  assert.equal(drift.metrics.distance, 0);
  assert.equal(drift.metrics.heading, null);
  assert.equal(reduceFix(drift,fix(4,8)).metrics.heading, 0);
  const north = run(fix(1,0,{headingDeg:359}),fix(2,10,{headingDeg:0}));
  assert.equal(north.metrics.heading,0);
  assert.equal(north.metrics.continuousHeading,360);
  const stopped = reduceFix(north,fix(3,10,{speedMps:0,headingDeg:45}));
  assert.equal(stopped.metrics.heading,null);
  assert.equal(isStale(north,17999),false);
  assert.equal(isStale(north,18000),true);
  const live = driveMetrics(north,17999);
  const stale = driveMetrics(north,18000);
  assert.deepEqual([live.speed,live.heading,stale.speed,stale.heading,stale.good],['36',0,'—',null,false]);
});

test('drawing preserves segment boundaries even within one spacing interval', () => {
  const points = [fix(1), fix(2, 1), fix(3, 2), fix(4, 3, {segmentId: 2}), fix(5, 4, {segmentId: 2})];
  assert.deepEqual(routeSegments(drawingPoints(points)).map(path => path.map(p => p.seq)), [[1,3],[4,5]]);
});
