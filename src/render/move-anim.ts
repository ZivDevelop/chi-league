/**
 * MOVE ANIMATION: one multi-key martial-arts track per ability.
 *
 * poses.ts gave every base-kit move a {cast, strike} pair and everything else
 * (arena variants, league ultimates, trainable and trick moves) fell back to a
 * mirrored coil-and-punch. Here every ability id in data/elements.ts gets its
 * own track: anticipate → load → strike → follow-through → settle, with leg
 * keys, built from per-element martial families:
 *
 *   Fire   jab / cross, roundhouse, spinning heel kick, jump kick, two-hand thrust
 *   Water  flowing push-pull, whip, double-arm wave, rising lift, sinking stance
 *   Earth  horse stance, stomp, double punch, lift-and-throw, ground pull, fist slam
 *   Air    circular palm sweep, spin, jump-kick gust, arc wave
 *
 * Every track is authored with the RIGHT hand / right leg leading. The lookup
 * mirrors it when the sim releases a projectile from the left hand, so the
 * striking hand is always the hand the shot leaves from.
 *
 * Timing is NOT authored here: animation.ts derives the key times from each
 * ability's own castTime and recovery, so nothing in the sim changes.
 */
import { ABILITY_SLOTS, PLAYABLE_ELEMENTS, getKit, type AbilityDef } from '@/data/elements';
import type { MoveTrack } from './animation';
import {
  BREATH_LOAD, BREATH_OUT, BURST_LOAD, BURST_OPEN, CHOP_CUT, CHOP_LOAD, COIL, CROUCH, FLICK_LOAD, FLICK_THROW,
  GRASP_PULL, GRASP_REACH, GUARD, HAYMAKER_LOAD, HAYMAKER_SWING, LOB_LOAD, LOB_THROW, LUNGE, MEDITATE,
  OVERHEAD_LOAD, OVERHEAD_SLAM, PALM_LOAD, PALM_THRUST, PUNCH, ROLL_TUCK, SHIELD_STANCE, SKY_POINT, SKY_STRIKE,
  SPIN_KICK, SPIN_LOAD, STORM_STANCE, SUMMON_DROP, SUMMON_LOAD, SURF_STANCE, WALL_LOAD, WALL_RAISE, WHIP_CRACK,
  WHIP_LOAD, mirrorPose, type Pose,
} from './poses';

/** Later poses override earlier ones joint by joint. */
const P = (...parts: Pose[]): Pose => Object.assign({}, ...parts);
const mirrorTrack = (t: MoveTrack): MoveTrack => ({
  ...t, anticipate: mirrorPose(t.anticipate), load: mirrorPose(t.load), strike: mirrorPose(t.strike), follow: mirrorPose(t.follow),
  spin: t.spin ? -t.spin : t.spin,
});
const T = (anticipate: Pose, load: Pose, strike: Pose, follow: Pose, extra: Partial<MoveTrack> = {}): MoveTrack =>
  ({ anticipate, load, strike, follow, ...extra });

/* ================================================================== */
/* Leg sets.                                                           */
/* ================================================================== */

const LEGS_GUARD: Pose = { hipL: GUARD.hipL, kneeL: GUARD.kneeL, hipR: GUARD.hipR, kneeR: GUARD.kneeR };
/** Long front stance, lead (left) knee over the toe, rear leg driving. */
const LEGS_FRONT: Pose = { hipL: [0.62, 0, 0.1], kneeL: [-0.72, 0, 0], hipR: [-0.55, 0, -0.1], kneeR: [-0.22, 0, 0] };
/** Wide, low horse stance: Stone's root, Fire's thrust base. */
const LEGS_HORSE: Pose = { hips: [0.05, 0, 0], hipL: [0.62, 0, 0.5], kneeL: [-1.15, 0, 0], hipR: [0.62, 0, -0.5], kneeR: [-1.15, 0, 0] };
/** Deep sinking stance: weight dropped onto the bent front leg, rear leg long. */
const LEGS_SINK: Pose = { hips: [0.1, 0, 0], hipL: [0.95, 0, 0.32], kneeL: [-1.55, 0, 0], hipR: [-0.15, 0, -0.32], kneeR: [-0.95, 0, 0] };
/** Weight rocked back onto the rear leg: the load of a push. */
const LEGS_BACK: Pose = { hipL: [0.35, 0, 0.14], kneeL: [-0.25, 0, 0], hipR: [0.3, 0, -0.14], kneeR: [-1.0, 0, 0] };
/** Right knee chambered high, standing on the left. */
const LEGS_CHAMBER_R: Pose = { hipL: [0.12, 0, 0.1], kneeL: [-0.38, 0, 0], hipR: [1.5, 0, -0.18], kneeR: [-2.1, 0, 0] };
/** Roundhouse at full extension: the shin whips round at head height. */
const LEGS_ROUND_R: Pose = { hipL: [0.05, 0, 0.12], kneeL: [-0.28, 0, 0], hipR: [1.3, 0.5, -1.1], kneeR: [-0.12, 0, 0] };
/** Front snap kick, heel driving straight out. */
const LEGS_FRONT_KICK_R: Pose = { hipL: [0.1, 0, 0.1], kneeL: [-0.32, 0, 0], hipR: [1.62, 0, -0.08], kneeR: [-0.06, 0, 0] };
/** Airborne: support leg tucked, kicking leg extended (the jump kick). */
const LEGS_JUMP_KICK_R: Pose = { hipL: [1.25, 0, 0.12], kneeL: [-1.9, 0, 0], hipR: [1.5, 0, -0.1], kneeR: [-0.05, 0, 0] };
/** Both knees tucked for take-off. */
const LEGS_TUCK: Pose = { hipL: [1.1, 0, 0.14], kneeL: [-1.8, 0, 0], hipR: [0.9, 0, -0.14], kneeR: [-1.7, 0, 0] };
/** Spinning heel kick: the rear leg swings straight and high behind the turn. */
const LEGS_HEEL_R: Pose = { hipL: [0.15, 0, 0.12], kneeL: [-0.42, 0, 0], hipR: [0.9, -0.3, -1.35], kneeR: [-0.04, 0, 0] };
/** Stamp: the right foot comes down hard in a wide, low base. */
const LEGS_STOMP_R: Pose = { hips: [0.08, 0, 0], hipL: [0.55, 0, 0.42], kneeL: [-1.05, 0, 0], hipR: [0.7, 0, -0.45], kneeR: [-1.2, 0, 0] };
/** Up on the toes, legs long: the rising lift. */
const LEGS_TALL: Pose = { hipL: [0.12, 0, 0.1], kneeL: [-0.08, 0, 0], hipR: [-0.12, 0, -0.1], kneeR: [-0.05, 0, 0] };

/* ================================================================== */
/* Arm and torso shapes.                                               */
/* ================================================================== */

