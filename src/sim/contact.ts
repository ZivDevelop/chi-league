import type { Fighter } from './types';
import { inCone } from './combat';
import type { Vec2 } from './vec';

export function segmentDistance(a: Vec2, b: Vec2, point: Vec2): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(point.x - a.x - dx * t, point.z - a.z - dz * t);
}

/** Relative swept motion catches bodies crossing between simulation samples. */
export function sweptContact(a: Fighter, b: Fighter, reach: number): boolean {
  return segmentDistance(
    { x: a.previousPos.x - b.previousPos.x, z: a.previousPos.z - b.previousPos.z },
    { x: a.pos.x - b.pos.x, z: a.pos.z - b.pos.z }, { x: 0, z: 0 },
  ) <= reach;
}

/** Sample a translating cone at intervals smaller than the target hurtbox. */
export function sweptCone(a: Fighter, b: Fighter, range: number, angle: number): boolean {
  const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
  const px = b.previousPos.x - a.previousPos.x, pz = b.previousPos.z - a.previousPos.z;
  const samples = Math.max(1, Math.ceil(Math.hypot(dx - px, dz - pz) / Math.max(0.1, b.radius * 0.5)));
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    if (inCone({ x: 0, z: 0 }, a.yaw, { x: px + (dx - px) * t, z: pz + (dz - pz) * t }, b.radius, range, angle)) return true;
  }
  return false;
}
