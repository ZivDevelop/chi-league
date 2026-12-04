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
/* BASIC ATTACKS: bespoke forms for every left- and right-click move.   */
/* ================================================================== */

/*
 * Every move here is built so the body visibly MOVES the element: the load is
 * where the element gathers (scooped off the deck, stamped up out of it, drawn
 * round the body) and the strike is the limb that throws it.
 *
 *   Fire   Northern Shaolin long fist: bow stance, the pull-back hand, snap.
 *   Water  Tai Chi: weight rocks back, the hands ride a circle, push forward.
 *   Earth  Hung Gar: knee up, stamp, root in the horse, tiger claw and bridge.
 *   Air    Baguazhang: toe-in turning steps, threading palms, spinning kicks.
 */

/** Cat stance: weight sunk on the rear leg, the lead foot light on its toe. */
const LEGS_CAT: Pose = { hipL: [0.45, 0, 0.08], kneeL: [-0.78, 0, 0], hipR: [0.28, 0, -0.12], kneeR: [-1.2, 0, 0] };
/** Bagua toe-in step: knees turned in, hips already winding the circle. */
const LEGS_TOE_IN: Pose = { hipL: [0.42, 0.38, 0.04], kneeL: [-0.65, 0, 0], hipR: [0.18, -0.32, -0.16], kneeR: [-0.6, 0, 0] };
/** Drop stance: the lead knee folded flat, the rear leg long along the deck. */
const LEGS_DROP: Pose = { hips: [0.15, 0, 0], hipL: [1.15, 0, 0.35], kneeL: [-1.95, 0, 0], hipR: [-0.3, 0, -0.5], kneeR: [-0.35, 0, 0] };
/** Deep bow stance: longer and lower than LEGS_FRONT. */
const LEGS_BOW: Pose = { hipL: [0.8, 0, 0.12], kneeL: [-0.95, 0, 0], hipR: [-0.7, 0, -0.12], kneeR: [-0.12, 0, 0] };

/* ---------------- Fire: long fist ---------------- */

// Reverse punch: the lead hand reaches out, then rips back to the hip as the
// rear fist corkscrews out of it. The pull-back is half the power.
const F_REVERSE = T(P(GUARD, LEGS_CAT, ARMS_CHAMBER, { spine: [0.05, 0.3, 0] }),
  P(LEGS_CAT, { spine: [0.1, 0.7, 0], neck: [0, -0.5, 0], hips: [0, 0.35, 0], shoulderL: [-1.45, 0.2, 0.2], elbowL: [-0.25, 0, 0], shoulderR: [0.45, 0, -0.3], elbowR: [-2.15, 0, 0] }),
  P(LEGS_BOW, { spine: [0.22, -0.65, 0], neck: [-0.05, 0.45, 0], hips: [0.04, -0.35, 0], shoulderR: [-1.62, -0.08, -0.04], elbowR: [-0.03, 0, 0], shoulderL: [0.5, 0, 0.3], elbowL: [-2.1, 0, 0] }),
  P(LEGS_BOW, { spine: [0.2, -0.75, 0], neck: [-0.05, 0.5, 0], shoulderR: [-1.55, -0.15, -0.04], elbowR: [-0.3, 0, 0], shoulderL: [0.45, 0, 0.3], elbowL: [-2.1, 0, 0] }),
  { legs: true });
// Chopping fan: the arm wheels up behind the head and slices down through the line.
const F_CHOP = T(P(GUARD, LEGS_BACK, { spine: [0.05, 0.4, 0] }),
  P(LEGS_BACK, { spine: [-0.25, 0.75, 0.12], neck: [-0.15, -0.5, 0], shoulderR: [-2.95, 0.45, -0.45], elbowR: [-0.35, 0, 0], shoulderL: [-1.3, 0.3, 0.3], elbowL: [-0.6, 0, 0] }),
  P(LEGS_BOW, { spine: [0.42, -0.5, 0], neck: [-0.2, 0.35, 0], shoulderR: [-1.25, -0.2, -0.08], elbowR: [-0.02, 0, 0], shoulderL: [0.4, 0, 0.45], elbowL: [-1.8, 0, 0] }),
  P(LEGS_BOW, { spine: [0.5, -0.55, 0], shoulderR: [-0.9, -0.3, -0.1], elbowR: [-0.15, 0, 0], shoulderL: [0.4, 0, 0.45], elbowL: [-1.8, 0, 0] }),
  { legs: true, carry: 0.32 });
// Skip-step spear hand: a hop off the rear foot into a long lunge, fingers flat.
const F_SPEAR = T(P(GUARD, LEGS_CAT, { spine: [0.05, 0.35, 0] }),
  P(LEGS_CAT, { spine: [-0.05, 0.75, 0], neck: [0, -0.5, 0], shoulderR: [-1.95, 0.65, -0.45], elbowR: [-2.3, 0, 0], shoulderL: [-1.5, 0.1, 0.2], elbowL: [-0.2, 0, 0] }),
  P(LEGS_BOW, { spine: [0.45, -0.7, 0], neck: [-0.3, 0.45, 0], shoulderR: [-1.55, -0.04, 0], elbowR: [0, 0, 0], shoulderL: [0.7, 0, 0.4], elbowL: [-0.15, 0, 0] }),
  P(LEGS_BOW, { spine: [0.4, -0.72, 0], shoulderR: [-1.5, -0.08, 0], elbowR: [-0.2, 0, 0], shoulderL: [0.6, 0, 0.4], elbowL: [-0.2, 0, 0] }),
  { legs: true, rise: [0, 0.07, 0, 0] });
// Rising spear: from a sunk crouch the fingers drive up through the chin line.
const F_RISING_SPEAR = T(P(GUARD, LEGS_BACK),
  P(LEGS_SINK, { spine: [0.45, 0.55, 0], shoulderR: [0.3, 0.3, -0.3], elbowR: [-1.3, 0, 0], shoulderL: [-1.2, 0.3, 0.3], elbowL: [-1.4, 0, 0] }),
  P(LEGS_FRONT, { spine: [-0.15, -0.55, 0], neck: [-0.25, 0.3, 0], shoulderR: [-2.2, -0.12, -0.1], elbowR: [-0.03, 0, 0], shoulderL: [0.4, 0, 0.35], elbowL: [-1.9, 0, 0] }),
  P(LEGS_FRONT, { spine: [-0.1, -0.6, 0], shoulderR: [-2.3, -0.2, -0.1], elbowR: [-0.3, 0, 0], shoulderL: [0.4, 0, 0.35], elbowL: [-1.9, 0, 0] }),
  { legs: true, rise: [0, 0, 0.08, 0.02] });
// Swing fist: the arm opens wide behind, the hips whip round and drag it through.
const F_SWING = T(P(GUARD, LEGS_HORSE, { spine: [0.1, 0.45, 0] }),
  P(LEGS_HORSE, { hips: [0, 0.4, 0], spine: [0.05, 0.85, 0.08], neck: [0, -0.6, 0], shoulderR: [-1.05, 1.15, -1.3], elbowR: [-1.0, 0, 0], shoulderL: [-1.3, 0.2, 0.3], elbowL: [-1.5, 0, 0] }),
  P(LEGS_BOW, { hips: [0, -0.4, 0], spine: [0.18, -0.9, -0.05], neck: [0, 0.6, 0], shoulderR: [-1.5, -0.85, -0.6], elbowR: [-0.9, 0, 0], shoulderL: [0.35, 0, 0.4], elbowL: [-2.0, 0, 0] }),
  P(LEGS_BOW, { hips: [0, -0.45, 0], spine: [0.15, -1.0, -0.05], shoulderR: [-1.3, -1.05, -0.4], elbowR: [-1.2, 0, 0], shoulderL: [0.35, 0, 0.4], elbowL: [-2.0, 0, 0] }),
  { legs: true });
// Uppercut flare: sink onto the rear knee, then drive up off it, fist rising past the face.
const F_UPPERCUT = T(P(GUARD, LEGS_BACK),
  P(LEGS_SINK, { spine: [0.4, 0.45, 0.1], shoulderR: [0.25, 0.3, -0.25], elbowR: [-1.6, 0, 0], shoulderL: [-1.2, 0.2, 0.3], elbowL: [-1.9, 0, 0] }),
  P(LEGS_TALL, { spine: [-0.22, -0.45, 0], neck: [-0.2, 0.3, 0], shoulderR: [-2.1, -0.25, -0.15], elbowR: [-1.25, 0, 0], shoulderL: [0.35, 0, 0.35], elbowL: [-2.0, 0, 0] }),
  P(LEGS_TALL, { spine: [-0.28, -0.5, 0], shoulderR: [-2.45, -0.25, -0.15], elbowR: [-0.9, 0, 0], shoulderL: [0.35, 0, 0.35], elbowL: [-2.0, 0, 0] }),
  { legs: true, rise: [0, 0, 0.1, 0.04] });

// Kicks. The spring kick punches with the kick (long fist "dan tui").
const F_SPRING_KICK = T(P(GUARD, ARMS_CHAMBER, { spine: [0.05, 0.2, 0] }),
  P(ARMS_CHAMBER, LEGS_CHAMBER_R, { spine: [-0.08, 0.2, 0], hipR: [1.9, 0, -0.1], kneeR: [-2.25, 0, 0] }),
  { spine: [-0.42, -0.1, 0], neck: [0.3, 0, 0], shoulderL: [-1.6, 0.1, 0.1], elbowL: [-0.03, 0, 0], shoulderR: [0.45, 0, -0.3], elbowR: [-2.1, 0, 0],
    hipL: [0.2, 0, 0.12], kneeL: [-0.45, 0, 0], hipR: [2.3, 0, -0.06], kneeR: [-0.02, 0, 0] },
  { spine: [-0.35, -0.1, 0], neck: [0.25, 0, 0], shoulderL: [-1.5, 0.1, 0.1], elbowL: [-0.2, 0, 0], shoulderR: [0.45, 0, -0.3], elbowR: [-2.1, 0, 0],
    hipL: [0.2, 0, 0.12], kneeL: [-0.45, 0, 0], hipR: [2.0, 0, -0.1], kneeR: [-0.25, 0, 0] },
  { legs: true });
