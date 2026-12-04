/**
 * Particle recipes shared by every element.
 *
 * Each one is a handful of emit() calls into the pooled GPU particle layer (see
 * render/particles.ts): no geometry or material is created, so effects can be
 * as dense as they need to look right without paying for it in allocations.
 * Counts scale with the engine's quality tier through `particleSettings`.
 */
import * as THREE from 'three';
import { BLEND, RAMP, SPRITE, particleSettings, type ParticleSystem } from '../particles';
import type { EffectContext } from './types';

const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

/** A count after the quality tier's density; fractional parts round at random. */
export const scaled = (n: number): number => {
  const v = n * particleSettings.density;
  const whole = Math.floor(v);
  return whole + (Math.random() < v - whole ? 1 : 0);
};

/** A uniformly random unit vector. */
const sphere = (out: THREE.Vector3): THREE.Vector3 => {
  const t = Math.random() * TAU;
  const c = Math.random() * 2 - 1;
  const s = Math.sqrt(1 - c * c);
  return out.set(s * Math.cos(t), c, s * Math.sin(t));
};

const tmp = new THREE.Vector3();

/* ------------------------------------------------------------------ */
/* light                                                               */
/* ------------------------------------------------------------------ */

/**
 * A brief point light. The engine copies the brightest few effect lights into
 * a fixed pool every frame, so this never changes the scene's light count.
 */
export const flashLight = (
  ctx: EffectContext,
  x: number, y: number, z: number,
  color: number, intensity: number, life = 0.25, distance = 10,
): void => {
  const light = new THREE.PointLight(color, intensity, distance, 2);
  light.position.set(x, y, z);
  ctx.push(light, life, (obj, _dt, k) => {
    (obj as THREE.PointLight).intensity = intensity * (1 - k) * (1 - k);
  });
};

/* ------------------------------------------------------------------ */
/* sparks                                                              */
/* ------------------------------------------------------------------ */

export interface SparkOptions {
  /** Throw along this direction instead of a sphere. */
  dir?: THREE.Vector3;
  /** Cone spread when `dir` is given (0..1). */
  spread?: number;
  gravity?: number;
  drag?: number;
  size?: number;
  stretch?: number;
}

/** Hot sparks: white at birth, cooling to the tint, streaking along their path. */
export const sparks = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  count: number, speed: number, life: number,
  color = 0xffa348, o: SparkOptions = {},
): void => {
  const n = scaled(count);
  for (let i = 0; i < n; i++) {
    if (o.dir) {
      tmp.copy(o.dir).addScaledVector(sphere(new THREE.Vector3()), o.spread ?? 0.45).normalize();
    } else {
      sphere(tmp);
      tmp.y = Math.abs(tmp.y) * 0.9 + 0.25;
    }
    const s = speed * rand(0.4, 1.05);
    ps.emit({
      x, y, z,
      vx: tmp.x * s, vy: tmp.y * s + 0.4, vz: tmp.z * s,
      life: life * rand(0.6, 1.1),
      size: (o.size ?? 0.09) * rand(0.6, 1.5),
      endSize: (o.size ?? 0.09) * 0.4,
      gravity: o.gravity ?? 7,
      drag: o.drag ?? 1.9,
      floor: 0.04,
      sprite: SPRITE.SPARK,
      ramp: RAMP.EMBER,
      color,
      blend: BLEND.ADD,
      stretch: o.stretch ?? 0.7,
      turbulence: 0.15,
    });
  }
};

/** Glowing motes that drift up and wander: what a fire breathes out. */
export const cinders = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  count: number, radius: number, life = 1.6, color = 0xff8a2a,
): void => {
  const n = scaled(count);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const r = Math.sqrt(Math.random()) * radius;
    ps.emit({
      x: x + Math.cos(a) * r, y: y + rand(0, 0.4), z: z + Math.sin(a) * r,
      vx: rand(-0.3, 0.3), vy: rand(1.2, 2.8), vz: rand(-0.3, 0.3),
      life: life * rand(0.6, 1.2),
      size: rand(0.04, 0.08), endSize: 0.02,
      gravity: -0.6, drag: 0.9, turbulence: 0.9,
      sprite: SPRITE.SPARK, ramp: RAMP.EMBER, color, blend: BLEND.ADD, stretch: 0.25,
    });
  }
};

