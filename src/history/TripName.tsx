import {useRef,useState,useSyncExternalStore} from 'react';
import {locale} from '../i18n';

export const subscribeToTripNames=(notify:()=>void)=>{
 window.addEventListener('doi-trip-name',notify);
 window.addEventListener('storage',notify);
 return ()=>{
  window.removeEventListener('doi-trip-name',notify);
  window.removeEventListener('storage',notify);
 };
};
export function tripName(id:string){
 try{return localStorage.getItem('doi-trip-name:'+id)||'';}catch{return '';}
}
export function useTripName(id:string){
 return useSyncExternalStore(subscribeToTripNames,()=>tripName(id));
}
export function TripName({id,fallback,disabled=false,onEdit}:{id:string;fallback:string;disabled?:boolean;onEdit?:()=>void}){
 const name=useTripName(id)||fallback;
 const [draft,set]=useState<string|null>(null);
 const [failed,error]=useState(false);
 const cancel=useRef(false);
 const edit=locale==='th'?'แก้ชื่อทริป':'Edit trip name';
 function finish(){
  if(!cancel.current&&draft!==null&&draft!==name){
   try{
    const value=draft.trim();
    if(value)localStorage.setItem('doi-trip-name:'+id,value);
    else localStorage.removeItem('doi-trip-name:'+id);
    window.dispatchEvent(new Event('doi-trip-name'));
    error(false);
   }catch{error(true);}
  }
  cancel.current=false;
  set(null);
 }
 return <span className="trip-name">
  {draft===null?<button type="button" disabled={disabled} title={edit} onClick={()=>{onEdit?.();set(name);}}>
   {name}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 17l1-4L14 3q1-1 2 0l1 1q1 1 0 2L7 16zM12 5l3 3"/></svg>
  </button>:<input autoFocus aria-label={edit} maxLength={64} enterKeyHint="done" value={draft}
   onFocus={e=>e.currentTarget.select()} onChange={e=>set(e.target.value)} onBlur={finish}
   onKeyDown={e=>{
    if(e.nativeEvent.isComposing)return;
    if(e.key==='Enter'||e.key==='Escape'){
     e.preventDefault();e.stopPropagation();cancel.current=e.key==='Escape';e.currentTarget.blur();
    }
   }}/>}
  {failed&&<small role="alert">{locale==='th'?'บันทึกชื่อไม่สำเร็จ':'Could not save name'}</small>}
 </span>;
}
