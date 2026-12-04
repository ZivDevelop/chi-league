/**
 * GALE'S EFFECTS.
 *
 * Air is the hard one: the element is invisible, so every effect here is really
 * a drawing of what the air DISTURBS. The old version drew wind as glowing
 * mint-coloured cylinders and torus rings, which read as coloured light, not
 * moving air. Now it is all particles:
 *
 *   - near-transparent STREAKS, stretched along their velocity, for fast air;
 *   - DISTORTION rings that bend the scene behind them (heat-haze pass) where
 *     the motion is radial, with only a faint white rim on top;
 *   - DUST kicked off the deck and DEBRIS chips flung by it;
 *   - a TORNADO built from streaks and dust orbiting a real swirl centre.
 *
 * No solid glowing bodies, no colour beyond a cool near-white.
 */
import * as THREE from 'three';
import { paletteOf } from '../materials';
import { debris, flashLight, floorKick, haze, scaled, tornado, windStreaks } from './emitters';
import { BLEND, RAMP, SPRITE, type ParticleSystem } from '../particles';
import type { AbilityEffects, EffectContext } from './types';

const AIR = paletteOf('air');
const DUST = 0xb9ad99;
const CHIP = 0x7d6a52;

const TAU = Math.PI * 2;
const tmp = new THREE.Vector3();

/** A ring of bent air: mostly refraction, with a barely-there bright rim. */
const distortionRing = (ps: ParticleSystem, x: number, y: number, z: number, radius: number, life: number, rim = 0.18): void => {
  ps.emit({ x, y, z, life, size: radius * 0.25, endSize: radius * 2.2, sprite: SPRITE.RING, ramp: RAMP.FLASH, blend: BLEND.HAZE, alpha: 1 });
  if (rim > 0) {
    ps.emit({ x, y, z, life: life * 0.8, size: radius * 0.25, endSize: radius * 2.1, sprite: SPRITE.RING, ramp: RAMP.FLASH, color: AIR.core, alpha: rim, blend: BLEND.ADD });
  }
};

/** Streaks curling round a centre: a swept gust. */
const swirlStreaks = (
  ps: ParticleSystem, x: number, y: number, z: number,
  count: number, radius: number, height: number, rate: number, life: number, alpha = 0.32, pull = 0,
): void => {
  const n = scaled(count);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const r = radius * (0.6 + Math.random() * 0.5);
    ps.emit({
      x: x + Math.cos(a) * r, y: y + (Math.random() - 0.5) * height, z: z + Math.sin(a) * r,
      vy: (Math.random() - 0.3) * 0.8,
      life: life * (0.7 + Math.random() * 0.5),
      size: 0.04 + Math.random() * 0.04, endSize: 0.02,
      drag: 0.5, turbulence: 0.1,
      swirl: rate * (0.85 + Math.random() * 0.3), swirlX: x, swirlZ: z, swirlPull: pull,
      sprite: SPRITE.STREAK, ramp: RAMP.SOFT, color: 0xf0f6f9, alpha, blend: BLEND.ADD, stretch: 1.4,
      delay: Math.random() * 0.05,
    });
  }
};

/* ------------------------------------------------------------------ */

/**
 * CYCLONE SWEEP — a spinning shove at close quarters: a ring of streaks whipped
 * round the caster and flung outward, dust skidding off the deck, a ring of
 * bent air at the edge of the hit.
 */
const cycloneSweep = (ctx: EffectContext, e: { from: { x: number; z: number }; height: number; yaw: number; range: number }): void => {
  const ps = ctx.particles;
  const y = e.height + 1.0;
  for (let band=0;band<3;band++) {
    for(let i=0;i<10;i++) {
      const angle=e.yaw+(i/9-0.5)*1.65;
      const radius=e.range*(0.72+band*0.09);
      const tangent=new THREE.Vector3(Math.cos(angle),0.06,Math.sin(angle));
      windStreaks(ps,e.from.x+Math.sin(angle)*radius,y+band*0.12,e.from.z-Math.cos(angle)*radius,
        tangent,1,8,0.04,0.5,0.35,0.22);
    }
  }
  swirlStreaks(ps, e.from.x, y, e.from.z, 32, e.range * 0.5, 1.4, 10, 0.4, 0.45, e.range * 0.7);
  distortionRing(ps, e.from.x, y - 0.4, e.from.z, e.range * 0.9, 0.35, 0.14);
  floorKick(ps, e.from.x, e.from.z, null, 14, e.range * 0.4, DUST);
  debris(ps, e.from.x, e.height + 0.2, e.from.z, 10, 6, CHIP, { size: 0.12, life: 0.9 });
};

/**
 * UPDRAFT — a column of wind that throws them straight up: streaks racing up
 * the column, a dust skirt blown out at its foot, debris hurled skyward and a
 * shimmer of bent air filling the shaft.
 */
