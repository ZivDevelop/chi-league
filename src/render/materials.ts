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

/**
 * Soft cel ramp (sampled at N.L * 0.5 + 0.5): a deep shadow band, a broad
 * mid-tone and a lit band, with short soft steps between them. This is the
 * painted, animated-series read: forms turn in two or three clean tones, not
 * in a photographic gradient. Shared by the benders and the whole arena.
 */
export const CEL_RAMP = (() => {
  const w = 64;
  const data = new Uint8Array(w * 4);
  const band = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < w; i++) {
    const x = i / (w - 1);
    const c = Math.round((0.42 + 0.36 * band(0.44, 0.52, x) + 0.22 * band(0.7, 0.77, x)) * 255);
    data.set([c, c, c, 255], i * 4);
  }
  const tex = new THREE.DataTexture(data, w, 1, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
})();

export const cel = (params: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial =>
  new THREE.MeshToonMaterial({ gradientMap: CEL_RAMP, ...params });

/** Every lit surface in the arena: flat cel tones, not PBR plastic. */
export const toon = (color: number, opts: Partial<THREE.MeshToonMaterialParameters> = {}) =>
  cel({ color, ...opts });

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
 * Vertical gradient for the sky dome, plus a soft glow band at the horizon.
 * The dome is a painted dusk: deep indigo overhead falling to a warm amber
 * band where the city sits, the way a cel-painted backdrop is lit.
 */
export const makeSkyTexture = (top: string, mid: string, bottom: string, glow = 'rgba(255,170,90,0)'): THREE.Texture => {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, top);
  grad.addColorStop(0.5, mid);
  grad.addColorStop(1, bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  // Horizon glow, just above the middle of the dome (the sphere's equator).
  const band = ctx.createLinearGradient(0, 96, 0, 140);
  band.addColorStop(0, 'rgba(0,0,0,0)');
  band.addColorStop(0.75, glow);
  band.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = band;
  ctx.fillRect(0, 96, 4, 44);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
};

/** Small seeded PRNG so procedural backdrops are identical every load. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

/**
 * One layer of the harbour-city skyline, wrapped round a cylinder.
 *
 * An original, made-up city: stepped deco towers, setback blocks, a few
 * spires and water tanks, lit windows. `layer` 0 is the far range (mountains
 * and hazy towers, no windows), 1 the mid city, 2 the near docks. Drawn flat
 * in one tone per layer with a lighter rim on top: painted-backdrop style,
 * not a photo.
 */
export const makeSkylineTexture = (layer: 0 | 1 | 2): THREE.Texture => {
  const w = 2048;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seeded(7919 + layer * 131);
  const body = ['#3a3050', '#22203a', '#15142a'][layer];
  const rim = ['#6a5274', '#4b3c5c', '#382c4a'][layer];
  const lit = ['#000000', '#ffcf7a', '#ffb75e'][layer];

  if (layer === 0) {
    // Distant mountains: two soft ridges behind the far towers.
    for (const [base, amp, col] of [[150, 70, '#4a3a5e'], [175, 45, '#3a3050']] as const) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 16) {
        const y = base - amp * (0.5 + 0.5 * Math.sin(x * 0.0031 + base)) * (0.6 + 0.4 * Math.sin(x * 0.011));
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.fill();
    }
  }

  const ground = [210, 220, 232][layer];
  const drawBuilding = (x: number, bw: number, bh: number) => {
    const top = ground - bh;
    ctx.fillStyle = body;
    ctx.fillRect(x, top, bw, h - top);
    // Deco setbacks: one or two narrower tiers stacked on top.
    let tw = bw, ty = top;
    const tiers = rand() < 0.55 ? 1 + Math.floor(rand() * 2) : 0;
    for (let t = 0; t < tiers; t++) {
      tw *= 0.62;
      const th = bh * (0.12 + rand() * 0.12);
      ty -= th;
      ctx.fillRect(x + (bw - tw) / 2, ty, tw, th + 1);
    }
    // A spire or a water tank on some roofs.
    if (rand() < 0.22) ctx.fillRect(x + bw / 2 - 1.5, ty - 26 - rand() * 30, 3, 30 + rand() * 30);
    else if (rand() < 0.2) { ctx.fillRect(x + bw * 0.2, ty - 10, bw * 0.22, 10); ctx.fillRect(x + bw * 0.22, ty - 14, bw * 0.18, 4); }
    // Lighter rim along the lit (left) edge, the painted-backdrop highlight.
    ctx.fillStyle = rim;
    ctx.fillRect(x, top, 2, bh);
    ctx.fillRect(x, top, bw, 2);
    if (layer === 0) return;
    // Lit windows, sparse and warm.
    for (let wy = top + 8; wy < ground - 6; wy += 9) {
      for (let wx = x + 4; wx < x + bw - 5; wx += 7) {
        if (rand() < (layer === 1 ? 0.2 : 0.14)) {
          ctx.fillStyle = lit;
          ctx.globalAlpha = 0.55 + rand() * 0.45;
          ctx.fillRect(wx, wy, 3, 4);
          ctx.globalAlpha = 1;
        }
      }
    }
  };

  let x = 0;
  while (x < w) {
    const bw = [26, 34, 44][layer] + rand() * [40, 50, 70][layer];
    const tall = rand() < 0.12;
    const bh = (tall ? 120 : 30 + rand() * 70) * [0.9, 1.0, 0.6][layer];
    // Leave the odd gap: a city with no air in it reads as a wall.
    if (rand() > 0.12) drawBuilding(x, bw, bh);
    x += bw + (rand() < 0.3 ? 4 + rand() * 18 : 0);
  }

  if (layer === 2) {
    // Dock cranes and a pier line at the water's edge.
    ctx.fillStyle = body;
    ctx.fillRect(0, ground, w, h - ground);
    for (let c = 0; c < 6; c++) {
      const cx = 120 + c * 340 + rand() * 120;
      ctx.fillRect(cx, ground - 90, 5, 90);
      ctx.fillRect(cx - 40, ground - 90, 90, 4);
      ctx.fillRect(cx + 46, ground - 90, 2, 34);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
};

/**
 * A deco sunburst panel for the stand walls: a half-sun of rays fanning out of
 * a stepped base, framed in gold. Original motif, cream and gold on green.
 */
export const makeSunburstTexture = (field = '#1f3a34', ray = '#c9a35a', base = '#e8dcc0'): THREE.Texture => {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = field;
  ctx.fillRect(0, 0, w, h);
  const cx = w / 2, cy = h - 18;
  ctx.fillStyle = ray;
  const rays = 13;
  for (let i = 0; i < rays; i++) {
    const a0 = Math.PI + (i / rays) * Math.PI + 0.04;
    const a1 = Math.PI + ((i + 0.55) / rays) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * 140, cy + Math.sin(a0) * 140);
    ctx.lineTo(cx + Math.cos(a1) * 140, cy + Math.sin(a1) * 140);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = base;
  ctx.beginPath();
  ctx.arc(cx, cy, 26, Math.PI, 0);
  ctx.fill();
  // Stepped plinth under the sun.
  ctx.fillStyle = ray;
  ctx.fillRect(cx - 60, cy, 120, 6);
  ctx.fillRect(cx - 44, cy + 6, 88, 6);
  ctx.fillRect(cx - 28, cy + 12, 56, 6);
  // Gold frame.
  ctx.strokeStyle = ray;
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, w - 10, h - 10);
  ctx.lineWidth = 2;
  ctx.strokeRect(13, 13, w - 26, h - 26);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
};

/**
 * The court deck, painted procedurally in the deco style.
 *
 * Two territory halves in muted team tones (oxblood and deep teal), laid as
 * large flat tiles, split by a hard centre line, with a gold-inlaid centre
 * medallion, stepped chevrons pointing at each team's back edge and a gold
 * border. The sparse gold studs are kept as the distance ruler: they are what
 * let you judge range down a long rectangle.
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
  const rand = seeded(4242);
  const gold = '#c9a35a';
  const goldDim = 'rgba(201,163,90,0.55)';

  // Flat tiles, two tones per half, so the floor reads as laid stone, not a
  // flat colour, but never as noise.
  const tile = w / 8;
  const halves = [['#5a2f2a', '#532a26'], ['#1f4048', '#1b3a42']];
  // Each half is clipped to its own side of the centre line, so the tile row
  // that straddles it is split cleanly instead of left unpainted.
  for (const half of [0, 1]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, half === 0 ? 0 : mid, w, half === 0 ? mid : h - mid);
    ctx.clip();
    for (let ty = 0; ty < h; ty += tile) {
      for (let tx = 0; tx < w; tx += tile) {
        ctx.fillStyle = halves[half][((tx / tile) + Math.floor(ty / tile)) % 2];
        ctx.fillRect(tx, ty, tile, tile);
      }
    }
    ctx.restore();
  }
  // Grout lines.
  ctx.fillStyle = 'rgba(10,8,8,0.35)';
  for (let tx = tile; tx < w; tx += tile) ctx.fillRect(tx - 1, 0, 2, h);
  for (let ty = tile; ty < h; ty += tile) ctx.fillRect(0, ty - 1, w, 2);
  // A faint painted wash so each tile has a little hand-made variation.
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(255,236,200,${rand() * 0.025})`;
    ctx.beginPath();
    ctx.ellipse(rand() * w, rand() * h, 20 + rand() * 50, 10 + rand() * 30, rand() * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Gold border with an inner line: the deco frame round the whole court.
  ctx.strokeStyle = gold;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, w - 10, h - 10);
  ctx.strokeStyle = goldDim;
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  // Stepped chevrons down each half, pointing at that team's back edge.
  const chevron = (y: number, dir: number, size: number) => {
    ctx.beginPath();
    ctx.moveTo(w / 2 - size, y);
    ctx.lineTo(w / 2, y + dir * size * 0.55);
    ctx.lineTo(w / 2 + size, y);
    ctx.stroke();
  };
  ctx.strokeStyle = goldDim;
  ctx.lineCap = 'square';
  for (const dir of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      ctx.lineWidth = 5 - i;
      chevron(mid + dir * (h * 0.2 + i * 34), dir, w * (0.16 - i * 0.03));
    }
  }

  // Centre medallion: concentric gold rings and a sunburst of short rays.
  const r = w * 0.2;
  ctx.strokeStyle = gold;
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(w / 2, mid, r, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(w / 2, mid, r - 16, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(w / 2, mid, r * 0.42, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = goldDim;
  ctx.lineWidth = 3;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r0 = r * 0.48, r1 = r - 24 - (i % 2) * 18;
    ctx.beginPath();
    ctx.moveTo(w / 2 + Math.cos(a) * r0, mid + Math.sin(a) * r0);
    ctx.lineTo(w / 2 + Math.cos(a) * r1, mid + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Painted seam under the emissive centre strip.
  ctx.fillStyle = 'rgba(14,10,6,0.85)';
  ctx.fillRect(0, mid - 6, w, 12);

  // Gold studs on a coarse grid at the tile corners — the distance ruler.
  for (let ty = tile; ty < h; ty += tile) {
    if (Math.abs(ty - mid) < 30) continue;
    for (let tx = tile; tx < w; tx += tile * 2) {
      const x = tx + ((ty / tile) % 2 ? tile : 0);
      if (x >= w) continue;
      ctx.fillStyle = 'rgba(20,12,6,0.5)';
      ctx.beginPath(); ctx.arc(x, ty + 2, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = gold;
      ctx.beginPath(); ctx.arc(x, ty, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f2dc9e';
      ctx.beginPath(); ctx.arc(x - 1.5, ty - 1.5, 2, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Scuffing toward the ends, where the footwork happens.
  for (let i = 0; i < 500; i++) {
    const y = rand() * h;
    if (rand() > Math.abs(y - mid) / mid) continue;
    ctx.fillStyle = `rgba(0,0,0,${rand() * 0.06})`;
    ctx.beginPath();
    ctx.ellipse(rand() * w, y, 8 + rand() * 26, 4 + rand() * 9, 0, 0, Math.PI * 2);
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
  fog: 0x1c1626,
  stone: 0x191d29,
  stoneLight: 0x252b3c,
  skin: 0xd9a074,
  cloth: 0x2b3040,
  clothLight: 0x3d4560,

  /** Court deck: the two territory halves, matching makeCourtTexture. */
  teamWarm: 0xa86c33,
  teamCool: 0x2a6f8c,
  /** Ropes are tinted per half, so you can read whose ground you are on. */
  ropeWarm: 0xa8443a,
  ropeCool: 0x2f7a86,
  /** The lit strip down the centre line. */
  centreLine: 0xffd27a,
  /** Structural steel: rig, truss, gallery. Almost black, it is a silhouette. */
  steel: 0x14171f,
  steelLight: 0x232833,
  /** Deco metalwork: posts, caps, lamp frames, railings. */
  brass: 0xc9a35a,
  brassDark: 0x7a5a2c,
  /** The hall lacquered deco green, and the cream that trims it. */
  decoGreen: 0x1f3a34,
  decoGreenDark: 0x142621,
  cream: 0xe8dcc0,
  /** The deck's timber apron. */
  timber: 0x2a2018,
  timberLight: 0x5a4430,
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
  const material = cel({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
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
