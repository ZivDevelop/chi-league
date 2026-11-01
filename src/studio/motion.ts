import * as THREE from 'three';
import type { EffectTrack } from './model';
export interface EffectMotion { yaw:number; pitch:number; facePath:boolean; lengthEnd:number }
export const freshMotion=():EffectMotion=>({yaw:0,pitch:0,facePath:false,lengthEnd:1});
/** Local forward is -Z; endpoint and aim remain independent unless facePath is on. */
export function applyEffectMotion(group:THREE.Group,e:EffectTrack,t:number){
 const m=e.motion;if(!m)return;
 const aim=new THREE.Quaternion().setFromEuler(new THREE.Euler(m.pitch*Math.PI/180,-m.yaw*Math.PI/180,0,'YXZ'));
 const delta=new THREE.Vector3(...e.to).sub(new THREE.Vector3(...e.from));
 if(m.facePath&&delta.lengthSq()>1e-10)aim.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,-1),delta.normalize()));
 group.quaternion.multiply(aim);
 const length=1+(m.lengthEnd-1)*t;
 group.scale.z*=length;
}
