export type Trip = {
  id: string;
  startedUTC: number | null;
  endedUTC: number | null;
  state: 'recording' | 'stopped' | 'interrupted';
  schemaVersion: number;
  source: 'web' | 'ios' | 'android' | 'legacy' | 'demo';
};

export type Segment = { id: number; tripId: string; reason: string };

export type Fix = Readonly<{
  tripId: string;
  seq: number;
  segmentId: number;
  utcMs: number;
  lat: number;
  lon: number;
  accuracyM: number;
  altitudeM?: number | null;
  altitudeRef: 'MSL' | 'WGS84' | 'unknown';
  verticalAccuracyM?: number | null;
  speedMps?: number | null;
  headingDeg?: number | null;
}>;

export type Metrics = Readonly<{
  distance: number;
  count: number;
  altitude: number | null;
  low: number | null;
  high: number | null;
  grade: number | null;
  kmh: number | null;
  heading: number | null;
  continuousHeading: number | null;
}>;

export type State = Readonly<{
  accepted: Fix | null;
  last: Fix | null;
  anchor: Fix | null;
  recent: readonly { distance: number; altitude: number }[];
  metrics: Metrics;
}>;
