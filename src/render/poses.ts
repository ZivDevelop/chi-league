/**
 * THE POSE LIBRARY.
 *
 * Every attack in the game used to animate identically: one generic coiled
 * wind-up into one generic straight punch, whether you were lobbing a boulder,
 * cracking a water whip or raising a wall. The body was saying nothing about
 * what was being cast, which is a large part of why the attacks read as cheap.
 *
 * A pose is a set of joint rotations, in radians, on the 11-joint rig (see
 * ./rig). Authored flexion convention, converted by rigRotation before use:
 *   - shoulder X: negative raises the arm FORWARD, past -1.57 is overhead
 *   - elbow    X: negative bends the arm
 *   - spine    X: positive leans forward; Y twists; Z side-bends
 *   - hip      X: positive lifts the knee forward
 *   - knee     X: negative bends the leg
 *
 * Poses come in pairs, `cast` (the anticipation) and `strike` (contact).
 * The timeline reaches strike at release, then returns to guard in recovery. Authoring the pair is what makes an
 * ability legible BEFORE it lands, which is a balance property and not just a
 * cosmetic one: the wind-up you see is the wind-up you get to punish.
 */

export type JointName =
  | 'hips'
  | 'spine'
  | 'neck'
  | 'shoulderL'
  | 'shoulderR'
  | 'elbowL'
  | 'elbowR'
  | 'hipL'
  | 'hipR'
  | 'kneeL'
  | 'kneeR';

export type Euler3 = [number, number, number];
export type Pose = Partial<Record<JointName, Euler3>>;

export const JOINTS: JointName[] = [
  'hips',
  'spine',
  'neck',
  'shoulderL',
  'shoulderR',
  'elbowL',
  'elbowR',
  'hipL',
  'hipR',
  'kneeL',
  'kneeR',
];

/** Convert authored upper-body flexion to the rig's forward (-Z) axis. */
export const rigRotation = (joint: JointName, rotation: Euler3): Euler3 => {
  const upper = joint === 'spine' || joint === 'neck' || joint === 'hips' || joint.startsWith('shoulder') || joint.startsWith('elbow');
  return [upper ? -rotation[0] : rotation[0], rotation[1], rotation[2]];
};

export const mirrorPose = (pose: Pose): Pose => {
  const out: Pose = {};
  for (const joint of JOINTS) {
    const other = (joint.endsWith('L') ? joint.slice(0,-1)+'R' : joint.endsWith('R') ? joint.slice(0,-1)+'L' : joint) as JointName;
    const v = pose[other] ?? [0,0,0];
    out[joint] = [v[0],-v[1],-v[2]];
  }
  return out;
};

export const lerpPose = (a: Pose, b: Pose, t: number): Pose => {
  const out: Pose = {};
  for (const joint of JOINTS) {
    const from = a[joint] ?? [0, 0, 0];
    const to = b[joint] ?? [0, 0, 0];
    out[joint] = [
      from[0] + (to[0] - from[0]) * t,
      from[1] + (to[1] - from[1]) * t,
      from[2] + (to[2] - from[2]) * t,
    ];
  }
  return out;
};

/* ================================================================== */
/* Locomotion and reaction — shared by every element.                  */
/* ================================================================== */

/**
 * The neutral fighting stance every other pose is measured against: weight
 * back, knees soft, hands up. A character at rest should already look ready.
 */
export const GUARD: Pose = {
  spine: [0.12, 0.24, 0],
  neck: [-0.08, -0.2, 0],
  shoulderL: [-0.85, 0.12, 0.15],
  elbowL: [-1.65, 0, 0],
  shoulderR: [-0.65, -0.18, -0.18],
  elbowR: [-1.95, 0, 0],
  hipL: [0.28, 0, 0.13],
  kneeL: [-0.5, 0, 0],
  hipR: [-0.2, 0, -0.14],
  kneeR: [-0.32, 0, 0],
};

