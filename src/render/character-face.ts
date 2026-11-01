import * as THREE from 'three';
import { tailored } from './costume-geometry';

/** Compact sculpted face: broad jaw, flattened facial plane, recessed eyes and a real nose. */
export function characterFace(parent:THREE.Group,skin:THREE.Material,hair:THREE.Material,covered:boolean):void {
  const add=(g:THREE.BufferGeometry,m:THREE.Material,x=0,y=0,z=0)=>{
    const mesh=new THREE.Mesh(g,m);mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
  };
  const ellipsoid=(x:number,y:number,z:number,w:number,h:number,d:number,m:THREE.Material)=>{
    const g=new THREE.SphereGeometry(1,16,12);g.scale(w,h,d);return add(g,m,x,y,z);
  };
  const line=(points:number[][],radius:number,m:THREE.Material)=>add(new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(p[0],p[1],p[2]))),12,radius,5,false),m);
  const head=tailored([{y:0.065,w:0.039,d:0.049,z:-0.018},{y:0.085,w:0.066,d:0.064,z:-0.012},
    {y:0.12,w:0.086,d:0.079},{y:0.17,w:0.093,d:0.087},{y:0.22,w:0.092,d:0.087},
    {y:0.265,w:0.087,d:0.082},{y:0.305,w:0.068,d:0.067},{y:0.325,w:0.036,d:0.042},{y:0.33,w:0,d:0}]);
  const p=head.getAttribute('position');
  // Flatten the front half into facial planes, then sculpt cheeks and eye sockets.
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    if(z>=0)continue;
    const front=THREE.MathUtils.smoothstep(-z,0.018,0.06);
    const plane=-Math.sqrt(Math.max(0,-z))*0.30;
    const socket=0.007*Math.exp(-((((y-0.207)/0.012))**2))*Math.exp(-((((Math.abs(x)-0.039)/0.022))**2));
    const cheek=-0.008*Math.exp(-((((y-0.17)/0.024))**2))*Math.exp(-((((Math.abs(x)-0.06)/0.02))**2));
    p.setZ(i,THREE.MathUtils.lerp(z,plane,front)+socket+cheek);
  }
  head.computeVertexNormals();add(head,skin).name='sculpted-face';
  const whites=new THREE.MeshStandardMaterial({color:0xcfc8ac,roughness:0.75});
  const iris=new THREE.MeshStandardMaterial({color:0x352c21,roughness:0.7});
  const lip=new THREE.MeshStandardMaterial({color:0x885f49,roughness:0.95});
  for(const s of [-1,1]) {
    ellipsoid(s*0.092,0.18,0.003,0.014,0.026,0.016,skin);
    ellipsoid(s*0.039,0.206,-0.084,0.018,0.006,0.004,whites);
    ellipsoid(s*0.038,0.206,-0.088,0.006,0.0055,0.0025,iris);
    line([[s*0.02,0.211,-0.087],[s*0.038,0.214,-0.088],[s*0.057,0.209,-0.08]],0.003,skin);
    line([[s*0.02,0.225,-0.087],[s*0.041,0.231,-0.087],[s*0.063,0.221,-0.077]],0.004,hair);
  }
  const nose=tailored([{y:0.148,w:0.014,d:0.011,z:-0.091},{y:0.159,w:0.017,d:0.017,z:-0.099},
    {y:0.174,w:0.012,d:0.020,z:-0.096},{y:0.212,w:0.007,d:0.009,z:-0.084}]);
  add(nose,skin);
  line([[-0.025,0.123,-0.083],[0,0.121,-0.091],[0.025,0.123,-0.083]],0.0018,lip);
  if(!covered) {
    // A swept cap with tapered locks gives hair actual volume at the temples and nape.
    const cap=tailored([{y:0.248,w:0.091,d:0.087,z:0.01},{y:0.289,w:0.093,d:0.086},
      {y:0.328,w:0.074,d:0.068},{y:0.353,w:0.03,d:0.034},{y:0.35,w:0,d:0}]);
    add(cap,hair).name='swept-hair';
    for(let i=0;i<7;i++) {
      const x=-0.077+i*0.023;
      line([[x,0.262,-0.071],[x-0.007,0.303,-0.077],[x+0.026,0.341,-0.019],[x+0.029,0.318,0.055]],0.009,hair);
    }
    for(const s of [-1,1])ellipsoid(s*0.085,0.246,0.018,0.013,0.046,0.06,hair);
  }
}
