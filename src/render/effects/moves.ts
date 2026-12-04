import { fireTrail } from './fire';
import { boulder } from './substances';
/**
 * BESPOKE MOVE EFFECTS — the anime pass.
 *
 * Twenty-two staples and trick moves that used to fall back to the generic
 * per-event effect now get their own cel-shaded read. Everything here is
 * presentation only: it reads the event or the projectile it is handed, adds
 * transients, particles, ribbons and decals, and never touches sim state.
 *
 * Shared language:
 *   - contact is a cross flash + spiky burst + star glints + speed lines (./cel);
 *   - fire leaves scorch, water leaves splash rings and puddles, earth leaves
 *     cracks and cartoon dust puffs, air leaves swirls and speed lines (./decals);
 *   - fast things drag a painted ribbon (./ribbon), which Vfx adds to every
 *     projectile and dash on its own.
 */
import * as THREE from 'three';
import type { Projectile } from '@/sim/types';
import { matter, paletteOf } from '../materials';
import { energy } from '../energy';
import { BLEND, RAMP, SPRITE } from '../particles';
import { celDrops, celHit, celPuffs, crossFlash, slashMark, speedBurst, starBurst, zapBolt } from './cel';
import { decal } from './decals';
import { debris, flames, flashLight, floorKick, glints, haze, mist, scaled, smoke, sparks, windStreaks } from './emitters';
import { fxPool } from './pool';
import { setOpacity, type AbilityEffects, type Anchor, type ChannelFrame, type DashFrame, type EffectContext } from './types';

const TAU = Math.PI * 2;
const FIRE = paletteOf('fire');
const WATER = paletteOf('water');
const EARTH = paletteOf('earth');
const AIR = paletteOf('air');
const v = new THREE.Vector3();
const v2 = new THREE.Vector3();
const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const ground = (ctx: EffectContext, x: number, z: number): number => ctx.groundAt?.(x, z) ?? 0;
const forward = (yaw: number, out = v): THREE.Vector3 => out.set(Math.sin(yaw), 0, -Math.cos(yaw));
/** Height of the hands above the feet, for release flashes off an Anchor. */
const HAND_Y = 1.25;
const handOf = (a: Anchor, reach = 0.6): THREE.Vector3 => {
  forward(a.yaw, v2);
  return v2.set(a.x + v2.x * reach, a.y + HAND_Y, a.z + v2.z * reach);
};
const flightDir = (p: Projectile, out = v): THREE.Vector3 => {
  out.set(p.vel.x, p.vy ?? 0, p.vel.z);
  return out.lengthSq() > 1e-6 ? out.normalize() : out.set(0, 0, -1);
};
const nearFloor = (ctx: EffectContext, x: number, y: number, z: number, within = 1.6): number | undefined => {
  const g = ground(ctx, x, z);
  return y - g < within ? g : undefined;
};

/* ------------------------------------------------------------------ */
/* pooled meshes used by several moves                                 */
/* ------------------------------------------------------------------ */

const ballGeo = (): THREE.BufferGeometry => new THREE.IcosahedronGeometry(1, 2);
const pillarGeo = (): THREE.BufferGeometry => {
  const g = new THREE.CylinderGeometry(0.55, 1, 1, 6, 1);
  g.translate(0, 0.5, 0);
  return g;
};
const ringGeo = (): THREE.BufferGeometry => {
  const g = new THREE.TorusGeometry(1, 0.08, 6, 40);
  g.rotateX(Math.PI / 2);
  return g;
};
const celBall = (color: number, key: string, opacity = 0.85): THREE.Mesh => {
  const m = fxPool.mesh('moves-ball', ballGeo, `moves-ball-${key}`, () => energy(0xffffff, opacity, { ink: true }));
  (m.material as THREE.MeshBasicMaterial).color.setHex(color);
  return m;
};
const celRing = (color: number, key: string, opacity = 0.8): THREE.Mesh => {
  const m = fxPool.mesh('moves-ring', ringGeo, `moves-ring-${key}`, () => energy(0xffffff, opacity));
  (m.material as THREE.MeshBasicMaterial).color.setHex(color);
  return m;
};

/* ------------------------------------------------------------------ */
/* shared bursts                                                       */
/* ------------------------------------------------------------------ */

const fireBurst = (ctx: EffectContext, x: number, y: number, z: number, scale: number, scorch = true): void => {
  const ps = ctx.particles;
  celHit(ps, x, y, z, scale, 'fire');
  flashLight(ctx, x, y, z, FIRE.glow, 40 * scale, 0.25, 8 + scale * 3);
  flames(ps, x, y, z, Math.round(8 * scale), 0.15 * scale, { speed: 3.4 * scale, rise: 1.4, size: 0.5 * scale, life: 0.4 });
  smoke(ps, x, y + 0.2, z, Math.round(2 + scale * 2), 0.2, { size: 0.6 * scale, rise: 1.2, speed: 0.5, life: 1.2, alpha: 0.55, delay: 0.08 });
  const g = scorch ? nearFloor(ctx, x, y, z) : undefined;
  if (g !== undefined) decal(ctx, 'scorch', x, z, 0.7 * scale, { y: g + 0.035 });
};

