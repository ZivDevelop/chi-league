/**
 * SIGNATURE EFFECTS for the moves that used to fall back to the generic
 * per-event visuals (a tinted ball, the shared shockwave, a recoloured lash).
 *
 * Each entry answers three questions in the element's own vocabulary:
 *   release  what leaves the body on the strike frame (the held element in
 *            ./held has just been flung; this is the shape it takes)
 *   trail    what the thing sheds as it travels
 *   end      what it does to the place it lands
 *
 * Built only from the shared blocks (GPU emitters, cel stamps, decals,
 * ribbons, a few pooled meshes), so none of it adds a draw call per effect
 * beyond the odd short-lived mesh.
 */
import * as THREE from 'three';
import type { Projectile } from '@/sim/types';
import { yawToDir } from '@/sim/vec';
import { matter, paletteOf } from '../materials';
import { BLEND, RAMP, SPRITE } from '../particles';
import { celDrops, celPuffs, crossFlash, speedBurst, starBurst } from './cel';
import { decal } from './decals';
import {
  cinders, debris, dust, fireFlash, flames, flashLight, floorKick, glints, haze, mist, scaled, shockRing, smoke, sparks, spray, tornado, windStreaks,
} from './emitters';
import { fireball, scorchMark } from './fire';
import { sharedGeo } from './pool';
import { setOpacity, type AbilityEffects, type Anchor, type EffectContext } from './types';

const FIRE = paletteOf('fire');
const WATER = paletteOf('water');
const EARTH = paletteOf('earth');
const FROST = 0xeaf8ff;
const ROCK = 0x7a5a3a;
const SAND = 0xcbb592;
const TAU = Math.PI * 2;
const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const v3 = new THREE.Vector3();
const side = new THREE.Vector3();

/** How many to emit this frame at `rate` per second (fractions carried by chance). */
const per = (dt: number, rate: number): number => { const n = dt * rate; return Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); };
/** Unit direction a projectile is travelling (flat). */
const heading = (p: Projectile, out = v3): THREE.Vector3 => out.set(p.vel.x, 0, p.vel.z).normalize();
/** Unit aim of a caster, lifted a touch. */
const aim = (a: Anchor, lift = 0): THREE.Vector3 => { const d = yawToDir(a.yaw); return new THREE.Vector3(d.x, lift, d.z).normalize(); };
const ground = (ctx: EffectContext, x: number, z: number): number => ctx.groundAt?.(x, z) ?? 0;
/** A point in front of the caster at chest height. */
const front = (a: Anchor, reach = 0.7, h = 1.25): THREE.Vector3 => { const d = yawToDir(a.yaw); return new THREE.Vector3(a.x + d.x * reach, a.y + h, a.z + d.z * reach); };

/* ================================================================== */
/* shared landings                                                     */
/* ================================================================== */

const splash = (ctx: EffectContext, x: number, y: number, z: number, size: number): void => {
  const ps = ctx.particles;
  const g = ground(ctx, x, z);
  spray(ps, x, y, z, Math.round(22 * size), 5 * size, WATER.spark, { size: 0.1 * size });
  celDrops(ps, x, y, z, Math.round(10 * size), 4 * size, WATER.mid, { size: 0.11 * size });
  mist(ps, x, y, z, Math.round(6 * size), 0.5 * size, 0xd8f6ff, 0.6, 0.7 * size, 0.8);
  shockRing(ps, x, g + 0.06, z, 0.8 * size, 0.35, WATER.spark, 0.4);
  decal(ctx, 'splash', x, z, 0.9 * size, { y: g + 0.03, life: 1.4 });
};

const iceBreak = (ctx: EffectContext, x: number, y: number, z: number, size: number): void => {
  const ps = ctx.particles;
  crossFlash(ps, x, y, z, 0.5 * size, 0xffffff, FROST, 0.1);
  glints(ps, x, y, z, Math.round(16 * size), 5 * size, FROST);
  debris(ps, x, y, z, Math.round(10 * size), 5 * size, 0xcbeaf7, { size: 0.07 * size });
  mist(ps, x, y, z, Math.round(5 * size), 0.4 * size, FROST, 0.4, 0.6 * size, 0.9);
};

const rockBreak = (ctx: EffectContext, x: number, y: number, z: number, size: number, crack = true): void => {
  const ps = ctx.particles;
  const g = ground(ctx, x, z);
  debris(ps, x, y, z, Math.round(14 * size), 6 * size, ROCK, { size: 0.12 * size });
  dust(ps, x, Math.max(g + 0.05, y - 0.5), z, Math.round(6 * size), 0.4 * size, { size: 0.8 * size, speed: 1.6, rise: 0.5, life: 1.1, alpha: 0.6 });
  celPuffs(ps, x, Math.max(g + 0.2, y - 0.4), z, Math.round(4 * size), 0.3 * size, SAND, { size: 0.6 * size, speed: 1.8, life: 0.8 });
  if (crack) decal(ctx, 'crack', x, z, 0.8 * size, { y: g + 0.03, life: 2 });
};

