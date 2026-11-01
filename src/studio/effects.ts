import { applyEffectMotion } from './motion';
import { ElementShape } from './shapes';
import type { Rig } from '@/render/rig';
import { ExecutionEffects } from '@/invasion/execution-effects';
import { DodgeAura } from '@/render/dodge';
import type { ExecutionVariant } from '@/invasion/arsenal';
import * as THREE from 'three';
import { Vfx } from '@/render/vfx';
import { createWorld } from '@/sim/world';
import { updateAbilities } from '@/sim/abilities';
import { abilityById } from '@/data/elements';
import { emptyCommand, BUTTON } from '@/input/command';
import type { EffectTrack } from './model';
/** Each clip uses the original game's effect builders, inside its own movable container. */
export class EffectClip {
 readonly group=new THREE.Group(); private vfx=new Vfx(); private world=createWorld({elements:['fire','air']}); private shape?:ElementShape; private age=-1; private execution?:ExecutionEffects; private dodge?:DodgeAura;
 constructor(readonly track:EffectTrack){this.reset();}
 private reset(){this.disposeObjects();this.shape=undefined;if(this.track.sculpt){this.shape=new ElementShape(this.track.sculpt,this.track.element);this.group.add(this.shape.group);this.age=0;return;}this.execution=undefined;this.dodge=undefined;this.vfx=new Vfx();this.group.add(this.vfx.group);const e=this.track,def=abilityById(e.element,e.ability);this.world=createWorld({elements:[e.element,'air']});const f=this.world.fighters[0];f.pos={x:0,z:0};this.world.fighters[1].pos={x:100,z:100}; if(def){f.loadout[def.slot]=def.id;f.activeAbility=def.id;f.state='cast';f.stateUntil=0;f.ult=100;f.chi=100;updateAbilities(this.world,f,this.world.fighters[1],emptyCommand());this.vfx.consume(this.world,this.world.events);this.world.events=[];}if(e.ability.startsWith('execution_')){this.execution=new ExecutionEffects();this.group.add(this.execution.group);this.world.fighters[1].pos={x:0,z:0};}if(e.ability==='dodge_aura'){this.dodge=new DodgeAura(e.element);this.group.add(this.dodge.group);}this.age=0;}
 seek(time:number,rig?:Rig){const e=this.track;this.group.visible=time>=e.start&&time<=e.end;if(!this.group.visible)return;const progress=(time-e.start)/(e.end-e.start),definition=abilityById(e.element,e.ability);
 if(this.shape){this.shape.seek(time-e.start,progress);this.group.position.fromArray(e.from).lerp(new THREE.Vector3(...e.to),progress);this.group.quaternion.identity();this.group.scale.setScalar(e.scale);const socket=e.sculpt!.attach;if(rig&&socket!=='fighter'){const node=rig[socket];node.updateWorldMatrix(true,false);this.group.parent?.updateWorldMatrix(true,false);const matrix=new THREE.Matrix4().copy(this.group.parent?.matrixWorld??new THREE.Matrix4()).invert().multiply(node.matrixWorld);const offset=this.group.position.clone();matrix.decompose(this.group.position,this.group.quaternion,new THREE.Vector3());this.group.position.add(offset.applyQuaternion(this.group.quaternion));}applyEffectMotion(this.group,e,progress);return;}
 const natural=definition?.kind==='arc'?.12:definition?.kind==='hitscan'?.45:definition?.kind==='aoe'?.8:definition?.kind==='vortex'?1:undefined;
 const age=natural?progress*natural:time-e.start;if(age<this.age)this.reset();const def=abilityById(e.element,e.ability);while(this.age+1/60<=age){const dt=1/60;this.age+=dt;this.world.tick++;if(def&&['channel','guard','selfHeal'].includes(def.kind))updateAbilities(this.world,this.world.fighters[0],this.world.fighters[1],{...emptyCommand(),buttons:BUTTON[def.slot]});this.vfx.consume(this.world,this.world.events);this.world.events=[];this.vfx.update(this.world,dt,this.age);}
 if(this.execution){this.world.tick=progress*600;this.execution.update({setup:{player:e.element},world:this.world,execution:{target:1,kind:'rear',variant:Number(e.ability.slice(-1)) as ExecutionVariant,anchor:{x:0,y:0,z:0},drift:{x:0,y:0,z:0},start:0,contact:300,end:600,captured:true,struck:false,from:{x:0,y:0,z:0},to:{x:0,y:0,z:0},victimYaw:0,facing:0}});}this.dodge?.update(progress,0,true);
 const t=Math.min(1,progress);this.group.position.fromArray(e.from).lerp(new THREE.Vector3(...e.to),t);this.group.scale.setScalar(e.scale);this.group.quaternion.identity();applyEffectMotion(this.group,e,progress);
 }
 private disposeObjects(){this.group.traverse(o=>{if(o instanceof THREE.Mesh||o instanceof THREE.Points){o.geometry.dispose();const materials=Array.isArray(o.material)?o.material:[o.material];materials.forEach(m=>m.dispose());}});this.group.clear();}
 dispose(){this.disposeObjects();this.group.removeFromParent();}
}

