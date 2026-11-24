/**
 * EMBER'S EFFECTS.
 *
 * Fire used to be stacked additive icosahedra: perfectly round, perfectly
 * smooth glowing balls, which is what read as fake. Real fire is made of
 * flickering TONGUES that are white-yellow where they are hottest, cool through
 * orange and red as they rise, and turn into dark smoke that blocks the light
 * behind it. Every fire effect here is now built from those particles (see
 * ./emitters): flipbook flame licks, normal-blended smoke, streaking sparks,
 * slow cinders and a heat shimmer, plus a short real light flash.
 *
 * The only meshes left are the things fire leaves ON the ground: the pressure
 * ring and the scorch, which are decals rather than flame.
 */
import * as THREE from 'three';
import { paletteOf } from '../materials';
import { cinders, fireFlash, flames, flashLight, haze, shockRing, smoke, sparks } from './emitters';
import { setOpacity, type AbilityEffects, type EffectContext } from './types';

const FIRE = paletteOf('fire');

/** A dark scorch left on the deck: where the blast actually was, after the light has gone. */
export const scorchMark = (ctx: EffectContext, x: number, z: number, radius: number, life = 2.2): void => {
  const geo = new THREE.CircleGeometry(radius, 28);
  geo.rotateX(-Math.PI / 2);
  const scorch = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ color: 0x0e0907, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  scorch.position.set(x, 0.025, z);
  ctx.push(scorch, life, (obj, _dt, k) => setOpacity(obj, (1 - k) * 0.55));
};

/**
 * A full fire explosion at a point: flash, fireball of flame licks, a wall of
 * smoke rolling up behind it, sparks, cinders and heat shimmer.
 */
export const fireball = (ctx: EffectContext, x: number, y: number, z: number, radius: number, power = 1): void => {
  const ps = ctx.particles;
  fireFlash(ps, x, y, z, radius * 2.2, 0.2);
  flashLight(ctx, x, y + 0.4, z, FIRE.glow, 110 * power, 0.45, radius * 4 + 4);
  // Fast core, then a slower, larger body that lingers and cools into smoke.
  flames(ps, x, y, z, Math.round(26 * power), radius * 0.35, { speed: radius * 3.2, rise: 1.4, size: radius * 0.75, life: 0.55 });
  flames(ps, x, y, z, Math.round(22 * power), radius * 0.5, { speed: radius * 1.6, rise: 2.2, size: radius * 0.95, life: 0.95, delay: 0.05 });
  smoke(ps, x, y + 0.3, z, Math.round(14 * power), radius * 0.6, { size: radius * 0.9, rise: 1.6, speed: radius * 0.9, life: 2.4, delay: 0.18 });
  sparks(ps, x, y, z, Math.round(40 * power), 9 + radius * 2, 1.0, FIRE.spark);
  cinders(ps, x, y, z, Math.round(18 * power), radius * 0.7, 2.2);
  haze(ps, x, y, z, 6, radius * 0.6, radius * 1.4, 1.2);
};

/* ------------------------------------------------------------------ */

/**
 * BACKDRAFT — a fire explosion centred on the caster, drawn at the ability's
 * true radius. The fireball is fast, the pressure ring behind it, the smoke
 * long after.
 */
const backdraft = (ctx: EffectContext, e: { pos: { x: number; z: number }; radius: number }): void => {
  const ps = ctx.particles;
  fireball(ctx, e.pos.x, 0.9, e.pos.z, e.radius * 0.55, 1.2);
  // A low skirt of flame racing out along the deck to the edge of the hit.
  flames(ps, e.pos.x, 0.25, e.pos.z, 34, 0.4, { speed: e.radius * 3.4, rise: 0.4, size: 0.9, life: 0.45, flat: true });
  shockRing(ps, e.pos.x, 0.15, e.pos.z, e.radius, 0.4, FIRE.mid, 0.35);

  // The pressure ring along the deck.
  const ringGeo = new THREE.RingGeometry(0.85, 1.0, 48);
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
    color: FIRE.mid, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  ring.position.set(e.pos.x, 0.07, e.pos.z);
  ctx.push(ring, 0.45, (obj, _dt, k) => {
    obj.scale.setScalar(e.radius * (1 - Math.pow(1 - k, 2.2)));
    setOpacity(obj, (1 - k) * 0.6);
  });

  scorchMark(ctx, e.pos.x, e.pos.z, e.radius * 0.85);
};

/**
 * CINDER FALL — the meteor's landing. A meteor leaves a crater: a flash, flame
 * thrown out low at the true burst radius, a smoke column and debris sparks.
 */
const cinderFall = (ctx: EffectContext, e: { pos: { x: number; z: number }; height: number; radius: number }): void => {
  const ps = ctx.particles;
  const y = Math.max(0.4, e.height * 0.5);
  fireball(ctx, e.pos.x, y, e.pos.z, e.radius * 0.5, 1);
  flames(ps, e.pos.x, 0.2, e.pos.z, 24, 0.3, { speed: e.radius * 3, rise: 0.6, size: 0.8, life: 0.5, flat: true });
  smoke(ps, e.pos.x, 0.5, e.pos.z, 10, 0.4, { size: 1.1, rise: 2.6, speed: 0.3, life: 2.6, delay: 0.25 });
  shockRing(ps, e.pos.x, 0.15, e.pos.z, e.radius, 0.45, FIRE.glow, 0.3);
  scorchMark(ctx, e.pos.x, e.pos.z, e.radius * 0.7);
};

const back = new THREE.Vector3();

/** A thrown fire body sheds flame and smoke behind it. */
export const fireTrail = (ctx: EffectContext, x: number, y: number, z: number, vx: number, vz: number, radius: number, dt: number): void => {
  const ps = ctx.particles;
  const n = dt * 70;
  back.set(-vx, 0, -vz).normalize();
  const count = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
  if (count > 0) {
    flames(ps, x, y, z, count, radius * 0.4, { dir: back, speed: 1.2, spread: 0.6, rise: 0.8, size: radius * 2.2, life: 0.32 });
  }
  if (Math.random() < dt * 14) smoke(ps, x, y, z, 1, radius * 0.4, { size: radius * 2, rise: 0.8, speed: 0.2, life: 1.1, alpha: 0.6 });
};

export const FIRE_EFFECTS: Record<string, AbilityEffects> = {
  backdraft: { aoe: backdraft },
  cinder_fall: { shatter: cinderFall },
};
