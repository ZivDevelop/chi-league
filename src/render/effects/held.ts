import { assemble, boulder, isIce, liquid } from './substances';
/**
 * THE ELEMENT ON THE BODY.
 *
 * A bender is moving something. Before this, every wind-up was a ball of light
 * that grew at the release hand while the body punched the air, and the shot
 * appeared out of nothing on the strike frame. Here the element is attached to
 * the limb that will throw it, for the whole wind-up:
 *
 *   water  drawn up off the deck, then a stream orbiting the hand (Tai Chi
 *          circles: the water rides the arm's path, it doesn't sit still)
 *   earth  a slab torn out of the floor by the stance, hauled up to the hands
 *   fire   flame licking off the fist or foot, smearing its path as it chambers
 *   air    a ring of wind spun round the palm, and the circle the feet walk
 *
 * On the release tick it HANDS OFF: the held element is flung along the aim
 * (spray, a gout of flame, the rock itself, a burst of streaks), so the
 * projectile, arc or beam visibly leaves the body. The body's follow-through
 * then drags a limb trail (`LimbTrails`) behind whatever struck.
 *
 * Limb positions come from the fighter views (see ../limbs); when no view is
 * registered for a fighter this does nothing and Vfx keeps its old windup.
 */
import * as THREE from 'three';
import type { ElementId } from '@/data/elements';
import { activeAbilityOf, chainStepOf } from '@/data/elements';
import type { Fighter, WorldState } from '@/sim/types';
import { yawToDir } from '@/sim/vec';
import { limbsOf, LIMBS, type Limb } from '../limbs';
import { paletteOf } from '../materials';
import { moveTrackFor } from '../move-anim';
import { BLEND, RAMP, SPRITE } from '../particles';
import { debris, dust, flames, scaled, shockRing, sparks, spray, windStreaks } from './emitters';
import { decal } from './decals';
import { fxPool } from './pool';
import type { EffectContext } from './types';

const TAU = Math.PI * 2;
const rand = (a: number, b: number): number => a + Math.random() * (b - a);


/** Which limb a move throws from: the foot for kicks and stomps, else the leading hand. */
export const castingLimb = (f: Fighter, ability: string): Limb => {
  const base = activeAbilityOf(f, ability);
  if (!base) return 'handR';
  const step = chainStepOf(base, f.chainStep);
  const track = moveTrackFor({ id: ability, kind: base.kind }, step, f.chainStep);
  if (!track) return (step.hand ?? 1) >= 0 ? 'handL' : 'handR';
  const s = track.strike;
  const kick = (hip?: number[], knee?: number[]) => !!hip && hip[0] > 1.0 && (knee?.[0] ?? -2) > -0.9;
  if (track.legs && kick(s.hipR, s.kneeR)) return 'footR';
  if (track.legs && kick(s.hipL, s.kneeL)) return 'footL';
  // The arm raised furthest forward on contact (shoulder pitch is negative forward).
  return (s.shoulderL?.[0] ?? 0) < (s.shoulderR?.[0] ?? 0) ? 'handL' : 'handR';
};

interface Held {
  fighter: number;
  element: ElementId;
  limb: Limb;
  castStart: number;
  /** Seconds since the wind-up began. */
  age: number;
  seconds: number;
  /** The kind of thing it hands off into. */
  kind: string;
  done: boolean;
  orbit: number;
  acc: number;
  at: THREE.Vector3;
  rock?: THREE.Group;
  crystal?: THREE.Mesh;
  current?: THREE.Mesh;
  rockFrom?: THREE.Vector3;
  ring: string[];
}

