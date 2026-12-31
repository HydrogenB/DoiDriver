export type Theme='auto'|'light'|'dark';
const key='doidriver-theme';
export let theme:Theme='auto';
try {
  const saved=localStorage.getItem(key);
  if(saved==='light'||saved==='dark')theme=saved;
} catch { /* Session only */ }

export function chooseTheme(value:Theme){
  theme=value;
  try {localStorage.setItem(key,value);} catch { /* Session only */ }
}

type Fix={lat:number;lon:number};
// Approximate solar elevation at UTC time, including the standard sunrise horizon.
export function isNight({lat,lon}:Fix,ms:number){
  const rad=Math.PI/180;
  const days=ms/86400000-10957.5;
  const anomaly=(357.529+0.98560028*days)*rad;
  const lambda=(280.459+0.98564736*days+1.915*Math.sin(anomaly)+.020*Math.sin(2*anomaly))*rad;
  const tilt=(23.439-.00000036*days)*rad;
  const ra=Math.atan2(Math.cos(tilt)*Math.sin(lambda),Math.cos(lambda));
  const dec=Math.asin(Math.sin(tilt)*Math.sin(lambda));
  const hour=(280.46061837+360.98564736629*days+lon)*rad-ra;
  const elevation=Math.sin(lat*rad)*Math.sin(dec)+Math.cos(lat*rad)*Math.cos(dec)*Math.cos(hour);
  return elevation<Math.sin(-.833*rad);
}

let carMode:Theme='auto';
export function setCarMode(mode:Theme){carMode=mode;}
let lastFix:Fix|undefined;
export function applyTheme(fix?:Fix){
  if(fix && Number.isFinite(fix.lat)&&Number.isFinite(fix.lon))lastFix=fix;
  const choice=theme==='auto'?carMode:theme;
  const dark=choice==='auto' ? (lastFix ? isNight(lastFix,Date.now()) :
    matchMedia('(prefers-color-scheme: dark)').matches) : choice==='dark';
  const mode=dark?'dark':'light';
  if(document.documentElement.dataset.theme===mode)return false;
  document.documentElement.dataset.theme=mode;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content',dark?'#081912':'#ffffff');
  return true;
}
