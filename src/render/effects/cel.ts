/**
 * Cel/anime particle recipes built on the hard-edged atlas cells (STAR, CROSS,
 * SPEEDLINE, SLASH, DROP2, BURST, PUFF, ZAP), plus the generic windup
 * telegraph every non-ultimate ability gets while it is being cast.
 *
 * These replace the soft round sparks on hits: an anime hit is a flat cross
 * flash, a spiky burst, a few spinning star glints and a fan of speed lines —
 * all gone in a fraction of a second.
 */
import * as THREE from 'three';
import type { ElementId } from '@/data/elements';
import { BLEND, RAMP, SPRITE, type ParticleSystem } from '../particles';
import { energy } from '../energy';
import { matter, paletteOf } from '../materials';
import { scaled } from './emitters';
import { fxPool, sharedGeo } from './pool';
import type { EffectContext } from './types';

const TAU = Math.PI * 2;
const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const tmp = new THREE.Vector3();

const sphereDir = (out: THREE.Vector3): THREE.Vector3 => {
  const t = Math.random() * TAU;
  const c = Math.random() * 2 - 1;
  const s = Math.sqrt(1 - c * c);
  return out.set(s * Math.cos(t), c, s * Math.sin(t));
};

/** The instant of contact: cross flash over a spiky burst. */
export const crossFlash = (ps: ParticleSystem, x: number, y: number, z: number, size: number, core: number, mid: number, life = 0.1): void => {
  const rot = Math.random() * TAU;
  ps.emit({ x, y, z, life: life * 1.3, size: size * 1.1, endSize: size * 1.6, rotation: rot, sprite: SPRITE.BURST, ramp: RAMP.FLASH, color: mid, blend: BLEND.ADD });
  ps.emit({ x, y, z, life, size: size * 1.4, endSize: size * 0.9, rotation: rot + 0.4, sprite: SPRITE.CROSS, ramp: RAMP.FLASH, color: core, blend: BLEND.ADD });
};

/** Spinning four-point glints thrown off a hit. */
export const starBurst = (ps: ParticleSystem, x: number, y: number, z: number, count: number, speed: number, color: number, size = 0.22, life = 0.4): void => {
  const n = scaled(count);
  for (let i = 0; i < n; i++) {
    sphereDir(tmp);
    tmp.y = Math.abs(tmp.y) * 0.8 + 0.1;
    const s = speed * rand(0.35, 1);
    ps.emit({
      x, y, z, vx: tmp.x * s, vy: tmp.y * s, vz: tmp.z * s,
      life: life * rand(0.6, 1.1), size: size * rand(0.6, 1.3), endSize: size * 0.15,
      rotation: Math.random() * TAU, spin: rand(-9, 9), drag: 4.5, gravity: 1.5,
      sprite: SPRITE.STAR, ramp: RAMP.SOLID, color, blend: BLEND.ADD,
    });
  }
};

/** A fan of thin speed lines radiating from a point (or along `dir`). */
export const speedBurst = (
  ps: ParticleSystem, x: number, y: number, z: number, count: number, speed: number, color: number,
  o: { dir?: THREE.Vector3; spread?: number; size?: number; life?: number; alpha?: number } = {},
): void => {
  const n = scaled(count);
  for (let i = 0; i < n; i++) {
    if (o.dir) tmp.copy(o.dir).addScaledVector(sphereDir(new THREE.Vector3()), o.spread ?? 0.4).normalize();
    else sphereDir(tmp);
    const s = speed * rand(0.6, 1.1);
    ps.emit({
      x, y, z, vx: tmp.x * s, vy: tmp.y * s, vz: tmp.z * s,
      life: (o.life ?? 0.2) * rand(0.7, 1.2), size: o.size ?? 0.07, endSize: (o.size ?? 0.07) * 0.5,
      drag: 7, stretch: 1.2, sprite: SPRITE.SPEEDLINE, ramp: RAMP.FADE, color, alpha: o.alpha ?? 1, blend: BLEND.ADD,
    });
  }
};

