/**
 * POOLED GPU PARTICLES.
 *
 * Every spark, flame lick, smoke puff, droplet and dust mote in the game is one
 * instance of ONE camera-facing quad, in ONE draw call per effects layer. The
 * CPU only ever writes a particle once, when it is born: its whole flight
 * (velocity, drag, gravity, curl-noise turbulence, floor clamp) is solved in
 * closed form in the vertex shader from its age, so nothing is simulated or
 * re-uploaded per frame and nothing is allocated per spawn. The old embers
 * built a fresh BufferGeometry and material for every burst.
 *
 * Blending: the material is PREMULTIPLIED (ONE, ONE_MINUS_SRC_ALPHA). A
 * particle that writes alpha 0 adds light (glow, sparks, flame); one that
 * writes its real alpha covers what is behind it (smoke, dust, droplets,
 * debris). Both kinds share the draw call, and a fire particle slides from
 * additive to covering over its life as it cools into smoke.
 *
 * Soft particles and heat haze need the scene's depth and colour, which only
 * the engine's particle pass has (see game/engine.ts). Without it they degrade
 * to plain depth-tested sprites, so throwaway layers still draw correctly.
 */
import * as THREE from 'three';

/** Particles draw on their own camera layer so the engine can render them after the scene. */
export const PARTICLE_LAYER = 1;

/** Cells of the sprite atlas (4 wide × 8 tall). 0–7 are the flame flipbook. */
export const SPRITE = {
  FLAME: 0,
  SPARK: 8,
  SMOKE: 9,
  SMOKE2: 10,
  STREAK: 11,
  DROP: 12,
  DUST: 13,
  RING: 14,
  CHIP: 15,
  // Cel/anime cells: flat bands and hard edges, painted rather than glowing.
  /** Four-point star glint: the sparkle on a clean hit. */
  STAR: 16,
  /** Long-armed cross flash with short diagonals: the instant of contact. */
  CROSS: 17,
  /** Thin tapered speed line; use with `stretch` so it runs along its motion. */
  SPEEDLINE: 18,
  /** Crescent slash arc, thick in the middle, knife-thin at the tips. */
  SLASH: 19,
  /** Cel water drop: teardrop head along +x, flat body band, white highlight. */
  DROP2: 20,
  /** Spiky impact burst. */
  BURST: 21,
  /** Flat two-tone cartoon cloud puff for dust and steam. */
  PUFF: 22,
  /** Jagged lightning kink: a short zig-zag spark. */
  ZAP: 23,
} as const;

/** Colour/alpha-over-life ramps (rows of the ramp texture). */
export const RAMP = {
  /** White, fading out: the tint is the colour. */
  FADE: 0,
  /** White-yellow → orange → red → dark smoke. */
  FIRE: 1,
  /** Dark rolling smoke: fades in, lingers, thins. */
  SMOKE: 2,
  /** Spark: white-hot, cooling to the tint then to dull red. */
  EMBER: 3,
  /** Fades in and out softly: mist, wind, steam. */
  SOFT: 4,
  /** Fades in fast, lingers, thins: dust. */
  DUST: 5,
  /** Fully opaque until the very end: droplets, chips. */
  SOLID: 6,
  /** Fast flash. */
  FLASH: 7,
} as const;

/** How a particle composites. */
export const BLEND = { ALPHA: 0, ADD: 1, FIRE: 2, HAZE: 3 } as const;

export interface ParticleSpec {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  life: number;
  /** World-space size at birth and death. */
  size: number;
  endSize?: number;
  rotation?: number;
  spin?: number;
  /** Downward acceleration (m/s²). */
  gravity?: number;
  /** Exponential velocity damping (1/s). */
  drag?: number;
  /** Curl-noise wander amplitude (m). */
  turbulence?: number;
  /** Nothing sinks below this height. */
  floor?: number;
  sprite?: number;
  ramp?: number;
  /** Linear-space tint, as a hex sRGB colour. */
  color?: number;
  alpha?: number;
  blend?: number;
  /** Stretch along screen-space motion; ~1 = a short streak. */
  stretch?: number;
  /** Seconds before it appears. */
  delay?: number;
  /**
   * Orbit around a vertical axis through (swirlX, swirlZ) at `swirl` rad/s,
   * on top of the straight-line motion: tornadoes and vortices.
   */
  swirl?: number;
  swirlX?: number;
  swirlZ?: number;
  /** Radial speed while orbiting (m/s); negative pulls inward. */
  swirlPull?: number;
}

