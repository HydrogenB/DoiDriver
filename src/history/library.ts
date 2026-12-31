import { openDB, type DBSchema } from 'idb';

export type Group = {id:string; name:string; ids:string[]};
interface Library extends DBSchema {
  groups: {key:string; value:Group};
}

// The same local relation store works with web and native trip IDs.
async function library() {
  return openDB<Library>('doidriver-library',1,{upgrade(db) {
    db.createObjectStore('groups',{keyPath:'id'});
  }});
}

export async function group(name:string, ids:string[]):Promise<string> {
  const clean = name.trim();
  if (!clean || !ids.length || ids.some(id=>!id)) throw Error('Invalid trip group');
  const db = await library();
  try {
    const id = crypto.randomUUID();
    await db.add('groups',{id,name:clean,ids:[...new Set(ids)]});
    return id;
  } finally { db.close(); }
}

export async function groups() {
  const db = await library();
  try { return await db.getAll('groups'); }
  finally { db.close(); }
}

export async function ungroup(groupId:string|null, tripId:string) {
  const db = await library();
  try {
    const tx = db.transaction('groups','readwrite');
    const rows = await tx.store.getAll(groupId ?? undefined);
    for (const row of rows) {
      if (!row.ids.includes(tripId)) continue;
      const ids = row.ids.filter(id=>id!==tripId);
      if (ids.length) await tx.store.put({...row,ids});
      else await tx.store.delete(row.id);
    }
    await tx.done;
  } finally { db.close(); }
}

export const forgetTrip = (id:string)=>ungroup(null,id);