// Whirlwind heel: a hopping 360 that lands the heel at head height.
const F_WHIRL_HEEL = T(P(GUARD, { spine: [0.1, 0.6, 0] }),
  P(SPIN_LOAD, LEGS_CHAMBER_R, { hipR: [1.2, 0, -0.4], kneeR: [-1.9, 0, 0] }),
  P(ARMS_BALANCE, { spine: [-0.6, -0.5, 0.6], neck: [0.3, 0.5, 0], hipL: [0.2, 0, 0.14], kneeL: [-0.45, 0, 0], hipR: [1.45, -0.45, -1.8], kneeR: [-0.02, 0, 0] }),
  P(ARMS_BALANCE, { spine: [-0.45, -0.4, 0.45], neck: [0.2, 0.4, 0], hipL: [0.2, 0, 0.14], kneeL: [-0.45, 0, 0], hipR: [1.2, -0.35, -1.5], kneeR: [-0.35, 0, 0] }),
  { legs: true, spin: 1, rise: [0, 0.12, 0.3, 0.1] });
// Flying front kick, both fists cocked: the "flying dragon".
const F_FLYING = T(P(CROUCH, ARMS_CHAMBER),
  P(ARMS_CHAMBER, LEGS_TUCK, { spine: [0.15, 0.2, 0], hipR: [1.95, 0, -0.1], kneeR: [-2.3, 0, 0] }),
  { spine: [-0.45, -0.2, 0.1], neck: [0.3, 0.1, 0], shoulderL: [-1.65, 0.05, 0.15], elbowL: [-0.05, 0, 0], shoulderR: [0.5, 0, -0.35], elbowR: [-2.1, 0, 0],
    hipL: [1.55, 0, 0.12], kneeL: [-2.2, 0, 0], hipR: [2.2, 0, -0.08], kneeR: [-0.02, 0, 0] },
  { spine: [-0.35, -0.15, 0.1], shoulderL: [-1.5, 0.05, 0.15], elbowL: [-0.3, 0, 0], shoulderR: [0.45, 0, -0.35], elbowR: [-2.1, 0, 0],
    hipL: [1.3, 0, 0.12], kneeL: [-1.9, 0, 0], hipR: [1.9, 0, -0.1], kneeR: [-0.2, 0, 0] },
  { legs: true, rise: [0, 0.32, 0.65, 0.3] });

/* Fire secondaries. */
// Sun lob: both hands rise from the belly round over the head, the right
// hand throws the ember over the top and down onto them.
const F_SUN_LOB = T(P(ARMS_LOW, LEGS_HORSE, { spine: [0.35, 0, 0] }),
  P(ARMS_OVERHEAD, LEGS_BACK, { spine: [-0.32, 0.35, 0], neck: [-0.3, 0, 0], shoulderR: [-3.0, 0.5, -0.4], elbowR: [-0.7, 0, 0] }),
  P(LEGS_BOW, { spine: [0.5, -0.4, 0], neck: [-0.2, 0.25, 0], shoulderR: [-1.15, -0.1, -0.08], elbowR: [-0.03, 0, 0], shoulderL: [0.5, 0, 0.5], elbowL: [-0.4, 0, 0] }),
  P(LEGS_BOW, { spine: [0.55, -0.45, 0], shoulderR: [-0.85, -0.15, -0.08], elbowR: [-0.15, 0, 0], shoulderL: [0.5, 0, 0.5], elbowL: [-0.4, 0, 0] }),
  { legs: true });
// Jumping 360 roundhouse: the comet leaves the instep at the top of the turn.
const F_COMET = T(P(GUARD, LEGS_BACK, { spine: [0.1, 0.5, 0] }),
  P(ARMS_GUARD_HIGH, LEGS_TUCK, { spine: [0.05, 0.6, 0.1], neck: [0, -0.5, 0] }),
  P(ARMS_BALANCE, { spine: [-0.4, -0.7, 0.45], neck: [0.2, 0.6, 0], hipL: [0.9, 0, 0.12], kneeL: [-1.6, 0, 0], hipR: [1.45, 0.55, -1.25], kneeR: [-0.05, 0, 0] }),
  P(ARMS_BALANCE, LEGS_CHAMBER_R, { spine: [-0.2, -0.5, 0.25], hipR: [1.1, 0.3, -0.7], kneeR: [-1.6, 0, 0] }),
  { legs: true, spin: 1, rise: [0, 0.2, 0.42, 0.15] });
// Dragon's mouth: heels of the palms together at the hip, driven out as one jet.
const F_DRAGON_MOUTH = T(P(GUARD, LEGS_HORSE, { spine: [0.1, 0.3, 0] }),
  P(LEGS_HORSE, { spine: [0.2, 0.7, 0], neck: [-0.1, -0.5, 0], shoulderL: [-0.3, 0.9, 0.0], elbowL: [-2.0, 0, 0], shoulderR: [0.25, 0.5, -0.35], elbowR: [-1.9, 0, 0] }),
  P(LEGS_BOW, { spine: [0.32, -0.12, 0], neck: [-0.15, 0.1, 0], shoulderL: [-1.5, 0.28, 0.0], elbowL: [-0.12, 0, 0], shoulderR: [-1.5, -0.28, 0.0], elbowR: [-0.12, 0, 0] }),
  P(LEGS_BOW, { spine: [0.3, -0.12, 0], shoulderL: [-1.45, 0.28, 0.0], elbowL: [-0.3, 0, 0], shoulderR: [-1.45, -0.28, 0.0], elbowR: [-0.3, 0, 0] }),
  { legs: true });
// Volcano: knee up, stamp, scoop the lava off the deck between the feet, launch it skyward.
const F_VOLCANO = T(P(ARMS_GUARD_HIGH, LEGS_CHAMBER_R, { hipR: [1.6, 0, -0.2], kneeR: [-2.1, 0, 0] }),
  P(LEGS_STOMP_R, { spine: [0.7, 0, 0], neck: [-0.4, 0, 0], shoulderL: [0.15, 0, 0.25], elbowL: [-0.5, 0, 0], shoulderR: [0.15, 0, -0.25], elbowR: [-0.5, 0, 0] }),
  P(LEGS_TALL, { spine: [-0.3, 0, 0], neck: [-0.4, 0, 0], shoulderL: [-2.65, 0, 0.25], elbowL: [-0.3, 0, 0], shoulderR: [-2.65, 0, -0.25], elbowR: [-0.3, 0, 0] }),
  P(LEGS_HORSE, { spine: [-0.15, 0, 0], shoulderL: [-2.4, 0, 0.5], elbowL: [-0.5, 0, 0], shoulderR: [-2.4, 0, -0.5], elbowR: [-0.5, 0, 0] }),
  { legs: true, rise: [0.04, 0, 0.16, 0.04] });
// Branding palm (setup): a short two-hand press, the left hand bracing the
// right forearm, held against them while the brand burns in.
const F_BRAND = T(P(GUARD, { spine: [0.05, 0.3, 0] }),
  P(LEGS_BACK, { spine: [0.05, 0.6, 0], shoulderR: [-0.95, 0.75, -0.6], elbowR: [-2.1, 0, 0], shoulderL: [-1.4, 0.1, 0.25], elbowL: [-0.4, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.28, -0.4, 0], shoulderR: [-1.55, -0.12, -0.05], elbowR: [-0.35, 0, 0], shoulderL: [-1.25, 0.65, 0.05], elbowL: [-1.35, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.3, -0.42, 0], shoulderR: [-1.5, -0.12, -0.05], elbowR: [-0.4, 0, 0], shoulderL: [-1.2, 0.65, 0.05], elbowL: [-1.4, 0, 0] }),
  { legs: true, carry: 0.1 });

/* ---------------- Water: Tai Chi ---------------- */

// Overhead lash: the arm circles up behind and cracks the whip down the line.
const W_LASH = T(P(LEGS_BACK, { spine: [0.1, 0.6, 0], shoulderR: [0.5, 0.5, -0.4], elbowR: [-0.3, 0, 0], shoulderL: [-1.2, 0.2, 0.3], elbowL: [-1.0, 0, 0] }),
  P(LEGS_BACK, { spine: [-0.22, 0.55, -0.1], neck: [-0.2, -0.4, 0], shoulderR: [-2.85, 0.5, -0.65], elbowR: [-0.6, 0, 0], shoulderL: [-1.0, 0.2, 0.5], elbowL: [-0.6, 0, 0] }),
  P(LEGS_BOW, { spine: [0.38, -0.7, 0.1], neck: [-0.1, 0.45, 0], shoulderR: [-1.3, -0.4, -0.12], elbowR: [-0.03, 0, 0], shoulderL: [0.3, 0, 0.6], elbowL: [-0.5, 0, 0] }),
  P(LEGS_BOW, { spine: [0.45, -0.8, 0.1], shoulderR: [-0.95, -0.55, -0.1], elbowR: [-0.2, 0, 0], shoulderL: [0.3, 0, 0.6], elbowL: [-0.5, 0, 0] }),
  { legs: true, carry: 0.35 });
