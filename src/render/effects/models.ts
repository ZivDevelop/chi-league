import { liquid, sandstone } from './substances';
/**
 * Bespoke projectile models, keyed by ability id: what flies should look like
 * its name. A Puddle Bomb is a wobbling blob of water, not a blue fireball; a
 * Stone Disc is a spinning disc, not a lump; a Dust Devil is a little tornado.
 *
 * Every model points down -Z (the direction of travel) like the generic
 * bodies in vfx.ts, and owns its own motion through `userData.anim`, which the
 * renderer calls every frame instead of the generic tumble or flicker.
 * Moves whose generic body already fits (Ice Shard, Boulder Toss, Wind
 * Crescent...) and the ultimates with their own dressing are left out.
 */
import * as THREE from 'three';
import type { Projectile } from '@/sim/types';
import { fire, glow, matter, type ElementPalette } from '../materials';

export type ModelAnim = (obj: THREE.Object3D, dt: number, elapsed: number, p: Projectile) => void;
type Model = (radius: number, pal: ElementPalette, p: Projectile) => THREE.Group;

const LAVA = { rock: 0x2a1410, crack: 0xff5a14, hot: 0xffc04a };
const SAND = { body: 0xc9a46a, dark: 0x8a6a3c, wet: 0x6e5534 };

const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, name?: string): THREE.Mesh => {
  const m = new THREE.Mesh(geo, mat);
  if (name) m.name = name;
  return m;
};

/** A cone pointing forward (-Z), its base `back` units behind the tip. */
const forwardCone = (r: number, len: number, segs = 16): THREE.ConeGeometry => {
  const geo = new THREE.ConeGeometry(r, len, segs, 1, true);
  geo.rotateX(-Math.PI / 2);
  return geo;
};

/** A cone trailing backward (+Z) from the holder's centre: a tail or a wake. */
const tailCone = (r: number, len: number, segs = 10): THREE.ConeGeometry => {
  const geo = new THREE.ConeGeometry(r, len, segs, 1, true);
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, len / 2);
  return geo;
};

const light = (holder: THREE.Group, color: number, intensity = 10, range = 7): void => {
  holder.add(new THREE.PointLight(color, intensity, range, 2));
};

