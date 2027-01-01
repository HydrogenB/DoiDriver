export type Vec=[number,number,number];
const rad=Math.PI/180;
const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Vec,b:Vec):Vec=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=(v:Vec)=>v.map(n=>n/Math.hypot(...v)) as Vec;
export const wrap=(a:number)=>(a%360+360)%360;
export const angularDelta=(from:number,to:number)=>wrap(to-from+180)-180;

// Earth up expressed in the phone's natural axes, independent of magnetic yaw.
export function upVector(beta:number,gamma:number):Vec{
 const c=Math.cos(beta*rad);
 return [-c*Math.sin(gamma*rad),Math.sin(beta*rad),c*Math.cos(gamma*rad)];
}
export function mount(up:Vec,angle:number){
 const a=angle*rad;
 const right:Vec=[Math.cos(a),-Math.sin(a),0];
 const f=cross(up,right);
 if(Math.hypot(...f)<.25)return null;
 const forward=unit(f);
 return {forward,right:cross(forward,up),up};
}
export function attitude(up:Vec,zero:NonNullable<ReturnType<typeof mount>>){
 const pitch=Math.asin(Math.min(1,Math.max(-1,dot(up,zero.forward))))/rad;
 const roll=Math.atan2(-dot(up,zero.right),dot(up,zero.up))/rad;
 return {pitch,roll};
}

// Integrate gyro body rates briefly, then correct against orientation samples.
export function predict(up:Vec,rates:Vec,dt:number){
 const change=cross(up,rates);
 return unit(up.map((v,i)=>v+change[i]*dt*rad) as Vec);
}
export function correct(up:Vec,observed:Vec){
 if(dot(up,observed)<.7)return observed;
 return unit(up.map((v,i)=>v*.82+observed[i]*.18) as Vec);
}
export function azimuth(alpha:number,beta:number,gamma:number,axis:Vec){
 const [b,g]=[beta,gamma].map(v=>v*rad);
 const x=Math.cos(g)*axis[0]+Math.sin(g)*axis[2];
 const y=Math.cos(b)*axis[1]+Math.sin(b)*(Math.sin(g)*axis[0]-Math.cos(g)*axis[2]);
 if(Math.hypot(x,y)<.15)return null;
 return wrap(Math.atan2(x,y)/rad-alpha);
}