const ARMS_CHAMBER: Pose = { shoulderL: [0.4, 0, 0.22], elbowL: [-2.1, 0, 0], shoulderR: [0.4, 0, -0.22], elbowR: [-2.1, 0, 0] };
const ARMS_DOUBLE_PUNCH: Pose = { shoulderL: [-1.55, 0.1, 0.1], elbowL: [-0.05, 0, 0], shoulderR: [-1.55, -0.1, -0.1], elbowR: [-0.05, 0, 0] };
const ARMS_OVERHEAD: Pose = { shoulderL: [-2.95, 0, 0.32], elbowL: [-0.35, 0, 0], shoulderR: [-2.95, 0, -0.32], elbowR: [-0.35, 0, 0] };
const ARMS_LOW: Pose = { shoulderL: [-0.55, 0, 0.3], elbowL: [-0.12, 0, 0], shoulderR: [-0.55, 0, -0.3], elbowR: [-0.12, 0, 0] };
const ARMS_WIDE: Pose = { shoulderL: [-0.35, 0, 1.35], elbowL: [-0.25, 0, 0], shoulderR: [-0.35, 0, -1.35], elbowR: [-0.25, 0, 0] };
const ARMS_LIFT: Pose = { shoulderL: [-2.2, 0, 0.35], elbowL: [-0.7, 0, 0], shoulderR: [-2.2, 0, -0.35], elbowR: [-0.7, 0, 0] };
const ARMS_BALANCE: Pose = { shoulderL: [-0.7, 0, 1.0], elbowL: [-0.6, 0, 0], shoulderR: [0.35, 0, -0.85], elbowR: [-0.5, 0, 0] };
const ARMS_GUARD_HIGH: Pose = { shoulderL: [-1.1, 0.2, 0.3], elbowL: [-1.9, 0, 0], shoulderR: [-1.05, -0.2, -0.3], elbowR: [-2.0, 0, 0] };

/* ================================================================== */
/* FIRE: short, explosive, linear. Fists and feet.                      */
/* ================================================================== */

const JAB_LOAD = P(COIL, { spine: [0.06, 0.4, 0], shoulderR: [-0.45, 0.6, -0.45], elbowR: [-2.2, 0, 0] });
const JAB = T(P(GUARD, { spine: [0.2, 0.3, 0] }), JAB_LOAD, P(PUNCH, { spine: [0.16, -0.3, 0] }),
  P(PUNCH, { spine: [0.12, -0.36, 0], elbowR: [-0.55, 0, 0] }));
/** The cross: more hip, more shoulder, a longer reach. */
const CROSS = T(P(GUARD, { spine: [0.14, 0.5, 0] }), P(COIL, { hips: [0, 0.3, 0] }),
  P(PUNCH, LEGS_FRONT, { hips: [0.05, -0.32, 0], spine: [0.24, -0.62, 0], shoulderR: [-1.6, -0.12, -0.05] }),
  P(PUNCH, LEGS_FRONT, { hips: [0.04, -0.4, 0], spine: [0.2, -0.75, 0], elbowR: [-0.5, 0, 0] }));
/** A horizontal hooking punch: elbow up, fist sweeping across the centre line. */
const HOOK = T(P(GUARD, { spine: [0.1, 0.45, 0] }),
  P(COIL, { shoulderR: [-0.9, 0.9, -1.2], elbowR: [-1.7, 0, 0] }),
  P(PUNCH, { spine: [0.14, -0.8, 0], shoulderR: [-1.45, -0.7, -0.9], elbowR: [-1.2, 0, 0] }),
  P(PUNCH, { spine: [0.1, -0.95, 0], shoulderR: [-1.3, -0.95, -0.6], elbowR: [-1.4, 0, 0] }));
/** Two-hand thrust from a horse stance. */
const THRUST2 = T(P(GUARD, LEGS_BACK, { spine: [0.05, 0.2, 0] }), P(PALM_LOAD, LEGS_HORSE),
  P(PALM_THRUST, LEGS_HORSE, { spine: [0.28, 0, 0] }), P(PALM_THRUST, LEGS_HORSE, { spine: [0.22, 0, 0], elbowL: [-0.4, 0, 0], elbowR: [-0.4, 0, 0] }),
  { legs: true });
/** Single spear-hand lunge. */
const LANCE = T(P(GUARD, LEGS_BACK), P(PALM_LOAD, LEGS_BACK, { shoulderL: [-1.1, 0.2, 0.3], elbowL: [-1.6, 0, 0] }),
  P(PUNCH, LEGS_FRONT, { spine: [0.38, -0.5, 0], neck: [-0.2, 0.3, 0], shoulderL: [0.35, 0, 0.5], elbowL: [-0.6, 0, 0] }),
  P(PUNCH, LEGS_FRONT, { spine: [0.3, -0.55, 0], shoulderL: [0.2, 0, 0.45], elbowR: [-0.45, 0, 0] }), { legs: true });
const ROUNDHOUSE = T(P(GUARD, { spine: [0.05, 0.35, 0], hipR: [0.1, 0, -0.1] }),
  P(ARMS_GUARD_HIGH, LEGS_CHAMBER_R, { spine: [-0.08, 0.55, 0.15], neck: [0, -0.4, 0] }),
  P(ARMS_BALANCE, LEGS_ROUND_R, { spine: [-0.3, -0.7, 0.32], neck: [0.15, 0.55, 0] }),
  P(ARMS_BALANCE, LEGS_CHAMBER_R, { spine: [-0.15, -0.5, 0.2], neck: [0.1, 0.4, 0], hipR: [1.0, 0.3, -0.6], kneeR: [-1.7, 0, 0] }),
  { legs: true });
const SPIN_HEEL = T(P(GUARD, { spine: [0.1, 0.5, 0] }),
  P(SPIN_LOAD, LEGS_CHAMBER_R, { hipR: [0.7, 0, -0.3], kneeR: [-1.4, 0, 0] }),
  P(ARMS_BALANCE, LEGS_HEEL_R, { spine: [-0.35, -0.5, 0.45], neck: [0.2, 0.5, 0] }),
  P(ARMS_BALANCE, LEGS_GUARD, { spine: [-0.1, -0.3, 0.2], hipR: [0.5, 0, -0.5], kneeR: [-0.9, 0, 0] }),
  { legs: true, spin: 1 });
const FRONT_KICK = T(P(GUARD, { spine: [0.05, 0.15, 0] }), P(ARMS_GUARD_HIGH, LEGS_CHAMBER_R, { spine: [-0.05, 0.1, 0] }),
  P(ARMS_GUARD_HIGH, LEGS_FRONT_KICK_R, { spine: [-0.25, 0, 0], shoulderR: [0.3, 0, -0.5], elbowR: [-0.8, 0, 0] }),
  P(ARMS_GUARD_HIGH, LEGS_CHAMBER_R, { spine: [-0.1, 0, 0] }), { legs: true });
const JUMP_KICK = T(P(CROUCH, ARMS_GUARD_HIGH), P(ARMS_GUARD_HIGH, LEGS_TUCK, { spine: [0.1, 0.25, 0] }),
  P(ARMS_BALANCE, LEGS_JUMP_KICK_R, { spine: [-0.3, -0.2, 0.1], neck: [0.2, 0.1, 0] }),
  P(ARMS_GUARD_HIGH, LEGS_TUCK, { spine: [0, 0, 0] }), { legs: true, rise: [0, 0.18, 0.42, 0.22] });
/** Stamp, then both palms drive the lob upward. */
const MORTAR = T(P(GUARD, LEGS_CHAMBER_R, { hipR: [1.1, 0, -0.2], kneeR: [-1.8, 0, 0] }),
  P(ARMS_CHAMBER, LEGS_STOMP_R, { spine: [0.45, 0, 0] }),
  P(ARMS_LIFT, LEGS_STOMP_R, { spine: [-0.25, 0, 0], neck: [-0.35, 0, 0], shoulderL: [-2.5, 0, 0.3], shoulderR: [-2.5, 0, -0.3], elbowL: [-0.2, 0, 0], elbowR: [-0.2, 0, 0] }),
  P(ARMS_LIFT, LEGS_HORSE, { spine: [-0.1, 0, 0] }), { legs: true });