export class HeldElements {
  private readonly held = new Map<number, Held>();
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly ctx: EffectContext) {}

  /** True when this fighter's body can carry the element (a view registered its limbs). */
  canHold(fighter: number): boolean { return !!limbsOf(fighter); }

  /** The wind-up began. */
  cast(world: WorldState, f: Fighter, ability: string, seconds: number): void {
    const src = limbsOf(f.id);
    if (!src) return;
    this.drop(f.id, false);
    const def = activeAbilityOf(f, ability);
    const limb = castingLimb(f, ability);
    const h: Held = {
      fighter: f.id, element: f.element, limb, castStart: f.castStartedAt, age: 0, seconds: Math.max(0.05, seconds),
      kind: def?.kind ?? 'projectile', done: false, orbit: Math.random() * TAU, acc: 0,
      at: src.limbPosition(limb, new THREE.Vector3()), ring: [],
    };
    if (f.element === 'earth' && seconds > 0.08) {
      // The stance tears a slab out of the floor just ahead of the lead foot.
      const d = yawToDir(f.yaw);
      const g = this.ctx.groundAt?.(f.pos.x, f.pos.z) ?? 0;
      const size = def?.projectile?.radius ?? 0.29;
      const rock = boulder(size);
      if (/disc|skipping/.test(ability)) rock.scale.y *= 0.32;
      assemble(rock,0);
      h.rockFrom = new THREE.Vector3(f.pos.x + d.x * 0.75, g - size, f.pos.z + d.z * 0.75);
      rock.position.copy(h.rockFrom);
      rock.rotation.y = -f.yaw;
      this.ctx.group.add(rock);
      h.rock = rock;
      debris(this.ctx.particles, h.rockFrom.x, g + 0.05, h.rockFrom.z, 8, 3, 0x7a5a3a, { size: 0.08 });
      dust(this.ctx.particles, h.rockFrom.x, g, h.rockFrom.z, 5, 0.35, { size: 0.5, speed: 1.2, rise: 0.4, life: 0.8, alpha: 0.5 });
      decal(this.ctx, 'crack', h.rockFrom.x, h.rockFrom.z, 0.55, { life: 1.4, y: g + 0.02 });
    }
    if (f.element === 'water') {
      h.current = fxPool.mesh('held-water-curl',()=>{
        const points=Array.from({length:23},(_,i)=>{
          const u=i/22,a=u*4.5;
          return new THREE.Vector3(Math.cos(a)*(0.40+u*0.17),u*0.7-0.38,Math.sin(a)*0.48);
        });
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),28,0.15,8,false);
      },'held-water',liquid);
      h.current.position.copy(h.at);h.current.scale.setScalar(0.1);
      this.ctx.group.add(h.current);
    }
    if (f.element === 'water' && isIce(ability)) {
      h.crystal = fxPool.mesh('forming-ice',()=>new THREE.OctahedronGeometry(1),'rime',
        ()=>new THREE.MeshStandardMaterial({color:0xa2dbe9,roughness:0.19,flatShading:true}));
      h.crystal.visible=false;
      this.ctx.group.add(h.crystal);
    }
    this.held.set(f.id, h);
    void world;
  }

  /** The strike: fling the held element along the aim. */
  release(world: WorldState, f: Fighter): void {
    const h = this.held.get(f.id);
    if (!h || h.done) return;
    const src = limbsOf(f.id);
    if (src) src.limbPosition(h.limb, h.at);
    const d = yawToDir(f.yaw);
    const dir = new THREE.Vector3(d.x, 0.05, d.z).normalize();
    const ps = this.ctx.particles;
    const p = paletteOf(h.element);
    const at = h.at;
    switch (h.element) {
      case 'water':
        spray(ps, at.x, at.y, at.z, 16, 7.5, p.spark, { dir, spread: 0.22, size: 0.09, life: 0.4 });
        for (let i = 0; i < scaled(8); i++) {
          const s = rand(5, 10);
          ps.emit({ x: at.x, y: at.y, z: at.z, vx: dir.x * s, vy: rand(-0.4, 1), vz: dir.z * s, life: rand(0.18, 0.3), size: rand(0.08, 0.14), endSize: 0.04,
            stretch: 0.4, gravity: 6, sprite: SPRITE.DROP2, ramp: RAMP.SOLID, color: Math.random() < 0.5 ? p.mid : p.spark, blend: BLEND.ALPHA });
        }
        shockRing(ps, at.x, at.y, at.z, 0.35, 0.22, p.spark, 0.45);
        break;
      case 'fire':
        flames(ps, at.x, at.y, at.z, 9, 0.06, { dir, spread: 0.25, speed: 7, rise: 0.4, size: 0.42, life: 0.26 });
        sparks(ps, at.x, at.y, at.z, 10, 9, 0.32, p.spark, { dir, spread: 0.3, size: 0.07 });
        ps.emit({ x: at.x, y: at.y, z: at.z, life: 0.1, size: 0.3, endSize: 0.7, rotation: Math.random() * TAU, sprite: SPRITE.BURST, ramp: RAMP.FLASH, color: p.core, blend: BLEND.ADD });
        break;
      case 'earth':
        debris(ps, at.x, at.y, at.z, 9, 6, 0x7a5a3a, { dir, spread: 0.35, size: 0.09 });
        break;
      case 'air':
        windStreaks(ps, at.x, at.y, at.z, dir, 12, 13, 0.25, 0.3, 0.28, 0.5);
        shockRing(ps, at.x, at.y, at.z, 0.45, 0.2, 0xffffff, 0.35);
        break;
    }
    this.drop(f.id, true, dir);
    void world;
  }

  /** Ends a hold: a thrown rock flies off along `fling`, otherwise everything just lets go. */
  private drop(id: number, thrown: boolean, fling?: THREE.Vector3): void {
    const h = this.held.get(id);
    if (!h) return;
    h.done = true;
    for (const key of h.ring) this.ctx.ribbons?.release(key);
    if(h.current) fxPool.reclaim(h.current);
    if(h.crystal) fxPool.reclaim(h.crystal);
    const rock = h.rock;
    if(rock && thrown && h.kind==='projectile'){
      this.ctx.group.remove(rock);
      fxPool.reclaim(rock);
    } else if (rock) {
      this.ctx.group.remove(rock);
      const v = thrown && fling ? fling.clone().multiplyScalar(h.kind === 'projectile' ? 26 : 4) : new THREE.Vector3(0, -6, 0);
      if (thrown && h.kind !== 'projectile') v.y = -9;
      const spin = new THREE.Vector3(rand(-14, 14), rand(-14, 14), 0);
      const base = rock.scale.clone();
      this.ctx.push(rock, thrown ? 0.12 : 0.25, (obj, dt, k) => {
        obj.position.addScaledVector(v, dt);
        obj.rotation.x += spin.x * dt; obj.rotation.y += spin.y * dt;
        obj.scale.copy(base).multiplyScalar(1 - k * 0.6);
      });
    }
    this.held.delete(id);
  }

  /** Per frame: carry each held element with its limb. */
  update(world: WorldState, dt: number): void {
    for (const h of [...this.held.values()]) {
      const f = world.fighters.find((x) => x.id === h.fighter);
      const src = limbsOf(h.fighter);
      if (!f || !src || f.castStartedAt !== h.castStart || (f.state !== 'cast' && f.state !== 'channel')) {
        // Interrupted, or the release went by without an event: let it go quietly.
        if (f && f.state !== 'cast') this.drop(h.fighter, false);
        else if (!f || !src) this.drop(h.fighter, false);
        continue;
      }
      if (f.state === 'channel') { this.drop(h.fighter, false); continue; }
      h.age += dt;
      const span = Math.max(1, f.stateUntil - f.castStartedAt);
      const t = THREE.MathUtils.clamp((world.tick - f.castStartedAt) / span, 0, 1);
      src.limbPosition(h.limb, h.at);
      this.draw(h, f, t, dt);
    }
  }

  private draw(h: Held, f: Fighter, t: number, dt: number): void {
    const ps = this.ctx.particles;
    const p = paletteOf(h.element);
    const at = h.at;
    const d = yawToDir(f.yaw);
    const right = this.tmp.set(-d.z, 0, d.x);
    const ground = this.ctx.groundAt?.(f.pos.x, f.pos.z) ?? f.y;
    const weight = THREE.MathUtils.clamp(h.seconds / 0.35, 0.35, 1.3);
    h.acc += dt * 60 * weight;
    const n = Math.floor(h.acc);
    h.acc -= n;

    switch (h.element) {
      case 'water': {
        if(h.current){
          h.current.position.copy(at);
          h.current.rotation.set(0.3,-f.yaw+t*4.4,0.55);
          const gather=0.28+0.72*Math.sin(Math.min(1,t*1.6)*Math.PI*0.5);
          h.current.scale.setScalar(gather*(h.crystal ? 1-0.87*t*t : 1));
        }
        if(h.crystal){
          const frost=THREE.MathUtils.smoothstep(t,0.35,0.95);
          h.crystal.visible=frost>0;
          h.crystal.position.copy(at);
          h.crystal.rotation.y=-f.yaw;
          h.crystal.scale.set(0.12*frost,0.14*frost,0.38*frost);
        }
        // Two strands circling the hand, in the plane across the body.
        h.orbit += dt * (7 + 12 * t);
        const r = 0.2 * (1.15 - 0.45 * t) * (0.7 + 0.3 * weight);
        for (let s = 0; s < 2; s++) {
          const a = h.orbit + s * Math.PI;
          const key = `held${h.fighter}-w${s}`;
          if (!h.ring.includes(key)) h.ring.push(key);
          this.ctx.ribbons?.follow(key, at.x + right.x * Math.cos(a) * r, at.y + Math.sin(a) * r, at.z + right.z * Math.cos(a) * r,
            { element: 'water', width: 0.05 + 0.04 * t * weight, life: 0.2, opacity: 0.95 });
        }
        for (let i = 0; i < n; i++) {
          if (t < 0.6 && Math.random() < 0.7) {
            // Drawn up off the deck in front of the feet, arriving at the hand.
            const sx = f.pos.x + d.x * rand(0.3, 1.1) + rand(-0.4, 0.4), sz = f.pos.z + d.z * rand(0.3, 1.1) + rand(-0.4, 0.4);
            const travel = rand(0.14, 0.24);
            ps.emit({ x: sx, y: ground + 0.04, z: sz, vx: (at.x - sx) / travel, vy: (at.y - ground) / travel, vz: (at.z - sz) / travel,
              life: travel, size: rand(0.06, 0.1), endSize: 0.07, stretch: 0.35, sprite: SPRITE.DROP2, ramp: RAMP.SOLID,
              color: Math.random() < 0.5 ? p.mid : p.spark, blend: BLEND.ALPHA });
          } else {
            // The body of water held at the hand: fat, short-lived drops.
            ps.emit({ x: at.x + rand(-0.05, 0.05), y: at.y + rand(-0.05, 0.05), z: at.z + rand(-0.05, 0.05), vx: rand(-0.3, 0.3), vy: rand(-0.3, 0.3), vz: rand(-0.3, 0.3),
              life: 0.1, size: 0.1 + 0.1 * t * weight, endSize: 0.08, sprite: SPRITE.DROP2, ramp: RAMP.SOLID, color: p.mid, blend: BLEND.ALPHA });
          }
        }
        break;
      }
      case 'fire': {
        const key = `held${h.fighter}-f`;
        if (!h.ring.includes(key)) h.ring.push(key);
        this.ctx.ribbons?.follow(key, at.x, at.y, at.z, { element: 'fire', width: 0.05 + 0.07 * t, life: 0.12, opacity: 0.9 });
        for (let i = 0; i < n; i++) {
          ps.emit({ x: at.x + rand(-0.04, 0.04), y: at.y, z: at.z + rand(-0.04, 0.04), vx: rand(-0.3, 0.3), vy: rand(0.8, 1.8), vz: rand(-0.3, 0.3),
            life: rand(0.12, 0.22), size: (0.12 + 0.22 * t) * weight, endSize: 0.04, rotation: Math.random() * TAU, spin: rand(-3, 3),
            sprite: Math.floor(Math.random() * 8), ramp: RAMP.FIRE, blend: BLEND.FIRE });
        }
        if (Math.random() < dt * 14) sparks(ps, at.x, at.y, at.z, 1, 2, 0.3, p.spark, { size: 0.05 });
        break;
      }
      case 'earth': {
        const rock = h.rock;
        if (rock && h.rockFrom) {
          // Up out of the floor over the first half, then it rides the hands.
          const lift = THREE.MathUtils.smoothstep(t, 0, 0.5);
          const hover = new THREE.Vector3(at.x + d.x * 0.18, at.y + 0.05, at.z + d.z * 0.18);
          const mid = new THREE.Vector3(h.rockFrom.x, ground + 0.75, h.rockFrom.z);
          if (t < 0.5) rock.position.lerpVectors(h.rockFrom, mid, lift);
          else rock.position.lerpVectors(mid, hover, THREE.MathUtils.smoothstep(t, 0.5, 0.85));
          assemble(rock, THREE.MathUtils.smoothstep(t,0.08,0.87));
          if (Math.random() < dt * 20) ps.emit({ x: rock.position.x + rand(-0.1, 0.1), y: rock.position.y - 0.1, z: rock.position.z + rand(-0.1, 0.1), vy: -1, life: 0.5, size: 0.05, endSize: 0.03,
            gravity: 9, rotation: Math.random() * TAU, sprite: SPRITE.CHIP, ramp: RAMP.SOLID, color: 0x7a5a3a, blend: BLEND.ALPHA });
        } else {
          for (let i = 0; i < Math.min(n, 2); i++) {
            const sx = at.x + rand(-0.5, 0.5), sz = at.z + rand(-0.5, 0.5), travel = 0.2;
            ps.emit({ x: sx, y: ground + 0.05, z: sz, vx: (at.x - sx) / travel, vy: (at.y - ground) / travel, vz: (at.z - sz) / travel,
              life: travel, size: rand(0.05, 0.09), endSize: 0.04, rotation: Math.random() * TAU, spin: rand(-8, 8),
              sprite: SPRITE.CHIP, ramp: RAMP.SOLID, color: p.mid, blend: BLEND.ALPHA });
          }
        }
        break;
      }
      case 'air': {
        // Wind wound round the palm...
        for (let i = 0; i < n; i++) {
          const a = Math.random() * TAU, r = rand(0.16, 0.3);
          ps.emit({ x: at.x + Math.cos(a) * r, y: at.y + rand(-0.12, 0.12), z: at.z + Math.sin(a) * r, life: rand(0.14, 0.24), size: 0.05, endSize: 0.03,
            stretch: 1.2, swirl: 16, swirlX: at.x, swirlZ: at.z, swirlPull: -0.4, sprite: SPRITE.SPEEDLINE, ramp: RAMP.SOFT, color: 0xffffff, alpha: 0.85, blend: BLEND.ADD });
        }
        // ...and the circle the feet walk, traced at the waist.
        if (t < 0.7) {
          h.orbit += dt * 9;
          const key = `held${h.fighter}-a`;
          if (!h.ring.includes(key)) h.ring.push(key);
          this.ctx.ribbons?.follow(key, f.pos.x + Math.cos(h.orbit) * 0.8, f.y + 0.35 + t * 0.6, f.pos.z + Math.sin(h.orbit) * 0.8,
            { element: 'air', width: 0.05, life: 0.25, opacity: 0.5 });
        } else {
          const key = `held${h.fighter}-a`;
          this.ctx.ribbons?.release(key);
        }
        break;
      }
    }
  }
}

