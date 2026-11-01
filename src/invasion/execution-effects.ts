import * as THREE from 'three';
import type { InvasionState } from './simulation';
import { stockAssassination as assassination, ease } from './arsenal';

/** Authored props sampled from simulation time, safe to pause and seek. */
export class ExecutionEffects {
  readonly group=new THREE.Group();
  private stamp='';
  private pieces:THREE.Mesh[]=[];
  private add(geometry:THREE.BufferGeometry,color:number,opacity=1,stone=false):void {
    const material=stone?new THREE.MeshStandardMaterial({color,roughness:.93}):new THREE.MeshBasicMaterial({color,transparent:true,opacity,depthWrite:false,side:THREE.DoubleSide});
    const mesh=new THREE.Mesh(geometry,material);this.group.add(mesh);this.pieces.push(mesh);
  }
  update(s:{setup:Pick<InvasionState["setup"],"player">;world:Pick<InvasionState["world"],"fighters"|"tick">;execution:InvasionState["execution"]},hand?:THREE.Vector3,head?:THREE.Vector3,chest?:THREE.Vector3):void {
    const e=s.execution;if(!e){if(this.stamp)this.clear();return;}
    const element=s.setup.player,variant=e.variant,key=`${e.start}/${element}/${variant}`;
    if(this.stamp!==key){
      this.clear();this.stamp=key;
      const color={fire:0xff6918,water:0x6edcff,earth:0x907457,air:0xddfff2}[element];
      this.add(new THREE.ConeGeometry(element==='fire'?.055:.105,1,4),element==='fire'?0xffe9a3:color,.95);
      this.add(new THREE.SphereGeometry(1,32,24),color,element==='water'?.28:.15);
      if(element==='water'||element==='air'){
        (this.pieces[1].material as THREE.Material).dispose();
        this.pieces[1].material=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,
          uniforms:{t:{value:0},alpha:{value:.3},tint:{value:new THREE.Color(color)}},
          vertexShader:'varying vec3 n; varying vec3 eye; varying vec3 p; uniform float t; void main(){p=position;vec3 q=position*(1.+.012*sin(position.y*19.+t*5.)*sin(position.x*15.-t*3.));vec4 v=modelViewMatrix*vec4(q,1.);n=normalize(normalMatrix*normal);eye=normalize(-v.xyz);gl_Position=projectionMatrix*v;}',
          fragmentShader:'varying vec3 n;varying vec3 eye;varying vec3 p;uniform float t;uniform float alpha;uniform vec3 tint;void main(){float rim=pow(1.-abs(dot(normalize(n),normalize(eye))),2.2);float ripple=pow(.5+.5*sin(p.y*30.+sin(p.x*12.+t*3.)-t*4.),14.);float glint=pow(max(0.,dot(normalize(n),normalize(vec3(-.4,.8,.6)))),36.);gl_FragColor=vec4(tint*(.65+rim*.8)+vec3(glint*.8+ripple*.12),clamp(alpha*.35+rim*.6+glint*.4+ripple*.08,0.,.85));}' });
      }
      this.add(new THREE.TorusGeometry(.46,.035,8,64,element==='air'?Math.PI*1.35:Math.PI*2),color,.85);
      this.add(new THREE.CylinderGeometry(1,1,.035,40),color,.55,element==='earth');
      for(let i=0;i<6;i++)this.add(new THREE.DodecahedronGeometry(1,0),0x97765a,1,true);
      for(let i=0;i<48;i++)this.add(element==='earth'?new THREE.DodecahedronGeometry(.06):new THREE.SphereGeometry(.025,5,4),i%3===0?0xf4f5df:color,.8,element==='earth');
      for(let i=0;i<5;i++)this.add(new THREE.TorusGeometry(.6,.014,5,64,Math.PI*1.7),color,.75);
      this.add(new THREE.ConeGeometry(.09,1,12,12),0xff5a0b,.35);
      (this.pieces[63].material as THREE.Material).dispose();
      this.pieces[63].material=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,uniforms:{time:{value:0}},
        vertexShader:'uniform float time;varying vec3 p;void main(){p=position;vec3 q=position;q.xz*=1.+.3*sin(position.y*39.-time*35.);q.x+=.018*sin(position.y*31.+time*27.);gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);}',
        fragmentShader:'uniform float time;varying vec3 p;void main(){float flame=.5+.5*sin(p.y*29.-time*26.+p.x*40.);gl_FragColor=vec4(1.,.22+flame*.4,.025,.35+flame*.35);}' });
      this.add(new THREE.BoxGeometry(.3,.05,.07),0xffba43,.95);
      const wing=new THREE.Shape();wing.moveTo(0,0);wing.lineTo(.3,.5);wing.lineTo(1.35,1.25);wing.lineTo(1.1,.65);wing.lineTo(1.5,.9);wing.lineTo(1.15,.35);wing.lineTo(1.55,.5);wing.lineTo(.9,-.1);wing.lineTo(.2,-.25);wing.closePath();
      for(let i=0;i<2;i++)this.add(new THREE.ShapeGeometry(wing),0xffa62a,.6);
      for(let i=65;i<67;i++){
        (this.pieces[i].material as THREE.Material).dispose();
        this.pieces[i].material=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
          uniforms:{time:{value:0}},
          vertexShader:'uniform float time;varying vec2 p;void main(){p=position.xy;vec3 q=position;q.x+=sin(position.y*17.-time*19.)*.03*position.y;q.z+=sin(position.x*12.-time*10.)*.045;gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);}',
          fragmentShader:'uniform float time;varying vec2 p;void main(){float flow=.5+.5*sin(p.y*24.-time*17.+sin(p.x*16.)*2.);float core=1.-smoothstep(.05,1.4,p.x);float alpha=(.15+.4*flow)*smoothstep(-.3,.15,p.y)*(1.-smoothstep(.55,1.3,p.y));gl_FragColor=vec4(mix(vec3(1.,.16,.015),vec3(1.,.85,.24),core),alpha);}' });
      }
    }
    const v=s.world.fighters[e.target],t=Math.min(1,(s.world.tick-e.start)/(e.end-e.start)),move=assassination(element,variant),c=move.contact;
    const grow=ease((t-move.capture)/.12),release=1-ease((t-.86)/.14),after=ease((t-c)/.12),power=grow*release;
    this.group.position.set(v.pos.x,e.anchor.y,v.pos.z);this.group.rotation.y=-e.victimYaw;this.group.updateMatrixWorld(true);
    const local=(point:THREE.Vector3|undefined,fallback:THREE.Vector3)=>point?this.group.worldToLocal(point.clone()):fallback;
    const h=local(hand,new THREE.Vector3(.25,1.25,.65)),skull=local(head,new THREE.Vector3(0,1.7,0)),heart=local(chest,new THREE.Vector3(-.1,1.35,0));
    for(const mesh of this.pieces){mesh.visible=false;mesh.position.set(0,0,0);mesh.rotation.set(0,0,0);mesh.scale.setScalar(1);}
    const [blade,bubble,coil,disc]=this.pieces;
    const show=(mesh:THREE.Mesh)=>{mesh.visible=power>.001;return mesh;};
    const beam=(mesh:THREE.Mesh,a:THREE.Vector3,b:THREE.Vector3,width:number)=>{
      show(mesh).position.copy(a).lerp(b,.5);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),b.clone().sub(a).normalize());mesh.scale.set(width,a.distanceTo(b),width);
    };
    if(element==='fire'){
      if(variant===0){
        const stab=ease((t-c+.07)/.07),tip=h.clone().lerp(heart.clone().add(new THREE.Vector3(0,0,-.26)),stab);
        if(stab<.1)tip.copy(h).add(new THREE.Vector3(0,.08,-.8*grow));
        beam(blade,h,tip,1);blade.scale.x*=release;blade.scale.z*=release;
        const flame=show(this.pieces[63]);flame.position.copy(blade.position);flame.quaternion.copy(blade.quaternion);flame.scale.copy(blade.scale).multiplyScalar(1.15+.1*Math.sin(t*90));
        show(this.pieces[64]).position.copy(h);this.pieces[64].quaternion.copy(blade.quaternion);
        if(t>.78){blade.visible=false;flame.visible=false;this.pieces[64].visible=false;}
        show(bubble).position.copy(heart);bubble.scale.setScalar(.13+after*.26);(bubble.material as THREE.MeshBasicMaterial).opacity=after*.35*release;
      }else if(variant===1){
        show(coil).position.copy(skull).add(new THREE.Vector3(0,-.18,0));coil.rotation.x=Math.PI/2;coil.scale.setScalar(.8-.32*ease((t-.43)/.2));
        beam(blade,h,skull.clone().add(new THREE.Vector3(.2,-.16,0)),.2);
      }else{
        show(coil).position.copy(heart);coil.scale.setScalar(.45+after*.4);coil.rotation.z=t*8;
        show(bubble).position.copy(heart);bubble.scale.setScalar(.15+after*.2);
        for(let i=0;i<2;i++){const wing=show(this.pieces[65+i]);wing.position.copy(heart);wing.position.z+=.12;wing.scale.set((i?1:-1)*after*release*.85,after*release*.8,1);wing.rotation.y=(i?1:-1)*(.15+Math.sin(t*40)*.06);}
      }
    }else if(element==='water'){
      if(variant===0){show(bubble).position.copy(skull);bubble.scale.setScalar(.43*power);show(coil).position.copy(skull);coil.rotation.x=Math.PI/2;coil.scale.setScalar(.85*power);}
      if(variant===1){
        show(disc).position.set(0,.035,-.25);disc.scale.set(1.05*power,1,1.4*power);
        const origin=skull.clone().add(new THREE.Vector3(0,-.9,0)),tip=origin.clone().lerp(skull,ease((t-c+.06)/.06));beam(blade,origin,tip,1.5);blade.scale.multiplyScalar(release);
        if(t>c+.07)blade.visible=false;
      }
      if(variant===2){
        beam(blade,h,new THREE.Vector3(0,1.1,0),.3);
        show(bubble).position.set(0,.95,0);bubble.scale.set(.34,.85,.32);(bubble.material as THREE.MeshBasicMaterial).opacity=.12+after*.48;
        for(let i=0;i<5;i++){const ring=show(this.pieces[58+i]);ring.position.set(0,.35+i*.27,0);ring.rotation.set(Math.PI/2,t*3+i,0,'YXZ');ring.scale.setScalar((.8-.25*after)*power);}
      }
    }else if(element==='earth'){
      show(disc).position.y=.02;disc.scale.setScalar(1.1*release);(disc.material as THREE.MeshStandardMaterial).color.setHex(variant===0?0x3c3027:0x94765b);
      for(let i=0;i<6;i++){
        const rock=show(this.pieces[4+i]),angle=i/6*Math.PI*2;
        if(variant===0){const close=ease((t-.76)/.16),r=.72*(1-close);rock.position.set(Math.cos(angle)*r,-.4+1.15*grow-1.3*ease((t-.57)/.37),Math.sin(angle)*r);rock.scale.set(.48,.85,.48);}
        if(variant===1){const side=i%2?1:-1;rock.position.set(side*(1.1-.82*ease((t-c+.065)/.065)),.35+Math.floor(i/2)*.5,0);rock.scale.set(.34,.45,.6);}
        if(variant===2){if(i<4){rock.position.set(Math.cos(angle)*.3,.15,Math.sin(angle)*.3);rock.scale.set(.26,.35,.25);}else{rock.position.copy(h);rock.scale.setScalar(i===4?.4:.26);rock.position.y+=(i-4)*.3;}}
        rock.scale.multiplyScalar(power);
      }
    }else{
      if(variant===0){show(coil).position.copy(skull).add(new THREE.Vector3(0,-.14,0));coil.scale.set(2.3,1.1,.8);coil.rotation.set(Math.PI/2,0,-1.2+ease((t-c+.07)/.12)*3);(coil.material as THREE.MeshBasicMaterial).opacity=Math.max(0,1-Math.abs(t-c)/.16)*release;}
      if(variant===1){show(bubble).position.copy(skull);bubble.scale.setScalar((.6-.43*ease((t-c+.18)/.2))*power);}
      for(let i=0;i<5;i++){
        const ring=show(this.pieces[58+i]);ring.position.set(0,variant===2?.2+i*.55:skull.y+(i-2)*.12,0);ring.rotation.set(Math.PI/2+(i%2)*.08,t*12+i,0,'YXZ');ring.scale.setScalar((variant===2?.65+i*.12:.65-.36*after)*power);
      }
    }
    for(let i=0;i<48;i++){
      const mesh=show(this.pieces[10+i]),seed=i*2.39996,phase=(t*2+i/48)%1;
      if(element==='fire'){const r=(.15+phase*.4)*(variant===2?1.5:1);mesh.position.set(heart.x+Math.cos(seed)*r,heart.y+phase*(variant===2?1.5:.9),heart.z+Math.sin(seed)*r);mesh.scale.set(.7,2.8+Math.sin(i+t*50),.7);}
      if(element==='water'){const r=variant===0?.32:.65;mesh.position.set(skull.x+Math.cos(seed)*r,variant===0?skull.y-.35+phase*.7:.1+phase*1.7,skull.z+Math.sin(seed)*r);mesh.scale.setScalar(variant===0?.8:1.4);}
      if(element==='earth'){mesh.position.set(Math.cos(seed)*(.4+phase),.06+Math.sin(phase*Math.PI)*.4,Math.sin(seed)*(.4+phase));mesh.rotation.set(seed,t*4,seed);}
      if(element==='air'){const a=seed+t*18,r=.35+phase*.45;mesh.position.set(Math.cos(a)*r,variant===2?phase*2.8:skull.y+Math.sin(seed)*.4,Math.sin(a)*r);mesh.scale.set(.4,.4,3);mesh.rotation.y=-a;}
      mesh.scale.multiplyScalar(power*(1-phase));
    }
    if(bubble.material instanceof THREE.ShaderMaterial){bubble.material.uniforms.t.value=t*move.duration;bubble.material.uniforms.alpha.value=bubble.material.opacity;}
    for(let i=65;i<67;i++)(this.pieces[i].material as THREE.ShaderMaterial).uniforms.time.value=t*move.duration;
    (this.pieces[63].material as THREE.ShaderMaterial).uniforms.time.value=t*move.duration;
  }
  clear():void {
    for(const m of this.pieces){m.geometry.dispose();for(const mat of Array.isArray(m.material)?m.material:[m.material])mat.dispose();}
    this.group.clear();this.pieces=[];this.stamp='';
  }
}

