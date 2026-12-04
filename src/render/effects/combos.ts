/**
 * TEAM-COMBO VISUALS: the setup, the call and the payoff, drawn on the bodies.
 *
 *   mark       the state a setup leaves on a foe, held on them until it ends:
 *              ice encasing a frozen fighter (it shatters when the lock goes),
 *              stone cuffs on a pinned one, an updraft under an airborne one,
 *              embers off the scorched, drips off the drenched
 *   comboCall  the ping: a lock-on reticle over the target for the window
 *   combo      the cash-in: the reaction's own blast (steam explosion, ice
 *              shatter, sky strike...) and a big call-out banner
 *
 * The events come from the sim's combo system (data/combos.ts). This file reads
 * them by shape and never imports their types, so it compiles whether or not
 * that system is in the build; with no such events it simply never fires.
 */
import * as THREE from 'three';
import type { WorldState } from '@/sim/types';
import { paletteOf } from '../materials';
import { BLEND, RAMP, SPRITE } from '../particles';
import { celPuffs, crossFlash, speedBurst, starBurst } from './cel';
import { decal } from './decals';
import { debris, dust, flames, flashLight, glints, mist, scaled, shockRing, smoke, sparks, spray, windStreaks } from './emitters';
import { fireball } from './fire';
import { sharedGeo } from './pool';
import { setOpacity, type EffectContext } from './types';

type MarkKind = 'frozen' | 'pinned' | 'airborne' | 'scorched' | 'drenched';

/** The combo events, by shape (see sim/types SimEvent). */
export type ComboEvent =
  | { type: 'mark'; fighter: number; kind: MarkKind; by: number; until: number; lock: boolean; ended?: boolean }
  | { type: 'comboCall'; fighter: number; target: number; kind: MarkKind; until: number }
  | { type: 'combo'; reaction: string; attacker: number; target: number; mult: number; pos: { x: number; z: number } };

const COMBO_TYPES = new Set(['mark', 'comboCall', 'combo']);
/** True for a combo event, whatever the build's SimEvent union says. */
export const isComboEvent = (e: { type: string }): e is ComboEvent => COMBO_TYPES.has(e.type);

const FIRE = paletteOf('fire');
const WATER = paletteOf('water');
const ICE = 0xcbeaf7;
const FROST = 0xeaf8ff;
const ROCK = 0x7a5a3a;
const TAU = Math.PI * 2;
const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const TICK = 1 / 60;

/** Call-out text and colours per reaction. */
const REACTIONS: Record<string, { name: string; fill: string; ink: string }> = {
  steamBurst: { name: 'STEAM BURST!', fill: '#f4fbff', ink: '#ff6a3d' },
  shatter: { name: 'SHATTER!', fill: '#d8f3ff', ink: '#2f6f9f' },
  skyStrike: { name: 'SKY STRIKE!', fill: '#fff6d8', ink: '#c27a12' },
  wildfire: { name: 'WILDFIRE!', fill: '#ffd25a', ink: '#b3260d' },
  scald: { name: 'SCALD!', fill: '#ffe2c8', ink: '#c2421a' },
  undertow: { name: 'UNDERTOW!', fill: '#bfe9ff', ink: '#0d4f86' },
  crush: { name: 'CRUSH!', fill: '#e6d3a8', ink: '#4a3218' },
  combo: { name: 'COMBO!', fill: '#ffffff', ink: '#3a2a5a' },
};

const iceMaterial = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({
  color: ICE, emissive: 0x1d4a66, emissiveIntensity: 0.55, roughness: 0.08, metalness: 0.05,
  transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide,
});

/** A text banner drawn into a canvas, on a camera-facing sprite. */
const banner = (text: string, fill: string, ink: string, scale = 1): THREE.Sprite => {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.font = 'italic 900 150px "Arial Black", Impact, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 34; g.strokeStyle = '#120a1c'; g.strokeText(text, 512, 132);
  g.lineWidth = 16; g.strokeStyle = ink; g.strokeText(text, 512, 132);
  g.fillStyle = fill; g.fillText(text, 512, 132);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 999;
  sprite.scale.set(4 * scale, 1 * scale, 1);
  // The texture is ours alone: freed when the banner fades (see float()).
  sprite.userData.texture = tex;
  return sprite;
};