const jitter = (seed: number, i: number): number => {
  const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

// ------------------------------------------------------------------ fire --

/** Flame Lance: a long spear of fire with a white-hot point. */
const flameLance: Model = (r, pal) => {
  const h = new THREE.Group();
  const shaft = mesh(new THREE.CylinderGeometry(r * 0.22, r * 0.32, r * 7, 10, 1, true), fire(pal.mid, 0.8), 'body');
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = r * 2.2;
  h.add(shaft);
  const tip = mesh(forwardCone(r * 0.55, r * 2.4), fire(pal.core, 1), 'core');
  tip.position.z = -r * 2.2;
  h.add(tip);
  h.add(mesh(tailCone(r * 0.75, r * 8), fire(pal.glow, 0.28), 'corona'));
  light(h, pal.glow, 12, 8);
  h.userData.anim = ((o, _dt, t, p) => {
    const c = o.getObjectByName('corona');
    if (c) c.scale.set(1 + Math.sin(t * 40 + p.id) * 0.15, 1 + Math.cos(t * 37 + p.id) * 0.15, 1);
  }) as ModelAnim;
  return h;
};

/** A cluster of glowing embers that swarm around each other. */
const embers: Model = (r, pal, p) => {
  const h = new THREE.Group();
  const n = 6;
  for (let i = 0; i < n; i++) {
    const e = mesh(new THREE.IcosahedronGeometry(r * (0.28 + jitter(p.id, i) * 0.25), 1), fire(i % 2 ? pal.core : pal.mid, 0.95), `e${i}`);
    h.add(e);
  }
  h.add(mesh(new THREE.IcosahedronGeometry(r * 1.3, 2), fire(pal.glow, 0.18)));
  h.add(mesh(tailCone(r * 0.8, r * 5), fire(pal.glow, 0.2)));
  light(h, pal.glow, 8, 6);
  h.userData.anim = ((o, _dt, t, pp) => {
    for (let i = 0; i < n; i++) {
      const e = o.getObjectByName(`e${i}`);
      if (!e) continue;
      const a = t * (9 + i) + i * 1.7 + pp.id;
      e.position.set(Math.cos(a) * r * 0.7, Math.sin(a * 1.3) * r * 0.6, Math.sin(a) * r * 0.9 + i * r * 0.25);
    }
  }) as ModelAnim;
  return h;
};

/** A flare: a hot star with spiky rays that spin. */
const flare: Model = (r, pal) => {
  const h = new THREE.Group();
  h.add(mesh(new THREE.IcosahedronGeometry(r * 0.55, 2), fire(pal.core, 1), 'core'));
  const rays = new THREE.Group();
  rays.name = 'rays';
  for (let i = 0; i < 8; i++) {
    const ray = mesh(new THREE.ConeGeometry(r * 0.16, r * 1.9, 6, 1, true), fire(i % 2 ? pal.mid : pal.core, 0.85));
    const a = (i / 8) * Math.PI * 2;
    ray.position.set(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85, 0);
    ray.rotation.z = a - Math.PI / 2;
    rays.add(ray);
  }
  h.add(rays);
  h.add(mesh(new THREE.IcosahedronGeometry(r * 1.4, 2), fire(pal.glow, 0.25), 'corona'));
  h.add(mesh(tailCone(r * 0.7, r * 6), fire(pal.glow, 0.25)));
  light(h, pal.glow, 14, 8);
  h.userData.anim = ((o, dt, t, p) => {
    const ry = o.getObjectByName('rays');
    if (ry) { ry.rotation.z += dt * 10; ry.scale.setScalar(1 + Math.sin(t * 30 + p.id) * 0.12); }
  }) as ModelAnim;
  return h;
};

/** A comet: a blazing head and a long streaming tail. */
const comet: Model = (r, pal) => {
  const h = new THREE.Group();
  h.add(mesh(new THREE.IcosahedronGeometry(r * 0.6, 3), fire(pal.core, 1), 'core'));
  h.add(mesh(new THREE.IcosahedronGeometry(r * 0.95, 3), fire(pal.mid, 0.7), 'body'));
  h.add(mesh(tailCone(r * 1.0, r * 11, 12), fire(pal.glow, 0.3), 'tail'));
  h.add(mesh(tailCone(r * 0.55, r * 8, 10), fire(pal.mid, 0.45)));
  for (let i = 0; i < 3; i++) {
    const s = mesh(tailCone(r * 0.12, r * (6 + i * 2), 5), fire(pal.core, 0.6));
    const a = (i / 3) * Math.PI * 2;
    s.position.set(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, 0);
    h.add(s);
  }
  light(h, pal.glow, 16, 9);
  h.userData.anim = ((o, _dt, t, p) => {
    const tail = o.getObjectByName('tail');
    if (tail) tail.scale.set(1 + Math.sin(t * 25 + p.id) * 0.12, 1 + Math.cos(t * 21) * 0.12, 1 + Math.sin(t * 17) * 0.1);
  }) as ModelAnim;
  return h;
};

/** A smouldering coal: dark rock with glowing cracks and a flame cap. */
const cinder: Model = (r, pal) => {
  const h = new THREE.Group();
  const rock = mesh(new THREE.DodecahedronGeometry(r * 0.85, 0), matter(LAVA.rock), 'rock');
  h.add(rock);
  const cracks = mesh(new THREE.DodecahedronGeometry(r * 0.88, 0), new THREE.MeshBasicMaterial({ color: LAVA.crack, wireframe: true, transparent: true, opacity: 0.9 }), 'cracks');
  h.add(cracks);
  h.add(mesh(new THREE.IcosahedronGeometry(r * 1.3, 2), fire(pal.glow, 0.3), 'corona'));
  h.add(mesh(tailCone(r * 0.8, r * 5), fire(pal.mid, 0.35)));
  light(h, pal.glow, 10, 7);
  h.userData.anim = ((o, dt, t, p) => {
    for (const n of ['rock', 'cracks']) { const m = o.getObjectByName(n); if (m) { m.rotation.x += dt * 5; m.rotation.y += dt * 3; } }
    const c = o.getObjectByName('corona');
    if (c) c.scale.setScalar(1 + Math.sin(t * 33 + p.id) * 0.18);
  }) as ModelAnim;
  return h;
};

/** Molten rock: a heavy lump of lava, glowing seams and a dripping trail. */
const lavaRock: Model = (r) => {
  const h = new THREE.Group();
  const rock = mesh(new THREE.DodecahedronGeometry(r, 1), matter(LAVA.rock), 'rock');
  rock.scale.set(1, 0.85, 1.1);
  h.add(rock);
  const seams = mesh(new THREE.DodecahedronGeometry(r * 1.02, 1), new THREE.MeshBasicMaterial({ color: LAVA.crack, wireframe: true, transparent: true, opacity: 0.85 }), 'seams');
  seams.scale.copy(rock.scale);
  h.add(seams);
  h.add(mesh(new THREE.IcosahedronGeometry(r * 1.35, 2), fire(LAVA.crack, 0.22)));
  for (let i = 0; i < 3; i++) {
    const drip = mesh(new THREE.SphereGeometry(r * 0.2, 8, 6), fire(LAVA.hot, 0.95));
    drip.position.set((i - 1) * r * 0.5, -r * 0.4, r * (0.9 + i * 0.4));
    h.add(drip);
  }
  light(h, LAVA.crack, 12, 8);
  h.userData.anim = ((o, dt) => {
    for (const n of ['rock', 'seams']) { const m = o.getObjectByName(n); if (m) { m.rotation.x += dt * 4; m.rotation.z += dt * 2.5; } }
  }) as ModelAnim;
  return h;
};

/** A falling meteor: a burning rock wrapped in a fire tail. */
const meteor: Model = (r, pal, p) => {
  const h = lavaRock(r, pal, p);
  h.add(mesh(tailCone(r * 1.2, r * 9, 12), fire(pal.glow, 0.3)));
  h.add(mesh(tailCone(r * 0.7, r * 6, 10), fire(pal.mid, 0.5)));
  return h;
};

/** A firecracker: a red paper tube with a fizzing fuse. */
const firecracker: Model = (r, pal) => {
  const h = new THREE.Group();
  const tube = mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.45, r * 2.2, 12), new THREE.MeshStandardMaterial({ color: 0xd8262b, roughness: 0.6 }), 'tube');
  tube.rotation.x = Math.PI / 2;
  h.add(tube);
  for (const z of [-r * 0.7, r * 0.7]) {
    const band = mesh(new THREE.CylinderGeometry(r * 0.47, r * 0.47, r * 0.25, 12), new THREE.MeshStandardMaterial({ color: 0xf5c542, roughness: 0.5 }));
    band.rotation.x = Math.PI / 2;
    band.position.z = z;
    h.add(band);
  }
  const fuse = mesh(new THREE.CylinderGeometry(r * 0.06, r * 0.06, r * 0.8, 5), new THREE.MeshBasicMaterial({ color: 0x3a2a1a }));
  fuse.rotation.x = Math.PI / 2;
  fuse.position.z = r * 1.5;
  h.add(fuse);
  h.add(mesh(new THREE.IcosahedronGeometry(r * 0.35, 1), fire(pal.core, 1), 'spark'));
  h.getObjectByName('spark')!.position.z = r * 1.95;
  light(h, pal.glow, 8, 6);
  h.userData.anim = ((o, dt, t, p) => {
    const tb = o.getObjectByName('tube');
    if (tb) tb.rotation.y += dt * 14;
    const s = o.getObjectByName('spark');
    if (s) s.scale.setScalar(0.7 + Math.abs(Math.sin(t * 50 + p.id)) * 0.8);
  }) as ModelAnim;
  return h;
};

