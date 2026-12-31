import {useState} from 'react';
import {Capacitor} from '@capacitor/core';
import {chooseLanguage,locale,t,type Locale} from './i18n';
import {plugin} from './recorder/native';
import {Icon} from './Icon';

const key='doidriver-welcome-v1';
export function needsWelcome(){
  try {return localStorage.getItem(key)!=='done';}
  catch {return true;}
}

function requestLocation(){
  if(Capacitor.isNativePlatform()) return plugin.execute({op:'authorize'});
  // A browser has no permission-only geolocation prompt. Discard the one-shot fix.
  return new Promise<void>((resolve,reject)=>{
    if(!navigator.geolocation) return reject();
    navigator.geolocation.getCurrentPosition(()=>resolve(),reject,
      {enableHighAccuracy:true,maximumAge:0,timeout:10000});
  });
}

export function Welcome({finish}:{finish:()=>void}){
  const [lang,setLang]=useState(locale);
  const [asking,setAsking]=useState(false);
  function choose(value:Locale){
    chooseLanguage(value);
    setLang(value);
  }
  function enter(){
    try {localStorage.setItem(key,'done');} catch { /* Session only. */ }
    finish();
  }
  async function allow(){
    if(asking)return;
    setAsking(true);
    try {await requestLocation();}
    catch { /* Permission is optional. Start can request it again. */ }
    enter();
  }
  return <main id="welcome" lang={lang}>
    <div className="welcome-card">
      <div className="hero">
        <img className="welcome-art" src="/mountain-drive.webp" alt="" fetchPriority="high"/>
        <div className="language-switch" role="group" aria-label={t('language')}>
          {(['th','en'] as const).map(value=><button key={value} lang={value}
            disabled={asking} aria-pressed={lang===value} onClick={()=>choose(value)}>
            {value==='th'?'ไทย':'EN'}</button>)}
        </div>
      </div>
      <div className="welcome-copy">
        <div className="wordmark"><img src="/brand-192.png" alt="" width="34" height="34"/>DoiDriver-ขับดอย</div>
        <h1>{t('welcomeTitle')}</h1>
        <p>{t('welcomeBody')}</p>
        <div className="permission-note"><Icon name="target"/>
          <span>{t('welcomeGPS')} {Capacitor.getPlatform()==='android'&&t('welcomeAlerts')}</span>
        </div>
        <button className="button primary" id="welcome-continue" disabled={asking} onClick={allow}>
          {t(asking?'welcomeWaiting':'welcomeNext')}
        </button>
        <button id="welcome-skip" disabled={asking} onClick={enter}>{t('welcomeSkip')}</button>
      </div>
    </div>
  </main>;
}