const windPop = (ctx: EffectContext, x: number, y: number, z: number, size: number, dir?: THREE.Vector3): void => {
  const ps = ctx.particles;
  const g = ground(ctx, x, z);
  shockRing(ps, x, y, z, 0.7 * size, 0.25, 0xffffff, 0.4);
  speedBurst(ps, x, y, z, Math.round(10 * size), 9 * size, 0xffffff, dir ? { dir, spread: 0.8, size: 0.06, life: 0.25 } : { size: 0.06, life: 0.25 });
  floorKick(ps, x, z, dir ?? null, Math.round(8 * size), 0.6 * size);
  decal(ctx, 'swirl', x, z, 0.8 * size, { y: g + 0.03, life: 0.9 });
};

/* ================================================================== */
/* FIRE                                                                */
/* ================================================================== */

/** Flame Lance: a spear of flame driven straight out of the fist, white-hot down its spine. */
const fireLance: AbilityEffects = {
  release: (ctx, a) => {
    const at = front(a), dir = aim(a);
    flames(ctx.particles, at.x, at.y, at.z, 16, 0.05, { dir, spread: 0.08, speed: 14, rise: 0.1, size: 0.35, life: 0.22 });
    fireFlash(ctx.particles, at.x, at.y, at.z, 0.6, 0.1, FIRE.core);
  },
  trail: (ctx, p, dt) => {
    const back = heading(p).negate();
    flames(ctx.particles, p.pos.x, p.height, p.pos.z, per(dt, 90), p.radius * 0.2, { dir: back, spread: 0.12, speed: 3, rise: 0.2, size: p.radius * 1.6, life: 0.16 });
  },
  end: (ctx, x, y, z) => { fireball(ctx, x, y, z, 0.35, 0.5); starBurst(ctx.particles, x, y, z, 5, 5, FIRE.spark, 0.18, 0.4); },
};

/** Ember Spray: the jab opens into a fan of embers. */
const emberSpray: AbilityEffects = {
  release: (ctx, a) => {
    const at = front(a), dir = aim(a);
    sparks(ctx.particles, at.x, at.y, at.z, 22, 11, 0.4, FIRE.spark, { dir, spread: 0.45, size: 0.07, gravity: 3 });
    flames(ctx.particles, at.x, at.y, at.z, 8, 0.08, { dir, spread: 0.4, speed: 6, size: 0.3, life: 0.2 });
  },
  trail: (ctx, p, dt) => { if (Math.random() < dt * 25) cinders(ctx.particles, p.pos.x, p.height, p.pos.z, 1, p.radius, 0.5, FIRE.spark); },
  end: (ctx, x, y, z) => { fireFlash(ctx.particles, x, y, z, 0.5, 0.12); sparks(ctx.particles, x, y, z, 10, 5, 0.4, FIRE.spark); },
};

/** Hook Flare: the hook drags a curl of flame across the body. */
const hookFlare: AbilityEffects = {
  release: (ctx, a) => {
    const d = yawToDir(a.yaw);
    side.set(-d.z, 0, d.x);
    for (let i = 0; i < 7; i++) {
      const u = i / 6, ang = (u - 0.5) * 1.6;
      const x = a.x + (d.x * Math.cos(ang) + side.x * Math.sin(ang)) * 0.75, z = a.z + (d.z * Math.cos(ang) + side.z * Math.sin(ang)) * 0.75;
      flames(ctx.particles, x, a.y + 1.25, z, 3, 0.05, { speed: 0.8, rise: 1, size: 0.3, life: 0.22, delay: u * 0.05 });
    }
  },
  trail: (ctx, p, dt) => flames(ctx.particles, p.pos.x, p.height, p.pos.z, per(dt, 50), p.radius * 0.4, { speed: 0.8, rise: 1.2, size: p.radius * 2, life: 0.25 }),
  end: (ctx, x, y, z) => fireball(ctx, x, y, z, 0.3, 0.45),
};

/** Flame Jet: a heat shimmer and spit of sparks over the generic stream. */
const flameJet: AbilityEffects = {
  channel: (ctx, c) => {
    if (Math.random() < c.dt * 30) sparks(ctx.particles, c.ox, c.oy, c.oz, 2, 9, 0.4, FIRE.spark, { dir: c.dir, spread: 0.3, size: 0.06 });
    if (Math.random() < c.dt * 6) haze(ctx.particles, c.ox + c.dir.x * c.range * 0.5, c.oy, c.oz + c.dir.z * c.range * 0.5, 1, c.radius * 0.5, c.radius, 0.6);
  },
};

