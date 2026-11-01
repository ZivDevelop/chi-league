/**
 * Flair on the 3D fighter: the same look as the portrait (league/flair.ts),
 * built from a few small primitives and parented to the neck so it rides the
 * head through every animation, hides with it in first person, and is freed by
 * FighterView.dispose with the rest of the rig. Render-only.
 */
import * as THREE from 'three';
import type { Flair } from '@/league/flair';
import { glow } from './materials';

export interface FlairMesh { group: THREE.Group; update(elapsed: number): void }

/** Neck-local landmarks: the top of the league helmet, the middle of the head, its radius. */
const TOP = 0.31;
const MID = 0.12;
const R = 0.125;

const hex = (c: string) => Number.parseInt(c.slice(1), 16);
const solid = (c: string | number, metal = 0, rough = 0.6) =>
  new THREE.MeshStandardMaterial({ color: typeof c === 'string' ? hex(c) : c, metalness: metal, roughness: rough });
const lit = (c: string | number, opacity = 1) => glow(typeof c === 'string' ? hex(c) : c, opacity);

type Build = (f: Flair, add: (o: THREE.Object3D) => void, anim: (fn: (t: number) => void) => void) => void;

const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
};
const ball = (r: number, mat: THREE.Material, x = 0, y = 0, z = 0) => mesh(new THREE.SphereGeometry(r, 12, 8), mat, x, y, z);
const group = (...kids: THREE.Object3D[]) => { const g = new THREE.Group(); kids.forEach((k) => g.add(k)); return g; };
/** count objects spaced around a horizontal circle. */
const around = (count: number, r: number, make: (i: number) => THREE.Object3D, y = 0) => {
  const g = new THREE.Group();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const o = make(i);
    o.position.set(Math.cos(a) * r, y + o.position.y, Math.sin(a) * r);
    g.add(o);
  }
  return g;
};
const star = (r: number, mat: THREE.Material) => mesh(new THREE.OctahedronGeometry(r, 0), mat);
/** A spinning ring of things round the head. */
const orbitOf = (g: THREE.Group, speed: number, phase: number, anim: (fn: (t: number) => void) => void, tilt = 0.25) => {
  const holder = group(g);
  holder.rotation.x = tilt;
  anim((t) => { g.rotation.y = t * speed + phase * 6.28; });
  return holder;
};
const loop = (t: number, secs: number, phase: number) => (((t / secs + phase) % 1) + 1) % 1;