const iceShatter = (ctx: EffectContext, x: number, y: number, z: number, scale: number): void => {
  const ps = ctx.particles;
  crossFlash(ps, x, y, z, 0.6 * scale, 0xffffff, WATER.core, 0.09);
  starBurst(ps, x, y, z, 3 + scale * 3, 5 + scale * 2, 0xffffff, 0.14 + scale * 0.05);
  // Ice chips: hard, faceted, falling fast.
  const n = scaled(6 + scale * 6);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const s = rand(2, 5) * scale;
    ps.emit({ x, y, z, vx: Math.cos(a) * s, vy: rand(1.5, 4.5), vz: Math.sin(a) * s, life: rand(0.45, 0.8), size: rand(0.06, 0.12) * (0.7 + scale * 0.4), endSize: 0.03,
      rotation: Math.random() * TAU, spin: rand(-12, 12), gravity: 16, drag: 0.6, floor: 0.04,
      sprite: SPRITE.CHIP, ramp: RAMP.SOLID, color: Math.random() < 0.5 ? WATER.core : 0xe8fbff, blend: BLEND.ADD });
  }
  celDrops(ps, x, y, z, 4 + scale * 4, 3.5 * scale, WATER.mid, { size: 0.1 });
  mist(ps, x, y, z, 2, 0.2, 0xe6fbff, 0.7, 0.6 * scale, 0.6);
  const g = nearFloor(ctx, x, y, z);
  if (g !== undefined) decal(ctx, 'splash', x, z, 0.6 * scale, { y: g + 0.035, life: 0.45 });
};

const rockBurst = (ctx: EffectContext, x: number, y: number, z: number, scale: number, crack = true): void => {
  const ps = ctx.particles;
  const floor = ground(ctx,x,z);
  for(let i=0;i<scaled(3);i++){
    const part=boulder(rand(0.10,0.19)*scale);
    part.position.set(x,y,z);
    const angle=rand(0,TAU), speed=rand(1.5,4)*scale;
    let vy=rand(2,4);
    ctx.push(part,0.66,(obj,dt,k)=>{
      vy-=17*dt;
      if(obj.position.y>floor+0.05 || vy>0){
        obj.position.x+=Math.cos(angle)*speed*dt;
        obj.position.z+=Math.sin(angle)*speed*dt;
        obj.position.y=Math.max(floor+0.05,obj.position.y+vy*dt);
        obj.rotation.x+=dt*9;
      }
      if(k>0.7) obj.scale.multiplyScalar(Math.exp(-12*dt));
    });
  }
  debris(ps, x, y, z, Math.round(8 + scale * 6), 4 + scale * 2, 0x7a5a3a, { size: 0.1 + scale * 0.04 });
  const g = ground(ctx, x, z);
  celPuffs(ps, x, Math.max(g + 0.15, y - 0.4), z, Math.round(4 + scale * 3), 0.3 * scale, 0xcbb592, { size: 0.7 * scale, speed: 1.6 * scale, life: 0.9 });
  if (crack && y - g < 1.6) decal(ctx, 'crack', x, z, 0.8 * scale, { y: g + 0.035 });
};

const gustBurst = (ctx: EffectContext, x: number, y: number, z: number, scale: number, dir?: THREE.Vector3): void => {
  const ps = ctx.particles;
  celHit(ps, x, y, z, scale * 0.8, 'air');
  slashMark(ps, x, y, z, 0.9 * scale, 0xffffff);
  celPuffs(ps, x, y - 0.2, z, Math.round(3 + scale * 2), 0.25 * scale, 0xf4f8fb, { size: 0.5 * scale, speed: 2.4 * scale, life: 0.45, rise: 0.2, alpha: 0.7 });
  if (dir) speedBurst(ps, x, y, z, 6 * scale, 14, 0xffffff, { dir, spread: 0.5, life: 0.18 });
  const g = nearFloor(ctx, x, y, z, 1.4);
  if (g !== undefined) decal(ctx, 'swirl', x, z, 0.8 * scale, { y: g + 0.035, life: 0.6 });
};

/* ------------------------------------------------------------------ */
/* FIRE                                                                */
/* ------------------------------------------------------------------ */

const fireBolt: AbilityEffects = {
  release: (ctx, a) => {
    const h = handOf(a);
    crossFlash(ctx.particles, h.x, h.y, h.z, 0.45, FIRE.core, FIRE.mid, 0.07);
    speedBurst(ctx.particles, h.x, h.y, h.z, 5, 12, FIRE.core, { dir: forward(a.yaw), spread: 0.3, life: 0.12 });
  },
  trail: (ctx, p, dt) => {
    if (Math.random() < dt * 22) {
      ctx.particles.emit({ x: p.pos.x, y: p.height, z: p.pos.z, vx: (Math.random() - 0.5) * 1.5, vy: rand(0.3, 1.4), vz: (Math.random() - 0.5) * 1.5,
        life: 0.3, size: 0.12, endSize: 0.02, rotation: Math.random() * TAU, spin: rand(-8, 8), drag: 2,
        sprite: SPRITE.STAR, ramp: RAMP.EMBER, color: FIRE.spark, blend: BLEND.ADD });
    }
  },
  end: (ctx, x, y, z) => fireBurst(ctx, x, y, z, 0.8),
};