// Flat lash: the arm opens wide at shoulder height and sweeps across the front.
const W_SWEEP_LASH = T(P(GUARD, LEGS_BACK),
  P(LEGS_BACK, { spine: [0, 0.85, 0], neck: [0, -0.6, 0], hips: [0, 0.3, 0], shoulderR: [-1.4, 1.2, -1.25], elbowR: [-0.3, 0, 0], shoulderL: [-1.0, 0.3, 0.3], elbowL: [-1.3, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.15, -0.9, 0.05], neck: [0, 0.6, 0], hips: [0, -0.3, 0], shoulderR: [-1.5, -0.8, -0.3], elbowR: [-0.02, 0, 0], shoulderL: [0.2, 0, 0.7], elbowL: [-0.4, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.12, -1.05, 0.05], shoulderR: [-1.4, -1.05, -0.2], elbowR: [-0.25, 0, 0], shoulderL: [0.2, 0, 0.7], elbowL: [-0.4, 0, 0] }),
  { legs: true, carry: 0.35 });
// Scatter flick: hands cross at the chest, the right backhand flicks the needles out.
const W_SCATTER = T(P(LEGS_BACK, { spine: [0.1, 0, 0], shoulderL: [-1.25, 0.6, 0], elbowL: [-1.9, 0, 0], shoulderR: [-1.25, -0.6, 0], elbowR: [-1.9, 0, 0] }),
  P(LEGS_BACK, { spine: [0.12, -0.45, 0], neck: [0, 0.3, 0], shoulderR: [-1.35, -0.95, 0.3], elbowR: [-2.2, 0, 0], shoulderL: [-1.0, 0.2, 0.3], elbowL: [-1.6, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.18, 0.1, 0], neck: [0, -0.05, 0], shoulderR: [-1.6, 0.3, -0.35], elbowR: [-0.1, 0, 0], shoulderL: [0.3, 0, 0.35], elbowL: [-1.9, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.16, 0.2, 0], shoulderR: [-1.5, 0.45, -0.45], elbowR: [-0.3, 0, 0], shoulderL: [0.3, 0, 0.35], elbowL: [-1.9, 0, 0] }),
  { legs: true });
// Overhand needle: cocked by the ear like a dart, thrown on a step.
const W_NEEDLE = T(P(GUARD, LEGS_BACK),
  P(LEGS_BACK, { spine: [-0.1, 0.55, 0], shoulderR: [-2.6, 0.3, -0.35], elbowR: [-2.2, 0, 0], shoulderL: [-1.45, 0.1, 0.2], elbowL: [-0.25, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.3, -0.45, 0], shoulderR: [-1.7, -0.05, -0.08], elbowR: [-0.08, 0, 0], shoulderL: [0.35, 0, 0.4], elbowL: [-1.4, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.32, -0.5, 0], shoulderR: [-1.4, -0.15, -0.08], elbowR: [-0.25, 0, 0], shoulderL: [0.35, 0, 0.4], elbowL: [-1.4, 0, 0] }),
  { legs: true });
// Snake hand: sunk low, the hand coils by the lead knee and strikes up the middle.
const W_SNAKE = T(P(GUARD, LEGS_SINK, { spine: [0.35, 0.2, 0] }),
  P(LEGS_SINK, { spine: [0.6, -0.3, 0], neck: [-0.35, 0.2, 0], shoulderR: [-0.45, -0.55, 0.1], elbowR: [-1.65, 0, 0], shoulderL: [-1.2, 0.2, 0.3], elbowL: [-1.3, 0, 0] }),
  P(LEGS_BOW, { spine: [0.45, -0.38, 0], neck: [-0.35, 0.25, 0], shoulderR: [-1.35, 0, -0.05], elbowR: [-0.03, 0, 0], shoulderL: [-0.6, 0.3, 0.4], elbowL: [-1.8, 0, 0] }),
  P(LEGS_BOW, { spine: [0.42, -0.42, 0], shoulderR: [-1.3, -0.05, -0.05], elbowR: [-0.3, 0, 0], shoulderL: [-0.6, 0.3, 0.4], elbowL: [-1.8, 0, 0] }),
  { legs: true });
// Rising coil: the eel spirals up from behind the hip to above the head.
const W_COIL_UP = T(P(GUARD, LEGS_SINK),
  P(LEGS_SINK, { spine: [0.45, 0.75, 0.1], neck: [0, -0.5, 0], shoulderR: [0.35, 0.6, -0.5], elbowR: [-0.5, 0, 0], shoulderL: [-1.3, 0.3, 0.4], elbowL: [-0.9, 0, 0] }),
  P(LEGS_TALL, { spine: [-0.1, -0.6, 0], neck: [-0.2, 0.4, 0], shoulderR: [-1.95, -0.5, -0.4], elbowR: [-0.25, 0, 0], shoulderL: [0.2, 0, 0.5], elbowL: [-0.6, 0, 0] }),
  P(LEGS_TALL, { spine: [-0.15, -0.65, 0], shoulderR: [-2.25, -0.55, -0.4], elbowR: [-0.4, 0, 0], shoulderL: [0.2, 0, 0.5], elbowL: [-0.6, 0, 0] }),
  { legs: true, rise: [0, 0, 0.05, 0.02], carry: 0.3 });
// Ward-off roll: the back of the forearm rolls the water out like a turning wheel.
const W_WARD_OFF = T(P(GUARD, LEGS_BACK, ARMS_LOW, { spine: [0.3, 0, 0] }),
  P(LEGS_BACK, { spine: [-0.08, 0.45, 0], shoulderR: [-1.0, -0.3, 0.2], elbowR: [-1.7, 0, 0], shoulderL: [-0.6, 0.2, 0.45], elbowL: [-0.5, 0, 0] }),
  P(LEGS_BOW, { spine: [0.3, -0.25, 0], shoulderR: [-1.45, -0.35, -0.1], elbowR: [-1.0, 0, 0], shoulderL: [-1.35, 0.15, 0.1], elbowL: [-0.4, 0, 0] }),
  P(LEGS_BOW, { spine: [0.28, -0.3, 0], shoulderR: [-1.4, -0.4, -0.1], elbowR: [-1.1, 0, 0], shoulderL: [-1.3, 0.15, 0.1], elbowL: [-0.5, 0, 0] }),
  { legs: true, carry: 0.3 });

// Kicks: the crescent sweeps outside-in like a wave breaking.
const W_CRESCENT = T(P(GUARD, { spine: [0.05, 0.3, 0] }),
  { spine: [-0.1, 0.4, 0.1], neck: [0, -0.3, 0], shoulderL: [-1.5, 0.3, 0.9], elbowL: [-0.6, 0, 0], shoulderR: [-0.6, 0.4, -1.1], elbowR: [-0.6, 0, 0],
    hipL: [0.15, 0, 0.1], kneeL: [-0.45, 0, 0], hipR: [1.1, 0.3, -1.05], kneeR: [-0.35, 0, 0] },
  { spine: [-0.35, -0.35, -0.1], neck: [0.2, 0.3, 0], shoulderL: [-0.6, 0, 1.2], elbowL: [-0.4, 0, 0], shoulderR: [-1.4, -0.5, -0.4], elbowR: [-0.3, 0, 0],
    hipL: [0.2, 0, 0.12], kneeL: [-0.5, 0, 0], hipR: [2.15, -0.3, 0.25], kneeR: [-0.03, 0, 0] },
  { spine: [-0.25, -0.4, -0.05], shoulderL: [-0.6, 0, 1.1], elbowL: [-0.4, 0, 0], shoulderR: [-1.2, -0.6, -0.4], elbowR: [-0.4, 0, 0],
    hipL: [0.2, 0, 0.12], kneeL: [-0.5, 0, 0], hipR: [1.5, -0.3, 0.3], kneeR: [-0.6, 0, 0] },
  { legs: true, carry: 0.3 });
// Low spinning sweep along the deck, palms skimming the water.
const W_LOW_SWEEP = T(P(CROUCH, ARMS_LOW),
  P(LEGS_DROP, { spine: [0.55, 0.6, 0.15], shoulderL: [-0.4, 0, 0.3], elbowL: [-0.2, 0, 0], shoulderR: [-0.4, 0.5, -0.6], elbowR: [-0.3, 0, 0] }),
  { hips: [0.15, 0, 0], spine: [0.55, -0.55, 0.25], neck: [-0.2, 0.4, 0], shoulderL: [-0.3, 0, 0.35], elbowL: [-0.1, 0, 0], shoulderR: [-0.5, 0, -1.3], elbowR: [-0.2, 0, 0],
    hipL: [1.1, 0, 0.35], kneeL: [-1.9, 0, 0], hipR: [0.35, 0.35, -1.4], kneeR: [-0.04, 0, 0] },
  { hips: [0.15, 0, 0], spine: [0.5, -0.45, 0.2], shoulderL: [-0.3, 0, 0.4], elbowL: [-0.2, 0, 0], shoulderR: [-0.6, 0, -1.2], elbowR: [-0.3, 0, 0],
    hipL: [1.1, 0, 0.35], kneeL: [-1.9, 0, 0], hipR: [0.3, 0.3, -1.2], kneeR: [-0.3, 0, 0] },
  { legs: true, spin: 1 });
// Tidal push: both arms scoop the wave up off the deck, roll it overhead and
// drive it forward on a step. The finisher.
const W_TIDAL_PUSH = T(P(ARMS_LOW, LEGS_SINK, { spine: [0.6, 0, 0] }),
  P(LEGS_BACK, { spine: [-0.3, 0, 0], neck: [-0.25, 0, 0], shoulderL: [-2.85, 0, 0.45], elbowL: [-0.9, 0, 0], shoulderR: [-2.85, 0, -0.45], elbowR: [-0.9, 0, 0] }),
  P(LEGS_BOW, { spine: [0.4, 0, 0], neck: [-0.2, 0, 0], shoulderL: [-1.45, 0.05, 0.3], elbowL: [-0.08, 0, 0], shoulderR: [-1.45, -0.05, -0.3], elbowR: [-0.08, 0, 0] }),
  P(LEGS_BOW, { spine: [0.45, 0, 0], shoulderL: [-1.3, 0.05, 0.35], elbowL: [-0.3, 0, 0], shoulderR: [-1.3, -0.05, -0.35], elbowR: [-0.3, 0, 0] }),
  { legs: true, rise: [0, 0.06, 0, 0], carry: 0.3 });

