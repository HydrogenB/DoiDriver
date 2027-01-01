const delays=[2500,6000,15000];

function wait(ms:number,signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    const abort=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{
      signal.removeEventListener('abort',abort);
      resolve();
    },ms);
    signal.addEventListener('abort',abort,{once:true});
    if(signal.aborted)abort();
  });
}

export async function retryTile<T>(load:()=>Promise<T>,signal:AbortSignal,visible:()=>boolean):Promise<T>{
  for(let attempt=0;;attempt++){
    signal.throwIfAborted();
    try{return await load();}
    catch(error){
      const status=(error as {status?:number})?.status;
      if(signal.aborted||!visible()||!navigator.onLine||attempt>=delays.length||
         (status&&status<500&&status!==408))throw error;
      await wait(delays[attempt],signal);
      if(!visible()||!navigator.onLine)throw error;
    }
  }
}

// Keep retries inside the original tile request. Reloading an errored raster
// tile via refreshTiles can mark it renderable before it has a texture.
export function roadTileRequest({url,headers}:{url:string;headers?:Record<string,string>},controller:AbortController,visible:()=>boolean){
  const tile=/^doi-road:\/\/(\d+\/\d+\/\d+)$/.exec(url)?.[1];
  if(!tile)throw Error('Invalid road tile key');
  return retryTile(async()=>{
    const response=await fetch('https://tile.openstreetmap.org/'+tile+'.png',{
      credentials:'omit',headers,signal:controller.signal
    });
    if(!response.ok)throw Object.assign(Error('Road tile HTTP '+response.status),{status:response.status});
    return {
      data:await response.arrayBuffer(),
      cacheControl:response.headers.get('Cache-Control'),
      expires:response.headers.get('Expires')
    };
  },controller.signal,visible);
}
