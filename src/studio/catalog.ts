import { SHAPES } from './shapes';
import { ABILITY_SLOTS, AUTHORED_TEMPLATE, PLAYABLE_ELEMENTS, abilityById, slotOptions, type AbilityDef, type ElementId } from '@/data/elements';
import { stockAssassination } from '@/invasion/arsenal';
export const effectCatalog=()=>PLAYABLE_ELEMENTS.flatMap(element=>[
 ...ABILITY_SLOTS.flatMap(s=>slotOptions(element,s)).filter(d=>!d.id.startsWith('studio_')).map(d=>({element,id:d.id,name:d.name})),
 ...([0,1,2] as const).map(v=>({element,id:'execution_'+v,name:stockAssassination(element,v).name+' · finisher'})),
 {element,id:'dodge_aura',name:element+' dodge aura'}
]);
export const effectName=(element:ElementId,id:string)=>id.startsWith('shape_')?element+' '+id.slice(6):effectCatalog().find(e=>e.element===element&&e.id===id)?.name??id;
export const validEffect=(element:ElementId,id:string)=>SHAPES.some(k=>id==='shape_'+k)||effectCatalog().some(e=>e.element===element&&e.id===id);

/**
 * Gameplay templates a move may sit on, the empty one first.
 *
 * AUTHORED_TEMPLATE is not a member of any kit — a fighter can never walk into
 * the arena holding it — so it has to be spliced in here rather than read out
 * of the options pool.
 */
export const templateOptions=(element:ElementId):AbilityDef[]=>
 [AUTHORED_TEMPLATE,...ABILITY_SLOTS.flatMap(s=>slotOptions(element,s)).filter(d=>!d.id.startsWith('studio_'))];

/** Resolve a move's `base`. Templates are per element; the empty one is not. */
export const templateById=(element:ElementId,id:string):AbilityDef|undefined=>
 id===AUTHORED_TEMPLATE.id?AUTHORED_TEMPLATE:abilityById(element,id);

/**
 * Everything the template does BY ITSELF, in one plain sentence.
 *
 * This exists because the studio had two unrelated pickers — a gameplay
 * template and an effect library — and nothing on screen said the template
 * brings its own projectile and its own visuals along. People chose an effect,
 * saw a boulder they never picked, and reasonably called it a bug.
 */
export function templateSummary(element:ElementId,id:string):string {
 const d=templateById(element,id);
 if(!d)return 'Unknown gameplay template.';
 if(d.kind==='authored')return 'Brings nothing of its own — no projectile, no sweep, no cost, no visuals. Only the effect hitboxes you place below deal damage.';
 const does:string[]=[];
 if(d.projectile)does.push(`throws ${d.spread?`${d.spread.count} ${d.projectile.body}s`:'a '+d.projectile.body} carrying this move's damage`);
 if(d.onImpact)does.push(`bursts for ${d.onImpact.damage} more damage where it lands`);
 if(d.hazard)does.push('leaves dangerous ground behind');
 if(d.wall)does.push('raises a solid wall');
 if(d.kind==='arc')does.push(`sweeps a ${(d.range??6).toFixed(1)}m cone in front of you`);
 if(d.kind==='hitscan')does.push(`fires an instant ${(d.range??30).toFixed(0)}m line`);
 if(d.kind==='aoe')does.push(`bursts in a ${(d.radius??4).toFixed(1)}m ring around you`);
 if(d.kind==='vortex')does.push(`drags or shoves anyone within ${(d.radius??10).toFixed(1)}m`);
 if(d.kind==='dash')does.push('carries you forward with a contact hitbox');
 if(d.kind==='channel')does.push('streams damage while the move runs');
 if(d.kind==='selfHeal')does.push('heals you and roots you in place');
 if(d.kind==='guard')does.push('holds a guard that reflects shots');
 if(d.status)does.push('applies its own debuff');
 const price=[d.chiCost?`${d.chiCost} chi`:'',d.cooldown?`${d.cooldown}s cooldown`:''].filter(Boolean).join(' + ');
 return `${d.name} also ${does.join(', ')||'does nothing extra'}, and draws its own effects alongside yours${price?` · costs ${price}`:''}.`;
}