const FLYING_KICK = T(CROUCH, P(LUNGE, LEGS_TUCK), P(LUNGE, LEGS_JUMP_KICK_R, { spine: [-0.1, -0.3, 0.1] }), P(LUNGE, LEGS_TUCK), { legs: true });
const BURST_SPIN = T(P(BURST_LOAD, { spine: [0.3, 0.6, 0] }), P(BURST_LOAD, LEGS_HORSE), P(BURST_OPEN, LEGS_HORSE),
  P(BURST_OPEN, LEGS_HORSE, { spine: [0.05, 0, 0] }), { legs: true, spin: 1 });
/** Low sweeping spin kick that throws a wave of heat. */
const SWEEP_SPIN = T(P(CROUCH, ARMS_GUARD_HIGH), P(SPIN_LOAD, LEGS_SINK),
  P(ARMS_WIDE, LEGS_SINK, { spine: [0.4, -0.6, 0.2], hipR: [0.45, 0.3, -1.3], kneeR: [-0.05, 0, 0] }),
  P(ARMS_WIDE, LEGS_SINK, { spine: [0.3, -0.4, 0.1] }), { legs: true, spin: 1 });

/* Fire ultimates: charge with lift, hold, explosive release. */
const ULT_LIGHTNING = T(P(SKY_POINT, LEGS_TALL, { spine: [-0.2, 0.2, 0] }),
  P(SKY_POINT, LEGS_SINK, { shoulderR: [-2.6, 0.3, -0.6], elbowR: [-0.3, 0, 0] }), P(SKY_STRIKE, LEGS_SINK), P(SKY_STRIKE, LEGS_FRONT),
  { legs: true, beats: 3, rise: [0.12, 0, 0, 0] });
const ULT_BREATH = T(P(BREATH_LOAD, LEGS_TALL, ARMS_LIFT), P(BREATH_LOAD, LEGS_HORSE), P(BREATH_OUT, LEGS_HORSE), P(BREATH_OUT, LEGS_HORSE),
  { legs: true, beats: 3, rise: [0.1, 0, 0, 0] });
const ULT_STORM_BREATH = T(P(SKY_POINT, LEGS_TALL), P(BREATH_LOAD, LEGS_HORSE), P(BREATH_OUT, LEGS_HORSE, { spine: [0.35, 0, 0] }), P(BREATH_OUT, LEGS_HORSE),
  { legs: true, beats: 3, rise: [0.16, 0, 0, 0] });
const ULT_PHOENIX = T(P(ARMS_OVERHEAD, LEGS_TUCK, { spine: [-0.25, 0, 0] }), P(ARMS_CHAMBER, LEGS_TUCK, { spine: [0.2, 0.4, 0] }),
  P(ARMS_DOUBLE_PUNCH, LEGS_JUMP_KICK_R, { spine: [0.2, -0.1, 0] }), P(ARMS_DOUBLE_PUNCH, LEGS_TUCK),
  { legs: true, beats: 3, spin: 1, rise: [0.38, 0.5, 0.45, 0.2] });
const ULT_RAM = T(P(CROUCH, ARMS_CHAMBER, { spine: [0.5, 0, 0] }), P(PALM_LOAD, LEGS_SINK, { spine: [0.1, 0.5, 0] }),
  P(PALM_THRUST, LEGS_FRONT, { spine: [0.42, -0.1, 0] }), P(PALM_THRUST, LEGS_FRONT, { spine: [0.36, 0, 0] }),
  { legs: true, beats: 3, rise: [0, 0.06, 0, 0] });
const ULT_METEOR = T(P(ARMS_OVERHEAD, LEGS_TALL, { spine: [-0.32, 0, 0], neck: [-0.4, 0, 0] }), P(OVERHEAD_LOAD, LEGS_HORSE),
  P(OVERHEAD_SLAM, LEGS_HORSE), P(OVERHEAD_SLAM, LEGS_HORSE, { spine: [0.5, 0, 0] }), { legs: true, beats: 3, rise: [0.3, 0.12, 0, 0] });

/* ================================================================== */
/* WATER: circular, continuous. Push-pull, the whip, waves, the sink.   */
/* ================================================================== */

// Tai Chi ward-off and push: the hands scoop low across the body (drawing the
// water up off the deck), circle up to the chest as the weight sinks back,
// then the push rolls forward from the back foot.
const PUSH_PULL = T(P(ARMS_LOW, LEGS_SINK, { hips: [0.08, 0.3, 0], spine: [0.32, 0.5, 0.14], shoulderR: [-0.7, 0.8, -0.7], elbowR: [-0.9, 0, 0], shoulderL: [-0.35, -0.2, 0.55], elbowL: [-0.6, 0, 0] }),
  P(ARMS_CHAMBER, LEGS_BACK, { spine: [-0.1, 0.25, 0.08] }),
  P(PALM_THRUST, LEGS_FRONT, { spine: [0.3, -0.25, -0.05], shoulderL: [-1.3, 0.2, 0.4], elbowL: [-0.4, 0, 0] }),
  P(PALM_THRUST, LEGS_FRONT, { spine: [0.22, -0.3, -0.08], elbowR: [-0.35, 0, 0], shoulderL: [-0.9, 0.2, 0.5], elbowL: [-0.8, 0, 0] }),
  { legs: true });
const WHIP = T(P(GUARD, { spine: [0.05, 0.4, -0.05], shoulderR: [-1.2, 0.3, -0.6] }), P(WHIP_LOAD, LEGS_BACK), P(WHIP_CRACK, LEGS_FRONT),
  P(WHIP_CRACK, LEGS_FRONT, { spine: [0.2, -0.95, 0.12], shoulderR: [-1.1, -1.0, -0.3], elbowR: [-0.4, 0, 0] }));
/** Low, fast one-hand snap from the hip. */
const EEL = T(P(GUARD, { spine: [0.1, 0.3, 0] }), P(WHIP_LOAD, { shoulderR: [-0.4, 0.8, -0.8], elbowR: [-1.8, 0, 0] }),
  P(WHIP_CRACK, LEGS_FRONT, { spine: [0.3, -0.6, 0.12], shoulderR: [-1.1, -0.5, -0.1] }),
  P(WHIP_CRACK, LEGS_FRONT, { spine: [0.25, -0.75, 0.1], shoulderR: [-0.95, -0.7, -0.1], elbowR: [-0.5, 0, 0] }));
/** Both arms scoop low and roll a wave forward over the top. */
const DOUBLE_WAVE = T(P(ARMS_LOW, LEGS_SINK, { spine: [0.5, 0, 0] }), P(ARMS_LIFT, LEGS_BACK, { spine: [-0.25, 0, 0], neck: [-0.2, 0, 0] }),
  P(ARMS_DOUBLE_PUNCH, LEGS_FRONT, { spine: [0.38, 0, 0], shoulderL: [-1.3, 0, 0.35], shoulderR: [-1.3, 0, -0.35] }),
  P(ARMS_LOW, LEGS_FRONT, { spine: [0.45, 0, 0] }), { legs: true });
/** Palms rise from the floor to overhead, lifting the water with them. */
const RISING_LIFT = T(P(ARMS_LOW, LEGS_SINK, { spine: [0.45, 0, 0] }), P(ARMS_LOW, LEGS_HORSE, { spine: [0.3, 0, 0], elbowL: [-0.9, 0, 0], elbowR: [-0.9, 0, 0] }),
  P(ARMS_LIFT, LEGS_TALL, { spine: [-0.2, 0, 0], neck: [-0.3, 0, 0], shoulderL: [-2.7, 0, 0.3], shoulderR: [-2.7, 0, -0.3] }),
  P(ARMS_LIFT, LEGS_TALL, { spine: [-0.1, 0, 0] }), { legs: true, rise: [0, 0, 0.06, 0.03] });
