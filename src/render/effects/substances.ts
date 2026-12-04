import * as THREE from 'three';
import { fxPool } from './pool';
import { decal } from './decals';
import { spray } from './emitters';
import type { EffectContext } from './types';

export const isIce = (id = '') => /^(ice_|frost_|hail|glacier_)/.test(id);
/** A moving specular skin. The pale sky is visible in grazing reflections even in arenas without an environment map. */
export function liquid(opacity = 0.86) {
  const material = new THREE.MeshPhysicalMaterial({
    color: 0x168fb7, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.09,
    transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
  });
  const clock = { value: 0 };
  material.onBeforeRender = () => { clock.value = performance.now() * 0.001; };
  material.onBeforeCompile = shader => {
    shader.uniforms.waterSeconds = clock;
    shader.vertexShader = 'varying vec3 waterPoint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nwaterPoint = position;');
    shader.fragmentShader = 'varying vec3 waterPoint; uniform float waterSeconds;\n' + shader.fragmentShader.replace(
      '#include <normal_fragment_maps>', [
        '#include <normal_fragment_maps>',
        'float ripple = sin(dot(waterPoint,vec3(8.0,13.0,5.0))-waterSeconds*6.0);',
        'normal = normalize(normal + 0.055*ripple*vec3(1.0,0.6,0.0));',
      ].join('\n')).replace('#include <opaque_fragment>', [
        'float rim = pow(1.0-abs(dot(normal,normalize(vViewPosition))),2.0);',
        'outgoingLight += vec3(0.025,0.16,0.22) + vec3(0.32,0.70,0.80)*rim;',
        '#include <opaque_fragment>',
      ].join('\n'));
  };
  return material;
}

let grainMap: THREE.DataTexture | undefined;

export function sandstone(color: number, vertexColors = false) {
  if (!grainMap) {
    const size = 128;
    const bytes = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const band = Math.sin(y * 0.49 + Math.sin(x * Math.PI / 32) * 2.4);
      const noise = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const v = 178 + 35 * (noise - Math.floor(noise)) + 20 * band;
      bytes.set([v,v,v,255], 4*(x+y*size));
    }
    grainMap = new THREE.DataTexture(bytes,size,size);
    grainMap.wrapS = grainMap.wrapT = THREE.RepeatWrapping;
    grainMap.generateMipmaps = true;
    grainMap.minFilter = THREE.LinearMipMapLinearFilter;
    grainMap.magFilter = THREE.LinearFilter;
    grainMap.needsUpdate = true;
  }
  return new THREE.MeshStandardMaterial({ color, vertexColors, map:grainMap,
    bumpMap:grainMap, bumpScale:0.023, roughness:0.97, flatShading:true });
}

