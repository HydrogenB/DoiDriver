import type {Kind} from './vehicle';

export type Point=[number,number,number];
type Face={points:Point[];material:string};
const paint='paint',tire='#19232c',windowGlass='#28465a',steel='#a6b7c4',lamp='#ff3426',white='#fffbeb';

// Local axes: right, forward, up. Every part is a closed solid.
function build(kind:Kind){
  const faces:Face[]=[];
  const face=(material:string,...points:Point[])=>faces.push({points,material});
  function join(mat:string,a:Point[],b:Point[]){
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length;
      face(mat,a[i],a[j],b[j],b[i]);
    }
  }
  // Stacked chamfered rectangles allow tapered windows, fenders and bodywork.
  function hull(mat:string,...levels:[number,number,number,number,number,number?][]){
    const rings=levels.map(([x,y,z,w,l,b=.05])=>{
      const a=w/2,c=l/2,r=Math.min(b,a*.9,c*.9);
      return [[-a+r,-c],[a-r,-c],[a,-c+r],[a,c-r],[a-r,c],[-a+r,c],[-a,c-r],[-a,-c+r]]
        .map(([u,v]):Point=>[x+u,y+v,z]);
    });
    face(mat,...rings[0].slice().reverse());
    for(let i=1;i<rings.length;i++)join(mat,rings[i-1],rings[i]);
    face(mat,...rings[rings.length-1]);
  }
  function box(mat:string,x:number,y:number,z:number,w:number,l:number,h:number,r=.04){
    hull(mat,[x,y,z-h/2,w,l,r],[x,y,z+h/2,w,l,r]);
  }
  function wheel(x:number,y:number,r:number,w:number){
    for(const [mat,radius,width] of [[tire,r,w],[steel,r*.61,w+.025],[tire,r*.32,w+.04]] as const){
      const ring=(side:number)=>Array.from({length:16},(_,i):Point=>{
        const angle=i*Math.PI/8;
        return [x+side*width/2,y+radius*Math.cos(angle),r+radius*Math.sin(angle)];
      });
      const a=ring(-1),b=ring(1);
      face(mat,...a.slice().reverse());join(mat,a,b);face(mat,...b);
    }
  }
  if(kind==='arrow'){
    // Faceted pointer with a raised central ridge and a contrasting bevel.
    const rim:Point[]=[[0,2.5,.25],[-1.86,-1.65,.25],[0,-.92,.25],[1.86,-1.65,.25]];
    const base:Point[]=rim.map(([x,y])=>[x,y,0]);
    const inset:Point[]=rim.map(([x,y])=>[x*.88,y*.87,.34]);
    join('#183338',base,rim);join(white,rim,inset);
    const peak:Point=[0,-.44,1.42];
    for(let i=0;i<4;i++)face(paint,inset[i],inset[(i+1)%4],peak);
    return faces;
  }
  if(kind==='sedan'||kind==='pickup'){
    const pickup=kind==='pickup';
    const rear=pickup?-2.24:-2.1;
    for(const s of [-1,1]){
      for(const y of [-1.36,1.34])wheel(s*1.025,y,.45,.38);
      box(tire,1.22*s,.86,1.12,.34,.22,.17);
      box(paint,1.24*s,.86,1.18,.32,.21,.1);
    }
    box(tire,0,0,.42,2.14,4.07,.39,.23);
    hull(paint,[0,0,.5,2.28,-2*rear-.1,.23],[0,0,.89,2.36,-2*rear,.22],
      [0,0,1.13,2.19,-2*rear-.18,.26]);
    const cy=pickup ? .5:-.13;
    hull(windowGlass,[0,cy,1.09,2.16,pickup?2.08:3.08,.17],
      [0,cy,pickup?1.86:1.69,1.85,pickup?1.45:1.76,.17]);
    const roof=pickup?1.87:1.71;
    hull(paint,[0,cy,roof-.06,1.94,pickup?1.58:1.92,.16],
      [0,cy,roof+.07,1.76,pickup?1.38:1.7,.17]);
    for(const s of [-1,1]){
      box(paint,s*1.01,cy,1.37,.14,.14,.62);
      box(lamp,s*.77,rear+.055,.91,.52,.22,.24);
      box(white,s*.8,-rear-.09,.95,.48,.23,.22);
      box(steel,s*1.155,-.3,.98,.07,.25,.065);
    }
    box(tire,0,rear+.045,.51,2.06,.19,.17);
    box(white,0,rear-.015,.77,.54,.06,.21);
    box(tire,0,-rear-.03,.82,.87,.16,.27);
    if(pickup){
      box(tire,0,-1.31,1.14,1.93,1.5,.07);
      for(const s of [-1,1])box(paint,s*1.015,-1.31,1.21,.18,1.67,.23);
      for(let i=-3;i<=3;i++)box('#41515c',i*.24,-1.32,1.185,.08,1.32,.035);
      box(paint,0,-2.085,1.17,2.12,.19,.27);
      box(tire,0,-2.19,1.17,.36,.07,.08);
      box(steel,0,-2.23,.55,2.23,.2,.13);
    }else{
      box(windowGlass,0,.12,1.788,1.34,.78,.045,.14);
      box(paint,0,-1.86,1.16,1.94,.29,.08);
    }
    return faces;
  }

  const sport=kind==='bigBike';
  const w=sport?1.37:1;
  wheel(0,-1.27,.54,sport ? .53:.32);wheel(0,1.29,.53,.3);
  box(tire,0,0,.65,.56,2.6,.57);
  hull(paint,[0,0,.55,.61,1.6],[0,.14,1.14,w,2.17,.32],[0,.32,1.44,w*.75,1.4,.19]);
  box(paint,0,1.34,1.01,.49,.84,.18,.16);
  box(tire,0,-.56,1.21,.82,1.36,.21,.19);
  hull(paint,[0,-1.29,1.04,.62,.85,.15],[0,-1.31,1.34,sport?1.04:.76,.81,.17]);
  box(lamp,0,-1.73,1.24,.56,.12,.17);
  box(white,0,-1.64,.94,.4,.11,.23);
  box(steel,.49,-1.14,.58,sport ? .33:.2,1.19,.23);
  box(tire,0,.86,1.48,1.88,.17,.15);
  if(sport)hull(windowGlass,[0,1.07,1.26,1.14,.82,.2],[0,.92,1.98,.72,.34,.1]);
  box(white,0,1.43,1.35,sport?1:.48,.17,.21);
  for(const s of [-1,1]){
    box(tire,s*.86,1.03,1.68,.3,.21,.22);
    box(tire,s*.48,-.22,.88,.31,.72,.66);
    box('#374758',s*.45,-.15,1.25,.27,.9,.34);
    hull(tire,[s*.77,.68,1.42,.28,.38],[s*.66,-.02,1.72,.34,.64],[s*.45,sport ? .14:-.22,2,.32,.42]);
    if(sport)box(paint,s*.64,.6,1.12,.26,.96,.54,.11);
  }
  hull('#293b48',[0,-.38,1.24,.75,.72,.19],[0,sport ? .06:-.23,2.04,1.15,.83,.22]);
  const y=sport ? .32:-.14;
  hull(paint,[0,y,1.97,.89,.87,.23],[0,y,2.39,1.09,1.07,.31],[0,y,2.67,.76,.76,.22]);
  box(windowGlass,0,y+.39,2.3,.98,.41,.29,.15);
  box(white,0,y,2.68,.16,.73,.03);
  return faces;
}
const meshes=new Map<Kind,Face[]>();
export function mesh(kind:Kind){
  if(!meshes.has(kind))meshes.set(kind,build(kind));
  return meshes.get(kind)!;
}