const BAD: Record<string, Build> = {
  flies: (f, add, anim) => {
    const body = solid(0x1b1512, 0, 0.4);
    const wing = lit(0xffffff, 0.75);
    const fly = () => group(ball(0.018, body), mesh(new THREE.PlaneGeometry(0.03, 0.016), wing, -0.012, 0.014, 0), mesh(new THREE.PlaneGeometry(0.03, 0.016), wing, 0.012, 0.014, 0));
    const count = 2 + (f.variant % 2) + f.level;
    const ring = around(count, R + 0.09, fly);
    ring.position.y = TOP - 0.02;
    anim((t) => ring.children.forEach((c, i) => { c.position.y = Math.sin(t * 11 + i * 2) * 0.025; c.rotation.y = t * 30; }));
    add(orbitOf(ring, 3.2 + f.variant * 0.4, f.phase, anim, 0.3));
  },
  cloud: (f, add, anim) => {
    const grey = solid(f.level === 2 ? 0x6c757d : 0xc3c8cd, 0, 0.95);
    const cloud = group(ball(0.07, grey, -0.06, 0, 0), ball(0.09, grey, 0.01, 0.03, 0), ball(0.065, grey, 0.08, 0, 0.01), ball(0.06, grey, 0.02, -0.01, 0.05));
    cloud.position.y = TOP + 0.2;
    add(cloud);
    const drops = [-0.05, 0.02, 0.07].map((x) => { const d = ball(0.014, lit(0x7cc8ff)); d.scale.y = 1.6; d.position.x = x; add(d); return d; });
    anim((t) => {
      cloud.position.y = TOP + 0.2 + Math.sin(t * 2 + f.phase * 6) * 0.01;
      drops.forEach((d, i) => { const k = loop(t, 0.7, f.phase + i * 0.33); d.position.y = TOP + 0.15 - k * 0.15; d.visible = k < 0.9; });
    });
  },
  dizzy: (f, add, anim) => {
    const ring = around(3 + f.level, R + 0.05, (i) => star(0.026, lit(i % 2 && f.variant > 1 ? f.tint : '#ffd43b')));
    ring.position.y = TOP + 0.02;
    anim((t) => ring.children.forEach((c) => { c.rotation.y = t * 4; }));
    add(orbitOf(ring, 4.5, f.phase, anim, 0.2));
  },
  dunce: (f, add) => {
    const h = 0.26 + f.level * 0.05;
    const cap = mesh(new THREE.ConeGeometry(0.085, h, 18), solid(0xf8f9fa, 0, 0.8), 0, TOP - 0.03 + h / 2, 0);
    const band = mesh(new THREE.TorusGeometry(0.075, 0.012, 6, 20), solid(f.tint), 0, TOP + 0.015, 0);
    band.rotation.x = Math.PI / 2;
    const g = group(cap, band);
    g.rotation.z = f.variant % 2 ? 0.25 : -0.25;
    add(g);
  },
  bandage: (f, add) => {
    const tape = solid(0xf4e3c8, 0, 0.9);
    const x = f.variant % 2 ? 0.05 : -0.05;
    for (const r of [0.6, -0.6]) {
      const strip = mesh(new THREE.BoxGeometry(0.16, 0.012, 0.045), tape, x, TOP - 0.005, 0);
      strip.rotation.y = r;
      add(strip);
    }
    if (f.level === 2) add(ball(0.012, solid(0xe03131), x, TOP + 0.005, 0));
  },
  pot: (f, add) => {
    const metal = solid(['#adb5bd', '#c0703d', '#495057', f.tint][f.variant], 0.7, 0.35);
    const pot = mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.11, 20, 1, true), metal, 0, TOP + 0.02, 0);
    (pot.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    const lid = mesh(new THREE.CircleGeometry(0.1, 20), metal, 0, TOP + 0.075, 0);
    lid.rotation.x = -Math.PI / 2;
    const handle = mesh(new THREE.BoxGeometry(0.14, 0.02, 0.03), solid(0x343a40), 0.17, TOP + 0.05, 0);
    const g = group(pot, lid, handle);
    g.rotation.z = f.level === 2 ? 0.2 : -0.1;
    add(g);
  },
  nest: (f, add, anim) => {
    const twig = solid(0x8a5a2b, 0, 1);
    const nest = mesh(new THREE.TorusGeometry(0.1, 0.035, 8, 20), twig, 0, TOP + 0.01, 0);
    nest.rotation.x = Math.PI / 2;
    nest.scale.z = 0.7;
    add(nest);
    if (f.level === 2) {
      const chick = group(ball(0.045, solid(0xffd43b)), mesh(new THREE.ConeGeometry(0.015, 0.035, 8), solid(0xf08c00), 0, 0.01, -0.05));
      (chick.children[1] as THREE.Mesh).rotation.x = -Math.PI / 2;
      add(chick);
      anim((t) => { chick.position.y = TOP + 0.05 + Math.abs(Math.sin(t * 5 + f.phase * 6)) * 0.03; });
    } else {
      const egg = ball(0.035, solid(f.tint, 0, 0.5), -0.01, TOP + 0.04, 0);
      egg.scale.y = 1.3;
      add(egg);
      if (f.variant > 1) { const e2 = ball(0.032, solid(0xf8f9fa, 0, 0.5), 0.045, TOP + 0.035, 0.01); e2.scale.y = 1.3; add(e2); }
    }
  },
  stink: (f, add, anim) => {
    const c = ['#94d82d', '#a9e34b', '#c0eb75', f.tint][f.variant];
    const cols = f.level === 2 ? 4 : 2;
    const puffs: THREE.Mesh[] = [];
    for (let i = 0; i < cols * 3; i++) {
      const m = lit(c, 0.6);
      const p = ball(0.022, m);
      const a = ((i % cols) / cols) * Math.PI * 2 + 0.6;
      p.position.set(Math.cos(a) * (R + 0.03), 0, Math.sin(a) * (R + 0.03));
      puffs.push(p);
      add(p);
    }
    anim((t) => puffs.forEach((p, i) => {
      const k = loop(t, 1.6, f.phase + Math.floor(i / cols) / 3 + (i % cols) * 0.13);
      p.position.y = TOP - 0.05 + k * 0.22;
      p.scale.setScalar(0.6 + k);
      (p.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - k);
    }));
  },
  question: (f, add, anim) => {
    const mark = (i: number) => {
      const m = solid(i % 2 ? f.tint : 0xffffff, 0, 0.5);
      const hook = mesh(new THREE.TorusGeometry(0.03, 0.011, 6, 14, Math.PI * 1.5), m, 0, 0.04, 0);
      hook.rotation.z = -Math.PI / 2;
      return group(hook, mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.03, 6), m, 0, 0, 0), ball(0.012, m, 0, -0.035, 0));
    };
    const ring = around(2 + f.level, R + 0.07, mark);
    ring.position.y = TOP + 0.08;
    anim((t) => ring.children.forEach((c) => { c.rotation.y = -t * 2; }));
    add(orbitOf(ring, 1.8 + f.variant * 0.3, f.phase, anim, 0.15));
  },
  sock: (f, add, anim) => {
    const knit = solid(f.tint, 0, 0.95);
    const leg = mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.12, 14), knit, 0, TOP + 0.03, 0);
    const foot = mesh(new THREE.CapsuleGeometry(0.05, 0.1, 4, 10), knit, 0.08, TOP + 0.1, 0);
    foot.rotation.z = Math.PI / 2 + 0.5;
    const g = group(leg, foot);
    if (f.variant % 2) { const s = mesh(new THREE.TorusGeometry(0.08, 0.01, 6, 18), solid(0xffffff), 0, TOP + 0.05, 0); s.rotation.x = Math.PI / 2; g.add(s); }
    add(g);
    anim((t) => { g.rotation.z = -0.12 + Math.sin(t * 1.6 + f.phase * 6) * 0.06; });
  },
  sprout: (f, add, anim) => {
    const stem = mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.12, 6), solid(0x5c940d), 0, 0.06, 0);
    const leaf = ball(0.04, solid(f.level === 2 ? 0xa68a4a : 0x82c91e, 0, 0.8), 0.03, 0.11, 0);
    leaf.scale.set(1.4, 0.35, 0.8);
    leaf.rotation.z = -0.8;
    const g = group(stem, leaf);
    if (f.variant > 1) { const l2 = ball(0.03, leaf.material as THREE.Material, -0.03, 0.07, 0); l2.scale.set(1.4, 0.35, 0.8); l2.rotation.z = 0.8; g.add(l2); }
    g.position.y = TOP - 0.01;
    add(g);
    anim((t) => { g.rotation.z = 0.35 + Math.sin(t * 1.4 + f.phase * 6) * 0.15; });
  },
  propeller: (f, add, anim) => {
    const cap = mesh(new THREE.SphereGeometry(0.12, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), solid(['#e03131', '#1971c2', '#2f9e44', f.tint][f.variant]), 0, TOP - 0.06, 0);
    const pole = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.06, 6), solid(0x495057), 0, TOP + 0.08, 0);
    const blade = new THREE.Group();
    blade.add(mesh(new THREE.BoxGeometry(0.22, 0.006, 0.04), solid(0xffd43b, 0.2, 0.4)));
    blade.position.y = TOP + 0.11;
    add(cap); add(pole); add(blade);
    anim((t) => { blade.rotation.y = t * (f.level === 2 ? 26 : 12); });
  },
  sweat: (f, add, anim) => {
    const drops = Array.from({ length: 2 + (f.variant % 2) + f.level }, () => { const d = ball(0.014, lit(0x7cc8ff)); d.scale.y = 1.5; add(d); return d; });
    anim((t) => drops.forEach((d, i) => {
      const k = loop(t, 0.8, f.phase + i / drops.length);
      const a = (i / drops.length) * Math.PI * 2;
      const r = R * 0.7 + k * 0.14;
      d.position.set(Math.cos(a) * r, TOP - 0.02 + Math.sin(k * Math.PI) * 0.08 - k * 0.1, Math.sin(a) * r);
      d.visible = k < 0.95;
    }));
  },
  banana: (f, add) => {
    const peel = solid(0xffe066, 0, 0.6);
    const g = new THREE.Group();
    g.add(ball(0.06, peel, 0, TOP + 0.01, 0));
    for (let i = 0; i < 3; i++) {
      const strip = mesh(new THREE.CapsuleGeometry(0.022, 0.12, 4, 8), peel);
      const a = (i / 3) * Math.PI * 2 + f.variant;
      strip.position.set(Math.cos(a) * 0.07, TOP - 0.03, Math.sin(a) * 0.07);
      strip.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
      g.add(strip);
    }
    g.add(mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.04, 6), solid(0x5c3a1f), 0, TOP + 0.08, 0));
    add(g);
  },
  battery: (f, add, anim) => {
    const shell = mesh(new THREE.BoxGeometry(0.14, 0.07, 0.03), solid(0x212529, 0.2, 0.5));
    const nub = mesh(new THREE.BoxGeometry(0.015, 0.03, 0.02), solid(0xf8f9fa), 0.078, 0, 0);
    const charge = mesh(new THREE.BoxGeometry(f.level === 2 ? 0.025 : 0.045, 0.045, 0.034), lit(f.level === 2 ? 0xfa5252 : 0xfd7e14), -0.04, 0, 0);
    const g = group(shell, nub, charge);
    add(g);
    anim((t) => { g.position.y = TOP + 0.17 + Math.sin(t * 2 + f.phase * 6) * 0.012; g.rotation.y = t * 0.8; charge.visible = Math.floor(t * 2.5) % 2 === 0; });
  },
  snail: (f, add, anim) => {
    const shell = mesh(new THREE.TorusGeometry(0.04, 0.03, 10, 18), solid(f.tint, 0.1, 0.5), 0, 0.045, 0);
    const body = mesh(new THREE.CapsuleGeometry(0.022, 0.12, 4, 8), solid(0xc5a880, 0, 0.7), 0, 0, 0);
    body.rotation.z = Math.PI / 2;
    const eyes = [-1, 1].map((s) => mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 4), solid(0xc5a880), 0.08, 0.035, s * 0.012));
    const g = group(shell, body, ...eyes);
    g.scale.setScalar(f.level === 2 ? 1.25 : 1);
    add(g);
    anim((t) => { const a = t * 0.4 + f.phase * 6; g.position.set(Math.cos(a) * 0.03, TOP + 0.02, Math.sin(a) * 0.03); g.rotation.y = -a; });
  },
};