/** Rising lift that tips over into a lob. */
const LIFT_LOB = T(P(ARMS_LOW, LEGS_SINK, { spine: [0.45, 0, 0] }), P(LOB_LOAD, LEGS_BACK), P(LOB_THROW, LEGS_FRONT), P(LOB_THROW, LEGS_FRONT, { spine: [0.45, -0.2, 0] }),
  { legs: true });
/** Sinking stance: drop the weight, palms press down and out. */
const SINK_PRESS = T(P(ARMS_LIFT, LEGS_TALL), P(ARMS_LIFT, LEGS_HORSE, { spine: [-0.1, 0, 0] }),
  P(ARMS_LOW, LEGS_SINK, { spine: [0.55, 0, 0], shoulderL: [-0.75, 0, 0.6], shoulderR: [-0.75, 0, -0.6] }),
  P(ARMS_LOW, LEGS_SINK, { spine: [0.5, 0, 0] }), { legs: true });
/** Sink and burst: crouch with arms crossed, then open wide. */
const SINK_BURST = T(P(BURST_LOAD, LEGS_HORSE), P(BURST_LOAD, LEGS_SINK, { spine: [0.6, 0, 0] }), P(BURST_OPEN, LEGS_HORSE), P(BURST_OPEN, LEGS_HORSE),
  { legs: true });
/** Ground pull: reach out low and haul back into the sinking stance. */
const GROUND_PULL = T(P(GUARD, LEGS_FRONT), P(GRASP_REACH, LEGS_FRONT, { spine: [0.6, 0, 0], shoulderL: [-0.9, 0, 0.25], shoulderR: [-0.9, 0, -0.25] }),
  P(GRASP_PULL, LEGS_SINK, { spine: [-0.1, 0, 0] }), P(GRASP_PULL, LEGS_BACK), { legs: true });
const FLICK = T(P(GUARD, { spine: [0.1, 0.3, 0] }), FLICK_LOAD, FLICK_THROW, P(FLICK_THROW, { spine: [0.2, -0.5, 0] }));
/** Both hands flick out together: a spray. */
const DOUBLE_FLICK = T(P(GUARD, ARMS_CHAMBER), P(ARMS_CHAMBER, LEGS_BACK, { spine: [-0.05, 0, 0], elbowL: [-2.4, 0, 0], elbowR: [-2.4, 0, 0] }),
  P(ARMS_WIDE, LEGS_FRONT, { spine: [0.2, 0, 0], shoulderL: [-1.4, 0, 0.6], shoulderR: [-1.4, 0, -0.6] }),
  P(ARMS_WIDE, LEGS_FRONT, { spine: [0.15, 0, 0], shoulderL: [-1.1, 0, 0.8], shoulderR: [-1.1, 0, -0.8] }), { legs: true });
const HEAL = T(P(MEDITATE, ARMS_LOW), P(MEDITATE, ARMS_LIFT), MEDITATE, MEDITATE);

const ULT_COIL = T(P(ARMS_LIFT, LEGS_TALL, { spine: [-0.2, 0.4, 0] }), P(SUMMON_LOAD, LEGS_SINK), P(GRASP_PULL, LEGS_SINK), P(GRASP_PULL, LEGS_HORSE),
  { legs: true, beats: 3, rise: [0.2, 0.06, 0, 0] });
const ULT_SURF = T(P(ARMS_LOW, LEGS_SINK), P(WALL_LOAD, LEGS_SINK), SURF_STANCE, SURF_STANCE, { legs: true, beats: 3, rise: [0, 0.05, 0.1, 0.1] });
const ULT_TSUNAMI = T(P(ARMS_LOW, LEGS_SINK, { spine: [0.6, 0, 0] }), P(ARMS_OVERHEAD, LEGS_TALL, { spine: [-0.3, 0, 0] }),
  P(PALM_THRUST, LEGS_SINK, { spine: [0.5, 0, 0] }), P(PALM_THRUST, LEGS_SINK, { spine: [0.55, 0, 0] }), { legs: true, beats: 3, rise: [0, 0.22, 0, 0] });
const ULT_SPEAR = T(P(ARMS_LIFT, LEGS_TALL), P(LOB_LOAD, LEGS_BACK, { shoulderR: [-2.9, 0.4, -0.3], elbowR: [-1.4, 0, 0] }),
  P(PUNCH, LEGS_FRONT, { spine: [0.42, -0.5, 0], shoulderR: [-1.3, 0, -0.1] }), P(PUNCH, LEGS_FRONT, { spine: [0.36, -0.55, 0] }),
  { legs: true, beats: 3, rise: [0.14, 0, 0, 0] });
const ULT_TRIPLE = T(P(ARMS_WIDE, LEGS_TALL), P(ARMS_CHAMBER, LEGS_BACK, { spine: [-0.1, 0.5, 0] }), P(PALM_THRUST, LEGS_FRONT, { spine: [0.32, -0.3, 0] }),
  P(PALM_THRUST, LEGS_FRONT), { legs: true, beats: 3, spin: 1, rise: [0.12, 0, 0, 0] });
const ULT_HAIL = T(P(ARMS_OVERHEAD, LEGS_TALL), P(ARMS_WIDE, LEGS_HORSE, { shoulderL: [-2.4, 0, 1.0], shoulderR: [-2.4, 0, -1.0] }),
  P(ARMS_DOUBLE_PUNCH, LEGS_SINK, { spine: [0.45, 0, 0], shoulderL: [-1.2, 0, 0.3], shoulderR: [-1.2, 0, -0.3] }),
  P(ARMS_LOW, LEGS_SINK), { legs: true, beats: 3, rise: [0.28, 0.12, 0, 0] });

/* ================================================================== */
/* EARTH: rooted, heavy, square. Horse stance, stomps, slams.           */
/* ================================================================== */

// Hung Gar: knee chambered high, the stomp drops into a deep horse (that stomp
// is what pulls the disc up out of the deck), then the punch from the root.
const HORSE_PUNCH = T(P(ARMS_CHAMBER, LEGS_CHAMBER_R, { spine: [-0.08, 0.25, 0], hipR: [1.55, 0, -0.25], kneeR: [-2.1, 0, 0] }), P(COIL, LEGS_STOMP_R, { spine: [0.22, 0.6, 0], hips: [0.12, 0.2, 0] }),
  P(PUNCH, LEGS_HORSE, { spine: [0.18, -0.35, 0] }), P(PUNCH, LEGS_HORSE, { spine: [0.15, -0.3, 0], elbowR: [-0.3, 0, 0] }), { legs: true });
const DOUBLE_PUNCH = T(P(GUARD, LEGS_HORSE), P(ARMS_CHAMBER, LEGS_HORSE, { spine: [-0.05, 0, 0] }), P(ARMS_DOUBLE_PUNCH, LEGS_HORSE, { spine: [0.22, 0, 0] }),
  P(ARMS_DOUBLE_PUNCH, LEGS_HORSE, { spine: [0.18, 0, 0], elbowL: [-0.3, 0, 0], elbowR: [-0.3, 0, 0] }), { legs: true });
/** Stomp the rock up out of the deck, catch it, throw it. */
const LIFT_THROW = T(P(GUARD, LEGS_CHAMBER_R, { hipR: [1.2, 0, -0.2], kneeR: [-1.9, 0, 0] }),
  P(LOB_LOAD, LEGS_STOMP_R), P(LOB_THROW, LEGS_FRONT), P(LOB_THROW, LEGS_FRONT, { spine: [0.45, -0.25, 0] }), { legs: true });