/** Cel water drops: teardrops that streak along their flight and fall. */
export const celDrops = (
  ps: ParticleSystem, x: number, y: number, z: number, count: number, speed: number, color: number,
  o: { dir?: THREE.Vector3; spread?: number; size?: number; life?: number } = {},
): void => {
  const n = scaled(count);
  for (let i = 0; i < n; i++) {
    if (o.dir) tmp.copy(o.dir).addScaledVector(sphereDir(new THREE.Vector3()), o.spread ?? 0.5).normalize();
    else { sphereDir(tmp); tmp.y = Math.abs(tmp.y) * 0.9 + 0.3; tmp.normalize(); }
    const s = speed * rand(0.45, 1.1);
    const size = (o.size ?? 0.13) * rand(0.7, 1.3);
    ps.emit({
      x, y, z, vx: tmp.x * s, vy: tmp.y * s, vz: tmp.z * s,
      life: (o.life ?? 0.75) * rand(0.7, 1.1), size, endSize: size * 0.7,
      gravity: 13, drag: 0.8, floor: 0.04, stretch: 0.25,
      sprite: SPRITE.DROP2, ramp: RAMP.SOLID, color, blend: BLEND.ALPHA,
    });
  }
};

/** Flat cartoon cloud puffs (dust, steam, wind-kicked grit). */
export const celPuffs = (
  ps: ParticleSystem, x: number, y: number, z: number, count: number, radius: number, color: number,
  o: { size?: number; life?: number; speed?: number; rise?: number; alpha?: number } = {},
): void => {
  const n = scaled(count);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const r = Math.sqrt(Math.random()) * radius;
    const s = (o.speed ?? 1.2) * rand(0.5, 1.1);
    const size = (o.size ?? 0.6) * rand(0.7, 1.3);
    ps.emit({
      x: x + Math.cos(a) * r, y, z: z + Math.sin(a) * r,
      vx: Math.cos(a) * s, vy: (o.rise ?? 0.5) * rand(0.6, 1.2), vz: Math.sin(a) * s,
      life: (o.life ?? 0.8) * rand(0.75, 1.2), size: size * 0.5, endSize: size,
      rotation: Math.random() * TAU, spin: rand(-0.8, 0.8), drag: 2.6,
      sprite: SPRITE.PUFF, ramp: RAMP.DUST, color, alpha: o.alpha ?? 0.85, blend: BLEND.ALPHA,
    });
  }
};

/** A crescent slash mark flashed on screen at a point. */
export const slashMark = (ps: ParticleSystem, x: number, y: number, z: number, size: number, color: number, rotation = Math.random() * TAU, life = 0.16): void => {
  ps.emit({ x, y, z, life, size: size * 0.8, endSize: size * 1.2, rotation, spin: 2, sprite: SPRITE.SLASH, ramp: RAMP.FLASH, color, blend: BLEND.ADD });
};

const boltA = new THREE.Vector3();
const boltB = new THREE.Vector3();
const boltD = new THREE.Vector3();

/**
 * A jagged lightning bolt from A to B: a chain of thin pooled rods, one per
 * segment, a wide glow pass under a white core. One frame of discharge; call
 * again to re-strike (it lives `life` seconds).
 */
