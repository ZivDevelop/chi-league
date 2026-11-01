import type { Appearance } from '@/data/appearance';
import * as THREE from 'three';
import { PALETTE } from './materials';
import { tailored, drape, drapePoint, forged, textile, type Profile } from './costume-geometry';
import { characterFace } from './character-face';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface Rig {
  appearanceMaterials: Record<'skin'|'armor'|'cloth'|'trim',THREE.MeshStandardMaterial>;
  root: THREE.Group; body: THREE.Group; hips: THREE.Group; spine: THREE.Group; neck: THREE.Group;
  shoulderL: THREE.Group; shoulderR: THREE.Group; elbowL: THREE.Group; elbowR: THREE.Group;
  hipL: THREE.Group; hipR: THREE.Group; kneeL: THREE.Group; kneeR: THREE.Group;
  handL: THREE.Object3D; handR: THREE.Object3D; clothPanels: THREE.Group[];
}

/** Tailored costumes on the same animation skeleton and gameplay dimensions. 'pro' is the league kit. */
export const buildRig=(accent:number,cloth:number,elementColor=accent,appearance?:Appearance):Rig=>{
  const outfit=appearance?.outfit??'sentinel';
  const bulky=outfit==='brawler', knight=outfit==='sentinel'||outfit==='warden';
  const heavy=outfit==='warden', mage=outfit==='mystic', ranger=outfit==='wanderer', rogue=outfit==='duelist', pro=outfit==='pro';
  const base=new THREE.Color(cloth).lerp(new THREE.Color(elementColor),0.22);
  const color=(hex:string|undefined,fallback:number)=>hex?Number.parseInt(hex.slice(1),16):fallback;
  const material=(c:number,roughness:number,metalness=0,kind?:'cloth'|'leather'|'metal')=>new THREE.MeshStandardMaterial({
    color:c,roughness,metalness,side:THREE.DoubleSide,...(kind?{bumpMap:textile(kind),bumpScale:kind==='cloth'?0.006:0.003}:{})
  });
  const armor=pro?material(color(appearance?.armor,base.getHex()),0.62,0.04,'cloth')
    :material(color(appearance?.armor,base.getHex()),knight?0.42:0.8,knight?0.48:0,knight?'metal':'leather');
  const fabric=material(color(appearance?.cloth,0xc9bfa7),0.96,0,'cloth');
  const trim=material(color(appearance?.trim,0xb29961),0.36,0.72,'metal');
  const skin=material(color(appearance?.skin,PALETTE.skin),0.83);
  const leather=material(0x30231e,0.88,0,'leather');
  const dark=material(0x151b22,0.94,0,'cloth');
  const steel=material(0x78818a,0.35,0.8,'metal');
  const hair=material(0x241c19,0.93);
  const team=material(accent,0.83,0,'cloth');
  // League kit: jersey in the club colour, glossy pads in the second colour,
  // dark club-tinted trousers, and a belt in the bender's element colour.
  const pad=material(color(appearance?.trim,0xe8e2d6),0.38,0.12);
  const pants=material(new THREE.Color(color(appearance?.armor,base.getHex())).multiplyScalar(0.32).getHex(),0.9,0,'cloth');
  const sash=material(elementColor,0.5,0.1);
  const stripe=material(color(appearance?.cloth,0xf7f2e8),0.5,0.05);
  const root=new THREE.Group(),body=new THREE.Group(),hips=new THREE.Group(),spine=new THREE.Group();
  root.add(body);body.add(hips);hips.position.y=0.96;hips.add(spine);
  const clothPanels:THREE.Group[]=[];
  let torsoSurface: THREE.Mesh | undefined;
  const ray = new THREE.Raycaster();
  const frontDepth = (x:number,y:number,z:number):number => {
    if(!torsoSurface)return z;
    ray.set(new THREE.Vector3(x,y,-2),new THREE.Vector3(0,0,1));
    const hit=ray.intersectObject(torsoSurface,false)[0];
    return hit?Math.min(z,hit.point.z-0.005):z;
  };
  const add=(parent:THREE.Object3D,g:THREE.BufferGeometry,m:THREE.Material,x=0,y=0,z=0)=>{
    const mesh=new THREE.Mesh(g,m);mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
  };
  const tube=(parent:THREE.Object3D,pts:number[][],r:number,m:THREE.Material)=>add(parent,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p=>new THREE.Vector3(...p as [number,number,number]))),Math.max(12,pts.length*2),r,5,false),m);
  const form=(parent:THREE.Object3D,profile:Profile[],m:THREE.Material,folds=0,sculpt=false)=>add(parent,tailored(profile,folds,sculpt),m);
  const plate=(parent:THREE.Object3D,outline:number[][],bulge:number,m:THREE.Material,x=0,y=0,z=0)=>add(parent,forged(outline,bulge),m,x,y,z);
  const stud=(parent:THREE.Object3D,x:number,y:number,z:number,r=0.007)=>{
    const mesh=add(parent,new THREE.SphereGeometry(r,10,8),trim,x,y,z);mesh.scale.z=0.45;return mesh;
  };
  const belt=(parent:THREE.Object3D,y:number,w:number,d:number,height=0.05,m:THREE.Material=leather)=>form(parent,[{y,w,d},{y:y+height*0.25,w:w+0.003,d:d+0.003},{y:y+height,w,d}],m);
  const strap=(parent:THREE.Object3D,pts:number[][],width:number,m:THREE.Material)=>{
    const curve=new THREE.CatmullRomCurve3(pts.map(p=>new THREE.Vector3(...p as [number,number,number])));
    const positions:number[]=[],uv:number[]=[],indices:number[]=[];
    for(let i=0;i<=32;i++) {const p=curve.getPoint(i/32),t=curve.getTangent(i/32),side=new THREE.Vector3(-t.y,t.x,0).normalize().multiplyScalar(width/2);
      for(const sign of [-1,1]) {
        const x=p.x+side.x*sign,y=p.y+side.y*sign;
        positions.push(x,y,parent===spine?frontDepth(x,y,p.z):p.z);
        uv.push((sign+1)/2,i/32);
      }
      if(i<32){const n=i*2;indices.push(n,n+2,n+1,n+1,n+2,n+3)}
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();return add(parent,g,m);
  };
  const buckle=(parent:THREE.Object3D,x:number,y:number,z:number,size=0.026)=>{
    tube(parent,[[x-size,y-size*0.65,z],[x-size,y+size*0.65,z],[x+size,y+size*0.65,z],[x+size,y-size*0.65,z],[x-size,y-size*0.65,z]],0.004,trim);
    tube(parent,[[x,y-size*0.65,z-0.002],[x,y+size*0.65,z-0.002]],0.003,trim);
  };
  const panel=(parent:THREE.Object3D,x:number,y:number,z:number,width:number,length:number,m:THREE.Material,back=false,point=false)=>{
    const pivot=new THREE.Group();pivot.userData.cloth={width,length,point};pivot.position.set(x,y,z);if(back)pivot.rotation.y=Math.PI;parent.add(pivot);clothPanels.push(pivot);
    add(pivot,drape(width,length,-0.07,point),m);
    // Surface-sampled borders and lower hem stay attached to the folded cloth.
    for(const sign of [-1,1]) {
      const edge:number[][]=[];
      for(let i=0;i<=24;i++) {
        const t=i/24;
        const p=drapePoint(width,length,-0.07,point,sign<0?0:1,t);p[2]-=0.002;edge.push(p);
      }
      tube(pivot,edge,0.0025,trim);
    }
    const hem:number[][]=[];
    for(let i=0;i<=24;i++){const p=drapePoint(width,length,-0.07,point,i/24,1);p[2]-=0.002;hem.push(p)}
    tube(pivot,hem,0.0025,trim);
    return pivot;
  };

  const emblem=(parent:THREE.Object3D,y:number,z:number,size=0.035)=>{
    for(const scale of [1,0.5]) {
      const r=size*scale;
      const points=[[0,y+r,z],[-r*0.7,y,z],[0,y-r,z],[r*0.7,y,z],[0,y+r,z]];
      const cloth=parent.userData.cloth;
      if(cloth)for(const p of points){
        const t=-p[1]/cloth.length,u=0.5+p[0]/(cloth.width*(0.94+t*0.24));
        p[2]=drapePoint(cloth.width,cloth.length,-0.07,cloth.point,u,t)[2]-0.005;
      }
      tube(parent,points,scale===1?0.003:0.002,trim);
    }
  };
  // Fitted shoulder lapels conform to the torso instead of slicing through it.
  const mantle=(side:number,m:THREE.Material)=>{
    const points:number[]=[],uv:number[]=[],ix:number[]=[],rows=10,cols=12;
    for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++) {
      const t=i/rows,u=j/cols;
      const x=side*THREE.MathUtils.lerp(0.074+u*0.116,0.10+u*0.137,t);
      const y=THREE.MathUtils.lerp(0.572-u*0.03,0.417+u*0.025,t);
      points.push(x,y,frontDepth(x,y,-0.071)-0.009);uv.push(u,t);
      if(i<rows&&j<cols){const n=i*(cols+1)+j;ix.push(n,n+1,n+cols+1,n+1,n+cols+2,n+cols+1)}
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();
    add(spine,g,m).name='fitted-mantle-lapel';
    for(const row of [0,rows]) {
      const edge:number[][]=[];for(let j=0;j<=cols;j++){const n=(row*(cols+1)+j)*3;edge.push([points[n],points[n+1],points[n+2]-0.002])}tube(spine,edge,0.003,trim);
    }
    stud(spine,side*0.115,0.523,frontDepth(side*0.115,0.523,-0.071)-0.016,0.011);
  };

  // Broad-to-waist anatomy is a continuous surface, with cloth tailored over it.
  const torso:Profile[]=[{y:-0.04,w:0.18,d:0.115},{y:0.10,w:bulky?0.19:0.164,d:0.121},
    {y:0.22,w:bulky?0.211:0.18,d:0.134},{y:0.39,w:bulky?0.278:0.235,d:bulky?0.164:0.153},
    {y:0.49,w:bulky?0.275:0.24,d:0.142},{y:0.55,w:0.185,d:0.108},{y:0.585,w:0.078,d:0.067}];
  form(hips,[{y:-0.16,w:0.186,d:0.125},{y:-0.06,w:0.192,d:0.132},{y:0.04,w:0.174,d:0.12}],pro?pants:bulky?leather:knight?dark:fabric);
  const torsoMesh=form(spine,torso,pro?armor:bulky?skin:knight?dark:rogue?armor:fabric,bulky?0:0.003,bulky);
  torsoSurface=new THREE.Mesh(torsoMesh.geometry,torsoMesh.material);
  if(pro){
    // Padded chest guard over a fitted jersey, edged in the club's stripe colour.
    form(spine,[{y:0.27,w:0.2,d:0.148},{y:0.33,w:0.236,d:0.166},{y:0.42,w:0.252,d:0.171},
      {y:0.5,w:0.247,d:0.153},{y:0.548,w:0.112,d:0.08}],pad).name='chest-guard';
    const ring=(y:number,w:number,d:number,m=stripe,r=0.0045)=>{
      const pts:number[][]=[];for(let j=0;j<=40;j++){const a=j/40*Math.PI*2;pts.push([Math.cos(a)*w,y,Math.sin(a)*d])}
      tube(spine,pts,r,m);
    };
    ring(0.27,0.203,0.151);
    ring(0.3,0.222,0.161,stripe,0.003);
    for(const sign of [-1,1]) {
      tube(spine,[[sign*0.18,0.02,-0.02],[sign*0.188,0.14,-0.02],[sign*0.2,0.26,-0.02]],0.008,stripe);
      tube(spine,[[sign*0.05,0.545,-0.072],[sign*0.06,0.47,-0.152],[sign*0.07,0.3,-0.168]],0.0035,stripe);
    }
    emblem(spine,0.42,-0.176,0.032);
  } else if(knight){
    const cuirass=form(spine,[{y:0.09,w:0.178,d:0.137},{y:0.21,w:0.189,d:0.157},
      {y:0.37,w:heavy?0.26:0.248,d:0.181},{y:0.48,w:0.241,d:0.155},{y:0.545,w:0.103,d:0.079}],armor);
    cuirass.name='fitted-cuirass';
    tube(spine,[[0,0.10,-0.14],[0,0.30,-0.185],[0,0.46,-0.16],[0,0.54,-0.087]],0.004,trim);
    for(const sign of [-1,1]) {
      tube(spine,[[0,0.10,-0.144],[sign*0.10,0.16,-0.145],[sign*0.166,0.135,-0.08],
        [sign*0.202,0.30,-0.108],[sign*0.225,0.455,-0.065],[sign*0.10,0.54,-0.043]],0.004,trim);
      for(let i=0;i<3;i++)stud(spine,sign*(0.16+i*0.019),0.26+i*0.075,-0.125+i*0.008,0.005);
      for(let i=0;i<(heavy?3:2);i++) {
        const lame=plate(hips,[[-0.065,0.025],[0.065,0.015],[0.09,-0.065],[-0.07,-0.073]],0.022,armor,
          sign*(0.184+i*0.008),-0.025-i*0.055,-0.115);
        lame.rotation.y=-sign*0.42;
        tube(lame,[[-0.063,-0.068,0],[0,-0.072,-0.022],[0.085,-0.064,0]],0.003,trim);
        stud(lame,sign*0.043,-0.04,-0.018,0.005);
      }
    }
    const tabard=panel(hips,0,-0.02,-0.154,0.30,heavy?0.43:0.49,fabric,false,true);
    emblem(tabard,-0.28,-0.023,0.047);
    panel(hips,0,0.01,0.15,0.37,0.48,fabric,true);
    const cape=panel(spine,heavy?-0.12:0,0.53,0.14,heavy?0.32:0.49,heavy?0.39:0.61,fabric,true,true);
    cape.rotation.z=heavy?-0.1:0;
    mantle(-1,fabric);if(!heavy)mantle(1,fabric);
  } else if(ranger || mage) {
    strap(spine,[[-0.075,0.57,-0.061],[-0.10,0.46,-0.147],[0.025,0.28,-0.158],[0.16,0.10,-0.079]],0.069,armor);
    strap(spine,[[0.075,0.57,-0.061],[0.14,0.44,-0.129],[-0.055,0.21,-0.144],[-0.12,0.10,-0.115]],0.05,armor);
    panel(hips,-0.086,-0.025,-0.143,0.285,mage?0.70:0.43,fabric,false,true);
    const inset=panel(hips,0.112,-0.025,-0.148,0.215,mage?0.73:0.46,armor,false,true);
    emblem(inset,mage?-0.54:-0.31,mage?-0.039:-0.025,0.022);
    panel(hips,0,0.015,0.145,0.45,mage?0.70:0.43,fabric,true);
    for(const sign of [-1,1])mantle(sign,armor);
    buckle(spine,0.038,0.35,frontDepth(0.038,0.35,-0.14)-0.01,0.019);
    strap(spine,[[-0.072,0.60,-0.064],[-0.04,0.54,-0.10],[0.07,0.46,-0.145]],0.038,fabric);
  } else if(rogue) {
    for(const sign of [-1,1]) {
      strap(spine,[[sign*0.10,0.56,-0.074],[sign*0.157,0.43,-0.124],[sign*0.08,0.21,-0.13],[sign*0.09,0.08,-0.12]],0.035,leather);
      const lapel=plate(spine,[[-0.028,0.082],[0.031,0.078],[0.029,-0.049],[-0.025,-0.09]],0.006,armor,sign*0.06,0.535,-0.08);
      lapel.rotation.z=-sign*0.29;
      tube(lapel,[[-0.027,0.079,0],[-0.026,-0.015,-0.004],[-0.025,-0.085,0]],0.0025,trim);
      const tail=panel(hips,sign*0.138,-0.015,0.105,0.26,0.60,armor,true);
      tail.rotation.y=Math.PI+sign*0.48;
      const front=panel(hips,sign*0.167,-0.02,-0.125,0.13,0.43,armor);
      front.rotation.y=-sign*0.4;
    }
    for(let i=0;i<6;i++)stud(spine,0.028,0.13+i*0.055,frontDepth(0.028,0.13+i*0.055,0)-0.004,0.005);
    strap(spine,[[-0.205,0.49,-0.084],[0,0.33,-0.165],[0.164,0.17,-0.092]],0.044,leather);
    buckle(spine,0.017,0.34,-0.174,0.023);
  } else {
    strap(spine,[[0.24,0.51,-0.09],[0.11,0.39,-0.19],[-0.03,0.24,-0.151],[-0.17,0.09,-0.10]],0.057,leather);
    buckle(spine,0.13,0.41,frontDepth(0.13,0.41,-0.17)-0.013,0.024);
    for(const sign of [-1,1]) {
      panel(hips,sign*0.138,-0.035,-0.12,0.17,0.29,leather,false,true);
      const side=panel(hips,sign*0.17,-0.025,0.035,0.19,0.31,leather,true,true);side.rotation.y=Math.PI+sign*0.8;
    }
    const tabard=panel(hips,0,-0.03,-0.16,0.19,0.36,armor,false,true);emblem(tabard,-0.245,-0.023,0.033);
    panel(hips,0,-0.025,0.14,0.37,0.30,leather,true,true);
  }
  if(pro){
    belt(spine,0.0,0.194,0.147,0.06,sash);
    belt(spine,0.06,0.19,0.145,0.012,stripe);
  } else {
    belt(spine,0.014,bulky?0.198:0.192,0.146,0.037,team);
    belt(spine,0.05,bulky?0.2:0.192,0.148,0.049);
    buckle(spine,0,0.073,-0.155,0.033);
    const sashPanel=panel(hips,-0.15,0.025,-0.157,0.065,mage?0.40:0.28,team);sashPanel.rotation.z=-0.13;
  }
  // Small fitted belt pouch gives leather costumes a lived-in, functional detail.
  if(!knight&&!pro) {
    const pouch=form(hips,[{y:-0.18,w:0.035,d:0.025},{y:-0.14,w:0.05,d:0.037},{y:-0.065,w:0.048,d:0.031},{y:-0.045,w:0.03,d:0.018}],leather);
    pouch.position.set(0.185,0,-0.045);buckle(hips,0.185,-0.08,-0.079,0.012);
  }

  const neck=new THREE.Group();neck.position.y=0.615;spine.add(neck);
  form(neck,[{y:-0.04,w:0.074,d:0.063},{y:0.038,w:0.066,d:0.059},{y:0.067,w:0.072,d:0.061}],skin);
  const head=new THREE.Group();head.position.y=-0.06;head.scale.set(1.08,1,1.08);neck.add(head);
  characterFace(head,skin,hair,knight||mage||ranger||pro);
  if(pro) {
    // Rounded league helmet: shell, brow rim, centre stripe and ear guards; the face stays open.
    const nape=plate(head,[[-0.08,0.07],[0.08,0.07],[0.08,-0.04],[0.05,-0.07],[-0.05,-0.07],[-0.08,-0.04]],0.03,armor,0,0.175,0.066);
    nape.rotation.y=Math.PI;
    form(head,[{y:0.2,w:0.109,d:0.105},{y:0.25,w:0.108,d:0.103},{y:0.305,w:0.09,d:0.087},{y:0.34,w:0.054,d:0.055},{y:0.356,w:0,d:0}],armor).name='league-helmet';
    tube(head,[[0,0.235,-0.108],[0,0.31,-0.074],[0,0.357,0],[0,0.31,0.076],[0,0.23,0.11]],0.011,stripe);
    tube(head,[[-0.1,0.205,-0.04],[-0.075,0.2,-0.088],[0,0.206,-0.112],[0.075,0.2,-0.088],[0.1,0.205,-0.04]],0.007,pad);
    for(const sign of [-1,1]) {
      const ear=plate(head,[[-0.042,0.045],[0.042,0.045],[0.045,-0.03],[0,-0.06],[-0.045,-0.03]],0.022,pad,sign*0.108,0.17,0.012);
      ear.rotation.y=-sign*Math.PI/2;
      tube(head,[[sign*0.104,0.22,-0.03],[sign*0.12,0.16,-0.035],[sign*0.1,0.105,-0.03]],0.003,stripe);
    }
  } else if(knight) {
    // Close-fitting sallet with cheek plates, fine brow rim and a dark eye slit.
    const nape=plate(head,[[-0.076,0.077],[0.076,0.077],[0.077,-0.043],[0.05,-0.075],[-0.05,-0.075],[-0.077,-0.043]],0.03,armor,0,0.173,0.064);
    nape.rotation.y=Math.PI;
    form(head,[{y:-0.01,w:0.067,d:0.061},{y:0.015,w:0.069,d:0.065},{y:0.052,w:0.065,d:0.06}],dark);
    form(head,[{y:0.222,w:0.107,d:0.103},{y:0.267,w:0.105,d:0.100},{y:0.313,w:0.086,d:0.083},{y:0.342,w:0.05,d:0.052},{y:0.355,w:0,d:0}],armor);
    for(const sign of [-1,1]) {
      const cheek=plate(head,[[-0.028,0.045],[0.027,0.059],[0.026,-0.048],[0.004,-0.078],[-0.022,-0.06]],0.013,armor,sign*0.09,0.165,-0.078);
      cheek.rotation.y=-sign*0.45;
      tube(cheek,[[-0.027,0.042,0],[-0.022,-0.058,0],[0.004,-0.075,0],[0.026,-0.046,0]],0.003,trim);
    }
    tube(head,[[-0.088,0.224,-0.047],[-0.065,0.22,-0.083],[0,0.229,-0.105],[0.065,0.22,-0.083],[0.088,0.224,-0.047]],0.004,trim);
    if(heavy) {
      plate(head,[[-0.077,0.04],[0,0.057],[0.077,0.04],[0.06,-0.027],[0,-0.05],[-0.06,-0.027]],0.023,armor,0,0.142,-0.083);
      for(let i=-2;i<=2;i++)tube(head,[[i*0.016,0.122,-0.109],[i*0.016,0.151,-0.11]],0.002,dark);
    }
    if(appearance?.crest!==false)tube(head,[[0,0.25,-0.103],[0,0.32,-0.064],[0,0.36,0],[0,0.31,0.075]],0.009,trim);
  } else if(ranger) {
    // A low rounded crown and a horizontal brim make a recognizable travel hat.
    const positions:number[]=[],uv:number[]=[],indices:number[]=[],rings=8,segments=64;
    for(let i=0;i<=rings;i++)for(let j=0;j<=segments;j++) {
      const t=i/rings,a=j/segments*Math.PI*2;
      positions.push(Math.cos(a)*THREE.MathUtils.lerp(0.092,0.235,t),
        0.278-0.025*t+0.019*t*t*Math.cos(a)**2,Math.sin(a)*THREE.MathUtils.lerp(0.092,0.205,t));
      uv.push(j/segments,t);
      if(i<rings&&j<segments){const n=i*(segments+1)+j;indices.push(n,n+1,n+segments+1,n+1,n+segments+2,n+segments+1)}
    }
    const brim=new THREE.BufferGeometry();
    brim.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    brim.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));brim.setIndex(indices);brim.computeVertexNormals();
    add(head,brim,armor).name='wanderer-hat-brim';
    form(head,[{y:0.276,w:0.098,d:0.098},{y:0.32,w:0.097,d:0.096},
      {y:0.36,w:0.08,d:0.078},{y:0.375,w:0.045,d:0.043},{y:0.377,w:0,d:0}],armor).name='wanderer-hat-crown';
    belt(head,0.283,0.100,0.100,0.025,leather);
    buckle(head,0,0.296,-0.102,0.014);
    const edge:number[][]=[];
    for(let j=0;j<=64;j++){const a=j/64*Math.PI*2;edge.push([Math.cos(a)*0.235,0.253+0.019*Math.cos(a)**2,Math.sin(a)*0.205])}
    tube(head,edge,0.003,leather);
  } else if(mage) {
    // Rounded depth sections enclose the cranium; a linear taper exposed the scalp.
    const pos:number[]=[],uv:number[]=[],ix:number[]=[],rows=32,cols=48;
    for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++) {
      const t=i/rows,a=j/cols*Math.PI*2;
      const theta=t*Math.PI/2,radius=Math.cos(theta);
      pos.push(Math.sin(a)*0.125*radius,0.205+Math.cos(a)*0.18*radius,-0.105+Math.sin(theta)*0.245);
      uv.push(j/cols,t);if(i<rows&&j<cols){const n=i*(cols+1)+j;ix.push(n,n+1,n+cols+1,n+1,n+cols+2,n+cols+1)}
    }
    const hood=new THREE.BufferGeometry();hood.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));hood.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));hood.setIndex(ix);hood.computeVertexNormals();add(head,hood,fabric).name='mystic-rounded-hood';
    const rim:number[][]=[];for(let j=0;j<=64;j++){const a=j/64*Math.PI*2;rim.push([Math.sin(a)*0.125,0.205+Math.cos(a)*0.18,-0.105])}tube(head,rim,0.004,armor);
  }

  const arm=(side:number)=>{
    const shoulder=new THREE.Group();shoulder.position.set(side*(bulky?0.273:0.235),0.51,0);spine.add(shoulder);
    const bare=bulky||rogue;
    const sleeve=pro?form(shoulder,[{y:0.082,w:0,d:0},{y:0.065,w:0.069,d:0.068},
      {y:0.019,w:0.099,d:0.091},{y:-0.055,w:0.093,d:0.087},{y:-0.14,w:0.084,d:0.082},{y:-0.25,w:0.07,d:0.066},{y:-0.32,w:0.066,d:0.061}],armor,0.002):form(shoulder,[{y:0.082,w:0,d:0},{y:0.065,w:bulky?0.082:0.069,d:0.068},
      {y:0.019,w:bulky?0.123:0.099,d:bulky?0.113:0.091},{y:-0.055,w:bulky?0.119:0.093,d:bulky?0.117:0.087},
      {y:-0.14,w:bulky?0.109:0.084,d:bulky?0.108:0.082},{y:-0.25,w:0.07,d:0.066},{y:-0.32,w:0.066,d:0.061}],bare?skin:knight?dark:fabric,bare?0:0.004);
    if(pro) {
      // Rounded shoulder pad with a stripe band at the hem.
      form(shoulder,[{y:0.11,w:0,d:0},{y:0.092,w:0.08,d:0.075},{y:0.045,w:0.128,d:0.122},{y:-0.035,w:0.134,d:0.126}],pad).name='shoulder-pad';
      const edge:number[][]=[];for(let j=0;j<=32;j++){const a=j/32*Math.PI*2;edge.push([Math.cos(a)*0.134,-0.035,Math.sin(a)*0.126])}
      tube(shoulder,edge,0.006,stripe);
    } else if(knight || (bulky&&side===-1)) {
      const count=heavy?3:2;
      for(let i=0;i<count;i++) {
        const profile:Profile[]=i===0?
          [{y:0.103,w:0,d:0},{y:0.085,w:0.078,d:0.073},{y:0.04,w:0.136,d:0.129},{y:-0.066,w:0.143,d:0.131}]:
          [{y:0.005-i*0.047,w:0.144-i*0.004,d:0.135-i*0.003},{y:-0.066-i*0.047,w:0.142-i*0.005,d:0.13-i*0.003}];
        form(shoulder,profile,bulky?leather:armor).name='layered-pauldron';
        const edge:number[][]=[];
        for(let j=0;j<=32;j++){const a=j/32*Math.PI*2;edge.push([Math.cos(a)*(0.142-i*0.005),-0.066-i*0.047,Math.sin(a)*(0.131-i*0.003)])}
        tube(shoulder,edge,0.0035,trim);
        stud(shoulder,side*0.069,-0.039-i*0.047,-0.118+i*0.004,0.005);

      }
    }
    if(ranger||mage) {
      // An open shoulder drape slopes from the collar over the deltoid, with no barrel-shaped rim.
      const p:number[]=[],uv:number[]=[],ix:number[]=[],rows=16,cols=16;
      const sleeveSurface=new THREE.Mesh(sleeve.geometry,sleeve.material);
      for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++) {
        const t=i/rows,v=j/cols*2-1;
        const x=side*(-0.165+t*0.31),z=v*(0.073+0.071*Math.sin(t*Math.PI/2));
        let y=0.115-0.20*t**4-0.115*Math.abs(v)**1.7;
        ray.set(new THREE.Vector3(x,1,z),new THREE.Vector3(0,-1,0));
        const hit=ray.intersectObject(sleeveSurface,false)[0];
        if(hit)y=Math.max(y,hit.point.y+0.009);
        p.push(x,y,z);
        uv.push(j/cols,t);if(i<rows&&j<cols){const n=i*(cols+1)+j;ix.push(n,n+1,n+cols+1,n+1,n+cols+2,n+cols+1)}
      }
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();
      add(shoulder,g,armor).name='sloped-shoulder-drape';
      for(const col of [0,cols]) {
        const edge:number[][]=[];for(let i=0;i<=rows;i++){const n=(i*(cols+1)+col)*3;edge.push([p[n],p[n+1]+0.002,p[n+2]])}tube(shoulder,edge,0.003,trim);
      }
      const hem:number[][]=[];for(let j=0;j<=cols;j++){const n=(rows*(cols+1)+j)*3;hem.push([p[n],p[n+1]+0.002,p[n+2]])}tube(shoulder,hem,0.003,trim);
    }
    const elbow=new THREE.Group();elbow.position.y=-0.31;shoulder.add(elbow);
    form(elbow,[{y:0.016,w:0.067,d:0.061},{y:-0.06,w:bulky?0.093:0.079,d:bulky?0.084:0.069},{y:-0.18,w:0.065,d:0.056},{y:-0.29,w:0.046,d:0.041}],pro?armor:bare?skin:knight?dark:fabric,bare?0:0.003);
    if(pro) {
      form(elbow,[{y:-0.11,w:0.08,d:0.072},{y:-0.16,w:0.075,d:0.067},{y:-0.27,w:0.055,d:0.05}],pad).name='arm-guard';
      belt(elbow,-0.11,0.081,0.073,0.012,stripe);
    } else if(knight || rogue) {
      form(elbow,[{y:-0.07,w:0.085,d:0.075},{y:-0.12,w:0.077,d:0.068},{y:-0.255,w:0.053,d:0.048}],knight?armor:leather);
      tube(elbow,[[0,-0.08,-0.077],[0,-0.17,-0.064],[0,-0.25,-0.051]],0.003,trim);
      for(const y of [-0.095,-0.205]){
        belt(elbow,y,y>-.15?.087:.065,y>-.15?.077:.059,0.018,leather);
        buckle(elbow,0,y+0.009,y>-.15?-.08:-.061,0.012);
      }
    } else {
      for(let i=0;i<7;i++)belt(elbow,-0.10-i*0.025,0.084-i*0.005,0.073-i*0.004,0.022,fabric);
    }
    const hand=new THREE.Group();hand.position.set(0,-0.31,-0.005);elbow.add(hand);
    const glove=knight||pro?leather:skin;
    form(hand,[{y:0.027,w:0.043,d:0.032},{y:-0.014,w:0.051,d:0.030},{y:-0.056,w:0.046,d:0.026},{y:-0.085,w:0.026,d:0.017},{y:-0.09,w:0,d:0}],glove);
    const thumb=add(hand,new THREE.CapsuleGeometry(0.016,0.032,4,8),glove,-side*0.043,-0.01,-0.027);thumb.rotation.z=-side*0.35;
    for(let i=0;i<3;i++)tube(hand,[[-0.031+i*0.023,-0.045,-0.027],[-0.028+i*0.021,-0.078,-0.017]],0.0015,knight?trim:pro?pad:leather);
    return {shoulder,elbow,hand};
  };
  const left=arm(1),right=arm(-1);
  const leg=(side:number)=>{
    const hip=new THREE.Group();hip.position.set(side*0.116,-0.065,0);hips.add(hip);
    form(hip,[{y:0.025,w:0.105,d:0.116},{y:-0.07,w:bulky?0.124:0.116,d:0.118},{y:-0.20,w:0.102,d:0.102},{y:-0.35,w:0.076,d:0.078},{y:-0.43,w:0.068,d:0.067}],pro?pants:knight?dark:bulky?leather:fabric,0.004);
    if(pro)tube(hip,[[side*0.112,0.02,0],[side*0.118,-0.2,0],[side*0.078,-0.42,0]],0.006,stripe);
    const knee=new THREE.Group();knee.position.y=-0.43;hip.add(knee);
    form(knee,[{y:0.008,w:0.07,d:0.069},{y:-0.10,w:0.085,d:0.077},{y:-0.20,w:0.073,d:0.065},{y:-0.33,w:0.054,d:0.049},{y:-0.405,w:0.058,d:0.061}],pro?pants:leather);
    if(pro){
      plate(knee,[[-0.062,0.02],[0,0.058],[0.062,0.02],[0.05,-0.06],[0,-0.085],[-0.05,-0.06]],0.026,pad,0,-0.02,-0.06).name='knee-pad';
      form(knee,[{y:-0.3,w:0.058,d:0.054},{y:-0.34,w:0.06,d:0.058}],stripe);
    } else if(knight){
      plate(knee,[[-0.065,0.015],[0,0.054],[0.065,0.015],[0.049,-0.065],[0,-0.095],[-0.049,-0.065]],0.024,armor,0,-0.015,-0.055);
      plate(knee,[[-0.057,0.01],[0.055,0.01],[0.038,-0.22],[0,-0.26],[-0.038,-0.22]],0.033,armor,0,-0.10,-0.055);
      tube(knee,[[0,-0.10,-0.09],[0,-0.24,-0.08],[0,-0.35,-0.06]],0.003,trim);
    }else for(const y of [-0.07,-0.23]){
      belt(knee,y,y>-.1?.09:.074,y>-.1?.08:.065,0.03);
      buckle(knee,side*0.042,y+0.015,y>-.1?-.068:-.056,0.011);
    }
    // Anatomical boot last: heel, instep and long toe instead of an oval stuck on the shin.
    const boot=form(knee,[{y:-0.455,w:0.06,d:0.104,z:-0.047},{y:-0.43,w:0.066,d:0.111,z:-0.048},{y:-0.395,w:0.061,d:0.105,z:-0.046},{y:-0.35,w:0.046,d:0.065,z:-0.012}],leather);
    boot.name='tailored-boot';
    form(knee,[{y:-0.46,w:0.061,d:0.106,z:-0.047},{y:-0.447,w:0.064,d:0.109,z:-0.047}],dark);
    if(heavy)strap(knee,[[-0.05,-0.39,-0.115],[0,-0.385,-0.15],[0.05,-0.39,-0.115]],0.033,steel);
    return {hip,knee};
  };
  const legL=leg(1),legR=leg(-1);
  // Batch rigid details by material inside each joint; never merge across animated bones.
  const batchDetails=(parent:THREE.Object3D)=>{
    for(const child of [...parent.children])batchDetails(child);
    const batches=new Map<THREE.Material,THREE.Mesh[]>();
    for(const child of parent.children)if(child instanceof THREE.Mesh&&!child.children.length&&!Array.isArray(child.material)){
      const list=batches.get(child.material)??[];list.push(child);batches.set(child.material,list);
    }
    for(const [m,meshes] of batches)if(meshes.length>1){
      const geometries=meshes.map(mesh=>{mesh.updateMatrix();return mesh.geometry.clone().applyMatrix4(mesh.matrix)});
      const geometry=mergeGeometries(geometries,false);
      geometries.forEach(g=>g.dispose());
      if(!geometry)continue;
      const combined=add(parent,geometry,m);combined.name='costume-details';
      combined.userData.parts=meshes.map(mesh=>mesh.name).filter(Boolean);
      for(const mesh of meshes){parent.remove(mesh);mesh.geometry.dispose()}
    }
  };
  batchDetails(root);
  return {appearanceMaterials:{skin,armor,cloth:fabric,trim},root,body,hips,spine,neck,clothPanels,
    shoulderL:left.shoulder,shoulderR:right.shoulder,elbowL:left.elbow,elbowR:right.elbow,handL:left.hand,handR:right.hand,
    hipL:legL.hip,hipR:legR.hip,kneeL:legL.knee,kneeR:legR.knee};
};