/** Both hands forward, braced — the flame-jet stance. */
export const CHANNEL: Pose = {
  spine: [0.16, 0.05, 0],
  shoulderL: [-1.46, 0.16, 0.2],
  elbowL: [-0.22, 0, 0],
  shoulderR: [-1.5, -0.16, -0.2],
  elbowR: [-0.18, 0, 0],
  hipL: [0.3, 0, 0.12],
  kneeL: [-0.5, 0, 0],
  hipR: [-0.34, 0, -0.12],
  kneeR: [-0.34, 0, 0],
};

/** Committed forward lunge, arms swept back. */
export const LUNGE: Pose = {
  spine: [0.44, 0.1, 0],
  neck: [-0.3, 0, 0],
  shoulderL: [0.85, 0, 0.55],
  elbowL: [-0.55, 0, 0],
  shoulderR: [0.95, 0, -0.5],
  elbowR: [-0.5, 0, 0],
  hipL: [0.62, 0, 0.08],
  kneeL: [-0.5, 0, 0],
  hipR: [-0.68, 0, -0.08],
  kneeR: [-0.95, 0, 0],
};

/** Knees tucked, arms out for balance. */
export const AIR_RISE: Pose = {
  spine: [0.12, 0.06, 0],
  shoulderL: [-0.95, 0, 0.75],
  elbowL: [-0.85, 0, 0],
  shoulderR: [-1.0, 0, -0.7],
  elbowR: [-0.8, 0, 0],
  hipL: [-0.6, 0, 0.12],
  kneeL: [-1.15, 0, 0],
  hipR: [-0.4, 0, -0.12],
  kneeR: [-0.95, 0, 0],
};

/** Legs reaching for the ground on the way down. */
export const AIR_FALL: Pose = {
  spine: [-0.06, 0.06, 0],
  shoulderL: [-1.5, 0, 0.5],
  elbowL: [-0.5, 0, 0],
  shoulderR: [-1.55, 0, -0.5],
  elbowR: [-0.45, 0, 0],
  hipL: [0.2, 0, 0.1],
  kneeL: [-0.3, 0, 0],
  hipR: [0.05, 0, -0.1],
  kneeR: [-0.22, 0, 0],
};

export const STAGGER: Pose = {
  spine: [-0.42, -0.2, 0],
  neck: [-0.45, 0, 0],
  shoulderL: [-0.25, 0, 1.25],
  elbowL: [-0.7, 0, 0],
  shoulderR: [-0.2, 0, -1.3],
  elbowR: [-0.6, 0, 0],
  hipL: [0.28, 0, 0.16],
  kneeL: [-0.6, 0, 0],
  hipR: [-0.18, 0, -0.16],
  kneeR: [-0.45, 0, 0],
};

export const CROUCH: Pose = {
  spine: [0.3, 0.12, 0],
  hipL: [0.55, 0, 0.16],
  kneeL: [-1.0, 0, 0],
  hipR: [0.42, 0, -0.16],
  kneeR: [-0.9, 0, 0],
};

/* ================================================================== */
/* The attack vocabulary.                                              */
/* ================================================================== */

/** Coiled back over the rear hand — the default wind-up for a thrown shot. */
export const COIL: Pose = {
  spine: [0.02, 0.62, 0],
  neck: [0, -0.42, 0],
  shoulderL: [-0.95, 0.3, 0.42],
  elbowL: [-1.5, 0, 0],
  shoulderR: [-0.28, 0.75, -0.55],
  elbowR: [-2.15, 0, 0],
  hipL: [0.14, 0, 0.06],
  kneeL: [-0.3, 0, 0],
  hipR: [-0.1, 0, -0.06],
  kneeR: [-0.24, 0, 0],
};

/** The straight punch that follows COIL. */
export const PUNCH: Pose = {
  spine: [0.1, -0.42, 0],
  neck: [0, 0.28, 0],
  shoulderL: [-0.5, 0.5, 0.34],
  elbowL: [-1.75, 0, 0],
  shoulderR: [-1.58, -0.06, -0.08],
  elbowR: [-0.1, 0, 0],
  hipL: [0.34, 0, 0.06],
  kneeL: [-0.46, 0, 0],
  hipR: [-0.24, 0, -0.06],
  kneeR: [-0.4, 0, 0],
};

