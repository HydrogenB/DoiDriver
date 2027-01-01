import {integer, meters} from '../format';
import {t} from '../i18n';

type Sample = {distance:number; altitude:number|null; speed?:number|null};
type Bounds = {left:number; right:number; top:number; bottom:number};
type Label = {point:Sample; text:string; color:string; speed:boolean};
type SpeedRange = {min:number; max:number; fast:Sample};
const speedStops = {
  day:[[36,107,170],[0,126,95],[180,74,33]],
  night:[[132,185,255],[111,226,176],[255,167,108]],
};
export const speedKnown = (sample:Sample) => Number.isFinite(sample.speed) && sample.speed! >= 0;

export function speedRange(points:readonly Sample[]):SpeedRange|null {
  const speeds=points.filter(speedKnown);
  if (!speeds.length) return null;
  const [slow,fast]=extremes(speeds,point=>point.speed!);
  return {min:slow.speed!*3.6,max:fast.speed!*3.6,fast};
}

export function speedColor(kmh:number,dark:boolean,{min,max}:SpeedRange) {
  const fraction=Math.round(min)===Math.round(max) ? .5 : (kmh-min)/(max-min);
  return rampColor(fraction,dark);
}

function rampColor(fraction:number,dark:boolean) {
  const stops = dark ? speedStops.night : speedStops.day;
  const position = Math.min(1,Math.max(0,fraction))*2;
  const index = Math.min(1,Math.floor(position));
  const mix = position-index;
  return 'rgb('+stops[index].map((value,i)=>Math.round(value+(stops[index+1][i]-value)*mix)).join(',')+')';
}

export function drawSpeedKey(ctx:CanvasRenderingContext2D, {left,right}:Bounds,dark:boolean,{min,max}:SpeedRange) {
  const start = integer.format(min);
  const end = integer.format(max)+' '+t('profileKmh');
  if (Math.round(min)===Math.round(max)) {
    ctx.textAlign='right';
    ctx.fillStyle=rampColor(.5,dark);
    ctx.fillText(end,right,13);
    return;
  }
  const barWidth = Math.min(80,(right-left)*.32);
  const after = right-ctx.measureText(end).width;
  const begin = after-barWidth-7;
  const ramp = ctx.createLinearGradient(begin,0,begin+barWidth,0);
  for (const fraction of [0,.5,1]) ramp.addColorStop(fraction,rampColor(fraction,dark));
  ctx.textAlign='right';
  ctx.fillText(start,begin-7,13);
  ctx.textAlign='left';
  ctx.fillText(end,after,13);
  ctx.fillStyle=ramp;
  ctx.fillRect(begin,8,barWidth,4);
}

function extremes(points:readonly Sample[], value:(point:Sample)=>number):[Sample,Sample] {
  let low = points[0], high = low;
  for (const point of points) {
    if (value(point)<value(low)) low = point;
    if (value(point)>value(high)) high = point;
  }
  return [low,high];
}

export function drawProfileAnnotations(
  ctx:CanvasRenderingContext2D,bounds:Bounds, altitudes:readonly Sample[],range:SpeedRange|null,
  x:(point:Sample)=>number,y:(point:Sample)=>number,dark:boolean
) {
  const {left,right,top,bottom}=bounds;
  const ink = dark?'#ecfff5':'#17392f';
  const background = dark?'#173b2f':'#f9fffb';
  const [low, high]=extremes(altitudes,point=>point.altitude!);
  const elevationLabel = (point:Sample, key:'profileAltitude'|'low'|'high'):Label =>
    ({point,text:t(key)+' '+meters(point.altitude),color:ink,speed:false});
  const labels = low===high ? [elevationLabel(low,'profileAltitude')] :
    [elevationLabel(low,'low'),elevationLabel(high,'high')];
  if (range) {
    const {fast,max:kmh}=range;
    labels.push({point:fast,text:t('profileFastest')+' '+integer.format(kmh)+' '+t('profileKmh'),
      color:speedColor(kmh,dark,range),speed:true});
  }

  const boxes:{x:number;y:number;w:number;anchorX:number;anchorY:number;label:Label}[] = [];
  const h=18;
  ctx.textAlign='left';
  ctx.font='600 11px "Noto Sans Thai","Noto Sans",sans-serif';
  for (const label of labels) {
    const anchorX=x(label.point);
    const anchorY=Number.isFinite(label.point.altitude)?y(label.point):bottom;
    const w=ctx.measureText(label.text).width+10;
    const cols=[anchorX-w/2,anchorX+8,anchorX-w-8,left,right-w]
      .map(start=>Math.max(left,Math.min(right-w,start)));
    const rows=[anchorY-h-8,anchorY+8];
    for (let row=top; row<=bottom-h; row+=h+3) rows.push(row);
    const options = rows.flatMap(row=>cols.map(col=>({
      x:col,y:Math.max(top,Math.min(bottom-h,row)),w,anchorX,anchorY,label
    })));
    const connectorDistance = (box:typeof boxes[number]) => {
      const dx=Math.max(box.x-anchorX,anchorX-box.x-box.w,0);
      const dy=Math.max(box.y-anchorY,anchorY-box.y-h,0);
      return Math.hypot(dx,dy);
    };
    const fits=options.filter(box=>connectorDistance(box)>=4 &&
      boxes.every(placed=>box.x+box.w+3<=placed.x || placed.x+placed.w+3<=box.x ||
        box.y+h+3<=placed.y || placed.y+h+3<=box.y));
    const nearest=fits.sort((a,b)=>connectorDistance(a)-connectorDistance(b))[0];
    if (nearest) boxes.push(nearest);
  }
  ctx.lineWidth=1;
  for (const box of boxes) {
    const {label,anchorX,anchorY}=box;
    ctx.strokeStyle=label.color;
    ctx.beginPath();
    ctx.moveTo(anchorX,anchorY);
    ctx.lineTo(Math.max(box.x,Math.min(box.x+box.w,anchorX)),Math.max(box.y,Math.min(box.y+h,anchorY)));
    ctx.stroke();
    ctx.fillStyle=label.color;
    ctx.beginPath();
    ctx.arc(anchorX,anchorY,label.speed?2.4:3.1,0,Math.PI*2);
    ctx.fill();
  }
  for (const box of boxes) {
    ctx.fillStyle=background;
    ctx.beginPath();
    ctx.roundRect(box.x,box.y,box.w,h,4);
    ctx.fill();
    ctx.fillStyle=box.label.color;
    ctx.fillText(box.label.text,box.x+5,box.y+13);
  }
  return labels.map(label=>label.text);
}