// ----------------------------------------------------------------- water --

/** A sphere of water: clear skin, a bright core and ripples running round it. */
const waterOrb: Model = (r) => {
  const holder=new THREE.Group();
  const head=mesh(new THREE.SphereGeometry(r,22,14),liquid(),'body');
  holder.add(head);
  // A trailing tongue narrows to a thread, then breaks into separated beads.
  const profile=[new THREE.Vector2(0,0),new THREE.Vector2(0.7*r,0.1*r),
    new THREE.Vector2(0.62*r,1.3*r),new THREE.Vector2(0.32*r,2.9*r),
    new THREE.Vector2(0.12*r,4.5*r),new THREE.Vector2(0.01,5.3*r)];
  const tail=mesh(new THREE.LatheGeometry(profile,14),liquid(0.85));
  tail.geometry.rotateX(Math.PI/2);holder.add(tail);
  const beads=Array.from({length:4},(_,i)=>{
    const bead=mesh(new THREE.SphereGeometry(r*(0.20-i*0.032),8,6),liquid(0.9));
    holder.add(bead);return bead;
  });
  holder.userData.anim=((_o,_dt,t,p)=>{
    const phase=t*18+p.id;
    head.scale.set(1.14+0.13*Math.sin(phase),1.02-0.10*Math.sin(phase),1.48);
    tail.rotation.y=0.13*Math.sin(phase);
    beads.forEach((bead,i)=>{
      const u=(i+t*7)%4;
      bead.position.set(r*Math.sin(phase-u)*0.48,-r*u*u*0.07,r*(4+u*0.90));
      bead.scale.set(1,1,1.5);
    });
  }) as ModelAnim;
  return holder;
};

