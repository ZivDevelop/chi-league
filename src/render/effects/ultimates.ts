import { liquid, sandstone } from './substances';
import { spray } from './emitters';
/**
 * THE LEAGUE ULTIMATES' EFFECTS.
 *
 * The eight ultimates built for the pro-bending deck are all thrown bodies, and
 * a thrown body on its own reads as "a big version of a normal shot". What sells
 * an ultimate is the WHOLE arc: a windup you can read from the stands (it is the
 * dodge cue), a burst on release, a body dressed like nothing else in the kit,
 * a trail that marks the lane it owns, and a finale when it dies.
 *
 * Each stage is optional per ability; see the hooks in ./types.
 */
import * as THREE from 'three';
import type { Projectile } from '@/sim/types';
import { yawToDir } from '@/sim/vec';
import { fire, paletteOf } from '../materials';
import { setOpacity, type AbilityEffects, type Anchor, type EffectContext } from './types';

const FIRE = paletteOf('fire');
const WATER = paletteOf('water');
const EARTH = paletteOf('earth');
const AIR = paletteOf('air');

const flatRing = (inner: number, outer: number, color: number, opacity: number, segments = 48): THREE.Mesh => {
  const geo = new THREE.RingGeometry(inner, outer, segments);
  geo.rotateX(-Math.PI / 2);
  return new THREE.Mesh(geo, fire(color, opacity));
};

/** A ring on the deck that races out and fades: the "something big just happened" beat. */
const groundWave = (ctx: EffectContext, x: number, z: number, radius: number, color: number, life = 0.6): void => {
  const ring = flatRing(0.85, 1, color, 0.85, 64);
  ring.position.set(x, 0.06, z);
  ctx.push(ring, life, (obj, _dt, k) => {
    obj.scale.setScalar(0.3 + radius * (1 - Math.pow(1 - k, 2.4)));
    setOpacity(obj, (1 - k) * 0.85);
  });
};

/** A flash of light at a point; the light pool picks it up for one bright beat. */
const flash = (ctx: EffectContext, x: number, y: number, z: number, color: number, power: number, size: number, life = 0.35): void => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(size * 0.5, 2), fire(0xffffff, 0.9)));
  g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(size, 2), fire(color, 0.45)));
  const light = new THREE.PointLight(color, power, size * 8, 2);
  g.add(light);
  ctx.push(g, life, (obj, _dt, k) => {
    obj.scale.setScalar(0.5 + k * 1.4);
    light.intensity = power * (1 - k) * (1 - k);
    setOpacity(obj, (1 - k) * (1 - k));
  });
};

const smoke = (ctx: EffectContext, x: number, y: number, z: number, radius: number, life: number, color = 0x2a2320): void => {
  const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, 2), fire(color, 0.45));
  puff.position.set(x, y, z);
  const rise = 0.5 + Math.random() * 0.6;
  ctx.push(puff, life, (obj, dt, k) => {
    obj.scale.setScalar(0.6 + k * 1.7);
    obj.position.y += rise * dt;
    setOpacity(obj, (1 - k) * 0.4);
  });
};

/** Something that follows the projectile's centre: a spinning ring, a halo. */
const spin = (holder: THREE.Object3D, name: string): void => { holder.userData.spin = [...(holder.userData.spin ?? []), name]; };

/* ------------------------------------------------------------------ */
/* FIRE                                                                */
/* ------------------------------------------------------------------ */