/** Comet Kick: the roundhouse throws a blazing comet, its tail as long as it is fast. */
const cometKick: AbilityEffects = {
  release: (ctx, a) => {
    // A crescent of fire swept off the kicking foot.
    const d = yawToDir(a.yaw);
    side.set(-d.z, 0, d.x);
    for (let i = 0; i < 9; i++) {
      const ang = -1.2 + i * 0.3;
      const x = a.x + (d.x * Math.cos(ang) + side.x * Math.sin(ang)) * 0.95, z = a.z + (d.z * Math.cos(ang) + side.z * Math.sin(ang)) * 0.95;
      flames(ctx.particles, x, a.y + 1.1 + Math.sin(ang) * 0.25, z, 3, 0.05, { speed: 1, rise: 0.6, size: 0.4, life: 0.25, delay: i * 0.008 });
    }
    flashLight(ctx, a.x + d.x, a.y + 1.2, a.z + d.z, FIRE.glow, 40, 0.2, 6);
  },
  trail: (ctx, p, dt) => {
    const back = heading(p).negate();
    flames(ctx.particles, p.pos.x, p.height, p.pos.z, per(dt, 110), p.radius * 0.5, { dir: back, spread: 0.25, speed: 4, rise: 0.6, size: p.radius * 2.8, life: 0.38 });
    if (Math.random() < dt * 30) cinders(ctx.particles, p.pos.x, p.height, p.pos.z, 2, p.radius, 0.9);
  },
  end: (ctx, x, y, z) => { fireball(ctx, x, y, z, 0.6, 0.8); scorchMark(ctx, x, z, 0.7, 1.6); },
};

/** Lava Mortar: a molten lob that drips as it flies and spatters where it lands. */
const lavaMortar: AbilityEffects = {
  dress: (holder) => {
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62, 1), new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    core.name = 'lava-glow';
    holder.add(core);
  },
  trail: (ctx, p, dt) => {
    if (Math.random() < dt * 20) ctx.particles.emit({ x: p.pos.x, y: p.height - p.radius * 0.5, z: p.pos.z, vx: p.vel.x * 0.2, vy: -1, vz: p.vel.z * 0.2, life: 0.7, size: 0.08, endSize: 0.05,
      gravity: 12, floor: 0.03, sprite: SPRITE.SPARK, ramp: RAMP.EMBER, color: 0xff7a2a, blend: BLEND.ADD, stretch: 0.5 });
    if (Math.random() < dt * 14) smoke(ctx.particles, p.pos.x, p.height, p.pos.z, 1, p.radius * 0.4, { size: p.radius * 2.4, rise: 0.6, speed: 0.2, life: 1.3, alpha: 0.7 });
  },
  end: (ctx, x, y, z) => {
    fireball(ctx, x, Math.max(y, 0.4), z, 0.7, 0.9);
    sparks(ctx.particles, x, y, z, 26, 7, 0.9, 0xff7a2a, { gravity: 14, size: 0.1, stretch: 0.3 });
    scorchMark(ctx, x, z, 1.1, 2.6);
  },
};

/** Flare Volley: bright signal flares that spiral sparks and burst like fireworks. */
const flareVolley: AbilityEffects = {
  trail: (ctx, p, dt) => {
    if (Math.random() < dt * 40) {
      const a = (performance.now() / 40 + p.id) % TAU;
      ctx.particles.emit({ x: p.pos.x + Math.cos(a) * 0.15, y: p.height + Math.sin(a) * 0.15, z: p.pos.z, life: 0.35, size: 0.07, endSize: 0.02, gravity: 2,
        sprite: SPRITE.STAR, ramp: RAMP.EMBER, color: FIRE.spark, blend: BLEND.ADD });
    }
  },
  end: (ctx, x, y, z) => { starBurst(ctx.particles, x, y, z, 10, 7, FIRE.spark, 0.2, 0.5); fireFlash(ctx.particles, x, y, z, 0.8, 0.12, FIRE.core); },
};

/** Firecracker String: crackling darts that pop in a string of small bangs. */
const firecracker: AbilityEffects = {
  trail: (ctx, p, dt) => {
    if (Math.random() < dt * 22) ctx.particles.emit({ x: p.pos.x + rand(-0.1, 0.1), y: p.height + rand(-0.1, 0.1), z: p.pos.z + rand(-0.1, 0.1), life: 0.08, size: 0.22, endSize: 0.1,
      rotation: Math.random() * TAU, sprite: SPRITE.ZAP, ramp: RAMP.FLASH, color: FIRE.spark, blend: BLEND.ADD });
  },
  end: (ctx, x, y, z) => {
    for (let i = 0; i < 3; i++) {
      const ox = rand(-0.35, 0.35), oz = rand(-0.35, 0.35), oy = rand(-0.1, 0.3);
      ctx.particles.emit({ x: x + ox, y: y + oy, z: z + oz, life: 0.1, size: 0.25, endSize: 0.55, delay: i * 0.07, rotation: Math.random() * TAU,
        sprite: SPRITE.BURST, ramp: RAMP.FLASH, color: FIRE.core, blend: BLEND.ADD });
    }
    sparks(ctx.particles, x, y, z, 14, 6, 0.4, FIRE.spark);
  },
};

