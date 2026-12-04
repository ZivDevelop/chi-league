import { liquid } from './substances';
/**
 * TIDE'S EFFECTS.
 *
 * Water's vocabulary is VOLUME and CONTINUITY: it arrives as a connected body
 * that stretches and recoils, never as a puff or a spark. Ice is the opposite —
 * hard, faceted, and it shatters. Keeping those two readable against each other
 * is most of what makes Tide legible, because the frost stacks that set up its
 * ultimate come from the ice half of the kit.
 */
import * as THREE from 'three';
import { fire, paletteOf } from '../materials';
import { flashLight, glints, mist, shockRing, spray } from './emitters';
import { BLEND, RAMP, SPRITE } from '../particles';
import { setOpacity, type AbilityEffects, type EffectContext } from './types';

const WATER = paletteOf('water');
const FROST = 0xeaf8ff;
const tmp = new THREE.Vector3();

/** Ice that is lit like a solid, not a glowing additive shape. */
const ice = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({
  color: 0xcbeaf7, emissive: 0x1d4a66, emissiveIntensity: 0.6,
  roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.85, envMapIntensity: 1.6,
});

/* ------------------------------------------------------------------ */

/**
 * WATER WHIP — a real arm of water, not a wedge on the floor.
 *
 * The old effect drew the swept ARC as a flat glowing ring segment: accurate
 * about where the hitbox was, and completely silent about what had happened.
 * A whip is a connected body that extends, cracks through the arc and recoils,
 * so this is a chain of segments laid along the sweep and animated as one
 * travelling wave. The arc is still drawn underneath, faintly, because the
 * hitbox information was genuinely useful.
 */
const waterWhip = (
  ctx: EffectContext,
  e: { from: { x: number; z: number }; height: number; yaw: number; range: number; halfAngle: number },
): void => {
  const group = new THREE.Group();
  group.position.set(e.from.x, e.height + 1.15, e.from.z); group.rotation.y = -e.yaw;
  const segments=80, sides=10;
  const geo=new THREE.BufferGeometry();
  const positions=new Float32Array((segments+1)*sides*3);
  geo.setAttribute('position',new THREE.BufferAttribute(positions,3));
  const indices:number[]=[];
  for(let i=0;i<segments;i++) for(let j=0;j<sides;j++) {
    const a=i*sides+j,b=i*sides+(j+1)%sides,c=a+sides,d=b+sides;
    indices.push(a,c,b,b,c,d);
  }
  geo.setIndex(indices);
  const material=liquid();
  const stream=new THREE.Mesh(geo,material);stream.frustumCulled=false;group.add(stream);
  const animate=(_object:THREE.Object3D,_dt:number,k:number) => {
    // The cast has already cracked the whip at k=0; follow-through curls and recoils from there.
    const reach=1-Math.pow(k,1.5)*0.8;
    for(let i=0;i<=segments;i++) {
      const u=i/segments;
      const angle=(u-0.5)*e.halfAngle*1.55 + Math.sin(k*Math.PI*1.5-u*2.2)*0.62;
      const r=e.range*u*reach;
      const x=Math.sin(angle)*r, z=-Math.cos(angle)*r;
      const y=Math.sin(u*Math.PI)*0.92+Math.sin(u*9-k*12)*u*0.34;
      const swell=0.16*Math.exp(-Math.pow((u-k*1.4)/0.2,2));
      const width=(0.095+0.30*Math.sin(Math.PI*u)+swell)*(1-k*0.42);
      for(let j=0;j<sides;j++) {
        const a=j/sides*Math.PI*2, n=(i*sides+j)*3;
        positions[n]=x+Math.cos(angle)*Math.cos(a)*width;
        positions[n+1]=y+Math.sin(a)*width*0.76;
        positions[n+2]=z+Math.sin(angle)*Math.cos(a)*width;
      }
    }
    geo.getAttribute('position').needsUpdate=true;
    geo.computeVertexNormals();
    material.opacity=0.88*(1-k*k);
  };
  animate(group,0,0);ctx.push(group,0.48,animate);
  // Water flung off the length of the arm as it cracks: droplets thrown along
  // the swing, heaviest at the tip, with a little mist hanging behind.
  for (let i = 1; i <= 6; i++) {
    const u = i / 6;
    const a = e.yaw + (u - 0.5) * e.halfAngle * 1.5;
    const r = e.range * u;
    const px = e.from.x + Math.sin(a) * r, pz = e.from.z - Math.cos(a) * r;
    tmp.set(Math.cos(a), 0.35, Math.sin(a)).normalize();
    spray(ctx.particles, px, e.height + 1.2, pz, Math.round(3 + u * 6), 3 + u * 4, WATER.spark, { dir: tmp, spread: 0.65, size: 0.14, mist: i % 2 });
  }
};