/* Water secondaries. */
// Draw and fling: the hand scoops the water off the deck, spirals it up behind
// the head (freezing it) and hurls the shard.
const W_DRAW_FLING = T(P(LEGS_SINK, { spine: [0.75, 0.2, 0], shoulderR: [-0.4, 0, -0.2], elbowR: [-0.1, 0, 0], shoulderL: [-0.9, 0.2, 0.4], elbowL: [-1.2, 0, 0] }),
  P(LEGS_BACK, { spine: [-0.15, 0.7, 0.05], neck: [-0.15, -0.5, 0], shoulderR: [-2.75, 0.6, -0.5], elbowR: [-1.6, 0, 0], shoulderL: [-1.45, 0.1, 0.25], elbowL: [-0.3, 0, 0] }),
  P(LEGS_BOW, { spine: [0.35, -0.6, 0], neck: [-0.1, 0.4, 0], shoulderR: [-1.5, -0.2, -0.1], elbowR: [-0.04, 0, 0], shoulderL: [0.4, 0, 0.4], elbowL: [-1.3, 0, 0] }),
  P(LEGS_BOW, { spine: [0.4, -0.65, 0], shoulderR: [-1.2, -0.3, -0.1], elbowR: [-0.2, 0, 0], shoulderL: [0.4, 0, 0.4], elbowL: [-1.3, 0, 0] }),
  { legs: true });
// Snow-flower: wrists cross overhead, then the hands burst down and out in a fan.
const W_SNOW_FLOWER = T(P(ARMS_LOW, LEGS_HORSE),
  P(LEGS_TALL, { spine: [-0.25, 0, 0], neck: [-0.3, 0, 0], shoulderL: [-2.75, 0.45, -0.2], elbowL: [-0.5, 0, 0], shoulderR: [-2.75, -0.45, 0.2], elbowR: [-0.5, 0, 0] }),
  P(LEGS_HORSE, { spine: [0.3, 0, 0], shoulderL: [-1.35, 0, 0.75], elbowL: [-0.05, 0, 0], shoulderR: [-1.35, 0, -0.75], elbowR: [-0.05, 0, 0] }),
  P(LEGS_HORSE, { spine: [0.28, 0, 0], shoulderL: [-1.1, 0, 0.95], elbowL: [-0.25, 0, 0], shoulderR: [-1.1, 0, -0.95], elbowR: [-0.25, 0, 0] }),
  { legs: true, rise: [0, 0.05, 0, 0] });
// Undercurrent: step in, sink both palms onto the water, haul it back to the hips.
const W_UNDERCURRENT = T(P(LEGS_FRONT, { spine: [0.5, 0, 0], shoulderL: [-1.05, 0, 0.2], elbowL: [-0.1, 0, 0], shoulderR: [-1.05, 0, -0.2], elbowR: [-0.1, 0, 0] }),
  P(LEGS_SINK, { spine: [0.75, 0, 0], neck: [-0.4, 0, 0], shoulderL: [-0.85, 0, 0.55], elbowL: [-0.05, 0, 0], shoulderR: [-0.85, 0, -0.55], elbowR: [-0.05, 0, 0] }),
  P(LEGS_BACK, ARMS_CHAMBER, { spine: [-0.2, 0, 0], neck: [0.1, 0, 0] }),
  P(LEGS_BACK, ARMS_CHAMBER, { spine: [-0.15, 0, 0], elbowL: [-1.9, 0, 0], elbowR: [-1.9, 0, 0] }),
  { legs: true, carry: 0.15 });
// Bucket lift: scoop between the feet, hug the ball to the chest, lob it overhead.
const W_BUCKET = T(P(LEGS_HORSE, { spine: [0.8, 0, 0], neck: [-0.4, 0, 0], shoulderL: [0.05, 0, 0.15], elbowL: [-0.3, 0, 0], shoulderR: [0.05, 0, -0.15], elbowR: [-0.3, 0, 0] }),
  P(LEGS_HORSE, { spine: [0.05, 0, 0], shoulderL: [-1.2, 0.5, 0.2], elbowL: [-1.5, 0, 0], shoulderR: [-1.2, -0.5, -0.2], elbowR: [-1.5, 0, 0] }),
  P(LEGS_TALL, { spine: [-0.22, 0, 0], neck: [-0.3, 0, 0], shoulderL: [-2.5, 0.1, 0.3], elbowL: [-0.2, 0, 0], shoulderR: [-2.5, -0.1, -0.3], elbowR: [-0.2, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.1, 0, 0], shoulderL: [-2.0, 0.1, 0.4], elbowL: [-0.3, 0, 0], shoulderR: [-2.0, -0.1, -0.4], elbowR: [-0.3, 0, 0] }),
  { legs: true, rise: [0, 0, 0.08, 0] });
// Frost line (setup): arms rise, then the body drops into a flat drop stance and
// the palm skims the deck forward, laying the ice; held while it runs.
const W_FROST_LINE = T(P(ARMS_LIFT, LEGS_TALL, { spine: [-0.15, 0, 0] }),
  P(LEGS_SINK, { spine: [0.5, 0.55, 0.1], neck: [-0.3, -0.3, 0], shoulderR: [0.6, 0.3, -0.45], elbowR: [-0.4, 0, 0], shoulderL: [-1.5, 0.2, 0.5], elbowL: [-0.6, 0, 0] }),
  P(LEGS_DROP, { spine: [0.85, -0.2, 0], neck: [-0.55, 0.15, 0], shoulderR: [-0.75, -0.08, -0.1], elbowR: [-0.04, 0, 0], shoulderL: [-0.35, 0, 0.55], elbowL: [-0.3, 0, 0] }),
  P(LEGS_DROP, { spine: [0.82, -0.2, 0], neck: [-0.5, 0.15, 0], shoulderR: [-0.8, -0.1, -0.1], elbowR: [-0.15, 0, 0], shoulderL: [-0.35, 0, 0.55], elbowL: [-0.3, 0, 0] }),
  { legs: true, carry: 0.08 });

/* ---------------- Earth: Hung Gar ---------------- */

// Tiger claw: the claw cocks by the ear in the horse and rakes down-forward on a bow step.
const E_TIGER = T(P(GUARD, LEGS_HORSE),
  P(LEGS_HORSE, { spine: [0, 0.5, 0], neck: [0, -0.35, 0], shoulderR: [-1.95, 0.45, -0.75], elbowR: [-2.0, 0, 0], shoulderL: [-1.3, 0.1, 0.3], elbowL: [-1.1, 0, 0] }),
  P(LEGS_BOW, { spine: [0.35, -0.45, 0], neck: [-0.15, 0.3, 0], shoulderR: [-1.35, -0.15, -0.1], elbowR: [-0.35, 0, 0], shoulderL: [0.4, 0, 0.35], elbowL: [-2.0, 0, 0] }),
  P(LEGS_BOW, { spine: [0.45, -0.5, 0], shoulderR: [-1.0, -0.2, -0.1], elbowR: [-0.6, 0, 0], shoulderL: [0.4, 0, 0.35], elbowL: [-2.0, 0, 0] }),
  { legs: true, carry: 0.3 });
// Stamp-launch: knee up, the stamp kicks the rock up to the chest, the palm launches it.
const E_STAMP_LAUNCH = T(P(LEGS_CHAMBER_R, { spine: [-0.05, 0.1, 0], hipR: [1.6, 0, -0.2], kneeR: [-2.15, 0, 0], shoulderL: [-1.1, 0, 0.3], elbowL: [-1.3, 0, 0], shoulderR: [-1.1, 0, -0.3], elbowR: [-1.3, 0, 0] }),
  P(LEGS_STOMP_R, { spine: [0.05, 0.45, 0], shoulderL: [-0.95, 0.3, 0.3], elbowL: [-2.0, 0, 0], shoulderR: [-0.5, 0.5, -0.35], elbowR: [-2.1, 0, 0] }),
  P(LEGS_BOW, { spine: [0.3, -0.5, 0], shoulderR: [-1.55, -0.1, -0.05], elbowR: [-0.04, 0, 0], shoulderL: [0.45, 0, 0.3], elbowL: [-2.0, 0, 0] }),
  P(LEGS_BOW, { spine: [0.32, -0.55, 0], shoulderR: [-1.5, -0.15, -0.05], elbowR: [-0.25, 0, 0], shoulderL: [0.45, 0, 0.3], elbowL: [-2.0, 0, 0] }),
  { legs: true });
// Overhead hurl: the rock held high in both hands, hurled down off one arm.
const E_HURL = T(P(ARMS_LIFT, LEGS_HORSE),
  P(ARMS_OVERHEAD, LEGS_BACK, { spine: [-0.32, 0.3, 0], neck: [-0.3, 0, 0], shoulderR: [-3.0, 0.4, -0.3], elbowR: [-0.9, 0, 0], shoulderL: [-2.9, -0.2, 0.2], elbowL: [-0.9, 0, 0] }),
  P(LEGS_BOW, { spine: [0.55, -0.35, 0], shoulderR: [-1.3, -0.1, -0.1], elbowR: [-0.04, 0, 0], shoulderL: [0.35, 0, 0.45], elbowL: [-0.6, 0, 0] }),
  P(LEGS_BOW, { spine: [0.6, -0.4, 0], shoulderR: [-1.0, -0.15, -0.1], elbowR: [-0.2, 0, 0], shoulderL: [0.35, 0, 0.45], elbowL: [-0.6, 0, 0] }),
  { legs: true });
