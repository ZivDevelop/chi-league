import { sandstone, assemble, boulder, isIce, liquid, waterImpact } from './effects/substances';
import { ARENA, DUEL_RING } from '@/data/arena';
import * as THREE from 'three';
import { flowingAttack } from './effects/flow';
import {
  abilityOf,
  activeAbilityOf,
  getKit,
  type ElementId,
} from '@/data/elements';
import type { Projectile, SimEvent, WorldState } from '@/sim/types';
import { yawToDir } from '@/sim/vec';
import { effectsFor, type ChannelFrame, type EffectContext } from './effects';
import { RibbonTrails } from './effects/ribbon';
import { HeldElements, LimbTrails } from './effects/held';
import { ComboVisuals, isComboEvent } from './effects/combos';
import { fxPool, sharedGeo } from './effects/pool';
import { decal } from './effects/decals';
import { celDrops, celHit, celPuffs, speedBurst, starBurst, windup } from './effects/cel';
import { PROJECTILE_MODELS, type ModelAnim } from './effects/models';
import { loft } from './geometry';
import { ParticleSystem } from './particles';
import * as emit from './effects/emitters';
import { fireTrail } from './effects/fire';
import { BLEND, RAMP, SPRITE } from './particles';
import {
  fire,
  glow,
  matter,
  paletteOf,
  type ElementPalette,
} from './materials';

interface Transient {
  object: THREE.Object3D;
  age: number;
  life: number;
  /** @param k normalised age 0..1 */
  update: (object: THREE.Object3D, dt: number, k: number) => void;
}

const FIRE_CORE = 0xfff2cf;
const FIRE_MID = 0xffa53a;

/**
 * All combat visuals.
 *
 * Everything on fire is built the same way: several ADDITIVE shells stacked
 * from a white-hot core out to a deep orange corona. Additive blending is what
 * makes it read as light rather than as an orange object, and it means
 * overlapping effects brighten instead of muddying.
 *
 * This layer is strictly read-only over sim state: it reacts to events and to
 * fighter state, and never writes back.
 */
export class Vfx implements EffectContext {
  readonly group = new THREE.Group();
  /** Every spark, flame, smoke puff, droplet and dust mote: one pooled draw call. */
  readonly particles = new ParticleSystem();

  private readonly projectiles = new Map<number, THREE.Object3D>();
  private readonly walls = new Map<number, THREE.Object3D>();
  private readonly transients: Transient[] = [];
  private readonly cones: (THREE.Group | null)[] = [null, null];
  private readonly waves: (THREE.Group | null)[] = [null, null];
  private readonly hazards = new Map<number, THREE.Object3D>();
  private readonly charges: (THREE.Object3D | null)[] = [null, null];
  private readonly shields: (THREE.Object3D | null)[] = [null, null];
  private readonly frost: (THREE.Object3D | null)[] = [null, null];
  /** Painted smears behind shots, dashes and (via strikeTrail) limbs. */
  readonly ribbons = new RibbonTrails();
  /** The latest world seen, for floor heights and live follow-ups. */
  private world?: WorldState;
  private readonly dashStart = new Map<number, number>();
  private readonly channelStart: number[] = [0, 0];
  /** The element carried on the casting limb through the wind-up (see effects/held). */
  private readonly held = new HeldElements(this);
  /** Element-coloured smears behind the striking hand or foot. */
  /** Team-combo marks, calls and reactions (see effects/combos). */
  private readonly combos = new ComboVisuals(this);
  private readonly limbTrails = new LimbTrails((id, limb, x, y, z, element, width) => this.strikeTrail(id, limb, x, y, z, element, width));

  constructor() {
    this.group.add(this.particles.mesh);
    this.group.add(this.ribbons.group);
  }

  /** Floor height under (x, z), 0 when the arena has no floor query. */
  groundAt(x: number, z: number): number {
    const g = this.world?.floorAt?.(x, z, Infinity);
    return g !== undefined && g > -40 ? g : 0;
  }

  /**
   * Feeds a limb's strike smear. Call every frame while a hand or foot strike
   * is live (from the fighter view / animation layer); stop calling and it
   * fades on its own.
   */
  strikeTrail(fighter: number, limb: string, x: number, y: number, z: number, element: ElementId, width = 0.16): void {
    this.ribbons.follow(`s${fighter}-${limb}`, x, y, z, { element, width, life: 0.16 });
  }

  /** Takes an effect out of the scene: pooled parts back to the pool, the rest freed. */
  private retire(obj: THREE.Object3D): void {
    fxPool.reclaim(obj);
    this.group.remove(obj);
    disposeTree(obj);
  }

  /** Frees every effect still on screen. For throwaway layers; the arena's own lives for the session. */
  dispose(): void {
    // The particle material is shared by every layer: take the mesh out first.
    this.particles.dispose();
    disposeTree(this.group);
    this.group.removeFromParent();
  }

  /** Consumes this tick's events. Call once per simulation step. */
  consume(world: WorldState, events: SimEvent[], emissionPoint?: (fighter: number) => THREE.Vector3): void {
    this.world = world;
    for (const e of events) {
      const firstChild = this.group.children.length;
      const mark = this.particles.mark();
      flowingAttack(this, e);
      switch (e.type) {
        case 'spawn':
          this.addProjectile(e.projectile);
          break;

        case 'cast': {
          const bespoke = effectsFor(e.ability)?.cast;
          const f = world.fighters[e.fighter];
          if (bespoke && f) {
            const seconds = activeAbilityOf(f, e.ability)?.castTime ?? 1;
            bespoke(this, { x: f.pos.x, y: f.y, z: f.pos.z, yaw: f.yaw, element: f.element, seconds });
          }
          // Every non-ultimate gets a windup telegraph scaled by its cast time:
          // the element gathering at the hand that will release it. Ultimates
          // have their own charge-up (syncCharges).
          if (f && e.ability !== 'blaze_dash' && !effectsFor(e.ability)?.ownWindup && abilityOf(f, 'ultimate').id !== e.ability) {
            const seconds = activeAbilityOf(f, e.ability)?.castTime ?? 0;
            // With a posed body to ride, the element is carried on the casting limb instead.
            if (seconds > 0.02 && this.held.canHold(f.id)) this.held.cast(world, f, e.ability, seconds);
            else if (seconds > 0.02) {
              const id = f.id;
              const fallback = new THREE.Vector3();
              const hand = (): THREE.Vector3 | undefined => {
                const live = this.world?.fighters.find((x) => x.id === id);
                if (!live || live.state !== 'cast') return undefined;
                const at = emissionPoint?.(id);
                if (at) return at;
                const d = yawToDir(live.yaw);
                return fallback.set(live.pos.x + d.x * 0.62, live.y + 1.32, live.pos.z + d.z * 0.62);
              };
              windup(this, hand, f.element, seconds, this.groundAt(f.pos.x, f.pos.z));
            }
          }
          break;
        }

        case 'release': {
          const f = world.fighters.find((x) => x.id === e.fighter);
          if (f) {
            const dir = yawToDir(f.yaw);
            const hand = emissionPoint?.(f.id);
            if (f.element === 'fire' && e.ability !== 'blaze_dash') this.muzzleFlash(
              hand?.x ?? f.pos.x + dir.x * 0.62,
              hand?.y ?? f.y + 1.32,
              hand?.z ?? f.pos.z + dir.z * 0.62,
              getKit(f.element).color,
            );
            effectsFor(e.ability)?.release?.(this, { x: f.pos.x, y: f.y, z: f.pos.z, yaw: f.yaw, element: f.element });
            this.held.release(world, f);
          }
          break;
        }

        case 'dodge': {
          const f=world.fighters[e.fighter], p=paletteOf(f.element);
          const ring=new THREE.Mesh(sharedGeo('vfx-Ring-0.4,0.46,64', () => new THREE.RingGeometry(0.4,0.46,64)),fire(p.mid,0.6));
          ring.rotation.x=-Math.PI/2;ring.position.set(f.pos.x,0.05,f.pos.z);
          this.push(ring,0.4,(obj,_dt,k)=>{obj.scale.setScalar(1+k*2);setOpacity(obj,1-k)});
          decal(this, ({ fire: 'scorch', water: 'splash', earth: 'crack', air: 'swirl' } as const)[f.element], f.pos.x, f.pos.z, 0.8, { life: 0.9 });
          if(f.element==='earth') this.rubble(f.pos.x,0.05,f.pos.z,9);
          else this.embers(f.pos.x,0.3,f.pos.z,f.element==='fire'?22:12,3,0.55,p.spark);
          break;
        }

        case 'clutch':
          if (e.phase === 'start') this.clutchSave(world, e.fighter);
          else this.clutchLand(world, e.fighter);
          break;

        case 'hit':
        case 'block': {
          const target = world.fighters[e.target];
          const y = e.height ?? (target?.y ?? 0) + 1.15;
          const direction = new THREE.Vector3(e.dirX ?? 0, 0, e.dirZ ?? 0);
          if (direction.lengthSq() < 0.001 && target) direction.set(-Math.sin(target.yaw), 0, Math.cos(target.yaw));
          direction.normalize();
          const x = (target?.pos.x ?? e.pos.x) - direction.x * 0.32;
          const z = (target?.pos.z ?? e.pos.z) - direction.z * 0.32;
          if (e.element === 'water' && !isIce(e.ability)) {
            waterImpact(this,x,y,z,direction.x,direction.z,e.type === 'block' ? 0.7 : 1);
          } else if (e.element === 'water') {
            emit.debris(this.particles,x,y,z,9,4,0xb7e3eb,{size:0.085, life:0.48});
          } else if (e.element === 'earth') {
            emit.debris(this.particles,x,y,z,6,3,0x88705b,{size:0.08});
            emit.dust(this.particles,x,y,z,3,0.18,{size:0.32,speed:0.7,life:0.5});
          } else if (e.element === 'air') {
            emit.windStreaks(this.particles,x,y,z,direction,12,9,0.45,0.75,0.42,0.25);
          } else if (e.ability === 'blaze_dash') {
            emit.flames(this.particles,x,y,z,12,0.16,{dir:direction,speed:3,size:0.45,life:0.22});
          } else if (e.type === 'hit') {
            this.impact(x,y,z,getKit(e.element).color,e.damage,e.element);
          }
          if(e.type === 'block') this.blockSpark(x,y,z);
          break;
        }

        case 'deflect':
          this.parryFlash(e.pos.x, e.height, e.pos.z, world.fighters[e.fighter].yaw);
          this.deflectBurst(e.pos.x, e.height, e.pos.z, e.dirX, e.dirZ, e.element);
          break;

        case 'parry':
          this.parryFlash(e.pos.x, 1.2, e.pos.z, world.fighters[e.fighter].yaw);
          break;

        case 'expire':
          this.puff(e.pos.x, 1.05, e.pos.z, getKit(e.element).color);
          break;

        // Every case below asks the per-ability registry first and falls back to
        // the generic, element-tinted effect. See src/render/effects.
        case 'beam': {
          const bespoke = effectsFor(e.ability)?.beam;
          if (bespoke) bespoke(this, e);
          else this.lightning(e.from.x, e.from.z, e.height, e.yaw, e.range, getKit(e.element).color, paletteOf(e.element).mid);
          break;
        }

        case 'arc': {
          const bespoke = effectsFor(e.ability)?.arc;
          if (bespoke) bespoke(this, e);
          else this.lash(e.from.x, e.height, e.from.z, e.yaw, e.range, e.halfAngle, e.element);
          break;
        }

        case 'shatter': {
          const bespoke = effectsFor(e.ability)?.shatter;
          if (bespoke) bespoke(this, e);
          else this.shatterBurst(e.pos.x, e.height, e.pos.z, e.radius, e.element);
          break;
        }

        case 'land':
          if (e.speed > 4) this.dust(world.fighters[e.fighter].pos.x, world.fighters[e.fighter].pos.z);
          break;

        case 'clash':
          this.clash(e.pos.x, e.height, e.pos.z, e.a, e.b);
          break;

        case 'reflect':
          this.reflectFlash(e.pos.x, e.height, e.pos.z);
          break;

        case 'railHit':
          this.railFlex(e.pos.x, e.height, e.pos.z, e.speed);
          break;

        case 'aoe': {
          const bespoke = effectsFor(e.ability)?.aoe;
          if (bespoke) bespoke(this, e);
          else this.shockwave(e.pos.x, e.pos.z, e.radius, e.element, e.ultimate);
          break;
        }

        case 'vortex': {
          const bespoke = effectsFor(e.ability)?.vortex;
          if (bespoke) bespoke(this, e);
          else this.vortex(e.pos.x, e.pos.z, e.radius, e.element, e.inward);
          break;
        }

        case 'ringOut': {
          const f = world.fighters[e.fighter];
          if (f) this.ringOutSplash(f.pos.x, f.pos.z);
          break;
        }

        case 'wallHit':
          this.rubble(e.pos.x, 1.1, e.pos.z, 6);
          break;

        case 'wallBreak':
          this.rubble(e.pos.x, 1.0, e.pos.z, 22);
          break;

        case 'heal':
          this.healGlow(world.fighters[e.fighter].pos.x, world.fighters[e.fighter].pos.z);
          break;

        case 'freeze':
          this.freezeBurst(world.fighters[e.fighter].pos.x, world.fighters[e.fighter].pos.z);
          break;

        default:
          // The combo system's events, read by shape so this builds with or without it.
          if (isComboEvent(e as { type: string })) this.combos.consume(world, e as unknown as Parameters<ComboVisuals['consume']>[1]);
          break;
      }
      if(e.type==='beam'&&e.pitch){
        const pivot=new THREE.Vector3(e.from.x,e.height+1.3,e.from.z);
        const axis=new THREE.Vector3(Math.cos(e.yaw),0,Math.sin(e.yaw));
        for(const child of this.group.children.slice(firstChild)){
          child.position.sub(pivot).applyAxisAngle(axis,e.pitch).add(pivot);
          child.rotateOnWorldAxis(axis,e.pitch);
        }
        const pitch=e.pitch;
        this.particles.transformSince(mark,(pos,vel)=>{pos.sub(pivot).applyAxisAngle(axis,pitch).add(pivot);vel.applyAxisAngle(axis,pitch);});
      }
      if(world.floorAt && ['aoe','vortex','land','dodge','heal','freeze','wallHit','wallBreak'].includes(e.type)) {
        const pos='pos' in e ? e.pos : 'fighter' in e ? world.fighters[e.fighter].pos : null;
        const below='fighter' in e ? world.fighters[e.fighter].y+.1 : Infinity;
        if(pos) {
          const ground=world.floorAt(pos.x,pos.z,below);
          if(ground>-40) {
            for(const child of this.group.children.slice(firstChild)) child.position.y+=ground;
            this.particles.transformSince(mark,(pos)=>{pos.y+=ground;},ground);
          }
        }
      }
    }
  }