const CAPACITY = 6144;
const RAMP_ROWS = 8;
const RAMP_WIDTH = 64;

/* ------------------------------------------------------------------ */
/* shared resources                                                    */
/* ------------------------------------------------------------------ */

interface Shared {
  material: THREE.ShaderMaterial;
  atlas: THREE.Texture;
  ramp: THREE.DataTexture;
  noise: THREE.Texture;
  quad: THREE.BufferGeometry;
}

let shared: Shared | null = null;

/** Global knobs the engine turns with its quality tiers. */
export const particleSettings = {
  /** Spawn-count multiplier: lower tiers shed particles instead of frames. */
  density: 1,
};

const getShared = (): Shared => {
  if (shared) return shared;
  const atlas = new THREE.CanvasTexture(buildAtlas());
  atlas.colorSpace = THREE.NoColorSpace;
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  const ramp = buildRamp();
  const noise = new THREE.CanvasTexture(buildNoise());
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.colorSpace = THREE.NoColorSpace;

  const quad = new THREE.BufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);

  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAtlas: { value: atlas },
      uRamp: { value: ramp },
      uNoise: { value: noise },
      uDepth: { value: white },
      uScene: { value: white },
      uSoft: { value: 0 },
      uHaze: { value: 0 },
      uNear: { value: 0.1 },
      uFar: { value: 1000 },
      uRes: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    toneMapped: false,
    fog: false,
  });
  // Shared by every effects layer for the whole session: a layer disposing its
  // tree must never throw the program away.
  material.dispose = () => undefined;
  shared = { material, atlas, ramp, noise, quad };
  return shared;
};

/** The one material all particle layers share; the engine's pass feeds it depth and colour. */
export const particleMaterial = (): THREE.ShaderMaterial => getShared().material;

/* ------------------------------------------------------------------ */
/* the pool                                                            */
/* ------------------------------------------------------------------ */

/** A stable point in the spawn stream, for transforming what was emitted after it. */
export interface ParticleMark { index: number; total: number }

export class ParticleSystem {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly attrs: THREE.InstancedBufferAttribute[];
  private readonly data: Float32Array[];
  private next = 0;
  private used = 0;
  private total = 0;
  private dirtyMin = Infinity;
  private dirtyMax = -1;
  private time = 0;
  private readonly color = new THREE.Color();

  constructor() {
    const s = getShared();
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.index = s.quad.index;
    this.geometry.setAttribute('position', s.quad.getAttribute('position'));
    this.data = [];
    this.attrs = [];
    for (let i = 0; i < 7; i++) {
      const arr = new Float32Array(CAPACITY * 4);
      // Born in the far future = invisible until written.
      if (i === 0) for (let j = 0; j < CAPACITY; j++) arr[j * 4 + 3] = 1e9;
      const attr = new THREE.InstancedBufferAttribute(arr, 4);
      attr.setUsage(THREE.DynamicDrawUsage);
      this.geometry.setAttribute(`a${i}`, attr);
      this.data.push(arr);
      this.attrs.push(attr);
    }
    this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, s.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.layers.set(PARTICLE_LAYER);
    this.mesh.name = 'particles';
    this.mesh.onBeforeRender = () => {
      // Layers share the material, and three.js skips re-uploading uniforms
      // between draws of the same material unless told to.
      s.material.uniforms.uTime.value = this.time;
      s.material.uniformsNeedUpdate = true;
    };
  }

  /** Seconds since this layer started; what birth times are measured against. */
  get now(): number {
    return this.time;
  }

  /** Share of requested particles actually spawned. Below 1 thins every burst so busy fights stay readable. */
  static density = 0.55;