// Skim: low in the horse, the arm swings back and whips across at knee height.
const E_SKIM = T(P(CROUCH, ARMS_GUARD_HIGH),
  P(LEGS_SINK, { spine: [0.45, 0.75, 0.1], neck: [0, -0.5, 0], shoulderR: [0.6, 0.75, -0.65], elbowR: [-0.3, 0, 0], shoulderL: [-1.1, 0.2, 0.4], elbowL: [-1.4, 0, 0] }),
  P(LEGS_SINK, { spine: [0.5, -0.6, 0.05], neck: [-0.2, 0.45, 0], shoulderR: [-1.0, -0.65, -0.4], elbowR: [-0.04, 0, 0], shoulderL: [0.2, 0, 0.6], elbowL: [-0.8, 0, 0] }),
  P(LEGS_SINK, { spine: [0.45, -0.75, 0.05], shoulderR: [-0.85, -0.85, -0.35], elbowR: [-0.25, 0, 0], shoulderL: [0.2, 0, 0.6], elbowL: [-0.8, 0, 0] }),
  { legs: true, carry: 0.3 });
// Hammer stamp: stamp and drive the fist down into the deck, popping stones up.
const E_HAMMER = T(P(GUARD, LEGS_CHAMBER_R, { hipR: [1.5, 0, -0.2], kneeR: [-2.1, 0, 0] }),
  P(LEGS_CHAMBER_R, { spine: [-0.2, 0.3, 0], hipR: [1.6, 0, -0.2], kneeR: [-2.15, 0, 0], shoulderR: [-2.9, 0.3, -0.3], elbowR: [-1.1, 0, 0], shoulderL: [-1.2, 0.2, 0.4], elbowL: [-1.2, 0, 0] }),
  P(LEGS_STOMP_R, { spine: [0.75, -0.15, 0], neck: [-0.4, 0, 0], shoulderR: [-0.75, -0.05, -0.15], elbowR: [-0.04, 0, 0], shoulderL: [-0.5, 0, 0.6], elbowL: [-1.0, 0, 0] }),
  P(LEGS_STOMP_R, { spine: [0.7, -0.15, 0], shoulderR: [-0.7, -0.05, -0.15], elbowR: [-0.2, 0, 0], shoulderL: [-0.5, 0, 0.6], elbowL: [-1.0, 0, 0] }),
  { legs: true });

// Kicks: the stamp kick drives the heel at knee height, claws up.
const E_STAMP_KICK = T(P(GUARD, LEGS_HORSE),
  P(LEGS_CHAMBER_R, { spine: [-0.05, -0.35, 0], hipR: [1.55, -0.35, 0.15], kneeR: [-2.2, 0, 0], shoulderL: [-1.35, 0.2, 0.4], elbowL: [-1.3, 0, 0], shoulderR: [-1.6, 0.3, -0.5], elbowR: [-1.6, 0, 0] }),
  { spine: [-0.3, -0.6, 0.2], neck: [0.1, 0.5, 0], shoulderL: [-1.5, 0.2, 0.5], elbowL: [-1.1, 0, 0], shoulderR: [-1.7, 0.4, -0.8], elbowR: [-1.4, 0, 0],
    hipL: [0.25, 0, 0.12], kneeL: [-0.7, 0, 0], hipR: [1.15, -0.45, -0.75], kneeR: [-0.03, 0, 0] },
  { spine: [-0.25, -0.55, 0.15], shoulderL: [-1.4, 0.2, 0.5], elbowL: [-1.2, 0, 0], shoulderR: [-1.6, 0.4, -0.8], elbowR: [-1.5, 0, 0],
    hipL: [0.25, 0, 0.12], kneeL: [-0.7, 0, 0], hipR: [1.0, -0.4, -0.6], kneeR: [-0.4, 0, 0] },
  { legs: true });
// Turning backfist: spin in the horse, the fist swings out like a thrown rock.
const E_BACKFIST = T(P(GUARD, LEGS_HORSE, { spine: [0.1, 0.4, 0] }),
  P(LEGS_HORSE, { spine: [0.15, -0.6, 0], neck: [0, 0.4, 0], shoulderR: [-1.3, -0.95, 0.25], elbowR: [-1.9, 0, 0], shoulderL: [-0.9, 0.3, 0.3], elbowL: [-1.8, 0, 0] }),
  P(LEGS_HORSE, { spine: [0.2, 0.45, 0], neck: [0, -0.3, 0], shoulderR: [-1.5, 0.7, -0.9], elbowR: [-0.04, 0, 0], shoulderL: [0.35, 0, 0.35], elbowL: [-2.0, 0, 0] }),
  P(LEGS_HORSE, { spine: [0.18, 0.55, 0], shoulderR: [-1.4, 0.85, -1.0], elbowR: [-0.3, 0, 0], shoulderL: [0.35, 0, 0.35], elbowL: [-2.0, 0, 0] }),
  { legs: true, spin: 1 });
// Mountain splitter: an axe kick that lands in a horse as both fists pound the deck.
const E_SPLITTER = T(P(GUARD, LEGS_BACK),
  P(ARMS_OVERHEAD, { spine: [-0.35, 0, 0], neck: [-0.2, 0, 0], hipL: [0.2, 0, 0.12], kneeL: [-0.45, 0, 0], hipR: [2.5, 0, -0.15], kneeR: [-0.05, 0, 0] }),
  P(LEGS_STOMP_R, { spine: [0.6, 0, 0], neck: [-0.35, 0, 0], shoulderL: [-0.55, 0, 0.18], elbowL: [-0.05, 0, 0], shoulderR: [-0.55, 0, -0.18], elbowR: [-0.05, 0, 0] }),
  P(LEGS_HORSE, { spine: [0.55, 0, 0], shoulderL: [-0.5, 0, 0.2], elbowL: [-0.2, 0, 0], shoulderR: [-0.5, 0, -0.2], elbowR: [-0.2, 0, 0] }),
  { legs: true, rise: [0, 0.18, 0, 0], carry: 0.1 });

/* Earth secondaries. */
// Twin bridge fists: from the deep horse, one fist high and one low, both out.
const E_TWIN_FISTS = T(P(GUARD, LEGS_HORSE),
  P(ARMS_CHAMBER, LEGS_HORSE, { spine: [-0.08, 0.1, 0], hips: [0.1, 0, 0] }),
  P(LEGS_BOW, { spine: [0.28, -0.15, 0], shoulderL: [-1.85, 0.1, 0.12], elbowL: [-0.04, 0, 0], shoulderR: [-1.2, -0.1, -0.12], elbowR: [-0.04, 0, 0] }),
  P(LEGS_BOW, { spine: [0.25, -0.15, 0], shoulderL: [-1.8, 0.1, 0.12], elbowL: [-0.3, 0, 0], shoulderR: [-1.15, -0.1, -0.12], elbowR: [-0.3, 0, 0] }),
  { legs: true });
// Raise the mountain: palms press down, the stamp, then the palms carry the wall up.
const E_RAISE = T(P(LEGS_BACK, { spine: [0.2, 0, 0], shoulderL: [-0.7, 0, 0.35], elbowL: [-0.7, 0, 0], shoulderR: [-0.7, 0, -0.35], elbowR: [-0.7, 0, 0] }),
  P(LEGS_CHAMBER_R, { spine: [0.35, 0, 0], hipR: [1.5, 0, -0.2], kneeR: [-2.1, 0, 0], shoulderL: [-0.45, 0, 0.45], elbowL: [-0.4, 0, 0], shoulderR: [-0.45, 0, -0.45], elbowR: [-0.4, 0, 0] }),
  P(LEGS_HORSE, { spine: [-0.15, 0, 0], neck: [-0.2, 0, 0], shoulderL: [-1.95, 0, 0.35], elbowL: [-0.9, 0, 0], shoulderR: [-1.95, 0, -0.35], elbowR: [-0.9, 0, 0] }),
  P(LEGS_HORSE, { spine: [-0.1, 0, 0], shoulderL: [-2.1, 0, 0.4], elbowL: [-0.8, 0, 0], shoulderR: [-2.1, 0, -0.4], elbowR: [-0.8, 0, 0] }),
  { legs: true, carry: 0.1 });
// Rolling push: shoulder down behind the boulder, both palms shove it along the deck.
const E_ROLL_PUSH = T(P(CROUCH, ARMS_CHAMBER),
  P(LEGS_SINK, { spine: [0.55, 0.35, 0], neck: [-0.3, -0.2, 0], shoulderL: [-0.5, 0.3, 0.3], elbowL: [-1.9, 0, 0], shoulderR: [0.2, 0.3, -0.3], elbowR: [-1.8, 0, 0] }),
  P(LEGS_BOW, { spine: [0.65, -0.1, 0], neck: [-0.45, 0, 0], shoulderL: [-1.0, 0.1, 0.2], elbowL: [-0.06, 0, 0], shoulderR: [-1.0, -0.1, -0.2], elbowR: [-0.06, 0, 0] }),
  P(LEGS_BOW, { spine: [0.6, -0.1, 0], shoulderL: [-0.9, 0.1, 0.25], elbowL: [-0.3, 0, 0], shoulderR: [-0.9, -0.1, -0.25], elbowR: [-0.3, 0, 0] }),
  { legs: true });