  /**
   * The payoff of a knockout: the fighter hits the pool. A tall column of
   * water, a ring of spray, mist and a foam ring on the surface. Drawn at full
   * particle density, since this is the one moment that should be big.
   */
  private ringOutSplash(x: number, z: number): void {
    const y = -2.55;
    const ps = this.particles;
    const density = ParticleSystem.density;
    ParticleSystem.density = 1;
    emit.spray(ps, x, y, z, 70, 12, 0xbff0ff, { dir: new THREE.Vector3(0, 1, 0), spread: 0.32, size: 0.17, life: 1.3 });
    emit.spray(ps, x, y, z, 40, 6, 0x9fe8ff, { spread: 1, size: 0.12, life: 0.9 });
    emit.mist(ps, x, y + 0.4, z, 22, 1.6, 0xe4f8ff, 1.2, 1.4, 1.6);
    emit.glints(ps, x, y + 0.6, z, 28, 7);
    emit.shockRing(ps, x, y + 0.05, z, 3.2, 0.7, 0xdff7ff, 0.7);
    ParticleSystem.density = density;
    decal(this, 'splash', x, z, 2.6, { y: y + 0.04, life: 1.4 });
  }

  /** Per-frame sync against live sim state. */
  update(world: WorldState, dt: number, elapsed: number): void {
    this.world = world;
    this.syncProjectiles(world, dt, elapsed);
    this.syncWalls(world, elapsed);
    this.syncChannels(world, dt, elapsed);
    this.syncWaves(world, dt, elapsed);
    this.syncHazards(world, dt, elapsed);
    this.syncCharges(world, elapsed, dt);
    this.syncShields(world, elapsed);
    this.syncFrost(world, elapsed);
    this.syncDashes(world, dt, elapsed);
    this.held.update(world, dt);
    this.combos.update(world, dt);
    this.limbTrails.update(world, dt);
    this.ageTransients(dt);
    this.ribbons.update(dt);
    this.particles.update(dt);
  }

  // ------------------------------------------------------------------ //
  // projectiles
  // ------------------------------------------------------------------ //

  /**
   * Builds the body for one projectile.
   *
   * Every element used to get the same three glowing shells with a tint, which
   * made four different weapons read as one recoloured ball. The shape now
   * comes from the ABILITY: a firebender throws darts and then a roiling
   * palm-blast, a waterbender throws a faceted spike of ice, an earthbender
   * lobs a tumbling boulder, an airbender throws flat crescent blades. The
   * silhouette is the read — you should know what is coming before the colour
   * registers.
   *
   * The shape is DECLARED by the ability (ProjectileSpec.body) rather than
   * matched on its id here: every alternative loadout would otherwise have had
   * to be added to a chain of string comparisons in the renderer to avoid
   * coming out as a generic glowing ball.
   */
  private addProjectile(projectile: Projectile): void {
    const { id, element, radius, body } = projectile;
    const p = paletteOf(element);
    const model = PROJECTILE_MODELS[projectile.ability] ??
      (element === 'air' ? windBody : element === 'water' && !isIce(projectile.ability)
        ? PROJECTILE_MODELS.tide_bolt : undefined);
    const holder = model
      ? model(radius, p, projectile)
      : body === 'boulder'
        ? boulderBody(radius, p)
        : body === 'crescent'
          ? crescentBody(radius, p)
          : body === 'shard'
            ? shardBody(radius, p)
            : body === 'dart'
              ? dartBody(radius, p)
              : plasmaBody(radius, p);

    holder.userData.bornRadius = radius;
    holder.userData.ability = projectile.ability;
    effectsFor(projectile.ability)?.dress?.(holder, projectile);
    this.projectiles.set(id, holder);
    this.group.add(holder);
  }

  private syncProjectiles(world: WorldState, dt: number, elapsed: number): void {
    const alive = new Set<number>();

    for (const p of world.projectiles) {
      alive.add(p.id);
      let obj = this.projectiles.get(p.id);
      if (!obj) {
        this.addProjectile(p);
        obj = this.projectiles.get(p.id)!;
      }

      obj.position.set(p.pos.x, p.height, p.pos.z);
      // Point the tail back down the flight path.
      obj.rotation.y = Math.atan2(p.vel.x, p.vel.z) + Math.PI;
      // A lob pitches nose-down as it falls, so the arc is legible in the air
      // and not just in the shadow.
      obj.rotation.x = p.gravity > 0 ? Math.atan2(-p.vy, Math.hypot(p.vel.x, p.vel.z)) : 0;

      // Bodies that widen in the sim widen on screen: what you see is the
      // hitbox, which matters for a gust that fans out as it travels.
      const born = obj.userData.bornRadius as number | undefined;
      if (born && p.radius > born) obj.scale.setScalar(p.radius / born);

      const core = obj.getObjectByName('core');
      const corona = obj.getObjectByName('corona');
      const body = obj.getObjectByName('body');

      const anim = obj.userData.anim as ModelAnim | undefined;
      if (anim) {
        // A bespoke model moves itself.
        anim(obj, dt, elapsed, p);
      } else if (p.body === 'boulder') {
        // A thrown rock tumbles. The whole holder is already pitched by the
        // arc, so the spin goes on the chunks inside it.
        obj.children.forEach((child, i) => {
          if (!(child instanceof THREE.Mesh)) return;
          child.rotation.x += 0.14 + i * 0.05;
          child.rotation.z += 0.11 + i * 0.04;
        });
      } else if (p.body === 'crescent') {
        // The blade rolls around its own flight axis — a slice, not a drift.
        [core, body, corona].forEach((child, i) => {
          if (child) child.rotation.z = elapsed * (7 - i * 1.6) + p.id;
        });
      } else if (paletteOf(p.element).additive) {
        // Flicker the shells out of phase so energy never looks like a solid.
        if (core) core.scale.setScalar(1 + Math.sin(elapsed * 47 + p.id) * 0.16);
        if (corona) corona.scale.setScalar(1 + Math.sin(elapsed * 31 + p.id * 2) * 0.2);
      }

      const fx = effectsFor(p.ability);
      if (fx?.trail) fx.trail(this, p, dt);
      // A painted smear behind every shot except a tumbling rock.
      if (p.element === 'fire' && p.body !== 'boulder') {
        this.ribbons.follow(`p${p.id}`, p.pos.x, p.height, p.pos.z, {
          element: p.element,
          width: THREE.MathUtils.clamp(p.radius * 0.55, 0.05, 0.45),
          life: 0.16,
        });
      }
      for (const name of (obj.userData.spin as string[] | undefined) ?? []) {
        const part = obj.getObjectByName(name);
        if (part) part.rotation.z += dt * 6;
      }

      // Fire bodies burn as they fly: flame licks and smoke shed behind them.
      if (p.element === 'fire' && p.body !== 'boulder') {
        fireTrail(this, p.pos.x, p.height, p.pos.z, p.vel.x, p.vel.z, p.radius, dt);
      } else if (p.element === 'water' && isIce(p.ability) && Math.random() < dt * 30) {
        emit.mist(this.particles, p.pos.x, p.height, p.pos.z, 1, p.radius * 0.5, paletteOf(p.element).spark, 0.3, p.radius * 2.2, 0.5);
      } else if (p.element === 'earth' && Math.random() < dt * 12) {
        emit.dust(this.particles, p.pos.x, p.height - p.radius * 0.5, p.pos.z, 1, p.radius * 0.5, { size: p.radius * 1.4, speed: 0.2, rise: 0.1, life: 0.9, alpha: 0.4 });
      } else if (p.element === 'air' && Math.random() < dt * 40) {
        this.windTmp.set(-p.vel.x, 0, -p.vel.z).normalize();
        emit.windStreaks(this.particles, p.pos.x, p.height, p.pos.z, this.windTmp, 1, 3, p.radius, p.radius, 0.35, 0.3);
      }
      // Shed sparks along the flight path, in the element's own colour.
      if (p.element === 'fire' && Math.random() < dt * 34) {
        this.embers(p.pos.x, p.height, p.pos.z, 1, 1.4, 0.5, paletteOf(p.element).spark);
      }
    }

    for (const [id, obj] of this.projectiles) {
      if (alive.has(id)) continue;
      effectsFor(obj.userData.ability as string)?.end?.(this, obj.position.x, obj.position.y, obj.position.z);
      this.ribbons.release(`p${id}`);
      this.retire(obj);
      this.projectiles.delete(id);
    }
  }

  // ------------------------------------------------------------------ //
  // channels
  // ------------------------------------------------------------------ //

  /** The flame-jet stream, shown for exactly as long as it deals damage. */
  private syncChannels(world: WorldState, dt: number, elapsed: number): void {
    world.fighters.forEach((f, i) => {
      // The `channel` STATE is shared by the flame cone, Tide's heal and
      // Gale's shield — only a cone-shaped one gets a cone. Without this check,
      // healing rendered a jet of fire out of a waterbender's hands. Resolved
      // from what is actually being cast, since a cone can now come off the
      // secondary (Flame Jet, Tempest) or the ultimate (Dragon's Breath).
      const active = activeAbilityOf(f, f.activeAbility);
      const channelling = f.state === 'channel' && active?.kind === 'channel';
      const def = active ?? abilityOf(f, 'secondary');
      const existing = this.cones[i];

      if (!channelling) {
        if (existing) {
          this.retire(existing);
          this.cones[i] = null;
        }
        return;
      }

      // The decider is melee only, and the stream is drawn as short as it reaches.
      const range = world.round.ring ? Math.min(def.range ?? 6, DUEL_RING.reach) : def.range ?? 6;
      let stream = existing;
      const p = paletteOf(f.element);
      const radius = Math.tan(def.coneHalfAngle ?? 0.35) * range;

      if (!stream) {
        // Only a light lives in the scene graph now: the stream itself is
        // particles, poured fresh every frame (see below).
        stream = new THREE.Group();
        stream.add(new THREE.PointLight(p.glow, 22, 12, 2));
        this.cones[i] = stream;
        this.channelStart[i] = elapsed;
        this.group.add(stream);
      }

      const dir = yawToDir(f.yaw);
      const pitch = world.mode ? f.aimPitch ?? 0 : 0;
      const ox = f.pos.x + dir.x * 0.55;
      const oy = f.y + 1.2;
      const oz = f.pos.z + dir.z * 0.55;
      this.jetDir.set(dir.x * Math.cos(pitch), Math.sin(pitch), dir.z * Math.cos(pitch));
      stream.position.set(ox + this.jetDir.x * range * 0.45, oy + this.jetDir.y * range * 0.45, oz + this.jetDir.z * range * 0.45);
      const light = stream.children[0] as THREE.PointLight;
      light.intensity = 20 + Math.sin(elapsed * 31) * 4 + Math.sin(elapsed * 53) * 3;

      const ground = this.groundAt(f.pos.x, f.pos.z);
      const frame: ChannelFrame = {
        fighter: f.id, element: f.element, ox, oy, oz, dir: this.jetDir, range, radius, dt, elapsed,
        t: elapsed - (this.channelStart[i] ?? elapsed), ground,
      };
      if (active && effectsFor(active.id)?.channel?.(this, frame) === true) return;

      if (p.additive && f.element === 'fire') {
        this.flameJet(ox, oy, oz, this.jetDir, range, radius, dt, p);
      } else if (f.element === 'air') {
        // A sustained gale: fast, faint streaks and the dust it drags along.
        emit.windStreaks(this.particles, ox, oy, oz, this.jetDir, Math.ceil(dt * 90), range * 2.6, radius * 0.4, 0.6, range / (range * 2.6) * 1.1, 0.3);
        if (Math.random() < dt * 20) {
          const t = 0.4 + Math.random() * 0.6;
          emit.floorKick(this.particles, ox + this.jetDir.x * range * t, oz + this.jetDir.z * range * t, this.jetDir, 2, radius * 0.5);
        }
      } else if (f.element === 'water') {
        this.waterJet(ox, oy, oz, this.jetDir, range, radius, dt, p, ground);
      } else if (f.element === 'earth') {
        this.sandJet(ox, oy, oz, this.jetDir, range, radius, dt, ground);
      } else {
        // Any other cone: the element's own spray down the stream.
        const t = Math.random();
        emit.mist(this.particles, ox + this.jetDir.x * range * t, oy + this.jetDir.y * range * t, oz + this.jetDir.z * range * t, Math.ceil(dt * 30), radius * t * 0.5, p.spark, 1.5, 0.6, 0.5);
      }
    });
  }