/** A wobbling water bomb with droplets orbiting it. */
const waterBlob: Model = (r, pal) => {
  const h = new THREE.Group();
  h.add(mesh(new THREE.IcosahedronGeometry(r, 3), liquid( 0.55), 'body'));
  h.add(mesh(new THREE.IcosahedronGeometry(r * 0.6, 2), fire(pal.core, 0.55), 'core'));
  for (let i = 0; i < 5; i++) h.add(mesh(new THREE.SphereGeometry(r * 0.16, 8, 6), fire(pal.core, 0.85), `d${i}`));
  light(h, pal.glow, 9, 7);
  h.userData.anim = ((o, _dt, t, p) => {
    const b = o.getObjectByName('body');
    if (b) b.scale.set(1 + Math.sin(t * 13 + p.id) * 0.14, 1 + Math.sin(t * 13 + p.id + 2) * 0.14, 1 + Math.sin(t * 13 + p.id + 4) * 0.14);
    for (let i = 0; i < 5; i++) {
      const d = o.getObjectByName(`d${i}`);
      const a = t * 5 + (i / 5) * Math.PI * 2;
      if (d) d.position.set(Math.cos(a) * r * 1.3, Math.sin(a * 2) * r * 0.4, Math.sin(a) * r * 1.3);
    }
  }) as ModelAnim;
  return h;
};

/** A geyser jet: a fast column of water with a foaming head. */
const waterJet: Model = (r, pal) => {
  const h = new THREE.Group();
  const jet = mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.3, r * 7, 12, 1, true), liquid( 0.55), 'body');
  jet.rotation.x = Math.PI / 2;
  jet.position.z = r * 3.2;
  h.add(jet);
  h.add(mesh(new THREE.IcosahedronGeometry(r * 0.8, 2), fire(pal.core, 0.8), 'core'));
  for (let i = 0; i < 4; i++) {
    const foam = mesh(new THREE.SphereGeometry(r * 0.32, 8, 6), fire(0xffffff, 0.75), `f${i}`);
    h.add(foam);
  }
  light(h, pal.glow, 10, 7);
  h.userData.anim = ((o, _dt, t, p) => {
    for (let i = 0; i < 4; i++) {
      const f = o.getObjectByName(`f${i}`);
      const a = t * 14 + i * 1.6 + p.id;
      if (f) f.position.set(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6, -r * 0.2);
    }
    const j = o.getObjectByName('body');
    if (j) j.scale.set(1 + Math.sin(t * 30) * 0.1, 1, 1 + Math.sin(t * 30) * 0.1);
  }) as ModelAnim;
  return h;
};