/** Mirror of COIL, for the alternating hand in a chain. */
export const COIL_L: Pose = {
  spine: [0.02, -0.62, 0],
  neck: [0, 0.42, 0],
  shoulderR: [-0.95, -0.3, -0.42],
  elbowR: [-1.5, 0, 0],
  shoulderL: [-0.28, -0.75, 0.55],
  elbowL: [-2.15, 0, 0],
  hipR: [0.14, 0, -0.06],
  kneeR: [-0.3, 0, 0],
  hipL: [-0.1, 0, 0.06],
  kneeL: [-0.24, 0, 0],
};

export const PUNCH_L: Pose = {
  spine: [0.1, 0.42, 0],
  neck: [0, -0.28, 0],
  shoulderR: [-0.5, -0.5, -0.34],
  elbowR: [-1.75, 0, 0],
  shoulderL: [-1.58, 0.06, 0.08],
  elbowL: [-0.1, 0, 0],
  hipR: [0.34, 0, -0.06],
  kneeR: [-0.46, 0, 0],
  hipL: [-0.24, 0, 0.06],
  kneeL: [-0.4, 0, 0],
};

/** Both palms drawn to the hip, then driven out together. */
export const PALM_LOAD: Pose = {
  spine: [0.24, 0.34, 0],
  neck: [-0.1, -0.2, 0],
  shoulderL: [-0.15, 0.5, 0.5],
  elbowL: [-2.4, 0, 0],
  shoulderR: [-0.1, 0.4, -0.5],
  elbowR: [-2.5, 0, 0],
  hipL: [0.4, 0, 0.14],
  kneeL: [-0.7, 0, 0],
  hipR: [-0.2, 0, -0.14],
  kneeR: [-0.35, 0, 0],
};

export const PALM_THRUST: Pose = {
  spine: [0.2, -0.15, 0],
  neck: [0.06, 0.1, 0],
  shoulderL: [-1.62, 0.14, 0.16],
  elbowL: [-0.06, 0, 0],
  shoulderR: [-1.66, -0.14, -0.16],
  elbowR: [-0.04, 0, 0],
  hipL: [0.46, 0, 0.1],
  kneeL: [-0.6, 0, 0],
  hipR: [-0.34, 0, -0.1],
  kneeR: [-0.52, 0, 0],
};

/** Two-handed load overhead, for a mortar. */
export const LOB_LOAD: Pose = {
  spine: [-0.3, 0.3, 0],
  neck: [-0.34, 0, 0],
  shoulderL: [-2.5, 0.36, 0.34],
  elbowL: [-1.2, 0, 0],
  shoulderR: [-2.6, -0.2, -0.3],
  elbowR: [-1.3, 0, 0],
  hipL: [0.3, 0, 0.14],
  kneeL: [-0.72, 0, 0],
  hipR: [0.14, 0, -0.14],
  kneeR: [-0.6, 0, 0],
};

/** The heave that follows — whole body uncoiling upward and forward. */
export const LOB_THROW: Pose = {
  spine: [0.36, -0.22, 0],
  neck: [0.16, 0.12, 0],
  shoulderL: [-1.15, 0.3, 0.3],
  elbowL: [-0.3, 0, 0],
  shoulderR: [-1.05, -0.2, -0.26],
  elbowR: [-0.22, 0, 0],
  hipL: [0.5, 0, 0.12],
  kneeL: [-0.5, 0, 0],
  hipR: [-0.42, 0, -0.12],
  kneeR: [-0.72, 0, 0],
};

/** Wound fully round for a haymaker — hips and shoulders loaded together. */
export const HAYMAKER_LOAD: Pose = {
  spine: [-0.12, 1.0, 0],
  neck: [0, -0.7, 0],
  shoulderR: [0.5, 0.9, -0.6],
  elbowR: [-1.9, 0, 0],
  shoulderL: [-1.2, 0.5, 0.5],
  elbowL: [-1.6, 0, 0],
  hipL: [0.3, 0, 0.1],
  kneeL: [-0.55, 0, 0],
  hipR: [-0.2, 0, -0.1],
  kneeR: [-0.4, 0, 0],
};

