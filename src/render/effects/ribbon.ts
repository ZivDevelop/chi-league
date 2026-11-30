/**
 * Pooled ribbon trails: the painted smear an anime fight leaves behind a fist,
 * a kick or a flying shot.
 *
 * A ribbon is a strip of quads through the last N positions of whatever it
 * follows. Its width is turned to face the camera in the vertex shader (from
 * the strip's tangent and the view direction), so no camera has to be passed
 * in and it reads from any angle. The fill is cel-banded in the element's
 * colours — a near-white core line, the element colour, a deeper edge — and
 * tapers and fades toward the tail.
 *
 * Usage (see also the hand-over note in the shared notes folder):
 *
 *   // every frame while a strike is active:
 *   vfx.ribbons.follow(`f${id}-handR`, x, y, z, { element: 'fire', width: 0.22, life: 0.18 });
 *   // optional: end it now instead of letting it time out
 *   vfx.ribbons.release(`f${id}-handR`);
 *
 * A key that isn't fed for `idle` seconds (default 0.08) is released on its
 * own, so a caller can simply stop calling `follow` when the strike ends. A
 * released ribbon keeps drawing until its tail has fully faded, then goes back
 * to the pool.
 */
import * as THREE from 'three';
import type { ElementId } from '@/data/elements';
import { paletteOf } from '../materials';
import { particleSettings } from '../particles';

export interface RibbonOptions {
  element?: ElementId;
  /** Half-width at the head, world units. */
  width?: number;
  /** Seconds a point lives: how long the smear is. */
  life?: number;
  /** Override the three cel bands. */
  core?: number;
  mid?: number;
  edge?: number;
  /** Opacity multiplier. */
  opacity?: number;
  /** Seconds without a `follow` before the ribbon releases itself. */
  idle?: number;
  /** Minimum spacing between recorded points (world units). */
  spacing?: number;
}

const MAX_POINTS = 40;

const VERT = /* glsl */ `
attribute vec3 aTangent;
attribute float aSide;
attribute float aAge;
uniform float uWidth;
varying float vAge;
varying float vSide;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 t = (modelViewMatrix * vec4(aTangent, 0.0)).xyz;
  vec3 view = normalize(-mv.xyz);
  vec3 side = cross(t, view);
  float l = length(side);
  side = l > 1e-5 ? side / l : vec3(0.0, 1.0, 0.0);
  // Taper: full at the head, a point at the tail, with a slight swell just
  // behind the head the way a brush stroke loads.
  float taper = (1.0 - aAge) * (0.75 + 0.25 * smoothstep(0.0, 0.18, aAge));
  mv.xyz += side * aSide * uWidth * taper;
  vAge = aAge;
  vSide = aSide;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uCore;
uniform vec3 uMid;
uniform vec3 uEdge;
uniform float uOpacity;
varying float vAge;
varying float vSide;
void main() {
  float across = abs(vSide);
  // Three flat bands across the width, the core band narrowing to the tail.
  float coreW = 0.34 * (1.0 - vAge);
  vec3 col = across < coreW ? uCore : across < 0.7 ? uMid : uEdge;
  float a = uOpacity * (across < 0.7 ? 1.0 : 0.6);
  // Stepped fade along the length: holds, then drops in two steps.
  a *= vAge < 0.55 ? 1.0 : vAge < 0.8 ? 0.6 : 0.28;
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, a);
}
`;

class Ribbon {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos = new Float32Array(MAX_POINTS * 2 * 3);
  private readonly tan = new Float32Array(MAX_POINTS * 2 * 3);
  private readonly age = new Float32Array(MAX_POINTS * 2);
  private readonly mat: THREE.ShaderMaterial;
  /** Ring of recorded points: x, y, z, birth time. */
  private readonly pts: number[][] = [];
  life = 0.2;
  spacing = 0.04;
  idle = 0.08;
  lastFed = 0;
  released = false;

