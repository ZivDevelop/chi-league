import * as THREE from 'three';
import { energy } from './energy';
import { ARENA } from '@/data/arena';

/**
 * A hard-stepped gradient ramp. MeshToonMaterial samples this instead of a
 * smooth falloff, which is what gives the flat cel-shaded read on procedural
 * geometry that would otherwise look like untextured plastic.
 */
const makeGradientMap = (steps: number[]): THREE.DataTexture => {
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => {
    const b = Math.round(v * 255);
    data[i * 4 + 0] = b;
    data[i * 4 + 1] = b;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  });
  const tex = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
};

export const TOON_RAMP = makeGradientMap([0.3, 0.56, 0.82, 1.0]);

export const toon = (color: number, opts: Partial<THREE.MeshToonMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.66, metalness: 0.12, ...opts } as THREE.MeshStandardMaterialParameters);

/** Unlit and opaque-ish, for anything that should read as light not surface. */
export const glow = (color: number, opacity = 1) =>
  new THREE.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    toneMapped: false,
  });

/**
 * Additive material for everything on fire.
 *
 * Additive blending is what separates "an orange object" from "light" — layered
 * additive shells build up to white-hot at the core exactly the way real flame
 * does, and overlapping effects brighten instead of muddying into flat orange.
 * depthWrite is off so those layers never z-fight each other.
 */
export const fire = energy;

/** Soft radial dot, for ember and spark point-sprites. */
let sparkTexture: THREE.Texture | null = null;
export const getSparkTexture = (): THREE.Texture => {
  if (sparkTexture) return sparkTexture;

  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.65, 'rgba(255,255,255,0.25)');
  grad.addColorStop(1, 'rgba(255,80,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  sparkTexture = new THREE.CanvasTexture(canvas);
  sparkTexture.colorSpace = THREE.SRGBColorSpace;
  return sparkTexture;
};

/**
 * Vertical gradient for the sky dome. Painted rather than a flat clear colour
 * so the arena reads as sitting inside a space instead of floating in a void.
 */
export const makeSkyTexture = (top: string, mid: string, bottom: string): THREE.Texture => {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, top);
  grad.addColorStop(0.55, mid);
  grad.addColorStop(1, bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
};

/**
 * The court deck, painted procedurally.
 *
 * Two territory halves in the team colours, split by a hard centre line, with
 * a centre circle and inlaid brass studs. The
 * markings are not decoration: the studs are what let you judge
 * distance down a long rectangle, where there is no rim curvature to read
 * spacing off.
 *
 * The canvas is sized FROM the arena's real proportions rather than to a fixed
 * number, so resizing the deck can never silently start stretching the studs
 * into ovals.
 */