  emit(p: ParticleSpec): void {
    if (ParticleSystem.density < 1 && Math.random() > ParticleSystem.density) return;
    const i = this.next;
    this.next = (this.next + 1) % CAPACITY;
    this.total++;
    if (this.used < CAPACITY) this.used = Math.max(this.used, i + 1);
    const o = i * 4;
    const [a0, a1, a2, a3, a4, a5, a6] = this.data;
    a0[o] = p.x; a0[o + 1] = p.y; a0[o + 2] = p.z; a0[o + 3] = this.time + (p.delay ?? 0);
    a1[o] = p.vx ?? 0; a1[o + 1] = p.vy ?? 0; a1[o + 2] = p.vz ?? 0; a1[o + 3] = Math.max(0.01, p.life * 0.8);
    a2[o] = p.size; a2[o + 1] = p.endSize ?? p.size; a2[o + 2] = p.rotation ?? 0; a2[o + 3] = p.spin ?? 0;
    a3[o] = p.gravity ?? 0; a3[o + 1] = p.drag ?? 0; a3[o + 2] = p.turbulence ?? 0; a3[o + 3] = p.floor ?? -1e4;
    this.color.setHex(p.color ?? 0xffffff);
    a4[o] = this.color.r; a4[o + 1] = this.color.g; a4[o + 2] = this.color.b; a4[o + 3] = p.alpha ?? 1;
    a5[o] = p.ramp ?? RAMP.FADE; a5[o + 1] = p.sprite ?? SPRITE.SPARK; a5[o + 2] = p.blend ?? BLEND.ADD; a5[o + 3] = p.stretch ?? 0;
    a6[o] = p.swirlX ?? p.x; a6[o + 1] = p.swirlZ ?? p.z; a6[o + 2] = p.swirl ?? 0; a6[o + 3] = p.swirlPull ?? 0;
    this.touch(i);
  }

  mark(): ParticleMark {
    return { index: this.next, total: this.total };
  }

  /** Applies `fn` to the birth position (and velocity) of every particle emitted since `m`. */
  transformSince(m: ParticleMark, fn: (pos: THREE.Vector3, vel: THREE.Vector3) => void, floorShift = 0): void {
    const n = Math.min(this.total - m.total, CAPACITY);
    const pos = new THREE.Vector3();
    const vel = new THREE.Vector3();
    const centre = new THREE.Vector3();
    const spare = new THREE.Vector3();
    const [a0, a1, , a3, , , a6] = this.data;
    for (let k = 0; k < n; k++) {
      const i = (m.index + k) % CAPACITY;
      const o = i * 4;
      centre.set(a6[o], a0[o + 1], a6[o + 1]);
      fn(centre, spare.set(0, 0, 0));
      a6[o] = centre.x; a6[o + 1] = centre.z;
      pos.set(a0[o], a0[o + 1], a0[o + 2]);
      vel.set(a1[o], a1[o + 1], a1[o + 2]);
      fn(pos, vel);
      a0[o] = pos.x; a0[o + 1] = pos.y; a0[o + 2] = pos.z;
      a1[o] = vel.x; a1[o + 1] = vel.y; a1[o + 2] = vel.z;
      if (a3[o + 3] > -1e3) a3[o + 3] += floorShift;
      this.touch(i);
    }
  }

  update(dt: number): void {
    this.time += dt;
    this.geometry.instanceCount = this.used;
    if (this.dirtyMax < 0) return;
    const start = this.dirtyMin * 4;
    const count = (this.dirtyMax - this.dirtyMin + 1) * 4;
    for (const attr of this.attrs) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(start, count);
      attr.needsUpdate = true;
    }
    this.dirtyMin = Infinity;
    this.dirtyMax = -1;
  }

  /** Kills everything in flight (round resets). */
  clear(): void {
    const a0 = this.data[0];
    for (let j = 0; j < CAPACITY; j++) a0[j * 4 + 3] = 1e9;
    this.dirtyMin = 0;
    this.dirtyMax = CAPACITY - 1;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    // The quad's index and position are shared; only the instance data is ours.
    for (let i = 0; i < 7; i++) this.geometry.deleteAttribute(`a${i}`);
    this.geometry.dispose();
  }

  private touch(i: number): void {
    if (i < this.dirtyMin) this.dirtyMin = i;
    if (i > this.dirtyMax) this.dirtyMax = i;
  }
}

/* ------------------------------------------------------------------ */
/* shaders                                                             */
/* ------------------------------------------------------------------ */