/** Phoenix Volley: wings of fire open behind the caster while they wind up. */
const phoenixCast = (ctx: EffectContext, a: Anchor & { seconds: number }): void => {
  const d = yawToDir(a.yaw);
  const wings = new THREE.Group();
  wings.position.set(a.x - d.x * 0.35, a.y + 1.35, a.z - d.z * 0.35);
  wings.rotation.y = -a.yaw;
  for (const side of [-1, 1]) {
    for (let f = 0; f < 6; f++) {
      // Each feather is a long flame blade fanned out from the shoulder blade.
      const len = 1.1 + f * 0.28;
      const geo = new THREE.ConeGeometry(0.16, len, 6, 1, true);
      geo.translate(0, len / 2, 0);
      const feather = new THREE.Mesh(geo, fire(f < 2 ? FIRE.mid : f < 4 ? FIRE.glow : 0xff2a08, 0.55));
      feather.rotation.z = side * (0.45 + f * 0.2);
      feather.userData.base = feather.rotation.z;
      feather.userData.side = side;
      wings.add(feather);
    }
  }
  const light = new THREE.PointLight(FIRE.glow, 40, 12, 2);
  wings.add(light);
  ctx.push(wings, a.seconds + 0.2, (obj, _dt, k) => {
    const open = Math.min(1, k * 1.6);
    obj.scale.setScalar(0.2 + open * 1.1);
    obj.children.forEach((c, i) => {
      if (c instanceof THREE.PointLight) { c.intensity = 18 + 40 * k; return; }
      c.rotation.z = (c.userData.base as number) + Math.sin(k * 18 + i) * 0.06 * (c.userData.side as number);
    });
    setOpacity(obj, k > 0.9 ? (1 - k) * 10 : 1);
  });
  ctx.embers(a.x, a.y + 1.4, a.z, 30, 4, a.seconds, FIRE.spark);
};

const phoenixRelease = (ctx: EffectContext, a: Anchor): void => {
  const d = yawToDir(a.yaw);
  flash(ctx, a.x + d.x * 0.9, a.y + 1.2, a.z + d.z * 0.9, FIRE.glow, 120, 0.9);
  groundWave(ctx, a.x, a.z, 5, FIRE.mid);
  ctx.embers(a.x + d.x, a.y + 1.2, a.z + d.z, 50, 11, 0.9, FIRE.spark);
};

/** Each fireball gets a pair of trailing flame streamers: a little phoenix. */
const phoenixDress = (holder: THREE.Group, p: Projectile): void => {
  for (const side of [-1, 1]) {
    const geo = new THREE.ConeGeometry(p.radius * 0.7, p.radius * 4, 6, 1, true);
    geo.rotateX(-Math.PI / 2);
    geo.translate(side * p.radius * 0.9, 0, p.radius * 2.2);
    const tail = new THREE.Mesh(geo, fire(FIRE.mid, 0.45));
    tail.rotation.y = side * 0.35;
    holder.add(tail);
  }
};

const fireTrail = (ctx: EffectContext, p: Projectile, dt: number): void => {
  if (Math.random() < dt * 22) smoke(ctx, p.pos.x, p.height, p.pos.z, p.radius * 0.7, 0.9);
  if (Math.random() < dt * 40) ctx.embers(p.pos.x, p.height, p.pos.z, 3, 2.5, 0.6, FIRE.spark);
};

const solarCast = (ctx: EffectContext, a: Anchor & { seconds: number }): void => {
  const d = yawToDir(a.yaw);
  // A sun gathering between the hands, with heat rings collapsing into it.
  const sun = new THREE.Group();
  sun.position.set(a.x + d.x * 1.1, a.y + 1.3, a.z + d.z * 1.1);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 3), fire(FIRE.core, 1));
  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 3), fire(FIRE.glow, 0.5));
  sun.add(core, shell, new THREE.PointLight(FIRE.glow, 60, 14, 2));
  ctx.push(sun, a.seconds + 0.05, (obj, _dt, k) => {
    obj.scale.setScalar(0.15 + k * 1.25 + Math.sin(k * 60) * 0.04);
    shell.rotation.set(k * 6, k * 9, 0);
  });
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.05, 8, 64), fire(FIRE.mid, 0.7));
    ring.position.copy(sun.position);
    ring.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    const delay = i * 0.2;
    ctx.push(ring, a.seconds, (obj, _dt, k) => {
      const t = Math.max(0, (k * a.seconds - delay) / (a.seconds - delay));
      obj.scale.setScalar(Math.max(0.01, 1 - t));
      obj.rotation.z += 0.08;
      setOpacity(obj, t > 0 ? 0.7 * Math.min(1, t * 4) : 0);
    });
  }
  // Heat haze on the deck under the caster.
  const scorch = flatRing(0.2, 2.2, FIRE.glow, 0.3);
  scorch.position.set(a.x, 0.05, a.z);
  ctx.push(scorch, a.seconds, (obj, _dt, k) => { obj.rotation.y = k * 4; setOpacity(obj, 0.35 * k); });
};