/** An eel of water: a wriggling body of beads behind a head with two eyes. */
const eel: Model = (r, pal) => {
  const h = new THREE.Group();
  const n = 9;
  for (let i = 0; i < n; i++) {
    const k = 1 - i / n;
    h.add(mesh(new THREE.SphereGeometry(r * (0.35 + k * 0.45), 10, 8), fire(i === 0 ? pal.core : pal.mid, 0.4 + k * 0.45), `s${i}`));
  }
  for (const side of [-1, 1]) {
    const eye = mesh(new THREE.SphereGeometry(r * 0.13, 6, 6), new THREE.MeshBasicMaterial({ color: 0x0a1a2a }), `eye${side}`);
    h.add(eye);
  }
  light(h, pal.glow, 9, 7);
  h.userData.anim = ((o, _dt, t, p) => {
    for (let i = 0; i < n; i++) {
      const s = o.getObjectByName(`s${i}`);
      if (s) s.position.set(Math.sin(t * 16 - i * 0.8 + p.id) * r * 0.55 * (i / n + 0.2), 0, -r + i * r * 0.55);
    }
    const head = o.getObjectByName('s0');
    for (const side of [-1, 1]) {
      const e = o.getObjectByName(`eye${side}`);
      if (e && head) e.position.set(head.position.x + side * r * 0.32, r * 0.3, head.position.z - r * 0.45);
    }
  }) as ModelAnim;
  return h;
};

/** Hail: a clump of round ice stones tumbling together. */
const hail: Model = (r, pal, p) => {
  const h = new THREE.Group();
  const clump = new THREE.Group();
  clump.name = 'clump';
  for (let i = 0; i < 5; i++) {
    const stone = mesh(new THREE.IcosahedronGeometry(r * (0.35 + jitter(p.id, i) * 0.3), 1), fire(i % 2 ? pal.core : 0xd8f4ff, 0.9));
    stone.position.set((jitter(p.id, i + 9) - 0.5) * r * 1.4, (jitter(p.id, i + 17) - 0.5) * r * 1.2, (jitter(p.id, i + 23) - 0.5) * r * 1.4);
    clump.add(stone);
  }
  h.add(clump);
  h.add(mesh(new THREE.IcosahedronGeometry(r * 1.4, 2), fire(pal.glow, 0.14)));
  h.add(mesh(tailCone(r * 0.7, r * 4), fire(0xe8fbff, 0.18)));
  light(h, pal.glow, 8, 6);
  h.userData.anim = ((o, dt) => {
    const c = o.getObjectByName('clump');
    if (c) { c.rotation.x += dt * 7; c.rotation.y += dt * 4; }
  }) as ModelAnim;
  return h;
};

/** A frost mine: a spiked ball of ice turning slowly as it creeps forward. */
const frostMine: Model = (r, pal) => {
  const h = new THREE.Group();
  const ball = new THREE.Group();
  ball.name = 'ball';
  ball.add(mesh(new THREE.IcosahedronGeometry(r * 0.55, 1), fire(pal.core, 0.9)));
  const dirs = new THREE.IcosahedronGeometry(1, 0).getAttribute('position');
  const seen = new Set<string>();
  for (let i = 0; i < dirs.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(dirs, i).normalize();
    const key = v.toArray().map((x) => x.toFixed(2)).join();
    if (seen.has(key)) continue;
    seen.add(key);
    const spike = mesh(new THREE.ConeGeometry(r * 0.14, r * 0.7, 6), fire(0xdff6ff, 0.95));
    spike.position.copy(v.clone().multiplyScalar(r * 0.75));
    spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
    ball.add(spike);
  }
  h.add(ball);
  h.add(mesh(new THREE.IcosahedronGeometry(r * 1.2, 2), fire(pal.glow, 0.15), 'corona'));
  light(h, pal.glow, 10, 7);
  h.userData.anim = ((o, dt, t, p) => {
    const b = o.getObjectByName('ball');
    if (b) { b.rotation.y += dt * 1.6; b.rotation.x += dt * 0.9; }
    const c = o.getObjectByName('corona');
    if (c) c.scale.setScalar(1 + Math.sin(t * 6 + p.id) * 0.12);
  }) as ModelAnim;
  return h;
};