const VERT = /* glsl */ `
attribute vec4 a0; // birth position, birth time
attribute vec4 a1; // velocity, life
attribute vec4 a2; // size0, size1, rotation, spin
attribute vec4 a3; // gravity, drag, turbulence, floor
attribute vec4 a4; // tint rgb, alpha
attribute vec4 a5; // ramp row, sprite, blend, stretch
attribute vec4 a6; // swirl centre xz, swirl rate, radial speed
uniform float uTime;
uniform sampler2D uRamp;
varying vec2 vUvA;
varying vec2 vUvB;
varying vec2 vLocal;
varying float vFrameMix;
varying vec4 vColor;
varying float vBlend;
varying float vK;
varying float vViewZ;
varying float vSize;

// Divergence-free by construction: no component depends on its own axis.
vec3 flowField(vec3 p) {
  return vec3(
    sin(p.y * 1.7 + cos(p.z * 1.3)),
    sin(p.z * 1.5 + cos(p.x * 1.1)),
    sin(p.x * 1.9 + cos(p.y * 1.2)));
}

vec3 positionAt(float age) {
  float g = a3.x;
  float drag = a3.y;
  float e = drag > 0.001 ? (1.0 - exp(-drag * age)) / drag : age;
  vec3 p = a0.xyz + a1.xyz * e;
  // Gravity under linear drag: approaches terminal velocity instead of accelerating forever.
  p.y -= drag > 0.001 ? g * (age - e) / drag : 0.5 * g * age * age;
  if (a3.z > 0.0) {
    vec3 seed = a0.xyz * 0.7 + vec3(a0.w * 0.37);
    p += (flowField(seed + vec3(age * 0.8, age * 1.1, age * 0.5)) - flowField(seed)) * a3.z;
  }
  if (a6.z != 0.0) {
    vec2 rel = p.xz - a6.xy;
    float r = length(rel);
    float r2 = max(0.02, r + a6.w * age);
    float ang = a6.z * age;
    vec2 dir = r > 0.0001 ? rel / r : vec2(1.0, 0.0);
    dir = vec2(dir.x * cos(ang) - dir.y * sin(ang), dir.x * sin(ang) + dir.y * cos(ang));
    p.xz = a6.xy + dir * r2;
  }
  p.y = max(p.y, a3.w);
  return p;
}

vec2 cellUv(float cell, vec2 q) {
  return vec2((mod(cell, 4.0) + q.x) * 0.25, (7.0 - floor(cell / 4.0) + q.y) * 0.125);
}

void main() {
  float age = uTime - a0.w;
  float life = a1.w;
  float k = age / life;
  if (age < 0.0 || k >= 1.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vColor = vec4(0.0);
    return;
  }
  vec3 p = positionAt(age);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);

  float grow = 1.0 - (1.0 - k) * (1.0 - k);
  float size = mix(a2.x, a2.y, grow);
  float rot = a2.z + a2.w * age;
  vec2 axis = vec2(cos(rot), sin(rot));
  float len = size;
  if (a5.w > 0.0) {
    vec4 mv0 = modelViewMatrix * vec4(positionAt(max(age - 0.035, 0.0)), 1.0);
    vec2 d = mv.xy - mv0.xy;
    float dl = length(d);
    if (dl > 0.0001) {
      axis = d / dl;
      len = size + min(dl * a5.w * 28.0, 0.9 + size * 6.0);
    }
  }
  vec2 side = vec2(-axis.y, axis.x);
  mv.xy += axis * position.x * len + side * position.y * size;
  gl_Position = projectionMatrix * mv;

  vec2 q = position.xy + 0.5;
  vLocal = q;
  float sprite = a5.y;
  float cellA = sprite;
  float cellB = sprite;
  vFrameMix = 0.0;
  if (sprite < 7.5) {
    // Flame flipbook: 8 frames looping at ~16fps, each particle on its own phase.
    float f = sprite + age * 16.0 + fract(a0.w * 7.13 + a0.x * 3.1) * 8.0;
    cellA = mod(floor(f), 8.0);
    cellB = mod(cellA + 1.0, 8.0);
    vFrameMix = fract(f);
  }
  vUvA = cellUv(cellA, q);
  vUvB = cellUv(cellB, q);

  vec4 ramp = texture2D(uRamp, vec2(clamp(k, 0.0, 1.0), (a5.x + 0.5) / ${RAMP_ROWS.toFixed(1)}));
  vColor = vec4(ramp.rgb * a4.rgb, ramp.a * a4.a);
  vBlend = a5.z;
  vK = k;
  vViewZ = -mv.z;
  vSize = size;
}
`;