// Shoulder heave: dig under the rock at the right hip, heave it over the shoulder.
const E_HEAVE = T(P(LEGS_HORSE, { spine: [0.4, 0, 0] }),
  P(LEGS_SINK, { spine: [0.65, 0.75, 0.2], neck: [-0.3, -0.4, 0], shoulderL: [-0.5, -0.6, 0.0], elbowL: [-0.4, 0, 0], shoulderR: [0.25, 0.4, -0.3], elbowR: [-0.4, 0, 0] }),
  P(LEGS_BOW, { spine: [-0.15, -0.5, 0], neck: [-0.3, 0.3, 0], shoulderL: [-2.55, -0.2, 0.3], elbowL: [-0.4, 0, 0], shoulderR: [-2.65, -0.3, -0.25], elbowR: [-0.3, 0, 0] }),
  P(LEGS_BOW, { spine: [0.1, -0.55, 0], shoulderL: [-2.1, -0.2, 0.35], elbowL: [-0.5, 0, 0], shoulderR: [-2.2, -0.3, -0.3], elbowR: [-0.4, 0, 0] }),
  { legs: true, rise: [0, 0, 0.06, 0] });
// Stone shackle (setup): stamp with fists crossed, then rip them apart and down
// to the hips: the cuffs slam shut round their ankles.
const E_SHACKLE = T(P(GUARD, LEGS_CHAMBER_R, { hipR: [1.5, 0, -0.2], kneeR: [-2.1, 0, 0] }),
  P(LEGS_STOMP_R, { spine: [0.15, 0, 0], shoulderL: [-1.05, 0.55, 0.0], elbowL: [-1.9, 0, 0], shoulderR: [-1.05, -0.55, 0.0], elbowR: [-1.9, 0, 0] }),
  P(LEGS_HORSE, { spine: [0.45, 0, 0], neck: [-0.3, 0, 0], shoulderL: [-0.45, 0, 0.9], elbowL: [-0.25, 0, 0], shoulderR: [-0.45, 0, -0.9], elbowR: [-0.25, 0, 0] }),
  P(LEGS_HORSE, { spine: [0.42, 0, 0], shoulderL: [-0.4, 0, 0.85], elbowL: [-0.4, 0, 0], shoulderR: [-0.4, 0, -0.85], elbowR: [-0.4, 0, 0] }),
  { legs: true, carry: 0.08 });

/* ---------------- Air: Baguazhang ---------------- */

// Single palm change: the right palm threads out over the left forearm as the body unwinds.
const A_THREAD = T(P(GUARD, LEGS_TOE_IN, { hips: [0, 0.4, 0] }),
  P(LEGS_TOE_IN, { hips: [0, 0.5, 0], spine: [0.05, 0.35, 0.05], neck: [0, -0.2, 0], shoulderR: [-1.05, -0.75, 0.2], elbowR: [-1.9, 0, 0], shoulderL: [-1.5, 0.3, 0.4], elbowL: [-0.6, 0, 0] }),
  P(LEGS_FRONT, { hips: [0, -0.2, 0], spine: [0.12, -0.45, 0], neck: [0, 0.3, 0], shoulderR: [-1.7, -0.06, -0.1], elbowR: [-0.04, 0, 0], shoulderL: [-0.8, 0.5, 0.3], elbowL: [-1.7, 0, 0] }),
  P(LEGS_FRONT, { hips: [0, -0.25, 0], spine: [0.1, -0.55, 0], shoulderR: [-1.6, -0.2, -0.1], elbowR: [-0.25, 0, 0], shoulderL: [-0.8, 0.5, 0.3], elbowL: [-1.7, 0, 0] }),
  { legs: true, carry: 0.3 });
// Sword fingers: two fingers cocked at the temple, the other hand forward; they swap.
const A_SWORD = T(P(GUARD, LEGS_CAT),
  P(LEGS_CAT, { spine: [0.05, 0.35, 0], shoulderR: [-2.25, 0.5, -0.5], elbowR: [-2.3, 0, 0], shoulderL: [-1.45, 0.1, 0.3], elbowL: [-0.2, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.12, -0.35, 0], shoulderR: [-1.75, -0.05, -0.05], elbowR: [-0.02, 0, 0], shoulderL: [-2.65, 0, 0.55], elbowL: [-1.0, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.1, -0.35, 0], shoulderR: [-1.7, -0.1, -0.05], elbowR: [-0.2, 0, 0], shoulderL: [-2.6, 0, 0.55], elbowL: [-1.0, 0, 0] }),
  { legs: true });
// Spinning dart: half-turn away, then the backhand fling.
const A_SPIN_DART = T(P(GUARD, LEGS_TOE_IN),
  P(LEGS_TOE_IN, { hips: [0, -0.5, 0], spine: [0.05, -0.6, 0], neck: [0, 0.4, 0], shoulderR: [-1.4, -0.95, 0.3], elbowR: [-1.7, 0, 0], shoulderL: [-0.8, 0.2, 0.5], elbowL: [-1.2, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.1, 0.05, 0], shoulderR: [-1.6, 0.35, -0.5], elbowR: [-0.04, 0, 0], shoulderL: [0.2, 0, 0.7], elbowL: [-0.6, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.08, 0.15, 0], shoulderR: [-1.5, 0.5, -0.6], elbowR: [-0.25, 0, 0], shoulderL: [0.2, 0, 0.7], elbowL: [-0.6, 0, 0] }),
  { legs: true, carry: 0.3 });
// Crescent palm: walk the circle, the palm opens high behind and carves the arc.
const A_CRESCENT_PALM = T(P(GUARD, LEGS_TOE_IN),
  P(LEGS_TOE_IN, { hips: [0, 0.55, 0], spine: [-0.05, 0.75, 0.1], neck: [0, -0.5, 0], shoulderR: [-2.0, 1.0, -1.3], elbowR: [-0.4, 0, 0], shoulderL: [-1.2, 0.2, 0.4], elbowL: [-1.1, 0, 0] }),
  P(LEGS_FRONT, { hips: [0, -0.35, 0], spine: [0.12, -0.95, 0.05], neck: [0, 0.6, 0], shoulderR: [-1.5, -0.95, -0.5], elbowR: [-0.12, 0, 0], shoulderL: [0.2, 0, 0.8], elbowL: [-0.4, 0, 0] }),
  P(LEGS_FRONT, { hips: [0, -0.4, 0], spine: [0.1, -1.05, 0.05], shoulderR: [-1.35, -1.15, -0.4], elbowR: [-0.3, 0, 0], shoulderL: [0.2, 0, 0.8], elbowL: [-0.4, 0, 0] }),
  { legs: true, carry: 0.35 });
// Rising crescent: from low across the body to high outside, lifting onto the toes.
const A_RISING_PALM = T(P(GUARD, LEGS_SINK),
  P(LEGS_SINK, { spine: [0.4, -0.5, 0], neck: [-0.2, 0.3, 0], shoulderR: [-0.45, -0.6, 0.2], elbowR: [-0.6, 0, 0], shoulderL: [-1.2, 0.3, 0.5], elbowL: [-0.9, 0, 0] }),
  P(LEGS_TALL, { spine: [-0.18, 0.3, 0], neck: [-0.25, -0.2, 0], shoulderR: [-2.3, 0.45, -0.65], elbowR: [-0.15, 0, 0], shoulderL: [-0.3, 0, 0.6], elbowL: [-0.4, 0, 0] }),
  P(LEGS_TALL, { spine: [-0.2, 0.35, 0], shoulderR: [-2.5, 0.55, -0.75], elbowR: [-0.3, 0, 0], shoulderL: [-0.3, 0, 0.6], elbowL: [-0.4, 0, 0] }),
  { legs: true, rise: [0, 0, 0.1, 0.03], carry: 0.3 });

// Kicks: the hook kick goes out past them and reaps back with the heel.
const A_HOOK_KICK = T(P(GUARD, LEGS_TOE_IN),
  P(ARMS_GUARD_HIGH, LEGS_CHAMBER_R, { spine: [-0.1, -0.3, 0.1], hipR: [1.7, -0.4, 0.2], kneeR: [-2.1, 0, 0] }),
  { spine: [-0.55, -0.3, 0.45], neck: [0.3, 0.35, 0], shoulderL: [-0.6, 0, 1.25], elbowL: [-0.4, 0, 0], shoulderR: [-0.8, 0, -1.1], elbowR: [-0.5, 0, 0],
    hipL: [0.2, 0, 0.12], kneeL: [-0.45, 0, 0], hipR: [1.75, 0.35, -1.1], kneeR: [-0.75, 0, 0] },
  { spine: [-0.45, -0.25, 0.35], shoulderL: [-0.6, 0, 1.15], elbowL: [-0.5, 0, 0], shoulderR: [-0.8, 0, -1.0], elbowR: [-0.6, 0, 0],
    hipL: [0.2, 0, 0.12], kneeL: [-0.45, 0, 0], hipR: [1.4, 0.4, -0.9], kneeR: [-1.3, 0, 0] },
  { legs: true, rise: [0, 0.06, 0.14, 0.06] });
// Tornado kick: launch off a turning step, the round kick snaps out at the top of the spin.
const A_TORNADO = T(P(GUARD, LEGS_TOE_IN, { spine: [0.05, 0.5, 0] }),
  P(ARMS_WIDE, LEGS_TUCK, { spine: [0.1, 0.6, 0.1], neck: [0, -0.5, 0] }),
  { spine: [-0.4, -0.75, 0.5], neck: [0.25, 0.6, 0], shoulderL: [-1.1, 0.4, 0.4], elbowL: [-1.7, 0, 0], shoulderR: [-0.3, 0, -1.2], elbowR: [-0.3, 0, 0],
    hipL: [1.2, 0, 0.15], kneeL: [-2.0, 0, 0], hipR: [1.55, 0.55, -1.35], kneeR: [-0.03, 0, 0] },
  P(ARMS_WIDE, LEGS_TUCK, { spine: [-0.1, -0.3, 0.15] }),
  { legs: true, spin: 1, rise: [0, 0.3, 0.62, 0.3] });