const blazeDash: AbilityEffects = {
  release: (ctx, a) => {
    const ps = ctx.particles;
    const back = forward(a.yaw).multiplyScalar(-1);
    flames(ps, a.x, a.y + 0.5, a.z, 14, 0.25, { dir: back, speed: 5, spread: 0.4, rise: 1, size: 0.7, life: 0.35 });
    sparks(ps,a.x,a.y+0.19,a.z,8,5,0.4,FIRE.spark,{dir:back,spread:0.3});
    decal(ctx, 'scorch', a.x, a.z, 0.9);
  },
  dash: (ctx, d) => {
    const ps = ctx.particles;
    const back = forward(d.yaw).multiplyScalar(-1);
    for (const side of [-1,1]) {
      const x=d.x+back.x*0.36+back.z*side*0.19, z=d.z+back.z*0.36-back.x*side*0.19;
      fireTrail(ctx,x,d.y+0.22,z,-back.x,-back.z,0.24,d.dt);
      flames(ps,x,d.y+0.22,z,d.dt*100,0.06,{dir:back,speed:7,spread:0.17,rise:0.35,size:0.50,life:0.38});
    }
    if (Math.random() < d.dt * 50) sparks(ps, d.x, d.y + 0.4, d.z, 2, 4, 0.5, FIRE.spark, { dir: back, spread: 0.6 });
    if (Math.random() < d.dt * 14) decal(ctx, 'scorch', d.x, d.z, 0.55, { y: d.ground + 0.035, life: 1.6 });
  },
};

const heatWave: AbilityEffects = {
  release: (ctx, a) => {
    const h = handOf(a, 0.9);
    const ps = ctx.particles;
    crossFlash(ps, h.x, h.y, h.z, 0.9, FIRE.core, FIRE.mid, 0.1);
    flames(ps, h.x, h.y, h.z, 16, 0.4, { dir: forward(a.yaw), speed: 6, spread: 0.6, rise: 0.8, size: 0.8, life: 0.3 });
  },
  trail: (ctx, p, dt) => {
    const ps = ctx.particles;
    const d = flightDir(p);
    const side = v2.set(-d.z, 0, d.x).normalize();
    // A wall of shimmering heat: flame tongues along the bottom edge of the
    // wave's full width, haze above, stars kicked out of its face.
    const n = scaled(dt * 70 * p.radius);
    for (let i = 0; i < n; i++) {
      const s = (Math.random() - 0.5) * 2 * p.radius;
      flames(ps, p.pos.x + side.x * s, Math.max(0.2, p.height - p.radius * 0.6), p.pos.z + side.z * s, 1, 0.05, { speed: 0.6, rise: 2.2, size: 0.45 + p.radius * 0.25, life: 0.35 });
    }
    if (Math.random() < dt * 14) haze(ps, p.pos.x, p.height, p.pos.z, 1, p.radius * 0.8, p.radius * 2, 0.5, 0.8);
    if (Math.random() < dt * 9) {
      const g = ground(ctx, p.pos.x, p.pos.z);
      if (p.height - g < 1.6) decal(ctx, 'scorch', p.pos.x, p.pos.z, p.radius * 0.9, { y: g + 0.035, life: 1.4 });
    }
  },
  end: (ctx, x, y, z) => {
    fireBurst(ctx, x, y, z, 1.2);
    haze(ctx.particles, x, y, z, 3, 0.8, 2, 0.8, 1);
  },
};

/** Per-fighter channel memory: when each bolt last re-struck, ribbon phase. */
const channelState = new Map<string, { strike: number; ember: number }>();
const stateOf = (key: string) => {
  let s = channelState.get(key);
  if (!s) channelState.set(key, (s = { strike: 0, ember: 0 }));
  return s;
};

const dragonBreath: AbilityEffects = {
  channel: (ctx, c) => {
    // Drawn ON TOP of the generic flame jet: two dragon ribbons coiling around
    // the stream's axis, cel stars spat out of it, and a scorch where it lands.
    const ps = ctx.particles;
    const side = v2.set(-c.dir.z, 0, c.dir.x).normalize();
    const up = new THREE.Vector3().crossVectors(side, c.dir).normalize();
    if (ctx.ribbons) {
      for (let r = 0; r < 2; r++) {
        // Each ribbon head runs down the stream and wraps back to the hands.
        const phase = ((c.t * 1.6 + r * 0.5) % 1);
        const dist = phase * c.range * 0.9;
        const ang = c.t * 9 + r * Math.PI;
        const rad = 0.25 + (c.radius * 0.55) * phase;
        const key = `db-${c.fighter}-${r}-${Math.floor(c.t * 1.6 + r * 0.5)}`;
        ctx.ribbons.follow(key,
          c.ox + c.dir.x * dist + (side.x * Math.cos(ang) + up.x * Math.sin(ang)) * rad,
          c.oy + c.dir.y * dist + (side.y * Math.cos(ang) + up.y * Math.sin(ang)) * rad,
          c.oz + c.dir.z * dist + (side.z * Math.cos(ang) + up.z * Math.sin(ang)) * rad,
          { element: 'fire', width: 0.22 + phase * 0.25, life: 0.22, core: FIRE.core, mid: FIRE.mid, edge: 0xd2341a });
      }
    }
    const st = stateOf(`db${c.fighter}`);
    st.ember += c.dt * 40;
    while (st.ember >= 1) {
      st.ember -= 1;
      const t = Math.random();
      ps.emit({ x: c.ox + c.dir.x * c.range * t, y: c.oy + c.dir.y * c.range * t, z: c.oz + c.dir.z * c.range * t,
        vx: (Math.random() - 0.5) * 4 + c.dir.x * 3, vy: rand(0.5, 3), vz: (Math.random() - 0.5) * 4 + c.dir.z * 3,
        life: 0.4, size: 0.18, endSize: 0.03, rotation: Math.random() * TAU, spin: rand(-9, 9), drag: 2.5, gravity: -1,
        sprite: SPRITE.STAR, ramp: RAMP.EMBER, color: FIRE.spark, blend: BLEND.ADD });
    }
    if (Math.random() < c.dt * 8) {
      const t = 0.55 + Math.random() * 0.45;
      decal(ctx, 'scorch', c.ox + c.dir.x * c.range * t, c.oz + c.dir.z * c.range * t, c.radius * 0.6, { y: c.ground + 0.035, life: 2 });
    }
  },
};

