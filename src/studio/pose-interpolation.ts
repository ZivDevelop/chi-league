import { Euler, Quaternion } from 'three';
import { JOINTS, rigRotation, type Pose } from '@/render/poses';
/** TransformControls can represent nearby orientations with very different Euler angles.
 * Interpolate orientations in rig space so a falling target cannot take an accidental
 * full turn across an angle wrap or Euler gimbal boundary. */
export function interpolateTargetPose(a:Pose,b:Pose,t:number):Pose {
 if(t<=0)return structuredClone(a);
 if(t>=1)return structuredClone(b);
 const pose:Pose={};
 for(const joint of JOINTS){
  const from=new Quaternion().setFromEuler(new Euler(...rigRotation(joint,a[joint]??[0,0,0])));
  const to=new Quaternion().setFromEuler(new Euler(...rigRotation(joint,b[joint]??[0,0,0])));
  const rotation=new Euler().setFromQuaternion(from.slerp(to,t),'XYZ');
  pose[joint]=rigRotation(joint,[rotation.x,rotation.y,rotation.z]);
 }
 return pose;
}
