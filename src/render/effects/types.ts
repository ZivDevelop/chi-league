/**
 * PER-ABILITY EFFECTS.
 *
 * The renderer used to choose a visual from the EVENT TYPE alone: every `aoe`
 * drew earth slabs heaving out of the floor, every `beam` drew Fire's forked
 * lightning, every `vortex` drew the same stack of rings. With 33 abilities
 * across four elements that meant Water's Frost Nova erupted rock and Air's
 * Razor Gale fired a fire bolt.
 *
 * Effects are now looked up by ABILITY ID (see ./index), and anything without a
 * bespoke effect falls back to the old generic one. That fallback is what lets
 * this land ability by ability instead of as one enormous unlandable change.
 */
import * as THREE from 'three';
import type { Projectile, SimEvent } from '@/sim/types';
import type { ElementId } from '@/data/elements';
import type { ParticleSystem } from '../particles';
import type { RibbonTrails } from './ribbon';

/** The event variant carrying a given `type`. */
type EventOf<T extends SimEvent['type']> = Extract<SimEvent, { type: T }>;

/**
 * What an effect builder is allowed to do to the scene.
 *
 * Deliberately narrow: effects add transient objects and particles and nothing
 * else. They never read or write simulation state — the whole render layer is
 * strictly downstream of the sim, and this interface is where that is enforced.
 */
export interface EffectContext {
  /** The VFX root. Everything an effect adds must live under it. */
  readonly group: THREE.Group;
  /**
   * Adds a self-animating object for `life` seconds, then disposes it.
   * `update` is called every frame with the normalised age `k` in 0..1.
   */
  push(
    object: THREE.Object3D,
    life: number,
    update: (object: THREE.Object3D, dt: number, k: number) => void,
  ): void;
  /** The pooled GPU particle layer (see ./emitters for ready-made recipes). */
  readonly particles: ParticleSystem;
  /** Spark shower: hot streaking particles under gravity and drag. */
  embers(
    x: number,
    y: number,
    z: number,
    count: number,
    speed: number,
    life: number,
    color?: number,
  ): void;
  /** Pooled ribbon trails (see ./ribbon). Absent on contexts that draw none. */
  readonly ribbons?: RibbonTrails;
  /**
   * Floor height under a point, for effects placed OUTSIDE event handling
   * (projectile trails and ends, dashes, channels). Event-time effects are
   * lifted onto the floor by Vfx.consume and must not add it themselves.
   */
  groundAt?(x: number, z: number): number;
}

/** One frame of a dash, for `AbilityEffects.dash`. */
export interface DashFrame extends Anchor {
  fighter: number;
  dt: number;
  /** Seconds since the dash began. */
  t: number;
  /** True on the dash's first rendered frame. */
  first: boolean;
  /** Floor height under the dasher. */
  ground: number;
  /** The dasher's live position while the dash lasts, then undefined. */
  track: () => { x: number; y: number; z: number; yaw: number } | undefined;
}

/** One frame of a held cone, for `AbilityEffects.channel`. */
export interface ChannelFrame {
  fighter: number;
  element: ElementId;
  /** Stream origin at the hands. */
  ox: number;
  oy: number;
  oz: number;
  /** Unit aim direction (pitched). */
  dir: THREE.Vector3;
  range: number;
  /** Cone radius at full range. */
  radius: number;
  dt: number;
  elapsed: number;
  /** Seconds since the channel began. */
  t: number;
  ground: number;
}

/** Where a caster stands and faces, for effects built around the body. */
export interface Anchor {
  x: number;
  y: number;
  z: number;
  yaw: number;
  element: ElementId;
}

/**
 * One ability's visual overrides. Every field is optional — an ability supplies
 * only the events it wants to look different, and the rest stay generic.
 */
export interface AbilityEffects {
  arc?: (ctx: EffectContext, e: EventOf<'arc'>) => void;
  aoe?: (ctx: EffectContext, e: EventOf<'aoe'>) => void;
  vortex?: (ctx: EffectContext, e: EventOf<'vortex'>) => void;
  beam?: (ctx: EffectContext, e: EventOf<'beam'>) => void;
  shatter?: (ctx: EffectContext, e: EventOf<'shatter'>) => void;
  /** The windup, built once when the cast starts; lasts `seconds`. */
  cast?: (ctx: EffectContext, a: Anchor & { seconds: number }) => void;
  /** The moment it lets go. */
  release?: (ctx: EffectContext, a: Anchor) => void;
  /** Extra parts bolted onto a projectile's body when it spawns (in the body's frame, tail along +Z). */
  dress?: (holder: THREE.Group, p: Projectile) => void;
  /** Per frame while one of its projectiles is alive. */
  trail?: (ctx: EffectContext, p: Projectile, dt: number) => void;
  /** Per frame while its dash lasts. */
  dash?: (ctx: EffectContext, d: DashFrame) => void;
  /**
   * Per frame while its cone is held. Return true to REPLACE the generic
   * stream; anything else draws on top of it.
   */
  channel?: (ctx: EffectContext, c: ChannelFrame) => boolean | void;
  /** True to skip the generic windup telegraph (the `cast` hook draws its own). */
  ownWindup?: boolean;
  /** Where one of its projectiles vanished, for whatever reason. */
  end?: (ctx: EffectContext, x: number, y: number, z: number) => void;
}

const baseOpacity = new WeakMap<THREE.Material, number>();

/** Fades every material under `root` to `opacity`. */
export const setOpacity = (root: THREE.Object3D, opacity: number): void => {
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const mat = child.material as THREE.Material & { opacity: number };
    mat.transparent = true;
    if (!baseOpacity.has(mat)) baseOpacity.set(mat, mat.opacity);
    mat.opacity = baseOpacity.get(mat)! * opacity;
  });
};
