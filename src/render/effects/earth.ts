/**
 * STONE'S EFFECTS.
 *
 * Earth is MATTER, not light. Everything here uses the lit `matter` material
 * rather than the additive `fire` one — rock that glows reads as a fireball
 * with a brown tint, which is the trap the palette's `additive: false` flag
 * exists to warn about.
 *
 * The vocabulary is plates, chunks and dust, and the defining motion is
 * something being TORN OUT OF THE DECK. Stone never conjures; it takes.
 */
import * as THREE from 'three';
import { sandstone as matter } from './substances';
import { paletteOf } from '../materials';
import { debris, dust, flashLight, floorKick, shockRing } from './emitters';
import { setOpacity, type AbilityEffects, type EffectContext } from './types';

const EARTH = paletteOf('earth');

/** A rough chunk of rock, thrown with velocity and left to tumble and settle. */
const chunk = (
  ctx: EffectContext,
  x: number,
  y: number,
  z: number,
  size: number,
  vel: THREE.Vector3,
  life = 1.1,
): void => {
  const rock = new THREE.Mesh(
    new THREE.TetrahedronGeometry(size, 0),
    matter(Math.random() > 0.5 ? EARTH.mid : EARTH.glow),
  );
  rock.position.set(x, y, z);
  rock.castShadow = true;
  const spin = new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10);
  ctx.push(rock, life, (obj, dt, k) => {
    vel.y -= 17 * dt;
    obj.position.addScaledVector(vel, dt);
    if (obj.position.y < 0.07) {
      obj.position.y = 0.07;
      vel.y = Math.abs(vel.y) * 0.28;
      vel.x *= 0.62;
      vel.z *= 0.62;
    }
    obj.rotation.x += spin.x * dt;
    obj.rotation.z += spin.z * dt;
    if (k > 0.65) setOpacity(obj, (1 - k) / 0.35);
  });
};

/** Low dust cloud. Earth's equivalent of Fire's smoke — mass, hanging in air. */
const dustCloud = (ctx: EffectContext, x: number, y: number, z: number, radius: number, life: number): void => {
  dust(ctx.particles, x, Math.max(0.1, y - radius * 0.4), z, Math.round(5 + radius * 6), radius * 0.6, {
    size: radius * 1.3, speed: radius * 1.4, rise: 0.35, life: life * 1.2, alpha: 0.55,
  });
};

/* ------------------------------------------------------------------ */

/**
 * STONE FIST — rock plates snapping onto the arm and shattering off on impact.
 *
 * Was drawing the same flat glowing wedge as Water's whip: a firebender's
 * energy arc in earth colours. The punch cannot miss and it breaks poise harder
 * than anything else in the game, so it has to LOOK like mass arriving — the
 * plates are the wind-up made visible and the debris is the payoff.
 */
const stoneFist = (
  ctx: EffectContext,
  e: { from: { x: number; z: number }; height: number; yaw: number; range: number; halfAngle: number },
): void => {
  const dir = { x: Math.sin(e.yaw), z: -Math.cos(e.yaw) };
  const hitX = e.from.x + dir.x * e.range * 0.62;
  const hitZ = e.from.z + dir.z * e.range * 0.62;

  // The gauntlet: plates in a rough cluster at the end of the swing, thrown
  // outward as it lands.
  const gauntlet = new THREE.Group();
  gauntlet.position.set(hitX, e.height + 1.1, hitZ);
  for (let i = 0; i < 7; i++) {
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.34 + Math.random() * 0.2, 0.16, 0.3 + Math.random() * 0.2),
      matter(i % 2 ? EARTH.mid : EARTH.glow),
    );
    const a = (i / 7) * Math.PI * 2;
    plate.position.set(Math.cos(a) * 0.4, Math.sin(a) * 0.35, 0);
    plate.rotation.set(Math.random() * 2, Math.random() * 2, Math.random() * 2);
    plate.userData.angle = a;
    gauntlet.add(plate);
  }

  ctx.push(gauntlet, 0.4, (obj, _dt, k) => {
    obj.children.forEach((child) => {
      const a = child.userData.angle as number | undefined;
      if (a === undefined) return;
      // The plates fly apart from the fist, which is the whole impact read.
      const r = 0.4 + k * 1.5;
      child.position.set(Math.cos(a) * r, Math.sin(a) * r * 0.9, k * 0.5);
      child.rotation.x += 0.24;
      child.rotation.y += 0.18;
    });
    setOpacity(obj, 1 - k * k);
  });

  // Impact dust and rubble at the point of contact.
  dustCloud(ctx, hitX, e.height + 0.8, hitZ, 0.85, 1.0);
  for (let i = 0; i < 8; i++) {
    const a = Math.random() * Math.PI * 2;
    chunk(
      ctx,
      hitX,
      e.height + 0.9,
      hitZ,
      0.1 + Math.random() * 0.14,
      new THREE.Vector3(Math.cos(a) * 4.5, 2 + Math.random() * 3, Math.sin(a) * 4.5),
    );
  }
  debris(ctx.particles, hitX, e.height + 1.0, hitZ, 14, 6, 0x6e5238, { size: 0.1, life: 0.9 });
  flashLight(ctx, hitX, e.height + 1.0, hitZ, 0xffe2b8, 18, 0.15, 6);
};

/**
 * STONE GRASP — hands of rock erupting to clamp them in place.
 *
 * Was the generic ring spiral shared with Water and Air. A root effect has to
 * say "your feet are held", so it is built at ankle height as jaws of rock
 * closing inward, and it STAYS UP for the duration rather than pulsing.
 */
