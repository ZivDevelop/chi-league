import * as THREE from 'three';
import type { ElementId } from '@/data/elements';
export const SHAPES=['wall','sword','star','orb','ring','whip'] as const;
export type ShapeKind=typeof SHAPES[number];
export interface Sculpt { kind:ShapeKind; size:[number,number,number]; rotation:[number,number,number]; attach:'fighter'|'handL'|'handR'; bend:number; twist:number; taper:number; intensity:number; spin:number; endScale:number }
export function freshSculpt(kind:ShapeKind):Sculpt{return {kind,size:kind==='wall'?[3,2,.18]:kind==='sword'?[.35,1.6,.12]:[1.5,1.5,.25],rotation:[0,0,0],attach:kind==='sword'?'handR':'fighter',bend:0,twist:0,taper:0,intensity:1,spin:0,endScale:1};}
export function validSculpt(s:Sculpt):boolean {const n=(v:unknown,a:number,b:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;return !!s&&SHAPES.includes(s.kind)&&['fighter','handL','handR'].includes(s.attach)&&Array.isArray(s.size)&&s.size.length===3&&s.size.every(v=>n(v,.05,8))&&Array.isArray(s.rotation)&&s.rotation.length===3&&s.rotation.every(v=>n(v,-360,360))&&n(s.bend,-3,3)&&n(s.twist,-360,360)&&n(s.taper,0,.95)&&n(s.intensity,.1,3)&&n(s.spin,-720,720)&&n(s.endScale,.05,3);}
/** Authored geometry is independent of combat hitboxes. All deformation is seekable. */
export class ElementShape {
 readonly group=new THREE.Group();
 readonly material:THREE.ShaderMaterial;
 constructor(readonly sculpt:Sculpt,element:ElementId){
 const s=sculpt;let geometry:THREE.BufferGeometry;
 if(s.kind==='wall') {geometry=new THREE.BoxGeometry(1,1,1,32,24,2);geometry.translate(0,.5,0);}
 else if(s.kind==='orb')geometry=new THREE.SphereGeometry(.5,32,24);
 else if(s.kind==='ring')geometry=new THREE.TorusGeometry(.42,.08,12,64);
 else if(s.kind==='whip')geometry=new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0,0,0),new THREE.Vector3(-.3,.3,0),new THREE.Vector3(.3,.7,0),new THREE.Vector3(0,1,0)]),64,.055,10,false);
 else {const shape=new THREE.Shape();const pts=s.kind==='sword'?[[-.13,0],[-.13,.15],[-.5,.15],[-.5,.22],[-.18,.22],[-.18,.8],[0,1],[.18,.8],[.18,.22],[.5,.22],[.5,.15],[.13,.15],[.13,0]]:Array.from({length:10},(_,i)=>{const a=i*Math.PI/5+Math.PI/2,r=i%2?.22:.5;return [Math.cos(a)*r,Math.sin(a)*r];});pts.forEach((p,i)=>i?shape.lineTo(p[0],p[1]):shape.moveTo(p[0],p[1]));shape.closePath();geometry=new THREE.ExtrudeGeometry(shape,{depth:1,bevelEnabled:false,steps:24});geometry.translate(0,0,-.5);}
 const p=geometry.getAttribute('position');for(let i=0;i<p.count;i++){let x=p.getX(i),y=p.getY(i),z=p.getZ(i);x*=1-s.taper*Math.max(0,y);const a=s.twist*Math.PI/180*y,c=Math.cos(a),sn=Math.sin(a);const nx=x*c-z*sn;z=x*sn+z*c;x=nx+s.bend*y*y*.35;p.setXYZ(i,x*s.size[0],y*s.size[1],z*s.size[2]);}geometry.computeVertexNormals();geometry.computeBoundingSphere();
 const colors={fire:[0xff4514,0xffe48b],water:[0x097dbb,0xb9ffff],earth:[0x70432a,0xe0b76c],air:[0x74b3c4,0xe7ffff]};
 this.material=new THREE.ShaderMaterial({transparent:element!=='earth',depthWrite:element==='earth',side:THREE.DoubleSide,blending:element==='fire'?THREE.AdditiveBlending:THREE.NormalBlending,uniforms:{time:{value:0},height:{value:s.size[1]},wall:{value:s.kind==='wall'?1:0},strength:{value:s.intensity},low:{value:new THREE.Color(colors[element][0])},high:{value:new THREE.Color(colors[element][1])},kind:{value:['fire','water','earth','air'].indexOf(element)}},vertexShader:`varying vec3 point; uniform float time; uniform int kind; uniform float height; uniform float wall; void main(){point=position;vec3 p=position;float wave=sin(p.y*12.0+p.x*8.0-time*5.0)*sin(p.z*9.0+time*3.0);if(kind==0){p.x+=wave*.035;p.y+=wall*pow(clamp(p.y/height,0.0,1.0),3.0)*(.12*sin(p.x*18.0-time*4.0)+.08*sin(p.x*31.0+time*3.0));} if(kind==1)p.z+=wave*.025;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);}`,fragmentShader:`varying vec3 point;uniform float time;uniform float strength;uniform vec3 low;uniform vec3 high;uniform int kind;uniform float height;uniform float wall;void main(){float f=sin(point.x*19.0+sin(point.y*9.0-time*4.0)*2.0+point.z*11.0)*.5+.5;float g=sin(point.y*22.0-time*6.0+sin(point.x*12.0))* .5+.5;float a=.8;if(kind==0){a=.12+.75*f*g;a*=1.0-wall*smoothstep(.65,1.0,point.y/height)*(1.0-f);if(wall>.5&&point.y/height>.78+.22*f)discard;}if(kind==1)a=.55+.25*f;if(kind==2){a=1.0;f=floor(f*4.0)/4.0;}if(kind==3)a=.08+.55*pow(g,8.0);gl_FragColor=vec4(mix(low,high,f*g)*strength,a);}`});
 this.group.add(new THREE.Mesh(geometry,this.material));this.group.rotation.set(...s.rotation.map(v=>v*Math.PI/180) as [number,number,number]);
 }
 seek(age:number,progress:number){this.material.uniforms.time.value=age;this.group.rotation.z=(this.sculpt.rotation[2]+age*this.sculpt.spin)*Math.PI/180;this.group.scale.setScalar(1+(this.sculpt.endScale-1)*progress);}
}