export const HAYMAKER_SWING: Pose = {
  spine: [0.2, -0.85, 0],
  neck: [0.05, 0.6, 0],
  shoulderR: [-1.5, -0.55, -0.3],
  elbowR: [-0.35, 0, 0],
  shoulderL: [-0.3, 0.2, 0.9],
  elbowL: [-1.2, 0, 0],
  hipL: [0.55, 0, 0.1],
  kneeL: [-0.62, 0, 0],
  hipR: [-0.45, 0, -0.1],
  kneeR: [-0.85, 0, 0],
};

/** Whip: arm drawn high and across, ready to crack down and around. */
export const WHIP_LOAD: Pose = {
  spine: [-0.14, 0.7, -0.1],
  neck: [-0.16, -0.4, 0],
  shoulderR: [-2.2, 0.55, -0.4],
  elbowR: [-1.5, 0, 0],
  shoulderL: [-0.5, 0.3, 0.8],
  elbowL: [-1.0, 0, 0],
  hipL: [0.24, 0, 0.1],
  kneeL: [-0.44, 0, 0],
  hipR: [-0.1, 0, -0.1],
  kneeR: [-0.3, 0, 0],
};

/** The crack: arm snapped fully out and swept across the body. */
export const WHIP_CRACK: Pose = {
  spine: [0.16, -0.75, 0.08],
  neck: [0, 0.5, 0],
  shoulderR: [-1.5, -0.75, -0.15],
  elbowR: [-0.05, 0, 0],
  shoulderL: [-0.7, -0.1, 0.75],
  elbowL: [-1.35, 0, 0],
  hipL: [0.42, 0, 0.1],
  kneeL: [-0.5, 0, 0],
  hipR: [-0.3, 0, -0.1],
  kneeR: [-0.55, 0, 0],
};

/** Wound up for a spin, weight on the back foot. */
export const SPIN_LOAD: Pose = {
  spine: [0.1, 1.1, 0],
  neck: [0, -0.8, 0],
  shoulderL: [-1.3, 0.7, 0.5],
  elbowL: [-1.1, 0, 0],
  shoulderR: [-0.6, 0.9, -0.7],
  elbowR: [-1.4, 0, 0],
  hipL: [0.34, 0, 0.16],
  kneeL: [-0.8, 0, 0],
  hipR: [-0.24, 0, -0.16],
  kneeR: [-0.5, 0, 0],
};

/** The sweep: leg out, body turned through, arms trailing the rotation. */
export const SPIN_KICK: Pose = {
  spine: [0.05, -1.15, 0.2],
  neck: [0, 0.85, 0],
  shoulderL: [-1.35, -0.6, 0.9],
  elbowL: [-0.5, 0, 0],
  shoulderR: [-1.2, -0.9, -0.8],
  elbowR: [-0.6, 0, 0],
  hipL: [0.2, 0, 0.5],
  kneeL: [-0.2, 0, 0],
  hipR: [-0.15, 0, -1.15],
  kneeR: [-0.15, 0, 0],
};

/** Fists raised overhead together. */
export const OVERHEAD_LOAD: Pose = {
  spine: [-0.34, 0, 0],
  neck: [-0.4, 0, 0],
  shoulderL: [-2.75, 0.2, 0.3],
  elbowL: [-0.5, 0, 0],
  shoulderR: [-2.8, -0.2, -0.3],
  elbowR: [-0.45, 0, 0],
  hipL: [0.16, 0, 0.12],
  kneeL: [-0.4, 0, 0],
  hipR: [0.1, 0, -0.12],
  kneeR: [-0.34, 0, 0],
};

/** Driven into the deck: deep squat, fists at the floor. */
export const OVERHEAD_SLAM: Pose = {
  spine: [0.75, 0, 0],
  neck: [0.3, 0, 0],
  shoulderL: [-0.3, 0.2, 0.24],
  elbowL: [-0.3, 0, 0],
  shoulderR: [-0.28, -0.2, -0.24],
  elbowR: [-0.28, 0, 0],
  hipL: [0.95, 0, 0.2],
  kneeL: [-1.5, 0, 0],
  hipR: [0.85, 0, -0.2],
  kneeR: [-1.4, 0, 0],
};