const updraft = (ctx: EffectContext, e: { pos: { x: number; z: number }; radius: number }): void => {
  const ps = ctx.particles;
  const { x, z } = e.pos;
  const n = scaled(90);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const r = e.radius * Math.sqrt(Math.random()) * 0.8;
    ps.emit({
      x: x + Math.cos(a) * r, y: Math.random() * 0.8, z: z + Math.sin(a) * r,
      vy: 10 + Math.random() * 8,
      life: 0.5 + Math.random() * 0.4,
      size: 0.05, endSize: 0.02, drag: 1.1, turbulence: 0.2,
      swirl: 3, swirlX: x, swirlZ: z,
      sprite: SPRITE.STREAK, ramp: RAMP.SOFT, color: 0xf0f6f9, alpha: 0.38, blend: BLEND.ADD, stretch: 1.2,
      delay: Math.random() * 0.4,
    });
  }
  haze(ps, x, 0.5, z, 8, e.radius * 0.6, e.radius * 1.2, 0.8, 5);
  distortionRing(ps, x, 0.15, z, e.radius, 0.4, 0.12);
  floorKick(ps, x, z, null, 30, e.radius * 0.7, DUST);
  debris(ps, x, 0.2, z, 14, 11, CHIP, { dir: tmp.set(0, 1, 0), spread: 0.35, size: 0.14, life: 1.4, gravity: 9 });
};

/**
 * VACUUM VORTEX — a towering tornado. Hundreds of streaks and dust motes on a
 * real orbit round the centre, climbing as they go, so the funnel is made of
 * the stuff it is carrying; a dust skirt at the base and debris flung clear.
 */
const vacuumVortex = (ctx: EffectContext, e: { pos: { x: number; z: number }; radius: number }): void => {
  const ps = ctx.particles;
  const { x, z } = e.pos;
  const life = 1.5;
  // The funnel is a few metres across; the move's 14 m reach is the BLAST it
  // throws out, drawn below as rings of bent air and dust skidding outward.
  const funnel = Math.min(3, e.radius * 0.22);
  tornado(ps, x, 0.1, z, funnel, 9, 650, life, { spin: 5.5, dustColor: DUST, pull: funnel * 0.25, streakAlpha: 0.6 });
  // The skirt: dust dragged round the foot of the funnel.
  tornado(ps, x, 0.05, z, funnel * 1.4, 1.0, 90, life, { spin: 4, dustColor: DUST, pull: funnel * 0.8, streakAlpha: 0.18 });
  for (let i = 0; i < 3; i++) distortionRing(ps, x, 0.25 + i * 0.6, z, e.radius * (0.35 + i * 0.12), 0.55 + i * 0.1, 0.07);
  floorKick(ps, x, z, null, 50, e.radius * 0.35, DUST);
  haze(ps, x, 1, z, 10, funnel, funnel * 1.6, life, 4);
  debris(ps, x, 0.4, z, 24, 9, CHIP, { size: 0.16, life: 1.6, gravity: 7 });
  flashLight(ctx, x, 3, z, AIR.glow, 30, life, e.radius * 2.5);
};

/**
 * RAZOR GALE — a blade of compressed air drawn across the arena. One very thin
 * bright line that snaps to full length, the wake of streaks either side, and
 * a seam of bent air hanging in the line it took.
 */
const razorGale = (ctx: EffectContext, e: { from: { x: number; z: number }; height: number; yaw: number; range: number }): void => {
  const ps = ctx.particles;
  const dir = tmp.set(Math.sin(e.yaw), 0, -Math.cos(e.yaw));
  const y = e.height + 1.25;
  const steps = Math.ceil(e.range / 0.6);
  for (let i = 0; i < steps; i++) {
    const t = (i + Math.random()) / steps;
    const px = e.from.x + dir.x * e.range * t;
    const pz = e.from.z + dir.z * e.range * t;
    // The cut: a stretched streak per step, fired along the line.
    ps.emit({
      x: px, y, z: pz, vx: dir.x * 40, vz: dir.z * 40, life: 0.18, size: 0.07, endSize: 0.03, drag: 8,
      sprite: SPRITE.STREAK, ramp: RAMP.FLASH, color: 0xffffff, alpha: 0.9, blend: BLEND.ADD, stretch: 2.5,
      delay: t * 0.05,
    });
    // The seam: bent air left hanging along the line.
    if (i % 2 === 0) {
      ps.emit({ x: px, y, z: pz, life: 0.5, size: 0.6, endSize: 1.1, sprite: SPRITE.SMOKE, ramp: RAMP.SOFT, alpha: 0.9, blend: BLEND.HAZE, delay: t * 0.05 });
    }
  }
  windStreaks(ps, e.from.x + dir.x * e.range * 0.5, y, e.from.z + dir.z * e.range * 0.5, dir, 40, 20, 0.8, 0.8, 0.35, 0.3);
  for (let i = 0; i < 5; i++) {
    const t = Math.pow(Math.random(), 1.4);
    floorKick(ps, e.from.x + dir.x * e.range * t, e.from.z + dir.z * e.range * t, dir, 3, 0.6, DUST);
  }
  flashLight(ctx, e.from.x + dir.x * 2, y, e.from.z + dir.z * 2, AIR.core, 30, 0.2, 10);
};

export const AIR_EFFECTS: Record<string, AbilityEffects> = {
  cyclone_sweep: { arc: cycloneSweep },
  updraft: { aoe: updraft },
  vacuum_vortex: { vortex: vacuumVortex },
  razor_gale: { beam: razorGale },
};