/** Meteor Shower: falling stars that crater. */
const meteorShower: AbilityEffects = {
  trail: (ctx, p, dt) => {
    flames(ctx.particles, p.pos.x, p.height, p.pos.z, per(dt, 80), p.radius * 0.4, { speed: 1, rise: 1.4, size: p.radius * 2.4, life: 0.4 });
    if (Math.random() < dt * 16) smoke(ctx.particles, p.pos.x, p.height, p.pos.z, 1, p.radius * 0.5, { size: p.radius * 3, rise: 0.8, speed: 0.2, life: 1.6, alpha: 0.75 });
  },
  end: (ctx, x, y, z) => { fireball(ctx, x, Math.max(0.4, y), z, 0.9, 1); scorchMark(ctx, x, z, 1.2, 3); rockBreak(ctx, x, y, z, 0.8, true); },
};

/* ================================================================== */
/* WATER                                                               */
/* ================================================================== */

/** Tide Bolt: the push sends a spinning knot of water; it bursts into a splash. */
const tideBolt: AbilityEffects = {
  release: (ctx, a) => { const at = front(a); shockRing(ctx.particles, at.x, at.y, at.z, 0.5, 0.25, WATER.spark, 0.4); },
  trail: (ctx, p, dt) => {
    const n = per(dt, 50), d = heading(p);
    side.set(-d.z, 0, d.x);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, r = p.radius * 1.1;
      ctx.particles.emit({ x: p.pos.x + side.x * Math.cos(a) * r, y: p.height + Math.sin(a) * r, z: p.pos.z + side.z * Math.cos(a) * r,
        vx: -d.x * 2, vy: 0.3, vz: -d.z * 2, life: 0.25, size: 0.07, endSize: 0.03, gravity: 5, sprite: SPRITE.DROP2, ramp: RAMP.SOLID, color: WATER.spark, blend: BLEND.ALPHA });
    }
  },
  end: (ctx, x, y, z) => splash(ctx, x, y, z, 0.9),
};

/** Eel Shot: a quick snaking crescent of water. */
const eelShot: AbilityEffects = {
  trail: (ctx, p, dt) => {
    const d = heading(p);
    side.set(-d.z, 0, d.x);
    const w = Math.sin(performance.now() / 45 + p.id) * p.radius * 1.4;
    ctx.ribbons?.follow(`eel${p.id}`, p.pos.x + side.x * w, p.height, p.pos.z + side.z * w, { element: 'water', width: 0.06, life: 0.18 });
    if (Math.random() < dt * 20) celDrops(ctx.particles, p.pos.x, p.height, p.pos.z, 1, 1.5, WATER.mid, { size: 0.07 });
  },
  end: (ctx, x, y, z) => splash(ctx, x, y, z, 0.6),
};

/** Hail Burst: a cluster of hailstones that shatter on contact. */
const hailBurst: AbilityEffects = {
  trail: (ctx, p, dt) => { if (Math.random() < dt * 24) glints(ctx.particles, p.pos.x, p.height, p.pos.z, 1, 1, FROST); },
  end: (ctx, x, y, z) => iceBreak(ctx, x, y, z, 0.7),
};

/** Puddle Bomb: a lobbed globe of water that bursts into a wide puddle. */
const puddleBomb: AbilityEffects = {
  trail: (ctx, p, dt) => {
    if (Math.random() < dt * 22) ctx.particles.emit({ x: p.pos.x, y: p.height - p.radius, z: p.pos.z, vy: -0.5, life: 0.6, size: 0.08, endSize: 0.05, gravity: 10, floor: 0.03,
      sprite: SPRITE.DROP2, ramp: RAMP.SOLID, color: WATER.mid, blend: BLEND.ALPHA });
  },
  end: (ctx, x, y, z) => {
    splash(ctx, x, y, z, 1.4);
    const g = ground(ctx, x, z);
    spray(ctx.particles, x, g + 0.1, z, 26, 6, WATER.spark, { dir: new THREE.Vector3(0, 1, 0), spread: 0.55, size: 0.12, life: 0.9 });
    decal(ctx, 'puddle', x, z, 1.5, { y: g + 0.025, life: 3 });
  },
};