const LIGHTNING_CORE = 0xffffff;
const LIGHTNING_GLOW = 0x8fd2ff;

const lightningBreath: AbilityEffects = {
  channel: (ctx, c) => {
    const ps = ctx.particles;
    const st = stateOf(`lb${c.fighter}`);
    st.strike -= c.dt;
    if (st.strike <= 0) {
      // Re-strike: a fresh jagged channel every few frames, so it crawls.
      st.strike = 0.045;
      const ex = c.ox + c.dir.x * c.range, ey = c.oy + c.dir.y * c.range, ez = c.oz + c.dir.z * c.range;
      zapBolt(ctx, c.ox, c.oy, c.oz, ex, ey, ez, LIGHTNING_CORE, LIGHTNING_GLOW, { segments: 12, jitter: 0.7, width: 0.09, life: 0.06 });
      // One or two forks splitting off toward the cone's edge.
      const forks = Math.random() < 0.6 ? 2 : 1;
      for (let f = 0; f < forks; f++) {
        const t = rand(0.3, 0.75);
        const fx = c.ox + c.dir.x * c.range * t, fy = c.oy + c.dir.y * c.range * t, fz = c.oz + c.dir.z * c.range * t;
        const reach = c.range * rand(0.2, 0.35);
        const spread = c.radius * rand(0.4, 0.9) * (Math.random() < 0.5 ? -1 : 1);
        const sx = -c.dir.z, sz = c.dir.x;
        zapBolt(ctx, fx, fy, fz, fx + c.dir.x * reach + sx * spread, fy + rand(-0.6, 0.6), fz + c.dir.z * reach + sz * spread,
          0xe6f6ff, LIGHTNING_GLOW, { segments: 5, jitter: 0.45, width: 0.05, life: 0.06 });
      }
      // The splash where it lands.
      starBurst(ps, ex, ey, ez, 2, 6, 0xe6f6ff, 0.18, 0.2);
      if (Math.random() < 0.5) flashLight(ctx, c.ox + c.dir.x * c.range * 0.4, c.oy, c.oz + c.dir.z * c.range * 0.4, LIGHTNING_GLOW, 60, 0.06, c.range * 1.4);
    }
    // A crackling ball at the hands.
    if (Math.random() < c.dt * 30) {
      ps.emit({ x: c.ox, y: c.oy, z: c.oz, life: 0.07, size: rand(0.35, 0.55), endSize: 0.2, rotation: Math.random() * TAU,
        sprite: Math.random() < 0.5 ? SPRITE.CROSS : SPRITE.BURST, ramp: RAMP.FLASH, color: LIGHTNING_CORE, blend: BLEND.ADD });
    }
    return true;
  },
};

/* ------------------------------------------------------------------ */
/* WATER                                                               */
/* ------------------------------------------------------------------ */

const iceNeedles: AbilityEffects = {
  release: (ctx, a) => {
    const h = handOf(a);
    glints(ctx.particles, h.x, h.y, h.z, 3, 2, 0xffffff);
    speedBurst(ctx.particles, h.x, h.y, h.z, 4, 14, 0xe8fbff, { dir: forward(a.yaw), spread: 0.25, life: 0.1, size: 0.05 });
  },
  trail: (ctx, p, dt) => {
    if (Math.random() < dt * 30) {
      ctx.particles.emit({ x: p.pos.x, y: p.height, z: p.pos.z, life: 0.22, size: 0.08, endSize: 0.01, rotation: Math.random() * TAU,
        sprite: SPRITE.STAR, ramp: RAMP.SOFT, color: 0xffffff, blend: BLEND.ADD });
    }
  },
  end: (ctx, x, y, z) => iceShatter(ctx, x, y, z, 0.55),
};

const iceShard: AbilityEffects = {
  release: (ctx, a) => {
    const h = handOf(a);
    crossFlash(ctx.particles, h.x, h.y, h.z, 0.6, 0xffffff, WATER.core, 0.08);
    celDrops(ctx.particles, h.x, h.y, h.z, 6, 3, WATER.mid, { dir: forward(a.yaw), spread: 0.6 });
  },
  trail: (ctx, p, dt) => {
    if (Math.random() < dt * 18) {
      const d = flightDir(p);
      celDrops(ctx.particles, p.pos.x, p.height, p.pos.z, 1, 1.2, WATER.spark, { dir: d.multiplyScalar(-1), spread: 0.8, size: 0.08, life: 0.5 });
    }
  },
  end: (ctx, x, y, z) => {
    iceShatter(ctx, x, y, z, 1);
    const g = nearFloor(ctx, x, y, z);
    if (g !== undefined) decal(ctx, 'puddle', x, z, 0.7, { y: g + 0.03, life: 2.2 });
  },
};