/** A rolling wave of water: a wide swell whose crest curls over forward. */
const wave: Model = (r, pal) => {
  const h = new THREE.Group();
  const width = 2.4;
  // The swell: a stretched dome, wide across the deck and low along it.
  const swell = mesh(new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), liquid(0.83), 'body');
  swell.scale.set(width, 1.5, 1.1);
  h.add(swell);
  // The curl: a torus arc in the YZ plane, stretched across X into a sheet.
  const curl = (rad: number, tube: number, color: number, op: number, name?: string): void => {
    const geo = new THREE.TorusGeometry(rad, tube, 10, 28, Math.PI * 1.25);
    geo.rotateY(Math.PI / 2);
    const m = mesh(geo, fire(color, op), name);
    m.rotation.x = -Math.PI * 0.15;
    m.position.set(0, r * 1.05, -r * 0.1);
    m.scale.set(r * width * 1.1 / tube, 1, 1);
    h.add(m);
  };
  curl(r * 0.7, r * 0.18, pal.glow, 0.45);
  curl(r * 0.62, r * 0.1, pal.core, 0.7, 'lip');
  for (let i = 0; i < 5; i++) {
    const foam = mesh(new THREE.SphereGeometry(r * 0.22, 8, 6), fire(0xffffff, 0.8), `f${i}`);
    foam.position.set((i - 2) * r * 0.9, r * 1.6, -r * 0.6);
    h.add(foam);
  }
  h.add(mesh(tailCone(r * 1.2, r * 4), fire(pal.glow, 0.18)));
  light(h, pal.glow, 16, 10);
  h.userData.anim = ((o, _dt, t, p) => {
    for (let i = 0; i < 5; i++) {
      const f = o.getObjectByName(`f${i}`);
      if (f) f.position.y = r * 1.6 + Math.sin(t * 11 + i * 1.3 + p.id) * r * 0.15;
    }
    const b = o.getObjectByName('body');
    if (b) b.scale.y = 1.5 + Math.sin(t * 7 + p.id) * 0.1;
  }) as ModelAnim;
  return h;
};

// ----------------------------------------------------------------- earth --

/** A flat stone disc, spinning like a thrown plate. */
const stoneDisc: Model = (r, pal) => {
  const h = new THREE.Group();
  const disc = new THREE.Group();
  disc.name = 'disc';
  disc.add(mesh(new THREE.CylinderGeometry(r * 1.05, r * 1.05, r * 0.32, 9), sandstone(pal.mid)));
  const rim = mesh(new THREE.TorusGeometry(r * 1.02, r * 0.09, 6, 9), sandstone(pal.glow));
  rim.rotation.x = Math.PI / 2;
  disc.add(rim);
  const boss = mesh(new THREE.CylinderGeometry(r * 0.3, r * 0.3, r * 0.4, 6), sandstone(pal.core));
  disc.add(boss);
  h.add(disc);
  h.userData.anim = ((o, dt) => {
    const d = o.getObjectByName('disc');
    if (d) d.rotation.y += dt * 18;
  }) as ModelAnim;
  return h;
};

/** A slab: a squared-off block of stone cut from the deck. */
const slab: Model = (r, pal) => {
  const h = new THREE.Group();
  const block = mesh(new THREE.BoxGeometry(r * 1.9, r * 1.2, r * 0.6), sandstone(pal.mid), 'block');
  h.add(block);
  const edge = mesh(new THREE.BoxGeometry(r * 1.95, r * 0.18, r * 0.65), sandstone(pal.glow));
  edge.position.y = r * 0.6;
  block.add(edge);
  h.userData.anim = ((o, dt) => {
    const b = o.getObjectByName('block');
    if (b) b.rotation.x += dt * 4;
  }) as ModelAnim;
  return h;
};

/** Gravel: a spray of loose pebbles. */
const pebbles: Model = (r, pal, p) => {
  const h = new THREE.Group();
  const g = new THREE.Group();
  g.name = 'g';
  for (let i = 0; i < 7; i++) {
    const s = mesh(new THREE.DodecahedronGeometry(r * (0.25 + jitter(p.id, i) * 0.25), 0), sandstone(i % 3 ? pal.mid : pal.core));
    s.position.set((jitter(p.id, i + 5) - 0.5) * r * 1.8, (jitter(p.id, i + 11) - 0.5) * r * 1.2, (jitter(p.id, i + 19) - 0.5) * r * 2.4);
    g.add(s);
  }
  h.add(g);
  h.userData.anim = ((o, dt) => {
    const gg = o.getObjectByName('g');
    if (gg) gg.children.forEach((c, i) => { c.rotation.x += dt * (8 + i); c.rotation.y += dt * (5 + i); });
  }) as ModelAnim;
  return h;
};

