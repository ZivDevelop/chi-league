import { GUARD, lerpPose, type Pose } from '@/render/poses';
import type { ElementId } from '@/data/elements';
import type { ExecutionKind } from './simulation';
import { assassination, ease, type ExecutionVariant } from './arsenal';

export const UNAWARE:Pose={hips:[0,0,0],spine:[.025,0,0],neck:[0,0,0],shoulderL:[.06,0,.08],shoulderR:[-.04,0,-.08],elbowL:[-.12,0,0],elbowR:[-.15,0,0],hipL:[0,0,.04],hipR:[0,0,-.04],kneeL:[-.04,0,0],kneeR:[-.04,0,0]};
const reach:Pose={spine:[.18,-.12,0],shoulderL:[-1.3,0,.18],elbowL:[-.8,0,0],shoulderR:[-.6,-.25,-.25],elbowR:[-1.7,0,0],hipL:[.45,0,.08],kneeL:[-.55,0,0]};
const clasp:Pose={spine:[-.12,0,0],shoulderL:[-1.6,0,.18],shoulderR:[-1.6,0,-.18],elbowL:[-1.8,0,0],elbowR:[-1.8,0,0],neck:[-.12,0,0]};
const kneel:Pose={spine:[.35,0,0],hipL:[1.35,0,.18],hipR:[.25,0,-.18],kneeL:[-1.7,0,0],kneeR:[-1.9,0,0]};
const spread:Pose={shoulderL:[-.9,0,1.15],shoulderR:[-.9,0,-1.15],elbowL:[-.3,0,0],elbowR:[-.3,0,0],spine:[-.18,0,0]};
const limp:Pose={spine:[.18,0,0],neck:[.4,.18,0],shoulderL:[.05,0,.25],shoulderR:[.1,0,-.2],elbowL:[-.25,0,0],elbowR:[-.2,0,0],hipL:[.18,0,.1],hipR:[-.08,0,-.1],kneeL:[-.35,0,0],kneeR:[-.1,0,0]};
interface Choreo { wind:Pose;strike:Pose;release:Pose;caught:Pose;hit:Pose }
const MOVES:Record<ElementId,Choreo[]>={
  fire:[
    {wind:{...reach,spine:[.12,-.65,0],shoulderR:[-.35,-.4,-.2],elbowR:[-2,0,0]},strike:{...reach,spine:[.3,.25,0],shoulderR:[-1.5,0,-.12],elbowR:[-.15,0,0]},release:{spine:[.1,-.45,0],shoulderR:[-.55,0,-.2],elbowR:[-1.4,0,0]},caught:{...UNAWARE,neck:[-.1,0,0]},hit:{...spread,spine:[-.38,.12,0],neck:[-.3,0,0]}},
    {wind:{...clasp,shoulderL:[-2.5,0,.35],shoulderR:[-2.5,0,-.35]},strike:{...clasp,spine:[-.28,0,0],elbowL:[-2.25,0,0],elbowR:[-2.25,0,0],hipL:[.6,0,.15],kneeL:[-.8,0,0]},release:{...kneel,shoulderL:[-.9,0,.8],shoulderR:[-.9,0,-.8]},caught:{...clasp,spine:[-.2,0,0]},hit:{...clasp,spine:[.35,0,0],neck:[.4,0,0]}},
    {wind:{...kneel,shoulderR:[-.5,0,-.2],elbowR:[-2,0,0],shoulderL:[-1.5,0,.2]},strike:{...reach,spine:[.4,.35,0],shoulderR:[-1.5,0,0],elbowR:[-.05,0,0]},release:{...spread,spine:[-.15,0,0],hipL:[.4,0,.2],kneeL:[-.6,0,0]},caught:{...UNAWARE,spine:[.1,0,0]},hit:{...spread,neck:[-.45,0,0],spine:[-.5,0,0]}},
  ],
  water:[
    {wind:{...reach,shoulderL:[-1.9,0,.55],shoulderR:[-1.9,0,-.55],elbowL:[-.6,0,0],elbowR:[-.6,0,0]},strike:{...clasp,shoulderL:[-1.65,0,.7],shoulderR:[-1.65,0,-.7],elbowL:[-1.1,0,0],elbowR:[-1.1,0,0]},release:{shoulderL:[-.65,0,.6],shoulderR:[-.65,0,-.6],elbowL:[-.2,0,0],elbowR:[-.2,0,0]},caught:{...clasp,neck:[-.22,0,0]},hit:{...clasp,spine:[.4,0,0],neck:[.32,0,0]}},
    {wind:{...kneel,spine:[.7,.4,0],shoulderR:[-.35,0,-.5],elbowR:[-.15,0,0]},strike:{...kneel,spine:[.2,-.65,0],shoulderR:[-2.1,0,-.25],elbowR:[-.12,0,0],shoulderL:[-.4,0,.8]},release:{...kneel,shoulderR:[-1,0,-.8],spine:[.1,.2,0]},caught:{...spread,hipL:[1.05,0,.15],hipR:[-.5,0,-.15],kneeL:[-.15,0,0],kneeR:[-.2,0,0],spine:[-.4,0,0]},hit:{...spread,neck:[-.4,.2,0]}},
    {wind:{...reach,spine:[.1,-1,0],shoulderR:[-.9,0,-1.2]},strike:{...clasp,spine:[.35,.65,0],shoulderR:[-1.3,0,.6],elbowR:[-1.6,0,0]},release:{...spread,spine:[.1,-.7,0]},caught:{...clasp,shoulderL:[-.6,0,.15],shoulderR:[-.6,0,-.15]},hit:{...clasp,spine:[.5,0,0],neck:[.4,0,0]}},
  ],
  earth:[
    {wind:{...kneel,spine:[.65,0,0],shoulderL:[-.3,0,.4],shoulderR:[-.3,0,-.4],elbowL:[-.2,0,0],elbowR:[-.2,0,0]},strike:{...spread,shoulderL:[-1.9,0,.7],shoulderR:[-1.9,0,-.7]},release:{...kneel,spine:[.7,0,0],shoulderL:[-.6,0,.2],shoulderR:[-.6,0,-.2]},caught:{...spread,spine:[.1,0,0],hipL:[.2,0,.25],hipR:[.2,0,-.25]},hit:{...clasp,neck:[-.2,0,0]}},
    {wind:{...spread,hipL:[.3,0,.3],hipR:[.3,0,-.3],kneeL:[-.5,0,0],kneeR:[-.5,0,0]},strike:{...clasp,spine:[.4,0,0],shoulderL:[-1.4,0,-.35],shoulderR:[-1.4,0,.35]},release:{...kneel,shoulderL:[-.5,0,.2],shoulderR:[-.5,0,-.2]},caught:{...spread,spine:[.25,0,0]},hit:{...clasp,spine:[.65,0,0],neck:[.4,0,0]}},
    {wind:{...reach,shoulderR:[-3,0,-.2],elbowR:[-.55,0,0],spine:[-.2,-.5,0]},strike:{...kneel,spine:[.8,.3,0],shoulderR:[-.9,0,-.2],elbowR:[-.1,0,0]},release:{...kneel,spine:[.5,.2,0],shoulderR:[-.25,0,-.35]},caught:{...kneel,shoulderL:[-.8,0,.4],shoulderR:[-.8,0,-.4]},hit:{...kneel,spine:[1,0,0],neck:[.5,0,0]}},
  ],
  air:[
    {wind:{...reach,spine:[.1,-1,.1],shoulderR:[-1,0,-1.1],elbowR:[-.4,0,0]},strike:{...reach,spine:[.2,1,-.12],shoulderR:[-1.5,0,1.1],elbowR:[-.05,0,0]},release:{spine:[.1,.7,0],shoulderR:[-.7,0,1.3],shoulderL:[-.4,0,.6]},caught:UNAWARE,hit:{...UNAWARE,spine:[.25,-.5,0],neck:[.3,.4,0]}},
    {wind:{...spread,shoulderL:[-1.8,0,.8],shoulderR:[-1.8,0,-.8]},strike:{...clasp,shoulderL:[-1.65,0,.2],shoulderR:[-1.65,0,-.2],elbowL:[-.65,0,0],elbowR:[-.65,0,0]},release:{...spread,spine:[.15,0,0]},caught:{...clasp,spine:[-.15,0,0]},hit:{...clasp,spine:[.65,0,0],neck:[.4,0,0]}},
    {wind:{...kneel,shoulderL:[-.3,0,.6],shoulderR:[-.3,0,-.6]},strike:{...spread,shoulderL:[-2.8,0,.25],shoulderR:[-2.8,0,-.25],spine:[-.22,0,0]},release:{...kneel,spine:[.8,0,0],shoulderL:[-.7,0,.2],shoulderR:[-.7,0,-.2]},caught:{...spread,hipL:[.45,0,.18],hipR:[.2,0,-.18],kneeL:[-.9,0,0],kneeR:[-.65,0,0]},hit:{...kneel,spine:[.7,0,0]}},
  ],
};
/** Shared by the assassination timelines here and by `cinematic.ts`'s scenes: lerp through authored poses on a common clock. */
export function sequence(keys:Array<[number,Pose]>,t:number):Pose {
  for(let i=1;i<keys.length;i++)if(t<=keys[i][0])return lerpPose({...UNAWARE,...keys[i-1][1]},{...UNAWARE,...keys[i][1]},ease((t-keys[i-1][0])/(keys[i][0]-keys[i-1][0])));
  return {...UNAWARE,...keys[keys.length-1][1]};
}
export function executionPose(element:ElementId,kind:ExecutionKind,progress:number,contactAt:number,victim=false,variant:ExecutionVariant=0):{pose:Pose;lower:number;roll:number;turn:number} {
  const t=Math.max(0,Math.min(1,progress)),m=MOVES[element][variant],a=assassination(element,variant),c=contactAt;
  const fall=ease((t-c-.045)/(1-c-.09)),capture=a.capture;
  if(victim){
    let pose=sequence([[0,UNAWARE],[capture,UNAWARE],[capture+.09,m.caught],[c-.025,m.caught],[c+.025,m.hit],[.98,limp]],t);
    let lower=-.48*fall,roll=-1.48*fall;
    // Drowning and vacuum have a tightening struggle, followed by a weightless release.
    if((element==='water'&&variant===0)||(element==='air'&&variant===1)){
      const struggle=ease((t-capture)/.1)*(1-ease((t-c+.04)/.09));
      if(struggle>0)pose={...pose,spine:[(pose.spine?.[0]??0)+Math.sin(t*75)*.035*struggle,(pose.spine?.[1]??0)+Math.sin(t*40)*.07*struggle,0]};
    }
    if(element==='water'&&variant===1){roll=-1.35*ease((t-capture)/.2);lower=-.25*ease((t-capture)/.2)-.23*fall;}
    if(element==='earth'&&variant===0){lower=-2.35*ease((t-.5)/.35);roll=0;}
    if(element==='earth'&&variant===2){lower=-.5*ease((t-capture)/.12)-.15*fall;roll=-1.2*fall;}
    if(element==='air'&&variant===2){lower=1.25*ease((t-capture)/.2)*(1-ease((t-c)/.13))-.48*fall;roll=-1.48*fall;}
    return {pose,lower,roll,turn:0};
  }
  const arrival:Pose=kind==='aerial'?{...reach,hipL:[1.3,0,.2],kneeL:[-1.8,0,0],shoulderR:[-2.8,0,-.25]}:reach;
  return {pose:sequence([[0,GUARD],[capture*.65,arrival],[capture,arrival],[capture+.1,m.wind],[c-.055,m.wind],[c,m.strike],[c+.04,m.strike],[.88,m.release],[1,GUARD]],t),lower:0,roll:0,turn:0};
}
