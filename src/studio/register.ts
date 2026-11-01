import { ABILITY_SLOTS, PLAYABLE_ELEMENTS, getKit, type AbilityDef, type StudioHitbox } from '@/data/elements';
import { templateById } from './catalog';
import { moves, beatsOf, legModeOf, type Move } from './model';

/**
 * Authored effect hitboxes, flattened for the simulation.
 *
 * Kept on the PARENT definition even for a combo: the effect timeline is one
 * continuous thing that spans every beat, and the sim measures it from the
 * single cast start. Only tracks the author actually armed become boxes.
 */
const hitboxesOf=(m:Move):StudioHitbox[]=>m.effects.filter(e=>e.hit).map(e=>({
 start:e.start,end:e.end,from:[...e.from] as StudioHitbox['from'],to:[...e.to] as StudioHitbox['to'],
 radius:e.hit!.radius,damage:e.hit!.damage,poiseDamage:e.hit!.poiseDamage,knockback:e.hit!.knockback,
 interval:e.hit!.interval,element:e.element,
}));
export function registerMoves(){
 for(const element of PLAYABLE_ELEMENTS) for(const slot of ABILITY_SLOTS){const options=getKit(element).options[slot]; for(let i=options.length-1;i>=0;i--)if(options[i].id.startsWith('studio_'))options.splice(i,1);}
 for(const m of moves){
  if(!m.enabled||m.kind==='finisher')continue;
  const base=templateById(m.element,m.base),beats=beatsOf(m);
  if(!base||beats.some(b=>!templateById(m.element,b.base)||b.base.startsWith('studio_')))continue;
  const make=(template:AbilityDef,damage:number,recovery:number):AbilityDef=>({...template,id:m.id,name:m.name,slot:m.slot,castTime:m.release,recovery,damage,chain:undefined,studioLegMode:legModeOf(m),ultCost:m.kind==='ultimate'?100:undefined,blurb:'Created in Move Studio · '+(base.kind==='authored'?'your effect hitboxes only':base.name+' behavior')});
  const def=make(base,m.damage,m.duration-m.release);
  const hits=hitboxesOf(m);
  if(hits.length)def.studioHits=hits;
  if(beats.length>1){
   def.studioDuration=m.duration;
   def.studioSequence=beats.map((b,i)=>({at:b.time,definition:make(templateById(m.element,b.base)!,b.damage,Math.max(.05,(beats[i+1]?.time??m.duration)-b.time))}));
   def.chiCost=beats.reduce((sum,b)=>sum+templateById(m.element,b.base)!.chiCost,0);
  }
  getKit(m.element).options[m.slot].push(def);
 }
}

export const moveChiCost=(move:Move):number=>beatsOf(move).reduce((sum,b)=>sum+(templateById(move.element,b.base)?.chiCost??0),0);

/** Total damage a move can deal in one cast: template beats plus authored boxes. */
export const moveDamage=(move:Move):{template:number;authored:number}=>({
 template:beatsOf(move).reduce((sum,b)=>sum+(templateById(move.element,b.base)?.kind==='authored'?0:b.damage),0),
 authored:move.effects.reduce((sum,e)=>sum+(e.hit?.damage??0),0),
});
