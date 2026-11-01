/**
 * The Final Round set piece. When a match goes to a 2–2 decider, the centre
 * circle of the deck breaks loose and grinds up DUEL_RING.lift metres as a stone
 * platform, with rune-cut sides, a team-coloured edge line, dust as it breaks
 * the surface, then a shockwave, four light pillars and spiralling embers once
 * it locks. Everything outside the circle dims. It pulses on every hit and
 * sinks back down when the match is over.
 *
 * There is no wall: the platform's edge is a sheer drop. The sim rings out
 * whoever goes past DUEL_RING.radius (see offRing in sim/zones), and the view
 * lifts the fighters and effects by `lift` so they stand on top of it.
 */
import * as THREE from 'three';
import { ARENA, DUEL_RING } from '@/data/arena';
import { energy } from '../energy';
import { getSparkTexture, toon } from '../materials';

const R = DUEL_RING.radius;
const LIFT = DUEL_RING.lift;
/** How far below the deck the stone reaches, so its side never shows a gap. */
const FOOT = 0.6;
const RISE_START = 0.25;
const RISE_TIME = 1.7;
const SINK_TIME = 1.4;
const EMBERS = 180;
const DUST = 140;

const easeOutBack = (x: number): number => { const k = 1.4; return 1 + (k + 1) * (x - 1) ** 3 + k * (x - 1) ** 2; };
const easeInCubic = (x: number): number => x * x * x;

export class DuelRing {
  readonly group = new THREE.Group();
  private readonly riser = new THREE.Group();
  private readonly dim: THREE.Mesh;
  private readonly dimMat: THREE.MeshBasicMaterial;
  private readonly runeMats: THREE.MeshBasicMaterial[] = [];
  private readonly teamMats: THREE.MeshBasicMaterial[] = [];
  private readonly crown: THREE.Group;
  private readonly pillars: THREE.Mesh[] = [];
  private readonly pillarMats: THREE.MeshBasicMaterial[] = [];
  private readonly shock: THREE.Mesh;
  private readonly shockMat: THREE.MeshBasicMaterial;
  private readonly embers: THREE.Points;
  private readonly emberMat: THREE.PointsMaterial;
  private readonly ember: { a: number; r: number; y: number; v: number; w: number }[] = [];
  private readonly dust: THREE.Points;
  private readonly dustMat: THREE.PointsMaterial;
  private readonly dustVel: THREE.Vector3[] = [];
  private t = 0;
  private locked = false;
  private glow = 0;
  private sinkAt = -1;
  private done = false;
  private height = 0;

  constructor(home: string, away: string, private readonly onLock: () => void) {
    const cHome = new THREE.Color(home);
    const cAway = new THREE.Color(away);
    const gold = new THREE.Color('#ffc94a');

    // Dim everything on the deck outside the circle: a rectangle with a round hole.
    const W = ARENA.halfWidth; const L = ARENA.halfLength;
    const shape = new THREE.Shape();
    shape.moveTo(-W, -L); shape.lineTo(W, -L); shape.lineTo(W, L); shape.lineTo(-W, L); shape.closePath();
    const hole = new THREE.Path(); hole.absarc(0, 0, R, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const dimGeo = new THREE.ShapeGeometry(shape, 64); dimGeo.rotateX(-Math.PI / 2);
    this.dimMat = new THREE.MeshBasicMaterial({ color: 0x02040a, transparent: true, opacity: 0, depthWrite: false });
    this.dim = new THREE.Mesh(dimGeo, this.dimMat);
    this.dim.position.y = 0.045;
    this.dim.renderOrder = 2;
    this.group.add(this.dim);

    // The platform: a stone drum whose top is the riser's origin. Pale worn
    // stone on top, darker cut stone down the sides.
    const drum = new THREE.CylinderGeometry(R, R + 0.12, LIFT + FOOT, 120, 1);
    drum.translate(0, -(LIFT + FOOT) / 2, 0);
    const platform = new THREE.Mesh(drum, [toon(0x5d574e), toon(0x8d8576), toon(0x3d3a35)]);
    platform.castShadow = true; platform.receiveShadow = true;
    this.riser.add(platform);

    // Concentric inlays on the top, so it reads as a fighting surface.
    const inlay = toon(0x6f685d);
    for (const r of [R * 0.35, R * 0.7]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.08, r + 0.08, 96), inlay);
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.012;
      this.riser.add(ring);
    }

    // A glowing line along the drop, split home / away down the centre line.
    for (const side of [-1, 1] as const) {
      const mat = energy((side < 0 ? cHome : cAway).getHex(), 0.9);
      this.teamMats.push(mat);
      const edge = new THREE.Mesh(new THREE.RingGeometry(R - 0.32, R - 0.08, 80, 1, side < 0 ? 0 : Math.PI, Math.PI), mat);
      edge.rotation.x = -Math.PI / 2;
      edge.position.y = 0.02;
      this.riser.add(edge);
    }