/**
 * Limb trails: element-coloured smears behind whichever hand or foot is
 * snapping through the strike, kept up through the follow-through so the drag
 * of the body reads. Fed to `Vfx.strikeTrail`, which fades a trail on its own
 * once it stops being fed.
 */
export class LimbTrails {
  private readonly last = new Map<string, THREE.Vector3>();
  private readonly at = new THREE.Vector3();

  constructor(private readonly trail: (fighter: number, limb: string, x: number, y: number, z: number, element: ElementId, width: number) => void) {}

  update(world: WorldState, dt: number): void {
    if (dt <= 0) return;
    for (const f of world.fighters) {
      const src = limbsOf(f.id);
      const window = src && f.activeAbility ? this.window(world, f) : 0;
      for (const limb of LIMBS) {
        const key = `${f.id}-${limb}`;
        if (!window || !src) { this.last.delete(key); continue; }
        src.limbPosition(limb, this.at);
        const prev = this.last.get(key);
        if (prev) {
          const speed = prev.distanceTo(this.at) / dt;
          // Fast enough to be the striking limb, slow enough not to be a teleport.
          if (speed > 4.5 && speed < 60) {
            const width = (0.08 + Math.min(0.1, speed * 0.006)) * window * (limb.startsWith('foot') ? 1.15 : 1);
            this.trail(f.id, limb, this.at.x, this.at.y, this.at.z, f.element, width);
          }
          prev.copy(this.at);
        } else this.last.set(key, this.at.clone());
      }
    }
  }

  /** How strongly to trail right now: the snap of the strike and the first stretch of recovery. */
  private window(world: WorldState, f: Fighter): number {
    if (f.activeAbility === 'blaze_dash') return 0;
    if (f.state === 'active' || f.state === 'dash') return 1;
    if (f.state === 'cast') {
      const t = (world.tick - f.castStartedAt) / Math.max(1, f.stateUntil - f.castStartedAt);
      return t > 0.45 ? 1 : t > 0.2 ? 0.6 : 0;
    }
    if (f.state === 'recovery') {
      const t = (world.tick - f.recoveryStartedAt) / Math.max(1, f.stateUntil - f.recoveryStartedAt);
      return t < 0.45 ? 1 - t : 0;
    }
    return 0;
  }
}