/** Geyser Shot: the lift brings a column with it; where it lands, a geyser erupts. */
const geyserShot: AbilityEffects = {
  release: (ctx, a) => {
    const at = front(a, 0.5, 0.1);
    spray(ctx.particles, at.x, at.y, at.z, 18, 8, WATER.spark, { dir: new THREE.Vector3(0, 1, 0), spread: 0.15, size: 0.1, life: 0.6 });
  },
  trail: (ctx, p, dt) => { if (Math.random() < dt * 30) mist(ctx.particles, p.pos.x, p.height, p.pos.z, 1, p.radius * 0.6, 0xd8f6ff, 0.4, p.radius * 2, 0.5); },
  end: (ctx, x, _y, z) => {
    const g = ground(ctx, x, z);
    const ps = ctx.particles;
    spray(ps, x, g + 0.1, z, 50, 12, WATER.spark, { dir: new THREE.Vector3(0, 1, 0), spread: 0.18, size: 0.14, life: 1.1 });
    spray(ps, x, g + 0.1, z, 20, 4, WATER.mid, { size: 0.1 });
    mist(ps, x, g + 1.5, z, 12, 0.8, 0xe4f8ff, 0.8, 1.1, 1.4);
    shockRing(ps, x, g + 0.06, z, 1.2, 0.4, WATER.spark, 0.5);
    decal(ctx, 'splash', x, z, 1.3, { y: g + 0.03, life: 1.8 });
  },
};

/** Undertow: a low crescent that drags a whirlpool after it. */
const undertow: AbilityEffects = {
  trail: (ctx, p, dt) => {
    const n = per(dt, 40);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, r = p.radius * rand(0.8, 1.5);
      ctx.particles.emit({ x: p.pos.x + Math.cos(a) * r, y: p.height - 0.2, z: p.pos.z + Math.sin(a) * r, life: 0.35, size: 0.07, endSize: 0.03,
        swirl: -9, swirlX: p.pos.x, swirlZ: p.pos.z, swirlPull: -1, sprite: SPRITE.DROP2, ramp: RAMP.SOLID, color: WATER.mid, blend: BLEND.ALPHA });
    }
  },
  end: (ctx, x, y, z) => {
    const g = ground(ctx, x, z);
    for (let i = 0; i < scaled(30); i++) {
      const a = Math.random() * TAU, r = rand(0.4, 1.4);
      ctx.particles.emit({ x: x + Math.cos(a) * r, y: g + 0.1, z: z + Math.sin(a) * r, life: 0.8, size: 0.09, endSize: 0.03,
        swirl: -6, swirlX: x, swirlZ: z, swirlPull: -1.4, sprite: SPRITE.DROP2, ramp: RAMP.SOLID, color: i % 2 ? WATER.mid : WATER.spark, blend: BLEND.ALPHA });
    }
    decal(ctx, 'swirl', x, z, 1.3, { y: g + 0.03, life: 1.4, color: WATER.mid });
    splash(ctx, x, y, z, 0.6);
  },
};

/** Frost Mine: lands as a star of ice spikes and a ring of frost. */
const frostMine: AbilityEffects = {
  trail: (ctx, p, dt) => { if (Math.random() < dt * 20) mist(ctx.particles, p.pos.x, p.height, p.pos.z, 1, p.radius * 0.5, FROST, 0.2, p.radius * 1.5, 0.6); },
  end: (ctx, x, y, z) => {
    iceBreak(ctx, x, y, z, 1);
    const g = ground(ctx, x, z);
    shockRing(ctx.particles, x, g + 0.08, z, 1.4, 0.45, FROST, 0.6);
    // A star of ice spikes that grow and melt away.
    const group = new THREE.Group();
    group.position.set(x, g, z);
    const mat = new THREE.MeshStandardMaterial({ color: 0xcbeaf7, emissive: 0x1d4a66, emissiveIntensity: 0.6, roughness: 0.1, transparent: true, opacity: 0.9 });
    for (let i = 0; i < 6; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.7, 5), mat);
      const a = (i / 6) * TAU;
      spike.position.set(Math.cos(a) * 0.4, 0.25, Math.sin(a) * 0.4);
      spike.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
      group.add(spike);
    }
    ctx.push(group, 1.1, (obj, _dt, k) => { obj.scale.setScalar(Math.min(1, k * 8) * (1 - Math.max(0, k - 0.7) / 0.3)); setOpacity(obj, 1 - Math.max(0, k - 0.6) / 0.4); });
  },
};

/** Tsunami Wall: a travelling wall of water throwing spray off its crest. */
const tsunamiWall: AbilityEffects = {
  trail: (ctx, p, dt) => {
    const d = heading(p);
    side.set(-d.z, 0, d.x);
    const n = per(dt, 120), g = ground(ctx, p.pos.x, p.pos.z);
    for (let i = 0; i < n; i++) {
      const o = rand(-1, 1) * p.radius * 1.4;
      ctx.particles.emit({ x: p.pos.x + side.x * o, y: g + rand(0.6, 2.4), z: p.pos.z + side.z * o, vx: d.x * 3, vy: rand(1, 3), vz: d.z * 3,
        life: 0.5, size: rand(0.1, 0.2), endSize: 0.05, gravity: 9, sprite: SPRITE.DROP2, ramp: RAMP.SOLID, color: Math.random() < 0.5 ? WATER.spark : WATER.mid, blend: BLEND.ALPHA });
    }
    if (Math.random() < dt * 12) mist(ctx.particles, p.pos.x, g + 1.5, p.pos.z, 2, p.radius, 0xe4f8ff, 0.6, 1.2, 1);
  },
  end: (ctx, x, y, z) => { splash(ctx, x, y, z, 2.2); },
};

