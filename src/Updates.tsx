import {Capacitor,CapacitorHttp} from '@capacitor/core';
import {useEffect,useState} from 'react';
import {t} from './i18n';

declare const __PREVIEW__:number;
const repo='HydrogenB/DoiDriver';
const file='DoiDriver-Preview.apk';

export function newestPreview(data:unknown){
  if(!Array.isArray(data))throw Error('Missing releases');
  let latest=0;
  for(const release of data){
    const match=/^v1\.0\.0-alpha\.(\d+)$/.exec(release?.tag_name);
    if(!match||release.draft)continue;
    if(release.assets?.some((a:{name:string;state:string})=>a.name===file&&a.state==='uploaded')){
      latest=Math.max(latest,Number(match[1]));
    }
  }
  if(!latest)throw Error('No published APK');
  return latest;
}

export function Updates({recording,visible}:{recording:boolean;visible:boolean}){
  const [latest,setLatest]=useState<number>();
  const [checking,setChecking]=useState(false);
  const android=Capacitor.getPlatform()==='android';
  async function check(){
    if(recording||checking)return;
    setChecking(true);
    try{
      const result=await CapacitorHttp.get({url:'https://api.github.com/repos/'+repo+'/releases?per_page=30',
        headers:{Accept:'application/vnd.github+json'},connectTimeout:8000,readTimeout:10000});
      if(result.status!==200)throw Error('Release check failed');
      setLatest(newestPreview(result.data));
    }catch{setLatest(0);}
    finally{setChecking(false);}
  }
  useEffect(()=>{
    if(android&&visible&&!recording&&latest===undefined)void check();
  },[android,visible,recording]);
  if(!android)return null;
  return <section className="updates">
    <b>DoiDriver Preview · Alpha {__PREVIEW__}</b>
    {recording?<p>{t('afterTrip')}</p>:<>
      <button className="button secondary" disabled={checking} onClick={check}>
        {t(checking?'checkingBuild':'checkBuild')}
      </button>
      {!checking&&latest!==undefined&&(latest>__PREVIEW__?
        <a className="button primary" href={`https://github.com/${repo}/releases/download/v1.0.0-alpha.${latest}/${file}`}>
          {t('updateReady')} · Alpha {latest}
        </a>:<p role="status">{t(latest?'upToDate':'updateFailed')}</p>)}
    </>}
  </section>;
}
