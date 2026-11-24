import { GUARD, lerpPose, type AbilityPose, type Pose } from './poses';
import type { ElementId } from '@/data/elements';

const smooth = (t: number) => { const x = Math.max(0, Math.min(1,t)); return x*x*(3-2*x); };
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
/** Coils a little past the windup, then eases back into it: the body loads before it fires. */
const coil = (t: number) => { const x = clamp01(t); const s = 1.7; return 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2); };
/** Snaps out fast and overshoots the strike by about 12%, landing on it exactly at contact. */
const snap = (t: number) => { const x = clamp01(t); const s = 1.95; return 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2); };
/** Damped spring back to guard: swings a few percent past it, then settles. Exactly 1 at the end. */
const settle = (t: number) => { const x = clamp01(t); const spring = 1 - Math.exp(-6.5 * x) * Math.cos(7.5 * x); const tail = x ** 4; return spring * (1 - tail) + tail; };

/** Reach the release pose at the cast boundary, then follow through without replaying the strike. */
export function attackPoseAt(pair: AbilityPose, phase: 'cast' | 'recovery', tick: number, start: number, end: number, entry: Pose = GUARD): Pose {
  const t = Math.max(0, Math.min(1, (tick-start)/Math.max(1,end-start)));
  if(phase === 'cast') {
    // Short jabs spend fewer frames loading; long ultimates hold their recognizable anticipation.
    const loadEnd = end-start <= 6 ? 0.35 : 0.58;
    if(t < loadEnd) return lerpPose(entry,pair.cast,coil(smooth(t/loadEnd)));
    return lerpPose(pair.cast,pair.strike,snap((t-loadEnd)/(1-loadEnd)));
  }
  // Preserve the contact silhouette briefly, including during whiff-extended recovery, then spring home.
  return lerpPose(pair.strike,GUARD,settle((t-0.12)/0.88));
}

/** Element-specific whole-body articulation, with zero displacement at contact. */
export function martialAccent(pose: Pose, element: ElementId, t: number, hand = 1): Pose {
  const beat = Math.sin(Math.PI * Math.max(0, Math.min(1, t)));
  const twist = { fire: 0.22, water: 0.36, earth: 0.12, air: 0.3 }[element] * beat * hand;
  const result = { ...pose };
  const spine = pose.spine ?? [0, 0, 0], hips = pose.hips ?? [0, 0, 0];
  result.spine = [spine[0] + beat * (element === 'fire' ? 0.1 : 0.03), spine[1] + twist, spine[2] + (element === 'water' ? beat * 0.08 : 0)];
  result.hips = [hips[0] + (element === 'earth' ? beat * 0.09 : 0), hips[1] - twist * 0.45, hips[2]];
  return result;
}
