/**
 * EMBER'S EFFECTS.
 *
 * Fire is the one element the generic effects were already roughly right for —
 * they were all built for it — so the work here is scale and specificity rather
 * than replacement. The two exceptions are Backdraft, which was erupting rock
 * out of the floor, and Cinder Fall, whose burst was a generic puff when it
 * should be a crater.
 *
 * Vocabulary: additive shells stacked white-hot core -> orange -> deep red, and
 * SMOKE, which nothing else in the game has. Smoke is what stops a fire effect
 * reading as a lamp.
 */
import * as THREE from 'three';
import { fire, paletteOf } from '../materials';
import { setOpacity, type AbilityEffects, type EffectContext } from './types';

const FIRE = paletteOf('fire');
const SMOKE = 0x2a2320;

/**
 * A rolling ball of smoke. Grows, rises and thins — the slow, heavy counterpart
 * to the fast bright flame, and the reason an explosion here reads as an
 * explosion rather than as a flash.
 */
const smokePuff = (
  ctx: EffectContext,
  x: number,
  y: number,
  z: number,
  radius: number,
  life: number,
): void => {
  const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, 3), fire(SMOKE, 0.5));
  puff.position.set(x, y, z);
  puff.rotation.set(Math.random() * 3, Math.random() * 3, 0);
  const drift = 0.4 + Math.random() * 0.5;
  ctx.push(puff, life, (obj, dt, k) => {
    obj.scale.setScalar(0.6 + k * 1.9);
    obj.position.y += drift * dt;
    obj.rotation.y += dt * 0.5;
    setOpacity(obj, (1 - k) * 0.42);
  });
};

/* ------------------------------------------------------------------ */

/**
 * BACKDRAFT — a fire explosion centred on the caster.
 *
 * Was drawing Earth's shockwave: rock slabs heaving out of the deck around a
 * firebender. An explosion is a FIREBALL plus a smoke ring plus a scorch on the
 * ground, and all three want to happen on different timescales — the fireball
 * fast, the ring behind it, the smoke long after.
 */
const backdraft = (ctx: EffectContext, e: { pos: { x: number; z: number }; radius: number }): void => {
  // The fireball: nested shells expanding to the ability's true radius, so what
  // you see is what hits.
  const ball = new THREE.Group();
  ball.position.set(e.pos.x, 1.0, e.pos.z);
  [
    { r: e.radius * 0.5, c: FIRE.core, o: 1 },
    { r: e.radius * 0.72, c: FIRE.mid, o: 0.6 },
    { r: e.radius * 0.95, c: FIRE.glow, o: 0.35 },
  ].forEach(({ r, c, o }, i) => {
    const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 3), fire(c, o));
    shell.name = `shell${i}`;
    ball.add(shell);
  });
  ball.add(new THREE.PointLight(FIRE.glow, 90, e.radius * 3, 2));

  ctx.push(ball, 0.45, (obj, _dt, k) => {
    // Out fast, then collapse — a detonation, not a bloom.
    const out = 1 - Math.pow(1 - k, 3);
    obj.scale.setScalar(0.25 + out * 1.05);
    obj.children.forEach((child, i) => {
      if (child instanceof THREE.PointLight) child.intensity = 90 * (1 - k) * (1 - k);
      else child.rotation.set(k * (2 + i), k * (3 - i), 0);
    });
    setOpacity(obj, (1 - k) * (1 - k * 0.4));
  });

  // The pressure ring along the deck.
  const ringGeo = new THREE.RingGeometry(0.8, 1.15, 40);
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, fire(FIRE.mid, 0.8));
  ring.position.set(e.pos.x, 0.07, e.pos.z);
  ctx.push(ring, 0.5, (obj, _dt, k) => {
    const eased = 1 - Math.pow(1 - k, 2.2);
    obj.scale.setScalar((e.radius * eased) / 1.0);
    setOpacity(obj, (1 - k) * 0.8);
  });

  // Scorched ground left behind — the only lasting mark, and the thing that
  // tells you where the blast actually was after the light has gone.
  const scorchGeo = new THREE.CircleGeometry(e.radius * 0.85, 24);
  scorchGeo.rotateX(-Math.PI / 2);
  const scorch = new THREE.Mesh(
    scorchGeo,
    new THREE.MeshBasicMaterial({ color: 0x140d09, transparent: true, opacity: 0.5 }),
  );
  scorch.position.set(e.pos.x, 0.025, e.pos.z);
  ctx.push(scorch, 1.6, (obj, _dt, k) => setOpacity(obj, (1 - k) * 0.5));

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    smokePuff(ctx, e.pos.x + Math.cos(a) * e.radius * 0.6, 0.9, e.pos.z + Math.sin(a) * e.radius * 0.6, 0.9, 1.5);
  }
  ctx.embers(e.pos.x, 1.0, e.pos.z, 36, 11, 1.1, FIRE.spark);
};

/**
 * CINDER FALL — the meteor's landing.
 *
 * The lobbed ember was landing with the same small generic burst as everything
 * else that shatters. A meteor leaves a CRATER: a flash, a low fire ring at the
 * true burst radius, and smoke that outlives all of it.
 */
const cinderFall = (ctx: EffectContext, e: { pos: { x: number; z: number }; height: number; radius: number }): void => {
  const flash = new THREE.Group();
  flash.position.set(e.pos.x, Math.max(0.4, e.height * 0.5), e.pos.z);
  flash.add(new THREE.Mesh(new THREE.IcosahedronGeometry(e.radius * 0.42, 3), fire(FIRE.core, 1)));
  flash.add(new THREE.Mesh(new THREE.IcosahedronGeometry(e.radius * 0.7, 3), fire(FIRE.mid, 0.5)));
  flash.add(new THREE.PointLight(FIRE.glow, 70, e.radius * 4, 2));
  ctx.push(flash, 0.4, (obj, _dt, k) => {
    obj.scale.setScalar(0.4 + k * 1.6);
    obj.traverse((c) => {
      if (c instanceof THREE.PointLight) c.intensity = 70 * (1 - k);
    });
    setOpacity(obj, (1 - k) * (1 - k));
  });

  const ringGeo = new THREE.RingGeometry(0.5, 0.85, 32);
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, fire(FIRE.glow, 0.75));
  ring.position.set(e.pos.x, 0.06, e.pos.z);
  ctx.push(ring, 0.55, (obj, _dt, k) => {
    obj.scale.setScalar((e.radius * (1 - Math.pow(1 - k, 2))) / 0.7);
    setOpacity(obj, (1 - k) * 0.75);
  });

  smokePuff(ctx, e.pos.x, 0.8, e.pos.z, e.radius * 0.55, 1.8);
  ctx.embers(e.pos.x, 0.6, e.pos.z, 28, 8.5, 1.0, FIRE.spark);
};

export const FIRE_EFFECTS: Record<string, AbilityEffects> = {
  backdraft: { aoe: backdraft },
  cinder_fall: { shatter: cinderFall },
};