    // Runes cut into the drum's face, lighting up in turn once it locks.
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const runeMat = energy(gold.getHex(), 0);
      this.runeMats.push(runeMat);
      const rune = new THREE.Mesh(new THREE.PlaneGeometry(k % 2 ? 0.5 : 0.9, 0.5), runeMat);
      rune.position.set(Math.cos(a) * (R + 0.08), -LIFT * 0.5, Math.sin(a) * (R + 0.08));
      rune.rotation.y = Math.PI / 2 - a;
      this.riser.add(rune);
    }

    // A slowly turning crown of rune marks floating high over the drop.
    this.crown = new THREE.Group();
    const crownMat = energy(gold.getHex(), 0);
    this.runeMats.push(crownMat);
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      const mark = new THREE.Mesh(new THREE.PlaneGeometry(k % 3 === 0 ? 0.9 : 0.45, 0.16), crownMat);
      mark.position.set(Math.cos(a) * (R + 0.4), 0, Math.sin(a) * (R + 0.4));
      mark.rotation.y = -a + Math.PI / 2;
      this.crown.add(mark);
    }
    this.crown.position.y = 3.4;
    this.riser.add(this.crown);

    this.riser.position.y = -0.05;
    this.group.add(this.riser);

    // Light pillars on the four diagonals, shooting up when the ring locks.
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k / 4) * Math.PI * 2;
      for (const [rad, op] of [[0.3, 0.7], [0.8, 0.22]] as const) {
        const geo = new THREE.CylinderGeometry(rad, rad * 1.25, 34, 20, 1, true);
        geo.translate(0, 17, 0);
        const mat = energy((k % 2 ? cAway : cHome).clone().lerp(gold, 0.45).getHex(), 0);
        mat.userData.peak = op;
        const p = new THREE.Mesh(geo, mat);
        p.position.set(Math.cos(a) * (R + 0.2), 0.1, Math.sin(a) * (R + 0.2));
        p.scale.y = 0.001;
        this.pillars.push(p); this.pillarMats.push(mat);
        this.group.add(p);
      }
    }

    // The lock shockwave.
    const shockGeo = new THREE.RingGeometry(0.92, 1, 96); shockGeo.rotateX(-Math.PI / 2);
    this.shockMat = energy(0xfff1c2, 0);
    this.shock = new THREE.Mesh(shockGeo, this.shockMat);
    this.shock.position.y = 0.12;
    this.shock.visible = false;
    this.group.add(this.shock);

    // Embers spiralling up around the ring, in both teams' colours and gold.
    const ePos = new Float32Array(EMBERS * 3); const eCol = new Float32Array(EMBERS * 3);
    for (let i = 0; i < EMBERS; i++) {
      this.ember.push(this.spawnEmber(true));
      const c = i % 3 === 0 ? gold : i % 3 === 1 ? cHome : cAway;
      eCol.set([c.r, c.g, c.b], i * 3);
    }
    const eGeo = new THREE.BufferGeometry();
    eGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
    eGeo.setAttribute('color', new THREE.BufferAttribute(eCol, 3));
    this.emberMat = new THREE.PointsMaterial({ size: 0.32, map: getSparkTexture(), vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.embers = new THREE.Points(eGeo, this.emberMat);
    this.embers.frustumCulled = false;
    this.group.add(this.embers);

    // Dust kicked up where the platform breaks the deck.
    const dPos = new Float32Array(DUST * 3);
    for (let i = 0; i < DUST; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = R + (Math.random() - 0.5) * 1.2;
      dPos.set([Math.cos(a) * r, 0.1, Math.sin(a) * r], i * 3);
      const out = 1.2 + Math.random() * 2.4;
      this.dustVel.push(new THREE.Vector3(Math.cos(a) * out * (Math.random() < 0.3 ? -1 : 1), 2 + Math.random() * 4, Math.sin(a) * out));
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    this.dustMat = new THREE.PointsMaterial({ size: 0.9, map: getSparkTexture(), color: 0xb7a58a, transparent: true, opacity: 0, depthWrite: false });
    this.dust = new THREE.Points(dGeo, this.dustMat);
    this.dust.frustumCulled = false;
    this.group.add(this.dust);
  }

  /** Height of the platform top above the deck right now: what to lift the fighters by. */
  get lift(): number { return this.done ? 0 : this.height; }

  /** True once it has sunk back down and can be removed. */
  get gone(): boolean { return this.done; }

  /** A hit landed: the light flares for a moment. */
  pulse(strength = 1): void { this.glow = Math.min(1.6, this.glow + 0.45 * strength); }

  /** The match is over: lower the ring back into the deck. */
  sink(): void { if (this.sinkAt < 0) this.sinkAt = this.t; }

  update(dt: number): void {
    if (this.done) return;
    this.t += dt;
    const t = this.t;
    this.glow *= Math.exp(-4 * dt);
    const sinking = this.sinkAt >= 0;
    const s = sinking ? Math.min(1, (t - this.sinkAt) / SINK_TIME) : 0;
    const fade = 1 - s;

    // Rise, with a little overshoot that settles as the stone locks.
    const u = Math.min(1, Math.max(0, (t - RISE_START) / RISE_TIME));
    const up = sinking ? 1 - easeInCubic(s) : easeOutBack(u);
    const tremor = u > 0 && u < 1 ? (Math.random() - 0.5) * 0.06 : 0;
    this.height = Math.max(0, LIFT * up);
    // Just under the deck while flat, so the two surfaces never fight.
    this.riser.position.y = this.height > 0 ? this.height + tremor : -0.05;
    this.riser.position.x = tremor * 0.6;
    this.dimMat.opacity = Math.min(0.42, t * 0.6) * fade;

    if (!this.locked && u >= 1) {
      this.locked = true;
      this.shock.visible = true;
      this.onLock();
    }
    const since = this.locked ? t - (RISE_START + RISE_TIME) : -1;

    // Runes light up one after another once the ring is locked.
    this.runeMats.forEach((m, i) => {
      const on = since < 0 ? 0 : Math.min(1, Math.max(0, (since - i * 0.08) / 0.25));
      m.opacity = on * (0.75 + 0.25 * Math.sin(t * 3 + i) + this.glow * 0.5) * fade;
    });
    this.teamMats.forEach((m) => { m.opacity = Math.min(1, (0.35 + 0.55 * u + this.glow * 0.4)) * fade; });
    this.crown.rotation.y += dt * (0.12 + this.glow * 0.5);
    this.crown.position.y = 3.4 + Math.sin(t * 1.3) * 0.12;

    // Pillars: shoot up on lock, then settle to a shimmer.
    this.pillars.forEach((p, i) => {
      const m = this.pillarMats[i];
      const shoot = since < 0 ? 0 : Math.min(1, since / 0.45);
      p.scale.y = Math.max(0.001, (sinking ? 1 - s : 1) * (1 - (1 - shoot) ** 3));
      const flash = since < 0 ? 0 : Math.max(0, 1 - since / 0.9);
      const peak = m.userData.peak as number;
      m.opacity = shoot * (peak * (0.16 + flash * 0.84) + 0.03 * Math.sin(t * 6 + i) + this.glow * peak * 0.4) * fade;
    });

    // Shockwave sweeping out from the edge.
    if (this.shock.visible) {
      const k = Math.min(1, since / 0.85);
      const sc = R * (1 + k * 1.3);
      this.shock.scale.set(sc, 1, sc);
      this.shockMat.opacity = (1 - k) ** 2;
      if (k >= 1) this.shock.visible = false;
    }

    // Dust: one burst while the stone breaks through.
    const dp = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    const dustOn = u > 0 && t < RISE_START + RISE_TIME + 1.2 && !sinking;
    this.dustMat.opacity = dustOn ? Math.min(0.55, (t - RISE_START) * 2) * Math.max(0, 1 - (t - RISE_START - RISE_TIME) / 1.2) : 0;
    if (dustOn) {
      for (let i = 0; i < DUST; i++) {
        const v = this.dustVel[i];
        v.y -= 6 * dt;
        dp.setXYZ(i, dp.getX(i) + v.x * dt, Math.max(0.1, dp.getY(i) + v.y * dt), dp.getZ(i) + v.z * dt);
      }
      dp.needsUpdate = true;
    }

    // Embers.
    const ep = this.embers.geometry.getAttribute('position') as THREE.BufferAttribute;
    this.emberMat.opacity = (since < 0 ? Math.max(0, u - 0.6) : Math.min(1, 0.4 + since)) * fade * (0.85 + this.glow * 0.2);
    for (let i = 0; i < EMBERS; i++) {
      const e = this.ember[i];
      e.y += e.v * dt * (1 + this.glow);
      e.a += e.w * dt;
      if (e.y > 9) Object.assign(e, this.spawnEmber(false));
      ep.setXYZ(i, Math.cos(e.a) * e.r, e.y, Math.sin(e.a) * e.r);
    }
    ep.needsUpdate = true;

    if (sinking && s >= 1) this.done = true;
  }

  private spawnEmber(anywhere: boolean): { a: number; r: number; y: number; v: number; w: number } {
    return {
      a: Math.random() * Math.PI * 2,
      r: R + (Math.random() - 0.5) * 1.6,
      y: anywhere ? Math.random() * 9 : 0.2,
      v: 0.8 + Math.random() * 1.8,
      w: (0.2 + Math.random() * 0.5) * (Math.random() < 0.5 ? -1 : 1),
    };
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
        o.geometry.dispose();
        // The platform drum carries one material per face. The spark texture
        // is shared by every effect, so textures are left alone.
        for (const m of [o.material].flat() as THREE.Material[]) m.dispose();
      }
    });
  }
}
