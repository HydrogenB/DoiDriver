import {useEffect,useRef,type PointerEvent} from 'react';
import {t} from './i18n';

type Props = {
  start:number; end:number; value:number; clock:string; keyboardStep:number;
  pause:()=>void; seek:(ms:number,dragging:boolean)=>void; finish:()=>void;
};
type Gesture = {
  id:number; x:number; y:number; left:number; width:number;
  active:boolean; scrolling:boolean; next:number;
};

export function ReplayTimeline({start,end,value,clock,keyboardStep,pause,seek,finish}:Props){
  const track=useRef<HTMLDivElement>(null);
  const gesture=useRef<Gesture|null>(null);
  const frame=useRef(0);
  const cancelFrame=()=>{cancelAnimationFrame(frame.current);frame.current=0;};
  useEffect(()=>()=>cancelAnimationFrame(frame.current),[]);

  function timeAt(pointer:Gesture,x:number){
    const fraction=Math.max(0,Math.min(1,(x-pointer.left)/Math.max(1,pointer.width)));
    return Math.round(start+fraction*(end-start));
  }
  function move(event:PointerEvent<HTMLInputElement>){
    const pointer=gesture.current;
    if(pointer?.id!==event.pointerId||pointer.scrolling)return;
    if(!pointer.active){
      const dx=Math.abs(event.clientX-pointer.x),dy=Math.abs(event.clientY-pointer.y);
      if(dy>7&&dy>dx){pointer.scrolling=true;return;}
      if(dx<=7||dx<=dy)return;
      pointer.active=true;
      pause();
    }
    pointer.next=timeAt(pointer,event.clientX);
    if(frame.current)return;
    frame.current=requestAnimationFrame(()=>{
      frame.current=0;
      if(gesture.current===pointer)seek(pointer.next,true);
    });
  }
  function endGesture(event:PointerEvent<HTMLInputElement>){
    const pointer=gesture.current;
    if(pointer?.id!==event.pointerId)return;
    gesture.current=null;
    cancelFrame();
    if(event.type==='pointerup'&&!pointer.scrolling){
      if(!pointer.active)pause();
      seek(timeAt(pointer,event.clientX),false);
    }else if(pointer.active)finish();
  }

  const position=(value-start)/(end-start)*100+'%';
  return <div className="replay-timeline">
    <div ref={track} className="timeline-track" aria-hidden="true">
      <span className="timeline-played" style={{width:position}}/>
      <span className="timeline-thumb" style={{left:position}}/>
    </div>
    <input type="range" aria-label={t('replay')} aria-valuetext={clock}
      min={start} max={end} step={1} value={Math.round(value)}
      onChange={event=>{pause();seek(event.target.valueAsNumber,false);}}
      onKeyDown={event=>{
        const direction=event.key==='ArrowRight'||event.key==='ArrowUp'?1:
          event.key==='ArrowLeft'||event.key==='ArrowDown'?-1:0;
        if(!direction)return;
        event.preventDefault();
        pause();
        seek(Math.max(start,Math.min(end,Math.round(value+direction*keyboardStep))),false);
      }}
      onPointerDown={event=>{
        if(!event.isPrimary||event.button!==0||gesture.current||!track.current)return;
        event.preventDefault();
        event.currentTarget.focus({preventScroll:true});
        event.currentTarget.setPointerCapture(event.pointerId);
        const {left,width}=track.current.getBoundingClientRect();
        const pointer={id:event.pointerId,x:event.clientX,y:event.clientY,left,width,
          active:event.pointerType==='mouse',scrolling:false,next:value};
        gesture.current=pointer;
        if(pointer.active){
          pause();
          seek(timeAt(pointer,event.clientX),false);
        }
      }}
      onPointerMove={move} onPointerUp={endGesture} onPointerCancel={endGesture} onLostPointerCapture={endGesture}/>
  </div>;
}