const solarRelease = (ctx: EffectContext, a: Anchor): void => {
  const d = yawToDir(a.yaw);
  flash(ctx, a.x + d.x * 1.4, a.y + 1.3, a.z + d.z * 1.4, FIRE.glow, 180, 1.6, 0.5);
  groundWave(ctx, a.x, a.z, 7, FIRE.glow, 0.8);
  for (let i = 0; i < 4; i++) smoke(ctx, a.x + (Math.random() - 0.5) * 2, 0.6, a.z + (Math.random() - 0.5) * 2, 0.9, 1.6);
};

/** The sun gets a corona of flares and two orbiting rings. */
const solarDress = (holder: THREE.Group, p: Projectile): void => {
  for (let i = 0; i < 2; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(p.radius * 1.35, 0.06, 8, 48), fire(i ? FIRE.mid : FIRE.core, 0.75));
    ring.name = `ult-ring${i}`;
    ring.rotation.x = i ? 1.1 : -0.6;
    holder.add(ring);
    spin(holder, ring.name);
  }
  const flares = new THREE.Group();
  flares.name = 'ult-flares';
  for (let i = 0; i < 10; i++) {
    const geo = new THREE.ConeGeometry(0.16, p.radius * 0.9, 5);
    geo.translate(0, p.radius * 1.15, 0);
    const flare = new THREE.Mesh(geo, fire(FIRE.mid, 0.6));
    flare.rotation.z = (i / 10) * Math.PI * 2;
    flares.add(flare);
  }
  holder.add(flares);
  spin(holder, flares.name);
  holder.add(new THREE.PointLight(FIRE.glow, 50, 10, 2));
};

const solarTrail = (ctx: EffectContext, p: Projectile, dt: number): void => {
  fireTrail(ctx, p, dt);
  // Scorch the lane it rolls down.
  if (Math.random() < dt * 14) {
    const mark = flatRing(0, p.radius * 0.9, 0x1a0d06, 0.45, 20);
    (mark.material as THREE.Material).blending = THREE.NormalBlending;
    mark.position.set(p.pos.x, 0.03, p.pos.z);
    ctx.push(mark, 1.4, (obj, _dt, k) => setOpacity(obj, (1 - k) * 0.45));
  }
};

const fireEnd = (ctx: EffectContext, x: number, y: number, z: number, big: boolean): void => {
  flash(ctx, x, y, z, FIRE.glow, big ? 140 : 60, big ? 1.8 : 0.9, 0.45);
  groundWave(ctx, x, z, big ? 5 : 2.6, FIRE.mid);
  ctx.embers(x, y, z, big ? 50 : 18, big ? 10 : 7, 1, FIRE.spark);
  smoke(ctx, x, y, z, big ? 1.4 : 0.7, 1.6);
};

/* ------------------------------------------------------------------ */
/* WATER                                                               */
/* ------------------------------------------------------------------ */

/** Glacier Spear: a crown of ice spikes grows out of the deck around the caster. */
const glacierCast = (ctx: EffectContext, a: Anchor & { seconds: number }): void => {
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * Math.PI * 2;
    const h = 0.9 + Math.random() * 1.1;
    const geo = new THREE.ConeGeometry(0.22, h, 5);
    geo.translate(0, h / 2, 0);
    const spike = new THREE.Mesh(geo, fire(i % 2 ? WATER.core : WATER.mid, 0.7));
    spike.position.set(a.x + Math.cos(ang) * 1.5, 0, a.z + Math.sin(ang) * 1.5);
    spike.rotation.set(Math.sin(ang) * 0.3, 0, -Math.cos(ang) * 0.3);
    const delay = (i / 9) * 0.4;
    ctx.push(spike, a.seconds + 0.5, (obj, _dt, k) => {
      const t = k * (a.seconds + 0.5);
      const grow = THREE.MathUtils.clamp((t - delay) / 0.35, 0, 1);
      obj.scale.set(1, Math.max(0.01, grow), 1);
      setOpacity(obj, t > a.seconds ? Math.max(0, 1 - (t - a.seconds) / 0.5) * 0.8 : 0.8);
    });
  }
  const mist = flatRing(0.4, 2.1, WATER.core, 0.25);
  mist.position.set(a.x, 0.05, a.z);
  ctx.push(mist, a.seconds, (obj, _dt, k) => { obj.rotation.y = -k * 3; setOpacity(obj, 0.3 * k); });
  // The spear itself forming in the hand, long and thin.
  const d = yawToDir(a.yaw);
  const geo = new THREE.ConeGeometry(0.18, 2.6, 6);
  geo.rotateX(-Math.PI / 2);
  const spear = new THREE.Mesh(geo, fire(WATER.core, 0.85));
  spear.position.set(a.x + d.x * 0.8, a.y + 1.5, a.z + d.z * 0.8);
  spear.rotation.y = -a.yaw + Math.PI;
  ctx.push(spear, a.seconds, (obj, _dt, k) => { obj.scale.set(0.3 + k * 0.7, 0.3 + k * 0.7, Math.max(0.01, k)); });
};