/* ------------------------------------------------------------------ */
/* fire                                                                */
/* ------------------------------------------------------------------ */

export interface FlameOptions {
  /** Base outward speed. */
  speed?: number;
  /** Upward speed added on top (flames rise). */
  rise?: number;
  size?: number;
  life?: number;
  /** Throw along a direction instead of outward. */
  dir?: THREE.Vector3;
  spread?: number;
  delay?: number;
  /** Disc (true) or sphere (false) of birth points. */
  flat?: boolean;
}

/**
 * Billowing flame: flipbook licks that are born white-yellow and additive, cool
 * through orange and red, then turn into covering dark smoke as they rise.
 */
export const flames = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  count: number, radius: number, o: FlameOptions = {},
): void => {
  const n = scaled(count);
  const speed = o.speed ?? 2;
  const size = o.size ?? 0.9;
  for (let i = 0; i < n; i++) {
    sphere(tmp);
    if (o.flat) tmp.y = Math.abs(tmp.y) * 0.25;
    const r = Math.cbrt(Math.random()) * radius;
    let vx = tmp.x * speed;
    let vy = tmp.y * speed * 0.6;
    let vz = tmp.z * speed;
    if (o.dir) {
      const s = speed * rand(0.7, 1.15);
      const spread = o.spread ?? 0.25;
      vx = (o.dir.x + tmp.x * spread) * s;
      vy = (o.dir.y + tmp.y * spread) * s;
      vz = (o.dir.z + tmp.z * spread) * s;
    }
    ps.emit({
      x: x + tmp.x * r, y: y + tmp.y * r * (o.flat ? 0.2 : 1), z: z + tmp.z * r,
      vx, vy: vy + (o.rise ?? 1.2), vz,
      life: (o.life ?? 0.8) * rand(0.7, 1.25),
      size: size * rand(0.55, 0.9), endSize: size * rand(1.4, 2.1),
      rotation: rand(-0.4, 0.4), spin: rand(-0.8, 0.8),
      gravity: -2.2, drag: 2.6, turbulence: 0.35, floor: 0.1,
      sprite: SPRITE.FLAME + Math.floor(Math.random() * 8),
      ramp: RAMP.FIRE, color: 0xffffff, blend: BLEND.FIRE,
      delay: (o.delay ?? 0) + Math.random() * 0.04,
    });
  }
};

export interface SmokeOptions {
  life?: number;
  size?: number;
  rise?: number;
  /** Outward speed. */
  speed?: number;
  color?: number;
  alpha?: number;
  delay?: number;
}

/** Normal-blended smoke that actually covers what is behind it. */
export const smoke = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  count: number, radius: number, o: SmokeOptions = {},
): void => {
  const n = scaled(count);
  const size = o.size ?? 1.2;
  for (let i = 0; i < n; i++) {
    sphere(tmp);
    tmp.y = Math.abs(tmp.y) * 0.5;
    const r = Math.sqrt(Math.random()) * radius;
    const s = (o.speed ?? 0.8) * rand(0.4, 1);
    ps.emit({
      x: x + tmp.x * r, y: y + tmp.y * r, z: z + tmp.z * r,
      vx: tmp.x * s, vy: (o.rise ?? 1.1) * rand(0.6, 1.2), vz: tmp.z * s,
      life: (o.life ?? 2.2) * rand(0.75, 1.25),
      size: size * rand(0.5, 0.8), endSize: size * rand(1.8, 2.6),
      rotation: Math.random() * TAU, spin: rand(-0.35, 0.35),
      gravity: -0.15, drag: 1.2, turbulence: 0.6, floor: 0.2,
      sprite: Math.random() < 0.5 ? SPRITE.SMOKE : SPRITE.SMOKE2,
      ramp: RAMP.SMOKE, color: o.color ?? 0xffffff, alpha: o.alpha ?? 1,
      blend: BLEND.ALPHA,
      delay: (o.delay ?? 0) + Math.random() * 0.12,
    });
  }
};