// Scissor flying kick: both legs scissor at the top of a spinning leap.
const A_SCISSOR = T(P(CROUCH, ARMS_WIDE),
  P(ARMS_LIFT, LEGS_TUCK, { spine: [0.2, 0.4, 0] }),
  { spine: [-0.5, -0.2, 0.2], neck: [0.3, 0.1, 0], shoulderL: [-0.4, 0, 1.3], elbowL: [-0.3, 0, 0], shoulderR: [-0.4, 0, -1.3], elbowR: [-0.3, 0, 0],
    hipL: [-0.45, 0, 0.15], kneeL: [-1.3, 0, 0], hipR: [2.2, 0, -0.1], kneeR: [-0.02, 0, 0] },
  { spine: [-0.35, -0.1, 0.1], shoulderL: [-0.5, 0, 1.2], elbowL: [-0.4, 0, 0], shoulderR: [-0.5, 0, -1.2], elbowR: [-0.4, 0, 0],
    hipL: [0.6, 0, 0.12], kneeL: [-1.6, 0, 0], hipR: [1.6, 0, -0.1], kneeR: [-0.6, 0, 0] },
  { legs: true, spin: 1, rise: [0, 0.35, 0.72, 0.32] });

/* Air secondaries. */
// Storm wheel: the arms wheel up overhead and both palms bring the storm down and out.
const A_STORM = T(P(ARMS_WIDE, LEGS_HORSE),
  P(ARMS_OVERHEAD, LEGS_TALL, { spine: [-0.25, 0, 0], neck: [-0.3, 0, 0] }),
  P(LEGS_HORSE, { spine: [0.25, 0, 0], shoulderL: [-1.5, 0, 0.5], elbowL: [-0.12, 0, 0], shoulderR: [-1.5, 0, -0.5], elbowR: [-0.12, 0, 0] }),
  P(LEGS_HORSE, { spine: [0.22, 0, 0], shoulderL: [-1.4, 0, 0.6], elbowL: [-0.3, 0, 0], shoulderR: [-1.4, 0, -0.6], elbowR: [-0.3, 0, 0] }),
  { legs: true, spin: 1, rise: [0, 0.08, 0, 0] });
// Wind wheel: arms cross low, then sweep up and open in a full circle round the body.
const A_WHEEL = T(P(GUARD, LEGS_HORSE),
  P(LEGS_SINK, { spine: [0.45, 0, 0], shoulderL: [-0.7, 0.65, -0.1], elbowL: [-0.3, 0, 0], shoulderR: [-0.7, -0.65, 0.1], elbowR: [-0.3, 0, 0] }),
  P(LEGS_HORSE, { spine: [-0.12, 0, 0], neck: [-0.2, 0, 0], shoulderL: [-2.3, 0, 1.15], elbowL: [-0.15, 0, 0], shoulderR: [-2.3, 0, -1.15], elbowR: [-0.15, 0, 0] }),
  P(LEGS_HORSE, { spine: [-0.08, 0, 0], shoulderL: [-1.6, 0, 1.35], elbowL: [-0.3, 0, 0], shoulderR: [-1.6, 0, -1.35], elbowR: [-0.3, 0, 0] }),
  { legs: true, spin: 1 });
// Double palm: elbows out, palms at the chest, the toe-in turn unwinds into a two-palm push.
const A_TWIN = T(P(GUARD, LEGS_TOE_IN, { hips: [0, 0.4, 0] }),
  P(LEGS_BACK, { hips: [0, 0.35, 0], spine: [-0.08, 0.4, 0], shoulderL: [-0.8, 0.5, 0.75], elbowL: [-2.2, 0, 0], shoulderR: [-0.8, -0.5, -0.75], elbowR: [-2.2, 0, 0] }),
  P(LEGS_BOW, { hips: [0, -0.1, 0], spine: [0.28, -0.1, 0], shoulderL: [-1.6, -0.1, 0.25], elbowL: [-0.04, 0, 0], shoulderR: [-1.6, 0.1, -0.25], elbowR: [-0.04, 0, 0] }),
  P(LEGS_BOW, { spine: [0.25, -0.1, 0], shoulderL: [-1.55, -0.1, 0.3], elbowL: [-0.3, 0, 0], shoulderR: [-1.55, 0.1, -0.3], elbowR: [-0.3, 0, 0] }),
  { legs: true, carry: 0.32 });
// Whirling cyclone: two full turns, one arm up and one down, lifting off the deck.
const A_CYCLONE = T(P(ARMS_WIDE, LEGS_HORSE),
  P(LEGS_SINK, { spine: [0.35, 0.6, 0], shoulderL: [-0.4, 0, 1.0], elbowL: [-0.4, 0, 0], shoulderR: [-2.4, 0, -0.6], elbowR: [-0.4, 0, 0] }),
  P(LEGS_TALL, { spine: [-0.1, -0.3, 0.12], shoulderL: [-2.7, 0, 0.6], elbowL: [-0.2, 0, 0], shoulderR: [-0.35, 0, -1.1], elbowR: [-0.2, 0, 0] }),
  P(LEGS_HORSE, { spine: [0.05, -0.2, 0], shoulderL: [-2.2, 0, 0.8], elbowL: [-0.3, 0, 0], shoulderR: [-0.5, 0, -1.1], elbowR: [-0.3, 0, 0] }),
  { legs: true, spin: 2, rise: [0, 0.08, 0.2, 0.05] });
// Sky hook (setup): "hold up the sky": one palm scoops up from the deck to
// overhead while the other presses down, lifting the target with the wind.
const A_SKY_HOOK = T(P(GUARD, LEGS_HORSE),
  P(LEGS_SINK, { spine: [0.6, 0.3, 0], neck: [-0.3, 0, 0], shoulderR: [0.25, 0.2, -0.3], elbowR: [-0.3, 0, 0], shoulderL: [-1.1, 0, 0.4], elbowL: [-0.8, 0, 0] }),
  P(LEGS_TALL, { spine: [-0.22, -0.1, 0], neck: [-0.35, 0, 0], shoulderR: [-2.95, -0.1, -0.25], elbowR: [-0.1, 0, 0], shoulderL: [-0.15, 0, 0.45], elbowL: [-0.2, 0, 0] }),
  P(LEGS_TALL, { spine: [-0.2, -0.1, 0], shoulderR: [-2.9, -0.1, -0.3], elbowR: [-0.3, 0, 0], shoulderL: [-0.15, 0, 0.45], elbowL: [-0.2, 0, 0] }),
  { legs: true, rise: [0, 0, 0.14, 0.05], carry: 0.1 });

// Ember Spray. Flicking fan: the hand starts at the far hip and snaps open
// across the body, fingers spread, so the embers fan out from the fingertips.
const F_FLICK_FAN = T(P(GUARD, LEGS_CAT, { spine: [0.05, -0.2, 0] }),
  P(LEGS_CAT, { spine: [0.15, -0.55, 0.1], neck: [0, 0.4, 0], shoulderR: [-0.6, -1.0, 0.1], elbowR: [-2.0, 0, 0], shoulderL: [-1.2, 0.2, 0.3], elbowL: [-1.6, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.12, 0.45, -0.05], neck: [0, -0.35, 0], shoulderR: [-1.45, 0.55, -0.7], elbowR: [-0.08, 0, 0], shoulderL: [0.3, 0, 0.35], elbowL: [-2.0, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.1, 0.55, -0.05], shoulderR: [-1.3, 0.8, -0.85], elbowR: [-0.2, 0, 0], shoulderL: [0.3, 0, 0.35], elbowL: [-2.0, 0, 0] }),
  { legs: true, carry: 0.2 });
// Twin sparks: both hands drop to the hips, then push out together and burst
// open, a sunk horse stance taking the kick of it.
const F_TWIN_SPARK = T(P(GUARD, LEGS_BACK),
  P(LEGS_HORSE, ARMS_CHAMBER, { spine: [0.2, 0.15, 0], neck: [-0.1, 0, 0] }),
  P(LEGS_BOW, { spine: [0.3, -0.2, 0], neck: [-0.15, 0.1, 0], shoulderL: [-1.45, 0.35, 0.45], elbowL: [-0.05, 0, 0], shoulderR: [-1.5, -0.3, -0.45], elbowR: [-0.05, 0, 0] }),
  P(LEGS_BOW, { spine: [0.28, -0.25, 0], shoulderL: [-1.35, 0.5, 0.6], elbowL: [-0.2, 0, 0], shoulderR: [-1.4, -0.45, -0.6], elbowR: [-0.2, 0, 0] }),
  { legs: true });

// Stone Fist. Drilling punch: a stomp into horse, the fist screws out from
// the hip as the rear foot slams, the other hand guards the chest.
const E_DRILL = T(P(GUARD, LEGS_BACK, { spine: [0.05, 0.25, 0] }),
  P(LEGS_STOMP_R, { hips: [0.08, 0.35, 0], spine: [0.15, 0.55, 0], neck: [0, -0.4, 0], shoulderR: [0.5, 0, -0.25], elbowR: [-2.2, 0, 0], shoulderL: [-1.3, 0.5, 0.2], elbowL: [-1.7, 0, 0] }),
  P(LEGS_HORSE, { hips: [0.05, -0.3, 0], spine: [0.2, -0.6, 0], neck: [-0.05, 0.4, 0], shoulderR: [-1.58, -0.05, -0.05], elbowR: [-0.02, 0, 0], shoulderL: [-0.9, 0.7, 0.1], elbowL: [-2.0, 0, 0] }),
  P(LEGS_HORSE, { spine: [0.22, -0.65, 0], shoulderR: [-1.52, -0.1, -0.05], elbowR: [-0.15, 0, 0], shoulderL: [-0.9, 0.7, 0.1], elbowL: [-2.0, 0, 0] }),
  { legs: true, carry: 0.12 });