const glacierRelease = (ctx: EffectContext, a: Anchor): void => {
  const d = yawToDir(a.yaw);
  flash(ctx, a.x + d.x * 0.9, a.y + 1.3, a.z + d.z * 0.9, WATER.mid, 110, 0.9);
  groundWave(ctx, a.x, a.z, 4.5, WATER.core);
  ctx.embers(a.x + d.x, a.y + 1.3, a.z + d.z, 40, 9, 0.8, WATER.spark);
};

/** The spear: a long ice lance with a frosted halo and spiralling rime. */
const glacierDress = (holder: THREE.Group, p: Projectile): void => {
  const geo = new THREE.ConeGeometry(p.radius * 0.55, p.radius * 6, 6);
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, p.radius * 2.2);
  holder.add(new THREE.Mesh(geo, fire(WATER.core, 0.7)));
  const halo = new THREE.Mesh(new THREE.TorusGeometry(p.radius * 1.2, 0.05, 6, 32), fire(WATER.mid, 0.7));
  halo.name = 'ult-halo';
  holder.add(halo);
  spin(holder, halo.name);
  holder.add(new THREE.PointLight(WATER.mid, 40, 9, 2));
};

const waterTrail = (ctx: EffectContext, p: Projectile, dt: number): void => {
  if (Math.random() < dt * 45) ctx.embers(p.pos.x, p.height, p.pos.z, 3, 3, 0.7, WATER.spark);
  if (Math.random() < dt * 12) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(p.radius * 1.1, 0.04, 6, 32), fire(WATER.core, 0.5));
    ring.position.set(p.pos.x, p.height, p.pos.z);
    ring.rotation.y = Math.atan2(p.vel.x, p.vel.z);
    ctx.push(ring, 0.5, (obj, _dt, k) => { obj.scale.setScalar(1 + k * 1.5); setOpacity(obj, (1 - k) * 0.5); });
  }
};

/** Triple Tide: the deck floods around the caster and a column of water climbs. */
const tideCast = (ctx: EffectContext, a: Anchor & { seconds: number }): void => {
  const column = new THREE.Group();
  column.position.set(a.x, 0, a.z);
  for (let i = 0; i < 3; i++) {
    const geo = new THREE.CylinderGeometry(1.1 - i * 0.25, 1.4 - i * 0.25, 3.2, 24, 1, true);
    geo.translate(0, 1.6, 0);
    const layer = new THREE.Mesh(geo, liquid(0.34 + i * 0.1));
    column.add(layer);
  }
  ctx.push(column, a.seconds + 0.25, (obj, _dt, k) => {
    obj.scale.set(1, Math.max(0.01, Math.min(1, k * 1.5)), 1);
    obj.children.forEach((c, i) => { c.rotation.y = k * (5 + i * 3) * (i % 2 ? -1 : 1); });
    setOpacity(obj, k > 0.85 ? (1 - k) / 0.15 : 1);
  });
  const pool = flatRing(0, 2.6, WATER.glow, 0.35, 40);
  pool.position.set(a.x, 0.04, a.z);
  ctx.push(pool, a.seconds + 0.6, (obj, _dt, k) => { obj.scale.setScalar(Math.min(1, k * 3)); setOpacity(obj, (1 - k) * 0.4); });
  spray(ctx.particles,a.x,a.y+2.4,a.z,25,3.5,WATER.spark,{size:0.1});
};