const tidalSurge: AbilityEffects = {
  dash: (ctx, d) => {
    const ps = ctx.particles;
    const fwd = forward(d.yaw);
    const side = v2.set(-fwd.z, 0, fwd.x);
    // Cel drops torn off the crest and a splash ring under the board.
    const n = Math.max(1, Math.round(d.dt * 70));
    for (let i = 0; i < n; i++) {
      const s = (Math.random() - 0.5) * 5;
      celDrops(ps, d.x + fwd.x * 1.6 + side.x * s, d.y + rand(1.8, 3.4), d.z + fwd.z * 1.6 + side.z * s, 1, 4, Math.random() < 0.5 ? WATER.mid : 0xe8fbff,
        { dir: new THREE.Vector3(fwd.x * 0.6 + side.x * Math.sign(s) * 0.4, 0.8, fwd.z * 0.6 + side.z * Math.sign(s) * 0.4).normalize(), spread: 0.5, size: 0.16, life: 0.9 });
    }
    if (Math.random() < d.dt * 12) decal(ctx, 'splash', d.x, d.z, 1.8, { y: d.ground + 0.035, life: 0.5 });
    if (Math.random() < d.dt * 8) decal(ctx, 'puddle', d.x - fwd.x * 0.6, d.z - fwd.z * 0.6, 1.4, { y: d.ground + 0.03, life: 2.4 });
    // Foam ribbons along both lips of the wave.
    if (ctx.ribbons) {
      for (const s of [-1, 1]) {
        ctx.ribbons.follow(`ts-${d.fighter}-${s}`, d.x + fwd.x * 1.4 + side.x * s * 2.5, d.y + 3.1, d.z + fwd.z * 1.4 + side.z * s * 2.5,
          { element: 'water', width: 0.18, life: 0.35, core: 0xffffff, mid: 0xdff6ff, edge: WATER.mid });
      }
    }
  },
};

const healingFlow: AbilityEffects = {
  release: (ctx, a) => {
    const ps = ctx.particles;
    // Two water ribbons spiral up the body, then burst into drops overhead.
    const life = 0.8;
    const key = ctx.ribbons?.key('hf');
    const holder = new THREE.Object3D();
    ctx.push(holder, life, (_obj, _dt, k) => {
      if (!ctx.ribbons || !key) return;
      for (let r = 0; r < 2; r++) {
        const ang = k * TAU * 1.6 + r * Math.PI;
        const rad = 0.75 - k * 0.35;
        ctx.ribbons.follow(`${key}-${r}`, a.x + Math.cos(ang) * rad, a.y + 0.1 + k * 2.3, a.z + Math.sin(ang) * rad,
          { element: 'water', width: 0.16, life: 0.3, idle: 0.1 });
      }
      if (k > 0.9 && !holder.userData.burst) {
        holder.userData.burst = true;
        celDrops(ps, a.x, a.y + 2.4, a.z, 12, 3, WATER.mid, { size: 0.12 });
        starBurst(ps, a.x, a.y + 2.4, a.z, 4, 3, 0xffffff, 0.2, 0.5);
      }
    });
    decal(ctx, 'puddle', a.x, a.z, 1.1, { life: 1.6 });
    decal(ctx, 'splash', a.x, a.z, 1.2, { life: 0.5 });
    mist(ps, a.x, a.y + 0.4, a.z, 4, 0.5, 0xe6fbff, 0.5, 0.8, 1);
  },
};

/* ------------------------------------------------------------------ */
/* EARTH                                                               */
/* ------------------------------------------------------------------ */

const groundKick = (ctx: EffectContext, a: Anchor, power: number): void => {
  const ps = ctx.particles;
  const f = forward(a.yaw);
  decal(ctx, 'crack', a.x + f.x * 0.5, a.z + f.z * 0.5, 0.8 * power);
  celPuffs(ps, a.x + f.x * 0.5, a.y + 0.2, a.z + f.z * 0.5, Math.round(5 * power), 0.4, 0xcbb592, { size: 0.8 * power, speed: 2, life: 0.8 });
  debris(ps, a.x + f.x * 0.5, a.y + 0.3, a.z + f.z * 0.5, Math.round(8 * power), 4, 0x7a5a3a, { dir: new THREE.Vector3(f.x, 1.2, f.z).normalize(), spread: 0.6, size: 0.1 });
};

const rockThrow: AbilityEffects = {
  release: (ctx, a) => groundKick(ctx, a, 0.7),
  shatter: (ctx, e) => rockBurst(ctx, e.pos.x, e.height, e.pos.z, Math.min(1.5,e.radius/2)),
};

