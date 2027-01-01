import {Capacitor,CapacitorHttp,registerPlugin} from '@capacitor/core';
import {useEffect,useState} from 'react';
import {t} from './i18n';

declare const __PREVIEW__:number;
const updater=registerPlugin<{install(options:{version:number}):Promise<void>}>('DoiUpdate');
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
  const [installing,setInstalling]=useState(false);
  const [status,setStatus]=useState('');
  const android=Capacitor.getPlatform()==='android';
  async function check(){
    if(recording||checking)return;
    setChecking(true);
    setStatus('');
    try{
      const result=await CapacitorHttp.get({url:'https://api.github.com/repos/'+repo+'/releases?per_page=30',
        headers:{Accept:'application/vnd.github+json'},connectTimeout:8000,readTimeout:10000});
      if(result.status!==200)throw Error('Release check failed');
      setLatest(newestPreview(result.data));
    }catch{setLatest(0);}
    finally{setChecking(false);}
  }
  async function install(){
    if(!latest||recording||checking||installing)return;
    setStatus('');
    setInstalling(true);
    try{
      await updater.install({version:latest});
      setStatus('updateConfirm');
    }catch(error){
      const reason=error instanceof Error?error.message:'';
      setStatus(reason==='updatePermission'||reason==='afterTrip'?reason:'updateInstallFailed');
    }finally{
      setInstalling(false);
    }
  }
  useEffect(()=>{
    if(android&&visible&&!recording&&latest===undefined)void check();
  },[android,visible,recording]);
  const available=latest!==undefined&&latest>__PREVIEW__;
  return <section className="profile-section" aria-labelledby="app-info-heading">
    <h3 id="app-info-heading">{t('appInfo')}</h3>
    <dl className="profile-row profile-version">
      <dt>{t('appVersion')}</dt><dd>DoiDriver Preview · Alpha {__PREVIEW__}</dd>
    </dl>
    {android&&<div className="profile-update">
      {recording?<p role="status">{t('afterTrip')}</p>:<>
        <button type="button" className="profile-row" disabled={checking||installing}
          onClick={available?install:check}>
          <span className="profile-row-copy">{available
            ? <>{t(installing?'updateDownloading':'updateInstall')} · Alpha {latest}</>
            : t(checking?'checkingBuild':'checkBuild')}</span>
        </button>
        {!checking&&!available&&latest!==undefined&&
          <p role="status">{t(latest?'upToDate':'updateFailed')}</p>}
        {status&&<p role="status">{t(status)}</p>}
      </>}
    </div>}
  </section>;
}
