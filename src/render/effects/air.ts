/**
 * GALE'S EFFECTS.
 *
 * Air is the hard one: the element is invisible, so every effect here is really
 * a drawing of what the air DISTURBS — dust caught in it, debris dragged along,
 * the streaked edge where fast air meets still air. Nothing in this file is
 * allowed to look like a glowing projectile, which is what the generic
 * fallbacks made Gale look like.
 *
 * The shared vocabulary is: thin curved SHEETS for moving air, orbiting FLECKS
 * for the debris it carries, and rings only where the motion is genuinely
 * radial. No solid bodies, no fireballs.
 */
import * as THREE from 'three';
import { fire, matter, paletteOf } from '../materials';
import { setOpacity, type AbilityEffects, type EffectContext } from './types';

const AIR = paletteOf('air');
const DUST = 0xbfae96;

/**
 * A curved sheet of moving air. This is Gale's basic mark: wide, thin, and
 * bowed, so it reads as a surface of wind rather than an object.
 */
const windSheet = (radius: number, height: number, arc: number, opacity: number): THREE.Mesh => {
  const geo = new THREE.CylinderGeometry(radius, radius, height, 14, 1, true, Math.PI - arc / 2, arc);
  return new THREE.Mesh(geo, fire(AIR.mid, opacity));
};

/** Small tumbling chips of debris, for anything the wind picks up. */
const debris = (ctx: EffectContext, count: number, place: (i: number) => THREE.Vector3, life: number): void => {
  for (let i = 0; i < count; i++) {
    const chip = new THREE.Mesh(new THREE.TetrahedronGeometry(0.05 + Math.random() * 0.09, 0), matter(DUST));
    const start = place(i);
    chip.position.copy(start);
    const spin = new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12);
    const drift = new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2.5, (Math.random() - 0.5) * 3);
    ctx.push(chip, life, (obj, dt, k) => {
      obj.position.addScaledVector(drift, dt);
      obj.rotation.x += spin.x * dt;
      obj.rotation.y += spin.y * dt;
      setOpacity(obj, 1 - k * k);
    });
  }
};

/* ------------------------------------------------------------------ */

/**
 * CYCLONE SWEEP — a spinning shove at close quarters.
 *
 * Was drawing the same flat glowing wedge on the floor as Water's whip and
 * Earth's fist. It is a body rotating through a full turn, so the effect is a
 * ring of sheets that SPINS: three vanes chasing each other around the caster,
 * widening as they go.
 */
const cycloneSweep = (ctx: EffectContext, e: { from: { x: number; z: number }; height: number; yaw: number; range: number }): void => {
  const group = new THREE.Group();
  group.position.set(e.from.x, e.height + 0.9, e.from.z);
  group.rotation.y = -e.yaw;

  for (let i = 0; i < 3; i++) {
    const vane = windSheet(e.range * 0.55, 1.5 - i * 0.3, 2.4, 0.3 - i * 0.07);
    vane.rotation.y = (i / 3) * Math.PI * 2;
    vane.position.y = i * 0.25 - 0.2;
    vane.name = `vane${i}`;
    group.add(vane);
  }

  ctx.push(group, 0.34, (obj, dt, k) => {
    // Spins up hard and flings outward — the shove is the point of the move.
    obj.rotation.y += dt * 26;
    obj.scale.set(1 + k * 0.85, 1 - k * 0.25, 1 + k * 0.85);
    setOpacity(obj, (1 - k) * 0.9);
  });

  debris(ctx, 10, () => {
    const a = Math.random() * Math.PI * 2;
    const r = e.range * (0.3 + Math.random() * 0.5);
    return new THREE.Vector3(e.from.x + Math.cos(a) * r, e.height + 0.5 + Math.random() * 1.4, e.from.z + Math.sin(a) * r);
  }, 0.7);

  ctx.embers(e.from.x, e.height + 1.0, e.from.z, 14, 7, 0.5, AIR.spark);
};