/**
 * RIPTIDE — water rushing inward across the floor.
 *
 * Was the generic stacked-rings vortex shared with Earth and Air. A riptide is
 * a horizontal SHEET of water dragging along the deck, so this is a set of
 * curved surges converging on the caster, staying low and flat throughout.
 */
const riptide = (ctx: EffectContext, e: { pos: { x: number; z: number }; radius: number }): void => {
  const group = new THREE.Group();
  group.position.set(e.pos.x, 0, e.pos.z);

  // Surges sweeping in from every side.
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const surge = new THREE.Mesh(
      new THREE.CylinderGeometry(e.radius * 0.42, e.radius * 0.42, 1.0, 10, 1, true, Math.PI - 0.55, 1.1),
      liquid(0.62),
    );
    surge.rotation.y = a;
    surge.position.y = 0.5;
    surge.userData.angle = a;
    group.add(surge);
  }

  // A low disc marking the pull's true reach — hitbox-truthful, like the
  // shockwave it replaces.
  const discGeo = new THREE.RingGeometry(e.radius * 0.9, e.radius, 40);
  discGeo.rotateX(-Math.PI / 2);
  const disc = new THREE.Mesh(discGeo, fire(WATER.core, 0.5));
  disc.position.y = 0.05;
  disc.name = 'rim';
  group.add(disc);

  group.add(new THREE.PointLight(WATER.glow, 26, e.radius * 1.4, 2));

  ctx.push(group, 0.7, (obj, dt, k) => {
    obj.children.forEach((child) => {
      const a = child.userData.angle as number | undefined;
      if (a !== undefined) {
        // Each surge rushes IN toward the caster and flattens as it arrives.
        const r = e.radius * (1 - k * 0.85);
        child.position.set(Math.sin(a) * r * 0.35, 0.5 - k * 0.3, -Math.cos(a) * r * 0.35);
        child.scale.set(1 - k * 0.4, 1 - k * 0.6, 1 - k * 0.4);
        child.rotation.y = a + k * 1.2;
      }
      if (child instanceof THREE.PointLight) child.intensity = 26 * (1 - k);
    });
    const rim = obj.getObjectByName('rim');
    if (rim) {
      rim.scale.setScalar(1 - k * 0.75);
      setOpacity(rim, (1 - k) * 0.5);
    }
    obj.rotation.y += dt * 1.4;
  });

  // Spray dragged across the deck toward the caster, and foam hanging low.
  for (let i = 0; i < 10; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = e.radius * (0.6 + Math.random() * 0.4);
    tmp.set(-Math.cos(a), 0.25, -Math.sin(a)).normalize();
    spray(ctx.particles, e.pos.x + Math.cos(a) * r, 0.2, e.pos.z + Math.sin(a) * r, 5, e.radius * 1.6, WATER.spark, { dir: tmp, spread: 0.3, size: 0.08, life: 0.6, mist: 1 });
  }
  mist(ctx.particles, e.pos.x, 0.15, e.pos.z, 10, e.radius * 0.5, 0xd8f6ff, 0.4, 1.4, 1.2);
  glints(ctx.particles, e.pos.x, 0.5, e.pos.z, 10, 3);
};

/**
 * FROST NOVA — a ring of ice spikes erupting from the floor.
 *
 * Was drawing Earth's rock slabs, which is the single most wrong-element visual
 * in the game: a waterbender heaving stone. Ice is faceted and it grows in
 * SPIKES, so these are octahedra punching up out of the deck and staying up
 * briefly, unlike Earth's slabs which heave and sink back.
 */
const frostNova = (ctx: EffectContext, e: { pos: { x: number; z: number }; radius: number }): void => {
  // The freezing wave itself, expanding to the ability's true radius.
  const ringGeo = new THREE.RingGeometry(0.85, 1.2, 44);
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, fire(WATER.core, 0.45));
  ring.position.set(e.pos.x, 0.06, e.pos.z);
  ctx.push(ring, 0.5, (obj, _dt, k) => {
    const eased = 1 - Math.pow(1 - k, 2.4);
    obj.scale.setScalar((e.radius * eased) / 1.05);
    setOpacity(obj, (1 - k) * 0.45);
  });
  // Frost breath rolling out along the deck with the wave, and a cold flash.
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    mist(ctx.particles, e.pos.x + Math.cos(a) * e.radius * 0.3, 0.15, e.pos.z + Math.sin(a) * e.radius * 0.3, 2, 0.3, FROST, e.radius * 0.9, 1.3, 1.1);
  }
  shockRing(ctx.particles, e.pos.x, 0.1, e.pos.z, e.radius, 0.45, FROST, 0.3);
  flashLight(ctx, e.pos.x, 1.2, e.pos.z, WATER.glow, 40, 0.5, e.radius * 2.5);

  // Spikes, thrown outward in a rough ring so the eruption follows the wave.
  const count = 16;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.3;
    const dist = e.radius * (0.35 + Math.random() * 0.6);
    const height = 0.9 + Math.random() * 1.3;

    const spike = new THREE.Mesh(new THREE.OctahedronGeometry(0.3 + Math.random() * 0.18, 0), ice());
    spike.castShadow = true;
    spike.scale.set(0.55, height, 0.55);
    spike.position.set(e.pos.x + Math.cos(a) * dist, -height, e.pos.z + Math.sin(a) * dist);
    spike.rotation.y = Math.random() * 3;

    const delay = (dist / e.radius) * 0.22;
    ctx.push(spike, 0.9, (obj, _dt, k) => {
      const local = Math.max(0, (k - delay) / (1 - delay));
      // Punch up fast, hold, then melt back down rather than sinking like rock.
      const up = local < 0.18 ? local / 0.18 : 1;
      obj.position.y = -height + up * height * 1.15;
      setOpacity(obj, local > 0.55 ? (1 - (local - 0.55) / 0.45) * 0.85 : 0.85);
    });
    // Ice chips where each spike breaks the deck.
    glints(ctx.particles, spike.position.x, 0.3, spike.position.z, 3, 4, FROST);
  }
};