/** Hands low and flat, about to lift the ground. */
export const WALL_LOAD: Pose = {
  spine: [0.5, 0.1, 0],
  neck: [0.16, 0, 0],
  shoulderL: [-0.5, 0.3, 0.3],
  elbowL: [-0.9, 0, 0],
  shoulderR: [-0.48, -0.3, -0.3],
  elbowR: [-0.88, 0, 0],
  hipL: [0.7, 0, 0.18],
  kneeL: [-1.2, 0, 0],
  hipR: [0.6, 0, -0.18],
  kneeR: [-1.1, 0, 0],
};

/** Hands driven up: the slab comes with them. */
export const WALL_RAISE: Pose = {
  spine: [-0.24, 0.05, 0],
  neck: [-0.3, 0, 0],
  shoulderL: [-2.5, 0.25, 0.28],
  elbowL: [-0.3, 0, 0],
  shoulderR: [-2.48, -0.25, -0.28],
  elbowR: [-0.28, 0, 0],
  hipL: [0.2, 0, 0.14],
  kneeL: [-0.42, 0, 0],
  hipR: [0.12, 0, -0.14],
  kneeR: [-0.36, 0, 0],
};

/** Reaching out to seize something at range. */
export const GRASP_REACH: Pose = {
  spine: [0.2, 0.2, 0],
  neck: [0.05, -0.1, 0],
  shoulderL: [-1.7, 0.3, 0.2],
  elbowL: [-0.5, 0, 0],
  shoulderR: [-1.75, -0.3, -0.2],
  elbowR: [-0.45, 0, 0],
  hipL: [0.34, 0, 0.12],
  kneeL: [-0.55, 0, 0],
  hipR: [-0.16, 0, -0.12],
  kneeR: [-0.4, 0, 0],
};

/** Fists clenched and hauled back to the chest — the pull. */
export const GRASP_PULL: Pose = {
  spine: [-0.2, 0.15, 0],
  neck: [-0.16, 0, 0],
  shoulderL: [-0.55, 0.6, 0.55],
  elbowL: [-2.5, 0, 0],
  shoulderR: [-0.5, -0.6, -0.55],
  elbowR: [-2.55, 0, 0],
  hipL: [0.4, 0, 0.16],
  kneeL: [-0.8, 0, 0],
  hipR: [0.2, 0, -0.16],
  kneeR: [-0.65, 0, 0],
};

/** Arms crossed over the chest before a burst outward. */
export const BURST_LOAD: Pose = {
  spine: [0.3, 0, 0],
  neck: [0.1, 0, 0],
  shoulderL: [-1.45, -0.5, 0.1],
  elbowL: [-2.3, 0, 0],
  shoulderR: [-1.45, 0.5, -0.1],
  elbowR: [-2.3, 0, 0],
  hipL: [0.5, 0, 0.18],
  kneeL: [-0.95, 0, 0],
  hipR: [0.42, 0, -0.18],
  kneeR: [-0.85, 0, 0],
};

/** Thrown wide open — the detonation. */
export const BURST_OPEN: Pose = {
  spine: [-0.34, 0, 0],
  neck: [-0.42, 0, 0],
  shoulderL: [-1.2, 0.2, 1.35],
  elbowL: [-0.12, 0, 0],
  shoulderR: [-1.2, -0.2, -1.35],
  elbowR: [-0.12, 0, 0],
  hipL: [0.1, 0, 0.3],
  kneeL: [-0.2, 0, 0],
  hipR: [0.05, 0, -0.3],
  kneeR: [-0.16, 0, 0],
};

/** Meditative, palms in, for a self-heal. */
export const MEDITATE: Pose = {
  spine: [-0.08, 0, 0],
  neck: [0.2, 0, 0],
  shoulderL: [-1.35, -0.35, 0.2],
  elbowL: [-2.1, 0, 0],
  shoulderR: [-1.35, 0.35, -0.2],
  elbowR: [-2.1, 0, 0],
  hipL: [0.35, 0, 0.2],
  kneeL: [-0.7, 0, 0],
  hipR: [0.3, 0, -0.2],
  kneeR: [-0.62, 0, 0],
};