  /**
   * A water cannon: cel drops fired down the aim line and fanning to the
   * cone's width, mist rolling off the stream, and splashes where it lands.
   */
  private waterJet(ox: number, oy: number, oz: number, dir: THREE.Vector3, range: number, radius: number, dt: number, p: ElementPalette, ground: number): void {
    const ps = this.particles;
    const n = emit.scaled(dt * 120);
    const sx = -dir.z, sz = dir.x;
    const speed = range * 2.4;
    for (let k = 0; k < n; k++) {
      const spread = (Math.random() - 0.5) * 2 * radius * 2.1;
      const lift = (Math.random() - 0.3) * radius * 1.2;
      ps.emit({ x: ox, y: oy, z: oz,
        vx: dir.x * speed + sx * spread, vy: dir.y * speed + lift, vz: dir.z * speed + sz * spread,
        life: 0.42, size: 0.1 + Math.random() * 0.12, endSize: 0.05, rotation: Math.random() * Math.PI * 2,
        gravity: 5, drag: 0.4, stretch: 0.9, floor: ground + 0.05,
        sprite: SPRITE.DROP2, ramp: RAMP.FADE, color: Math.random() < 0.6 ? p.mid : 0xe8fbff, blend: BLEND.ALPHA });
    }
    if (Math.random() < dt * 24) {
      const t = 0.2 + Math.random() * 0.8;
      emit.mist(ps, ox + dir.x * range * t, oy + dir.y * range * t, oz + dir.z * range * t, 1, radius * t * 0.6, 0xe6fbff, 1.2, 0.7 + t, 0.6);
    }
    if (Math.random() < dt * 9) {
      const t = 0.7 + Math.random() * 0.3;
      const x = ox + dir.x * range * t, z = oz + dir.z * range * t;
      decal(this, 'splash', x, z, radius * 0.5, { y: ground + 0.035, life: 0.45 });
      celDrops(ps, x, ground + 0.2, z, 3, 3, p.mid, { size: 0.1, life: 0.6 });
    }
    if (Math.random() < dt * 3) {
      const t = 0.5 + Math.random() * 0.5;
      decal(this, 'puddle', ox + dir.x * range * t, oz + dir.z * range * t, radius * 0.45, { y: ground + 0.03, life: 2 });
    }
  }

  /**
   * An earth cone: a blast of grit and stone chips sprayed down the aim line,
   * dust rolling along the floor, the ground cracking where it lands.
   */
  private sandJet(ox: number, oy: number, oz: number, dir: THREE.Vector3, range: number, radius: number, dt: number, ground: number): void {
    const ps = this.particles;
    const n = emit.scaled(dt * 80);
    const sx = -dir.z, sz = dir.x;
    const speed = range * 2.2;
    for (let k = 0; k < n; k++) {
      const spread = (Math.random() - 0.5) * 2 * radius * 2;
      ps.emit({ x: ox, y: oy, z: oz,
        vx: dir.x * speed + sx * spread, vy: dir.y * speed + (Math.random() - 0.2) * radius, vz: dir.z * speed + sz * spread,
        life: 0.5, size: 0.06 + Math.random() * 0.09, endSize: 0.04, rotation: Math.random() * Math.PI * 2, spin: (Math.random() - 0.5) * 20,
        gravity: 8, drag: 0.5, floor: ground + 0.04,
        sprite: SPRITE.CHIP, ramp: RAMP.SOLID, color: Math.random() < 0.5 ? 0x7a5a3a : 0xa88760, blend: BLEND.ALPHA });
    }
    if (Math.random() < dt * 26) {
      const t = 0.15 + Math.random() * 0.85;
      celPuffs(ps, ox + dir.x * range * t, Math.max(ground + 0.2, oy + dir.y * range * t - 0.6), oz + dir.z * range * t, 1, radius * t * 0.5, 0xcbb592,
        { size: 0.6 + t * 0.8, speed: 1, rise: 0.3, life: 0.7, alpha: 0.75 });
    }
    if (Math.random() < dt * 6) {
      const t = 0.6 + Math.random() * 0.4;
      decal(this, 'crack', ox + dir.x * range * t, oz + dir.z * range * t, radius * 0.5, { y: ground + 0.035, life: 1.6 });
    }
  }

  /**
   * Per frame while a fighter dashes: the ability's own dash dressing plus a
   * pair of painted smears off the hands, so every burst of speed reads.
   */
  private syncDashes(world: WorldState, dt: number, elapsed: number): void {
    for (const f of world.fighters) {
      if (f.state !== 'dash') {
        this.dashStart.delete(f.id);
        continue;
      }
      let first = false;
      if (!this.dashStart.has(f.id)) {
        this.dashStart.set(f.id, elapsed);
        first = true;
      }
      const def = f.activeAbility ? activeAbilityOf(f, f.activeAbility) : undefined;
      const ground = this.groundAt(f.pos.x, f.pos.z);
      const id = f.id;
      if (def && (def.kind === 'dash' || def.surf)) {
        effectsFor(def.id)?.dash?.(this, {
          x: f.pos.x, y: f.y, z: f.pos.z, yaw: def.id === 'blaze_dash' && Math.hypot(f.vel.x,f.vel.z)>0.1 ? Math.atan2(f.vel.x,-f.vel.z) : f.yaw, element: f.element, fighter: id, dt,
          t: elapsed - (this.dashStart.get(id) ?? elapsed), first, ground,
          track: () => {
            const g = this.world?.fighters.find((q) => q.id === id);
            return g && g.state === 'dash' ? { x: g.pos.x, y: g.y, z: g.pos.z, yaw: g.yaw } : undefined;
          },
        });
      }
      if (def?.surf || def?.id === 'blaze_dash') continue;
      const d = yawToDir(f.yaw);
      for (const side of [-1, 1]) {
        this.ribbons.follow(`d${id}${side}`, f.pos.x - d.z * side * 0.32, f.y + 1.0, f.pos.z + d.x * side * 0.32,
          { element: f.element, width: 0.1, life: 0.2 });
      }
      if (first) speedBurst(this.particles, f.pos.x, f.y + 0.9, f.pos.z, 6, 12, 0xffffff, { dir: new THREE.Vector3(-d.x, 0, -d.z), spread: 0.35, life: 0.16 });
    }
  }

  private readonly jetDir = new THREE.Vector3();
  private readonly windTmp = new THREE.Vector3();
  private readonly jetSide = new THREE.Vector3();

  /**
   * A flamethrower: flame licks fired down the aim line, fanning out to the
   * cone's true width at its range, slowing as they go and cooling from
   * white-yellow at the hands to red and finally to rolling smoke at the end.
   * Particles are born every frame, so the stream turns with the caster
   * instead of being a rigid cone welded to their hands.
   */
  private flameJet(
    ox: number, oy: number, oz: number,
    dir: THREE.Vector3, range: number, radius: number, dt: number, p: ElementPalette,
  ): void {
    const ps = this.particles;
    const side = this.jetSide.set(-dir.z, 0, dir.x).normalize();
    const life = 0.42;
    // Solve the launch speed so drag brings each lick to rest near the range.
    const drag = 2.4;
    const speed = (range * drag) / (1 - Math.exp(-drag * life)) * 0.92;
    const n = emit.scaled(dt * 360);
    for (let k = 0; k < n; k++) {
      const spread = (radius / range) * (0.4 + Math.random() * 0.75);
      const a = Math.random() * Math.PI * 2;
      const ux = side.x * Math.cos(a) * spread;
      const uz = side.z * Math.cos(a) * spread;
      const uy = Math.sin(a) * spread * 0.7;
      const s = speed * (0.75 + Math.random() * 0.35);
      ps.emit({
        x: ox + (Math.random() - 0.5) * 0.1, y: oy + (Math.random() - 0.5) * 0.1, z: oz + (Math.random() - 0.5) * 0.1,
        vx: (dir.x + ux) * s, vy: (dir.y + uy) * s, vz: (dir.z + uz) * s,
        life: life * (0.75 + Math.random() * 0.5),
        size: 0.3, endSize: radius * (0.6 + Math.random() * 0.45),
        rotation: (Math.random() - 0.5) * 0.6, spin: (Math.random() - 0.5) * 1.2,
        gravity: -3.5, drag, turbulence: 0.25, floor: 0.15,
        sprite: Math.floor(Math.random() * 8), ramp: RAMP.FIRE, blend: BLEND.FIRE,
      });
    }
    // A white-hot throat at the hands.
    if (Math.random() < dt * 40) {
      ps.emit({ x: ox, y: oy, z: oz, vx: dir.x * 2, vy: dir.y * 2, vz: dir.z * 2, life: 0.12, size: 0.5, endSize: 0.8,
        sprite: SPRITE.SPARK, ramp: RAMP.FLASH, color: p.core, blend: BLEND.ADD });
    }
    // Smoke rolling off the far end, and sparks and shimmer along it.
    if (Math.random() < dt * 16) {
      emit.smoke(ps, ox + dir.x * range, oy + dir.y * range + 0.3, oz + dir.z * range, 1, radius * 0.4, { size: radius * 1.2, rise: 1.4, speed: 0.6, life: 1.6, alpha: 0.7 });
    }
    if (Math.random() < dt * 30) {
      const t = 0.3 + Math.random() * 0.7;
      emit.sparks(ps, ox + dir.x * range * t, oy + dir.y * range * t, oz + dir.z * range * t, 1, 2.6, 0.9, p.spark);
    }
    if (Math.random() < dt * 8) {
      const t = 0.5 + Math.random() * 0.4;
      emit.haze(ps, ox + dir.x * range * t, oy + dir.y * range * t - 0.3, oz + dir.z * range * t, 1, radius * 0.3, radius * 1.4, 0.7, 1.6);
    }
  }

  // ------------------------------------------------------------------ //
  // ground hazards (fire pools, scorched trails)
  // ------------------------------------------------------------------ //