const UP = new THREE.Vector3(0, 1, 0);
const rodGeo = (): THREE.BufferGeometry => {
  const g = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
  g.translate(0, 0.5, 0);
  return g;
};
const zapRod = (key: string, color: number, opacity: number): THREE.Mesh => {
  const m = fxPool.mesh('zap-rod', rodGeo, key, () => {
    const mat = energy(0xffffff, opacity);
    mat.blending = THREE.AdditiveBlending;
    mat.depthWrite = false;
    mat.toneMapped = false;
    return mat;
  });
  (m.material as THREE.MeshBasicMaterial).color.setHex(color);
  return m;
};
export const zapBolt = (
  ctx: EffectContext,
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
  core: number, glowColor: number, o: { segments?: number; jitter?: number; width?: number; life?: number } = {},
): void => {
  const segs = o.segments ?? 9;
  const jitter = o.jitter ?? 0.45;
  const width = o.width ?? 0.12;
  const life = o.life ?? 0.08;
  const bolt = new THREE.Group();
  boltA.set(ax, ay, az);
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const j = i === segs ? 0 : jitter;
    boltB.set(ax + (bx - ax) * t + (Math.random() - 0.5) * j, ay + (by - ay) * t + (Math.random() - 0.5) * j, az + (bz - az) * t + (Math.random() - 0.5) * j);
    boltD.subVectors(boltB, boltA);
    const len = boltD.length();
    boltD.divideScalar(Math.max(1e-4, len));
    for (const [key, color, w, op] of [['zap-glow', glowColor, width * 2.6, 0.45], ['zap-core', core, width * 0.6, 1]] as const) {
      const rod = zapRod(key, color, op);
      rod.position.copy(boltA);
      rod.quaternion.setFromUnitVectors(UP, boltD);
      rod.scale.set(w, len, w);
      rod.frustumCulled = false;
      bolt.add(rod);
    }
    boltA.copy(boltB);
  }
  ctx.push(bolt, life, () => {});
};

/**
 * The full cel hit: cross flash, star glints and a speed-line fan, sized by
 * `scale` (0.5 light → 2.3 heavy). Element-specific matter is thrown on top by
 * the caller.
 */
export const celHit = (ps: ParticleSystem, x: number, y: number, z: number, scale: number, element: ElementId): void => {
  const p = paletteOf(element);
  const core = element === 'earth' ? 0xfff0d8 : p.core;
  const mid = element === 'earth' ? 0xffd9a0 : element === 'air' ? 0xffffff : p.mid;
  crossFlash(ps, x, y, z, 0.75 * scale, core, mid, 0.08 + scale * 0.02);
  starBurst(ps, x, y, z, 2 + scale * 2.5, 4 + scale * 2, element === 'earth' ? 0xffe0a8 : p.spark, 0.16 + scale * 0.06);
  speedBurst(ps, x, y, z, 6 + scale * 5, 12 + scale * 4, element === 'earth' ? 0xfff0d8 : core, { size: 0.05 + scale * 0.015, life: 0.16 + scale * 0.03 });
};

/* ------------------------------------------------------------------ */
/* windup telegraph                                                    */
/* ------------------------------------------------------------------ */

const ballGeo = (): THREE.BufferGeometry => new THREE.IcosahedronGeometry(1, 2);
const rockGeo = (): THREE.BufferGeometry => new THREE.DodecahedronGeometry(1, 0);

/**
 * Element energy gathering at the release hand for the length of the cast.
 * `hand()` is polled every frame so the gather follows the windup pose; when
 * it returns undefined the last known point is kept.
 */
