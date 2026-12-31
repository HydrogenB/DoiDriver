import type { Snapshot } from '../Drive';
import { integer } from '../assistant';
import { initialState, isStale, reduceFix } from './fixes';
import type { Fix, Metrics, State } from './model';

export function metrics(points: readonly Fix[]): Metrics {
  return points.reduce(reduceFix, initialState()).metrics;
}

export function driveMetrics(state: State, nowMs: number): Pick<Snapshot,
  'distance' | 'count' | 'low' | 'high' | 'gpsAltitude' | 'altitude' |
  'grade' | 'speed' | 'heading' | 'good'> {
  const good = !isStale(state, nowMs);
  const { distance, count, low, high, altitude, grade, kmh, heading } = state.metrics;
  return {
    distance, count, low, high, altitude, gpsAltitude: altitude, good,
    grade: good ? grade : null, heading: good ? heading : null,
    speed: good && kmh !== null ? integer.format(kmh) : '—'
  };
}