/** A skipping stone: a flat, smooth oval spinning on its face. */
const skipStone: Model = (r, pal) => {
  const h = new THREE.Group();
  const stone = mesh(new THREE.SphereGeometry(r, 14, 8), sandstone(pal.core), 'stone');
  stone.scale.set(1.25, 0.35, 1);
  h.add(stone);
  h.userData.anim = ((o, dt) => {
    const s = o.getObjectByName('stone');
    if (s) s.rotation.y += dt * 20;
  }) as ModelAnim;
  return h;
};

/** A tremor: a ridge of rock spikes punching up through the deck as it runs. */
const tremor: Model = (r, pal) => {
  const h = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const spike = mesh(new THREE.ConeGeometry(r * (0.55 - i * 0.07), r * (1.8 - i * 0.25), 5), sandstone(i % 2 ? pal.mid : pal.glow), `k${i}`);
    spike.position.set(((i % 2) - 0.5) * r * 0.5, 0, i * r * 0.85);
    h.add(spike);
  }
  h.add(mesh(new THREE.IcosahedronGeometry(r * 1.2, 2), glow(pal.core, 0.14)));
  h.userData.anim = ((o, _dt, t, p) => {
    for (let i = 0; i < 5; i++) {
      const k = o.getObjectByName(`k${i}`);
      if (k) k.position.y = Math.abs(Math.sin(t * 14 - i * 0.9 + p.id)) * r * 0.5 - r * 0.15;
    }
  }) as ModelAnim;
  return h;
};

/** Quicksand: a sagging ball of wet sand that drips as it flies. */
const sandBlob: Model = (r) => {
  const h = new THREE.Group();
  h.add(mesh(new THREE.IcosahedronGeometry(r, 2), sandstone(SAND.body), 'body'));
  const swirl = mesh(new THREE.TorusGeometry(r * 0.75, r * 0.1, 6, 30), sandstone(SAND.dark), 'swirl');
  swirl.rotation.x = Math.PI / 2;
  swirl.position.y = r * 0.55;
  h.add(swirl);
  for (let i = 0; i < 3; i++) {
    const drip = mesh(new THREE.SphereGeometry(r * 0.22, 8, 6), sandstone(SAND.wet), `d${i}`);
    h.add(drip);
  }
  h.add(mesh(new THREE.IcosahedronGeometry(r * 1.4, 2), glow(SAND.body, 0.14)));
  h.userData.anim = ((o, dt, t, p) => {
    const b = o.getObjectByName('body');
    if (b) b.scale.set(1 + Math.sin(t * 9 + p.id) * 0.1, 0.9 - Math.sin(t * 9 + p.id) * 0.08, 1 + Math.cos(t * 9) * 0.1);
    const s = o.getObjectByName('swirl');
    if (s) s.rotation.z += dt * 6;
    for (let i = 0; i < 3; i++) {
      const d = o.getObjectByName(`d${i}`);
      if (d) d.position.set((i - 1) * r * 0.5, -r * 0.9 - ((t * 2 + i * 0.33) % 1) * r * 0.8, r * 0.2);
    }
  }) as ModelAnim;
  return h;
};

/** A landslide: a rolling mass of rocks and dirt. */
const rubble: Model = (r, pal, p) => {
  const h = new THREE.Group();
  const pile = new THREE.Group();
  pile.name = 'pile';
  for (let i = 0; i < 8; i++) {
    const rock = mesh(new THREE.DodecahedronGeometry(r * (0.32 + jitter(p.id, i) * 0.3), 0), sandstone(i % 3 === 0 ? pal.core : i % 2 ? pal.mid : pal.glow));
    const a = (i / 8) * Math.PI * 2;
    rock.position.set(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.5, (jitter(p.id, i + 3) - 0.5) * r);
    pile.add(rock);
  }
  h.add(pile);
  h.add(mesh(new THREE.IcosahedronGeometry(r * 1.5, 2), glow(pal.glow, 0.16)));
  h.userData.anim = ((o, dt) => {
    const pl = o.getObjectByName('pile');
    if (pl) pl.rotation.x -= dt * 6;
  }) as ModelAnim;
  return h;
};

// ------------------------------------------------------------------- air --

