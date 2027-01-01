import type {CustomLayerInterface, Map as MapView, MercatorCoordinate} from 'maplibre-gl';
import {mesh} from './models';
import {vehicle,color,type Kind} from './vehicle';

type Position = {lon:number;lat:number;heading?:number|null};
type GL = WebGLRenderingContext | WebGL2RenderingContext;
const vertexSource=`attribute vec3 vertex;
attribute vec3 shade;
uniform mat4 transform;
uniform vec3 bodyPaint;
varying vec3 surface;
void main() {
  gl_Position = transform * vec4(vertex, 1.0);
  surface = shade.r < 0.0 ? bodyPaint * shade.g + shade.b : shade;
}`;
const fragmentSource=`precision mediump float;
varying vec3 surface;
void main() { gl_FragColor = vec4(surface, 1.0); }`;

function createProgram(gl:GL){
  const program=gl.createProgram()!;
  for(const [type,source] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]] as const){
    const shader=gl.createShader(type)!;
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){
      const message=gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      gl.deleteProgram(program);
      throw Error(message||'Vehicle shader compilation failed');
    }
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
    const message=gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw Error(message||'Vehicle program linking failed');
  }
  return program;
}

function rgb(hex:string){
  const value=parseInt(hex.slice(1),16);
  return [(value>>16)/255,((value>>8)&255)/255,(value&255)/255];
}

function vertices(kind:Exclude<Kind,'arrow'>){
  const data:number[]=[];
  for(const {points,material} of mesh(kind)){
    const a=points[0];
    for(let i=1;i<points.length-1;i++){
      const b=points[i],c=points[i+1];
      const u=b.map((v,k)=>v-a[k]),v=c.map((value,k)=>value-a[k]);
      const x=u[1]*v[2]-u[2]*v[1],y=u[2]*v[0]-u[0]*v[2],z=u[0]*v[1]-u[1]*v[0];
      const length=Math.hypot(x,y,z);
      if(!length)continue;
      // Some solid parts have opposing winding. Keep both sides and soften the light.
      const light=Math.abs((.35*x+.45*y+.82*z)/length);
      const diffuse=.48+.50*light, gloss=.13*light**8;
      const shade=material==='paint'?[-1,diffuse,gloss]:rgb(material).map(c=>c*diffuse+gloss*.35);
      for(const point of [a,b,c])data.push(...point,...shade);
    }
  }
  return new Float32Array(data);
}

export function vehicleLayer(getPosition:()=>Position|null|undefined, coordinate:typeof MercatorCoordinate):CustomLayerInterface{
  let map:MapView;
  let program:WebGLProgram;
  let vertex:number,shade:number;
  let projection:WebGLUniformLocation|null,paint:WebGLUniformLocation|null;
  const buffers=new Map<Kind,{buffer:WebGLBuffer;count:number}>();
  const transform=new Float32Array(16);
  return {
    id:'vehicle-3d',
    type:'custom',
    renderingMode:'3d',
    onAdd(view,gl){
      map=view;
      program=createProgram(gl);
      vertex=gl.getAttribLocation(program,'vertex');
      shade=gl.getAttribLocation(program,'shade');
      projection=gl.getUniformLocation(program,'transform');
      paint=gl.getUniformLocation(program,'bodyPaint');
    },
    render(gl,input){
      const position=getPosition();
      if(!position)return;
      const {kind}=vehicle;
      if (kind==='arrow') return;
      let object=buffers.get(kind);
      if(!object){
        const data=vertices(kind);
        const buffer=gl.createBuffer();
        if(!buffer)return;
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
        gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
        object={buffer,count:data.length/6};
        buffers.set(kind,object);
      }
      const lngLat:[number,number]=[position.lon,position.lat];
      const ground=map.queryTerrainElevation(lngLat)??0;
      const unit=66/(5*512*2**map.getZoom());
      const origin=coordinate.fromLngLat(lngLat,ground);
      // Add a small lift so the footprint doesn't fight the terrain's depth samples.
      origin.z+=unit*.18;
      const heading=(position.heading??0)*Math.PI/180;
      const cos=Math.cos(heading),sin=Math.sin(heading);
      const matrix=input.defaultProjectionData.mainMatrix;
      for(let i=0;i<4;i++){
        transform[i]=unit*(matrix[i]*cos+matrix[i+4]*sin);
        transform[i+4]=unit*(matrix[i]*sin-matrix[i+4]*cos);
        transform[i+8]=unit*matrix[i+8];
        transform[i+12]=matrix[i]*origin.x+matrix[i+4]*origin.y+matrix[i+8]*origin.z+matrix[i+12];
      }
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER,object.buffer);
      gl.enableVertexAttribArray(vertex);
      gl.enableVertexAttribArray(shade);
      gl.vertexAttribPointer(vertex,3,gl.FLOAT,false,24,0);
      gl.vertexAttribPointer(shade,3,gl.FLOAT,false,24,12);
      gl.uniformMatrix4fv(projection,false,transform);
      gl.uniform3fv(paint,rgb(color(vehicle.paint)));
      gl.disable(gl.CULL_FACE);
      gl.drawArrays(gl.TRIANGLES,0,object.count);
      gl.disableVertexAttribArray(vertex);
      gl.disableVertexAttribArray(shade);
    },
    onRemove(_view,gl){
      for(const {buffer} of buffers.values())gl.deleteBuffer(buffer);
      buffers.clear();
      gl.deleteProgram(program);
    }
  };
}