/** Overhead heave: a two-handed lift and throw from a wide base. */
const HEAVE = T(P(ARMS_LOW, LEGS_SINK, { spine: [0.6, 0, 0] }), P(OVERHEAD_LOAD, LEGS_HORSE), P(LOB_THROW, LEGS_FRONT, { spine: [0.55, 0, 0] }),
  P(LOB_THROW, LEGS_FRONT, { spine: [0.6, 0, 0] }), { legs: true });
const FIST_SLAM = T(P(GUARD, LEGS_BACK), P(HAYMAKER_LOAD, LEGS_HORSE), P(HAYMAKER_SWING, LEGS_HORSE), P(HAYMAKER_SWING, LEGS_HORSE, { spine: [0.25, -0.95, 0] }),
  { legs: true });
/** Fist driven down into the deck. */
const GROUND_SLAM = T(P(GUARD, LEGS_CHAMBER_R, { hipR: [1.0, 0, -0.2], kneeR: [-1.7, 0, 0] }),
  P(OVERHEAD_LOAD, LEGS_HORSE), P(OVERHEAD_SLAM, LEGS_STOMP_R, { spine: [0.9, 0, 0] }), P(OVERHEAD_SLAM, LEGS_STOMP_R), { legs: true });
const STOMP = T(P(GUARD, LEGS_BACK, ARMS_GUARD_HIGH), P(ARMS_CHAMBER, LEGS_CHAMBER_R, { spine: [-0.1, 0, 0] }),
  P(ARMS_LOW, LEGS_STOMP_R, { spine: [0.3, 0, 0], shoulderL: [-0.9, 0, 0.55], shoulderR: [-0.9, 0, -0.55] }),
  P(ARMS_LOW, LEGS_HORSE, { spine: [0.25, 0, 0] }), { legs: true });
const WALL = T(P(ARMS_LOW, LEGS_BACK), P(WALL_LOAD, LEGS_CHAMBER_R, { hipR: [1.1, 0, -0.2] }), P(WALL_RAISE, LEGS_STOMP_R), P(WALL_RAISE, LEGS_HORSE),
  { legs: true });
const EARTH_PULL = T(P(GUARD, LEGS_HORSE), P(GRASP_REACH, LEGS_HORSE, { spine: [0.55, 0, 0] }), P(GRASP_PULL, LEGS_HORSE, { spine: [-0.15, 0, 0] }),
  P(GRASP_PULL, LEGS_HORSE), { legs: true });
/** Palms down, sinking the deck in front into sand. */
const SINK_GROUND = T(P(ARMS_LIFT, LEGS_HORSE), P(ARMS_CHAMBER, LEGS_HORSE, { spine: [-0.05, 0, 0] }),
  P(ARMS_LOW, LEGS_SINK, { spine: [0.7, 0, 0], shoulderL: [-0.4, 0, 0.3], shoulderR: [-0.4, 0, -0.3] }), P(ARMS_LOW, LEGS_SINK), { legs: true });
/** Underarm bowl: crouch low, swing the boulder through from behind. */
const BOWL = T(P(CROUCH, ARMS_LOW), P(LEGS_SINK, { spine: [0.5, 0.6, 0], shoulderR: [0.9, 0.3, -0.3], elbowR: [-0.3, 0, 0], shoulderL: [-0.9, 0, 0.5] }),
  P(LEGS_FRONT, { spine: [0.35, -0.3, 0], shoulderR: [-1.4, -0.1, -0.1], elbowR: [-0.1, 0, 0], shoulderL: [0.3, 0, 0.6] }),
  P(LEGS_FRONT, { spine: [0.3, -0.35, 0], shoulderR: [-1.9, 0, -0.1], elbowR: [-0.3, 0, 0], shoulderL: [0.2, 0, 0.5] }), { legs: true });
const SKIP = T(P(CROUCH), P(COIL, LEGS_SINK, { spine: [0.4, 0.6, 0], shoulderR: [-0.2, 0.9, -0.9] }),
  P(PUNCH, LEGS_SINK, { spine: [0.45, -0.5, 0], shoulderR: [-1.2, -0.4, -0.5], elbowR: [-0.1, 0, 0] }),
  P(PUNCH, LEGS_SINK, { spine: [0.4, -0.6, 0] }), { legs: true });
const ROLL = T(CROUCH, CROUCH, ROLL_TUCK, ROLL_TUCK, { legs: true });

const ULT_QUAKE = T(P(ARMS_LIFT, LEGS_CHAMBER_R, { spine: [-0.15, 0, 0], hipR: [1.6, 0, -0.25] }), P(SUMMON_LOAD, LEGS_CHAMBER_R, { hipR: [1.75, 0, -0.3], kneeR: [-2.2, 0, 0] }),
  P(OVERHEAD_SLAM, LEGS_STOMP_R), P(OVERHEAD_SLAM, LEGS_HORSE), { legs: true, beats: 3, rise: [0.1, 0.16, 0, 0] });
const ULT_COLOSSUS = T(P(ARMS_LIFT, LEGS_HORSE), P(SUMMON_LOAD, LEGS_HORSE), P(SUMMON_DROP, LEGS_STOMP_R), P(SUMMON_DROP, LEGS_HORSE),
  { legs: true, beats: 3, rise: [0.12, 0.2, 0, 0] });
const ULT_AVALANCHE = T(P(ARMS_LOW, LEGS_SINK, { spine: [0.6, 0, 0] }), P(ARMS_OVERHEAD, LEGS_HORSE, { spine: [-0.35, 0, 0] }),
  P(ARMS_DOUBLE_PUNCH, LEGS_STOMP_R, { spine: [0.6, 0, 0], shoulderL: [-1.1, 0, 0.3], shoulderR: [-1.1, 0, -0.3] }), P(ARMS_LOW, LEGS_HORSE),
  { legs: true, beats: 3, rise: [0, 0.14, 0, 0] });
const ULT_MOUNTAIN = T(P(ARMS_CHAMBER, LEGS_HORSE), P(ARMS_CHAMBER, LEGS_SINK, { spine: [0.2, 0.55, 0] }), P(ARMS_DOUBLE_PUNCH, LEGS_FRONT, { spine: [0.35, -0.2, 0] }),
  P(ARMS_DOUBLE_PUNCH, LEGS_FRONT), { legs: true, beats: 3 });
const ULT_LANDSLIDE = T(P(ARMS_OVERHEAD, LEGS_TALL), P(OVERHEAD_LOAD, LEGS_CHAMBER_R, { hipR: [1.3, 0, -0.2] }),
  P(OVERHEAD_SLAM, LEGS_STOMP_R, { spine: [1.0, 0, 0] }), P(OVERHEAD_SLAM, LEGS_HORSE), { legs: true, beats: 3, rise: [0.15, 0.22, 0, 0] });

/* ================================================================== */
/* AIR: circular, light on the feet. Palm sweeps, spins, gusts, arcs.   */
/* ================================================================== */

/** One open palm traces a circle and pushes the air out of its centre. */
// Baguazhang: a toe-in turning step, the palm riding the circle the feet walk,
// then the body unwinds and the palm sweeps the air out of the centre.
const PALM_SWEEP = T(P(GUARD, { hips: [0, 0.45, 0], spine: [0.05, 0.55, 0.08], shoulderR: [-1.8, 0.4, -0.9], elbowR: [-0.7, 0, 0],
  hipL: [0.5, 0.35, 0.05], kneeL: [-0.7, 0, 0], hipR: [0.2, -0.2, -0.18], kneeR: [-0.5, 0, 0] }),
  P(COIL, { hips: [0, 0.55, 0], spine: [0, 0.85, 0.1], shoulderR: [-0.8, 1.0, -1.1], elbowR: [-1.0, 0, 0] }),
  P(PUNCH, LEGS_FRONT, { spine: [0.15, -0.55, 0], shoulderR: [-1.5, -0.25, -0.35], elbowR: [-0.12, 0, 0] }),
  P(PUNCH, LEGS_FRONT, { spine: [0.1, -0.75, 0], shoulderR: [-1.4, -0.6, -0.2], elbowR: [-0.4, 0, 0] }), { legs: true });
