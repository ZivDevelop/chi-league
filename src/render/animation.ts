import { GUARD, lerpPose, type AbilityPose, type JointName, type Pose } from './poses';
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
  /**
   * The overshoot just past contact: the body keeps travelling after the
   * element leaves it. Defaults to the strike pushed further along its own
   * load→strike line (see `overshootOf`).
   */
  through?: Pose;
  /** How far the default overshoot carries past the strike (0.24 when omitted). */
  carry?: number;
}

/**
 * Joints that carry the coil and the overshoot. Legs are left alone: knees
 * pushed past their authored angle fold the wrong way, and the stance is what
 * the coil pushes against.
 */
const UPPER: JointName[] = ['hips', 'spine', 'neck', 'shoulderL', 'elbowL', 'shoulderR', 'elbowR'];
const LIMIT: Partial<Record<JointName, number>> = { hips: 1.4, spine: 1.2, neck: 0.7 };

/** `a` pushed away from `b` by `k` on the upper body: a deeper coil, or a carry past contact. */
const extrapolate = (a: Pose, b: Pose, k: number): Pose => {
  const out: Pose = { ...a };
  for (const joint of UPPER) {
    const from = a[joint] ?? [0, 0, 0], to = b[joint] ?? [0, 0, 0];
    const lim = LIMIT[joint] ?? 3.2;
    const v = [0, 1, 2].map((i) => Math.max(-lim, Math.min(lim, from[i] + (from[i] - to[i]) * k))) as [number, number, number];
    // Elbows only bend one way.
    if (joint === 'elbowL' || joint === 'elbowR') v[0] = Math.min(-0.02, v[0]);
    out[joint] = v;
  }
  return out;
};

/** The coil: the load pushed further from the strike, so the release has somewhere to come from. */
const deepCoil = (track: MoveTrack): Pose => extrapolate(track.load, track.strike, track.beats === 3 ? 0.12 : 0.2);
/** Contact, carried on: the arm and torso keep going after the release. */
export const overshootOf = (track: MoveTrack): Pose => track.through ?? extrapolate(track.strike, track.load, track.carry ?? 0.24);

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
  const L: Key = { pose: deepCoil(track), rise: r[1], yaw: turns ? Math.sign(turns) * 0.6 : 0 };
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
      // Very short jabs go straight into the load; anything longer spends most of
      // the wind-up gathering (about 55%) so the element visibly comes to the body.
      const antEnd = span <= 6 ? 0 : pre * 0.55;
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
    // Hold the contact silhouette for a beat, carry PAST it (the body keeps
    // travelling after the element leaves), drift into the follow, spring home.
    const O: Key = { pose: overshootOf(track), rise: r[2] * 0.9 + r[3] * 0.1, yaw: 0 };
    const holdEnd = Math.min(0.12, Math.max(0.04, 2 / span));
    const throughEnd = holdEnd + (1 - holdEnd) * 0.16;
    const followEnd = holdEnd + (1 - holdEnd) * 0.44;
    if (t < holdEnd) out = blend(Sr, Sr, 0);
    else if (t < throughEnd) out = blend(Sr, O, 1 - (1 - (t - holdEnd) / (throughEnd - holdEnd)) ** 2);
    else if (t < followEnd) out = blend(O, F, smooth((t - throughEnd) / (followEnd - throughEnd)));
    else out = blend(F, G, settle((t - followEnd) / (1 - followEnd)));
  }
  return { pose: withYaw(out.pose, out.yaw), rise: Math.max(0, out.rise) };
}

/** Reach the release pose at the cast boundary, then follow through without replaying the strike. */
export function attackPoseAt(move: MoveTrack | AbilityPose, phase: 'cast' | 'recovery', tick: number, start: number, end: number, entry: Pose = GUARD): Pose {
  const track = 'load' in move ? move : trackFromPair(move);
  return sampleMove(track, phase, tick, start, end, entry).pose;
}

/**
 * Element-specific whole-body articulation over the wind-up, with zero
 * displacement at contact so the authored strike lands exactly:
 *
 *   water  Tai Chi: the torso traces a circle while the weight rocks back,
 *          then flows forward (the arms ride the circle, not a straight line).
 *   earth  Hung Gar: the hips sink and square, the spine bows over the root.
 *   fire   Northern Shaolin: a sharp counter-twist late in the load, then snap.
 *   air    Baguazhang: the hips keep turning the circle the feet walk.
 */
export function martialAccent(pose: Pose, element: ElementId, t: number, hand = 1): Pose {
  const x = Math.max(0, Math.min(1, t));
  const beat = Math.sin(Math.PI * x);
  const result = { ...pose };
  const spine = pose.spine ?? [0, 0, 0], hips = pose.hips ?? [0, 0, 0], neck = pose.neck ?? [0, 0, 0];
  switch (element) {
    case 'water': {
      // A full circle of the torso, scaled by the beat so it closes at contact.
      const a = x * Math.PI * 2;
      result.spine = [spine[0] - 0.12 * beat + Math.sin(a) * 0.07 * beat, spine[1] + hand * 0.38 * beat, spine[2] + Math.cos(a) * 0.12 * beat * hand];
      result.hips = [hips[0] - 0.06 * beat, hips[1] - hand * 0.2 * beat, hips[2] - Math.cos(a) * 0.05 * beat * hand];
      result.neck = [neck[0] + 0.06 * beat, neck[1] - hand * 0.18 * beat, neck[2]];
      break;
    }
    case 'earth':
      result.spine = [spine[0] + 0.16 * beat, spine[1] + hand * 0.12 * beat, spine[2]];
      result.hips = [hips[0] + 0.14 * beat, hips[1] - hand * 0.06 * beat, hips[2]];
      result.neck = [neck[0] - 0.12 * beat, neck[1], neck[2]];
      break;
    case 'fire': {
      // Most of the twist arrives late: a whip-crack, not a wind-up.
      const late = Math.sin(Math.PI * Math.pow(x, 2.2));
      result.spine = [spine[0] + 0.1 * late, spine[1] + hand * 0.34 * late, spine[2]];
      result.hips = [hips[0], hips[1] - hand * 0.16 * late, hips[2]];
      break;
    }
    case 'air': {
      const turn = Math.sin(Math.PI * 2 * x) * 0.5 + beat * 0.5;
      result.spine = [spine[0] - 0.05 * beat, spine[1] + hand * 0.32 * turn, spine[2] + 0.06 * beat];
      result.hips = [hips[0], hips[1] - hand * 0.36 * turn, hips[2]];
      result.neck = [neck[0], neck[1] - hand * 0.25 * turn, neck[2]];
      break;
    }
  }
  return result;
}