/**
 * UPDRAFT — a column of wind that throws them straight up.
 *
 * Was borrowing Earth's shockwave, which heaved rock slabs out of the floor
 * under an airbender. A rising column has to read VERTICALLY, so this is a
 * stack of rings climbing the column with debris spiralling up through them.
 */
const updraft = (ctx: EffectContext, e: { pos: { x: number; z: number }; radius: number }): void => {
  const group = new THREE.Group();
  group.position.set(e.pos.x, 0, e.pos.z);

  // The column wall: a tall open cylinder, so you can see the volume it fills.
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(e.radius * 0.85, e.radius * 0.55, 7, 20, 1, true),
    fire(AIR.glow, 0.14),
  );
  wall.position.y = 3.5;
  group.add(wall);

  // Rings climbing it — the motion cue that says "up", not "out".
  for (let i = 0; i < 5; i++) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(e.radius * (0.5 + i * 0.1), 0.07, 10, 64),
      fire(AIR.mid, 0.5 - i * 0.06),
    );
    ring.rotation.x = Math.PI / 2;
    ring.userData.offset = i * 1.1;
    ring.name = `ring${i}`;
    group.add(ring);
  }

  ctx.push(group, 0.85, (obj, _dt, k) => {
    obj.children.forEach((child) => {
      const off = child.userData.offset as number | undefined;
      if (off === undefined) return;
      // Each ring rises on its own phase and wraps, so the column keeps
      // flowing upward for the whole life of the effect.
      child.position.y = ((off + k * 8) % 6.5) + 0.2;
      child.scale.setScalar(1 + child.position.y * 0.06);
    });
    setOpacity(obj, (1 - k) * 0.95);
  });

  debris(ctx, 16, () => {
    const a = Math.random() * Math.PI * 2;
    const r = e.radius * Math.random() * 0.8;
    return new THREE.Vector3(e.pos.x + Math.cos(a) * r, 0.1 + Math.random() * 0.5, e.pos.z + Math.sin(a) * r);
  }, 1.1);

  ctx.embers(e.pos.x, 0.4, e.pos.z, 26, 9, 1.1, AIR.spark);
};

/**
 * VACUUM VORTEX — a towering tornado.
 *
 * The ultimate shared its stacked-rings look with Water's Riptide and Earth's
 * Stone Grasp, which made the biggest moment in Gale's kit look like a utility
 * button. A tornado is a tall twisted FUNNEL, so that is what this builds:
 * eight stacked sheets of increasing radius, each rotated further round than
 * the last, giving the twist for free.
 */
const vacuumVortex = (ctx: EffectContext, e: { pos: { x: number; z: number }; radius: number }): void => {
  const group = new THREE.Group();
  group.position.set(e.pos.x, 0, e.pos.z);

  const layers = 8;
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    // Narrow at the deck, flaring wide at the top: the classic funnel read.
    const r = e.radius * (0.18 + t * 0.85);
    const shell = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r * 0.78, 2.6, 18, 1, true),
      fire(i % 2 ? AIR.mid : AIR.glow, 0.2 - t * 0.09),
    );
    shell.position.y = 0.6 + t * 11;
    shell.rotation.y = t * 2.4;
    shell.userData.spin = 4 + i * 0.8;
    group.add(shell);
  }

  // Debris ring dragged round the base, where a real tornado does its damage.
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const chip = new THREE.Mesh(new THREE.TetrahedronGeometry(0.16, 0), matter(DUST));
    chip.position.set(Math.cos(a) * e.radius * 0.5, 0.4, Math.sin(a) * e.radius * 0.5);
    chip.userData.angle = a;
    chip.userData.orbit = true;
    group.add(chip);
  }

  group.add(new THREE.PointLight(AIR.glow, 50, e.radius * 2, 2));

  ctx.push(group, 1.5, (obj, dt, k) => {
    obj.children.forEach((child) => {
      const spin = child.userData.spin as number | undefined;
      if (spin !== undefined) child.rotation.y += spin * dt;
      if (child.userData.orbit) {
        // Debris spirals outward and upward as the storm throws it clear.
        child.userData.angle += dt * 7;
        const r = e.radius * (0.5 + k * 0.9);
        child.position.set(Math.cos(child.userData.angle) * r, 0.4 + k * 5, Math.sin(child.userData.angle) * r);
        child.rotation.x += dt * 9;
      }
      if (child instanceof THREE.PointLight) child.intensity = 50 * (1 - k);
    });
    // Grows as it builds, then tears apart.
    obj.scale.set(1 + k * 0.5, 1, 1 + k * 0.5);
    setOpacity(obj, k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85);
  });

  ctx.embers(e.pos.x, 1.0, e.pos.z, 44, 12, 1.4, AIR.spark);
};

