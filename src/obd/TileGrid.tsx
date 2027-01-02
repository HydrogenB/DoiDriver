import {useState,type ReactNode} from 'react';
import {DndContext,KeyboardSensor,MouseSensor,TouchSensor,useSensor,useSensors} from '@dnd-kit/core';
import {arraySwap,rectSwappingStrategy,SortableContext,sortableKeyboardCoordinates,useSortable} from '@dnd-kit/sortable';
import {locale} from '../i18n';
import {isTemperature,type Tile} from './signals';

const l=(th:string,en:string)=>locale==='th'?th:en;
export type Card={id:Tile;title:string;content:ReactNode;tone?:string;trend?:string};
export type TileLayout={order:Tile[];onReorder?:(next:Tile[])=>void};

function tileProps({id,tone,trend}:Card){
 return {className:'telemetry-card','data-metric':id,'data-tone':tone,'data-trend':trend};
}

function GridCard({card,selected,pick}:{card:Card;selected:boolean;pick?:()=>void}){
 const {id,title,content}=card;
 const {attributes,listeners,setNodeRef,setActivatorNodeRef,transform,transition,isDragging}=useSortable({id,disabled:!pick});
 return <section ref={setNodeRef} {...tileProps(card)}
   data-dragging={isDragging} data-selected={selected}
   style={{transform:transform?`translate3d(${transform.x}px,${transform.y}px,0)`:undefined,transition}}>
   <h4>{title}</h4>
   {content}
   {pick&&<button type="button" ref={setActivatorNodeRef} className="tile-move" {...attributes} {...listeners}
    aria-label={l('ย้าย','Move')+' '+title} aria-pressed={selected||isDragging}
    onClick={pick} onContextMenu={e=>e.preventDefault()}>
    <svg viewBox="0 0 12 16" aria-hidden="true" width="12" height="16" fill="currentColor">
     <circle cx="3" cy="3" r="1.4"/><circle cx="9" cy="3" r="1.4"/>
     <circle cx="3" cy="8" r="1.4"/><circle cx="9" cy="8" r="1.4"/>
     <circle cx="3" cy="13" r="1.4"/><circle cx="9" cy="13" r="1.4"/>
    </svg>
   </button>}
 </section>;
}

export function TileGrid({cards,order,onReorder}:TileLayout & {cards:Card[]}){
 const visible=order.flatMap(id=>cards.filter(card=>card.id===id));
 if(onReorder)return <ReorderGrid visible={visible} order={order} onReorder={onReorder}/>;
 return <>{[true,false].map(thermal=>{
  const items=visible.filter(card=>isTemperature(card.id)===thermal);
  return items.length?<div key={String(thermal)} {...groupProps(thermal)}>
   {items.map(card=><section key={card.id} {...tileProps(card)}><h4>{card.title}</h4>{card.content}</section>)}
  </div>:null;
 })}</>;
}

function groupProps(thermal:boolean){
 return {className:thermal?'temperature-row':'telemetry-cards',role:'group',
  'aria-label':thermal?l('อุณหภูมิ','Temperatures'):l('ข้อมูลการขับ','Driving data')};
}

function ReorderGrid({visible,order,onReorder}:Required<TileLayout> & {visible:Card[]}){
 const [picked,pick]=useState<Tile>();
 const sensors=useSensors(
  useSensor(MouseSensor,{activationConstraint:{distance:5}}),
  useSensor(TouchSensor,{activationConstraint:{delay:260,tolerance:8}}),
  useSensor(KeyboardSensor,{coordinateGetter:sortableKeyboardCoordinates})
 );
 function swap(a:Tile,b:Tile){
  pick(undefined);
  if(a===b||isTemperature(a)!==isTemperature(b)||![a,b].every(id=>visible.some(c=>c.id===id)))return;
  // Swap the two slots in the full order so hidden or unsupported tiles keep theirs.
  onReorder(arraySwap(order,order.indexOf(a),order.indexOf(b)));
 }
 function group(thermal:boolean){
  const items=visible.filter(card=>isTemperature(card.id)===thermal);
  if(!items.length)return null;
  const ids=items.map(card=>card.id);
  const selected=ids.length>1&&picked&&ids.includes(picked)?picked:undefined;
  return <DndContext sensors={sensors} onDragStart={()=>pick(undefined)}
   accessibility={{screenReaderInstructions:{draggable:l(
    'กดเว้นวรรคเพื่อเลือก ใช้ปุ่มลูกศรย้าย แล้วกดเว้นวรรคเพื่อวาง',
    'Press Space to pick up, move with arrow keys, then press Space to drop.')}}}
   onDragEnd={({active,over})=>{if(over)swap(active.id as Tile,over.id as Tile);}}>
   <SortableContext items={ids} strategy={rectSwappingStrategy}>
    <div {...groupProps(thermal)}>
     {items.map(card=><GridCard key={card.id} card={card} selected={selected===card.id}
      pick={ids.length<2?undefined:()=>selected?swap(selected,card.id):pick(card.id)}/>)}
    </div>
   </SortableContext>
   {selected&&<button type="button" className="tile-cancel" onClick={()=>pick(undefined)}>
    {l('แตะอีกกล่องเพื่อสลับตำแหน่ง · ยกเลิก','Tap another tile to swap · Cancel')}
   </button>}
 </DndContext>;
 }
 return <>{group(true)}{group(false)}</>;
}