interface Held {
  fighter: number;
  kind: MarkKind;
  until: number;
  object?: THREE.Object3D;
  /** Seconds alive, for the grow-in. */
  age: number;
}

export class ComboVisuals {
  private readonly marks = new Map<string, Held>();
  private readonly calls = new Map<number, { object: THREE.Object3D; until: number; age: number }>();

  constructor(private readonly ctx: EffectContext) {}

  consume(world: WorldState, e: ComboEvent): void {
    switch (e.type) {
      case 'mark': {
        const key = `${e.fighter}-${e.kind}`;
        if (e.ended) { this.end(world, key, true); break; }
        this.end(world, key, false);
        this.marks.set(key, { fighter: e.fighter, kind: e.kind, until: e.until, age: 0, object: this.build(e.kind) });
        const f = this.fighter(world, e.fighter);
        if (f) this.onSet(e.kind, f.pos.x, f.y, f.pos.z);
        break;
      }
      case 'comboCall': {
        this.calls.get(e.target)?.object.removeFromParent();
        const ring = this.reticle();
        this.ctx.group.add(ring);
        this.calls.set(e.target, { object: ring, until: e.until, age: 0 });
        const f = this.fighter(world, e.target);
        if (f) {
          const s = banner('LOCKED!', '#ffffff', '#e0402a', 0.4);
          this.float(s, f.pos.x, f.y + 2.85, f.pos.z, 0.9, 0.3);
        }
        break;
      }
      case 'combo':
        this.reaction(world, e);
        break;
    }
  }

  update(world: WorldState, dt: number): void {
    for (const [key, h] of this.marks) {
      const f = this.fighter(world, h.fighter);
      if (!f || world.tick >= h.until || f.state === 'down') { this.end(world, key, !!f && f.state !== 'down'); continue; }
      h.age += dt;
      const o = h.object;
      if (o) {
        o.position.set(f.pos.x, f.y, f.pos.z);
        const grow = Math.min(1, h.age / 0.12);
        o.scale.setScalar(0.6 + 0.4 * grow);
        if (h.kind === 'pinned') o.children.forEach((c, i) => { c.rotation.y += dt * (i % 2 ? -0.6 : 0.6); });
        // Last half second: the lock visibly weakens.
        const left = (h.until - world.tick) * TICK;
        if (left < 0.5) setOpacity(o, 0.4 + 0.6 * Math.abs(Math.sin(left * 18)));
      }
      this.ambient(h.kind, f.pos.x, f.y, f.pos.z, dt);
    }
    for (const [id, c] of this.calls) {
      const f = this.fighter(world, id);
      if (!f || world.tick >= c.until) { c.object.removeFromParent(); this.dispose(c.object); this.calls.delete(id); continue; }
      c.age += dt;
      c.object.position.set(f.pos.x, f.y + 2.55, f.pos.z);
      c.object.rotation.y += dt * 2.4;
      c.object.scale.setScalar(1 + Math.sin(c.age * 12) * 0.08 + Math.max(0, 0.6 - c.age * 3));
    }
  }

  /* ------------------------------------------------------------ marks -- */