/** Deep breath in, chest open, before a breath weapon. */
export const BREATH_LOAD: Pose = {
  spine: [-0.4, 0, 0],
  neck: [-0.55, 0, 0],
  shoulderL: [-0.4, 0.3, 0.85],
  elbowL: [-1.5, 0, 0],
  shoulderR: [-0.38, -0.3, -0.85],
  elbowR: [-1.5, 0, 0],
  hipL: [0.2, 0, 0.14],
  kneeL: [-0.44, 0, 0],
  hipR: [0.06, 0, -0.14],
  kneeR: [-0.36, 0, 0],
};

/** Folded forward, pouring it out. */
export const BREATH_OUT: Pose = {
  spine: [0.45, 0, 0],
  neck: [0.3, 0, 0],
  shoulderL: [-1.1, 0.4, 0.5],
  elbowL: [-1.9, 0, 0],
  shoulderR: [-1.08, -0.4, -0.5],
  elbowR: [-1.9, 0, 0],
  hipL: [0.55, 0, 0.16],
  kneeL: [-0.85, 0, 0],
  hipR: [-0.2, 0, -0.16],
  kneeR: [-0.5, 0, 0],
};

/** Two fingers raised to the sky — the lightning wind-up. */
export const SKY_POINT: Pose = {
  spine: [-0.35, 0.25, 0],
  neck: [-0.7, -0.15, 0],
  shoulderL: [-1.1, 0.55, 0.6],
  elbowL: [-1.7, 0, 0],
  shoulderR: [-3.0, -0.15, -0.2],
  elbowR: [-0.15, 0, 0],
  hipL: [0.2, 0, 0.12],
  kneeL: [-0.45, 0, 0],
  hipR: [0.02, 0, -0.12],
  kneeR: [-0.34, 0, 0],
};

/** Two fingers driven out at the target — the release. */
export const SKY_STRIKE: Pose = {
  spine: [0.3, -0.5, 0],
  neck: [0.1, 0.35, 0],
  shoulderL: [-0.45, 0.55, 0.4],
  elbowL: [-1.8, 0, 0],
  shoulderR: [-1.62, -0.1, -0.06],
  elbowR: [-0.02, 0, 0],
  hipL: [0.5, 0, 0.08],
  kneeL: [-0.6, 0, 0],
  hipR: [-0.4, 0, -0.08],
  kneeR: [-0.7, 0, 0],
};

/**
 * A short flick from the wrist — a shot that is thrown, not punched. Keeps
 * Tide's shard from animating exactly like Ember's jab.
 */
export const FLICK_LOAD: Pose = {
  spine: [-0.05, 0.45, 0],
  neck: [-0.1, -0.3, 0],
  shoulderR: [-1.85, 0.45, -0.3],
  elbowR: [-2.3, 0, 0],
  shoulderL: [-0.75, 0.25, 0.45],
  elbowL: [-1.2, 0, 0],
  hipL: [0.16, 0, 0.08],
  kneeL: [-0.32, 0, 0],
  hipR: [-0.06, 0, -0.08],
  kneeR: [-0.26, 0, 0],
};

export const FLICK_THROW: Pose = {
  spine: [0.2, -0.35, 0],
  neck: [0.05, 0.25, 0],
  shoulderR: [-1.5, -0.2, -0.12],
  elbowR: [-0.12, 0, 0],
  shoulderL: [-0.9, 0.15, 0.5],
  elbowL: [-1.5, 0, 0],
  hipL: [0.4, 0, 0.08],
  kneeL: [-0.5, 0, 0],
  hipR: [-0.26, 0, -0.08],
  kneeR: [-0.44, 0, 0],
};

/**
 * A summon: both arms hauled up and wide, calling something enormous into
 * being. Reserved for ultimates, so they never animate like their basic
 * counterparts — an ultimate that looks like a normal shot is a wasted moment.
 */
export const SUMMON_LOAD: Pose = {
  spine: [-0.5, 0, 0],
  neck: [-0.75, 0, 0],
  shoulderL: [-2.9, 0.5, 0.8],
  elbowL: [-0.7, 0, 0],
  shoulderR: [-2.9, -0.5, -0.8],
  elbowR: [-0.7, 0, 0],
  hipL: [0.3, 0, 0.2],
  kneeL: [-0.7, 0, 0],
  hipR: [0.22, 0, -0.2],
  kneeR: [-0.62, 0, 0],
};