const tideRelease = (ctx: EffectContext, a: Anchor): void => {
  groundWave(ctx, a.x, a.z, 6, WATER.mid, 0.7);
  spray(ctx.particles,a.x,a.y+1.5,a.z,36,7,WATER.spark,{size:0.12});
  flash(ctx, a.x, a.y + 1.2, a.z, WATER.mid, 80, 1.1);
};

/** Each wave gets a curling foam crest. */
const tideDress = (holder: THREE.Group, p: Projectile): void => {
  const crest = new THREE.Mesh(new THREE.TorusGeometry(p.radius * 1.05, p.radius * 0.18, 8, 32, Math.PI), fire(WATER.core, 0.6));
  crest.rotation.y = Math.PI / 2;
  crest.position.y = p.radius * 0.2;
  holder.add(crest);
};

const tideTrail = (ctx: EffectContext, p: Projectile, dt: number): void => {
  waterTrail(ctx, p, dt);
  // A wet sheen left on the deck behind every wave.
  if (Math.random() < dt * 16) {
    const wet = flatRing(0, p.radius * 1.1, WATER.glow, 0.3, 20);
    wet.position.set(p.pos.x, 0.03, p.pos.z);
    ctx.push(wet, 1.1, (obj, _dt, k) => setOpacity(obj, (1 - k) * 0.3));
  }
};

const waterEnd = (ctx: EffectContext, x: number, y: number, z: number, big: boolean): void => {
  spray(ctx.particles,x,y,z,big ? 36 : 18,big ? 7 : 4,WATER.spark,{size:0.11});
  groundWave(ctx, x, z, big ? 4.5 : 2.6, WATER.core);
  flash(ctx, x, y, z, WATER.mid, big ? 90 : 40, big ? 1.2 : 0.7, 0.35);
};

/* ------------------------------------------------------------------ */
/* EARTH                                                               */
/* ------------------------------------------------------------------ */

const rock = (size: number): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), sandstone(Math.random() < 0.5 ? 0x8a6a44 : 0x6e5434));
  m.castShadow = true;
  return m;
};

/** Avalanche: five boulders tear out of the deck and hover in front of the caster. */
const avalancheCast = (ctx: EffectContext, a: Anchor & { seconds: number }): void => {
  const d = yawToDir(a.yaw);
  const right = { x: -d.z, z: d.x };
  for (let i = 0; i < 5; i++) {
    const off = (i - 2) * 0.95;
    const stone = rock(0.42);
    const bx = a.x + d.x * 1.2 + right.x * off;
    const bz = a.z + d.z * 1.2 + right.z * off;
    const peak = 1.1 + Math.abs(i - 2) * 0.12;
    const delay = Math.abs(i - 2) * 0.12;
    stone.position.set(bx, 0, bz);
    ctx.push(stone, a.seconds, (obj, _dt, k) => {
      const t = THREE.MathUtils.clamp((k * a.seconds - delay) / 0.45, 0, 1);
      obj.position.y = peak * (1 - Math.pow(1 - t, 3)) + Math.sin(k * 30 + i) * 0.03 * t;
      obj.rotation.set(k * 3 + i, k * 2, 0);
      obj.visible = t > 0;
    });
    // A pit where each one was torn out.
    const pit = flatRing(0, 0.5, 0x2b1d10, 0.6, 12);
    (pit.material as THREE.Material).blending = THREE.NormalBlending;
    pit.position.set(bx, 0.03, bz);
    ctx.push(pit, a.seconds + 1.2, (obj, _dt, k) => setOpacity(obj, Math.min(1, k * 6) * (1 - k) * 0.6));
    ctx.embers(bx, 0.2, bz, 6, 3, 0.6, EARTH.spark);
  }
};

const earthRelease = (ctx: EffectContext, a: Anchor, size: number): void => {
  const d = yawToDir(a.yaw);
  groundWave(ctx, a.x + d.x, a.z + d.z, size, EARTH.mid, 0.6);
  ctx.embers(a.x + d.x, 0.4, a.z + d.z, 40, 7, 1, EARTH.spark);
  for (let i = 0; i < 3; i++) smoke(ctx, a.x + d.x * (1 + i * 0.5), 0.5, a.z + d.z * (1 + i * 0.5), 0.8, 1.4, 0x7a6448);
};