const FRAG = /* glsl */ `
#include <packing>
uniform sampler2D uAtlas;
uniform sampler2D uDepth;
uniform sampler2D uScene;
uniform sampler2D uNoise;
uniform float uSoft;
uniform float uHaze;
uniform float uNear;
uniform float uFar;
uniform float uTime;
uniform vec2 uRes;
varying vec2 vUvA;
varying vec2 vUvB;
varying vec2 vLocal;
varying float vFrameMix;
varying vec4 vColor;
varying float vBlend;
varying float vK;
varying float vViewZ;
varying float vSize;

void main() {
  vec4 tex = mix(texture2D(uAtlas, vUvA), texture2D(uAtlas, vUvB), vFrameMix);
  float a = tex.a * vColor.a;
  vec2 screen = gl_FragCoord.xy / uRes;
  if (uSoft > 0.5) {
    // Soft particles: fade out where the sprite would slice into geometry, which
    // is also what hides it behind walls now that the pass draws without a depth test.
    float sceneZ = -perspectiveDepthToViewZ(texture2D(uDepth, screen).x, uNear, uFar);
    a *= clamp((sceneZ - vViewZ) / max(0.12, vSize * 0.5), 0.0, 1.0);
  }
  if (a < 0.003) discard;

  if (vBlend > 2.5) {
    // Heat haze: re-draw the scene behind, bent by scrolling noise.
    if (uHaze < 0.5) discard;
    vec2 n = texture2D(uNoise, vLocal * 0.7 + vec2(0.0, -uTime * 0.6 - vK * 0.9)).rg - 0.5;
    vec3 behind = texture2D(uScene, screen + n * 0.045 * a).rgb;
    gl_FragColor = vec4(behind * a, a);
    return;
  }

  float add = vBlend > 1.5 ? 1.0 - smoothstep(0.42, 0.75, vK) : vBlend;
  vec3 col = vColor.rgb * mix(0.55, 1.45, tex.r);
  gl_FragColor = vec4(col * a, a * (1.0 - add));
}
`;

/* ------------------------------------------------------------------ */
/* procedural textures                                                 */
/* ------------------------------------------------------------------ */

const hash = (x: number, y: number, s: number): number => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

/** Value noise, tiling every `px` × `py` lattice cells. */
const vnoise = (x: number, y: number, s: number, px: number, py: number): number => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const w = (v: number, p: number) => ((v % p) + p) % p;
  const x0 = w(xi, px), x1 = w(xi + 1, px), y0 = w(yi, py), y1 = w(yi + 1, py);
  const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
};

const fbm = (x: number, y: number, s: number, oct: number, px = 1e6, py = 1e6): number => {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let o = 0; o < oct; o++) {
    sum += vnoise(x * f, y * f, s + o * 17, px * f, py * f) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
};

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const CELL = 128;

