/**
 * The Avatar State on the body: the lift, the white eyes, four element orbs on
 * tilted orbits with the live stance swung to the front, a mandala on the deck,
 * the harmony pips over the head and the timer ring. Read-only over the sim:
 * everything here comes from the fighter's avatar fields each frame.
 */
import * as THREE from 'three';
import { AVATAR, AVATAR_CYCLE, HARMONY_BIT } from '@/data/avatar';
import { getKit, type ElementId } from '@/data/elements';
import type { Fighter } from '@/sim/types';
import { ticks } from '@/sim/types';
import { fire, glow, matter } from './materials';

const SPIRIT_WHITE = 0xdff4ff;
const ORBIT = 0.95;
/** Four Nations fires earth, water, fire, air: each orb leaves the ring as its stage goes. */
const STAGE_ORDER: ElementId[] = ['earth', 'water', 'fire', 'air'];

const buildOrb = (e: ElementId): THREE.Group => {
  const g = new THREE.Group();
  const color = getKit(e).color;
  if (e === 'earth') {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12, 0), matter(color));
    rock.castShadow = true;
    g.add(rock);
  } else if (e === 'water') {
    g.add(new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.035, 8, 24), fire(color, 0.9)));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), fire(0xe8fbff, 0.9)));
  } else if (e === 'air') {
    g.add(new THREE.Mesh(new THREE.TorusKnotGeometry(0.08, 0.018, 48, 6, 2, 3), fire(color, 0.85)));
  } else {
    g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 1), fire(0xfff2cf, 1)));
    g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 1), fire(color, 0.5)));
  }
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), fire(color, 0.18));
  halo.name = 'halo';
  g.add(halo);
  return g;
};

const flatRing = (inner: number, outer: number, color: number, opacity: number, segments = 64): THREE.Mesh => {
  const g = new THREE.RingGeometry(inner, outer, segments);
  g.rotateX(-Math.PI / 2);
  return new THREE.Mesh(g, glow(color, opacity));
};

export class AvatarAura {
  /** Rides the fighter group (it turns with the body). */
  readonly group = new THREE.Group();
  private readonly orbs = new THREE.Group();
  private readonly orbOf = new Map<ElementId, THREE.Group>();
  private readonly mandala = new THREE.Group();
  private readonly timer: THREE.Mesh;
  private readonly pips = new THREE.Group();
  private readonly sphere: THREE.Mesh;
  private readonly star: THREE.Mesh;
  private readonly eyes = new THREE.Group();
  /** Smoothed values, so the cycle whips round instead of snapping. */
  private spin = 0;
  private lift = 0;
  private presence = 0;