/**
 * TIDAL COIL — a water prison that lifts them off the ground, then freezes.
 *
 * The ultimate used to draw the same ring spiral as every other vortex in the
 * game. It is a capture, so it reads as a SPHERE closing in: bands of water
 * tightening around a volume, then ice crystallising over the whole thing.
 */
const tidalCoil = (ctx: EffectContext, e: { pos: { x: number; z: number }; radius: number }): void => {
  const group = new THREE.Group();
  group.position.set(e.pos.x, 0, e.pos.z);

  // Bands of water sweeping in on different axes: the cage closing.
  for (let i = 0; i < 6; i++) {
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(e.radius * 0.55, 0.16, 10, 64),
      liquid(0.78),
    );
    band.rotation.set((i / 6) * Math.PI, (i / 6) * Math.PI * 1.7, 0);
    band.userData.spin = (i % 2 ? 1 : -1) * (2.2 + i * 0.5);
    band.position.y = 1.6;
    group.add(band);
  }

  // The frozen core that arrives once the cage has closed.
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(e.radius * 0.3, 1), ice());
  setOpacity(core, 0);
  core.position.y = 1.6;
  core.name = 'core';
  group.add(core);

  group.add(new THREE.PointLight(WATER.glow, 55, e.radius * 1.6, 2));

  ctx.push(group, 1.2, (obj, dt, k) => {
    obj.children.forEach((child) => {
      const spin = child.userData.spin as number | undefined;
      if (spin !== undefined) child.rotation.z += spin * dt;
      if (child instanceof THREE.PointLight) child.intensity = 55 * (1 - k * 0.6);
    });
    // Closes hard over the first half, then holds frozen.
    const close = Math.min(1, k / 0.5);
    obj.scale.setScalar(1.5 - close * 0.75);

    const core = obj.getObjectByName('core');
    if (core) {
      // Ice crystallises only once the water has finished closing in.
      const freeze = Math.max(0, (k - 0.45) / 0.55);
      setOpacity(core, freeze * 0.9);
      core.scale.setScalar(0.4 + freeze * 1.5);
      core.rotation.set(k * 2, k * 3, 0);
    }
  });

  // Droplets orbiting the cage as it closes, then mist and ice glints.
  for (let i = 0; i < 60; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = e.radius * (0.6 + Math.random() * 0.3);
    ctx.particles.emit({
      x: e.pos.x + Math.cos(a) * r, y: 0.4 + Math.random() * 2.4, z: e.pos.z + Math.sin(a) * r,
      vy: (Math.random() - 0.5) * 0.6, life: 0.9 + Math.random() * 0.4,
      size: 0.08, endSize: 0.05, drag: 0.6, swirl: 5, swirlX: e.pos.x, swirlZ: e.pos.z, swirlPull: -r * 0.9,
      color: WATER.spark, alpha: 0.85, stretch: 0.8, delay: Math.random() * 0.25,
      sprite: SPRITE.DROP, ramp: RAMP.SOLID, blend: BLEND.ALPHA,
    });
  }
  mist(ctx.particles, e.pos.x, 1.0, e.pos.z, 14, e.radius * 0.5, 0xd8f6ff, 0.3, 1.6, 1.6);
  glints(ctx.particles, e.pos.x, 1.6, e.pos.z, 24, 5, FROST);
};

export const WATER_EFFECTS: Record<string, AbilityEffects> = {
  water_whip: { arc: waterWhip },
  riptide: { vortex: riptide },
  frost_nova: { aoe: frostNova },
  tidal_coil: { vortex: tidalCoil },
};
