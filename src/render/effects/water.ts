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
import { setOpacity, type AbilityEffects, type EffectContext } from './types';

const WATER = paletteOf('water');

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
  const material=fire(WATER.mid,0.5);
  const stream=new THREE.Mesh(geo,material);stream.frustumCulled=false;group.add(stream);
  const animate=(_object:THREE.Object3D,_dt:number,k:number) => {
    // The cast has already cracked the whip at k=0; follow-through curls and recoils from there.
    const reach=1-Math.pow(k,1.5)*0.8;
    for(let i=0;i<=segments;i++) {
      const u=i/segments;
      const angle=(u-0.5)*e.halfAngle*1.5+k*0.65;
      const r=e.range*u*reach;
      const x=Math.sin(angle)*r, z=-Math.cos(angle)*r;
      const y=Math.sin(u*Math.PI)*0.3+Math.sin(u*12-k*10)*u*0.08;
      const width=(0.115*(1-u)+0.012)*(1-k*0.5);
      for(let j=0;j<sides;j++) {
        const a=j/sides*Math.PI*2, n=(i*sides+j)*3;
        positions[n]=x+Math.cos(angle)*Math.cos(a)*width;
        positions[n+1]=y+Math.sin(a)*width;
        positions[n+2]=z+Math.sin(angle)*Math.cos(a)*width;
      }
    }
    geo.getAttribute('position').needsUpdate=true;
    material.opacity=0.55*(1-k);
  };
  animate(group,0,0);ctx.push(group,0.36,animate);
  ctx.embers(e.from.x,e.height+1.2,e.from.z,8,3,0.4,WATER.spark);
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
      fire(i % 2 ? WATER.mid : WATER.glow, 0.45),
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

  ctx.embers(e.pos.x, 0.4, e.pos.z, 24, 4, 0.9, WATER.spark);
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
  const ring = new THREE.Mesh(ringGeo, fire(WATER.core, 0.85));
  ring.position.set(e.pos.x, 0.06, e.pos.z);
  ctx.push(ring, 0.5, (obj, _dt, k) => {
    const eased = 1 - Math.pow(1 - k, 2.4);
    obj.scale.setScalar((e.radius * eased) / 1.05);
    setOpacity(obj, (1 - k) * 0.85);
  });

  // Spikes, thrown outward in a rough ring so the eruption follows the wave.
  const count = 16;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.3;
    const dist = e.radius * (0.35 + Math.random() * 0.6);
    const height = 0.9 + Math.random() * 1.3;

    const spike = new THREE.Mesh(new THREE.OctahedronGeometry(0.3 + Math.random() * 0.18, 0), fire(WATER.core, 0.8));
    spike.scale.set(0.55, height, 0.55);
    spike.position.set(e.pos.x + Math.cos(a) * dist, -height, e.pos.z + Math.sin(a) * dist);
    spike.rotation.y = Math.random() * 3;

    const delay = (dist / e.radius) * 0.22;
    ctx.push(spike, 0.9, (obj, _dt, k) => {
      const local = Math.max(0, (k - delay) / (1 - delay));
      // Punch up fast, hold, then melt back down rather than sinking like rock.
      const up = local < 0.18 ? local / 0.18 : 1;
      obj.position.y = -height + up * height * 1.15;
      setOpacity(obj, local > 0.55 ? (1 - (local - 0.55) / 0.45) * 0.8 : 0.8);
    });
  }

  ctx.embers(e.pos.x, 0.5, e.pos.z, 26, 6, 1.0, WATER.spark);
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
      fire(i % 2 ? WATER.mid : WATER.glow, 0.5),
    );
    band.rotation.set((i / 6) * Math.PI, (i / 6) * Math.PI * 1.7, 0);
    band.userData.spin = (i % 2 ? 1 : -1) * (2.2 + i * 0.5);
    band.position.y = 1.6;
    group.add(band);
  }

  // The frozen core that arrives once the cage has closed.
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(e.radius * 0.3, 3), fire(WATER.core, 0));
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

  ctx.embers(e.pos.x, 1.6, e.pos.z, 34, 5, 1.2, WATER.spark);
};

export const WATER_EFFECTS: Record<string, AbilityEffects> = {
  water_whip: { arc: waterWhip },
  riptide: { vortex: riptide },
  frost_nova: { aoe: frostNova },
  tidal_coil: { vortex: tidalCoil },
};
