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

/**
 * A multi-key martial-arts track for one move (or one chain step):
 *
 *   entry → anticipate → load → STRIKE → follow → guard
 *
 * The cast window covers entry..strike, so contact lands exactly on the sim's
 * release tick; recovery covers strike..guard. Key times are not authored in
 * seconds: they are derived from each ability's own castTime and recovery, so
 * a 4-tick jab and a 90-tick ultimate share one vocabulary.
 */
export interface MoveTrack {
  anticipate: Pose;
  load: Pose;
  strike: Pose;
  follow: Pose;
  /** Kicks and stomps: the skinned body takes the track's legs, and walking never overrides them. */
  legs?: boolean;
  /** Body hop in world units at [anticipate, load, strike, follow]. Jump kicks and ultimate lifts. */
  rise?: [number, number, number, number];
  /** Whole turns the hips spin through between load and strike (spinning kicks). Sign picks the direction. */
  spin?: number;
  /** Ultimates: charge with lift, hold the wind-up, explosive release. */
  beats?: 3;
  /** 'fixed' tracks are already authored for the hand the sim releases from and are never mirrored. */
  side?: 'auto' | 'fixed';
}

export interface MoveSample { pose: Pose; rise: number }

interface Key { pose: Pose; rise: number; yaw: number }

const withYaw = (pose: Pose, yaw: number): Pose => {
  if (!yaw) return pose;
  const hips = pose.hips ?? [0, 0, 0];
  return { ...pose, hips: [hips[0], hips[1] + yaw, hips[2]] };
};
const blend = (a: Key, b: Key, t: number): MoveSample & { yaw: number } => ({
  pose: lerpPose(a.pose, b.pose, t), rise: a.rise + (b.rise - a.rise) * t, yaw: a.yaw + (b.yaw - a.yaw) * t,
});

/** Converts a legacy {cast, strike} pair into a track, so every caller speaks one format. */
export const trackFromPair = (pair: AbilityPose): MoveTrack =>
  ({ anticipate: lerpPose(GUARD, pair.cast, 0.45), load: pair.cast, strike: pair.strike, follow: lerpPose(pair.strike, GUARD, 0.25) });

/**
 * Samples a track. `phase` is the sim state; `start`/`end` bound that state's
 * window in ticks (fractional render ticks allowed).
 */
export function sampleMove(track: MoveTrack, phase: 'cast' | 'active' | 'recovery', tick: number, start: number, end: number, entry: Pose = GUARD): MoveSample {
  const span = Math.max(1, end - start);
  const t = clamp01((tick - start) / span);
  const r = track.rise ?? [0, 0, 0, 0];
  const turns = (track.spin ?? 0) * Math.PI * 2;
  const E: Key = { pose: entry, rise: 0, yaw: 0 };
  const A: Key = { pose: track.anticipate, rise: r[0], yaw: 0 };
  const L: Key = { pose: track.load, rise: r[1], yaw: turns ? Math.sign(turns) * 0.45 : 0 };
  const S: Key = { pose: track.strike, rise: r[2], yaw: -turns };
  let out: MoveSample & { yaw: number };
  if (phase === 'cast') {
    if (track.beats === 3) {
      // Charge (rising into the anticipation), a held wind-up that trembles with
      // stored chi, then an explosive release over the last few frames.
      const release = Math.min(0.22, Math.max(0.1, 8 / span));
      const charge = 0.42, hold = 1 - release;
      if (t < charge) out = blend(E, A, smooth(t / charge));
      else if (t < hold) {
        const u = (t - charge) / (hold - charge);
        out = blend(A, L, coil(smooth(u)));
        const shiver = Math.sin(tick * 2.1) * 0.018 * u;
        const spine = out.pose.spine ?? [0, 0, 0];
        out.pose.spine = [spine[0] + shiver, spine[1], spine[2] + shiver * 0.6];
      } else out = blend(L, S, snap((t - hold) / release));
    } else {
      // Contact needs a few frames of visible snap however short the cast is.
      const strikeFrac = Math.min(0.5, Math.max(0.24, (span <= 8 ? span * 0.45 : Math.min(6, span * 0.35)) / span));
      const pre = 1 - strikeFrac;
      // Very short jabs go straight into the load; anything longer shows the anticipation first.
      const antEnd = span <= 6 ? 0 : pre * 0.4;
      if (t < antEnd) out = blend(E, A, smooth(t / antEnd));
      else if (t < pre) out = blend(antEnd > 0 ? A : E, L, coil(smooth((t - antEnd) / (pre - antEnd))));
      else out = blend(L, S, snap((t - pre) / strikeFrac));
    }
  } else if (phase === 'active') {
    out = { pose: track.strike, rise: r[2], yaw: 0 };
  } else {
    // A full spin has come back around, so recovery starts from yaw 0.
    const Sr: Key = { ...S, yaw: 0 };
    const F: Key = { pose: track.follow, rise: r[3], yaw: 0 };
    const G: Key = { pose: GUARD, rise: 0, yaw: 0 };
    // Hold the contact silhouette for a beat, carry through, then spring home.
    const holdEnd = Math.min(0.15, Math.max(0.05, 2 / span));
    const followEnd = holdEnd + (1 - holdEnd) * 0.36;
    if (t < holdEnd) out = blend(Sr, Sr, 0);
    else if (t < followEnd) out = blend(Sr, F, smooth((t - holdEnd) / (followEnd - holdEnd)));
    else out = blend(F, G, settle((t - followEnd) / (1 - followEnd)));
  }
  return { pose: withYaw(out.pose, out.yaw), rise: Math.max(0, out.rise) };
}

/** Reach the release pose at the cast boundary, then follow through without replaying the strike. */
export function attackPoseAt(move: MoveTrack | AbilityPose, phase: 'cast' | 'recovery', tick: number, start: number, end: number, entry: Pose = GUARD): Pose {
  const track = 'load' in move ? move : trackFromPair(move);
  return sampleMove(track, phase, tick, start, end, entry).pose;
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