  constructor(neck: THREE.Object3D) {
    for (const e of AVATAR_CYCLE) {
      const orb = buildOrb(e);
      this.orbOf.set(e, orb);
      this.orbs.add(orb);
    }
    this.orbs.position.y = 1.15;
    this.group.add(this.orbs);

    // The mandala: two rings and eight spokes, turning against the body.
    this.mandala.add(flatRing(1.05, 1.12, SPIRIT_WHITE, 0.7), flatRing(1.6, 1.64, SPIRIT_WHITE, 0.45));
    for (let i = 0; i < 8; i++) {
      const spoke = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.5), glow(SPIRIT_WHITE, 0.45));
      spoke.rotation.x = -Math.PI / 2;
      const a = (i / 8) * Math.PI * 2;
      spoke.position.set(Math.sin(a) * 1.36, 0, Math.cos(a) * 1.36);
      spoke.rotation.z = -a;
      this.mandala.add(spoke);
    }
    for (const e of AVATAR_CYCLE) {
      const a = AVATAR_CYCLE.indexOf(e) * (Math.PI / 2) + Math.PI / 4;
      const mark = new THREE.Mesh(new THREE.CircleGeometry(0.11, 20), glow(getKit(e).color, 0.75));
      mark.rotation.x = -Math.PI / 2;
      mark.position.set(Math.sin(a) * 1.36, 0.005, Math.cos(a) * 1.36);
      this.mandala.add(mark);
    }
    this.mandala.position.y = 0.045;
    this.group.add(this.mandala);

    const timerGeo = new THREE.RingGeometry(1.74, 1.82, 64, 1, Math.PI / 2, Math.PI * 2);
    timerGeo.rotateX(-Math.PI / 2);
    this.timer = new THREE.Mesh(timerGeo, glow(0xffffff, 0.9));
    this.timer.position.y = 0.055;
    this.group.add(this.timer);

    for (const e of AVATAR_CYCLE) {
      const pip = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), glow(getKit(e).color, 1));
      pip.name = e;
      this.pips.add(pip);
    }
    this.pips.position.y = 2.42;
    this.group.add(this.pips);

    this.sphere = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25, 2), fire(SPIRIT_WHITE, 0.16));
    (this.sphere.material as THREE.MeshBasicMaterial).wireframe = true;
    this.sphere.position.y = 1.05;
    this.group.add(this.sphere);

    this.star = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 2), fire(0xffffff, 1));
    this.group.add(this.star);

    // Eyes and the arrow on the brow, in the neck's frame (the head sits just above it).
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 6), glow(SPIRIT_WHITE, 1));
      eye.position.set(side * 0.038, 0.095, -0.118);
      this.eyes.add(eye);
    }
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.07, 3), glow(0x7fd8ff, 0.95));
    arrow.rotation.x = Math.PI;
    arrow.position.set(0, 0.165, -0.112);
    this.eyes.add(arrow);
    neck.add(this.eyes);

    this.group.visible = false;
    this.eyes.visible = false;
  }

  /**
   * Per frame. Returns how high the body should float, for the fighter view to
   * apply to the rig (render only: the sim's y never moves).
   */
  update(f: Fighter, renderTick: number, dt: number, elapsed: number): number {
    const entering = f.avatarEntryUntil !== undefined && renderTick < f.avatarEntryUntil;
    const on = f.stance !== undefined && !f.benched;
    const grounded = !f.falling && f.state !== 'down';
    const combo = f.avatarCombo;
    this.presence += ((on ? 1 : 0) - this.presence) * Math.min(1, dt * (on ? 6 : 3));
    const p = this.presence;
    this.group.visible = p > 0.02;
    this.eyes.visible = on;
    if (!this.group.visible) {
      this.lift += (0 - this.lift) * Math.min(1, dt * 5);
      return this.lift;
    }

    const entry = entering ? 1 - (f.avatarEntryUntil! - renderTick) / ticks(AVATAR.entrySeconds) : 1;
    const charge = combo?.phase === 'charge';
    const targetLift = !on || !grounded ? 0 : (combo ? 0.85 : 0.5 * entry) + Math.sin(elapsed * 2.4) * 0.05;
    this.lift += (targetLift - this.lift) * Math.min(1, dt * 4);

    // The live stance swings to the front (local -Z); each cast whips the ring a quarter turn.
    const stance = f.stance ?? f.element;
    const target = -AVATAR_CYCLE.indexOf(stance) * (Math.PI / 2);
    let delta = target - this.spin;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    this.spin += delta * Math.min(1, dt * 10);
    const fired = combo?.phase === 'fire' ? combo.stage : 0;
    const merge = combo ? (charge ? Math.min(1, (renderTick - f.castStartedAt) / ticks(1)) : 1) : 0;
    this.orbs.position.y = 1.15 + this.lift;
    AVATAR_CYCLE.forEach((e, i) => {
      const orb = this.orbOf.get(e)!;
      const a = this.spin + i * (Math.PI / 2) + (combo ? elapsed * (4 + merge * 10) : 0);
      const tilt = Math.sin(elapsed * 1.3 + i * 1.7) * 0.25;
      const r = ORBIT * (1 - merge * 0.7) * p;
      orb.position.set(Math.sin(a) * r, tilt * (1 - merge) + (combo ? merge * 0.1 : 0), -Math.cos(a) * r - merge * 0.35);
      const front = e === stance && !combo ? 1.45 : 1;
      // A stage that has already gone off has left the ring.
      orb.visible = STAGE_ORDER.indexOf(e) >= fired;
      orb.scale.setScalar(front * p * (0.6 + 0.4 * entry));
      orb.rotation.y = elapsed * 2 + i;
      orb.rotation.x = elapsed * 1.3;
    });

    this.star.visible = !!combo;
    if (combo) {
      this.star.position.set(0, 1.25 + this.lift, -0.5);
      this.star.scale.setScalar(0.6 + merge * 1.6 + Math.sin(elapsed * 30) * 0.15);
    }

    // The windup sphere: blows outward and fades as the entry finishes.
    this.sphere.visible = entering;
    if (entering) {
      this.sphere.scale.setScalar(0.4 + entry * 0.9);
      this.sphere.rotation.y = elapsed * 3;
      this.sphere.rotation.x = elapsed * 1.7;
      this.sphere.position.y = 1.05 + this.lift;
    }

    this.mandala.visible = grounded && on;
    this.mandala.rotation.y = f.yaw + elapsed * 0.6;
    this.mandala.scale.setScalar(p * (0.7 + 0.3 * entry) * (1 + Math.sin(elapsed * 5) * 0.03));

    const left = on && !entering && f.avatarUntil !== undefined
      ? Math.max(0, Math.min(1, (f.avatarUntil - renderTick) / ticks(AVATAR.seconds))) : 0;
    this.timer.visible = grounded && on && !entering && !combo;
    if (this.timer.visible) {
      this.timer.geometry.setDrawRange(0, Math.ceil(64 * left) * 6);
      const mat = this.timer.material as THREE.MeshBasicMaterial;
      mat.opacity = left > 0.25 ? 0.85 : 0.5 + 0.4 * Math.abs(Math.sin(elapsed * 10));
    }

    // Pips circle the head; a lit one burns in its element's colour.
    const harmony = f.harmony ?? 0;
    this.pips.position.y = 2.42 + this.lift;
    this.pips.rotation.y = elapsed * 1.2;
    this.pips.visible = on && !combo;
    this.pips.children.forEach((pip, i) => {
      const e = pip.name as ElementId;
      const lit = (harmony & HARMONY_BIT[e]) !== 0;
      const a = i * (Math.PI / 2);
      pip.position.set(Math.sin(a) * 0.26, 0, Math.cos(a) * 0.26);
      pip.scale.setScalar(lit ? 1.25 + Math.sin(elapsed * 8 + i) * 0.15 : 0.7);
      (pip as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.opacity = lit ? 1 : 0.22;
      (pip as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.transparent = true;
    });
    return this.lift;
  }
}