function fracture(index: number) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.getAttribute('position');
  const colors = [];
  const tone = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const radius = 0.9 + 0.15 * Math.sin(4*x + 5*z + index) + 0.12*Math.cos(6*y - x);
    pos.setXYZ(i, x*radius, y*radius*0.85, z*radius);
    const grain = Math.sin(13*y + 2*x + index);
    tone.setHex(grain > 0.7 ? 0xa99275 : grain < -0.55 ? 0x695948 : 0x88735d);
    colors.push(tone.r,tone.g,tone.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function boulder(radius: number) {
  const group = new THREE.Group();
  for (let i=0; i<6; i++) {
    const chunk = fxPool.mesh('fracture-'+i, () => fracture(i), 'sandstone', () =>
      sandstone(0xffffff,true));
    chunk.scale.setScalar(i===0 ? 0.76 : 0.52);
    chunk.castShadow = true;
    group.add(chunk);
  }
  group.scale.setScalar(radius);
  assemble(group, 1);
  return group;
}

export function assemble(group: THREE.Object3D, progress: number) {
  group.children.forEach((chunk,i) => {
    const a = i*2.4, gap = 1-progress;
    const r = i===0 ? 0 : 0.53+gap*1.65;
    chunk.position.set(Math.cos(a)*r, Math.sin(i*3.8)*r*0.6, Math.sin(a)*r);
    chunk.rotation.set(a+gap*1.4, i-gap*1.2, 0);
  });
}

/** A broken splash sheet curling out to either side of the point of contact.
 * The scalloped top edge catches the light as the thinner film drains away. */
function splashWing(side: number) {
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const columns = 42, rows = 7;
  for (let j=0; j<=rows; j++) {
    const v=j/rows;
    for (let i=0; i<=columns; i++) {
      const u=i/columns, a=u*2.1;
      const edge=0.22 + 0.67*Math.sin(Math.PI*u) + 0.145*Math.cos(17*u+0.7*side)*Math.sin(Math.PI*u);
      positions.push(side*(0.10+u*1.45+v*0.22), v*edge-0.23*u, 0.2-Math.sin(a)*0.44+u*u*0.85+v*v*0.23 + 0.13*Math.sin(9*u+side)*v);
      const crest=j===rows;
      colors.push(crest?0.9:0.08,crest?1:0.65,crest?1:0.88);
      if(i<columns && j<rows){const n=j*(columns+1)+i;indices.push(n,n+1,n+columns+1,n+1,n+columns+2,n+columns+1);}
    }
  }
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();return geometry;
}

export function waterImpact(ctx: EffectContext, x:number, y:number, z:number, dx:number, dz:number, strength:number) {
  const face = fxPool.mesh('wet-contact', () => new THREE.SphereGeometry(1,18,10),'water-film',liquid);
  face.scale.set(0.2,0.2,0.09);
  face.position.set(x,y,z);
  face.rotation.y = Math.atan2(dx,dz);
  ctx.push(face,0.23,(obj,_dt,k)=>{
    const spread = strength*(0.22+0.58*Math.sin(k*Math.PI*0.8));
    obj.scale.set(spread,spread*(1-0.35*k),0.09*(1-k));
    (face.material as THREE.Material).opacity=0.8*(1-k);
  });
  for (const side of [-1,1]) {
    const wing=fxPool.mesh('water-impact-wing-'+side,()=>splashWing(side),'spray-sheet',()=>{
      const mat=liquid();mat.color.setHex(0xc6f9ff);mat.vertexColors=true;return mat;
    });
    wing.position.set(x,y,z);wing.rotation.y=Math.atan2(dx,dz);wing.scale.setScalar(0.08);
    ctx.push(wing,0.53,(obj,_dt,k)=>{
      const expansion=1-Math.pow(1-k,3);
      obj.scale.set(strength*(0.08+expansion),strength*(0.25+Math.sin(Math.PI*k)),strength*expansion);
      obj.rotation.z=side*(0.22-0.68*k);
      obj.position.y=y+0.17*Math.sin(k*Math.PI)-0.80*k*k;
      (wing.material as THREE.Material).opacity=Math.min(0.9,1.8*(1-k));
    });
    const dir = new THREE.Vector3(-dz*side+dx*0.35,0.35,dx*side+dz*0.35).normalize();
    spray(ctx.particles,x,y,z,15*strength,5,0xb9eff7,{dir,spread:0.62,size:0.15});
    const drop = fxPool.mesh('water-drop',()=>new THREE.SphereGeometry(1,8,6),'runoff',liquid);
    drop.scale.set(0.055,0.095,0.055);
    drop.position.set(x,y,z);
    const vx=dir.x*2, vz=dir.z*2;
    let age=0, landed=false;
    ctx.push(drop,2,(obj,dt)=>{
      if(landed) return;
      age+=dt;
      obj.position.set(x+vx*age,y+1.25*age-6*age*age,z+vz*age);
      const floor=ctx.groundAt?.(obj.position.x,obj.position.z)??0;
      if(obj.position.y<=floor){
        landed=true;obj.visible=false;
        decal(ctx,'splash',obj.position.x,obj.position.z,0.25,{y:floor+0.025,life:0.32});
      }
    });
  }
}