const catapult: AbilityEffects = {
  release: (ctx, a) => {
    groundKick(ctx, a, 1.2);
    speedBurst(ctx.particles, a.x, a.y + 1, a.z, 6, 10, 0xfff0d8, { dir: new THREE.Vector3(0, 1, 0), spread: 0.35, life: 0.2 });
  },
  trail: (ctx, p, dt) => {
    // Grit shaken off as it tumbles through the arc.
    if (Math.random() < dt * 16) debris(ctx.particles, p.pos.x, p.height, p.pos.z, 1, 1, 0x7a5a3a, { size: 0.08, life: 0.7 });
  },
  end: (ctx, x, y, z) => {
    // Its onImpact radius is 2.4: the crater and dust ring are drawn to it.
    const g = ground(ctx, x, z);
    rockBurst(ctx, x, Math.max(y, g + 0.3), z, 1.6, false);
    decal(ctx, 'crack', x, z, 2.4, { y: g + 0.035, life: 2.6 });
    const ps = ctx.particles;
    const n = scaled(14);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      ps.emit({ x: x + Math.cos(a) * 0.5, y: g + 0.3, z: z + Math.sin(a) * 0.5, vx: Math.cos(a) * 6, vy: 0.6, vz: Math.sin(a) * 6,
        life: 0.7, size: 0.5, endSize: 1.1, rotation: Math.random() * TAU, drag: 3.2,
        sprite: SPRITE.PUFF, ramp: RAMP.DUST, color: 0xcbb592, alpha: 0.85, blend: BLEND.ALPHA });
    }
    flashLight(ctx, x, g + 1, z, 0xffd9a0, 40, 0.25, 9);
  },
};

const rollDust = (ctx: EffectContext, x: number, gy: number, z: number, dir: THREE.Vector3, radius: number, dt: number): void => {
  const ps = ctx.particles;
  if (Math.random() < dt * 22) {
    celPuffs(ps, x - dir.x * radius, gy + 0.15, z - dir.z * radius, 1, radius * 0.6, 0xcbb592, { size: radius * 1.3, speed: 0.8, life: 0.7, rise: 0.3, alpha: 0.8 });
  }
  if (Math.random() < dt * 14) debris(ps, x, gy + 0.1, z, 1, 3, 0x7a5a3a, { dir: v2.set(-dir.x, 1, -dir.z).normalize(), spread: 0.7, size: 0.08, life: 0.6 });
  if (Math.random() < dt * 7) decal(ctx, 'crack', x, z, radius * 0.9, { y: gy + 0.035, life: 1.4 });
};

const boulderBowl: AbilityEffects = {
  release: (ctx, a) => groundKick(ctx, a, 1),
  trail: (ctx, p, dt) => {
    const g = ground(ctx, p.pos.x, p.pos.z);
    rollDust(ctx, p.pos.x, g, p.pos.z, flightDir(p), p.radius, dt);
  },
  end: (ctx, x, y, z) => rockBurst(ctx, x, y, z, 1.5),
};

const boulderRoll: AbilityEffects = {
  release: (ctx, a) => groundKick(ctx, a, 0.8),
  dash: (ctx, d) => {
    const f = forward(d.yaw);
    rollDust(ctx, d.x, d.ground, d.z, f, 0.8, d.dt * 1.4);
  },
};

const quakeColumn: AbilityEffects = {
  aoe: (ctx, e) => {
    const ps = ctx.particles;
    const { x, z } = e.pos;
    const r = e.radius;
    crossFlash(ps, x, 1.2, z, 2.4, 0xfff0d8, 0xffd9a0, 0.14);
    flashLight(ctx, x, 1.5, z, 0xffd9a0, 90, 0.4, r * 2.5);
    decal(ctx, 'crack', x, z, Math.min(r * 0.45, 4.5), { life: 3 });
    // Cracks racing out to the true radius, and stone pillars punching up
    // along them in a wave from the centre to the edge.
    const spokes = 9;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * TAU + Math.random() * 0.3;
      for (let s = 1; s <= 3; s++) {
        const d = (s / 3) * r * 0.9;
        decal(ctx, 'crack', x + Math.cos(a) * d, z + Math.sin(a) * d, rand(0.9, 1.5), { life: 2.4 + s * 0.2 });
      }
      for (let s = 0; s < 2; s++) {
        const d = r * (0.3 + s * 0.38 + Math.random() * 0.1);
        const pillar = fxPool.mesh('moves-pillar', pillarGeo, `moves-pillar-${EARTH.mid}`, () => matter(EARTH.mid));
        const h = rand(1.2, 2.4);
        const w = rand(0.35, 0.6);
        pillar.position.set(x + Math.cos(a) * d, -h, z + Math.sin(a) * d);
        pillar.rotation.set(rand(-0.3, 0.3), Math.random() * TAU, rand(-0.3, 0.3));
        pillar.scale.set(w, h, w);
        pillar.castShadow = true;
        const delay = (d / r) * 0.35;
        const life = 1.2;
        ctx.push(pillar, life, (obj, _dt, k) => {
          const t = k * life - delay;
          const up = t <= 0 ? 0 : t < 0.12 ? t / 0.12 : t < 0.55 ? 1 : Math.max(0, 1 - (t - 0.55) / 0.4);
          obj.position.y = -h + up * h * 1.05;
        });
        // Each pillar pops a puff and chips as it breaks the floor.
        ps.emit({ x: x + Math.cos(a) * d, y: 0.3, z: z + Math.sin(a) * d, delay, life: 0.8, size: 0.6, endSize: 1.6, rotation: Math.random() * TAU,
          vy: 0.6, drag: 2, sprite: SPRITE.PUFF, ramp: RAMP.DUST, color: 0xcbb592, alpha: 0.85, blend: BLEND.ALPHA });
        debris(ps, x + Math.cos(a) * d, 0.3, z + Math.sin(a) * d, 3, 4, 0x7a5a3a, { size: 0.12, life: 0.9 });
      }
    }
    // The ring of dust running out to the edge.
    const n = scaled(28);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      ps.emit({ x: x + Math.cos(a), y: 0.35, z: z + Math.sin(a), vx: Math.cos(a) * r * 2.6, vy: 0.5, vz: Math.sin(a) * r * 2.6,
        life: 0.9, size: 0.9, endSize: 2, rotation: Math.random() * TAU, drag: 2.6,
        sprite: SPRITE.PUFF, ramp: RAMP.DUST, color: 0xd6c3a0, alpha: 0.8, blend: BLEND.ALPHA });
    }
    speedBurst(ps, x, 0.6, z, 18, 22, 0xfff0d8, { dir: new THREE.Vector3(0, 1, 0), spread: 1.1, life: 0.25, size: 0.09 });
  },
};