  constructor() {
    const side = new Float32Array(MAX_POINTS * 2);
    for (let i = 0; i < MAX_POINTS; i++) { side[i * 2] = -1; side[i * 2 + 1] = 1; }
    const index: number[] = [];
    for (let i = 0; i < MAX_POINTS - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      index.push(a, c, b, b, c, d);
    }
    this.geo.setIndex(index);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aTangent', new THREE.BufferAttribute(this.tan, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAge', new THREE.BufferAttribute(this.age, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uWidth: { value: 0.2 },
        uCore: { value: new THREE.Color() },
        uMid: { value: new THREE.Color() },
        uEdge: { value: new THREE.Color() },
        uOpacity: { value: 1 },
        uAdditive: { value: 1 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
  }

  configure(o: RibbonOptions, now: number): void {
    const p = paletteOf(o.element ?? 'fire');
    const u = this.mat.uniforms;
    u.uWidth.value = o.width ?? 0.2;
    (u.uCore.value as THREE.Color).setHex(o.core ?? p.core);
    (u.uMid.value as THREE.Color).setHex(o.mid ?? p.mid);
    (u.uEdge.value as THREE.Color).setHex(o.edge ?? p.glow);
    u.uOpacity.value = o.opacity ?? (p.additive ? 0.9 : 0.75);
    // Earth's dust smear composites normally; the others are light.
    const additive = p.additive || o.element === 'air' || o.element === 'water';
    u.uAdditive.value = additive ? 1 : 0;
    this.mat.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.life = o.life ?? 0.2;
    this.spacing = o.spacing ?? 0.04;
    this.idle = o.idle ?? 0.08;
    this.pts.length = 0;
    this.released = false;
    this.lastFed = now;
    this.mesh.visible = true;
  }

  feed(x: number, y: number, z: number, now: number): void {
    this.lastFed = now;
    const head = this.pts[0];
    if (head) {
      const d = Math.hypot(x - head[0], y - head[1], z - head[2]);
      // Move the live head with the limb; record a new point once it has
      // travelled far enough, so slow motion doesn't pile points up.
      if (d < this.spacing && this.pts.length > 1) {
        head[0] = x; head[1] = y; head[2] = z; head[3] = now;
        return;
      }
    }
    this.pts.unshift([x, y, z, now]);
    const cap = Math.max(8, Math.round(MAX_POINTS * Math.min(1, particleSettings.density)));
    if (this.pts.length > cap) this.pts.length = cap;
  }

  /** Rebuilds the strip; returns false when nothing is left to draw. */
  update(now: number): boolean {
    // Drop points that have fully aged out (keep one past the end for the tip).
    while (this.pts.length > 2 && now - this.pts[this.pts.length - 2][3] > this.life) this.pts.pop();
    const n = this.pts.length;
    const alive = n >= 2 && now - this.pts[n - 1][3] <= this.life * 1.05;
    if (!alive && (this.released || now - this.lastFed > this.idle)) {
      this.mesh.visible = false;
      return false;
    }
    this.mesh.visible = n >= 2;
    if (n < 2) return true;
    for (let i = 0; i < MAX_POINTS; i++) {
      const j = Math.min(i, n - 1);
      const p = this.pts[j];
      const prev = this.pts[Math.max(0, j - 1)];
      const next = this.pts[Math.min(n - 1, j + 1)];
      const tx = prev[0] - next[0], ty = prev[1] - next[1], tz = prev[2] - next[2];
      const k = i < n ? Math.min(1, (now - p[3]) / this.life) : 1;
      for (let s = 0; s < 2; s++) {
        const v = i * 2 + s;
        this.pos[v * 3] = p[0]; this.pos[v * 3 + 1] = p[1]; this.pos[v * 3 + 2] = p[2];
        this.tan[v * 3] = tx; this.tan[v * 3 + 1] = ty; this.tan[v * 3 + 2] = tz;
        this.age[v] = k;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aTangent.needsUpdate = true;
    this.geo.attributes.aAge.needsUpdate = true;
    return true;
  }
}

/** Every ribbon on screen, in one group, drawn from a pool. */
export class RibbonTrails {
  readonly group = new THREE.Group();
  private readonly live = new Map<string, Ribbon>();
  private readonly fading: Ribbon[] = [];
  private readonly free: Ribbon[] = [];
  private now = 0;
  private auto = 0;

  constructor() {
    this.group.name = 'ribbons';
  }

  /** Feeds the ribbon named `key` its next head position, starting it if needed. */
  follow(key: string, x: number, y: number, z: number, options: RibbonOptions = {}): void {
    let r = this.live.get(key);
    if (!r) {
      r = this.free.pop() ?? this.make();
      r.configure(options, this.now);
      this.live.set(key, r);
    }
    r.feed(x, y, z, this.now);
  }

  /** Lets the ribbon's tail fade out; the key is free for a new ribbon at once. */
  release(key: string): void {
    const r = this.live.get(key);
    if (!r) return;
    r.released = true;
    this.live.delete(key);
    this.fading.push(r);
  }

  /** A unique key for a one-off follower (e.g. a projectile). */
  key(prefix = 'rb'): string {
    return `${prefix}-${++this.auto}`;
  }

  has(key: string): boolean {
    return this.live.has(key);
  }

  update(dt: number): void {
    this.now += dt;
    for (const [key, r] of this.live) {
      if (this.now - r.lastFed > r.idle) {
        r.released = true;
        this.live.delete(key);
        this.fading.push(r);
        continue;
      }
      r.update(this.now);
    }
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const r = this.fading[i];
      if (!r.update(this.now)) {
        this.fading.splice(i, 1);
        this.free.push(r);
      }
    }
  }

  private make(): Ribbon {
    const r = new Ribbon();
    this.group.add(r.mesh);
    return r;
  }
}