  private build(kind: MarkKind): THREE.Object3D | undefined {
    const group = new THREE.Group();
    if (kind === 'frozen') {
      // A faceted block of ice around the body: a few overlapping crystals.
      const mat = iceMaterial();
      const geo = sharedGeo('combo-ice', () => new THREE.IcosahedronGeometry(1, 0));
      const parts: [number, number, number, number, number, number][] = [
        [0, 0.95, 0, 0.62, 1.15, 0.55], [0.18, 0.55, 0.1, 0.5, 0.7, 0.48], [-0.16, 1.45, -0.08, 0.48, 0.65, 0.44], [0.05, 0.25, -0.12, 0.6, 0.35, 0.55],
      ];
      for (const [x, y, z, sx, sy, sz] of parts) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z); m.scale.set(sx, sy, sz);
        m.rotation.set(Math.random() * TAU, Math.random() * TAU, 0);
        group.add(m);
      }
      // Spikes of frost out of the floor round the feet.
      const cone = sharedGeo('combo-ice-spike', () => new THREE.ConeGeometry(0.09, 0.6, 5));
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU + rand(-0.2, 0.2);
        const m = new THREE.Mesh(cone, mat);
        m.position.set(Math.cos(a) * 0.55, 0.2, Math.sin(a) * 0.55);
        m.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
        m.scale.setScalar(rand(0.7, 1.3));
        group.add(m);
      }
    } else if (kind === 'pinned') {
      // Stone cuffs clamped round both ankles, and a raised lip of deck.
      const mat = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.95, flatShading: true });
      const geo = sharedGeo('combo-cuff', () => new THREE.TorusGeometry(0.2, 0.11, 5, 8));
      for (const sx of [-0.16, 0.16]) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(sx, 0.2, 0);
        m.rotation.x = Math.PI / 2;
        group.add(m);
      }
      // Jagged slabs heaved up round the shins.
      const slab = sharedGeo('combo-slab', () => new THREE.BoxGeometry(0.22, 0.55, 0.12));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.3;
        const m = new THREE.Mesh(slab, mat);
        m.position.set(Math.cos(a) * 0.42, 0.18, Math.sin(a) * 0.42);
        m.rotation.set(Math.sin(a) * -0.35, -a, Math.cos(a) * 0.35);
        m.scale.y = rand(0.7, 1.2);
        group.add(m);
      }
    } else {
      return undefined; // particles only, drawn in ambient()
    }
    this.ctx.group.add(group);
    return group;
  }

  /** The moment a mark goes on. */
  private onSet(kind: MarkKind, x: number, y: number, z: number): void {
    const ps = this.ctx.particles;
    const g = this.ctx.groundAt?.(x, z) ?? y;
    switch (kind) {
      case 'frozen':
        crossFlash(ps, x, y + 1.1, z, 0.9, 0xffffff, FROST, 0.12);
        glints(ps, x, y + 1, z, 18, 4, FROST);
        mist(ps, x, y + 0.3, z, 10, 0.7, FROST, 0.5, 0.8, 1.2);
        decal(this.ctx, 'splash', x, z, 1.1, { color: FROST, life: 2.5, y: g + 0.03 });
        break;
      case 'pinned':
        debris(ps, x, g + 0.1, z, 14, 4, ROCK, { size: 0.09 });
        dust(ps, x, g, z, 6, 0.5, { size: 0.6, speed: 1.4, rise: 0.3, life: 1, alpha: 0.55 });
        decal(this.ctx, 'crack', x, z, 0.9, { life: 2.5, y: g + 0.03 });
        break;
      case 'airborne':
        windStreaks(ps, x, g + 0.3, z, new THREE.Vector3(0, 1, 0), 14, 8, 0.4, 0.2, 0.4, 0.5);
        break;
      case 'scorched':
        flames(ps, x, y + 1, z, 10, 0.3, { speed: 1, rise: 1.6, size: 0.45, life: 0.45 });
        break;
      case 'drenched':
        spray(ps, x, y + 1.6, z, 16, 2.5, WATER.spark, { size: 0.08 });
        break;
    }
  }

  /** While a mark holds: what the fighter keeps shedding. */
  private ambient(kind: MarkKind, x: number, y: number, z: number, dt: number): void {
    const ps = this.ctx.particles;
    const chance = (rate: number) => Math.random() < dt * rate;
    switch (kind) {
      case 'frozen':
        if (chance(6)) mist(ps, x, y + 0.2, z, 1, 0.5, FROST, 0.2, 0.6, 1);
        if (chance(4)) glints(ps, x + rand(-0.4, 0.4), y + rand(0.3, 1.8), z + rand(-0.4, 0.4), 1, 0.5, FROST);
        break;
      case 'pinned':
        if (chance(5)) dust(ps, x, y, z, 1, 0.4, { size: 0.35, speed: 0.3, rise: 0.15, life: 0.7, alpha: 0.4 });
        break;
      case 'airborne':
        if (chance(30)) {
          const a = Math.random() * TAU, r = rand(0.3, 0.6);
          ps.emit({ x: x + Math.cos(a) * r, y: y - 0.1, z: z + Math.sin(a) * r, vy: 3, life: 0.3, size: 0.05, endSize: 0.03, stretch: 1.2,
            swirl: 10, swirlX: x, swirlZ: z, sprite: SPRITE.SPEEDLINE, ramp: RAMP.SOFT, color: 0xffffff, alpha: 0.8, blend: BLEND.ADD });
        }
        break;
      case 'scorched':
        if (chance(60)) ps.emit({ x: x + rand(-0.25, 0.25), y: y + rand(0.4, 1.6), z: z + rand(-0.25, 0.25), vy: rand(0.6, 1.4), life: rand(0.3, 0.5), size: rand(0.1, 0.2), endSize: 0.03,
          rotation: Math.random() * TAU, sprite: Math.floor(Math.random() * 8), ramp: RAMP.FIRE, blend: BLEND.FIRE });
        if (chance(10)) smoke(ps, x, y + 1.5, z, 1, 0.2, { size: 0.4, rise: 0.8, speed: 0.1, life: 1, alpha: 0.4 });
        break;
      case 'drenched':
        if (chance(16)) ps.emit({ x: x + rand(-0.3, 0.3), y: y + rand(0.5, 1.7), z: z + rand(-0.3, 0.3), vy: -0.5, life: 0.6, size: 0.06, endSize: 0.04, gravity: 9, floor: y + 0.02,
          sprite: SPRITE.DROP2, ramp: RAMP.SOLID, color: WATER.mid, blend: BLEND.ALPHA });
        break;
    }
  }

  /** Takes a mark off; `burst` plays its break (ice shatters, stone crumbles). */
  private end(world: WorldState, key: string, burst: boolean): void {
    const h = this.marks.get(key);
    if (!h) return;
    this.marks.delete(key);
    if (h.object) { h.object.removeFromParent(); this.dispose(h.object); }
    if (!burst) return;
    const f = this.fighter(world, h.fighter);
    if (!f) return;
    if (h.kind === 'frozen') this.shardShatter(f.pos.x, f.y + 1, f.pos.z, 0.8);
    else if (h.kind === 'pinned') debris(this.ctx.particles, f.pos.x, f.y + 0.2, f.pos.z, 12, 4, ROCK, { size: 0.1 });
  }

  /* --------------------------------------------------------- payoffs -- */

  private reaction(world: WorldState, e: Extract<ComboEvent, { type: 'combo' }>): void {
    const t = this.fighter(world, e.target);
    const x = e.pos.x, z = e.pos.z, y = (t?.y ?? 0) + 1.1;
    const g = this.ctx.groundAt?.(x, z) ?? 0;
    const ps = this.ctx.particles;
    const power = Math.min(1.6, Math.max(0.8, e.mult));
    switch (e.reaction) {
      case 'steamBurst': {
        // Ice meets fire: a white explosion of steam, rolling out low and up.
        flashLight(this.ctx, x, y, z, 0xffffff, 140, 0.4, 12);
        crossFlash(ps, x, y, z, 2.2, 0xffffff, 0xffd8b0, 0.16);
        celPuffs(ps, x, y, z, Math.round(18 * power), 0.6, 0xf4fbff, { size: 1.3 * power, speed: 5, life: 1.2, rise: 1.2 });
        mist(ps, x, y, z, Math.round(26 * power), 1.4, 0xf4fbff, 2.2, 1.6, 2.2);
        mist(ps, x, g + 0.2, z, 16, 2.2, 0xe4f8ff, 3, 1.2, 1.6);
        this.groundRing(x, g, z, 3 * power, 0xffffff, 0.5);
        this.shardShatter(x, y, z, 1);
        sparks(ps, x, y, z, 20, 8, 0.6, FIRE.spark);
        break;
      }
      case 'shatter':
        this.shardShatter(x, y, z, 1.4 * power);
        debris(ps, x, y, z, 16, 8, ROCK, { size: 0.12 });
        shockRing(ps, x, y, z, 2, 0.35, FROST, 0.6);
        break;
      case 'skyStrike': {
        // Spiked down out of the air: speed lines driving to the deck, a crater ring.
        speedBurst(ps, x, y + 1.5, z, 18, 16, 0xffffff, { dir: new THREE.Vector3(0, -1, 0), spread: 0.25, size: 0.08, life: 0.25 });
        crossFlash(ps, x, g + 0.4, z, 1.6, 0xffffff, 0xffe08a, 0.12);
        this.groundRing(x, g, z, 2.6 * power, 0xffffff);
        dust(ps, x, g, z, 16, 1.2, { size: 1, speed: 3.2, rise: 0.4, life: 1.3, alpha: 0.6 });
        decal(this.ctx, 'crack', x, z, 1.6, { life: 2.5, y: g + 0.03 });
        break;
      }
      case 'wildfire':
        fireball(this.ctx, x, y, z, 0.8, power);
        flames(ps, x, g + 0.2, z, 40, 0.4, { speed: 6, rise: 0.6, size: 0.8, life: 0.6, flat: true });
        this.groundRing(x, g, z, 3.5, FIRE.mid, 0.5);
        decal(this.ctx, 'scorch', x, z, 2.2, { life: 3, y: g + 0.03 });
        break;
      case 'scald':
        fireball(this.ctx, x, y, z, 0.5, 0.7);
        mist(ps, x, y, z, 18, 0.8, 0xf4fbff, 1.6, 1.2, 1.6);
        starBurst(ps, x, y, z, 8, 6, FIRE.spark, 0.2, 0.45);
        break;
      case 'undertow':
        for (let i = 0; i < scaled(50); i++) {
          const a = Math.random() * TAU, r = rand(0.5, 2);
          ps.emit({ x: x + Math.cos(a) * r, y: g + rand(0.1, 0.8), z: z + Math.sin(a) * r, life: 0.9, size: rand(0.08, 0.14), endSize: 0.03,
            swirl: -8, swirlX: x, swirlZ: z, swirlPull: -2, sprite: SPRITE.DROP2, ramp: RAMP.SOLID, color: i % 2 ? WATER.mid : WATER.spark, blend: BLEND.ALPHA });
        }
        spray(ps, x, y, z, 24, 6, WATER.spark, { size: 0.12 });
        decal(this.ctx, 'swirl', x, z, 1.8, { color: WATER.mid, life: 2, y: g + 0.03 });
        break;
      case 'crush':
        crossFlash(ps, x, y, z, 1.6, 0xfff0d8, 0xc9a35a, 0.14);
        debris(ps, x, g + 0.3, z, 30, 7, ROCK, { size: 0.15 });
        dust(ps, x, g, z, 18, 1, { size: 1.1, speed: 3, rise: 0.5, life: 1.4, alpha: 0.65 });
        this.groundRing(x, g, z, 2.4 * power, 0xcbb592);
        decal(this.ctx, 'crack', x, z, 1.8, { life: 3, y: g + 0.03 });
        break;
      default:
        crossFlash(ps, x, y, z, 1.4, 0xffffff, 0xffe08a, 0.18);
        starBurst(ps, x, y, z, 16, 7, 0xffe08a, 0.28, 0.7);
        speedBurst(ps, x, y, z, 14, 10, 0xffffff, { size: 0.07, life: 0.3 });
        this.groundRing(x, g, z, 2, 0xffe08a);
        break;
    }
    const r = REACTIONS[e.reaction] ?? REACTIONS.combo;
    const text = e.mult > 1.01 ? `${r.name}  ×${e.mult.toFixed(1)}` : r.name;
    this.float(banner(text, r.fill, r.ink, 0.55), x, y + 1.35, z, 1.3, 0.5);
  }

  /** A flat shockwave racing out along the deck (a sprite ring reads as a wall from low angles). */
  private groundRing(x: number, y: number, z: number, radius: number, color: number, life = 0.45): void {
    const ring = new THREE.Mesh(sharedGeo('combo-ground-ring', () => new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2)),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.set(x, y + 0.06, z);
    this.ctx.push(ring, life, (o, _dt, k) => { o.scale.setScalar(0.3 + radius * (1 - (1 - k) ** 2.4)); setOpacity(o, (1 - k) * 0.7); });
  }

  /** Shards of ice blown out of a point, with frost and glints. */
  private shardShatter(x: number, y: number, z: number, size: number): void {
    const ps = this.ctx.particles;
    crossFlash(ps, x, y, z, 1 * size, 0xffffff, FROST, 0.12);
    glints(ps, x, y, z, Math.round(24 * size), 6 * size, FROST);
    mist(ps, x, y, z, Math.round(8 * size), 0.6 * size, FROST, 0.6, 0.8 * size, 1.1);
    // Real tumbling shards: one group, one material.
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const mat = iceMaterial();
    mat.opacity = 0.85;
    const geo = sharedGeo('combo-shard', () => new THREE.TetrahedronGeometry(1, 0));
    const parts: { m: THREE.Mesh; v: THREE.Vector3; s: THREE.Vector3 }[] = [];
    const n = Math.round(10 * size);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.scale.set(rand(0.06, 0.16), rand(0.12, 0.3), rand(0.06, 0.14)).multiplyScalar(size);
      const a = Math.random() * TAU;
      parts.push({ m, v: new THREE.Vector3(Math.cos(a) * rand(2, 5), rand(1.5, 5), Math.sin(a) * rand(2, 5)).multiplyScalar(size), s: new THREE.Vector3(rand(-12, 12), rand(-12, 12), 0) });
      group.add(m);
    }
    this.ctx.push(group, 0.9, (_o, dt, k) => {
      for (const p of parts) {
        p.v.y -= 14 * dt;
        p.m.position.addScaledVector(p.v, dt);
        p.m.rotation.x += p.s.x * dt; p.m.rotation.y += p.s.y * dt;
      }
      mat.opacity = 0.85 * (1 - k * k);
    });
  }

  private reticle(): THREE.Object3D {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xff4a2a, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(sharedGeo('combo-reticle', () => new THREE.RingGeometry(0.44, 0.54, 40)), mat);
    ring.rotation.x = -Math.PI / 2;
    group.add(ring);
    const tick = sharedGeo('combo-tick', () => new THREE.PlaneGeometry(0.08, 0.22));
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(tick, mat);
      const a = (i / 4) * TAU;
      m.position.set(Math.cos(a) * 0.52, 0, Math.sin(a) * 0.52);
      m.rotation.set(-Math.PI / 2, 0, -a + Math.PI / 2);
      group.add(m);
    }
    group.renderOrder = 998;
    return group;
  }

  /** A sprite that pops in, rises a little and fades. */
  private float(sprite: THREE.Sprite, x: number, y: number, z: number, life: number, rise: number): void {
    sprite.position.set(x, y, z);
    const base = sprite.scale.clone();
    this.ctx.push(sprite, life, (o, _dt, k) => {
      const pop = k < 0.12 ? 1.35 - (k / 0.12) * 0.35 : 1;
      o.scale.set(base.x * pop, base.y * pop, 1);
      o.position.y = y + rise * k * k;
      (sprite.material as THREE.SpriteMaterial).opacity = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      if (k > 0.98) (sprite.userData.texture as THREE.Texture | undefined)?.dispose();
    });
  }

  private dispose(root: THREE.Object3D): void {
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
    });
  }

  private fighter(world: WorldState, id: number) {
    return world.fighters.find((f) => f.id === id);
  }
}