  /**
   * Burning ground.
   *
   * Drawn at the hazard's TRUE radius and kept alive for exactly as long as the
   * hazard damages, because this is the first thing in the game that makes a
   * patch of floor dangerous after the attack is over — if the picture and the
   * hitbox disagreed here, players would learn to distrust it and simply walk
   * through fire.
   */
  private syncHazards(world: WorldState, dt: number, elapsed: number): void {
    const alive = new Set<number>();

    for (const h of world.hazards) {
      alive.add(h.id);
      let obj = this.hazards.get(h.id);

      if (!obj) {
        const p = paletteOf(h.element);
        obj = new THREE.Group();

        // The burning disc itself.
        const discGeo = new THREE.CircleGeometry(h.radius, 22);
        discGeo.rotateX(-Math.PI / 2);
        const disc = new THREE.Mesh(discGeo, fire(p.glow, 0.16));
        disc.position.y = 0.04;
        disc.name = 'disc';
        obj.add(disc);

        // A brighter rim, so the EDGE — the thing you have to stay outside of —
        // is the most legible part of it.
        const rimGeo = new THREE.RingGeometry(h.radius * 0.88, h.radius, 26);
        rimGeo.rotateX(-Math.PI / 2);
        const rim = new THREE.Mesh(rimGeo, fire(p.mid, 0.65));
        rim.position.y = 0.05;
        rim.name = 'rim';
        obj.add(rim);

        // The flames themselves are particles, licked up every frame below.

        obj.add(new THREE.PointLight(p.glow, 14, h.radius * 2.4, 2));
        obj.position.set(h.pos.x, h.y ?? 0, h.pos.z);
        this.hazards.set(h.id, obj);
        this.group.add(obj);
      }

      // Guttering: the whole patch breathes, and each tongue on its own phase.
      const gutter = 0.85 + Math.sin(elapsed * 6.5 + h.id) * 0.15;
      obj.children.forEach((child) => {
        const phase = child.userData.phase as number | undefined;
        if (phase !== undefined) {
          const flick = 0.6 + Math.abs(Math.sin(elapsed * 9 + phase)) * 0.8;
          child.scale.set(1, flick, 1);
          child.position.y = 0.45 * flick;
        }
        if (child instanceof THREE.PointLight) child.intensity = 14 * gutter;
      });

      // Fades out over its last half-second, so its expiry is telegraphed
      // rather than the fire simply vanishing under someone's feet.
      const left = (h.expiresAt - world.tick) / 60;
      setOpacity(obj, left < 0.5 ? Math.max(0, left / 0.5) : 1);

      if (Math.random() < dt * 26) {
        const a = Math.random() * Math.PI * 2;
        const r = h.radius * Math.random();
        this.embers(h.pos.x + Math.cos(a) * r, 0.3, h.pos.z + Math.sin(a) * r, 1, 2.4, 0.8, paletteOf(h.element).spark);
      }
      // Burning ground: licks of flame rising off the patch, thinning as it
      // gutters out, with a little smoke and shimmer above.
      const left2 = (h.expiresAt - world.tick) / 60;
      const strength = left2 < 0.5 ? Math.max(0, left2 / 0.5) : 1;
      const baseY = (h.y ?? 0) + 0.1;
      const licks = emit.scaled(dt * 34 * h.radius * strength);
      for (let k = 0; k < licks; k++) {
        const a = Math.random() * Math.PI * 2;
        const r = h.radius * Math.sqrt(Math.random()) * 0.92;
        emit.flames(this.particles, h.pos.x + Math.cos(a) * r, baseY, h.pos.z + Math.sin(a) * r, 1, 0.05, { speed: 0.2, rise: 1.6, size: 0.55 + Math.random() * 0.35, life: 0.6 });
      }
      if (Math.random() < dt * 4 * h.radius * strength) emit.smoke(this.particles, h.pos.x, baseY + 1.2, h.pos.z, 1, h.radius * 0.6, { size: 1.0, rise: 1.3, speed: 0.2, life: 2, alpha: 0.55 });
      if (Math.random() < dt * 5 * strength) emit.haze(this.particles, h.pos.x, baseY + 0.4, h.pos.z, 1, h.radius * 0.6, 1.6, 0.9, 1.4);
    }

    for (const [id, obj] of this.hazards) {
      if (alive.has(id)) continue;
      this.retire(obj);
      this.hazards.delete(id);
    }
  }

  // ------------------------------------------------------------------ //
  // the ridden wave (Tidal Surge)
  // ------------------------------------------------------------------ //

  /**
   * The wall of water a surfing dash rides in on.
   *
   * Shown for exactly the frames the dash owns, so what you see is the thing
   * that can hit you: the crest sits just ahead of the rider and is about as
   * wide as the dash's contact box, which is why the ultimate can be pointed
   * rather than threaded. Presentation only — the sim resolves an ordinary dash.
   */
  private syncWaves(world: WorldState, dt: number, elapsed: number): void {
    world.fighters.forEach((f, i) => {
      const active = activeAbilityOf(f, f.activeAbility);
      const surfing = f.state === 'dash' && active?.surf === true;
      const existing = this.waves[i];

      if (!surfing) {
        if (existing) {
          this.retire(existing);
          this.waves[i] = null;
        }
        return;
      }

      let wave = existing;
      if (!wave) {
        wave = waveBody(paletteOf(f.element));
        this.waves[i] = wave;
        this.group.add(wave);
      }

      const dir = yawToDir(f.yaw);
      // Ahead of and under the rider: they are standing on the face of it.
      wave.position.set(f.pos.x + dir.x * 1.1, f.y, f.pos.z + dir.z * 1.1);
      wave.rotation.y = -f.yaw;

      // Churn: the sheets breathe out of phase and the foam ring rolls, so a
      // 0.85s ride never reads as a static prop being towed along.
      wave.children.forEach((child, layer) => {
        if (!(child instanceof THREE.Mesh)) return;
        const swell = Math.sin(elapsed * (17 + layer * 9) + layer) * 0.5 + 0.5;
        child.scale.y = 1 + swell * 0.16;
        child.scale.x = 1 + swell * 0.06;
        const mat = child.material as THREE.MeshBasicMaterial;
        mat.opacity = (0.3 + layer * 0.08) + swell * 0.1;
      });

      // Spray torn off the crest and left hanging in the wake.
      if (Math.random() < dt * 90) {
        const side = (Math.random() - 0.5) * 5.4;
        const right = { x: -dir.z, z: dir.x };
        this.embers(
          f.pos.x + dir.x * 1.6 + right.x * side,
          f.y + 1.4 + Math.random() * 2.2,
          f.pos.z + dir.z * 1.6 + right.z * side,
          2,
          3.2,
          0.8,
          paletteOf(f.element).spark,
        );
      }
    });
  }

  /**
   * The ultimate's charge-up. This telegraph is a balance feature, not
   * decoration: a 1.4s cast has to be visibly readable for the dodge to be a
   * fair answer.
   */
  private syncCharges(world: WorldState, elapsed: number, dt = 1 / 60): void {
    world.fighters.forEach((f, i) => {
      const ultDef = abilityOf(f, 'ultimate');
      const charging = f.state === 'cast' && f.activeAbility === ultDef.id;
      const existing = this.charges[i];

      if (!charging) {
        if (existing) {
          this.retire(existing);
          this.charges[i] = null;
        }
        return;
      }

      let charge = existing;
      if (!charge) {
        charge = new THREE.Group();
        const p = paletteOf(f.element);
        const color = p.glow;

        // Air has no glowing core: its charge is wind being drawn in (below).
        if (f.element === 'earth') {
          const stone=boulder(0.4);
          stone.name='earth-charge';
          charge.add(stone);
        } else if (f.element === 'water') {
          const blob=new THREE.Mesh(sharedGeo('wet-charge',()=>new THREE.SphereGeometry(0.38,18,12)),liquid());
          blob.name='wet-charge';
          charge.add(blob);
          if(isIce(ultDef.id)){
            const ice=new THREE.Mesh(sharedGeo('ice-charge',()=>new THREE.OctahedronGeometry(0.38)),new THREE.MeshStandardMaterial({color:0xbcdfed,roughness:0.14}));
            ice.name='ice-charge';
            charge.add(ice);
          }
        } else if (f.element === 'fire') {
          const orb = new THREE.Mesh(sharedGeo('vfx-Icosahedron-0.26,2', () => new THREE.IcosahedronGeometry(0.26, 2)), fire(p.core, 1));
          orb.name = 'orb';
          charge.add(orb);

          const halo = new THREE.Mesh(sharedGeo('vfx-Icosahedron-0.5,3', () => new THREE.IcosahedronGeometry(0.5, 3)), fire(p.mid, 0.35));
          halo.name = 'halo';
          charge.add(halo);
        }

        // Two counter-rotating rings: unmistakable at a glance, which is the
        // entire job of a telegraph.
        [0, 1].forEach((r) => {
          const ring = new THREE.Mesh(sharedGeo('vfx-Torus-0.7,0.035,10,64', () => new THREE.TorusGeometry(0.7, 0.035, 10, 64)), fire(color, 0.8));
          ring.name = `ring${r}`;
          charge!.add(ring);
        });

        charge.add(new THREE.PointLight(color, 30, 14, 2));
        this.charges[i] = charge;
        this.group.add(charge);
      }

      const dir = yawToDir(f.yaw);
      charge.position.set(f.pos.x + dir.x * 0.7, f.y + 1.45, f.pos.z + dir.z * 0.7);

      const remaining = Math.max(0, f.stateUntil - world.tick);
      const total = Math.max(1, ultDef.castTime * 60);
      const progress = 1 - remaining / total;

      if (f.element === 'air') {
        // Streaks of air pulled in from all round and wound into a tight knot,
        // faster as the cast completes: the vortex being gathered.
        const n = emit.scaled(dt * (60 + progress * 120));
        const c = charge.position;
        for (let k = 0; k < n; k++) {
          const a = Math.random() * Math.PI * 2;
          const r = 1.4 + Math.random() * 1.2;
          this.particles.emit({
            x: c.x + Math.cos(a) * r, y: c.y + (Math.random() - 0.5) * 1.2, z: c.z + Math.sin(a) * r,
            vy: (Math.random() - 0.5) * 0.6, life: 0.35 + Math.random() * 0.15,
            size: 0.04, endSize: 0.02, drag: 0.3,
            swirl: 9, swirlX: c.x, swirlZ: c.z, swirlPull: -r * 2.2,
            sprite: SPRITE.STREAK, ramp: RAMP.SOFT, color: 0xf2f7fa, alpha: 0.45, blend: BLEND.ADD, stretch: 1.4,
          });
        }
        if (Math.random() < dt * 6) emit.haze(this.particles, c.x, c.y - 0.4, c.z, 1, 0.3, 1.2 + progress, 0.5, 0.2);
      }

      const stone = charge.getObjectByName('earth-charge');
      if(stone) assemble(stone, THREE.MathUtils.smoothstep(progress,0,0.9));
      const water = charge.getObjectByName('wet-charge');
      const ice = charge.getObjectByName('ice-charge');
      if(water) water.scale.setScalar((0.5+progress)*(ice ? 1-progress : 1));
      if(ice) ice.scale.set(progress,progress,progress*2);
      const orb = charge.getObjectByName('orb');
      if (orb) orb.scale.setScalar(0.5 + progress * 1.9 + Math.sin(elapsed * 55) * 0.12);

      const halo = charge.getObjectByName('halo');
      if (halo) {
        halo.scale.setScalar(1.9 - progress * 1.0);
        halo.rotation.set(elapsed * 3, elapsed * 4.5, 0);
      }

      // Rings tighten as the cast completes — a countdown you can read.
      const r0 = charge.getObjectByName('ring0');
      if (r0) {
        r0.rotation.set(elapsed * 6, elapsed * 2.4, 0);
        r0.scale.setScalar(1.7 - progress);
      }
      const r1 = charge.getObjectByName('ring1');
      if (r1) {
        r1.rotation.set(-elapsed * 4.5, 0, elapsed * 5.5);
        r1.scale.setScalar(1.5 - progress * 0.85);
      }
    });
  }

  // ------------------------------------------------------------------ //
  // the edge save
  // ------------------------------------------------------------------ //

