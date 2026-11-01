import { interpolateTargetPose } from './pose-interpolation';
import type { EffectMotion } from './motion';
import { validSculpt, type Sculpt } from './shapes';
import { AUTHORED_TEMPLATE, type ElementId, type AbilitySlot } from '@/data/elements';
import { GUARD, JOINTS, lerpPose, type Pose, type Euler3 } from '@/render/poses';
export interface Frame { time:number; pose:Pose; victim:Pose; root:Euler3; victimRoot:Euler3 }
/**
 * An effect's own damage volume. A sphere of `radius` rides the effect's
 * from -> to path for the length of the track, so the thing you watch travel is
 * the thing that connects. `interval` 0 hits each victim once per cast; a
 * positive value is a repeat cadence in seconds, for a wall or a stream.
 */
export interface EffectHit { radius:number; damage:number; poiseDamage:number; knockback:number; interval:number }
export const freshHit=():EffectHit=>({radius:.7,damage:10,poiseDamage:8,knockback:4,interval:0});
export interface EffectTrack { hit?:EffectHit; motion?:EffectMotion; sculpt?:Sculpt; id:string; ability:string; element:ElementId; start:number; end:number; from:Euler3; to:Euler3; scale:number }
export interface Move { legMode?:LegMode; beats?:MoveBeat[]; version:1; id:string; name:string; element:ElementId; kind:'move'|'ultimate'|'finisher'; slot:AbilitySlot; base:string; duration:number; release:number; damage:number; enabled:boolean; frames:Frame[]; effects:EffectTrack[] }
export const STORAGE='chi-arena.move-studio.v1';
export let moves:Move[]=[];
export const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
export function freshMove():Move { return {legMode:'walking',version:1,id:'studio_'+crypto.randomUUID(),name:'My new move',element:'fire',kind:'move',slot:'primary',base:AUTHORED_TEMPLATE.id,duration:1.2,release:.45,damage:15,enabled:false,frames:[0,.45,1.2].map(time=>({time,pose:clone(GUARD),victim:clone(GUARD),root:[0,0,0],victimRoot:[0,0,-1.5]})),effects:[]}; }
export function sample(move:Move,time:number):Frame {
  const keys=move.frames; const b=keys.findIndex(k=>k.time>time); const a=b<0?keys[keys.length-1]:keys[Math.max(0,b-1)],next=b<0?a:keys[b];
  let t=Math.max(0,Math.min(1,(time-a.time)/Math.max(.001,next.time-a.time))); t=t*t*(3-2*t);
  const vec=(x:Euler3,y:Euler3):Euler3=>x.map((v,i)=>v+(y[i]-v)*t) as Euler3;
  return {time,pose:lerpPose(a.pose,next.pose,t),victim:interpolateTargetPose(a.victim,next.victim,t),root:vec(a.root,next.root),victimRoot:vec(a.victimRoot,next.victimRoot)};
}
export function validate(value:unknown):Move {
 const m=value as Move,finite=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
 const vec=(v:unknown)=>Array.isArray(v)&&v.length===3&&v.every(n=>finite(n,-100,100));
 const pose=(p:Pose)=>p&&typeof p==='object'&&Object.keys(p).every(j=>JOINTS.includes(j as typeof JOINTS[number])&&vec(p[j as typeof JOINTS[number]]));
 if(!m||m.version!==1||!/^studio_[\w-]+$/.test(m.id)||typeof m.name!=='string'||!m.name.trim()||m.name.length>64||!['fire','water','earth','air'].includes(m.element)||!['move','ultimate','finisher'].includes(m.kind)||!['primary','secondary','utility','ultimate'].includes(m.slot)||typeof m.base!=='string'||!finite(m.duration,.2,10)||!finite(m.release,.05,m.duration-.05)||!finite(m.damage,0,200)||typeof m.enabled!=='boolean'||!Array.isArray(m.frames)||!m.frames.length||m.frames.length>200||!Array.isArray(m.effects)||m.effects.length>12) throw Error('Invalid move file or limits exceeded.');
 for(const f of m.frames)if(!finite(f.time,0,m.duration)||!pose(f.pose)||!pose(f.victim)||!vec(f.root)||!vec(f.victimRoot))throw Error('Invalid pose keyframe.');
 m.frames.sort((a,b)=>a.time-b.time);
 if(m.frames.some((f,i)=>i>0&&f.time===m.frames[i-1].time))throw Error('Keyframe times must be unique.');
 for(const e of m.effects)if(typeof e.id!=='string'||typeof e.ability!=='string'||!['fire','water','earth','air'].includes(e.element)||!finite(e.start,0,m.duration)||!finite(e.end,e.start+.01,m.duration)||!vec(e.from)||!vec(e.to)||!finite(e.scale,.1,5))throw Error('Invalid effect track.');
 for(const e of m.effects)if(e.sculpt!==undefined&&(!validSculpt(e.sculpt)||e.ability!=='shape_'+e.sculpt.kind)||e.ability.startsWith('shape_')&&!e.sculpt)throw Error('Invalid elemental shape.');
 for(const e of m.effects)if(e.hit&&(!finite(e.hit.radius,.1,8)||!finite(e.hit.damage,0,200)||!finite(e.hit.poiseDamage,0,200)||!finite(e.hit.knockback,0,40)||!finite(e.hit.interval,0,5)))throw Error('Invalid effect hitbox.');
 if(m.effects.reduce((sum,e)=>sum+(e.hit?e.hit.damage:0),0)>400)throw Error('Effect hitboxes total more than 400 damage. Lower them before saving.');
 for(const e of m.effects)if(e.motion&&(!finite(e.motion.yaw,-360,360)||!finite(e.motion.pitch,-90,90)||typeof e.motion.facePath!=='boolean'||!finite(e.motion.lengthEnd,.1,20)))throw Error('Invalid effect direction or length.');
 if(m.legMode!==undefined&&!['grounded','walking','authored','directional'].includes(m.legMode))throw Error('Invalid leg mode.');
 if(m.beats!==undefined){if(!Array.isArray(m.beats)||m.beats.length>15)throw Error('Maximum 16 attacks per move.');let previous=m.release;for(const beat of m.beats){if(!finite(beat.time,previous+.05,m.duration-.05)||typeof beat.base!=='string'||!finite(beat.damage,0,200))throw Error('Invalid combo attack timing.');previous=beat.time;}}
 return clone(m);
}
export function restoreMoves(){try{const data=JSON.parse(localStorage.getItem(STORAGE)??'[]');moves=Array.isArray(data)?data.slice(0,100).map(validate):[];}catch{moves=[];}}
export function saveMove(move:Move){ const clean=validate(move),next=moves.filter(m=>m.id!==clean.id);if(next.length>=100)throw Error('Library is full (100 moves). Export or delete a move first.');if(clean.kind==='finisher'&&clean.enabled)next.forEach(m=>{if(m.element===clean.element&&m.kind==='finisher')m.enabled=false;});next.push(clean);localStorage.setItem(STORAGE,JSON.stringify(next));moves=next; }
export function deleteMove(id:string){const next=moves.filter(m=>m.id!==id);localStorage.setItem(STORAGE,JSON.stringify(next));moves=next;}
export const customMove=(id:string|null)=>moves.find(m=>m.enabled&&m.kind!=='finisher'&&m.id===id);
export const customFinisher=(element:ElementId)=>moves.find(m=>m.enabled&&m.kind==='finisher'&&m.element===element);
export type LegMode = 'grounded' | 'walking' | 'authored' | 'directional';
export interface MoveBeat { time:number; base:string; damage:number }
export const legModeOf=(move:Move):LegMode=>move.legMode??'walking';
export const beatsOf=(move:Move):MoveBeat[]=>[{time:move.release,base:move.base,damage:move.damage},...(move.beats??[])];
/** Append edited poses, effects and real release events without sharing mutable data. */
export function appendMove(target:Move,source:Move,gap=.1):Move {
 if(target.kind==='finisher'||source.kind==='finisher')throw Error('Finishers use one execution contact. Chain combat moves or ultimates instead.');
 if(target.element!==source.element)throw Error('Choose a saved attack from the same element.');
 if(!Number.isFinite(gap)||gap<.02||gap>2)throw Error('Transition must be between 0.02 and 2 seconds.');
 const out=clone(target),copy=clone(source),offset=target.duration+gap;
 out.duration=offset+copy.duration;
 if(out.duration>10)throw Error('The combo would exceed 10 seconds. Shorten the move or transition gap first.');
 if(out.effects.length+copy.effects.length>12)throw Error('The combo would exceed 12 effects. Remove an effect before appending.');
 const existing=out.frames.filter(f=>f.time<target.duration);existing.push(sample(target,target.duration));
 const following=copy.frames.filter(f=>f.time>0);following.unshift(sample(copy,0));
 out.frames=[...existing,...following.map(f=>({...f,time:f.time+offset}))];
 out.effects.push(...copy.effects.map(e=>({...e,id:crypto.randomUUID(),start:e.start+offset,end:e.end+offset})));
 out.beats=[...(out.beats??[]),...beatsOf(copy).map(b=>({...b,time:b.time+offset}))];
 return validate(out);
}