export const makeCourtTexture = (): THREE.Texture => {
  const w = 1024;
  const h = Math.round(w * (ARENA.halfLength / ARENA.halfWidth));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const mid = h / 2;

  // The two halves. Warm ochre against cold steel-blue: the split has to be
  // readable in one glance from any camera height.
  ctx.fillStyle = '#322331';
  ctx.fillRect(0, 0, w, mid);
  ctx.fillStyle = '#142c40';
  ctx.fillRect(0, mid, w, h - mid);

  // Board grain, run along the long axis.
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    ctx.fillStyle = `rgba(255,240,220,${Math.random() * 0.035})`;
    ctx.fillRect(x, y, 1 + Math.random() * 2, 6 + Math.random() * 22);
  }

  // Painted markings. The zone lines themselves are drawn over the deck in the match.
  ctx.strokeStyle = 'rgba(128,209,221,0.35)';
  ctx.lineCap = 'round';

  // Centre circle straddling the line.
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(w / 2, mid, w * 0.23, 0, Math.PI * 2);
  ctx.stroke();

  // The centre line itself. A real emissive strip sits over this in the scene;
  // this is the painted seam under it.
  ctx.fillStyle = 'rgba(14,10,6,0.85)';
  ctx.fillRect(0, mid - 5, w, 10);

  // Brass studs on a jittered grid — the distance ruler.
  for (let row = 0; row < 16; row++) {
    for (let col = 0; col < 5; col++) {
      // Offset alternate rows so it reads as an inlay pattern, not a grid.
      const x = ((col + (row % 2 ? 0.5 : 0)) / 5 + 0.1) * w;
      const y = ((row + 0.5) / 16) * h;
      if (Math.abs(y - mid) < 26) continue; // keep the centre line clean
      const r = 4;
      ctx.fillStyle = 'rgba(30,22,12,0.5)';
      ctx.beginPath();
      ctx.arc(x, y + 3, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#688d98';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(60,42,18,0.75)';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Scuffing toward the ends, where the footwork happens.
  for (let i = 0; i < 700; i++) {
    const y = Math.random() * h;
    const edgeness = Math.abs(y - mid) / mid;
    if (Math.random() > edgeness) continue;
    ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.07})`;
    ctx.beginPath();
    ctx.ellipse(Math.random() * w, y, 8 + Math.random() * 26, 4 + Math.random() * 9, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
};

export const PALETTE = {
  floor: 0x39405a,
  floorInlay: 0x4a5578,
  edge: 0xffa544,
  ember: 0xff7a24,
  void: 0x05060a,
  fog: 0x0a0c16,
  stone: 0x191d29,
  stoneLight: 0x252b3c,
  skin: 0xd9a074,
  cloth: 0x2b3040,
  clothLight: 0x3d4560,

  /** Court deck: the two territory halves, matching makeCourtTexture. */
  teamWarm: 0xa86c33,
  teamCool: 0x2a6f8c,
  /** Ropes are tinted per half, so you can read whose ground you are on. */
  ropeWarm: 0xb8402c,
  ropeCool: 0x2f6bb0,
  /** The lit strip down the centre line. */
  centreLine: 0x5cf0a4,
  /** Structural steel: rig, truss, gallery. Almost black, it is a silhouette. */
  steel: 0x14171f,
  steelLight: 0x232833,
  /** The deck's timber apron. */
  timber: 0x101b2b,
  timberLight: 0x33465d,
  /** Overhead lamp housings and their light. */
  lamp: 0xfff2d0,
} as const;

/** Distinct sash colours so the two fighters never blur together. */
export const TEAM_COLORS = [0xff6a1f, 0x3fa9f5] as const;

/**
 * Per-element visual identity.
 *
 * `core` is the white-hot centre, `mid` the body, `glow` the outer corona.
 * `additive` is false for Earth: rock is matter, not light, so it must not
 * brighten what it overlaps the way flame and lightning do.
 */
export interface ElementPalette {
  core: number;
  mid: number;
  glow: number;
  spark: number;
  additive: boolean;
}

export const ELEMENT_PALETTES: Record<string, ElementPalette> = {
  fire: { core: 0xfff2cf, mid: 0xffa53a, glow: 0xff5410, spark: 0xffa348, additive: true },
  water: { core: 0xe8fbff, mid: 0x59d2f5, glow: 0x1c7fd6, spark: 0x9fe8ff, additive: true },
  earth: { core: 0xd8bb84, mid: 0xa8763c, glow: 0x6b4a22, spark: 0xc09a60, additive: false },
  // Air is not a colour: it is near-white, cool and mostly seen by what it moves.
  air: { core: 0xffffff, mid: 0xdfe9ee, glow: 0xa9bcc8, spark: 0xeef4f6, additive: true },
};

export const paletteOf = (element: string): ElementPalette =>
  ELEMENT_PALETTES[element] ?? ELEMENT_PALETTES.fire;

/** Rock and stone want a lit surface, not a glow. */
export const matter = (color: number, opacity = 1) => {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.94, metalness: 0.04,
    transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 stonePosition;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nstonePosition = position;');
    shader.fragmentShader = 'varying vec3 stonePosition;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float grain = sin(stonePosition.x * 31.0 + sin(stonePosition.z * 19.0)) * sin(stonePosition.y * 27.0);
      float vein = abs(sin(stonePosition.y * 11.0 + sin(stonePosition.x * 6.0) + stonePosition.z * 5.0));
      diffuseColor.rgb *= (0.78 + grain * 0.16) * mix(0.45, 1.0, smoothstep(0.02, 0.12, vein));
    `);
  };
  material.customProgramCacheKey = () => 'stone-strata-v1';
  return material;
};