  /**
   * The once-a-round rescue as a bender goes over the drop. Each element has
   * its own: an earth ramp, fire jets from the hands, a gust column, a ring of
   * water that catches and springs. Pieces that ride with the bender read
   * their live position, so they stay glued to the flight.
   */
  private clutchSave(world: WorldState, id: number): void {
    const f = world.fighters[id];
    if (!f) return;
    const pal = paletteOf(f.element);
    const end = Math.sign(f.pos.z) || 1;
    const rimZ = end * ARENA.halfLength;
    const x0 = f.pos.x;
    const life = f.clutch ? (f.clutch.until - f.clutch.start) / 60 : 1.1;
    const me = () => world.fighters[id];

    // Everyone gets the flash: the moment the save fires.
    const flash = new THREE.Mesh(sharedGeo('vfx-Ring-0.3,0.55,48', () => new THREE.RingGeometry(0.3, 0.55, 48)), fire(pal.core, 0.9));
    flash.position.set(f.pos.x, f.y + 1, f.pos.z);
    flash.lookAt(f.pos.x, f.y + 1, 0);
    this.push(flash, 0.45, (obj, _dt, k) => { obj.scale.setScalar(1 + k * 6); setOpacity(obj, 1 - k); });

    if (f.element === 'earth') {
      // A stone ramp punches up out of the drop and tilts back toward the deck.
      const ramp = new THREE.Group();
      const slab = new THREE.Mesh(sharedGeo('vfx-Box-2.4,0.5,4.2', () => new THREE.BoxGeometry(2.4, 0.5, 4.2)), matter(pal.mid));
      slab.position.set(0, 0, -end * 0.4);
      ramp.add(slab);
      for (let i = 0; i < 5; i++) {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.35 + Math.random() * 0.3, 0), matter(i % 2 ? pal.glow : pal.mid));
        rock.position.set((Math.random() - 0.5) * 2.4, -0.4, (Math.random() - 0.5) * 3.6);
        ramp.add(rock);
      }
      ramp.position.set(x0, -4, rimZ + end * 1.6);
      ramp.rotation.x = end * 0.5;
      this.push(ramp, life + 0.8, (obj, _dt, k) => {
        const t = k * (life + 0.8);
        // Up fast, hold while they launch, then sink back into the pit.
        const up = Math.min(1, t / 0.22);
        const down = Math.max(0, (t - life * 0.6) / 0.7);
        obj.position.y = -4 + 3.6 * (1 - (1 - up) * (1 - up)) - 4 * down * down;
        obj.rotation.x = end * (0.5 - 0.15 * Math.min(1, t / 0.4));
      });
      this.rubble(x0, 0.2, rimZ, 14);
      this.embers(x0, 0.2, rimZ, 16, 4, 0.7, pal.spark);
    } else if (f.element === 'fire') {
      // Two jets out of the palms, thrust pointing down and back at the drop.
      for (const sideX of [-0.55, 0.55]) {
        const jet = new THREE.Group();
        for (const [len, rad, col, op] of [[1.6, 0.26, pal.mid, 0.8], [1.1, 0.14, pal.core, 1]] as const) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(rad, len, 14, 1, true), fire(col, op));
          cone.position.y = -len / 2;
          cone.rotation.x = Math.PI;
          jet.add(cone);
        }
        this.push(jet, life, (obj, _dt, k) => {
          const m = me();
          obj.position.set(m.pos.x + sideX, m.y + 1.05, m.pos.z + end * 0.15);
          // Lean the thrust outward toward the drop as they fly home.
          obj.rotation.x = end * (0.35 + 0.25 * Math.sin(k * Math.PI));
          const flicker = 0.85 + Math.random() * 0.35;
          obj.scale.set(1, flicker * (k > 0.85 ? (1 - k) / 0.15 : 1), 1);
          if (Math.random() < 0.45) this.embers(m.pos.x + sideX, m.y + 0.2, m.pos.z + end * 0.4, 3, 2.5, 0.35, pal.spark);
        });
      }
      this.embers(f.pos.x, f.y + 0.6, f.pos.z, 34, 6, 0.6, pal.spark);
    } else if (f.element === 'air') {
      // A gust column out of the drop: stacked spinning rings, then a trail on the climb.
      for (let i = 0; i < 6; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9 + i * 0.22, 0.05, 6, 40, Math.PI * 1.5), fire(pal.glow, 0.7));
        ring.rotation.x = -Math.PI / 2;
        const y0 = f.y - 1 + i * 0.9;
        this.push(ring, 0.9 + i * 0.06, (obj, dt, k) => {
          obj.position.set(x0, y0 + k * 5, f.pos.z);
          obj.rotation.z += dt * (9 - i);
          obj.scale.setScalar(1 + k * 0.8);
          setOpacity(obj, (1 - k) * 0.8);
        });
      }
      const swirl = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const arc = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.035, 5, 30, Math.PI), fire(pal.core, 0.8));
        arc.rotation.set(Math.PI / 2, 0, (i * Math.PI * 2) / 3);
        arc.position.y = i * 0.6;
        swirl.add(arc);
      }
      this.push(swirl, life, (obj, dt, k) => {
        const m = me();
        obj.position.set(m.pos.x, m.y, m.pos.z);
        obj.rotation.y += dt * 14;
        setOpacity(obj, k < 0.7 ? 0.8 : (1 - k) / 0.3 * 0.8);
      });
      this.embers(x0, f.y, f.pos.z, 24, 5, 0.7, pal.spark);
    } else {
      // Water: a ring catches them under the rim, sags with the weight, and springs.
      const ring = new THREE.Group();
      const band = new THREE.Mesh(sharedGeo('vfx-Torus-1.15,0.24,12,48', () => new THREE.TorusGeometry(1.15, 0.24, 12, 48)), fire(pal.mid, 0.85));
      const inner = new THREE.Mesh(sharedGeo('vfx-Torus-1.15,0.1,8,48', () => new THREE.TorusGeometry(1.15, 0.1, 8, 48)), fire(pal.core, 0.95));
      ring.add(band, inner);
      ring.rotation.x = -Math.PI / 2;
      const catchLen = life * 0.3;
      this.push(ring, life * 0.3 + 0.5, (obj, _dt, k) => {
        const t = k * (life * 0.3 + 0.5);
        const m = me();
        if (t < catchLen) {
          // Glued under their feet, squashing as it takes the weight.
          obj.position.set(m.pos.x, m.y - 0.1, m.pos.z);
          const sq = Math.sin((t / catchLen) * Math.PI);
          obj.scale.set(1 + sq * 0.35, 1 + sq * 0.35, 1 - sq * 0.5);
        } else {
          // Sprung: it snaps tight and bursts away.
          const u = (t - catchLen) / 0.5;
          obj.scale.setScalar(1 + u * 1.6);
          setOpacity(obj, 1 - u);
        }
      });
      this.embers(f.pos.x, f.y, f.pos.z, 30, 5, 0.7, pal.spark);
      // A spray trail on the launch.
      this.push(new THREE.Object3D(), life, (_obj, _dt, k) => {
        const m = me();
        if (k > 0.3 && Math.random() < 0.5) this.embers(m.pos.x, m.y + 0.4, m.pos.z, 3, 1.8, 0.45, pal.spark);
      });
    }
  }

  /** Back on the deck: a landing burst in their colours. */
  private clutchLand(world: WorldState, id: number): void {
    const f = world.fighters[id];
    if (!f) return;
    const pal = paletteOf(f.element);
    const ring = new THREE.Mesh(sharedGeo('vfx-Ring-0.5,0.62,64', () => new THREE.RingGeometry(0.5, 0.62, 64)), fire(pal.mid, 0.8));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(f.pos.x, 0.06, f.pos.z);
    this.push(ring, 0.5, (obj, _dt, k) => { obj.scale.setScalar(1 + k * 4); setOpacity(obj, 1 - k); });
    if (f.element === 'earth') this.rubble(f.pos.x, 0.05, f.pos.z, 10);
    this.embers(f.pos.x, 0.3, f.pos.z, 26, 4.5, 0.6, pal.spark);
  }

  // ------------------------------------------------------------------ //
  // transient effects
  // ------------------------------------------------------------------ //

  // push() and embers() are PUBLIC because Vfx satisfies EffectContext: the
  // per-ability effect builders in ./effects are free functions handed this
  // instance, and these two calls are the entire surface they are allowed.
  push(object: THREE.Object3D, life: number, update: Transient['update']): void {
    this.group.add(object);
    this.transients.push({ object, age: 0, life, update });
  }

  /** Spark shower: hot streaking particles with gravity, drag and a floor. */
  embers(
    x: number,
    y: number,
    z: number,
    count: number,
    speed: number,
    life: number,
    color = 0xffa348,
  ): void {
    emit.sparks(this.particles, x, y, z, count, speed, life, color);
  }

  /**
   * Impact: a short real light, a hot flash, then what the element is MADE of
   * thrown off the hit — flame and smoke, spray and mist, dust and chips, or
   * streaks and bent air — plus a ring of distortion that sells the weight.
   */
  private impact(x: number, y: number, z: number, color: number, damage: number, element: ElementId = 'fire'): void {
    const scale = THREE.MathUtils.clamp(0.55 + damage / 26, 0.55, 2.3);
    const p = paletteOf(element);
    const ps = this.particles;

    emit.flashLight(this, x, y, z, color, 45 * scale, 0.3, 11);
    emit.fireFlash(ps, x, y, z, 0.7 * scale, 0.14, element === 'earth' ? 0xfff0d8 : p.core);
    emit.shockRing(ps, x, 0.08, z, 0.9 * scale, 0.35, element === 'air' ? 0xffffff : color, element === 'air' ? 0.12 : 0.3);

    switch (element) {
      case 'fire':
        emit.flames(ps, x, y, z, Math.round(5 + damage * 0.35), 0.15 * scale, { speed: 3 * scale, rise: 1.4, size: 0.45 * scale, life: 0.4 });
        emit.smoke(ps, x, y + 0.2, z, Math.round(2 + damage * 0.12), 0.2, { size: 0.6 * scale, rise: 1.2, speed: 0.6, life: 1.3, alpha: 0.6, delay: 0.08 });
        break;
      case 'water':
        emit.spray(ps, x, y, z, Math.round(10 + damage * 0.6), 4 + damage * 0.05, p.spark, { size: 0.09 * scale });
        break;
      case 'earth':
        emit.dust(ps, x, Math.max(0.05, y - 0.6), z, Math.round(4 + damage * 0.2), 0.3 * scale, { size: 0.7 * scale, speed: 1.6, rise: 0.5, life: 1.2, alpha: 0.6 });
        emit.debris(ps, x, y, z, Math.round(5 + damage * 0.3), 5 + damage * 0.05, 0x7a5a3a, { size: 0.12 * scale });
        break;
      case 'air':
        this.windTmp.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
        emit.windStreaks(ps, x, y, z, this.windTmp, Math.round(10 + damage * 0.4), 9, 0.5 * scale, 0.8 * scale, 0.3, 0.45);
        emit.floorKick(ps, x, z, null, 6, 0.5 * scale);
        break;
    }
    // Anime contact: cross flash, spiky burst, star glints and speed lines in
    // place of the old round sparks, plus what the element is made of.
    celHit(ps, x, y, z, THREE.MathUtils.clamp(0.6 + damage / 30, 0.6, 2), element);
    if (element === 'water') celDrops(ps, x, y, z, Math.round(6 + damage * 0.3), 4, p.mid, { size: 0.1 * scale });
    else if (element === 'earth') celPuffs(ps, x, Math.max(0.2, y - 0.5), z, Math.round(3 + damage * 0.1), 0.3 * scale, 0xcbb592, { size: 0.6 * scale, speed: 1.8, life: 0.8 });
    else if (element === 'fire') starBurst(ps, x, y, z, Math.round(3 + damage * 0.15), 5, p.spark, 0.16, 0.45);
  }

  private blockSpark(x: number, y: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const ring = new THREE.Mesh(sharedGeo('vfx-Torus-0.44,0.06,10,64', () => new THREE.TorusGeometry(0.44, 0.06, 10, 64)), fire(0xa8d4ff, 0.95));
    ring.rotation.x = Math.PI / 2;
    group.add(ring);

    // A hexagonal plate flashing on: the "guard held" read.
    const plate = new THREE.Mesh(sharedGeo('vfx-Circle-0.55,6', () => new THREE.CircleGeometry(0.55, 6)), fire(0x6aa8ff, 0.35));
    group.add(plate);

    this.push(group, 0.3, (obj, _dt, k) => {
      obj.scale.setScalar(1 + k * 1.5);
      setOpacity(obj, 1 - k);
    });

    this.embers(x, y, z, 7, 3.2, 0.5, 0xbcdcff);
  }

  /**
   * A timed-block PARRY on a projectile: a bright guard plate snapping shut,
   * a shockwave ring, and a shower of sparks THROWN along the deflect
   * direction — so the eye follows the shot off to the side as it tumbles away.
   */
  private deflectBurst(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    element: ElementId,
  ): void {
    const p = paletteOf(element);
    const group = new THREE.Group();
    group.position.set(x, y, z);

    // The guard plate, facing back down the incoming line, flaring white.
    const plate = new THREE.Mesh(sharedGeo('vfx-Circle-0.7,6', () => new THREE.CircleGeometry(0.7, 6)), fire(0xffffff, 0.7));
    plate.lookAt(x - dirX, y, z - dirZ);
    group.add(plate);

    const rim = new THREE.Mesh(sharedGeo('vfx-Torus-0.62,0.08,8,22', () => new THREE.TorusGeometry(0.62, 0.08, 8, 22)), fire(0xdfefff, 0.95));
    rim.lookAt(x - dirX, y, z - dirZ);
    group.add(rim);

    group.add(new THREE.PointLight(0xdfefff, 34, 10, 2));

    this.push(group, 0.3, (obj, _dt, k) => {
      obj.scale.setScalar(1 + k * 1.7);
      obj.traverse((child) => {
        if (child instanceof THREE.PointLight) child.intensity = 34 * (1 - k);
      });
      setOpacity(obj, (1 - k) * (1 - k));
    });

    // Sparks flung ALONG the deflect direction: a directional streak, not a
    // spherical puff — this is the "knocked aside" read.
    emit.sparks(this.particles, x, y, z, 18, 12, 0.5, 0xffffff, {
      dir: this.windTmp.set(dirX, 0.25, dirZ).normalize(), spread: 0.35, gravity: 7, drag: 2.4, size: 0.1, stretch: 1,
    });

    // A brighter tint of the element to keep it feeling like the same shot.
    this.embers(x, y, z, 6, 2.4, 0.5, p.spark);
  }

  /**
   * A timed-block PARRY on a melee/instant hit: a hard guard-plate flash and a
   * sharp ring. No thrown body (there is nothing to deflect), so the flash
   * carries the whole read.
   */
  private parryFlash(x: number, y: number, z: number, yaw: number): void {
    const group = new THREE.Group();
    group.position.set(x,y,z); group.rotation.y=-yaw;
    const core=new THREE.Mesh(sharedGeo('vfx-Sphere-0.12,20,12', () => new THREE.SphereGeometry(0.12,20,12)),fire(0xffffff,1));group.add(core);
    // A luminous shield rim opens toward the incoming strike, then splits into sweeping arcs.
    for(let i=0;i<3;i++) {
      const arc=new THREE.Mesh(new THREE.TorusGeometry(0.48+i*0.14,0.025,8,64,Math.PI*1.55),fire(i===0?0xffffff:0x66e8ff,0.8-i*0.12));
      arc.rotation.z=i*2.1;arc.position.z=-0.2-i*0.045;arc.userData.arc=i+1;group.add(arc);
    }
    for(let i=0;i<8;i++) {
      const angle=i/8*Math.PI*2;
      const curve=new THREE.QuadraticBezierCurve3(new THREE.Vector3(Math.cos(angle)*0.22,Math.sin(angle)*0.22,-0.24),
        new THREE.Vector3(Math.cos(angle+0.15)*0.8,Math.sin(angle+0.15)*0.8,-0.34),
        new THREE.Vector3(Math.cos(angle+0.25)*1.15,Math.sin(angle+0.25)*1.15,-0.08));
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve,16,0.012,5,false),fire(i%2?0xffd69a:0xb5f8ff,0.85)));
    }
    const light=new THREE.PointLight(0x8ceaff,36,8,2);group.add(light);
    this.push(group,0.46,(obj,dt,k)=>{
      const expand=1-Math.pow(1-k,3);obj.scale.setScalar(0.55+expand*1.15);
      for(const child of obj.children) if(child.userData.arc) child.rotation.z+=dt*(child.userData.arc%2?3:-3);
      core.scale.setScalar(Math.max(0.01,1-k*5));light.intensity=36*Math.pow(1-k,3);
      setOpacity(obj,Math.pow(1-k,1.7));
    });
    const ground=new THREE.Mesh(sharedGeo('vfx-Ring-0.5,0.54,64', () => new THREE.RingGeometry(0.5,0.54,64)),fire(0x7ceaff,0.55));
    ground.rotation.x=-Math.PI/2;ground.position.set(x,0.045,z);
    this.push(ground,0.4,(obj,_dt,k)=>{obj.scale.setScalar(0.7+k*3);setOpacity(obj,1-k)});
    this.embers(x,y,z,24,5.5,0.5,0xb5f8ff);
  }

  private muzzleFlash(x: number, y: number, z: number, color: number): void {
    emit.fireFlash(this.particles, x, y, z, 0.35, 0.12, FIRE_CORE);
    emit.fireFlash(this.particles, x, y, z, 0.6, 0.16, color);
  }

  private puff(x: number, y: number, z: number, color: number): void {
    emit.fireFlash(this.particles, x, y, z, 0.5, 0.16, color);
    emit.mist(this.particles, x, y, z, 3, 0.15, 0xd8d4cc, 0.8, 0.5, 0.5);
    this.embers(x, y, z, 5, 1.8, 0.6);
  }

  /** Landing dust: a low puff kicked out from the feet. */
  private dust(x: number, z: number): void {
    emit.floorKick(this.particles, x, z, null, 7, 0.3);
  }

  /**
   * Forked lightning. A jagged polyline with branches reads as a discharge;
   * a straight cylinder reads as a laser, which is the wrong weapon entirely.
   */
  private lightning(
    x: number,
    z: number,
    y: number,
    yaw: number,
    range: number,
    color: number,
    bodyColor = FIRE_MID,
  ): void {
    const dir = yawToDir(yaw);
    const right = { x: -dir.z, z: dir.x };
    const group = new THREE.Group();

    const jaggedPath = (length: number, jitter: number, segments: number): THREE.Vector3[] => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        // Pin the endpoints so the bolt starts at the hand and ends on target.
        const wobble = i === 0 || i === segments ? 0 : jitter;
        const side = (Math.random() - 0.5) * wobble;
        const lift = (Math.random() - 0.5) * wobble;
        pts.push(
          new THREE.Vector3(
            x + dir.x * length * t + right.x * side,
            y + 1.3 + lift,
            z + dir.z * length * t + right.z * side,
          ),
        );
      }
      return pts;
    };

    const addBolt = (pts: THREE.Vector3[], radius: number, c: number, opacity: number): void => {
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.2);
      const geo = new THREE.TubeGeometry(curve, pts.length * 3, radius, 5, false);
      group.add(new THREE.Mesh(geo, fire(c, opacity)));
    };

    const main = jaggedPath(range, 0.85, 14);
    addBolt(main, 0.4, color, 0.28); // corona
    addBolt(main, 0.17, bodyColor, 0.6); // body
    addBolt(main, 0.07, 0xffffff, 1); // white-hot core

    // Branches peeling off the main channel.
    for (let b = 0; b < 4; b++) {
      const from = main[3 + Math.floor(Math.random() * (main.length - 6))];
      const pts: THREE.Vector3[] = [from.clone()];
      let p = from.clone();
      const drift = new THREE.Vector3(
        dir.x * 0.5 + (Math.random() - 0.5) * 1.5,
        (Math.random() - 0.4) * 1.2,
        dir.z * 0.5 + (Math.random() - 0.5) * 1.5,
      );
      for (let s = 0; s < 4; s++) {
        p = p
          .clone()
          .add(drift)
          .add(new THREE.Vector3((Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.7));
        pts.push(p.clone());
      }
      addBolt(pts, 0.05, 0xdbeaff, 0.75);
    }

    const light = new THREE.PointLight(0xbcd8ff, 90, 40, 2);
    light.position.set(x + dir.x * range * 0.3, y + 1.4, z + dir.z * range * 0.3);
    group.add(light);

    this.push(group, 0.26, (obj, _dt, k) => {
      // Strobe rather than fade — a discharge is not a dimmer switch.
      const flicker = k < 0.7 ? (Math.random() > 0.25 ? 1 : 0.35) : 1 - (k - 0.7) / 0.3;
      obj.traverse((child) => {
        if (child instanceof THREE.PointLight) child.intensity = 90 * flicker * (1 - k);
      });
      setOpacity(obj, flicker * (1 - k * 0.6));
    });

    this.embers(x + dir.x * range * 0.25, y + 1.3, z + dir.z * range * 0.25, 14, 5, 0.7, 0xcfe4ff);
  }

  /**
   * The Water Whip's sweep. A curved ribbon that travels through the cone over
   * the first third of its life, leaving the full arc glowing behind it — so
   * the player can see exactly how wide the lash was and where it stopped.
   *
   * This has to be readable at a glance: the whip is instant, so the visual is
   * the ONLY information the other player gets about what just hit them.
   */
  private lash(
    x: number,
    y: number,
    z: number,
    yaw: number,
    range: number,
    halfAngle: number,
    element: ElementId,
  ): void {
    const p = paletteOf(element);
    const group = new THREE.Group();
    group.position.set(x, y + 1.15, z);
    // The sim's yaw convention: see vec.yawToDir. Ring geometry starts at +X,
    // so rotate the swept wedge to sit centred on the facing.
    group.rotation.y = -yaw + Math.PI / 2;

    // The swept area, drawn once and faded — the "where it reached" read.
    const sweepGeo = new THREE.RingGeometry(range * 0.28, range, 3, 14, -halfAngle, halfAngle * 2);
    sweepGeo.rotateX(-Math.PI / 2);
    const sweep = new THREE.Mesh(sweepGeo, fire(p.glow, 0.22));
    sweep.name = 'sweep';
    group.add(sweep);

    // The lash itself: a narrow bright band that runs across the wedge.
    const bandGeo = new THREE.RingGeometry(range * 0.3, range * 0.98, 3, 4, 0, halfAngle * 0.34);
    bandGeo.rotateX(-Math.PI / 2);
    const band = new THREE.Mesh(bandGeo, fire(p.core, 0.9));
    band.name = 'band';
    group.add(band);

    group.add(new THREE.PointLight(p.glow, 16, range * 1.2, 2));

    this.push(group, 0.3, (obj, _dt, k) => {
      // The band travels one side of the arc to the other, then the whole
      // wedge fades.
      const travel = Math.min(1, k / 0.55);
      obj.rotation.z = 0;
      const swept = obj.getObjectByName('band');
      if (swept) swept.rotation.y = halfAngle - travel * (halfAngle * 2 - halfAngle * 0.34);
      obj.traverse((child) => {
        if (child instanceof THREE.PointLight) child.intensity = 16 * (1 - k);
      });
      setOpacity(obj, (1 - k) * (1 - k * 0.4));
    });

    // Droplets flung off the tip of the lash.
    const dir = yawToDir(yaw);
    this.embers(x + dir.x * range * 0.7, y + 1.15, z + dir.z * range * 0.7, 9, 3.2, 0.55, p.spark);
  }

  /**
   * A projectile breaking apart where it landed (Boulder Toss). The ring is
   * drawn at the burst's TRUE radius, so what you see is what catches you.
   */
  private shatterBurst(
    x: number,
    y: number,
    z: number,
    radius: number,
    element: ElementId,
  ): void {
    const p = paletteOf(element);

    const ringGeo = sharedGeo('vfx-Ring-0.7,1.0,28-flat', () => new THREE.RingGeometry(0.7, 1.0, 28).rotateX(-Math.PI / 2));
    const ring = new THREE.Mesh(ringGeo, glow(p.mid, 0.6));
    ring.position.set(x, 0.06, z);
    this.push(ring, 0.36, (obj, _dt, k) => {
      const eased = 1 - Math.pow(1 - k, 2.2);
      obj.scale.setScalar((radius * eased) / 0.85);
      setOpacity(obj, (1 - k) * 0.6);
    });

    this.rubble(x, Math.min(y, 1.2), z, 14);
    this.elementBurst(x, 0.5, z, radius * 0.5, element, 1);
  }

  /**
   * What an element is MADE of, thrown off a burst: flame and smoke, spray and
   * mist, dust and chips, or streaks. Shared by the generic AoE paths.
   */
  private elementBurst(x: number, y: number, z: number, radius: number, element: ElementId, power: number): void {
    const ps = this.particles;
    const p = paletteOf(element);
    switch (element) {
      case 'fire':
        emit.flames(ps, x, y, z, Math.round(14 * power), radius * 0.3, { speed: radius * 3, rise: 1.2, size: 0.6 + radius * 0.15, life: 0.45 });
        emit.smoke(ps, x, y + 0.3, z, Math.round(6 * power), radius * 0.4, { size: 0.9 + radius * 0.2, rise: 1.4, speed: 0.6, life: 1.8, delay: 0.12 });
        emit.sparks(ps, x, y, z, Math.round(16 * power), 8, 0.8, p.spark);
        break;
      case 'water':
        emit.spray(ps, x, y, z, Math.round(26 * power), 3 + radius, p.spark, { size: 0.09 });
        emit.glints(ps, x, y, z, Math.round(10 * power), 5);
        break;
      case 'earth':
        emit.dust(ps, x, Math.max(0.1, y - 0.3), z, Math.round(10 * power), radius * 0.5, { size: 1.0 + radius * 0.2, speed: radius * 1.2, rise: 0.4, life: 1.6, alpha: 0.6 });
        emit.debris(ps, x, y, z, Math.round(18 * power), 5 + radius, 0x6e5238, { size: 0.12, life: 1.1 });
        break;
      case 'air':
        emit.floorKick(ps, x, z, null, Math.round(18 * power), radius * 0.6);
        emit.shockRing(ps, x, y, z, radius, 0.35, 0xffffff, 0.12);
        break;
    }
  }

  // ------------------------------------------------------------------ //
  // earth walls
  // ------------------------------------------------------------------ //

  /**
   * Earth Walls are persistent objects, so they are synced by id like
   * projectiles. They rise out of the floor on spawn and crack visibly as they
   * take damage — the player has to be able to judge whether cover will hold.
   */
  private syncWalls(world: WorldState, elapsed: number): void {
    const alive = new Set<number>();

    for (const o of world.obstacles) {
      alive.add(o.id);
      let obj = this.walls.get(o.id);

      if (!obj) {
        obj = new THREE.Group();
        // Three uneven slabs rather than one box: it should look torn out of
        // the ground, not placed there.
        for (let i = 0; i < 3; i++) {
          const t = (i - 1) / 1;
          const w = o.halfWidth * (0.42 - Math.abs(t) * 0.08);
          const h = o.height * (i === 1 ? 1 : 0.82);
          const slab = new THREE.Mesh(
            loft(
              [
                { y: 0, w, d: o.thickness * 0.6 },
                { y: h * 0.55, w: w * 0.95, d: o.thickness * 0.5 },
                { y: h, w: w * 0.72, d: o.thickness * 0.36 },
              ],
              5,
            ),
            sandstone(i === 1 ? 0x86735c : 0x6f6051),
          );
          slab.position.x = t * o.halfWidth * 0.62;
          slab.rotation.y = (i - 1) * 0.12;
          slab.castShadow = true;
          slab.receiveShadow = true;
          obj.add(slab);
        }

        obj.userData.bornAt = elapsed;
        this.walls.set(o.id, obj);
        this.group.add(obj);
      }

      obj.position.set(o.pos.x, o.y ?? 0, o.pos.z);
      // The slab stands ACROSS the caster's facing, matching the sim.
      obj.rotation.y = -o.yaw;

      // Rise out of the ground over the first 0.22s.
      const age = elapsed - (obj.userData.bornAt as number);
      const rise = THREE.MathUtils.clamp(age / 0.22, 0, 1);
      // Damage state drives how far it sinks back and how dark it reads.
      const integrity = Math.max(0, o.hp / o.maxHp);
      obj.scale.set(1, rise * (0.45 + integrity * 0.55), 1);

      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          const mat = child.material as THREE.MeshToonMaterial;
          // Cracked stone glows faintly along the fracture as it fails.
          mat.emissive?.setHex(integrity < 0.4 ? 0x3a1a08 : 0x000000);
        }
      });
    }

    for (const [id, obj] of this.walls) {
      if (alive.has(id)) continue;
      this.retire(obj);
      this.walls.delete(id);
    }
  }

  // ------------------------------------------------------------------ //
  // persistent per-fighter states
  // ------------------------------------------------------------------ //

  /** Air Shield: a faceted bubble, visible only while it is actually up. */
  private syncShields(world: WorldState, elapsed: number): void {
    world.fighters.forEach((f, i) => {
      const active = f.reflecting;
      const existing = this.shields[i];

      if (!active) {
        if (existing) {
          this.retire(existing);
          this.shields[i] = null;
        }
        return;
      }

      let shield = existing;
      if (!shield) {
        const p = paletteOf('air');
        shield = new THREE.Group();

        const bubble = new THREE.Mesh(sharedGeo('vfx-Icosahedron-1.25,3', () => new THREE.IcosahedronGeometry(1.25, 3)), fire(p.mid, 0.16));
        bubble.name = 'bubble';
        shield.add(bubble);

        // Orbiting rings sell it as spinning air rather than a static dome.
        [0, 1, 2].forEach((r) => {
          const ring = new THREE.Mesh(sharedGeo('vfx-Torus-1.2,0.03,10,64', () => new THREE.TorusGeometry(1.2, 0.03, 10, 64)), fire(p.core, 0.5));
          ring.name = `ring${r}`;
          shield!.add(ring);
        });

        this.shields[i] = shield;
        this.group.add(shield);
      }

      shield.position.set(f.pos.x, f.y + 1.0, f.pos.z);
      const bubble = shield.getObjectByName('bubble');
      if (bubble) bubble.scale.setScalar(1 + Math.sin(elapsed * 16) * 0.05);
      shield.children.forEach((child, idx) => {
        if (child.name.startsWith('ring')) {
          child.rotation.set(elapsed * (2 + idx), elapsed * (1.4 + idx * 0.8), idx * 1.1);
        }
      });
    });
  }

  /** Frost stacks: shards clinging to a fighter, one per stack. */
  private syncFrost(world: WorldState, elapsed: number): void {
    world.fighters.forEach((f, i) => {
      const stacks = f.frostStacks;
      const existing = this.frost[i];

      if (stacks <= 0) {
        if (existing) {
          this.retire(existing);
          this.frost[i] = null;
        }
        return;
      }

      let group = existing;
      if (!group || group.children.length !== stacks) {
        if (group) {
          this.retire(group);
        }
        const p = paletteOf('water');
        group = new THREE.Group();
        for (let s = 0; s < stacks; s++) {
          const shard = new THREE.Mesh(sharedGeo('vfx-Octahedron-0.17,0', () => new THREE.OctahedronGeometry(0.17, 0)), fire(p.core, 0.85));
          const a = (s / Math.max(stacks, 1)) * Math.PI * 2;
          shard.position.set(Math.cos(a) * 0.45, 0.9 + s * 0.28, Math.sin(a) * 0.45);
          shard.scale.set(0.7, 1.6, 0.7);
          group.add(shard);
        }
        this.frost[i] = group;
        this.group.add(group);
      }

      group.position.set(f.pos.x, f.y, f.pos.z);
      group.rotation.y = elapsed * 1.2;
    });
  }

  // ------------------------------------------------------------------ //
  // new one-shot effects
  // ------------------------------------------------------------------ //

  /** Two shots annihilating. Deliberately loud — it is a real event. */
  private clash(x: number, y: number, z: number, a: ElementId, b: ElementId): void {
    const pa = paletteOf(a);
    const pb = paletteOf(b);

    const group = new THREE.Group();
    group.position.set(x, y, z);

    const flash = new THREE.Mesh(sharedGeo('vfx-Icosahedron-0.42,3', () => new THREE.IcosahedronGeometry(0.42, 3)), fire(0xffffff, 1));
    group.add(flash);

    // One expanding shell per element, so a fire/water clash shows both.
    [pa, pb].forEach((p, i) => {
      const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6 + i * 0.14, 3), fire(p.glow, 0.5));
      shell.name = `shell${i}`;
      group.add(shell);
    });

    group.add(new THREE.PointLight(pa.glow, 46, 12, 2));

    this.push(group, 0.38, (obj, _dt, k) => {
      obj.scale.setScalar(1 + k * 2.6);
      obj.traverse((child) => {
        if (child instanceof THREE.PointLight) child.intensity = 46 * (1 - k);
      });
      setOpacity(obj, (1 - k) * (1 - k));
    });

    // A flat ring marks the plane where they met.
    const ringGeo = new THREE.RingGeometry(0.22, 0.34, 20);
    const ring = new THREE.Mesh(ringGeo, fire(0xffffff, 0.8));
    ring.position.set(x, y, z);
    ring.lookAt(0, y, 0);
    this.push(ring, 0.3, (obj, _dt, k) => {
      obj.scale.setScalar(1 + k * 6);
      setOpacity(obj, 1 - k);
    });

    this.embers(x, y, z, 16, 5.5, 0.7, pa.spark);
    this.embers(x, y, z, 16, 5.5, 0.7, pb.spark);
  }

  /**
   * The ropes taking a body.
   *
   * Three rings snapping outward along the rail, plus sparks — enough to read
   * as "the rail threw you back" from across the deck, which matters because
   * the side boundary now behaves completely differently from the short ends.
   * The flex scales with arrival speed, so a scuff and a slam do not look alike.
   */
  private railFlex(x: number, y: number, z: number, speed: number): void {
    const weight = Math.min(1, speed / 22);
    const group = new THREE.Group();
    group.position.set(x, y + 1.1, z);
    // Facing inboard, so the rings splash along the rope line rather than
    // through the deck.
    group.rotation.y = x > 0 ? -Math.PI / 2 : Math.PI / 2;

    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.5 + i * 0.22, 0.05, 10, 64),
        fire(0xffe6c2, 0.5 - i * 0.12),
      );
      ring.position.y = (i - 1) * 0.62;
      ring.rotation.y = Math.PI / 2;
      group.add(ring);
    }

    this.push(group, 0.3, (obj, _dt, k) => {
      obj.scale.set(1 + k * (0.6 + weight * 2.4), 1 + k * 0.5, 1);
      setOpacity(obj, (1 - k) * (0.4 + weight * 0.6));
    });
    this.embers(x, y + 1.1, z, Math.round(4 + weight * 14), 3 + weight * 4, 0.6, 0xffd9a0);
  }

  private reflectFlash(x: number, y: number, z: number): void {
    const p = paletteOf('air');
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const disc = new THREE.Mesh(sharedGeo('vfx-Circle-0.7,6', () => new THREE.CircleGeometry(0.7, 6)), fire(p.mid, 0.6));
    group.add(disc);
    const rim = new THREE.Mesh(sharedGeo('vfx-Torus-0.7,0.06,10,64', () => new THREE.TorusGeometry(0.7, 0.06, 10, 64)), fire(p.core, 0.95));
    group.add(rim);

    this.push(group, 0.28, (obj, _dt, k) => {
      obj.scale.setScalar(0.6 + k * 1.5);
      setOpacity(obj, 1 - k);
    });
    this.embers(x, y, z, 10, 4, 0.5, p.spark);
  }

  /**
   * Ground shockwave for Seismic Slam and Quake Column. Expands to the
   * ability's TRUE radius, so what you see is exactly what hits you.
   */
  private shockwave(x: number, z: number, radius: number, element: ElementId, ultimate: boolean): void {
    const p = paletteOf(element);

    const ringGeo = sharedGeo('vfx-shock-ring', () => new THREE.RingGeometry(0.9, 1.25, 48).rotateX(-Math.PI / 2));
    const ringAlpha = element === 'earth' ? 0.18 : 0.45;
    const ring = new THREE.Mesh(ringGeo, glow(p.mid, ringAlpha));
    ring.position.set(x, 0.06, z);
    this.push(ring, ultimate ? 0.75 : 0.45, (obj, _dt, k) => {
      // Ease out, so the leading edge is fast then settles at the real radius.
      const eased = 1 - Math.pow(1 - k, 2.2);
      obj.scale.setScalar((radius * eased) / 1.1);
      setOpacity(obj, (1 - k) * ringAlpha);
    });
    emit.flashLight(this, x, 1.2, z, element === 'earth' ? 0xffd9a0 : p.glow, ultimate ? 70 : 35, 0.3, radius * 2.5);
    // A wall of whatever the ground is made of, thrown out with the wave.
    const puffs = ultimate ? 16 : 10;
    for (let i = 0; i < puffs; i++) {
      const a = (i / puffs) * Math.PI * 2 + Math.random() * 0.3;
      const px = x + Math.cos(a) * radius * 0.25, pz = z + Math.sin(a) * radius * 0.25;
      if (element === 'water') {
        emit.mist(this.particles, px, 0.15, pz, 2, 0.3, 0xd8f6ff, radius * 2, 1.3, 1.0);
      } else if (element === 'fire') {
        emit.flames(this.particles, px, 0.2, pz, 2, 0.1, { dir: new THREE.Vector3(Math.cos(a), 0.1, Math.sin(a)), speed: radius * 3, spread: 0.2, rise: 0.4, size: 0.7, life: 0.4, flat: true });
      } else if (element === 'air') {
        emit.floorKick(this.particles, px, pz, new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), 2, 0.4);
      } else {
        emit.dust(this.particles, px, 0.2, pz, 3, 0.3, { size: 1.5, speed: radius * 2.3, rise: 0.45, life: 1.7, alpha: 0.6 });
      }
    }

    // What the wave leaves on the floor.
    const mark = { fire: 'scorch', water: 'splash', earth: 'crack', air: 'swirl' } as const;
    decal(this, mark[element], x, z, radius * 0.6, { life: ultimate ? 2.6 : 1.6 });
    if (element === 'water') decal(this, 'puddle', x, z, radius * 0.45, { life: 2.4 });

    // Slabs of ground heaved up around the caster: only earth moves earth.
    const shards = element !== 'earth' ? 0 : ultimate ? 26 : 12;
    for (let i = 0; i < shards; i++) {
      const a = (i / shards) * Math.PI * 2 + Math.random() * 0.2;
      const dist = radius * (ultimate ? 0.2 + Math.random() * 0.7 : 0.45 + Math.random() * 0.5);
      const slab = fxPool.mesh('vfx-slab', () => new THREE.ConeGeometry(1, 1, 5), `vfx-slab-${p.mid}`, () => matter(p.mid));
      const w = 0.32 + Math.random() * 0.3;
      slab.scale.set(w, 1.1 + Math.random() * 1.5, w);
      slab.position.set(x + Math.cos(a) * dist, -0.9, z + Math.sin(a) * dist);
      slab.rotation.set((Math.random() - 0.5) * 0.5, Math.random() * 3, (Math.random() - 0.5) * 0.5);
      slab.castShadow = true;
      const delay = (dist / radius) * 0.12;
      this.push(slab, ultimate ? 1.1 : 0.7, (obj, _dt, k) => {
        // Erupt, hang, then sink back into the floor.
        const local = Math.max(0, (k - delay) / (1 - delay));
        const up = local < 0.35 ? local / 0.35 : 1 - (local - 0.35) / 0.65;
        obj.position.y = -0.9 + up * 1.5;
      });
    }

    this.elementBurst(x, 0.4, z, radius * 0.5, element, ultimate ? 1.8 : 1);
  }

  /** Tidal Coil / Vacuum Vortex: a spiral showing which way it drags. */
  private vortex(x: number, z: number, radius: number, element: ElementId, inward: boolean): void {
    const p = paletteOf(element);
    const group = new THREE.Group();
    group.position.set(x, 0.1, z);

    // Stacked rings rotating opposite ways read unmistakably as a whirl.
    for (let i = 0; i < 5; i++) {
      const r = radius * (0.25 + i * 0.18);
      const ringGeo = new THREE.TorusGeometry(r, 0.09, 10, 64);
      ringGeo.rotateX(Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, fire(i % 2 ? p.mid : p.glow, 0.5));
      ring.position.y = i * 0.42;
      ring.userData.spin = (i % 2 ? 1 : -1) * (2 + i);
      ring.userData.baseY = i * 0.42;
      group.add(ring);
    }

    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.16, radius * 0.5, 3.4, 14, 1, true),
      fire(p.core, 0.22),
    );
    column.position.y = 1.7;
    group.add(column);

    group.add(new THREE.PointLight(p.glow, 40, radius * 1.5, 2));

    this.push(group, 0.85, (obj, dt, k) => {
      obj.children.forEach((child) => {
        const spin = child.userData.spin as number | undefined;
        if (spin !== undefined) {
          child.rotation.y += spin * dt * 2.2;
          const baseY = child.userData.baseY as number;
          // Rings climb for a pull, sink for a shove: the motion tells you
          // which direction you are about to go.
          child.position.y = baseY + (inward ? k * 1.5 : -k * 0.8);
        }
        if (child instanceof THREE.PointLight) child.intensity = 40 * (1 - k);
      });
      // A pull tightens; a shove blows outward.
      obj.scale.setScalar(inward ? 1 - k * 0.45 : 1 + k * 0.7);
      setOpacity(obj, (1 - k) * 0.9);
    });

    this.embers(x, 0.6, z, 30, inward ? 3 : 9, 1.0, p.spark);
  }

  /** Rock chips knocked off a wall, or the whole thing collapsing. */
  private rubble(x: number, y: number, z: number, count: number): void {
    const p = paletteOf('earth');
    emit.dust(this.particles, x, Math.max(0.1, y), z, Math.ceil(count / 3), 0.5, { size: 0.8, speed: 1.2, rise: 0.3, life: 1.2, alpha: 0.5 });
    for (let i = 0; i < count; i++) {
      const tone = Math.random() > 0.5 ? p.mid : p.glow;
      const chunk = fxPool.mesh('vfx-chunk', () => new THREE.TetrahedronGeometry(1, 0), `vfx-chunk-${tone}`, () => matter(tone));
      chunk.scale.setScalar(0.1 + Math.random() * 0.2);
      chunk.position.set(x + (Math.random() - 0.5) * 1.6, y + Math.random() * 1.2, z + (Math.random() - 0.5) * 0.6);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 4,
        1.5 + Math.random() * 3.5,
        (Math.random() - 0.5) * 4,
      );
      const spin = new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8);
      this.push(chunk, 0.9, (obj, dt, k) => {
        vel.y -= 16 * dt;
        obj.position.addScaledVector(vel, dt);
        if (obj.position.y < 0.08) {
          obj.position.y = 0.08;
          vel.y = Math.abs(vel.y) * 0.3;
          vel.x *= 0.6;
          vel.z *= 0.6;
        }
        obj.rotation.x += spin.x * dt;
        obj.rotation.y += spin.y * dt;
        if (k > 0.7) setOpacity(obj, (1 - k) / 0.3);
      });
    }
  }

  /** Healing Flow: motes rising up the body. */
  private healGlow(x: number, z: number): void {
    const p = paletteOf('water');
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const ringGeo = sharedGeo('vfx-Ring-0.55,0.75,24-flat', () => new THREE.RingGeometry(0.55, 0.75, 24).rotateX(-Math.PI / 2));
    const ring = new THREE.Mesh(ringGeo, fire(p.mid, 0.7));
    group.add(ring);

    this.push(group, 0.7, (obj, _dt, k) => {
      obj.position.y = k * 1.9;
      obj.scale.setScalar(1 - k * 0.35);
      setOpacity(obj, (1 - k) * 0.7);
    });
  }

  /** The third frost stack landing: the target is locked in place. */
  private freezeBurst(x: number, z: number): void {
    const p = paletteOf('water');
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    // A cage of ice spikes around the victim.
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.17, 1.0 + Math.random() * 0.7, 4), fire(p.core, 0.7));
      spike.position.set(Math.cos(a) * 0.72, 0.4, Math.sin(a) * 0.72);
      spike.rotation.z = -Math.cos(a) * 0.3;
      spike.rotation.x = Math.sin(a) * 0.3;
      group.add(spike);
    }

    this.push(group, 0.6, (obj, _dt, k) => {
      obj.scale.set(1, Math.min(1, k * 3.5), 1);
      setOpacity(obj, 1 - k * k);
    });

    this.embers(x, 1.0, z, 18, 4, 0.7, p.spark);
  }

  private ageTransients(dt: number): void {
    for (let i = this.transients.length - 1; i >= 0; i--) {
      const t = this.transients[i];
      t.age += dt;
      const k = t.age / t.life;

      if (k >= 1) {
        this.retire(t.object);
        this.transients.splice(i, 1);
        continue;
      }

      t.update(t.object, dt, k);
    }
  }
}

