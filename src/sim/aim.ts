export interface AimPoint {x:number;y:number;z:number}

/** Low ballistic solution for lobs; straight attacks converge from their actual muzzle. */
export function launchVelocity(from:AimPoint,to:AimPoint,speed:number,gravity=0,yawSpread=0):AimPoint {
  const dx=to.x-from.x,dz=to.z-from.z,dy=to.y-from.y,d=Math.max(.001,Math.hypot(dx,dz));
  let pitch=Math.atan2(dy,d);
  if(gravity>0){
    const v2=speed*speed,disc=v2*v2-gravity*(gravity*d*d+2*dy*v2);
    if(disc>=0)pitch=Math.atan((v2-Math.sqrt(disc))/(gravity*d));
  }
  const yaw=Math.atan2(dx,-dz)+yawSpread,horizontal=Math.cos(pitch)*speed;
  return {x:Math.sin(yaw)*horizontal,y:Math.sin(pitch)*speed,z:-Math.cos(yaw)*horizontal};
}
