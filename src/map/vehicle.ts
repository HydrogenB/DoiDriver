export const kinds=['arrow','sedan','pickup','motorcycle','bigBike'] as const;
export const paints={auto:'',emerald:'#009965',ocean:'#237bff',coral:'#f43c32',sunrise:'#ffae00',tangerine:'#ff7029',violet:'#8c5aff',pink:'#ef509b',snow:'#f5f8fc',carbon:'#414954'};
export type Kind=typeof kinds[number];
export type Paint=keyof typeof paints;
type Selection={kind:Kind;paint:Paint};
const key='doidriver-marker-v1';
function read():Selection{
  try{
    const value=JSON.parse(window.localStorage.getItem(key)??'null');
    if(kinds.includes(value?.kind)&&typeof value.paint==='string'&&Object.hasOwn(paints,value.paint))return value;
  }catch{ /* Local storage may be disabled. */ }
  return {kind:'arrow',paint:'auto'};
}
export let vehicle=read();
export function chooseVehicle(value:Selection){
  vehicle=value;
  try{window.localStorage.setItem(key,JSON.stringify(value));}catch{ /* Keep this session's choice. */ }
}
export function color(paint:Paint){
  return paints[paint] || (document.documentElement.dataset.theme==='dark'?'#00815d':'#237bff');
}

// The live SVG and the offline canvas share a north-facing 64-unit drawing.
type Layer=[fill:string,d:string,stroke?:string,width?:number];
const ink='#122833',glass='#294754',shine='#ffffff88',shade='#00162d42',body='currentColor';
function shell(d:string):Layer[]{
  return [[body,d,'white',5],[body,d,ink,1.8]];
}
const mirrors:Layer[]=[[ink,'M18 21L11 24V27L18 26M46 21L53 24V27L46 26']];
const lamps:Layer[]=[['#fffbe1','M20 11L22 7L29 6L26 10ZM44 11L42 7L35 6L38 10Z'],['#ff453b','M19 53H27V57H21ZM45 53H37V57H43Z',ink,1]];
const windscreen:Layer[]=[[ink,'M19 20Q32 14 45 20L42 29Q32 26 22 29Z'],[glass,'M21 21Q32 16 43 21L41 26H23Z'],[shine,'M24 21L30 19L25 26H23Z']];
const tires:Layer[]=[[ink,'M28 15V6Q32 1 36 6V15ZM27 46H37V57Q32 62 27 57Z','white',3]];
const bars:Layer[]=[[ink,'M30 22L12 17L10 22L28 26ZM34 22L52 17L54 22L36 26Z','white',2],[ink,'M16 20L13 12H10L11 16ZM48 20L51 12H54L53 16Z']];
export const artwork:Record<Kind,Layer[]>={
  arrow:[
    [body,'M29 6Q32 0 35 6L56 53Q58 59 52 57L32 48L12 57Q6 59 8 53Z','white',4],
    [shade,'M32 7L54 55L32 45Z'],[shine,'M32 7L32 45L11 55Z'],
    [body,'M32 17L32 43L16 50Z'],['#ffffffef','M32 15L34 37L32 41L30 37Z']
  ],
  sedan:[
    ...mirrors,...shell('M17 17Q17 4 27 4H37Q47 4 47 17V49Q47 60 37 60H27Q17 60 17 49Z'),
    [shade,'M42 8Q47 11 46 31V52L41 57Z'],...windscreen,
    [ink,'M19 25L22 32V41L19 46ZM45 25L42 32V41L45 46ZM23 43Q32 46 41 43L44 50Q32 54 20 50Z'],
    [shine,'M24 31L39 30L25 34V41H24Z'],...lamps
  ],
  pickup:[
    ...mirrors,...shell('M16 10Q16 4 22 4H42Q48 4 48 10V57Q48 60 45 60H19Q16 60 16 57Z'),
    [shade,'M42 7H46V55H42Z'],...windscreen,
    [shine,'M20 14V12H42V14ZM22 30H42V32H22Z'],
    [ink,'M19 36H45V56H19Z'],[glass,'M21 38H43V54H21Z'],
    [ink,'M24 39H26V53H24ZM29 39H31V53H29ZM34 39H36V53H34ZM39 39H41V53H39Z'],
    ['#ff4433','M17 53H20V58H17ZM44 53H47V58H44Z']
  ],
  motorcycle:[
    ...tires,...bars,...shell('M25 16Q32 10 39 16L42 25L38 32L41 47Q41 55 32 55Q23 55 23 47L26 32L22 25Z'),
    ['#fffbe4','M26 18Q32 13 38 18L36 21H28Z'],
    [shade,'M25 25H39L35 31H29Z'],[ink,'M27 35Q32 31 37 35L38 47Q32 51 26 47Z'],
    [shine,'M27 36H36V38H27Z'],['#ff4e41','M28 51H36V54H28Z']
  ],
  bigBike:[
    ...tires,...bars,...shell('M24 12L32 7L40 12L47 25L44 38L38 41L40 48L32 56L24 48L26 41L20 38L17 25Z'),
    [ink,'M25 15Q32 11 39 15L37 23H27ZM20 30L27 36L24 39L20 36ZM44 30L37 36L40 39L44 36ZM26 39L32 36L38 39L36 48H28Z'],
    ['#fffbe1','M20 23L27 26L26 29ZM44 23L37 26L38 29Z'],
    [shine,'M29 25H35L37 32L32 35L27 32Z'],[ink,'M39 42H44V54H39Z','white',1.5],
    ['#ff4c34','M28 49H36L32 54Z']
  ]
};

export function drawVehicle(ctx:CanvasRenderingContext2D,x:number,y:number,size:number,bearing=0){
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(bearing*Math.PI/180);
  ctx.scale(size/64,size/64);
  ctx.translate(-32,-32);
  ctx.lineJoin='round';
  for(const [fill,d,stroke,width] of artwork[vehicle.kind]){
    const path=new Path2D(d);
    ctx.fillStyle=fill===body?color(vehicle.paint):fill;
    ctx.fill(path);
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width??1;ctx.stroke(path);}
  }
  ctx.restore();
}