/** A little tornado: stacked spinning rings in a funnel, standing upright. */
const twister: Model = (r, pal) => {
  const h = new THREE.Group();
  const funnel = new THREE.Group();
  funnel.name = 'funnel';
  for (let i = 0; i < 6; i++) {
    const k = i / 5;
    const ring = mesh(new THREE.TorusGeometry(r * (0.35 + k * 0.85), r * 0.07, 5, 28, Math.PI * 1.6), fire(i % 2 ? pal.core : pal.mid, 0.24 + (1 - k) * 0.13));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -r * 0.6 + i * r * 0.42;
    ring.rotation.z = i * 0.9;
    funnel.add(ring);
  }
  h.add(funnel);
  h.add(mesh(new THREE.CylinderGeometry(r * 1.2, r * 0.3, r * 2.6, 16, 1, true), fire(pal.glow, 0.035)));
  light(h, pal.glow, 3, 5);
  h.userData.anim = ((o, dt, t, p) => {
    const f = o.getObjectByName('funnel');
    if (!f) return;
    f.rotation.y += dt * 16;
    f.children.forEach((c, i) => { c.position.x = Math.sin(t * 7 + i * 0.7 + p.id) * r * 0.12 * i; });
  }) as ModelAnim;
  return h;
};

/** Gale Lance: a long needle of wind ringed with spinning bands. */
const windLance: Model = (r, pal) => {
  const h = new THREE.Group();
  const tip = mesh(forwardCone(r * 0.5, r * 5), fire(pal.core, 0.95), 'core');
  tip.position.z = -r;
  h.add(tip);
  h.add(mesh(tailCone(r * 0.6, r * 9), fire(pal.glow, 0.22)));
  for (let i = 0; i < 3; i++) {
    const band = mesh(new THREE.TorusGeometry(r * (0.9 - i * 0.15), r * 0.07, 5, 24), fire(pal.mid, 0.7), `b${i}`);
    band.position.z = r * (0.5 + i * 1.6);
    h.add(band);
  }
  light(h, pal.glow, 8, 6);
  h.userData.anim = ((o, dt) => {
    for (let i = 0; i < 3; i++) { const b = o.getObjectByName(`b${i}`); if (b) b.rotation.z += dt * (10 + i * 4); }
  }) as ModelAnim;
  return h;
};

/** Sky Splitter: a tall vertical blade of wind that cleaves the air. */
const skyBlade: Model = (r, pal) => {
  const h = new THREE.Group();
  const blade = (rad: number, tube: number, color: number, op: number): void => {
    const geo = new THREE.TorusGeometry(rad, tube, 8, 48, Math.PI * 0.9);
    geo.rotateY(Math.PI / 2);
    geo.rotateX(Math.PI / 2 - Math.PI * 0.45);
    const m = mesh(geo, fire(color, op));
    m.scale.set(1, 1.8, 1);
    h.add(m);
  };
  blade(r * 2.2, r * 0.45, pal.glow, 0.2);
  blade(r * 2.0, r * 0.25, pal.mid, 0.5);
  blade(r * 1.85, r * 0.12, pal.core, 0.95);
  light(h, pal.glow, 10, 8);
  h.userData.anim = ((o, _dt, t, p) => { o.children.forEach((c, i) => { if (c instanceof THREE.Mesh) c.scale.x = 1 + Math.sin(t * 20 + i + p.id) * 0.1; }); }) as ModelAnim;
  return h;
};

export const PROJECTILE_MODELS: Record<string, Model> = {
  // Fire.
  fire_lance: flameLance,
  ember_spray: embers,
  hook_flare: flare,
  flare_volley: flare,
  cinder_fall: cinder,
  comet_kick: comet,
  lava_mortar: lavaRock,
  meteor_shower: meteor,
  firecracker_string: firecracker,
  // Water.
  triple_tide: wave,
  tide_bolt: waterOrb,
  eel_shot: eel,
  hail_burst: hail,
  hailstorm: hail,
  puddle_bomb: waterBlob,
  geyser_shot: waterJet,
  frost_mine: frostMine,
  undertow: wave,
  tsunami_wall: wave,
  // Earth.
  stone_disc: stoneDisc,
  disc_barrage: slab,
  pebble_spray: pebbles,
  skipping_stones: skipStone,
  tremor_line: tremor,
  quicksand: sandBlob,
  landslide: rubble,
  // Air.
  dust_devil: twister,
  twister_parade: twister,
  gale_lance: windLance,
  sky_splitter: skyBlade,
};