/** A curling side palm: the gust bends around the body. */
const HOOK_PALM = T(P(GUARD, { spine: [0.05, 0.5, 0] }), P(SPIN_LOAD, { spine: [0.05, 0.8, 0] }),
  P(PUNCH, { spine: [0.1, -0.85, 0.1], shoulderR: [-1.4, -0.8, -1.0], elbowR: [-0.3, 0, 0] }),
  P(PUNCH, { spine: [0.08, -1.0, 0.1], shoulderR: [-1.2, -1.0, -0.8], elbowR: [-0.5, 0, 0] }));
/** Two-finger dart: tiny and quick. */
const DART = T(GUARD, P(GUARD, { spine: [0.1, 0.35, 0], shoulderR: [-0.9, 0.4, -0.4], elbowR: [-1.9, 0, 0] }),
  P(PUNCH, { spine: [0.12, -0.25, 0], shoulderR: [-1.62, 0, -0.1] }), P(PUNCH, { spine: [0.1, -0.2, 0], elbowR: [-0.6, 0, 0] }));
const SPIN = T(P(GUARD, { spine: [0.1, 0.4, 0] }), P(SPIN_LOAD, LEGS_CHAMBER_R, { hipR: [0.8, 0, -0.3], kneeR: [-1.4, 0, 0] }),
  P(SPIN_KICK, LEGS_ROUND_R, { hipR: [1.0, 0.4, -1.25] }), P(SPIN_KICK, LEGS_GUARD), { legs: true, spin: 1 });
/** Spin on the spot with the arms wide, the whirlwind leaving from the hands. */
const SPIN_ARMS = T(P(GUARD, ARMS_WIDE), P(SPIN_LOAD, LEGS_HORSE), P(ARMS_WIDE, LEGS_HORSE, { spine: [0.15, -0.3, 0], shoulderL: [-1.2, 0, 1.0], shoulderR: [-1.2, 0, -1.0] }),
  P(ARMS_WIDE, LEGS_HORSE), { legs: true, spin: 1 });
/** The jump-kick gust: off the deck, the kick throws the wind. */
const GUST_KICK = T(P(CROUCH, ARMS_GUARD_HIGH), P(ARMS_WIDE, LEGS_TUCK, { spine: [0.15, 0.3, 0] }),
  P(ARMS_BALANCE, LEGS_ROUND_R, { spine: [-0.3, -0.6, 0.3], hipL: [1.0, 0, 0.1], kneeL: [-1.7, 0, 0] }),
  P(ARMS_WIDE, LEGS_TUCK), { legs: true, rise: [0, 0.22, 0.5, 0.28], spin: 1 });
/** Arc wave: both arms sweep a wide horizontal crescent. */
const ARC_WAVE = T(P(GUARD, { spine: [0.05, 0.4, 0] }), P(ARMS_WIDE, LEGS_BACK, { spine: [-0.05, 0.8, 0], shoulderL: [-1.0, 0.6, 0.6], shoulderR: [-0.3, 0.9, -1.4] }),
  P(ARMS_WIDE, LEGS_FRONT, { spine: [0.15, -0.65, 0], shoulderL: [-0.5, 0, 1.4], shoulderR: [-1.5, -0.8, -0.3] }),
  P(ARMS_WIDE, LEGS_FRONT, { spine: [0.12, -0.85, 0], shoulderR: [-1.3, -1.0, -0.2] }), { legs: true });
/** Low skimming arc, almost a sweep along the deck. */
const LOW_ARC = T(CROUCH, P(ARMS_WIDE, LEGS_SINK, { spine: [0.45, 0.7, 0] }),
  P(ARMS_WIDE, LEGS_SINK, { spine: [0.5, -0.6, 0], shoulderR: [-1.0, -0.8, -0.3] }), P(ARMS_WIDE, LEGS_SINK, { spine: [0.45, -0.7, 0] }), { legs: true });
const TWIN_PALMS = T(P(GUARD, ARMS_WIDE), P(PALM_LOAD, LEGS_BACK, { spine: [0, 0, 0] }), P(PALM_THRUST, LEGS_FRONT, { spine: [0.25, 0, 0] }),
  P(PALM_THRUST, LEGS_FRONT, { spine: [0.2, 0, 0], elbowL: [-0.5, 0, 0], elbowR: [-0.5, 0, 0] }), { legs: true });
/** Palms sweep up from the floor and the body leaves the deck with them. */
const UPDRAFT = T(P(CROUCH, ARMS_LOW), P(ARMS_LOW, LEGS_SINK, { spine: [0.5, 0, 0] }), P(BURST_OPEN, LEGS_TALL, ARMS_LIFT, { spine: [-0.2, 0, 0] }),
  P(ARMS_LIFT, LEGS_TUCK), { legs: true, rise: [0, 0, 0.35, 0.25] });
const SHIELD = T(P(GUARD, ARMS_WIDE), P(ARMS_LIFT, LEGS_HORSE), SHIELD_STANCE, SHIELD_STANCE);
const STORM = T(P(GUARD, ARMS_WIDE), P(PALM_LOAD, LEGS_HORSE), P(STORM_STANCE, LEGS_HORSE), P(STORM_STANCE, LEGS_HORSE), { legs: true });
const SCOOTER = T(CROUCH, P(CROUCH, ARMS_WIDE), SPIN_LOAD, SPIN_LOAD);
/** Spear of wind: a stepping one-arm palm lance. */
const GALE_LANCE = T(P(GUARD, LEGS_BACK), P(PALM_LOAD, LEGS_BACK, { spine: [0.1, 0.55, 0] }),
  P(PUNCH, LEGS_FRONT, { spine: [0.32, -0.55, 0], shoulderL: [0.5, 0, 0.55], elbowL: [-0.3, 0, 0], elbowR: [-0.02, 0, 0] }),
  P(PUNCH, LEGS_FRONT, { spine: [0.26, -0.6, 0], shoulderL: [0.3, 0, 0.5] }), { legs: true });
const SLIP = T(P(GUARD, { spine: [0.05, -0.3, 0] }), P(ARMS_WIDE, LEGS_BACK, { spine: [0, -0.5, 0], shoulderL: [-0.3, -0.9, 1.4], shoulderR: [-1.0, -0.6, -0.6] }),
  P(ARMS_WIDE, LEGS_FRONT, { spine: [0.15, 0.6, 0], shoulderL: [-1.5, 0.8, 0.3], shoulderR: [-0.5, 0, -1.4] }),
  P(ARMS_WIDE, LEGS_FRONT, { spine: [0.12, 0.8, 0] }), { legs: true });

const ULT_VACUUM = T(P(ARMS_WIDE, LEGS_TALL), P(SUMMON_LOAD, LEGS_HORSE), P(STORM_STANCE, LEGS_HORSE), P(GRASP_PULL, LEGS_HORSE),
  { legs: true, beats: 3, rise: [0.3, 0.2, 0, 0] });
const ULT_RAZOR = T(P(ARMS_OVERHEAD, LEGS_TALL), P(CHOP_LOAD, LEGS_BACK), P(CHOP_CUT, LEGS_FRONT), P(CHOP_CUT, LEGS_FRONT, { spine: [0.4, -0.7, 0] }),
  { legs: true, beats: 3, rise: [0.18, 0.06, 0, 0] });
