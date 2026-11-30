/**
 * Pooled ground decals: the marks a fight leaves on the floor.
 *
 *   crack   — earth: a split crater with jagged radial fissures
 *   scorch  — fire: a char ring with an ember glow that pulses and cools
 *   splash  — water: a cel splash ring that snaps outward
 *   puddle  — water: the flat puddle left behind, shrinking as it soaks in
 *   swirl   — air: a spiral of swept dust, spinning out
 *
 * Every decal is a pooled mesh on one shared floor quad with a texture painted
 * once per kind, pushed as an ordinary transient — so it is lifted onto raised
 * floors by Vfx.consume like any other ground effect, and returned to the pool
 * when it fades. Painted flat and hard-edged to match the cel energy.
 */
import * as THREE from 'three';
import type { EffectContext } from './types';
import { fxPool } from './pool';

export type DecalKind = 'crack' | 'scorch' | 'splash' | 'puddle' | 'swirl';

const SIZE = 256;
const textures = new Map<string, THREE.Texture>();

const paint = (key: string, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.Texture => {
  let tex = textures.get(key);
  if (tex) return tex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d')!;
  draw(g, SIZE);
  tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.dispose = () => undefined;
  textures.set(key, tex);
  return tex;
};

/** Seeded so every crack of a kind is the same painted asset (rotated per use). */
const rng = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

const jaggedLine = (g: CanvasRenderingContext2D, r: () => number, x: number, y: number, ang: number, len: number, steps: number): void => {
  g.beginPath();
  g.moveTo(x, y);
  for (let i = 1; i <= steps; i++) {
    const a = ang + (r() - 0.5) * 0.9;
    const step = len / steps;
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
    g.lineTo(x, y);
  }
  g.stroke();
};

const TEX = {
  crack: () => paint('crack', (g, s) => {
    const c = s / 2;
    const r = rng(77);
    // Crater: a flat dark dish with a lighter broken lip.
    g.fillStyle = 'rgba(70,48,28,0.55)';
    g.beginPath();
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const rr = s * (0.16 + r() * 0.05);
      g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr);
    }
    g.fill();
    // Fissures: a dark line with a pale offset edge, like a painted crack.
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2 + r() * 0.5;
      const len = s * (0.26 + r() * 0.2);
      const seed = r() * 1e6;
      const rr = rng(Math.floor(seed) + 1);
      g.strokeStyle = 'rgba(220,190,140,0.55)';
      g.lineWidth = 6;
      jaggedLine(g, rr, c + 2, c + 2, ang, len, 6);
      const rr2 = rng(Math.floor(seed) + 1);
      g.strokeStyle = 'rgba(28,18,10,0.95)';
      g.lineWidth = 4;
      jaggedLine(g, rr2, c, c, ang, len, 6);
      // A fork off most fissures.
      if (r() > 0.3) {
        const rr3 = rng(Math.floor(seed) + 9);
        g.lineWidth = 2.5;
        jaggedLine(g, rr3, c + Math.cos(ang) * len * 0.5, c + Math.sin(ang) * len * 0.5, ang + (r() - 0.5) * 1.4, len * 0.4, 3);
      }
    }
  }),
  scorch: () => paint('scorch', (g, s) => {
    const c = s / 2;
    const r = rng(31);
    // Flat char bands: outer soot, mid char, black heart.
    const blob = (radius: number, fill: string, wob: number) => {
      g.fillStyle = fill;
      g.beginPath();
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const rr = radius * (1 - wob / 2 + r() * wob);
        g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr);
      }
      g.fill();
    };
    blob(s * 0.47, 'rgba(40,30,24,0.35)', 0.25);
    blob(s * 0.36, 'rgba(26,18,14,0.65)', 0.2);
    blob(s * 0.2, 'rgba(10,6,4,0.85)', 0.2);
  }),
  embers: () => paint('embers', (g, s) => {
    const c = s / 2;
    const r = rng(53);
    g.lineCap = 'round';
    // Glowing cracks in the char and hot specks.
    for (let i = 0; i < 7; i++) {
      const ang = r() * Math.PI * 2;
      g.strokeStyle = 'rgba(255,150,50,0.9)';
      g.lineWidth = 3;
      jaggedLine(g, r, c + Math.cos(ang) * s * 0.06, c + Math.sin(ang) * s * 0.06, ang, s * (0.12 + r() * 0.16), 4);
    }
    for (let i = 0; i < 40; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * s * 0.36;
      g.fillStyle = r() > 0.5 ? 'rgba(255,210,120,1)' : 'rgba(255,110,30,0.9)';
      g.beginPath();
      g.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, 1.5 + r() * 2.5, 0, Math.PI * 2);
      g.fill();
    }
  }),
  splash: () => paint('splash', (g, s) => {
    const c = s / 2;
    const r = rng(11);
    // A thick ring with scalloped outer edge and a hard inner line.
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath();
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const rr = s * (0.44 + (i % 2 ? 0.04 : 0) + r() * 0.02);
      g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr);
    }
    g.closePath();
    g.arc(c, c, s * 0.34, 0, Math.PI * 2, true);
    g.fill('evenodd');
    g.strokeStyle = 'rgba(200,240,255,1)';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(c, c, s * 0.37, 0, Math.PI * 2);
    g.stroke();
  }),
  puddle: () => paint('puddle', (g, s) => {
    const c = s / 2;
    const r = rng(19);
    const blob = (cx: number, cy: number, radius: number) => {
      g.beginPath();
      for (let i = 0; i <= 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        const rr = radius * (0.86 + r() * 0.2);
        g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.fill();
    };
    g.fillStyle = 'rgba(255,255,255,0.6)';
    blob(c, c, s * 0.36);
    blob(c + s * 0.22, c - s * 0.12, s * 0.14);
    blob(c - s * 0.25, c + s * 0.15, s * 0.11);
    // A flat highlight crescent.
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath();
    g.ellipse(c - s * 0.1, c - s * 0.12, s * 0.14, s * 0.04, -0.5, 0, Math.PI * 2);
    g.fill();
  }),
  swirl: () => paint('swirl', (g, s) => {
    const c = s / 2;
    g.lineCap = 'round';
    for (let arm = 0; arm < 3; arm++) {
      const base = (arm / 3) * Math.PI * 2;
      for (let i = 0; i < 40; i++) {
        const t = i / 40;
        const a = base + t * 3.4;
        const rr = s * (0.06 + t * 0.4);
        const a2 = base + (t + 0.025) * 3.4;
        const rr2 = s * (0.06 + (t + 0.025) * 0.4);
        g.strokeStyle = `rgba(255,255,255,${(Math.sin(t * Math.PI) * 0.9).toFixed(3)})`;
        g.lineWidth = 2 + Math.sin(t * Math.PI) * 7;
        g.beginPath();
        g.moveTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr);
        g.lineTo(c + Math.cos(a2) * rr2, c + Math.sin(a2) * rr2);
        g.stroke();
      }
    }
  }),
};