/** Hailstorm: ice from above, shattering where it lands. */
const hailstorm: AbilityEffects = {
  trail: (ctx, p, dt) => { if (Math.random() < dt * 30) glints(ctx.particles, p.pos.x, p.height, p.pos.z, 1, 1.5, FROST); },
  end: (ctx, x, y, z) => { iceBreak(ctx, x, y, z, 1); decal(ctx, 'splash', x, z, 0.6, { color: FROST, life: 1.2, y: ground(ctx, x, z) + 0.03 }); },
};

/* ================================================================== */
/* EARTH                                                               */
/* ================================================================== */

/** Stone Disc: a spinning disc shaving grit off its rim. */
const stoneDisc: AbilityEffects = {
  release: (ctx, a) => { const g = ground(ctx, a.x, a.z); decal(ctx, 'crack', a.x + yawToDir(a.yaw).x * 0.6, a.z + yawToDir(a.yaw).z * 0.6, 0.5, { y: g + 0.03, life: 1.2 }); },
  trail: (ctx, p, dt) => {
    if (Math.random() < dt * 30) {
      const a = Math.random() * TAU;
      ctx.particles.emit({ x: p.pos.x + Math.cos(a) * p.radius, y: p.height, z: p.pos.z + Math.sin(a) * p.radius, vx: Math.cos(a) * 2, vy: 1, vz: Math.sin(a) * 2,
        life: 0.5, size: 0.05, endSize: 0.03, gravity: 9, rotation: Math.random() * TAU, spin: 10, sprite: SPRITE.CHIP, ramp: RAMP.SOLID, color: ROCK, blend: BLEND.ALPHA });
    }
  },
  end: (ctx, x, y, z) => rockBreak(ctx, x, y, z, 0.7, false),
};

/** Pebble Spray / Disc Barrage: a hail of chips. */
const pebbles: AbilityEffects = {
  release: (ctx, a) => { const at = front(a); debris(ctx.particles, at.x, at.y, at.z, 10, 9, ROCK, { dir: aim(a), spread: 0.35, size: 0.06 }); },
  trail: (ctx, p, dt) => { if (Math.random() < dt * 14) dust(ctx.particles, p.pos.x, p.height, p.pos.z, 1, 0.1, { size: 0.3, speed: 0.2, rise: 0.1, life: 0.5, alpha: 0.35 }); },
  end: (ctx, x, y, z) => { debris(ctx.particles, x, y, z, 7, 4, ROCK, { size: 0.07 }); celPuffs(ctx.particles, x, y, z, 2, 0.15, SAND, { size: 0.35, speed: 1, life: 0.5 }); },
};

/** Skipping Stones: each skim off the deck kicks up a spurt of dust. */
const skipping: AbilityEffects = {
  trail: (ctx, p, dt) => {
    const g = ground(ctx, p.pos.x, p.pos.z);
    if (p.height - g < p.radius * 1.6 && Math.random() < dt * 30) floorKick(ctx.particles, p.pos.x, p.pos.z, heading(p), 3, 0.2, SAND);
  },
  end: (ctx, x, y, z) => rockBreak(ctx, x, y, z, 0.6, false),
};

/** Earth Wall: the stomp splits the deck and the slab heaves up out of it. */
const earthWall: AbilityEffects = {
  release: (ctx, a) => {
    const d = yawToDir(a.yaw), x = a.x + d.x * 1.6, z = a.z + d.z * 1.6, g = ground(ctx, x, z);
    debris(ctx.particles, x, g + 0.2, z, 24, 7, ROCK, { dir: new THREE.Vector3(0, 1, 0), spread: 0.6, size: 0.14 });
    dust(ctx.particles, x, g, z, 12, 1.2, { size: 1, speed: 2.4, rise: 0.4, life: 1.3, alpha: 0.6 });
    decal(ctx, 'crack', x, z, 1.4, { y: g + 0.03, life: 3 });
    decal(ctx, 'crack', a.x, a.z, 0.7, { y: g + 0.03, life: 1.6 });
  },
};