/* ------------------------------------------------------------------ */
/* AIR                                                                 */
/* ------------------------------------------------------------------ */

const airTrail = (ctx: EffectContext, p: Projectile, dt: number, rate: number, len: number): void => {
  if (Math.random() >= dt * rate) return;
  const d = flightDir(p);
  const side = v2.set(-d.z, 0, d.x);
  const s = (Math.random() - 0.5) * p.radius * 2;
  ctx.particles.emit({ x: p.pos.x + side.x * s, y: p.height + (Math.random() - 0.5) * p.radius, z: p.pos.z + side.z * s,
    vx: d.x * len, vy: 0, vz: d.z * len, life: 0.16, size: 0.05, endSize: 0.03, drag: 6, stretch: 1.4,
    sprite: SPRITE.SPEEDLINE, ramp: RAMP.FADE, color: 0xffffff, alpha: 0.8, blend: BLEND.ADD });
};

const windDarts: AbilityEffects = {
  release: (ctx, a) => {
    const h = handOf(a);
    speedBurst(ctx.particles, h.x, h.y, h.z, 4, 16, 0xffffff, { dir: forward(a.yaw), spread: 0.2, life: 0.1, size: 0.05 });
  },
  trail: (ctx, p, dt) => airTrail(ctx, p, dt, 40, 6),
  end: (ctx, x, y, z) => gustBurst(ctx, x, y, z, 0.5),
};

const twinGust: AbilityEffects = {
  release: (ctx, a) => {
    const f = forward(a.yaw);
    const side = { x: -f.z, z: f.x };
    for (const s of [-1, 1]) {
      const hx = a.x + f.x * 0.6 + side.x * s * 0.35, hz = a.z + f.z * 0.6 + side.z * s * 0.35;
      slashMark(ctx.particles, hx, a.y + HAND_Y, hz, 1.1, 0xffffff, s > 0 ? 0.6 : 2.5, 0.14);
    }
    speedBurst(ctx.particles, a.x + f.x * 0.6, a.y + HAND_Y, a.z + f.z * 0.6, 8, 16, 0xffffff, { dir: f, spread: 0.4, life: 0.14 });
  },
  trail: (ctx, p, dt) => airTrail(ctx, p, dt, 50, 5),
  end: (ctx, x, y, z) => gustBurst(ctx, x, y, z, 0.9, flightDirFromEnd()),
};
// The end hook gets no velocity; a burst with no preferred direction is fine.
function flightDirFromEnd(): THREE.Vector3 | undefined {
  return undefined;
}

const slipstream: AbilityEffects = {
  release: (ctx, a) => {
    const h = handOf(a);
    speedBurst(ctx.particles, h.x, h.y, h.z, 6, 20, 0xffffff, { dir: forward(a.yaw), spread: 0.15, life: 0.12, size: 0.05 });
  },
  trail: (ctx, p, dt) => airTrail(ctx, p, dt, 70, 9),
  end: (ctx, x, y, z) => gustBurst(ctx, x, y, z, 0.5),
};

const hookTrail = (ctx: EffectContext, p: Projectile, dt: number): void => {
  airTrail(ctx, p, dt, 40, 4);
  if (Math.random() < dt * 10) slashMark(ctx.particles, p.pos.x, p.height, p.pos.z, 0.5 + p.radius, 0xffffff, Math.atan2(p.vel.z, p.vel.x), 0.1);
};

const hookGust: AbilityEffects = {
  release: (ctx, a) => {
    const h = handOf(a);
    slashMark(ctx.particles, h.x, h.y, h.z, 1, 0xffffff, 0.4, 0.14);
  },
  trail: hookTrail,
  end: (ctx, x, y, z) => gustBurst(ctx, x, y, z, 0.7),
};

const pincerWinds: AbilityEffects = {
  release: (ctx, a) => {
    const h = handOf(a);
    slashMark(ctx.particles, h.x, h.y, h.z, 1, 0xffffff, Math.random() < 0.5 ? 0.4 : 2.7, 0.14);
  },
  trail: hookTrail,
  end: (ctx, x, y, z) => gustBurst(ctx, x, y, z, 0.7),
};