const floorQuad = (): THREE.BufferGeometry => {
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  return geo;
};

const decalMesh = (texKey: keyof typeof TEX, additive: boolean, opacity: number): THREE.Mesh => {
  const mesh = fxPool.mesh('decal-quad', floorQuad, `decal-${texKey}`, () => new THREE.MeshBasicMaterial({
    map: TEX[texKey](),
    transparent: true,
    opacity,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    toneMapped: !additive,
  }));
  mesh.renderOrder = 1;
  return mesh;
};

export interface DecalOptions {
  /** Tint multiplied into the painted texture. */
  color?: number;
  /** Seconds on the floor. */
  life?: number;
  /** Floor height. */
  y?: number;
  rotation?: number;
}

/** Stamps a decal of `kind` with the given radius at (x, z). */
export const decal = (ctx: EffectContext, kind: DecalKind, x: number, z: number, radius: number, o: DecalOptions = {}): void => {
  const y = o.y ?? 0.035;
  const rot = o.rotation ?? Math.random() * Math.PI * 2;
  const tint = (m: THREE.Mesh, c: number | undefined) => { if (c !== undefined) (m.material as THREE.MeshBasicMaterial).color.setHex(c); };
  const fade = (m: THREE.Mesh, a: number) => { (m.material as THREE.MeshBasicMaterial).opacity = a; };

  switch (kind) {
    case 'crack': {
      const m = decalMesh('crack', false, 1);
      tint(m, o.color);
      m.position.set(x, y, z);
      m.rotation.y = rot;
      const life = (o.life ?? 2.6) * 0.55;
      const size = radius * 2;
      ctx.push(m, life, (obj, _dt, k) => {
        // The split races outward in the first few frames, then holds.
        const open = Math.min(1, k * life / 0.09);
        obj.scale.set(size * (0.45 + 0.55 * open), 1, size * (0.45 + 0.55 * open));
        fade(obj as THREE.Mesh, k > 0.7 ? (1 - k) / 0.3 : 1);
      });
      break;
    }
    case 'scorch': {
      const life = (o.life ?? 3.2) * 0.55;
      const size = radius * 2;
      const m = decalMesh('scorch', false, 1);
      m.position.set(x, y, z);
      m.rotation.y = rot;
      m.scale.set(size, 1, size);
      ctx.push(m, life, (obj, _dt, k) => fade(obj as THREE.Mesh, k > 0.65 ? (1 - k) / 0.35 : 1));
      const glowLife = life * 0.55;
      const e = decalMesh('embers', true, 1);
      tint(e, o.color ?? 0xffb060);
      e.position.set(x, y + 0.004, z);
      e.rotation.y = rot;
      e.scale.set(size, 1, size);
      let t = 0;
      ctx.push(e, glowLife, (obj, dt, k) => {
        t += dt;
        const pulse = 0.75 + 0.25 * Math.sin(t * 9 + x);
        fade(obj as THREE.Mesh, (1 - k) * (1 - k) * pulse);
      });
      break;
    }
    case 'splash': {
      const m = decalMesh('splash', true, 0.9);
      tint(m, o.color);
      m.position.set(x, y + 0.006, z);
      m.rotation.y = rot;
      const life = (o.life ?? 0.5) * 0.55;
      ctx.push(m, life, (obj, _dt, k) => {
        const s = radius * 2 * (0.3 + 0.7 * (1 - Math.pow(1 - k, 2.5)));
        obj.scale.set(s, 1, s);
        fade(obj as THREE.Mesh, 0.9 * (1 - k));
      });
      break;
    }
    case 'puddle': {
      const m = decalMesh('puddle', false, 0.55);
      tint(m, o.color);
      m.position.set(x, y, z);
      m.rotation.y = rot;
      const life = (o.life ?? 2.8) * 0.55;
      ctx.push(m, life, (obj, _dt, k) => {
        const s = radius * 2 * (k < 0.08 ? 0.6 + 5 * k : 1 - (k - 0.08) * 0.35);
        obj.scale.set(s, 1, s);
        fade(obj as THREE.Mesh, 0.55 * (k > 0.6 ? (1 - k) / 0.4 : 1));
      });
      break;
    }
    case 'swirl': {
      const m = decalMesh('swirl', true, 0.5);
      tint(m, o.color);
      m.position.set(x, y + 0.008, z);
      m.rotation.y = rot;
      const life = (o.life ?? 0.75) * 0.55;
      ctx.push(m, life, (obj, dt, k) => {
        const s = radius * 2 * (0.5 + 0.6 * k);
        obj.scale.set(s, 1, s);
        obj.rotation.y += dt * 7 * (1 - k * 0.5);
        fade(obj as THREE.Mesh, 0.5 * Math.sin(Math.min(1, k * 1.15) * Math.PI));
      });
      break;
    }
  }
};