/** Seismic Slam: the fist drives into the deck; a ring of rock spikes erupts outward. */
const seismicSlam = (ctx: EffectContext, e: { pos: { x: number; z: number }; radius: number }): void => {
  const ps = ctx.particles;
  const { x, z } = e.pos;
  crossFlash(ps, x, 0.3, z, 1.2, 0xfff0d8, EARTH.mid, 0.12);
  shockRing(ps, x, 0.1, z, e.radius, 0.45, SAND, 0.45);
  dust(ps, x, 0.05, z, 26, e.radius * 0.8, { size: 1.2, speed: e.radius * 1.6, rise: 0.4, life: 1.5, alpha: 0.6 });
  debris(ps, x, 0.2, z, 30, 7, ROCK, { size: 0.14 });
  decal(ctx, 'crack', x, z, e.radius * 0.9, { life: 3 });
  // Spikes in two rings, rising in a wave from the centre: one group, one material.
  const mat = matter(0x8a6a48);
  const geo = sharedGeo('sig-spike', () => new THREE.ConeGeometry(0.2, 1, 5));
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  const spikes: { mesh: THREE.Mesh; h: number; delay: number }[] = [];
  for (let ring = 0; ring < 2; ring++) {
    const r = e.radius * (0.45 + ring * 0.4), count = 7 + ring * 4;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + ring * 0.3;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      mesh.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
      mesh.scale.set(1, 0.001, 1);
      group.add(mesh);
      spikes.push({ mesh, h: rand(0.6, 1.1) * (1.1 - ring * 0.3), delay: ring * 0.08 });
    }
  }
  ctx.push(group, 1.1, (_obj, _dt, k) => {
    for (const s of spikes) {
      const t = (k * 1.1 - s.delay) / 1;
      const up = t <= 0 ? 0 : t < 0.15 ? t / 0.15 : t > 0.7 ? Math.max(0, 1 - (t - 0.7) / 0.3) : 1;
      s.mesh.scale.set(1, Math.max(0.001, up * s.h), 1);
      s.mesh.position.y = up * s.h * 0.5 - 0.05;
    }
  });
};

/** Tremor Line: the deck splits along the path, rock popping up behind it. */
const tremorLine: AbilityEffects = {
  trail: (ctx, p, dt) => {
    const g = ground(ctx, p.pos.x, p.pos.z);
    if (Math.random() < dt * 14) decal(ctx, 'crack', p.pos.x, p.pos.z, 0.45, { y: g + 0.03, life: 1.6 });
    if (Math.random() < dt * 30) debris(ctx.particles, p.pos.x, g + 0.1, p.pos.z, 2, 3, ROCK, { dir: new THREE.Vector3(0, 1, 0), spread: 0.4, size: 0.08 });
    if (Math.random() < dt * 10) dust(ctx.particles, p.pos.x, g, p.pos.z, 1, 0.3, { size: 0.6, speed: 0.5, rise: 0.3, life: 0.9, alpha: 0.45 });
  },
  end: (ctx, x, y, z) => rockBreak(ctx, x, y, z, 1.1, true),
};

/** Quicksand: the deck turns to sand and swirls. */
const quicksand: AbilityEffects = {
  trail: (ctx, p, dt) => { if (Math.random() < dt * 16) dust(ctx.particles, p.pos.x, p.height, p.pos.z, 1, 0.2, { size: 0.4, speed: 0.3, rise: 0.1, life: 0.6, alpha: 0.4, color: SAND }); },
  end: (ctx, x, _y, z) => {
    const g = ground(ctx, x, z);
    decal(ctx, 'swirl', x, z, 1.6, { y: g + 0.03, life: 3, color: SAND });
    for (let i = 0; i < scaled(30); i++) {
      const a = Math.random() * TAU, r = rand(0.3, 1.6);
      ctx.particles.emit({ x: x + Math.cos(a) * r, y: g + 0.06, z: z + Math.sin(a) * r, life: rand(0.8, 1.4), size: rand(0.2, 0.45), endSize: 0.1,
        swirl: 3, swirlX: x, swirlZ: z, swirlPull: -0.5, sprite: SPRITE.PUFF, ramp: RAMP.DUST, color: SAND, alpha: 0.6, blend: BLEND.ALPHA });
    }
  },
};

/** Landslide: a mountainside rolling over the deck. */
const landslide: AbilityEffects = {
  trail: (ctx, p, dt) => {
    const g = ground(ctx, p.pos.x, p.pos.z);
    if (Math.random() < dt * 24) dust(ctx.particles, p.pos.x, g, p.pos.z, 2, p.radius, { size: 1.2, speed: 0.8, rise: 0.6, life: 1.5, alpha: 0.6 });
    if (Math.random() < dt * 20) debris(ctx.particles, p.pos.x, p.height, p.pos.z, 2, 4, ROCK, { size: 0.15 });
  },
  end: (ctx, x, y, z) => { rockBreak(ctx, x, y, z, 2, true); shockRing(ctx.particles, x, ground(ctx, x, z) + 0.1, z, 2.4, 0.5, SAND, 0.5); },
};

