/**
 * Ground-plane 2D math. The whole simulation lives on the XZ plane; Y is a
 * render-only concern (bob, hover, VFX height), never a gameplay one.
 */

export interface Vec2 {
  x: number;
  z: number;
}

export const vec = (x = 0, z = 0): Vec2 => ({ x, z });

export const copy = (v: Vec2): Vec2 => ({ x: v.x, z: v.z });

export const set = (out: Vec2, x: number, z: number): Vec2 => {
  out.x = x;
  out.z = z;
  return out;
};

export const lengthOf = (v: Vec2): number => Math.hypot(v.x, v.z);

export const distance = (a: Vec2, b: Vec2): number => Math.hypot(b.x - a.x, b.z - a.z);

/** Squared distance — use in hot collision loops to skip the sqrt. */
export const distanceSq = (a: Vec2, b: Vec2): number => {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  return dx * dx + dz * dz;
};

export const normalize = (v: Vec2): Vec2 => {
  const len = Math.hypot(v.x, v.z);
  if (len < 1e-6) return { x: 0, z: 0 };
  return { x: v.x / len, z: v.z / len };
};

export const scale = (v: Vec2, s: number): Vec2 => ({ x: v.x * s, z: v.z * s });

export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, z: a.z + b.z });

export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, z: a.z - b.z });

export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.z * b.z;

/**
 * Yaw convention, used identically by sim, camera and input:
 * 0 faces -Z, and yaw increases turning to the right (toward +X).
 */
export const yawToDir = (yaw: number): Vec2 => ({ x: Math.sin(yaw), z: -Math.cos(yaw) });

export const dirToYaw = (v: Vec2): number => Math.atan2(v.x, -v.z);

/** Shortest signed angle from `a` to `b`, in (-PI, PI]. */
export const angleDelta = (a: number, b: number): number => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Move `current` toward `target` by at most `maxDelta`. */
export const moveToward = (current: number, target: number, maxDelta: number): number => {
  const d = target - current;
  if (Math.abs(d) <= maxDelta) return target;
  return current + Math.sign(d) * maxDelta;
};