/** Heat shimmer: the scene behind bends. Skipped by the pass on low tiers. */
export const haze = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  count: number, radius: number, size = 1.6, life = 1, rise = 1.4,
): void => {
  const n = Math.max(1, Math.round(count * Math.min(1, particleSettings.density)));
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const r = Math.sqrt(Math.random()) * radius;
    ps.emit({
      x: x + Math.cos(a) * r, y: y + rand(0, 0.5), z: z + Math.sin(a) * r,
      vy: rise * rand(0.6, 1.2),
      life: life * rand(0.7, 1.2),
      size: size * 0.6, endSize: size * 1.3,
      drag: 0.8, turbulence: 0.3,
      sprite: SPRITE.SMOKE, ramp: RAMP.SOFT, alpha: 0.9, blend: BLEND.HAZE,
    });
  }
};

/** A ring of bent air racing outward: a shock front. */
export const shockRing = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  radius: number, life = 0.4, color = 0xffffff, alpha = 0.6,
): void => {
  ps.emit({
    x, y, z, life, size: radius * 0.2, endSize: radius * 2.2,
    sprite: SPRITE.RING, ramp: RAMP.FLASH, blend: BLEND.HAZE, alpha: 1,
  });
  ps.emit({
    x, y, z, life: life * 0.8, size: radius * 0.2, endSize: radius * 2,
    sprite: SPRITE.RING, ramp: RAMP.FLASH, color, alpha, blend: BLEND.ADD,
  });
};

/** One hot white-orange flare: the first frame of an explosion. */
export const fireFlash = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  size: number, life = 0.18, color = 0xffd08a,
): void => {
  ps.emit({ x, y, z, life, size: size * 0.6, endSize: size * 1.4, sprite: SPRITE.SPARK, ramp: RAMP.FLASH, color, blend: BLEND.ADD });
};

/* ------------------------------------------------------------------ */
/* water                                                               */
/* ------------------------------------------------------------------ */

export interface SprayOptions {
  dir?: THREE.Vector3;
  spread?: number;
  size?: number;
  life?: number;
  /** Also leave a hanging mist. */
  mist?: number;
}

/**
 * Water thrown into the air: covering droplets that fall under real gravity
 * and streak as they fly, with a fine mist that hangs behind them.
 */
export const spray = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  count: number, speed: number,
  color = 0x9fe8ff, o: SprayOptions = {},
): void => {
  const n = scaled(count);
  const size = o.size ?? 0.1;
  for (let i = 0; i < n; i++) {
    if (o.dir) tmp.copy(o.dir).addScaledVector(sphere(new THREE.Vector3()), o.spread ?? 0.5).normalize();
    else { sphere(tmp); tmp.y = Math.abs(tmp.y) * 0.9 + 0.35; tmp.normalize(); }
    const s = speed * rand(0.45, 1.1);
    ps.emit({
      x, y, z,
      vx: tmp.x * s, vy: tmp.y * s, vz: tmp.z * s,
      life: (o.life ?? 0.9) * rand(0.6, 1.15),
      size: size * rand(0.6, 1.5), endSize: size * 0.6,
      gravity: 11, drag: 0.9, floor: 0.03,
      sprite: SPRITE.DROP2, ramp: RAMP.SOLID, color, alpha: 0.85,
      blend: BLEND.ALPHA, stretch: 0.12,
    });
  }
  const m = o.mist ?? Math.round(count * 0.35);
  if (m > 0) mist(ps, x, y, z, m, 0.4, color, speed * 0.25);
};

