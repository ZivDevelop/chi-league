import { customFinisher } from '@/studio/model';
import type { ElementId } from '@/data/elements';

export type ExecutionVariant = 0 | 1 | 2;
export interface Assassination {
  name:string; duration:number; contact:number; capture:number;
  camera:{side:number;distance:number;height:number;focus:number;orbit:number};
}
/** Seconds and normalized beats are shared by simulation, poses, matter and camera. */
export const ARSENAL:Record<ElementId,readonly Assassination[]>={
  fire:[
    {name:'Heartfire Blade',duration:3.15,contact:.56,capture:.26,camera:{side:1.85,distance:3.6,height:1.5,focus:1.2,orbit:-.28}},
    {name:'Ember Garrote',duration:3.4,contact:.69,capture:.27,camera:{side:-1.2,distance:3.8,height:1.65,focus:1.3,orbit:.35}},
    {name:'Phoenix Brand',duration:3.2,contact:.62,capture:.28,camera:{side:1.5,distance:4.6,height:2.3,focus:1.45,orbit:-.4}},
  ],
  water:[
    {name:'Silent Depths',duration:3.8,contact:.74,capture:.27,camera:{side:1.05,distance:3.35,height:1.85,focus:1.45,orbit:.25}},
    {name:'Black Ice',duration:3.1,contact:.62,capture:.3,camera:{side:-1.5,distance:4,height:.95,focus:.85,orbit:.2}},
    {name:'Winter Coil',duration:3.5,contact:.66,capture:.26,camera:{side:1.4,distance:4,height:1.4,focus:1.1,orbit:-.4}},
  ],
  earth:[
    {name:'Unmarked Grave',duration:3.9,contact:.74,capture:.3,camera:{side:1.2,distance:4.8,height:2.9,focus:.65,orbit:.45}},
    {name:'Stone Jaws',duration:3.2,contact:.6,capture:.3,camera:{side:-.9,distance:4.6,height:1.45,focus:1,orbit:.2}},
    {name:'Obsidian Verdict',duration:3.4,contact:.64,capture:.27,camera:{side:1.55,distance:4.3,height:1.35,focus:1.1,orbit:-.3}},
  ],
  air:[
    {name:'Severing Gale',duration:2.9,contact:.52,capture:.29,camera:{side:1.4,distance:3.8,height:1.65,focus:1.4,orbit:-.5}},
    {name:'Vacuum Seal',duration:3.6,contact:.7,capture:.28,camera:{side:-1.1,distance:3.9,height:1.65,focus:1.35,orbit:.3}},
    {name:'Heavenfall',duration:3.5,contact:.65,capture:.27,camera:{side:1.4,distance:5,height:2.1,focus:1.6,orbit:.4}},
  ],
};
export const assassination=(element:ElementId,variant:ExecutionVariant=0):Assassination=>{const custom=customFinisher(element),base=ARSENAL[element][variant];return custom?{...base,name:custom.name,duration:custom.duration,contact:custom.release/custom.duration,capture:Math.min(.25,custom.release/custom.duration*.5)}:base;};
export const ease=(v:number):number=>{const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t);};

export const pairDistance=(element:ElementId,variant:ExecutionVariant):number=>
  element==='earth'?(variant===0?1.8:variant===1?1.35:.9):
  element==='fire'?(variant===0?.7:variant===1?.65:.9):
  element==='water'&&variant===0?.8:element==='air'&&variant===1?.8:.9;


export const stockAssassination=(element:ElementId,variant:ExecutionVariant=0):Assassination=>ARSENAL[element][variant];

