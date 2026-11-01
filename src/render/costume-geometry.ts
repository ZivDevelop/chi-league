import * as THREE from 'three';

export interface Profile { y: number; w: number; d: number; z?: number }
/** Smooth tailored cross-sections; UVs follow the fabric grain, not object bounds. */
export function tailored(profile: Profile[], folds = 0, sculpt = false): THREE.BufferGeometry {
  const sections = [...profile].sort((a,b) => a.y-b.y);
  const curve = new THREE.CatmullRomCurve3(sections.map(p => new THREE.Vector3(p.w,p.y,p.d)),false,'catmullrom',0.18);
  const pos: number[]=[], uv:number[]=[], indices:number[]=[];
  const rows=Math.max(8,profile.length*4), cols=32;
  for(let i=0;i<=rows;i++) {
    const t=i/rows, p=curve.getPoint(t);
    const segment=t*(sections.length-1), k=Math.min(sections.length-2,Math.floor(segment)), f=segment-k;
    const centerZ=THREE.MathUtils.lerp(sections[k].z??0,sections[k+1].z??0,f);
    for(let j=0;j<=cols;j++) {
      const a=j/cols*Math.PI*2, x=Math.cos(a)*p.x;
      const fold=folds*(Math.cos(a*10+t*1.2)+0.4*Math.sin(a*17-t*3))*Math.sin(Math.PI*t);
      let z=Math.sin(a)*(p.z+fold)+centerZ;
      if(sculpt && Math.sin(a)<0) {
        const front=Math.pow(-Math.sin(a),5);
        // Pectoral and abdominal relief are sculpted into one continuous surface.
        const pec=0.052*Math.exp(-(((p.y-0.415)/0.061)**2))*(0.12+0.88*Math.sin(Math.abs(x)*12));
        const abs=0.020*Math.exp(-(((p.y-0.245)/0.12)**2))*(0.6+0.4*Math.cos((p.y-0.15)*70))
          *Math.exp(-(((Math.abs(x)-0.045)/0.036)**2));
        const sternum=-0.010*Math.exp(-((x/0.017)**2))*Math.exp(-(((p.y-0.36)/0.2)**2));
        z-=front*(pec+abs+sternum);
      }
      pos.push(Math.cos(a)*(p.x+fold),p.y,z); uv.push(j/cols,t);
      if(i<rows && j<cols) { const n=i*(cols+1)+j; indices.push(n,n+cols+1,n+1,n+1,n+cols+1,n+cols+2); }
    }
  }
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2)); g.setIndex(indices); g.computeVertexNormals(); return g;
}

/** Shared surface sampling keeps embroidery attached to the actual cloth. */
export function drapePoint(width:number,length:number,depth:number,pointed:boolean,u:number,t:number):[number,number,number] {
  const hem=pointed ? Math.min(0.085,length*0.18)*(1-Math.abs(u-0.5)*2)*t**5 : 0;
  return [(u-0.5)*width*(0.94+t*0.24),-t*length-hem,
    depth*t*t+width*0.2*(2*u-1)**2+0.009*Math.cos(u*Math.PI*6+t)*Math.sin(Math.PI*t/2)];
}

/** A curved, folded cloth panel, wider toward its weighted hem. */
export function drape(width: number, length: number, depth = 0.08, pointed = false): THREE.BufferGeometry {
  const p:number[]=[], uv:number[]=[], ix:number[]=[], cols=20,rows=24;
  for(let i=0;i<=rows;i++) for(let j=0;j<=cols;j++) {
    const t=i/rows,u=j/cols;
    p.push(...drapePoint(width,length,depth,pointed,u,t));
    uv.push(u,t);
    if(i<rows && j<cols) { const n=i*(cols+1)+j; ix.push(n,n+1,n+cols+1,n+1,n+cols+2,n+cols+1); }
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();return g;
}

/** A fitted convex plate with a shaped outline, never a ball or a flat block. */
export function forged(outline: number[][], bulge: number): THREE.BufferGeometry {
  const points=outline.map(([x,y])=>new THREE.Vector3(x,y,0));
  const edge=new THREE.CatmullRomCurve3(points,true,'catmullrom',0.12);
  const p:number[]=[],uv:number[]=[],ix:number[]=[],rings=6,cols=32;
  const center=points.reduce((sum,v)=>sum.add(v),new THREE.Vector3()).multiplyScalar(1/points.length);
  for(let i=0;i<=rings;i++) for(let j=0;j<=cols;j++) {
    const r=Math.max(0.0001,i/rings),v=edge.getPoint(j/cols);
    p.push(THREE.MathUtils.lerp(center.x,v.x,r),THREE.MathUtils.lerp(center.y,v.y,r),-bulge*(1-r*r));
    uv.push(0.5+(v.x-center.x)*r,0.5+(v.y-center.y)*r);
    if(i<rings&&j<cols){const n=i*(cols+1)+j;ix.push(n,n+1,n+cols+1,n+1,n+cols+2,n+cols+1)}
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();return g;
}

const textures = new Map<string,THREE.DataTexture>();
/** Shared deterministic relief maps: no asset loads or regenerated textures while recoloring. */
export function textile(kind:'cloth'|'leather'|'metal'): THREE.DataTexture {
  const cached=textures.get(kind);if(cached)return cached;
  const size=128,data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++) {
    const noise=(Math.sin(x*127.1+y*311.7)*43758.5453)%1;
    const weave=((x%4<2?1:-1)*(y%4<2?1:-1));
    const value=kind==='cloth'?128+weave*24+noise*9:kind==='leather'?128+noise*35:128+Math.sin(y*2.1)*8+noise*6;
    const n=(y*size+x)*4;data[n]=data[n+1]=data[n+2]=value;data[n+3]=255;
  }
  const tex=new THREE.DataTexture(data,size,size);tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.repeat.set(3,4);tex.needsUpdate=true;
  textures.set(kind,tex);return tex;
}