const tempest: AbilityEffects = {
  channel: (ctx, c) => {
    const ps = ctx.particles;
    const side = v2.set(-c.dir.z, 0, c.dir.x).normalize();
    const up = new THREE.Vector3().crossVectors(side, c.dir).normalize();
    // A corkscrew headwind: speed lines born on a helix around the aim line,
    // flying down it, plus cel puffs dragged along the floor.
    const n = scaled(c.dt * 140);
    for (let i = 0; i < n; i++) {
      const t = Math.random() * 0.6;
      const ang = c.t * 14 + t * 12 + Math.random() * 0.6;
      const rad = (0.2 + t * 1.2) * c.radius;
      const px = c.ox + c.dir.x * c.range * t + (side.x * Math.cos(ang) + up.x * Math.sin(ang)) * rad;
      const py = c.oy + c.dir.y * c.range * t + (side.y * Math.cos(ang) + up.y * Math.sin(ang)) * rad;
      const pz = c.oz + c.dir.z * c.range * t + (side.z * Math.cos(ang) + up.z * Math.sin(ang)) * rad;
      const s = c.range * rand(2, 3);
      ps.emit({ x: px, y: py, z: pz, vx: c.dir.x * s, vy: c.dir.y * s, vz: c.dir.z * s, life: 0.2, size: 0.05, endSize: 0.04, drag: 2,
        stretch: 1.2, sprite: SPRITE.SPEEDLINE, ramp: RAMP.FADE, color: 0xffffff, alpha: 0.6, blend: BLEND.ADD });
    }
    if (Math.random() < c.dt * 18) {
      const t = 0.3 + Math.random() * 0.7;
      celPuffs(ps, c.ox + c.dir.x * c.range * t, c.ground + 0.15, c.oz + c.dir.z * c.range * t, 1, c.radius * 0.4, 0xeef4f7,
        { size: 0.6, speed: 0.5, rise: 0.2, life: 0.5, alpha: 0.55 });
    }
    if (Math.random() < c.dt * 5) {
      const t = 0.4 + Math.random() * 0.6;
      decal(ctx, 'swirl', c.ox + c.dir.x * c.range * t, c.oz + c.dir.z * c.range * t, c.radius * 0.45, { y: c.ground + 0.035, life: 0.8 });
    }
    // Keep the generic gale streaks underneath for density.
    if (Math.random() < c.dt * 20) windStreaks(ps, c.ox, c.oy, c.oz, c.dir, 1, c.range * 2.6, c.radius * 0.3, 0.5, 0.42, 0.25);
    return true;
  },
};

const airScooter: AbilityEffects = {
  release: (ctx, a) => {
    decal(ctx, 'swirl', a.x, a.z, 1.1, { life: 0.7 });
    floorKick(ctx.particles, a.x, a.z, null, 8, 0.5);
  },
  dash: (ctx, d) => {
    const ps = ctx.particles;
    if (d.first) {
      // The ball of air they ride: a spinning cel sphere with two rings.
      const holder = new THREE.Group();
      const ball = celBall(AIR.mid, 'air', 0.5);
      ball.scale.setScalar(0.55);
      holder.add(ball);
      const r0 = celRing(0xffffff, 'air-a', 0.85);
      const r1 = celRing(0xffffff, 'air-b', 0.7);
      r0.scale.setScalar(0.62);
      r1.scale.setScalar(0.5);
      holder.add(r0, r1);
      let gone = 0;
      ctx.push(holder, 1.4, (obj, dt) => {
        const at = d.track();
        if (at) obj.position.set(at.x, at.y + 0.45, at.z);
        else gone += dt;
        const s = gone > 0 ? Math.max(0.01, 1 - gone / 0.18) : 1;
        obj.scale.setScalar(s);
        r0.rotation.set(obj.position.x * 3, 0, performance.now() * 0.02);
        r1.rotation.set(Math.PI / 2, performance.now() * 0.03, 0);
        ball.rotation.y += dt * 20;
        if (gone > 0.2) setOpacity(obj, 0);
      });
    }
    // Speed lines whipping round the ball.
    const n = scaled(d.dt * 60);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      ps.emit({ x: d.x + Math.cos(a) * 0.6, y: d.y + 0.45 + (Math.random() - 0.5) * 0.4, z: d.z + Math.sin(a) * 0.6,
        life: 0.16, size: 0.04, endSize: 0.03, swirl: 18, swirlX: d.x, swirlZ: d.z, swirlPull: -0.5, stretch: 1,
        sprite: SPRITE.SPEEDLINE, ramp: RAMP.FADE, color: 0xffffff, alpha: 0.8, blend: BLEND.ADD });
    }
    if (Math.random() < d.dt * 10) decal(ctx, 'swirl', d.x, d.z, 0.8, { y: d.ground + 0.035, life: 0.5 });
  },
};

/* ------------------------------------------------------------------ */

export const MOVE_EFFECTS: Record<string, AbilityEffects> = {
  fire_bolt: fireBolt,
  blaze_dash: blazeDash,
  heat_wave: heatWave,
  dragon_breath: dragonBreath,
  lightning_breath: lightningBreath,
  ice_needles: iceNeedles,
  ice_shard: iceShard,
  tidal_surge: tidalSurge,
  healing_flow: healingFlow,
  catapult,
  boulder_bowl: boulderBowl,
  rock_throw: rockThrow,
  boulder_roll: boulderRoll,
  quake_column: quakeColumn,
  wind_darts: windDarts,
  twin_gust: twinGust,
  slipstream,
  hook_gust: hookGust,
  pincer_winds: pincerWinds,
  tempest,
  air_scooter: airScooter,
};

/** Exposed for the generic cone/shockwave fallbacks in Vfx. */
export const bursts = { fireBurst, iceShatter, rockBurst, gustBurst };
export type { ChannelFrame, DashFrame };