/** And driven down: whatever was summoned is now falling. */
export const SUMMON_DROP: Pose = {
  spine: [0.62, 0, 0],
  neck: [0.34, 0, 0],
  shoulderL: [-0.9, 0.3, 0.42],
  elbowL: [-0.5, 0, 0],
  shoulderR: [-0.88, -0.3, -0.42],
  elbowR: [-0.48, 0, 0],
  hipL: [0.8, 0, 0.22],
  kneeL: [-1.3, 0, 0],
  hipR: [0.7, 0, -0.22],
  kneeR: [-1.2, 0, 0],
};

/** Arms wide, chest open, holding a storm out in front of you. */
export const STORM_STANCE: Pose = {
  spine: [0.14, 0, 0],
  neck: [-0.12, 0, 0],
  shoulderL: [-1.5, 0.5, 0.95],
  elbowL: [-0.65, 0, 0],
  shoulderR: [-1.5, -0.5, -0.95],
  elbowR: [-0.65, 0, 0],
  hipL: [0.42, 0, 0.24],
  kneeL: [-0.75, 0, 0],
  hipR: [0.1, 0, -0.24],
  kneeR: [-0.55, 0, 0],
};

/** A flat overhand chop — the cut that Razor Gale makes. */
export const CHOP_LOAD: Pose = {
  spine: [-0.28, 0.55, 0],
  neck: [-0.4, -0.35, 0],
  shoulderR: [-2.75, 0.3, -0.25],
  elbowR: [-0.4, 0, 0],
  shoulderL: [-0.6, 0.4, 0.7],
  elbowL: [-1.7, 0, 0],
  hipL: [0.22, 0, 0.1],
  kneeL: [-0.42, 0, 0],
  hipR: [-0.05, 0, -0.1],
  kneeR: [-0.32, 0, 0],
};

export const CHOP_CUT: Pose = {
  spine: [0.5, -0.45, 0],
  neck: [0.3, 0.3, 0],
  shoulderR: [-0.55, -0.15, -0.1],
  elbowR: [-0.06, 0, 0],
  shoulderL: [-1.0, 0.1, 0.85],
  elbowL: [-1.1, 0, 0],
  hipL: [0.55, 0, 0.12],
  kneeL: [-0.7, 0, 0],
  hipR: [-0.35, 0, -0.12],
  kneeR: [-0.6, 0, 0],
};

/** Curled into a ball, for a rolling charge. */
export const ROLL_TUCK: Pose = {
  spine: [1.05, 0, 0],
  neck: [0.6, 0, 0],
  shoulderL: [-2.2, -0.4, 0.3],
  elbowL: [-2.6, 0, 0],
  shoulderR: [-2.2, 0.4, -0.3],
  elbowR: [-2.6, 0, 0],
  hipL: [1.5, 0, 0.2],
  kneeL: [-2.2, 0, 0],
  hipR: [1.45, 0, -0.2],
  kneeR: [-2.15, 0, 0],
};

/** Riding: knees bent, one arm forward, one trailing for balance. */
export const SURF_STANCE: Pose = {
  spine: [0.22, 0.45, -0.12],
  neck: [-0.1, -0.3, 0],
  shoulderL: [-1.75, 0.3, 0.35],
  elbowL: [-0.35, 0, 0],
  shoulderR: [-0.35, -0.2, -1.0],
  elbowR: [-0.9, 0, 0],
  hipL: [0.62, 0, 0.28],
  kneeL: [-1.05, 0, 0],
  hipR: [0.15, 0, -0.34],
  kneeR: [-0.75, 0, 0],
};

/** Braced behind a raised guard — the reflective shield. */
export const SHIELD_STANCE: Pose = {
  spine: [0.1, 0, 0],
  neck: [-0.1, 0, 0],
  shoulderL: [-1.55, -0.2, 0.55],
  elbowL: [-1.55, 0, 0],
  shoulderR: [-1.55, 0.2, -0.55],
  elbowR: [-1.55, 0, 0],
  hipL: [0.34, 0, 0.2],
  kneeL: [-0.7, 0, 0],
  hipR: [0.26, 0, -0.2],
  kneeR: [-0.6, 0, 0],
};