// Bridge arm: the forearm swings up from the knee like a hinged gate, rock
// riding the outside of the arm, and the whole body rises behind it.
const E_BRIDGE = T(P(GUARD, LEGS_HORSE),
  P(LEGS_SINK, { spine: [0.5, 0.4, 0.1], neck: [-0.3, -0.2, 0], shoulderR: [0.1, 0.2, -0.35], elbowR: [-0.6, 0, 0], shoulderL: [-1.0, 0.3, 0.3], elbowL: [-1.9, 0, 0] }),
  P(LEGS_BOW, { spine: [0.05, -0.45, 0], neck: [-0.2, 0.3, 0], shoulderR: [-1.9, -0.15, -0.25], elbowR: [-1.35, 0, 0], shoulderL: [0.25, 0, 0.4], elbowL: [-2.0, 0, 0] }),
  P(LEGS_BOW, { spine: [0.0, -0.5, 0], shoulderR: [-2.1, -0.2, -0.25], elbowR: [-1.2, 0, 0], shoulderL: [0.25, 0, 0.4], elbowL: [-2.0, 0, 0] }),
  { legs: true, rise: [0, 0, 0.06, 0.02] });

// Gravel Spray. Ground scoop: drop low, the palm drags through the dirt and
// flings the gravel up and forward in one sweep.
const E_SCOOP = T(P(GUARD, LEGS_BACK),
  P(LEGS_DROP, { spine: [0.75, 0.3, 0.1], neck: [-0.45, -0.2, 0], shoulderR: [-0.3, 0.2, -0.2], elbowR: [-0.15, 0, 0], shoulderL: [-0.8, 0.3, 0.4], elbowL: [-1.3, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.1, -0.4, 0], neck: [-0.1, 0.3, 0], shoulderR: [-1.95, -0.15, -0.2], elbowR: [-0.1, 0, 0], shoulderL: [0.3, 0, 0.45], elbowL: [-1.8, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.0, -0.45, 0], shoulderR: [-2.2, -0.2, -0.2], elbowR: [-0.3, 0, 0], shoulderL: [0.3, 0, 0.45], elbowL: [-1.8, 0, 0] }),
  { legs: true, carry: 0.25 });
// Side fling: a low sidearm whip, the gravel thrown flat from knee height.
const E_SIDE_FLING = T(P(GUARD, LEGS_HORSE, { spine: [0.1, 0.4, 0] }),
  P(LEGS_SINK, { hips: [0, 0.4, 0], spine: [0.55, 0.8, 0.2], neck: [-0.2, -0.6, 0], shoulderR: [-0.2, 0.9, -1.2], elbowR: [-0.5, 0, 0], shoulderL: [-1.1, 0.3, 0.3], elbowL: [-1.5, 0, 0] }),
  P(LEGS_BOW, { hips: [0, -0.35, 0], spine: [0.35, -0.75, -0.1], neck: [-0.1, 0.55, 0], shoulderR: [-1.15, -0.6, -0.9], elbowR: [-0.1, 0, 0], shoulderL: [0.3, 0, 0.5], elbowL: [-1.9, 0, 0] }),
  P(LEGS_BOW, { hips: [0, -0.4, 0], spine: [0.3, -0.9, -0.1], shoulderR: [-1.0, -0.9, -0.6], elbowR: [-0.35, 0, 0], shoulderL: [0.3, 0, 0.5], elbowL: [-1.9, 0, 0] }),
  { legs: true, carry: 0.2 });

// Cyclone Sweep. Circle-walk palm: step round on toed-in feet, the palm
// held flat and level, then the waist unwinds and the palm cuts the circle.
const A_CIRCLE_PALM = T(P(GUARD, LEGS_TOE_IN, { hips: [0, 0.3, 0], spine: [0, 0.3, 0] }),
  P(LEGS_TOE_IN, { hips: [0, 0.65, 0], spine: [-0.05, 0.9, 0.05], neck: [0, -0.7, 0], shoulderR: [-1.5, 1.2, -0.5], elbowR: [-0.35, 0, 0], shoulderL: [-1.4, -0.3, 0.4], elbowL: [-0.9, 0, 0] }),
  P(LEGS_BOW, { hips: [0, -0.5, 0], spine: [0, -0.85, 0], neck: [0, 0.65, 0], shoulderR: [-1.5, -0.7, -0.2], elbowR: [-0.1, 0, 0], shoulderL: [-0.5, 0, 1.0], elbowL: [-0.4, 0, 0] }),
  P(LEGS_BOW, { hips: [0, -0.6, 0], spine: [0, -1.0, 0], shoulderR: [-1.45, -1.0, -0.1], elbowR: [-0.25, 0, 0], shoulderL: [-0.5, 0, 1.1], elbowL: [-0.4, 0, 0] }),
  { legs: true, carry: 0.3 });
// Windmill: both arms wheel in a big vertical circle and the rear one drops
// through the target as the body turns a half step.
const A_WINDMILL = T(P(GUARD, LEGS_BACK),
  P(LEGS_CAT, ARMS_OVERHEAD, { spine: [-0.2, 0.55, 0.15], neck: [0.1, -0.4, 0], shoulderR: [-3.0, 0.5, -0.6], shoulderL: [-0.4, 0, 0.9] }),
  P(LEGS_FRONT, { spine: [0.35, -0.55, -0.05], neck: [-0.2, 0.4, 0], shoulderR: [-1.2, -0.25, -0.15], elbowR: [-0.05, 0, 0], shoulderL: [-2.6, 0, 0.6], elbowL: [-0.3, 0, 0] }),
  P(LEGS_FRONT, { spine: [0.4, -0.6, 0], shoulderR: [-0.85, -0.35, -0.15], elbowR: [-0.15, 0, 0], shoulderL: [-2.8, 0, 0.5], elbowL: [-0.3, 0, 0] }),
  { legs: true, carry: 0.28 });

/**
 * A full five-press string: right hand, the element's front kick, left hand
 * (the rear form mirrored), the element's spinning technique off the left,
 * then the finisher. Mirrors comboize in data/elements.ts press for press.
 */
type Kicks = [MoveTrack, MoveTrack, MoveTrack];
const FIRE_KICKS: Kicks = [F_SPRING_KICK, F_WHIRL_HEEL, F_FLYING];
const WATER_KICKS: Kicks = [W_CRESCENT, W_LOW_SWEEP, W_TIDAL_PUSH];
const EARTH_KICKS: Kicks = [E_STAMP_KICK, E_BACKFIST, E_SPLITTER];
const AIR_KICKS: Kicks = [A_HOOK_KICK, A_TORNADO, A_SCISSOR];
const string5 = (lead: MoveTrack, rear: MoveTrack, [kick, spin, finisher]: Kicks): MoveTrack[] => [
  { ...lead, side: 'fixed' }, { ...kick, side: 'fixed' }, { ...mirrorTrack(rear), side: 'fixed' },
  { ...mirrorTrack(spin), side: 'fixed' }, { ...finisher, side: 'fixed' },
];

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

/* Basic attacks and setups: the bespoke forms above replace the shared ones. */
Object.assign(MOVE_ANIM, {
  // Fire: left click strings.
  fire_bolt: string5(F_REVERSE, F_CHOP, FIRE_KICKS),
  fire_lance: string5(F_SPEAR, F_RISING_SPEAR, FIRE_KICKS),
  hook_flare: string5(F_SWING, F_UPPERCUT, FIRE_KICKS),
  ember_spray: string5(F_FLICK_FAN, F_TWIN_SPARK, FIRE_KICKS),
  stone_fist: string5(E_DRILL, E_BRIDGE, EARTH_KICKS),
  pebble_spray: string5(E_SCOOP, E_SIDE_FLING, EARTH_KICKS),
  cyclone_sweep: string5(A_CIRCLE_PALM, A_WINDMILL, AIR_KICKS),
  // Fire: right click.
  cinder_fall: F_SUN_LOB,
  comet_kick: F_COMET,
  flame_jet: F_DRAGON_MOUTH,
  lava_mortar: F_VOLCANO,
  searing_brand: F_BRAND,
  // Water.
  tide_bolt: string5(PUSH_PULL, W_WARD_OFF, WATER_KICKS),
  water_whip: string5(W_LASH, W_SWEEP_LASH, WATER_KICKS),
  ice_needles: string5(W_SCATTER, W_NEEDLE, WATER_KICKS),
  eel_shot: string5(W_SNAKE, W_COIL_UP, WATER_KICKS),
  ice_shard: W_DRAW_FLING,
  hail_burst: W_SNOW_FLOWER,
  riptide: W_UNDERCURRENT,
  puddle_bomb: W_BUCKET,
  frost_line: W_FROST_LINE,
  // Earth.
  stone_disc: string5(HORSE_PUNCH, E_TIGER, EARTH_KICKS),
  rock_throw: string5(E_STAMP_LAUNCH, E_HURL, EARTH_KICKS),
  skipping_stones: string5(E_SKIM, E_HAMMER, EARTH_KICKS),
  disc_barrage: E_TWIN_FISTS,
  earth_wall: E_RAISE,
  boulder_bowl: E_ROLL_PUSH,
  catapult: E_HEAVE,
  stone_shackle: E_SHACKLE,
  // Air.
  air_blast: string5(PALM_SWEEP, A_THREAD, AIR_KICKS),
  wind_darts: string5(A_SWORD, A_SPIN_DART, AIR_KICKS),
  hook_gust: string5(A_CRESCENT_PALM, A_RISING_PALM, AIR_KICKS),
  tempest: A_STORM,
  air_shield: A_WHEEL,
  twin_gust: A_TWIN,
  dust_devil: A_CYCLONE,
  sky_hook: A_SKY_HOOK,
});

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
  // Strings authored press for press above are already complete.
  if (!entry || (Array.isArray(entry) && entry.length === 5)) continue;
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