/** The 4×8 sprite atlas: rgb = interior detail (brightness), a = coverage. */
const buildAtlas = (): HTMLCanvasElement => {
  const canvas = document.createElement('canvas');
  canvas.width = CELL * 4;
  canvas.height = CELL * 8;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(CELL * 4, CELL * 8);
  const put = (cell: number, fn: (u: number, v: number) => [number, number]) => {
    const cx = (cell % 4) * CELL;
    const cy = Math.floor(cell / 4) * CELL;
    for (let py = 0; py < CELL; py++) {
      for (let px = 0; px < CELL; px++) {
        // u: -1..1 left→right, v: 0..1 bottom→top.
        const u = ((px + 0.5) / CELL) * 2 - 1;
        const v = 1 - (py + 0.5) / CELL;
        const [lum, alpha] = fn(u, v);
        const o = ((cy + py) * CELL * 4 + cx + px) * 4;
        const l = Math.round(Math.min(1, Math.max(0, lum)) * 255);
        img.data[o] = l; img.data[o + 1] = l; img.data[o + 2] = l;
        img.data[o + 3] = Math.round(Math.min(1, Math.max(0, alpha)) * 255);
      }
    }
  };

  // Flame flipbook: a teardrop eaten by upward-scrolling noise. The noise tiles
  // vertically with the loop, so frame 7 flows seamlessly back into frame 0.
  for (let f = 0; f < 8; f++) {
    const t = f / 8;
    put(SPRITE.FLAME + f, (u, v) => {
      const y = v * 1.15 - 0.1;
      // A soft, round-bottomed tongue: wide at the base, rounding off at the
      // tip, its edge eaten by noise but feathered so it never reads as a shard.
      const width = 0.78 * Math.pow(Math.max(0, 1 - y), 0.55) * smooth(-0.2, 0.3, y);
      const n = fbm(u * 2.0 + 7, (y - t) * 3, 3, 4, 1e6, 3);
      const n2 = fbm(u * 3.5 + 2, (y - t) * 6, 9, 3, 1e6, 6);
      const d = Math.abs(u + (n2 - 0.5) * 0.3 * y) / Math.max(0.001, width);
      const body = 1 - d * d - (n - 0.5) * 0.9 * (0.2 + y) - y * 0.2;
      const alpha = smooth(-0.05, 0.6, body) * smooth(0.0, 0.22, v) * smooth(1.0, 0.8, Math.abs(u));
      const heat = smooth(0.1, 0.9, body) * (1 - y * 0.5);
      return [0.35 + heat * 0.65, alpha];
    });
  }

  put(SPRITE.SPARK, (u, v) => {
    const r = Math.hypot(u, v * 2 - 1);
    const a = Math.exp(-r * r * 9) * 0.85 + Math.exp(-r * r * 60) * 0.5;
    return [1, a];
  });

  const puff = (seed: number, contrast: number) => (u: number, v: number): [number, number] => {
    const w = v * 2 - 1;
    const r = Math.hypot(u, w);
    const n = fbm(u * 2.5 + seed, w * 2.5 + seed, seed, 5);
    const billow = fbm(u * 5 + seed * 2, w * 5, seed + 3, 3);
    const edge = r + (n - 0.5) * 0.75;
    const alpha = smooth(0.95, 0.35, edge) * (0.55 + billow * 0.6);
    // Lit from above: the tops of the billows catch the rig light.
    const lum = 0.45 + (billow - 0.5) * contrast + w * 0.18;
    return [lum, alpha];
  };
  put(SPRITE.SMOKE, puff(11, 0.9));
  put(SPRITE.SMOKE2, puff(29, 0.9));

  put(SPRITE.STREAK, (u, v) => {
    const w = v * 2 - 1;
    const along = Math.pow(Math.max(0, 1 - Math.abs(u)), 1.4) * smooth(-1, -0.3, u);
    const a = Math.exp(-w * w * 40) * along;
    return [1, a];
  });

  put(SPRITE.DROP, (u, v) => {
    const w = v * 2 - 1;
    const r = Math.hypot(u, w);
    const body = smooth(0.95, 0.7, r);
    const spec = Math.exp(-((u + 0.3) ** 2 + (w - 0.3) ** 2) * 30);
    const rimLight = smooth(0.4, 0.9, r) * body;
    return [0.35 + rimLight * 0.5 + spec, body * (0.55 + rimLight * 0.45)];
  });

  put(SPRITE.DUST, (u, v) => {
    const w = v * 2 - 1;
    const r = Math.hypot(u, w);
    const n = fbm(u * 3 + 50, w * 3 + 50, 51, 5);
    const alpha = smooth(1.0, 0.1, r + (n - 0.5) * 0.9) * (0.4 + n * 0.6);
    return [0.6 + (n - 0.5) * 0.5 + w * 0.12, alpha];
  });

  put(SPRITE.RING, (u, v) => {
    const r = Math.hypot(u, v * 2 - 1);
    const a = Math.exp(-(((r - 0.72) / 0.12) ** 2));
    return [1, a];
  });

  put(SPRITE.CHIP, (u, v) => {
    const w = v * 2 - 1;
    const ang = Math.atan2(w, u);
    const r = Math.hypot(u, w);
    const edge = 0.62 + 0.16 * Math.cos(ang * 3 + 0.7) + 0.1 * Math.cos(ang * 5 + 2.1);
    const facet = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 5);
    const shade = 0.4 + hash(facet, 3, 7) * 0.5;
    return [shade, smooth(edge + 0.04, edge - 0.04, r)];
  });

  // ---------------------------------------------------------- cel cells --
  // Hard-edged shapes with stepped brightness: the fragment maps lum to
  // 0.55–1.45× the tint, so lum 0.25 / 0.6 / 1.0 give three flat bands.
  const band = (x: number): number => (x > 0.66 ? 1 : x > 0.33 ? 0.6 : 0.25);
  const edgeAA = (d: number, w = 0.03): number => smooth(w, -w, d);

  put(SPRITE.STAR, (u, v) => {
    const w = v * 2 - 1;
    // Astroid-like four-point star: |x|^p + |y|^p < 1 with p < 1.
    const pw = 0.42;
    const sx = Math.abs(u) / 0.98, sy = Math.abs(w) / 0.98;
    const f = Math.pow(sx, pw) + Math.pow(sy, pw);
    const inner = Math.pow(sx * 1.9, pw) + Math.pow(sy * 1.9, pw);
    const a = edgeAA(f - 1, 0.04);
    return [inner < 1 ? 1 : 0.6, a];
  });

  put(SPRITE.CROSS, (u, v) => {
    const w = v * 2 - 1;
    const r = Math.hypot(u, w);
    const arm = (x: number, y: number, len: number, width: number) =>
      edgeAA(Math.abs(y) - width * Math.max(0, 1 - Math.abs(x) / len), 0.012) * (Math.abs(x) < len ? 1 : 0);
    const main = Math.max(arm(u, w, 1, 0.09), arm(w, u, 1, 0.09));
    const d1 = (u + w) * Math.SQRT1_2, d2 = (u - w) * Math.SQRT1_2;
    const diag = Math.max(arm(d1, d2, 0.42, 0.05), arm(d2, d1, 0.42, 0.05));
    const core = edgeAA(r - 0.2, 0.02);
    const a = Math.max(main, diag, core);
    return [core > 0.5 || r < 0.35 ? 1 : 0.6, a];
  });

  put(SPRITE.SPEEDLINE, (u, v) => {
    const w = v * 2 - 1;
    // Head at +u, a needle tail toward -u.
    const t = (u + 1) / 2;
    const width = 0.16 * Math.pow(t, 0.7) * smooth(1, 0.86, t);
    const a = edgeAA(Math.abs(w) - width, 0.02);
    return [t > 0.55 ? 1 : 0.6, a];
  });

  put(SPRITE.SLASH, (u, v) => {
    const w = v * 2 - 1;
    // A crescent: the band between two offset circles, clipped to the upper arc.
    const outer = Math.hypot(u, w + 0.55) - 1.12;
    const inner = Math.hypot(u, w + 0.85) - 1.12;
    const body = Math.max(outer, -inner);
    const a = edgeAA(body, 0.025) * smooth(-0.15, 0.1, w + 0.35);
    // Bright leading lip on the outer edge.
    const lip = outer > -0.1 ? 1 : outer > -0.2 ? 0.6 : 0.25;
    return [lip, a];
  });

  put(SPRITE.DROP2, (u, v) => {
    const w = v * 2 - 1;
    // Teardrop: round head centred at +0.35, tapering to a point at -0.95.
    const hx = u - 0.3;
    const headR = 0.55;
    const t = Math.min(1, Math.max(0, (0.3 - u) / 1.25));
    const radius = headR * (1 - t * t);
    const dist = Math.hypot(hx > 0 ? hx : 0, w) - (hx > 0 ? headR : radius);
    const a = edgeAA(dist, 0.03);
    const inside = -dist;
    let lum = inside > 0.14 ? 0.6 : 0.25;
    const spec = Math.hypot(u - 0.48, w - 0.2);
    if (spec < 0.13) lum = 1;
    else if (Math.hypot(u - 0.2, w + 0.22) < 0.05) lum = 1;
    return [lum, a];
  });

  put(SPRITE.BURST, (u, v) => {
    const w = v * 2 - 1;
    const r = Math.hypot(u, w);
    const ang = Math.atan2(w, u);
    // Eleven uneven spikes.
    const spikes = 11;
    const ph = ((ang / (Math.PI * 2)) * spikes) % 1;
    const tri = 1 - Math.abs((ph < 0 ? ph + 1 : ph) * 2 - 1);
    const idx = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * spikes);
    const reach = 0.5 + 0.45 * (0.6 + hash(idx, 5, 9) * 0.4) * Math.pow(tri, 2.2);
    const a = edgeAA(r - reach, 0.025);
    return [band(1 - r / reach + 0.3), a];
  });

  put(SPRITE.PUFF, (u, v) => {
    const w = v * 2 - 1;
    // A cartoon cloud: union of a few discs, a flat lit top band and a flat
    // shadowed underside.
    const blobs: [number, number, number][] = [[0, 0, 0.55], [-0.42, -0.12, 0.38], [0.42, -0.1, 0.4], [0.15, 0.32, 0.36], [-0.22, 0.28, 0.32]];
    let d = 9;
    for (const [bx, by, br] of blobs) d = Math.min(d, Math.hypot(u - bx, w - by) - br);
    const a = edgeAA(d, 0.03);
    const lit = w + u * 0.25 > 0.05 ? 1 : w > -0.3 ? 0.6 : 0.25;
    return [lit, a];
  });

  put(SPRITE.ZAP, (u, v) => {
    const w = v * 2 - 1;
    // Zig-zag along u: a polyline through jittered points.
    const pts = [-1, -0.55, -0.15, 0.25, 0.62, 1].map((x, i) => [x, (i % 2 ? 1 : -1) * 0.32 * (i === 0 || i === 5 ? 0 : 1)]);
    let d = 9;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const dx = bx - ax, dy = by - ay;
      const t = Math.min(1, Math.max(0, ((u - ax) * dx + (w - ay) * dy) / (dx * dx + dy * dy)));
      d = Math.min(d, Math.hypot(u - ax - dx * t, w - ay - dy * t));
    }
    const width = 0.075 * (1 - Math.abs(u) * 0.5);
    return [d < width * 0.45 ? 1 : 0.6, edgeAA(d - width, 0.02)];
  });

  ctx.putImageData(img, 0, 0);
  return canvas;
};