/** Fine spray hanging in the air, lit additively so it glints. */
export const mist = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  count: number, radius: number, color = 0xd8f6ff, speed = 0.6, size = 0.9, life = 1.1,
): void => {
  const n = scaled(count);
  for (let i = 0; i < n; i++) {
    sphere(tmp);
    const r = Math.sqrt(Math.random()) * radius;
    ps.emit({
      x: x + tmp.x * r, y: y + Math.abs(tmp.y) * r, z: z + tmp.z * r,
      vx: tmp.x * speed, vy: Math.abs(tmp.y) * speed + 0.2, vz: tmp.z * speed,
      life: life * rand(0.7, 1.3),
      size: size * rand(0.4, 0.7), endSize: size * rand(1.2, 1.8),
      rotation: Math.random() * TAU, spin: rand(-0.5, 0.5),
      gravity: 0.4, drag: 2.2, turbulence: 0.4, floor: 0.05,
      sprite: SPRITE.SMOKE2, ramp: RAMP.SOFT, color, alpha: 0.35, blend: BLEND.ALPHA,
    });
  }
};

/** Glints: bright additive pinpoints catching the light in a splash. */
export const glints = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  count: number, speed: number, color = 0xe8fbff,
): void => sparks(ps, x, y, z, count, speed, 0.5, color, { gravity: 10, drag: 1.6, size: 0.06, stretch: 0.12 });

/* ------------------------------------------------------------------ */
/* earth                                                               */
/* ------------------------------------------------------------------ */

export interface DustOptions {
  life?: number;
  size?: number;
  /** Outward speed along the ground. */
  speed?: number;
  rise?: number;
  color?: number;
  alpha?: number;
  delay?: number;
}

/** A billowing, ground-hugging dust cloud that rolls outward and settles. */
export const dust = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  count: number, radius: number, o: DustOptions = {},
): void => {
  const n = scaled(count);
  const size = o.size ?? 1;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const r = Math.sqrt(Math.random()) * radius;
    const s = (o.speed ?? 2.4) * rand(0.5, 1.1);
    ps.emit({
      x: x + Math.cos(a) * r, y: y + rand(0, 0.25), z: z + Math.sin(a) * r,
      vx: Math.cos(a) * s, vy: (o.rise ?? 0.6) * rand(0.4, 1.2), vz: Math.sin(a) * s,
      life: (o.life ?? 1.6) * rand(0.7, 1.3),
      size: size * rand(0.4, 0.75), endSize: size * rand(1.5, 2.3),
      rotation: Math.random() * TAU, spin: rand(-0.4, 0.4),
      gravity: 0.3, drag: 2.4, turbulence: 0.4, floor: 0.15,
      sprite: SPRITE.DUST, ramp: RAMP.DUST, color: o.color ?? 0xc8b08a, alpha: o.alpha ?? 0.75,
      blend: BLEND.ALPHA, delay: (o.delay ?? 0) + Math.random() * 0.06,
    });
  }
};

export interface DebrisOptions {
  dir?: THREE.Vector3;
  spread?: number;
  size?: number;
  life?: number;
  gravity?: number;
}

/** Rock chips and grit flung out under heavy gravity, tumbling, coming to rest. */
export const debris = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  count: number, speed: number,
  color = 0x8a6a44, o: DebrisOptions = {},
): void => {
  const n = scaled(count);
  const size = o.size ?? 0.16;
  for (let i = 0; i < n; i++) {
    if (o.dir) tmp.copy(o.dir).addScaledVector(sphere(new THREE.Vector3()), o.spread ?? 0.5).normalize();
    else { sphere(tmp); tmp.y = Math.abs(tmp.y) * 0.8 + 0.45; tmp.normalize(); }
    const s = speed * rand(0.4, 1.1);
    const sz = size * rand(0.4, 1.4);
    ps.emit({
      x, y, z,
      vx: tmp.x * s, vy: tmp.y * s, vz: tmp.z * s,
      life: (o.life ?? 1.3) * rand(0.7, 1.2),
      size: sz, endSize: sz,
      rotation: Math.random() * TAU, spin: rand(-12, 12),
      gravity: o.gravity ?? 16, drag: 0.5, floor: 0.04 + sz * 0.3,
      sprite: SPRITE.CHIP, ramp: RAMP.SOLID, color, blend: BLEND.ALPHA,
    });
  }
};

/* ------------------------------------------------------------------ */
/* air                                                                 */
/* ------------------------------------------------------------------ */

/**
 * Wind made visible the way it is in life: by what it carries. Faint, thin
 * streaks moving fast along the gust, nearly transparent.
 */