/* ================================================================== */
/* AIR                                                                 */
/* ================================================================== */

/** Air Blast: the palm sweep pushes out a ring of air that keeps rippling. */
const airBlast: AbilityEffects = {
  release: (ctx, a) => { const at = front(a); windPop(ctx, at.x, at.y, at.z, 0.6, aim(a)); },
  trail: (ctx, p, dt) => {
    if (Math.random() < dt * 14) shockRing(ctx.particles, p.pos.x, p.height, p.pos.z, p.radius * 1.4, 0.2, 0xffffff, 0.22);
    if (Math.random() < dt * 40) windStreaks(ctx.particles, p.pos.x, p.height, p.pos.z, heading(p).negate().clone(), 1, 4, p.radius, p.radius, 0.25, 0.45);
  },
  end: (ctx, x, y, z) => windPop(ctx, x, y, z, 0.9),
};

/** Air Shield: wind wound round the body. */
const airShield: AbilityEffects = {
  cast: (ctx, a) => { tornado(ctx.particles, a.x, a.y + 0.1, a.z, 0.9, 2.2, 60, Math.max(0.4, a.seconds + 0.3), { spin: 9, streakAlpha: 0.4 }); },
  release: (ctx, a) => { shockRing(ctx.particles, a.x, a.y + 1.1, a.z, 1.1, 0.3, 0xffffff, 0.35); },
};

/** Dust Devil: a little tornado skating across the deck. */
const dustDevil: AbilityEffects = {
  trail: (ctx, p, dt) => {
    if (Math.random() < dt * 10) tornado(ctx.particles, p.pos.x, ground(ctx, p.pos.x, p.pos.z), p.pos.z, p.radius * 1.4, 1.6, 10, 0.4, { spin: 12, dustColor: SAND });
  },
  end: (ctx, x, y, z) => { windPop(ctx, x, y, z, 0.8); dust(ctx.particles, x, ground(ctx, x, z), z, 6, 0.5, { size: 0.7, speed: 2, rise: 0.6, life: 1, alpha: 0.5 }); },
};

/** Gale Lance: a needle of compressed air, with a corkscrew of streaks round it. */
const galeLance: AbilityEffects = {
  release: (ctx, a) => {
    const at = front(a), dir = aim(a);
    windStreaks(ctx.particles, at.x, at.y, at.z, dir, 16, 18, 0.12, 0.12, 0.3, 0.6);
    shockRing(ctx.particles, at.x, at.y, at.z, 0.4, 0.18, 0xffffff, 0.45);
  },
  trail: (ctx, p) => {
    const d = heading(p);
    side.set(-d.z, 0, d.x);
    const t = performance.now() / 30 + p.id;
    for (let s = 0; s < 2; s++) {
      const a = t + s * Math.PI, r = p.radius * 0.9;
      ctx.ribbons?.follow(`gl${p.id}-${s}`, p.pos.x + side.x * Math.cos(a) * r, p.height + Math.sin(a) * r, p.pos.z + side.z * Math.cos(a) * r, { element: 'air', width: 0.03, life: 0.14, opacity: 0.7 });
    }
  },
  end: (ctx, x, y, z) => windPop(ctx, x, y, z, 0.7),
};

/** Twister Parade: tornadoes marching across the arena. */
const twisterParade: AbilityEffects = {
  trail: (ctx, p, dt) => {
    if (Math.random() < dt * 12) tornado(ctx.particles, p.pos.x, ground(ctx, p.pos.x, p.pos.z), p.pos.z, p.radius * 1.6, 3, 16, 0.5, { spin: 10, dustColor: SAND });
  },
  end: (ctx, x, y, z) => windPop(ctx, x, y, z, 1.4),
};

export const SIGNATURE_EFFECTS: Record<string, AbilityEffects> = {
  fire_lance: fireLance,
  ember_spray: emberSpray,
  hook_flare: hookFlare,
  flame_jet: flameJet,
  comet_kick: cometKick,
  lava_mortar: lavaMortar,
  flare_volley: flareVolley,
  firecracker_string: firecracker,
  meteor_shower: meteorShower,

  tide_bolt: tideBolt,
  eel_shot: eelShot,
  hail_burst: hailBurst,
  puddle_bomb: puddleBomb,
  geyser_shot: geyserShot,
  undertow,
  frost_mine: frostMine,
  tsunami_wall: tsunamiWall,
  hailstorm,

  stone_disc: stoneDisc,
  pebble_spray: pebbles,
  skipping_stones: skipping,
  earth_wall: earthWall,
  disc_barrage: pebbles,
  seismic_slam: { aoe: seismicSlam },
  tremor_line: tremorLine,
  quicksand,
  landslide,

  air_blast: airBlast,
  air_shield: airShield,
  dust_devil: dustDevil,
  gale_lance: galeLance,
  twister_parade: twisterParade,
};