/** Tileable two-channel noise for heat haze. */
const buildNoise = (): HTMLCanvasElement => {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4;
      img.data[o] = Math.round(fbm((x / size) * 4, (y / size) * 4, 71, 4, 4, 4) * 255);
      img.data[o + 1] = Math.round(fbm((x / size) * 4, (y / size) * 4, 93, 4, 4, 4) * 255);
      img.data[o + 2] = 0;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
};

type Stop = [t: number, hex: number, alpha: number];

const RAMPS: Stop[][] = [
  // FADE
  [[0, 0xffffff, 1], [0.55, 0xffffff, 0.75], [1, 0xffffff, 0]],
  // FIRE: white-yellow → orange → red → dark smoke
  [[0, 0xfffbe6, 0.2], [0.05, 0xfff4c2, 1], [0.2, 0xffc457, 1], [0.38, 0xff7a1e, 0.95],
    [0.55, 0xd8340c, 0.75], [0.7, 0x5a1c0e, 0.55], [0.84, 0x2c211c, 0.42], [1, 0x1d1815, 0]],
  // SMOKE
  [[0, 0x4a423b, 0], [0.12, 0x3e3732, 0.6], [0.5, 0x302a26, 0.45], [1, 0x27221f, 0]],
  // EMBER
  [[0, 0xffffff, 1], [0.12, 0xfff3c8, 1], [0.45, 0xffffff, 0.95], [0.8, 0xc04010, 0.6], [1, 0x601000, 0]],
  // SOFT
  [[0, 0xffffff, 0], [0.18, 0xffffff, 0.7], [0.6, 0xffffff, 0.45], [1, 0xffffff, 0]],
  // DUST
  [[0, 0xffffff, 0], [0.08, 0xffffff, 0.75], [0.55, 0xffffff, 0.5], [1, 0xffffff, 0]],
  // SOLID
  [[0, 0xffffff, 1], [0.8, 0xffffff, 1], [1, 0xffffff, 0]],
  // FLASH
  [[0, 0xffffff, 1], [0.25, 0xffffff, 0.55], [1, 0xffffff, 0]],
];

const buildRamp = (): THREE.DataTexture => {
  const data = new Uint8Array(RAMP_WIDTH * RAMP_ROWS * 4);
  RAMPS.forEach((stops, row) => {
    for (let i = 0; i < RAMP_WIDTH; i++) {
      const t = i / (RAMP_WIDTH - 1);
      let j = 0;
      while (j < stops.length - 2 && t > stops[j + 1][0]) j++;
      const [t0, c0, a0] = stops[j];
      const [t1, c1, a1] = stops[j + 1];
      const f = Math.min(1, Math.max(0, (t - t0) / Math.max(1e-5, t1 - t0)));
      const o = (row * RAMP_WIDTH + i) * 4;
      for (let c = 0; c < 3; c++) {
        const sh = 16 - c * 8;
        const v0 = (c0 >> sh) & 255;
        const v1 = (c1 >> sh) & 255;
        data[o + c] = Math.round(v0 + (v1 - v0) * f);
      }
      data[o + 3] = Math.round((a0 + (a1 - a0) * f) * 255);
    }
  });
  const tex = new THREE.DataTexture(data, RAMP_WIDTH, RAMP_ROWS, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
};