const ULT_CANNON = T(P(ARMS_WIDE, LEGS_TALL), P(PALM_LOAD, LEGS_HORSE, { spine: [0.1, 0.6, 0] }), P(PALM_THRUST, LEGS_HORSE, { spine: [0.3, 0, 0] }),
  P(PALM_THRUST, LEGS_HORSE), { legs: true, beats: 3, spin: 1, rise: [0.25, 0.1, 0, 0] });
const ULT_SPLITTER = T(P(ARMS_OVERHEAD, LEGS_TUCK), P(CHOP_LOAD, LEGS_TUCK, { shoulderR: [-3.0, 0, -0.2], elbowR: [-0.4, 0, 0] }),
  P(CHOP_CUT, LEGS_SINK, { spine: [0.7, 0, 0], shoulderR: [-1.0, 0, -0.1] }), P(CHOP_CUT, LEGS_SINK), { legs: true, beats: 3, rise: [0.4, 0.6, 0, 0] });
const ULT_PARADE = T(P(ARMS_WIDE, LEGS_TALL), P(SPIN_LOAD, LEGS_HORSE), P(ARMS_WIDE, LEGS_HORSE, { spine: [0.2, -0.4, 0], shoulderL: [-1.5, 0, 0.9], shoulderR: [-1.5, 0, -0.9] }),
  P(ARMS_WIDE, LEGS_HORSE), { legs: true, beats: 3, spin: 2, rise: [0.2, 0.08, 0, 0] });

/* ================================================================== */
/* The table: every ability id → its track (or one track per chain step). */
/* ================================================================== */

/**
 * `updraft` is defined twice (an aoe in Gale's kit and a trainable projectile).
 * The aoe keeps `updraft`; the projectile is keyed `updraft#projectile`, and
 * `moveTrackFor` resolves the collision by the definition's kind.
 */
export const MOVE_ANIM: Record<string, MoveTrack | MoveTrack[]> = {
  /* ---- Fire ---- */
  fire_bolt: [JAB, CROSS, THRUST2],
  ember_spray: [P2(JAB, { strike: P(JAB.strike, { shoulderR: [-1.3, 0, -0.1] }) }), P2(CROSS, { strike: P(CROSS.strike, { shoulderR: [-1.3, -0.1, -0.05] }) }), FRONT_KICK],
  firecracker_string: [JAB, HOOK, SPIN_HEEL],
  hook_flare: HOOK,
  fire_lance: LANCE,
  // Combo setup: a short branding thrust, same line as the lance.
  searing_brand: LANCE,
  flame_jet: THRUST2,
  cinder_fall: T(P(GUARD, LEGS_BACK), P(LOB_LOAD, LEGS_BACK), P(LOB_THROW, LEGS_FRONT), P(LOB_THROW, LEGS_FRONT, { spine: [0.42, -0.25, 0] }), { legs: true }),
  comet_kick: ROUNDHOUSE,
  lava_mortar: MORTAR,
  blaze_dash: FLYING_KICK,
  backdraft: BURST_SPIN,
  flare_volley: JUMP_KICK,
  heat_wave: SWEEP_SPIN,
  lightning: ULT_LIGHTNING,
  dragon_breath: ULT_BREATH,
  lightning_breath: ULT_STORM_BREATH,
  phoenix_volley: ULT_PHOENIX,
  solar_ram: ULT_RAM,
  meteor_shower: ULT_METEOR,

  /* ---- Water ---- */
  // The lash alternates arms, then both arms roll the finishing wave.
  water_whip: [{ ...WHIP, side: 'fixed' }, { ...mirrorTrack(WHIP), side: 'fixed' }, { ...DOUBLE_WAVE, side: 'fixed' }],
  tide_bolt: PUSH_PULL,
  ice_needles: FLICK,
  eel_shot: EEL,
  ice_shard: T(P(GUARD, { spine: [0.1, 0.35, 0] }), P(FLICK_LOAD, LEGS_BACK), P(FLICK_THROW, LEGS_FRONT), P(FLICK_THROW, LEGS_FRONT, { spine: [0.24, -0.55, 0] }), { legs: true }),
  riptide: GROUND_PULL,
  hail_burst: DOUBLE_FLICK,
  puddle_bomb: LIFT_LOB,
  healing_flow: HEAL,
  frost_nova: SINK_BURST,
  geyser_shot: RISING_LIFT,
  undertow: P2(GROUND_PULL, { strike: P(GRASP_PULL, LEGS_SINK, { spine: [0.2, 0, 0] }) }),
  frost_mine: SINK_PRESS,
  // Combo setup: a low sweep that lays the ice line along the deck.
  frost_line: LOW_ARC,
  tidal_coil: ULT_COIL,
  tidal_surge: ULT_SURF,
  tsunami_wall: ULT_TSUNAMI,
  glacier_spear: ULT_SPEAR,
  triple_tide: ULT_TRIPLE,
  hailstorm: ULT_HAIL,

  /* ---- Earth ---- */
  rock_throw: LIFT_THROW,
  stone_fist: FIST_SLAM,
  stone_disc: HORSE_PUNCH,
  pebble_spray: DOUBLE_PUNCH,
  skipping_stones: [SKIP, SKIP, P2(STOMP, { strike: P(PUNCH, LEGS_STOMP_R, { spine: [0.45, -0.4, 0] }) })],
  earth_wall: WALL,
  boulder_roll: ROLL,
  disc_barrage: P2(DOUBLE_PUNCH, { load: P(HAYMAKER_LOAD, LEGS_HORSE), strike: P(ARMS_DOUBLE_PUNCH, LEGS_FRONT, { spine: [0.3, -0.1, 0] }) }),
  boulder_bowl: BOWL,
  catapult: HEAVE,
  seismic_slam: GROUND_SLAM,
  stone_grasp: EARTH_PULL,
  tremor_line: STOMP,
  // Combo setup: reach and yank, as if closing cuffs round their ankles.
  stone_shackle: EARTH_PULL,
  quicksand: SINK_GROUND,
  quake_column: ULT_QUAKE,
  colossus_fall: ULT_COLOSSUS,
  avalanche: ULT_AVALANCHE,
  mountain_ram: ULT_MOUNTAIN,
  landslide: ULT_LANDSLIDE,

  /* ---- Air ---- */
  air_blast: PALM_SWEEP,
  cyclone_sweep: SPIN,
  wind_darts: DART,
  hook_gust: HOOK_PALM,
  air_shield: SHIELD,
  tempest: STORM,
  twin_gust: TWIN_PALMS,
  dust_devil: SPIN_ARMS,
  air_scooter: SCOOTER,
  updraft: UPDRAFT,
  // Combo setup: sink and rise, hooking the wind up under them.
  sky_hook: UPDRAFT,
  'updraft#projectile': GUST_KICK,
  gale_lance: GALE_LANCE,
  // Slipstream skims low along the deck, then curls back the other way.
  slipstream: P2(SLIP, { anticipate: LOW_ARC.anticipate, load: LOW_ARC.load }),
  // Two-step pincer: each arm sweeps in from its own side. Authored per hand already.
  pincer_winds: [{ ...ARC_WAVE, side: 'fixed' }, { ...mirrorTrack(ARC_WAVE), side: 'fixed' }],
  vacuum_vortex: ULT_VACUUM,
  razor_gale: ULT_RAZOR,
  cyclone_cannon: ULT_CANNON,
  sky_splitter: ULT_SPLITTER,
  twister_parade: ULT_PARADE,
};

function P2(base: MoveTrack, o: Partial<MoveTrack>): MoveTrack { return { ...base, ...o }; }