/** Mountain Ram: the deck heaves; a wall of slabs rises in a ring, then the house-sized slab. */
const ramCast = (ctx: EffectContext, a: Anchor & { seconds: number }): void => {
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.4, 0.25), sandstone(0x7a5c3a));
    slab.position.set(a.x + Math.cos(ang) * 2, -0.7, a.z + Math.sin(ang) * 2);
    slab.rotation.set(0.3 * Math.cos(ang), -ang + Math.PI / 2, 0.3 * Math.sin(ang));
    ctx.push(slab, a.seconds + 0.3, (obj, _dt, k) => {
      const up = Math.min(1, k * 2.5);
      obj.position.y = -0.7 + up * 0.75 + (k > 0.85 ? -(k - 0.85) * 5 : 0);
    });
  }
  const d = yawToDir(a.yaw);
  const slab = rock(1.1);
  slab.scale.set(1.2, 0.9, 1.3);
  slab.position.set(a.x + d.x * 1.8, -1, a.z + d.z * 1.8);
  ctx.push(slab, a.seconds, (obj, _dt, k) => {
    obj.position.y = -1 + Math.min(1, k * 1.4) * 1.75 + Math.sin(k * 70) * 0.03;
    obj.rotation.y = k * 0.6;
  });
  // The deck shudders: dust keeps spitting out of the cracks.
  for (let i = 0; i < 6; i++) ctx.embers(a.x + d.x * 1.8, 0.2, a.z + d.z * 1.8, 5, 3 + i, 0.4 + i * 0.15, EARTH.spark);
  groundWave(ctx, a.x, a.z, 3.5, EARTH.glow, a.seconds);
};

/** Debris orbiting a boulder so it reads as a landslide, not a thrown rock. */
const earthDress = (holder: THREE.Group, p: Projectile): void => {
  const orbit = new THREE.Group();
  orbit.name = 'ult-orbit';
  const n = p.radius > 1 ? 9 : 4;
  for (let i = 0; i < n; i++) {
    const chip = rock(p.radius * 0.18);
    const ang = (i / n) * Math.PI * 2;
    chip.position.set(Math.cos(ang) * p.radius * 1.35, Math.sin(ang * 2) * p.radius * 0.4, Math.sin(ang) * p.radius * 1.35);
    orbit.add(chip);
  }
  holder.add(orbit);
  spin(holder, orbit.name);
};

const earthTrail = (ctx: EffectContext, p: Projectile, dt: number): void => {
  if (Math.random() < dt * (p.radius > 1 ? 26 : 10)) smoke(ctx, p.pos.x, 0.4, p.pos.z, p.radius * 0.6, 1.2, 0x7a6448);
  if (p.radius > 1 && Math.random() < dt * 20) {
    // The furrow it ploughs down the lane.
    const groove = new THREE.Mesh(new THREE.BoxGeometry(p.radius * 1.4, 0.04, 0.5), sandstone(0x2f2114));
    groove.position.set(p.pos.x, 0.03, p.pos.z);
    groove.rotation.y = Math.atan2(p.vel.x, p.vel.z);
    ctx.push(groove, 2, (obj, _dt, k) => setOpacity(obj, 1 - k * k));
    ctx.embers(p.pos.x, 0.2, p.pos.z, 4, 4, 0.6, EARTH.spark);
  }
};

const earthEnd = (ctx: EffectContext, x: number, y: number, z: number, big: boolean): void => {
  groundWave(ctx, x, z, big ? 5 : 2.4, EARTH.mid);
  ctx.embers(x, Math.max(0.3, y), z, big ? 50 : 20, big ? 9 : 6, 1.1, EARTH.spark);
  for (let i = 0; i < (big ? 6 : 2); i++) {
    const chunk = rock(big ? 0.35 : 0.2);
    const vx = (Math.random() - 0.5) * 9;
    const vz = (Math.random() - 0.5) * 9;
    let vy = 5 + Math.random() * 4;
    chunk.position.set(x, Math.max(0.4, y), z);
    ctx.push(chunk, 1.1, (obj, dt, k) => {
      vy -= 18 * dt;
      obj.position.x += vx * dt; obj.position.z += vz * dt;
      obj.position.y = Math.max(0.15, obj.position.y + vy * dt);
      obj.rotation.x += dt * 6;
      if (k > 0.7) obj.scale.setScalar((1 - k) / 0.3);
    });
  }
  smoke(ctx, x, 0.6, z, big ? 1.3 : 0.7, 1.6, 0x7a6448);
};

