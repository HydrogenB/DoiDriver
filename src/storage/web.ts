import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
import type { Trip, Fix, Segment } from '../core/model';
import type { LegacyTrip } from './legacy';

export type Active = { id: string; writer: string; generation: string; heartbeat: number };
export type Row = Trip & { seq: number; segment: number; lastUTC: number | null; tipped?: boolean };
interface Schema extends DBSchema {
  trips: {key: string; value: Row};
  fixes: {key: [string, number]; value: Fix};
  segments: {key: [string, number]; value: Segment};
  active: {key: string; value: Active};
  requests: {key: string; value: string};
  legacy: {key: string; value: LegacyTrip};
}
export type Store = IDBPDatabase<Schema>;
export function openStore(name = 'doidriver') {
  return openDB<Schema>(name, 1, {upgrade(db) {
    db.createObjectStore('trips',{keyPath:'id'});
    db.createObjectStore('segments',{keyPath:['tripId','id']});
    db.createObjectStore('fixes',{keyPath:['tripId','seq']});
    db.createObjectStore('active');
    db.createObjectStore('requests');
    db.createObjectStore('legacy');
  }});
}

const tables = ['trips','segments','fixes','active','requests','legacy'] as const;
type Write = IDBPTransaction<Schema, typeof tables, 'readwrite'>;

// Also abort on synchronous errors (quota, invalid input) after an earlier write.
export async function atomic<T>(db: Store, work: (tx: Write) => Promise<T>): Promise<T> {
  const tx = db.transaction(tables,'readwrite');
  try {
    const result = await work(tx);
    await tx.done;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* already aborted */ }
    await tx.done.catch(() => {});
    throw error;
  }
}

export const range = (id: string, after = -1) =>
  IDBKeyRange.bound([id, after], [id, Number.MAX_SAFE_INTEGER], true);

export async function interrupt(tx: Write, row: Row) {
  const trips = tx.objectStore('trips');
  if (row.seq) await trips.put({...row,state:'interrupted'});
  else await trips.delete(row.id);
  await tx.objectStore('active').delete('current');
}