/* ================================================================== */
/* THE FIVE-HIT COMBO (every primary).                                  */
/* ================================================================== */

/*
 * Combo kicks are authored big on purpose: the leg goes to head height, the
 * torso counter-leans, and the follow-through HOLDS the extension instead of
 * pulling the knee straight back, so the kick is on screen long enough to read.
 */
const CK_SNAP = T(P(GUARD, { spine: [0.05, 0.2, 0] }),
  P(ARMS_GUARD_HIGH, LEGS_CHAMBER_R, { spine: [-0.1, 0.15, 0], hipR: [1.85, 0, -0.12], kneeR: [-2.2, 0, 0] }),
  P(ARMS_BALANCE, { spine: [-0.5, 0, 0], neck: [0.3, 0, 0], hipL: [0.22, 0, 0.12], kneeL: [-0.5, 0, 0], hipR: [2.25, 0, -0.08], kneeR: [-0.02, 0, 0] }),
  P(ARMS_BALANCE, { spine: [-0.42, 0, 0], neck: [0.25, 0, 0], hipL: [0.2, 0, 0.12], kneeL: [-0.45, 0, 0], hipR: [2.0, 0, -0.1], kneeR: [-0.2, 0, 0] }),
  { legs: true });
const CK_SPIN = T(P(GUARD, { spine: [0.1, 0.6, 0] }),
  P(SPIN_LOAD, LEGS_CHAMBER_R, { hipR: [1.2, 0, -0.4], kneeR: [-1.9, 0, 0] }),
  P(ARMS_BALANCE, { spine: [-0.6, -0.5, 0.6], neck: [0.3, 0.5, 0], hipL: [0.2, 0, 0.14], kneeL: [-0.45, 0, 0], hipR: [1.45, -0.45, -1.8], kneeR: [-0.02, 0, 0] }),
  P(ARMS_BALANCE, { spine: [-0.45, -0.4, 0.45], neck: [0.2, 0.4, 0], hipL: [0.2, 0, 0.14], kneeL: [-0.45, 0, 0], hipR: [1.2, -0.35, -1.5], kneeR: [-0.35, 0, 0] }),
  { legs: true, spin: 1 });
const CK_FLY = T(P(CROUCH, ARMS_GUARD_HIGH),
  P(ARMS_GUARD_HIGH, LEGS_TUCK, { spine: [0.15, 0.3, 0], hipR: [1.9, 0, -0.1], kneeR: [-2.3, 0, 0] }),
  P(ARMS_BALANCE, { spine: [-0.5, -0.25, 0.15], neck: [0.3, 0.1, 0], hipL: [1.5, 0, 0.12], kneeL: [-2.1, 0, 0], hipR: [2.15, 0, -0.1], kneeR: [-0.02, 0, 0] }),
  P(ARMS_BALANCE, { spine: [-0.4, -0.2, 0.1], hipL: [1.3, 0, 0.12], kneeL: [-1.9, 0, 0], hipR: [1.9, 0, -0.1], kneeR: [-0.15, 0, 0] }),
  { legs: true, rise: [0, 0.3, 0.62, 0.3] });
const CK_AXE = T(P(GUARD, LEGS_BACK),
  P(ARMS_LIFT, { spine: [-0.35, 0, 0], hipL: [0.2, 0, 0.12], kneeL: [-0.4, 0, 0], hipR: [2.5, 0, -0.15], kneeR: [-0.05, 0, 0] }),
  P(ARMS_LOW, LEGS_STOMP_R, { spine: [0.5, 0, 0], shoulderL: [-0.9, 0, 0.55], shoulderR: [-0.9, 0, -0.55] }),
  P(ARMS_LOW, LEGS_HORSE, { spine: [0.4, 0, 0] }),
  { legs: true, rise: [0, 0.2, 0, 0] });

/**
 * Each element's kicks for the basic-move combo: the snap kick (press 2), the
 * spinning kick (press 4) and the finishing kick (press 5). Presses 1 and 3
 * are the move's own hand strike, right then left. All five are 'fixed' so
 * the hand the sim throws from (data/elements.ts comboize) always matches.
 */
const COMBO_KICKS: Record<string, [MoveTrack, MoveTrack, MoveTrack]> = {
  fire: [CK_SNAP, CK_SPIN, CK_FLY],
  water: [CK_SNAP, P2(CK_SPIN, { spin: 1 }), CK_FLY],
  earth: [CK_SNAP, CK_SPIN, CK_AXE],
  air: [P2(CK_SNAP, { rise: [0, 0.08, 0.2, 0.1] }), P2(CK_SPIN, { rise: [0, 0.1, 0.25, 0.1] }), P2(CK_FLY, { spin: 1 })],
};
const fixed = (t: MoveTrack): MoveTrack => ({ ...t, side: 'fixed' });
const comboTracks = (element: string, lead: MoveTrack, rear: MoveTrack): MoveTrack[] => {
  const [kick, spin, finisher] = COMBO_KICKS[element] ?? COMBO_KICKS.fire;
  return [
    fixed(lead),
    fixed(kick),
    rear.side === 'fixed' ? rear : fixed(mirrorTrack(rear)),
    fixed(mirrorTrack(spin)),
    fixed(finisher),
  ];
};
for (const element of PLAYABLE_ELEMENTS) for (const def of getKit(element).options.primary) {
  if ((def.chain?.length ?? 0) !== 5) continue;
  const key = def.id === 'updraft' && def.kind === 'projectile' ? 'updraft#projectile' : def.id;
  const entry = MOVE_ANIM[key];
  if (!entry) continue;
  const lead = Array.isArray(entry) ? entry[0] : entry;
  const rear = Array.isArray(entry) ? entry[1] ?? entry[0] : entry;
  MOVE_ANIM[key] = comboTracks(element, lead, rear);
}

/** Table key for a definition, resolving the `updraft` id collision by kind. */
export const moveKey = (def: Pick<AbilityDef, 'id' | 'kind'>): string =>
  def.id === 'updraft' && def.kind === 'projectile' ? 'updraft#projectile' : def.id;

/**
 * The track for one press of an ability. `base` is the equipped definition,
 * `step` the chain step resolved from it (pass `base` again if unchained).
 * Mirrors right-led tracks when the sim releases the projectile from the left.
 */
export function moveTrackFor(base: Pick<AbilityDef, 'id' | 'kind'>, step: Pick<AbilityDef, 'kind' | 'hand'>, chainStep: number): MoveTrack | null {
  const entry = MOVE_ANIM[moveKey(base)];
  if (!entry) return null;
  const track = Array.isArray(entry) ? entry[((chainStep % entry.length) + entry.length) % entry.length] : entry;
  if (track.side === 'fixed') return track;
  // The sim's positive hand is local +X, the rig's L joint.
  return step.kind === 'projectile' && (step.hand ?? 1) >= 0 ? mirrorTrack(track) : track;
}

/** Every ability id the game defines, with the key its track is stored under. */
export const allMoveKeys = (): { element: string; id: string; key: string; def: AbilityDef }[] => {
  const out: { element: string; id: string; key: string; def: AbilityDef }[] = [];
  for (const element of PLAYABLE_ELEMENTS) for (const slot of ABILITY_SLOTS)
    for (const def of getKit(element).options[slot]) out.push({ element, id: def.id, key: moveKey(def), def });
  return out;
};

if (import.meta.env.DEV) {
  const missing = allMoveKeys().filter((m) => !MOVE_ANIM[m.key]).map((m) => m.key);
  if (missing.length) console.error(`[move-anim] abilities without a track: ${missing.join(', ')}`);
}