/* ------------------------------------------------------------------ */
/* AIR                                                                 */
/* ------------------------------------------------------------------ */

/** A funnel of spiralling streamers. Used for the cyclone windup and its body. */
const funnel = (height: number, radius: number, color: number, opacity: number): THREE.Group => {
  const g = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * (0.35 + t * 0.8), 0.045, 6, 40, Math.PI * 1.5), fire(i % 2 ? AIR.core : color, opacity));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = t * height;
    ring.userData.speed = 9 - i * 1.2;
    g.add(ring);
  }
  return g;
};

const cycloneCast = (ctx: EffectContext, a: Anchor & { seconds: number }): void => {
  const twister = funnel(3.4, 1.6, AIR.mid, 0.75);
  twister.position.set(a.x, 0.05, a.z);
  ctx.push(twister, a.seconds + 0.15, (obj, _dt, k) => {
    obj.children.forEach((c) => { c.rotation.z += (c.userData.speed as number) * 0.016 * (1 + k * 2); });
    obj.scale.set(1 - k * 0.35, Math.min(1, k * 2), 1 - k * 0.35);
    setOpacity(obj, k > 0.9 ? (1 - k) * 10 : Math.min(1, k * 3));
  });
  // Dust and leaves sucked in off the deck.
  const debris = flatRing(1.2, 3.2, AIR.glow, 0.22, 40);
  debris.position.set(a.x, 0.05, a.z);
  ctx.push(debris, a.seconds, (obj, _dt, k) => { obj.scale.setScalar(1.2 - k * 0.8); obj.rotation.y += 0.1; setOpacity(obj, 0.25 * k); });
  ctx.embers(a.x, 0.3, a.z, 26, 3, a.seconds, AIR.spark);
};

const airRelease = (ctx: EffectContext, a: Anchor, wide: boolean): void => {
  const d = yawToDir(a.yaw);
  groundWave(ctx, a.x, a.z, wide ? 6 : 4.5, AIR.core, 0.5);
  flash(ctx, a.x + d.x, a.y + 1.2, a.z + d.z, AIR.glow, 70, 0.9, 0.3);
  // Pressure lines snapping forward along the throw.
  for (let i = 0; i < (wide ? 9 : 5); i++) {
    const spread = wide ? (i - 4) * 0.12 : (i - 2) * 0.05;
    const dir = yawToDir(a.yaw + spread);
    const geo = new THREE.CylinderGeometry(0.02, 0.02, 2.4, 4);
    geo.rotateX(Math.PI / 2);
    const streak = new THREE.Mesh(geo, fire(AIR.core, 0.8));
    streak.position.set(a.x + dir.x * 1.2, a.y + 0.9 + Math.random() * 0.6, a.z + dir.z * 1.2);
    streak.rotation.y = Math.atan2(dir.x, dir.z);
    ctx.push(streak, 0.35, (obj, dt, k) => {
      obj.position.x += dir.x * 30 * dt; obj.position.z += dir.z * 30 * dt;
      setOpacity(obj, (1 - k) * 0.8);
    });
  }
};

/** The cannon's body: a sideways tornado wrapped around the gust. */
const cycloneDress = (holder: THREE.Group, p: Projectile): void => {
  const t = funnel(p.radius * 3.2, p.radius * 1.2, AIR.mid, 0.55);
  t.name = 'ult-funnel';
  t.rotation.x = -Math.PI / 2;
  t.position.z = p.radius * 1.4;
  holder.add(t);
  spin(holder, t.name);
};