/**
 * RAZOR GALE — a blade of compressed air drawn across the whole arena.
 *
 * Replaces the generic `beam` handler, which drew Fire's orange forked
 * lightning out of an airbender's hands. A discharge forks and strobes; a cut
 * does not. This is one clean plane that snaps to full length instantly, then
 * leaves a thin scar of disturbed air hanging in the line it took.
 */
const razorGale = (ctx: EffectContext, e: { from: { x: number; z: number }; height: number; yaw: number; range: number }): void => {
  const dir = { x: Math.sin(e.yaw), z: -Math.cos(e.yaw) };
  const mid = { x: e.from.x + dir.x * e.range * 0.5, z: e.from.z + dir.z * e.range * 0.5 };

  const group = new THREE.Group();
  group.position.set(mid.x, e.height + 1.25, mid.z);
  group.rotation.y = -e.yaw;

  // The cut itself: a tall, paper-thin plane down the firing line. Vertical
  // rather than flat, so it reads as a slash through the air and not as a
  // beam lying on the floor.
  const bladeGeo = new THREE.PlaneGeometry(0.5, e.range);
  bladeGeo.rotateY(Math.PI / 2);
  const blade = new THREE.Mesh(bladeGeo, fire(0xffffff, 0.95));
  blade.name = 'blade';
  group.add(blade);

  // Two wider, dimmer sheets either side: the pressure wave the cut drags with
  // it. This is the whole "you can see air only by what it moves" idea.
  for (const side of [-1, 1]) {
    const sheetGeo = new THREE.PlaneGeometry(2.4, e.range * 0.96);
    sheetGeo.rotateY(Math.PI / 2);
    const sheet = new THREE.Mesh(sheetGeo, fire(AIR.glow, 0.22));
    sheet.position.x = side * 0.5;
    sheet.name = `wake${side}`;
    group.add(sheet);
  }

  group.add(new THREE.PointLight(AIR.core, 40, 18, 2));

  ctx.push(group, 0.42, (obj, _dt, k) => {
    // Snap open, hang, then thin out to nothing — a cut, not a fade.
    const open = Math.min(1, k / 0.08);
    const thin = k < 0.25 ? 1 : 1 - (k - 0.25) / 0.75;
    obj.scale.set(1, open, 1);
    const b = obj.getObjectByName('blade');
    if (b) b.scale.x = 0.2 + thin * 0.8;
    obj.traverse((child) => {
      if (child instanceof THREE.PointLight) child.intensity = 40 * thin;
    });
    setOpacity(obj, thin);
  });

  // Debris torn along the line, densest at the caster's end where the air is
  // moving fastest.
  for (let i = 0; i < 7; i++) {
    const t = Math.pow(Math.random(), 1.6);
    ctx.embers(
      e.from.x + dir.x * e.range * t,
      e.height + 0.9 + Math.random() * 1.2,
      e.from.z + dir.z * e.range * t,
      3,
      5.5,
      0.55,
      AIR.spark,
    );
  }
};

export const AIR_EFFECTS: Record<string, AbilityEffects> = {
  cyclone_sweep: { arc: cycloneSweep },
  updraft: { aoe: updraft },
  vacuum_vortex: { vortex: vacuumVortex },
  razor_gale: { beam: razorGale },
};
