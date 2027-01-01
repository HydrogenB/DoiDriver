const thaiClock=new Intl.DateTimeFormat('en-GB',{
  timeZone:'Asia/Bangkok',calendar:'gregory',numberingSystem:'latn',
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
});

type ExportDate={startedUTC:number|null;id?:string};

export function exportFilename(kind:string,extension:string,trip:ExportDate):string{
  const {startedUTC,id}=trip;
  const parts=startedUTC===null?null:Object.fromEntries(
    thaiClock.formatToParts(startedUTC).map(p=>[p.type,p.value])
  );
  const stamp=parts?`${parts.year}-${parts.month}-${parts.day}_${parts.hour}-${parts.minute}-${parts.second}`:'undated';
  const shortId=id?.replace(/[^a-zA-Z0-9_-]/g,'').slice(-8);
  return ['DoiDriver',stamp,shortId,kind].filter(Boolean).join('_')+'.'+extension;
}

export function nameExport(file:File,kind:string,trip:ExportDate){
  const extension=file.name.slice(file.name.lastIndexOf('.')+1);
  return new File([file],exportFilename(kind,extension,trip),{type:file.type});
}