export const windup = (
  ctx: EffectContext,
  hand: () => THREE.Vector3 | undefined,
  element: ElementId,
  seconds: number,
  ground = 0,
): void => {
  const p = paletteOf(element);
  const ps = ctx.particles;
  const at = new THREE.Vector3();
  const first = hand();
  if (!first) return;
  at.copy(first);
  // Scale with the commitment: a 0.05 s jab gets a spark, a 0.4 s heave a real gather.
  const weight = THREE.MathUtils.clamp(seconds / 0.4, 0.15, 1.2);
  const life = Math.max(0.06, seconds);

  const earth = element === 'earth';
  const ball = earth
    ? fxPool.mesh('cel-rock', rockGeo, `cel-rock-${p.mid}`, () => matter(p.mid))
    : fxPool.mesh('cel-ball', ballGeo, 'cel-ball-ink', () => energy(0xffffff, 0.9, { ink: false }));
  if (!earth) (ball.material as THREE.MeshBasicMaterial).color.setHex(p.mid);
  ball.position.copy(at);
  ball.scale.setScalar(0.01);
  // Keep the ball as a pooled mesh without shadows or culling surprises.
  ball.frustumCulled = false;

  const core = fxPool.mesh('cel-ball', ballGeo, 'cel-ball-core', () => energy(0xffffff, 1));
  (core.material as THREE.MeshBasicMaterial).color.setHex(earth ? 0xffe6b0 : p.core);
  core.scale.setScalar(0.01);
  ball.add(core);
  sharedGeo('cel-ball', ballGeo);

  let acc = 0;
  ctx.push(ball, life, (obj, dt, k) => {
    const h = hand();
    if (h) at.copy(h);
    obj.position.copy(at);
    const grow = (earth ? 0.11 : 0.13) * weight * (0.3 + 0.7 * k);
    const pulse = 1 + Math.sin(k * 40) * 0.08;
    obj.scale.setScalar(grow * pulse);
    core.scale.setScalar(earth ? 0.01 : 0.55);
    obj.rotation.y += dt * 6;
    obj.rotation.x += dt * 4;

    acc += dt * (30 + 60 * weight);
    const n = Math.floor(acc);
    acc -= n;
    for (let i = 0; i < n; i++) {
      // Converge: born on a shell around the hand, arriving as it dies.
      const travel = rand(0.12, 0.22);
      const r = rand(0.35, 0.75) * (0.6 + 0.4 * weight);
      sphereDir(tmp);
      if (earth) {
        // Grit and chips pulled UP off the floor.
        const sx = at.x + tmp.x * r * 1.4, sz = at.z + tmp.z * r * 1.4, sy = ground + 0.05;
        ps.emit({ x: sx, y: sy, z: sz, vx: (at.x - sx) / travel, vy: (at.y - sy) / travel, vz: (at.z - sz) / travel,
          life: travel, size: rand(0.06, 0.12), endSize: 0.04, rotation: Math.random() * TAU, spin: rand(-8, 8),
          sprite: Math.random() < 0.7 ? SPRITE.CHIP : SPRITE.PUFF, ramp: RAMP.SOLID, color: Math.random() < 0.5 ? p.mid : p.core, blend: BLEND.ALPHA });
        continue;
      }
      const sx = at.x + tmp.x * r, sy = at.y + tmp.y * r, sz = at.z + tmp.z * r;
      const vx = (at.x - sx) / travel, vy = (at.y - sy) / travel, vz = (at.z - sz) / travel;
      if (element === 'fire') {
        ps.emit({ x: sx, y: sy, z: sz, vx, vy, vz, life: travel, size: 0.2 * (0.6 + weight * 0.5), endSize: 0.05,
          sprite: Math.random() < 0.6 ? Math.floor(Math.random() * 8) : SPRITE.STAR, rotation: Math.random() * TAU,
          ramp: RAMP.FIRE, blend: BLEND.FIRE });
      } else if (element === 'water') {
        ps.emit({ x: sx, y: sy, z: sz, vx, vy, vz, life: travel, size: 0.09, endSize: 0.05, stretch: 0.25,
          sprite: SPRITE.DROP2, ramp: RAMP.SOLID, color: Math.random() < 0.5 ? p.mid : p.spark, blend: BLEND.ALPHA });
      } else {
        ps.emit({ x: sx, y: sy, z: sz, vx, vy, vz, life: travel, size: 0.05, endSize: 0.03, stretch: 1,
          sprite: SPRITE.SPEEDLINE, ramp: RAMP.SOFT, color: 0xffffff, alpha: 0.9, blend: BLEND.ADD });
      }
    }
    // A glint pops on the ball as the cast completes.
    if (k > 0.85 && !obj.userData.popped) {
      obj.userData.popped = true;
      ps.emit({ x: at.x, y: at.y, z: at.z, life: 0.14, size: 0.25 * weight + 0.1, endSize: 0.5 * weight + 0.2, rotation: Math.random() * TAU,
        sprite: SPRITE.STAR, ramp: RAMP.FLASH, color: earth ? 0xffe6b0 : p.core, blend: BLEND.ADD });
    }
  });
};