/* ================================================================== */
/* Per-ability mapping.                                                */
/* ================================================================== */

export interface AbilityPose {
  cast: Pose;
  strike: Pose;
}

/**
 * Which pose pair each ability animates with.
 *
 * Anything absent falls back to COIL/PUNCH, so this table can be filled in
 * incrementally without any ability ever animating to nothing.
 */
export const POSE_BY_ABILITY: Record<string, AbilityPose> = {
  /* ---- Ember ---- */
  // fire_bolt is a chain; its per-step poses are picked in fighter-view, which
  // is the only place that knows which press is in flight.
  fire_bolt: { cast: COIL, strike: PUNCH },
  fire_lance: { cast: PALM_LOAD, strike: PALM_THRUST },
  flame_jet: { cast: PALM_LOAD, strike: PALM_THRUST },
  cinder_fall: { cast: LOB_LOAD, strike: LOB_THROW },
  blaze_dash: { cast: CROUCH, strike: LUNGE },
  backdraft: { cast: BURST_LOAD, strike: BURST_OPEN },
  lightning: { cast: SKY_POINT, strike: SKY_STRIKE },
  dragon_breath: { cast: BREATH_LOAD, strike: BREATH_OUT },
  lightning_breath: { cast: SKY_POINT, strike: BREATH_OUT },

  /* ---- Tide ---- */
  water_whip: { cast: WHIP_LOAD, strike: WHIP_CRACK },
  tide_bolt: { cast: COIL, strike: PALM_THRUST },
  ice_shard: { cast: FLICK_LOAD, strike: FLICK_THROW },
  riptide: { cast: GRASP_REACH, strike: GRASP_PULL },
  healing_flow: { cast: MEDITATE, strike: MEDITATE },
  frost_nova: { cast: BURST_LOAD, strike: BURST_OPEN },
  tidal_coil: { cast: SUMMON_LOAD, strike: GRASP_PULL },
  tidal_surge: { cast: WALL_LOAD, strike: SURF_STANCE },

  /* ---- Stone ---- */
  rock_throw: { cast: LOB_LOAD, strike: LOB_THROW },
  stone_fist: { cast: HAYMAKER_LOAD, strike: HAYMAKER_SWING },
  earth_wall: { cast: WALL_LOAD, strike: WALL_RAISE },
  boulder_roll: { cast: CROUCH, strike: ROLL_TUCK },
  seismic_slam: { cast: OVERHEAD_LOAD, strike: OVERHEAD_SLAM },
  stone_grasp: { cast: GRASP_REACH, strike: GRASP_PULL },
  quake_column: { cast: SUMMON_LOAD, strike: OVERHEAD_SLAM },
  colossus_fall: { cast: SUMMON_LOAD, strike: SUMMON_DROP },

  /* ---- Gale ---- */
  air_blast: { cast: COIL_L, strike: PUNCH_L },
  cyclone_sweep: { cast: SPIN_LOAD, strike: SPIN_KICK },
  air_shield: { cast: SHIELD_STANCE, strike: SHIELD_STANCE },
  tempest: { cast: PALM_LOAD, strike: STORM_STANCE },
  air_scooter: { cast: CROUCH, strike: SPIN_LOAD },
  updraft: { cast: CROUCH, strike: BURST_OPEN },
  vacuum_vortex: { cast: SUMMON_LOAD, strike: STORM_STANCE },
  razor_gale: { cast: CHOP_LOAD, strike: CHOP_CUT },
};

/** Fallback pair, for anything not in the table above. */
export const DEFAULT_POSE: AbilityPose = { cast: COIL, strike: PUNCH };

/**
 * The alternating hands of Ember's three-press chain. The first two presses
 * mirror each other so the rhythm is visible in the body, and the third is the
 * two-handed palm blast the whole chain is paying for.
 */
export const FIRE_CHAIN_POSES: AbilityPose[] = [
  { cast: COIL, strike: PUNCH },
  { cast: COIL_L, strike: PUNCH_L },
  { cast: PALM_LOAD, strike: PALM_THRUST },
];