/* ------------------------------------------------------------------ */
/* projectile bodies — one silhouette per weapon                       */
/* ------------------------------------------------------------------ */

/**
 * The generic energy ball: white-hot core, coloured body, soft corona, tail.
 * Now reserved for the shots that genuinely are a ball of chi — Fire's palm
 * blast and anything without a bespoke shape — rather than being the default
 * every element fell back to.
 */
const plasmaBody = (radius: number, p: ElementPalette): THREE.Group => {
  const holder = new THREE.Group();

  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(radius * 0.5, 3), fire(p.core, 1));
  core.name = 'core';
  holder.add(core);

  const bodyShell = new THREE.Mesh(
    new THREE.IcosahedronGeometry(radius * 0.85, 3),
    fire(p.mid, 0.75),
  );
  bodyShell.name = 'body';
  holder.add(bodyShell);

  const corona = new THREE.Mesh(new THREE.IcosahedronGeometry(radius * 1.5, 3), fire(p.glow, 0.3));
  corona.name = 'corona';
  holder.add(corona);

  // Tapered tail so the shot reads as travelling, not floating.
  const tailGeo = new THREE.ConeGeometry(radius * 0.9, radius * 5.5, 6, 1, true);
  tailGeo.rotateX(-Math.PI / 2);
  tailGeo.translate(0, 0, radius * 2.75);
  const tail = new THREE.Mesh(tailGeo, fire(p.glow, 0.26));
  tail.name = 'tail';
  holder.add(tail);

  holder.add(new THREE.PointLight(p.glow, 14, 9, 2));
  return holder;
};