export const windStreaks = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  dir: THREE.Vector3, count: number, speed: number,
  width = 1, height = 1, life = 0.45, alpha = 0.35,
): void => {
  const n = scaled(count);
  const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
  for (let i = 0; i < n; i++) {
    const o = rand(-1, 1) * width;
    const s = speed * rand(0.7, 1.2);
    ps.emit({
      x: x + side.x * o, y: y + rand(-0.5, 0.5) * height, z: z + side.z * o,
      vx: dir.x * s, vy: dir.y * s, vz: dir.z * s,
      life: life * rand(0.7, 1.2),
      size: rand(0.035, 0.07), endSize: 0.02,
      drag: 1.2, turbulence: 0.25,
      sprite: SPRITE.STREAK, ramp: RAMP.SOFT, color: 0xeef6fa, alpha,
      blend: BLEND.ADD, stretch: 1.6,
    });
  }
};

/**
 * A particle tornado: dust and streaks orbiting a vertical axis, climbing and
 * widening as they go, so the funnel's shape comes from the motion itself.
 */
export const tornado = (
  ps: ParticleSystem,
  x: number, y: number, z: number,
  radius: number, height: number, count: number, life: number,
  o: { spin?: number; dustColor?: number; pull?: number; delay?: number; streakAlpha?: number } = {},
): void => {
  const n = scaled(count);
  const spin = o.spin ?? 7;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const h = Math.random();
    const streak = Math.random() < 0.65;
    // Dust hugs the narrow foot; streaks trace the whole flaring wall.
    const hh = streak ? h : h * h;
    const r = radius * (0.2 + hh * 0.85) * rand(0.85, 1.1);
    const l = life * rand(0.35, 0.7);
    ps.emit({
      x: x + Math.cos(a) * r, y: y + hh * height * 0.8, z: z + Math.sin(a) * r,
      // Mostly round, a little up: the streaks have to trace the wall, not climb it.
      vy: (height * 0.3) / l * rand(0.6, 1.1),
      life: l,
      size: streak ? rand(0.06, 0.1) : rand(0.3, 0.55),
      endSize: streak ? 0.04 : rand(0.6, 1.0),
      rotation: Math.random() * TAU, spin: rand(-1, 1),
      drag: 0.4, turbulence: 0.15,
      swirl: spin * rand(0.8, 1.25), swirlX: x, swirlZ: z, swirlPull: o.pull ?? radius * 0.35,
      sprite: streak ? SPRITE.STREAK : SPRITE.DUST,
      ramp: streak ? RAMP.SOFT : RAMP.DUST,
      color: streak ? 0xf2f7fa : o.dustColor ?? 0xbfb4a2,
      alpha: streak ? o.streakAlpha ?? 0.4 : 0.28,
      blend: streak ? BLEND.ADD : BLEND.ALPHA,
      stretch: streak ? 1.2 : 0,
      delay: (o.delay ?? 0) + Math.random() * life * 0.5,
    });
  }
};

/** Dust kicked off the floor by a gust: low, fast, quick to settle. */
export const floorKick = (
  ps: ParticleSystem,
  x: number, z: number,
  dir: THREE.Vector3 | null, count: number, radius: number, color = 0xbfb4a2,
): void => {
  const n = scaled(count);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const r = Math.sqrt(Math.random()) * radius;
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    const s = rand(1.5, 4);
    const vx = dir ? dir.x * s + rand(-0.6, 0.6) : Math.cos(a) * s;
    const vz = dir ? dir.z * s + rand(-0.6, 0.6) : Math.sin(a) * s;
    ps.emit({
      x: px, y: rand(0.05, 0.3), z: pz,
      vx, vy: rand(0.3, 1.2), vz,
      life: rand(0.7, 1.3),
      size: rand(0.25, 0.5), endSize: rand(0.8, 1.4),
      rotation: Math.random() * TAU, spin: rand(-0.6, 0.6),
      gravity: 0.6, drag: 2.2, turbulence: 0.3, floor: 0.1,
      sprite: SPRITE.DUST, ramp: RAMP.DUST, color, alpha: 0.4, blend: BLEND.ALPHA,
    });
  }
};