const stoneGrasp = (ctx: EffectContext, e: { pos: { x: number; z: number }; radius: number }): void => {
  const group = new THREE.Group();
  group.position.set(e.pos.x, 0, e.pos.z);

  // Fingers of rock, angled inward like a closing hand.
  const fingers = 7;
  for (let i = 0; i < fingers; i++) {
    const a = (i / fingers) * Math.PI * 2;
    const r = e.radius * 0.4;
    const finger = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 1.5 + Math.random() * 0.5, 5),
      matter(i % 2 ? EARTH.mid : EARTH.glow),
    );
    finger.position.set(Math.cos(a) * r, -1.5, Math.sin(a) * r);
    // Leaning in toward the centre: a grip, not a fence.
    finger.rotation.set(Math.cos(a) * 0.4, 0, -Math.sin(a) * 0.4);
    finger.castShadow = true;
    finger.userData.rise = true;
    group.add(finger);
  }

  ctx.push(group, 1.0, (obj, _dt, k) => {
    const up = Math.min(1, k / 0.15);
    obj.children.forEach((child) => {
      if (!child.userData.rise) return;
      child.position.y = -1.5 + up * 2.0;
    });
    // Holds, then sinks back at the very end — matching the root duration.
    if (k > 0.75) setOpacity(obj, (1 - k) / 0.25);
  });

  dustCloud(ctx, e.pos.x, 0.5, e.pos.z, e.radius * 0.3, 1.2);
  debris(ctx.particles, e.pos.x, 0.3, e.pos.z, 16, 5, 0x6e5238, { size: 0.1, life: 0.9 });
  floorKick(ctx.particles, e.pos.x, e.pos.z, null, 16, e.radius * 0.4);
};

/**
 * COLOSSUS FALL — a mountain landing where it was aimed.
 *
 * The ultimate's burst was the same generic shatter as a thrown pebble. What
 * lands is enormous, so this is a real crater: a deep dark disc, a ring of
 * upthrust plates around the rim, a wall of dust, and rock thrown clear.
 */
const colossusFall = (
  ctx: EffectContext,
  e: { pos: { x: number; z: number }; height: number; radius: number },
): void => {
  // The crater floor.
  const craterGeo = new THREE.CircleGeometry(e.radius * 0.8, 28);
  craterGeo.rotateX(-Math.PI / 2);
  const crater = new THREE.Mesh(
    craterGeo,
    new THREE.MeshBasicMaterial({ color: 0x1a1108, transparent: true, opacity: 0.65 }),
  );
  crater.position.set(e.pos.x, 0.03, e.pos.z);
  ctx.push(crater, 2.4, (obj, _dt, k) => setOpacity(obj, (1 - k) * 0.65));

  // Plates thrust up around the rim, tilted outward by the impact.
  const rim = 14;
  for (let i = 0; i < rim; i++) {
    const a = (i / rim) * Math.PI * 2 + Math.random() * 0.2;
    const dist = e.radius * (0.7 + Math.random() * 0.25);
    const h = 1.4 + Math.random() * 1.6;
    const plate = new THREE.Mesh(
      new THREE.ConeGeometry(0.5 + Math.random() * 0.4, h, 5),
      matter(i % 2 ? EARTH.mid : EARTH.glow),
    );
    plate.position.set(e.pos.x + Math.cos(a) * dist, -h, e.pos.z + Math.sin(a) * dist);
    // Leaning AWAY from the centre: blown outward by whatever landed.
    plate.rotation.set(-Math.cos(a) * 0.45, Math.random() * 3, Math.sin(a) * 0.45);
    plate.castShadow = true;
    const delay = (dist / e.radius) * 0.1;
    ctx.push(plate, 2.0, (obj, _dt, k) => {
      const local = Math.max(0, (k - delay) / (1 - delay));
      const up = local < 0.12 ? local / 0.12 : 1;
      obj.position.y = -h + up * h * 0.85;
      if (local > 0.7) setOpacity(obj, (1 - local) / 0.3);
    });
  }

  // A wall of dust ringing the impact — the thing that sells the scale.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    dustCloud(ctx, e.pos.x + Math.cos(a) * e.radius * 0.75, 0.7, e.pos.z + Math.sin(a) * e.radius * 0.75, 1.5, 2.2);
  }

  // Rock thrown genuinely clear of the crater.
  for (let i = 0; i < 18; i++) {
    const a = Math.random() * Math.PI * 2;
    const speed = 6 + Math.random() * 7;
    chunk(
      ctx,
      e.pos.x + Math.cos(a) * e.radius * 0.4,
      0.6,
      e.pos.z + Math.sin(a) * e.radius * 0.4,
      0.18 + Math.random() * 0.3,
      new THREE.Vector3(Math.cos(a) * speed, 5 + Math.random() * 6, Math.sin(a) * speed),
      1.8,
    );
  }

  debris(ctx.particles, e.pos.x, 0.6, e.pos.z, 46, 12, 0x6e5238, { size: 0.16, life: 1.6 });
  floorKick(ctx.particles, e.pos.x, e.pos.z, null, 40, e.radius * 0.8);
  shockRing(ctx.particles, e.pos.x, 0.12, e.pos.z, e.radius * 1.3, 0.5, 0xd8c3a0, 0.25);
  flashLight(ctx, e.pos.x, 1.5, e.pos.z, 0xffd9a0, 60, 0.35, e.radius * 3);
};

export const EARTH_EFFECTS: Record<string, AbilityEffects> = {
  stone_fist: { arc: stoneFist },
  stone_grasp: { vortex: stoneGrasp },
  colossus_fall: { shatter: colossusFall },
};
