import * as THREE from 'three';
import { fire, matter, paletteOf } from './materials';
import type { ElementId } from '@/data/elements';

/** A complete revolution with zero angular speed at both endpoints. */
export function dodgeMotion(progress: number) {
  const t=THREE.MathUtils.clamp(progress,0,1);
  const eased=t*t*(3-2*t);
  return {angle:eased*Math.PI*2, lift:Math.sin(Math.PI*t)*0.65,
    tuck:Math.sin(Math.PI*t)**0.65};
}

/** Reusable, element-specific orbit around the flipping body; no per-frame allocation. */
export class DodgeAura {
  readonly group=new THREE.Group();
  private readonly pieces:THREE.Mesh[]=[];
  constructor(private readonly element:ElementId) {
    const p=paletteOf(element);
    if(element==='earth') {
      for(let i=0;i<12;i++) {
        const rock=new THREE.Mesh(new THREE.IcosahedronGeometry(0.055+(i%3)*0.02,1),matter(i%2?p.mid:p.core));
        rock.position.set(Math.sin(i*2.4)*0.25,Math.cos(i/12*Math.PI*2)*0.83,Math.sin(i/12*Math.PI*2)*0.83);
        rock.scale.set(0.8,1.2,0.7);this.pieces.push(rock);this.group.add(rock);
      }
    } else {
      for(let i=0;i<3;i++) {
        const points:THREE.Vector3[]=[];
        for(let j=0;j<=48;j++) {
          const u=j/48, a=u*Math.PI*1.65+i*2.1;
          points.push(new THREE.Vector3((i-1)*0.16+Math.sin(a*2)*0.045,Math.cos(a)*0.86,Math.sin(a)*0.86));
        }
        const ribbon=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),64,
          element==='water'?0.045:element==='fire'?0.032:0.015,8,false),fire(i===0?p.core:p.mid,0.65));
        this.pieces.push(ribbon);this.group.add(ribbon);
      }
    }
    this.group.visible=false;
  }
  update(progress:number, lift:number, active:boolean):void {
    this.group.visible=active;
    if(!active)return;
    const t=THREE.MathUtils.clamp(progress,0,1), fade=Math.sin(Math.PI*t);
    this.group.position.y=0.95+lift;
    this.group.rotation.x=t*Math.PI*2;
    this.group.scale.setScalar(0.85+fade*0.2);
    this.pieces.forEach((mesh,i)=>{
      if(this.element==='earth') {mesh.rotation.set(t*7+i,t*5,i);mesh.scale.setScalar(0.2+fade*0.8)}
      else (mesh.material as THREE.Material).opacity=fade*(i===0?0.8:0.45);
    });
  }
}