/**
 * Fire's jab: a needle of flame, not a ball. Long, thin and travelling fast, so
 * the two cheap chain steps look like jabs even before you count them.
 */
const windBody = (radius: number, _palette: ElementPalette, p: Projectile) => {
  const holder = new THREE.Group();
  const wide = p.body === 'crescent';
  for (let i=0;i<3;i++) {
    const points: THREE.Vector3[]=[];
    for(let j=0;j<9;j++){
      const t=j/8;
      points.push(new THREE.Vector3(wide ? (t-0.5)*2 : Math.sin(t*3+i)*0.16,
        0.09*Math.sin(t*5+i)+i*0.1,wide ? (t-0.5)**2*1.8+i*0.11 : t*2.5));
    }
    const line=fxPool.mesh('wind-'+p.body+'-'+i,
      ()=>new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),12,0.023,4,false),
      'wind-filament',()=>glow(0xd9ebec,0.50));
    holder.add(line);
  }
  holder.scale.setScalar(radius);
  // Growth is applied by syncProjectiles to the parent.
  const root=new THREE.Group();
  root.add(holder);
  return root;
};

const dartBody = (radius: number, p: ElementPalette): THREE.Group => {
  const holder = new THREE.Group();

  const spike = (r: number, len: number, color: number, opacity: number, name: string): void => {
    const geo = new THREE.ConeGeometry(r, len, 24, 8, true);
    // Point it FORWARD (-Z is the direction of travel after the holder yaw).
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -len * 0.28);
    const mesh = new THREE.Mesh(geo, fire(color, opacity));
    mesh.name = name;
    holder.add(mesh);
  };

  spike(radius * 1.35, radius * 8, p.glow, 0.22, 'corona');
  spike(radius * 0.85, radius * 6, p.mid, 0.55, 'body');
  spike(radius * 0.4, radius * 4.4, p.core, 1, 'core');

  holder.add(new THREE.PointLight(p.glow, 9, 7, 2));
  return holder;
};