const GOOD: Record<string, Build> = {
  crown: (f, add, anim) => {
    const metal = solid(['#ffd43b', '#dee2e6', '#63e6be', '#ffd43b'][f.variant], 0.85, 0.25);
    const gem = lit(f.tint);
    const spikes = f.level === 2 ? 7 : 5;
    const r = 0.1;
    const g = new THREE.Group();
    const band = mesh(new THREE.CylinderGeometry(r, r, 0.045, 24, 1, true), metal);
    (band.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    g.add(band);
    const h = 0.06 + f.level * 0.02;
    g.add(around(spikes, r, () => mesh(new THREE.ConeGeometry(0.022, h, 6), metal, 0, 0.02 + h / 2, 0)));
    g.add(around(spikes, r, () => ball(0.012, gem, 0, 0.022 + h, 0)));
    g.add(around(spikes, r + 0.004, () => ball(0.01, gem)));
    g.position.y = TOP + 0.01;
    add(g);
    anim((t) => { g.position.y = TOP + 0.015 + Math.sin(t * 2 + f.phase * 6) * 0.008; });
  },
  halo: (f, add, anim) => {
    const c = ['#fff3bf', '#ffe066', '#e7f5ff', f.tint][f.variant];
    const ring = mesh(new THREE.TorusGeometry(0.11, 0.012, 8, 32), lit(c));
    ring.rotation.x = Math.PI / 2;
    const haze = mesh(new THREE.TorusGeometry(0.11, 0.03, 8, 32), lit(c, 0.25));
    haze.rotation.x = Math.PI / 2;
    const g = group(ring, haze);
    if (f.level === 2) { const r2 = mesh(new THREE.TorusGeometry(0.075, 0.008, 6, 28), lit(c, 0.8), 0, 0, 0.05); g.add(r2); }
    add(g);
    anim((t) => { g.position.y = TOP + 0.1 + Math.sin(t * 2.2 + f.phase * 6) * 0.015; g.rotation.y = t * 0.5; });
  },
  laurel: (f, add) => {
    const c = f.level === 2 ? '#ffd43b' : ['#69db7c', '#40c057', '#8ce99a', '#94d82d'][f.variant];
    const leafMat = solid(c, f.level === 2 ? 0.8 : 0, 0.5);
    const g = new THREE.Group();
    for (let i = 0; i < 14; i++) {
      const a = Math.PI * 0.15 + (i / 13) * Math.PI * 1.7; // open at the front
      const leaf = ball(0.025, leafMat, Math.sin(a) * (R + 0.01), 0, Math.cos(a) * (R + 0.01));
      leaf.scale.set(0.5, 0.35, 1.3);
      leaf.rotation.y = a + 0.5;
      g.add(leaf);
    }
    g.position.y = TOP - 0.06;
    add(g);
  },
  flamecrown: (f, add, anim) => {
    const count = f.level === 2 ? 7 : 5;
    const flames = around(count, 0.085, (i) => mesh(new THREE.ConeGeometry(0.03, 0.1 + (i % 2) * 0.04, 8), lit(f.element, 0.85)));
    const cores = around(count, 0.085, () => mesh(new THREE.ConeGeometry(0.014, 0.06, 6), lit(0xffffff, 0.8)));
    const g = group(flames, cores);
    g.position.y = TOP + 0.05;
    add(g);
    anim((t) => flames.children.forEach((c, i) => { c.scale.y = 0.85 + Math.sin(t * 14 + i * 1.7) * 0.2; c.position.y = c.scale.y * 0.02; }));
  },
  sparkles: (f, add, anim) => {
    const ring = around(4 + f.level + (f.variant % 2), R + 0.1, (i) => star(0.018 + (i % 2) * 0.01, lit(i % 3 ? 0xfff8b0 : f.tint)));
    ring.position.y = MID + 0.05;
    anim((t) => ring.children.forEach((c, i) => { c.scale.setScalar(0.6 + Math.abs(Math.sin(t * 3 + i * 1.3)) * 0.8); c.position.y = Math.sin(t * 1.5 + i) * 0.08; }));
    add(orbitOf(ring, 0.6, f.phase, anim, 0));
  },
  orbs: (f, add, anim) => {
    const count = 1 + f.level + (f.variant > 1 ? 1 : 0);
    const ring = around(count, R + 0.11, () => group(ball(0.03, lit(f.element)), ball(0.05, lit(f.element, 0.25))));
    ring.position.y = TOP - 0.02;
    add(orbitOf(ring, 2.2 + f.variant * 0.4, f.phase, anim, 0.3));
  },
  circlet: (f, add, anim) => {
    const metal = solid(f.variant % 2 ? 0xdee2e6 : 0xffd43b, 0.85, 0.25);
    const band = mesh(new THREE.TorusGeometry(R - 0.005, 0.007, 6, 32), metal, 0, TOP - 0.08, 0);
    band.rotation.x = Math.PI / 2;
    const gem = star(f.level === 2 ? 0.035 : 0.026, lit(f.tint));
    gem.position.set(0, TOP - 0.06, -R - 0.005);
    add(band); add(gem);
    anim((t) => { gem.rotation.z = t * 1.5; });
  },
  feather: (f, add, anim) => {
    const s = f.variant % 2 ? -1 : 1;
    const plume = ball(0.04, solid(['#ff922b', '#f03e3e', '#fcc419', f.tint][f.variant], 0, 0.6));
    plume.scale.set(0.35, 2.6 + f.level * 0.6, 0.9);
    const tip = ball(0.022, lit(0xffe066, 0.8), 0, 0.1 + f.level * 0.02, 0);
    const g = group(plume, tip);
    g.position.set(s * (R - 0.01), TOP + 0.02, 0.03);
    add(g);
    anim((t) => { g.rotation.z = -s * (0.35 + Math.sin(t * 1.8 + f.phase * 6) * 0.08); });
  },
  headband: (f, add, anim) => {
    const cloth = solid(f.tint, 0, 0.8);
    const band = mesh(new THREE.TorusGeometry(R + 0.003, 0.016, 6, 32), cloth, 0, TOP - 0.1, 0);
    band.rotation.x = Math.PI / 2;
    const badge = star(f.level === 2 ? 0.032 : 0.024, solid(0xffd43b, 0.8, 0.3));
    badge.position.set(0, TOP - 0.1, -R - 0.012);
    const tails = [0.25, -0.25].map((r) => { const t = mesh(new THREE.BoxGeometry(0.03, 0.12, 0.006), cloth, 0, TOP - 0.16, R + 0.01); t.rotation.z = r; add(t); return t; });
    add(band); add(badge);
    anim((t) => tails.forEach((tl, i) => { tl.rotation.x = 0.4 + Math.sin(t * 6 + i + f.phase * 6) * 0.15; }));
  },
  tiara: (f, add, anim) => {
    const metal = solid(f.variant % 2 ? 0xe9ecef : 0xffd43b, 0.85, 0.25);
    const arc = mesh(new THREE.TorusGeometry(0.1, 0.008, 6, 24, Math.PI), metal, 0, TOP - 0.06, -0.05);
    arc.rotation.x = -0.35;
    const gem = mesh(new THREE.OctahedronGeometry(f.level === 2 ? 0.032 : 0.024, 0), lit(f.tint), 0, TOP + 0.06, -0.085);
    gem.scale.y = 1.5;
    add(arc); add(gem);
    if (f.level === 2) for (const s of [-1, 1]) add(ball(0.013, lit(f.tint), s * 0.07, TOP + 0.01, -0.08));
    anim((t) => { gem.rotation.y = t * 2; });
  },
  dragon: (f, add, anim) => {
    const scale = solid(f.tint, 0.3, 0.4);
    const segs = Array.from({ length: 6 }, (_, i) => ball(0.026 - i * 0.003, scale));
    const head = segs[0];
    head.scale.set(1.3, 1, 1.5);
    const g = group(...segs);
    g.position.y = TOP - 0.02;
    add(g);
    const r = R + 0.12;
    anim((t) => segs.forEach((s, i) => {
      const a = t * (1.6 - f.variant * 0.15) + f.phase * 6.28 - i * 0.28;
      s.position.set(Math.cos(a) * r, Math.sin(a * 3) * 0.04, Math.sin(a) * r);
    }));
  },
  aura: (f, add, anim) => {
    const shell = ball(R + 0.07, lit(f.element, 0.18));
    (shell.material as THREE.MeshBasicMaterial).side = THREE.BackSide;
    (shell.material as THREE.MeshBasicMaterial).depthWrite = false;
    shell.position.y = MID + 0.03;
    const ring = mesh(new THREE.TorusGeometry(R + 0.1, 0.008, 6, 40), lit(f.element, 0.8), 0, MID + 0.03, 0);
    ring.rotation.x = Math.PI / 2;
    add(shell); add(ring);
    anim((t) => { const k = 1 + Math.sin(t * 2.6 + f.phase * 6) * 0.06 * f.level; shell.scale.setScalar(k); ring.rotation.z = t; ring.scale.setScalar(k); });
  },
  mane: (f, add, anim) => {
    const c = ['#fff3bf', '#ffd43b', '#ffa94d', f.tint][f.variant];
    const count = 9 + f.level * 2;
    const g = new THREE.Group();
    for (let i = 0; i < count; i++) {
      const a = -Math.PI / 2 + (i / (count - 1)) * Math.PI; // a fan behind and above the head
      const ray = mesh(new THREE.ConeGeometry(0.014, 0.12 + (i % 2) * 0.05, 5), lit(c, 0.85));
      ray.position.set(Math.sin(a) * (R + 0.07), MID + 0.04 + Math.cos(a) * (R + 0.07), 0.07);
      ray.rotation.z = -a;
      g.add(ray);
    }
    add(g);
    anim((t) => g.children.forEach((r, i) => { r.scale.y = 0.85 + Math.sin(t * 3 + i) * 0.15; }));
  },
  sparks: (f, add, anim) => {
    const count = 3 + f.level;
    const bolts = Array.from({ length: count }, (_, i) => {
      const g = group(mesh(new THREE.BoxGeometry(0.008, 0.06, 0.008), lit(f.element)), mesh(new THREE.BoxGeometry(0.008, 0.05, 0.008), lit(0xffffff), 0.012, -0.045, 0));
      (g.children[0] as THREE.Mesh).rotation.z = 0.5;
      (g.children[1] as THREE.Mesh).rotation.z = -0.5;
      const a = (i / count) * Math.PI * 2;
      g.position.set(Math.cos(a) * (R + 0.05), TOP - 0.02, Math.sin(a) * (R + 0.05));
      add(g);
      return g;
    });
    anim((t) => bolts.forEach((b, i) => { b.visible = Math.sin(t * 17 + i * 2.3 + f.phase * 6) > 0.1; }));
  },
  crescent: (f, add, anim) => {
    const metal = lit(f.variant % 2 ? 0xe7f5ff : 0xffe066);
    const moon = mesh(new THREE.TorusGeometry(0.05 + f.level * 0.01, 0.014, 6, 24, Math.PI * 1.3), metal, 0, TOP + 0.04, -0.07);
    moon.rotation.z = -Math.PI * 0.15 + Math.PI;
    const band = mesh(new THREE.TorusGeometry(R - 0.003, 0.006, 6, 32), solid(0xe7f5ff, 0.8, 0.3), 0, TOP - 0.08, 0);
    band.rotation.x = Math.PI / 2;
    add(moon); add(band);
    anim((t) => { moon.position.y = TOP + 0.04 + Math.sin(t * 2 + f.phase * 6) * 0.01; });
  },
  trophy: (f, add, anim) => {
    const metal = solid(['#ffd43b', '#dee2e6', '#e8a35e', '#ffd43b'][f.variant], 0.9, 0.2);
    const cup = mesh(new THREE.CylinderGeometry(0.05, 0.02, 0.07, 16, 1, true), metal, 0, 0.06, 0);
    (cup.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    const g = group(cup,
      mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.03, 6), metal, 0, 0.012, 0),
      mesh(new THREE.BoxGeometry(0.06, 0.015, 0.06), solid(0x8d5a3b), 0, 0, 0),
      ...[-1, 1].map((s) => { const hd = mesh(new THREE.TorusGeometry(0.018, 0.005, 5, 10), metal, s * 0.055, 0.065, 0); hd.rotation.y = Math.PI / 2; return hd; }));
    if (f.level === 2) { const s = star(0.02, lit(f.tint)); s.position.y = 0.12; g.add(s); }
    add(g);
    anim((t) => { g.position.y = TOP + 0.14 + Math.sin(t * 2.2 + f.phase * 6) * 0.015; g.rotation.y = t * 1.2; });
  },
};

/** Build the 3D flair for a bender; attach the group to the rig's neck and call update every frame. */
export const buildFlair = (f: Flair): FlairMesh => {
  const root = new THREE.Group();
  root.name = 'flair';
  const anims: ((t: number) => void)[] = [];
  const build = (f.tier === 'star' || f.tier === 'legend' ? GOOD : BAD)[f.item];
  build?.(f, (o) => root.add(o), (fn) => anims.push(fn));
  // Nothing in the flair should cast shadows or block the camera's view of the fight.
  root.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
  return { group: root, update: (t) => { for (const a of anims) a(t); } };
};
