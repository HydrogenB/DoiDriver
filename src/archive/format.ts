import {ZipReader,ZipWriter,BlobWriter,BlobReader,type FileEntry} from '@zip.js/zip.js/lib/zip-core-native.js';
import {sha256} from '@noble/hashes/sha2.js';
import {bytesToHex} from '@noble/hashes/utils.js';
import type {TripSnapshot} from '../recorder/web';
import {canonical,invalid,units} from './schema';

const rawName='trip.json', indexName='manifest.json';
const MiB=1024*1024, rawLimit=32*MiB, manifestLimit=64*1024, archiveLimit=4095*MiB;
const space=():never=>{throw Error('archiveSpace');};
const validName=(name:string)=>/^[A-Za-z0-9_-][A-Za-z0-9_. -]{0,119}$/.test(name) && !/[. ]$/.test(name);
type Item={name:string;size:number;sha256:string};

export function tripFile(snapshot:TripSnapshot) {
  const file=new File([JSON.stringify({version:1,rulesVersion:1,units,...canonical(snapshot)})],rawName,{type:'application/json'});
  if (file.size>rawLimit) space();
  return file;
}
export async function pack(files:File[]):Promise<File> {
  if (!files.length) invalid();
  return files.length===1 ? files[0] : archive(files);
}
export const tripZip=(snapshot:TripSnapshot)=>archive([tripFile(snapshot)]);

export async function archive(files:File[],level=0) {
  const names=new Set([indexName]);
  if (files.length>15 || files.reduce((n,f)=>n+f.size,0)>archiveLimit-MiB) space();
  for (const {name} of files) {
    if (!validName(name) || names.has(name.toLowerCase())) invalid();
    names.add(name.toLowerCase());
  }
  const entries:Item[]=[];
  const writer=new ZipWriter(new BlobWriter(),{useWebWorkers:false,level});
  for (const file of files) {
    const hash=sha256.create();
    await file.stream().pipeTo(new WritableStream({write(bytes){hash.update(bytes);}}));
    entries.push({name:file.name,size:file.size,sha256:bytesToHex(hash.digest())});
    await writer.add(file.name,new BlobReader(file));
  }
  await writer.add(indexName,new BlobReader(new Blob([JSON.stringify({version:1,files:entries})])));
  return new File([await writer.close()],'DoiDriver.zip',{type:'application/zip'});
}

function parse(text:string) {
  const data=JSON.parse(text);
  if (data?.version!==1 || data.rulesVersion!==1) throw Error('archiveVersion');
  if (Object.entries(units).some(([key,value])=>data.units?.[key]!==value)) invalid();
  return canonical(data);
}

async function unpack(file:File,budget:number) {
  // Bound central-directory allocation before invoking the ZIP reader. v1 is
  // single-disk ZIP32 without comments, with at most sixteen flat entries.
  if (file.size<22 || file.size>archiveLimit) invalid();
  const tail=new DataView(await file.slice(-22).arrayBuffer());
  if (tail.getUint32(0,true)!==0x06054b50 || tail.getUint16(20,true) ||
      tail.getUint16(10,true)>16 || tail.getUint32(12,true)>manifestLimit ||
      tail.getUint32(12,true)+tail.getUint32(16,true)!==file.size-22) invalid();
  const reader=new ZipReader(new BlobReader(file),{useWebWorkers:false,strictness:'strict',
    checkCrc32:true,checkOverlappingEntry:true,filenameValidation:'strict'});
  try {
    const entries=new Map<string,FileEntry>();
    const names=new Set<string>();
    let declared=0;
    for await (const entry of reader.getEntriesGenerator()) {
      const name=entry.filename;
      if (entry.directory || entry.encrypted || !validName(name) || names.has(name.toLowerCase()) ||
          entries.size>=16 || !Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize<0) return invalid();
      declared+=entry.uncompressedSize;
      if (declared>budget || entry.uncompressedSize>(name===rawName?rawLimit:name===indexName?manifestLimit:archiveLimit)) space();
      names.add(name.toLowerCase());
      entries.set(name,entry);
    }
    if (!entries.has(rawName)) throw Error('archiveMissing');
    let consumed=0;
    async function extract(name:string,item?:Item) {
      const entry=entries.get(name);
      if (!entry || item && item.size!==entry.uncompressedSize) return invalid();
      entries.delete(name);
      const hash=sha256.create();
      const decoder=new TextDecoder('utf-8',{fatal:true});
      let size=0,text='';
      await entry.getData(new WritableStream<Uint8Array>({write(chunk){
        // Check actual output before retaining even one extra byte. Attached
        // media passes through the hash only, never into storage or a player.
        consumed+=chunk.byteLength;
        size+=chunk.byteLength;
        if (consumed>budget) space();
        if (size>entry.uncompressedSize) invalid();
        hash.update(chunk);
        if (name===rawName || name===indexName) text+=decoder.decode(chunk,{stream:true});
      }}));
      if (size!==entry.uncompressedSize || item && bytesToHex(hash.digest())!==item.sha256) invalid();
      return text+decoder.decode();
    }
    const manifest=JSON.parse(await extract(indexName));
    if (manifest?.version!==1) throw Error('archiveVersion');
    if (!Array.isArray(manifest.files) || manifest.files.length!==entries.size) invalid();
    let raw='';
    for (const item of manifest.files as Item[]) {
      const text=await extract(item.name,item);
      if (item.name===rawName) raw=text;
    }
    if (entries.size) invalid();
    return parse(raw);
  } finally {await reader.close();}
}

export async function openTrip(file:File,available?:number):Promise<TripSnapshot> {
  try {
    if (available===undefined) {
      const storage=await navigator.storage?.estimate?.();
      available=storage?.quota===undefined ? archiveLimit : Math.max(0,storage.quota-(storage.usage??0)-MiB);
    }
    const budget=Math.min(available,archiveLimit);
    if (!Number.isFinite(budget) || budget<=0) space();
    if ((await file.slice(0,2).text())==='PK' || /\.zip$/i.test(file.name)) return await unpack(file,budget);
    if (file.size>Math.min(rawLimit,budget)) space();
    return parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
  } catch(error) {
    if (error instanceof Error && ['archiveSpace','archiveVersion','archiveMissing'].includes(error.message)) throw error;
    return invalid();
  }
}