/**
 * Air's crescent: a flat, curved blade lying edge-on to its flight path. Reads
 * as a slice of wind rather than a green fireball, and its flatness is honest —
 * these things fan apart sideways, which is exactly the mechanic.
 */
const crescentBody = (radius: number, p: ElementPalette): THREE.Group => {
  const holder = new THREE.Group();

  const blade = (r: number, tube: number, color: number, opacity: number, name: string): void => {
    // A partial torus: a bowed blade with its belly leading.
    const geo = new THREE.TorusGeometry(r, tube, 10, 64, Math.PI * 0.95);
    // Lie it flat, then face the open side backward.
    geo.rotateX(Math.PI / 2);
    geo.rotateY(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, fire(color, opacity));
    mesh.name = name;
    holder.add(mesh);
  };

  blade(radius * 2.4, radius * 0.5, p.glow, 0.2, 'corona');
  blade(radius * 2.1, radius * 0.3, p.mid, 0.5, 'body');
  blade(radius * 1.9, radius * 0.14, p.core, 0.9, 'core');

  holder.add(new THREE.PointLight(p.glow, 7, 6, 2));
  return holder;
};

/** Water's ice shard: a hard faceted spike, lit rather than glowing soft. */
const shardBody = (radius: number, p: ElementPalette): THREE.Group => {
  const holder = new THREE.Group();

  const spike = new THREE.Mesh(new THREE.OctahedronGeometry(radius, 0), new THREE.MeshPhysicalMaterial({color:0xaddef0,roughness:0.14,clearcoat:1,flatShading:true}));
  spike.name = 'core';
  spike.scale.set(0.62, 0.62, 2.3);
  holder.add(spike);

  const rime = new THREE.Mesh(new THREE.OctahedronGeometry(radius * 1.35, 0), fire(p.mid, 0.3));
  rime.name = 'body';
  rime.scale.set(0.7, 0.7, 2.0);
  holder.add(rime);

  const mist = new THREE.Mesh(new THREE.IcosahedronGeometry(radius * 1.5, 3), fire(p.glow, 0.16));
  mist.name = 'corona';
  holder.add(mist);

  holder.add(new THREE.PointLight(p.glow, 10, 7, 2));
  return holder;
};

/**
 * The ridden wave: nested curved sheets of water with a rolling foam lip.
 *
 * Local space points down -Z like every other directed effect here, so the
 * caller only ever sets `rotation.y = -yaw`. The arc wraps a little past the
 * rider on both sides — a flat wall read as a billboard being pushed along,
 * where a curl reads as something you are inside of.
 */
const waveBody = (p: ElementPalette): THREE.Group => {
  const holder = new THREE.Group();

  // Three sheets from a deep, wide back swell to a bright tight face.
  const sheets = [
    { radius: 3.5, height: 4.2, arc: 1.75, color: p.glow, opacity: 0.3, y: 2.0 },
    { radius: 3.0, height: 3.6, arc: 1.5, color: p.mid, opacity: 0.4, y: 1.75 },
    { radius: 2.5, height: 2.8, arc: 1.25, color: p.core, opacity: 0.5, y: 1.4 },
  ];

  for (const s of sheets) {
    // Cylinder theta runs from +Z, so an arc centred on PI faces -Z: forward.
    const geo = new THREE.CylinderGeometry(
      s.radius,
      s.radius * 0.72,
      s.height,
      16,
      1,
      true,
      Math.PI - s.arc / 2,
      s.arc,
    );
    const mesh = new THREE.Mesh(geo, liquid(s.opacity + 0.25));
    mesh.position.y = s.y;
    holder.add(mesh);
  }

  // The foam lip, curling forward over the top of the face.
  const lip = new THREE.Mesh(sharedGeo('vfx-Torus-2.7,0.34,10,64,1.5', () => new THREE.TorusGeometry(2.7, 0.34, 10, 64, 1.5)),
    fire(0xdff6ff, 0.55),
  );
  lip.rotation.x = Math.PI / 2;
  lip.rotation.z = Math.PI - 0.75;
  lip.position.y = 3.3;
  holder.add(lip);

  holder.add(new THREE.PointLight(p.glow, 26, 14, 2));
  return holder;
};

/**
 * Earth throws matter, not light: a lit, irregular chunk of rock with a faint
 * dust halo. Making this glow would read as a fireball with a brown tint, which
 * is exactly the trap the palette's `additive` flag exists to avoid.
 */
const boulderBody = (radius:number, _p:ElementPalette) => {
  const holder = new THREE.Group();
  const stone = boulder(radius);
  holder.add(stone);
  holder.userData.anim = (_obj:THREE.Object3D, dt:number) => {
    stone.rotation.x += dt*6;
    stone.rotation.z += dt*2;
  };
  return holder;
};

const baseOpacity = new WeakMap<THREE.Material, number>();

const setOpacity = (root: THREE.Object3D, opacity: number): void => {
  root.traverse((obj) => {
    const mat = (obj as THREE.Mesh).material as THREE.Material | undefined;
    if (!mat || Array.isArray(mat)) return;
    mat.transparent = true;
    if (!baseOpacity.has(mat)) baseOpacity.set(mat, mat.opacity);
    mat.opacity = baseOpacity.get(mat)! * opacity;
  });
};

const disposeTree = (root: THREE.Object3D): void => {
  root.traverse((obj) => {
    const withGeo = obj as THREE.Mesh;
    // Pooled meshes are reclaimed (not freed) by Vfx.retire; shared geometry never is.
    if (obj.userData.pooled) return;
    if (withGeo.geometry) withGeo.geometry.dispose();
    const mat = withGeo.material;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
};