/** Sky Splitter: a fan of glowing blade arcs opens like a hand of cards. */
const splitterCast = (ctx: EffectContext, a: Anchor & { seconds: number }): void => {
  const d = yawToDir(a.yaw);
  const fan = new THREE.Group();
  fan.position.set(a.x + d.x * 0.6, a.y + 1.3, a.z + d.z * 0.6);
  fan.rotation.y = -a.yaw;
  for (let i = 0; i < 7; i++) {
    const blade = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.035, 6, 32, Math.PI * 0.7), fire(i % 2 ? AIR.core : AIR.mid, 0.8));
    blade.rotation.set(Math.PI / 2, 0, (i - 3) * 0.085 - Math.PI * 0.35 - Math.PI / 2);
    blade.userData.base = blade.rotation.z;
    blade.userData.i = i - 3;
    fan.add(blade);
  }
  ctx.push(fan, a.seconds, (obj, _dt, k) => {
    obj.children.forEach((c) => { c.rotation.z = (c.userData.base as number) + (c.userData.i as number) * 0.25 * Math.min(1, k * 1.5); });
    obj.scale.setScalar(0.3 + k * 0.9);
    obj.position.y = a.y + 1.3 + Math.sin(k * 40) * 0.02;
  });
  ctx.embers(a.x, a.y + 1.3, a.z, 24, 3.5, a.seconds, AIR.spark);
};

const airTrail = (ctx: EffectContext, p: Projectile, dt: number): void => {
  if (Math.random() < dt * 30) {
    const geo = new THREE.CylinderGeometry(0.015, 0.015, 1.4, 3);
    geo.rotateX(Math.PI / 2);
    const streak = new THREE.Mesh(geo, fire(AIR.core, 0.6));
    streak.position.set(p.pos.x + (Math.random() - 0.5) * p.radius * 2, p.height + (Math.random() - 0.5) * p.radius, p.pos.z + (Math.random() - 0.5) * p.radius * 2);
    streak.rotation.y = Math.atan2(p.vel.x, p.vel.z);
    ctx.push(streak, 0.3, (obj, _dt, k) => setOpacity(obj, (1 - k) * 0.6));
  }
};

const airEnd = (ctx: EffectContext, x: number, y: number, z: number, big: boolean): void => {
  groundWave(ctx, x, z, big ? 5 : 2.5, AIR.core, 0.45);
  ctx.embers(x, y, z, big ? 40 : 14, big ? 9 : 6, 0.7, AIR.spark);
  const burst = funnel(2.2, big ? 1.3 : 0.7, AIR.mid, 0.6);
  burst.position.set(x, 0.05, z);
  ctx.push(burst, 0.6, (obj, _dt, k) => {
    obj.children.forEach((c) => { c.rotation.z += (c.userData.speed as number) * 0.02; });
    obj.scale.setScalar(1 + k);
    setOpacity(obj, (1 - k) * 0.7);
  });
};

/* ------------------------------------------------------------------ */

export const ULTIMATE_EFFECTS: Record<string, AbilityEffects> = {
  phoenix_volley: {
    cast: phoenixCast, release: phoenixRelease, dress: phoenixDress, trail: fireTrail,
    end: (ctx, x, y, z) => fireEnd(ctx, x, y, z, false),
  },
  solar_ram: {
    cast: solarCast, release: solarRelease, dress: solarDress, trail: solarTrail,
    end: (ctx, x, y, z) => fireEnd(ctx, x, y, z, true),
  },
  glacier_spear: {
    cast: glacierCast, release: glacierRelease, dress: glacierDress, trail: waterTrail,
    end: (ctx, x, y, z) => waterEnd(ctx, x, y, z, true),
  },
  triple_tide: {
    cast: tideCast, release: tideRelease, dress: tideDress, trail: tideTrail,
    end: (ctx, x, y, z) => waterEnd(ctx, x, y, z, false),
  },
  avalanche: {
    cast: avalancheCast, release: (ctx, a) => earthRelease(ctx, a, 5), dress: earthDress, trail: earthTrail,
    end: (ctx, x, y, z) => earthEnd(ctx, x, y, z, false),
  },
  mountain_ram: {
    cast: ramCast, release: (ctx, a) => earthRelease(ctx, a, 7), dress: earthDress, trail: earthTrail,
    end: (ctx, x, y, z) => earthEnd(ctx, x, y, z, true),
  },
  cyclone_cannon: {
    cast: cycloneCast, release: (ctx, a) => airRelease(ctx, a, false), dress: cycloneDress, trail: airTrail,
    end: (ctx, x, y, z) => airEnd(ctx, x, y, z, true),
  },
  sky_splitter: {
    cast: splitterCast, release: (ctx, a) => airRelease(ctx, a, true), trail: airTrail,
    end: (ctx, x, y, z) => airEnd(ctx, x, y, z, false),
  },
};
