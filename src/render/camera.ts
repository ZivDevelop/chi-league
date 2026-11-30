import * as THREE from 'three';
import type { Fighter } from '@/sim/types';
import { yawToDir } from '@/sim/vec';

const OFFSET = {
  /** Distance behind the fighter. */
  back: 5.4,
  /** Height above the ground plane. */
  up: 2.5,
  /** Over-the-shoulder lateral nudge, so the fighter never covers the crosshair. */
  right: 0.95,
  /** Height of the point the camera looks at. */
  lookHeight: 1.5,
  /** How far ahead of the fighter the look target sits. */
  lookAhead: 6,
};

/**
 * AIM CONVERGENCE.
 *
 * The camera sits over the right shoulder, so its view line is the fighter's
 * aim line shifted `OFFSET.right` to the side. Firing straight down the rig's
 * yaw therefore sends the shot ~1u to the left of whatever is under the
 * crosshair — invisible on a fat flame cone, and the difference between a hit
 * and a miss on a hitscan bolt at 20 units.
 *
 * The fix is the same one a third-person shooter uses: turn the fighter by the
 * small angle that makes their shot pass through the point the crosshair is
 * actually over, at the distance that matters (the opponent's). It is a pure
 * function of the rig yaw and that distance, so there is no feedback loop
 * between where the camera looks and where the fighter faces.
 */
export const CONVERGE = { min: 6, max: 34 } as const;

export const aimConvergence = (targetDistance: number): number => {
  const d = Math.min(CONVERGE.max, Math.max(CONVERGE.min, targetDistance));
  return Math.atan2(OFFSET.right, d);
};

/**
 * Third-person over-shoulder camera.
 *
 * Position is smoothed but yaw is NOT — aim must feel instant, or every shot
 * lands where the camera used to be pointing.
 */
export class ArenaCamera {
  shakeIntensity = 0.38;
  readonly camera: THREE.PerspectiveCamera;

  private readonly desired = new THREE.Vector3();
  private readonly lookAt = new THREE.Vector3();
  private shake = 0;
  private shakeSeed = Math.random() * 1000;
  private initialised = false;
  /** Directional impact offset, in world units. Decays back to zero. */
  private readonly kick = { x: 0, z: 0 };
  /** Forward dolly push (toward the look target), in world units. Springs back. */
  private punch = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.1, 220);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Drops the smoothing so a new match snaps into place instead of flying in. */
  reset(): void {
    this.initialised = false;
    this.shake = 0;
    this.kick.x = 0;
    this.kick.z = 0;
    this.punch = 0;
  }

  /**
   * Slow orbit of the empty arena, used as the backdrop behind the menus —
   * a static shot behind a title screen looks like a crash.
   */
  orbit(elapsed: number): void {
    const angle = 1.2 + elapsed * 0.075;
    // An ELLIPTICAL orbit, matching the deck: a circular one either clipped
    // through the long ends or sat uselessly far off the sides.
    this.camera.position.set(
      Math.cos(angle) * 19,
      17 + Math.sin(elapsed * 0.19) * 1.5,
      Math.sin(angle) * 29,
    );
    this.camera.lookAt(0, 2.2, 0);
    this.initialised = false;
  }

  /** Adds an impact kick. Magnitude is in world units; it decays exponentially. */
  addShake(amount: number): void {
    this.shake = Math.min(0.35, this.shake + amount * this.shakeIntensity);
  }

  /**
   * A DIRECTIONAL kick, along the direction a hit travelled.
   *
   * Isotropic noise says "something happened"; a shove of the whole frame along
   * the hit says "that came from there and it went that way". It is the
   * difference between a rumble and a punch, and it costs one vector.
   */
  addKick(dirX: number, dirZ: number, amount: number): void {
    this.kick.x += dirX * amount * this.shakeIntensity;
    this.kick.z += dirZ * amount * this.shakeIntensity;
    const len = Math.hypot(this.kick.x, this.kick.z);
    // Clamped so a flurry of small hits cannot stack into a camera launch.
    if (len > 0.6) {
      this.kick.x = (this.kick.x / len) * 0.6;
      this.kick.z = (this.kick.z / len) * 0.6;
    }
  }

  /**
   * A brief forward dolly-punch toward the look target — the "you connected"
   * emphasis on a heavy landed hit or a parry. Springs back like the kick.
   * Positive pushes in; clamped so it can never bury the camera in the fighter.
   */
  addPunch(amount: number): void {
    this.punch = Math.min(0.4, this.punch + amount * this.shakeIntensity);
  }

  /**
   * `yaw` is the RIG yaw — the raw mouse heading, not the fighter's facing.
   * The fighter is turned slightly off it by aim convergence, and feeding that
   * corrected angle back into the camera would chase its own tail.
   */
  update(fighter: Fighter, x: number, z: number, yaw: number, dt: number, elapsed: number): void {
    const forward = yawToDir(yaw);
    const right = { x: -forward.z, z: forward.x };

    // Follow only part of the jump height: tracking it fully makes the arena
    // pump up and down, tracking none of it loses the fighter off the top.
    const rise = fighter.y * 0.55;

    this.desired.set(
      x - forward.x * OFFSET.back + right.x * OFFSET.right,
      OFFSET.up + rise,
      z - forward.z * OFFSET.back + right.z * OFFSET.right,
    );

    if (!this.initialised) {
      this.camera.position.copy(this.desired);
      this.initialised = true;
    } else {
      // Frame-rate independent exponential smoothing.
      const t = 1 - Math.exp(-18 * dt);
      this.camera.position.lerp(this.desired, t);
    }

    // The look target carries the SAME lateral offset as the camera position,
    // which makes the view direction exactly parallel to the rig yaw. That is
    // what lets aimConvergence be a closed-form correction instead of a guess:
    // the crosshair line is now the aim line displaced by a known constant.
    this.lookAt.set(
      x + forward.x * OFFSET.lookAhead + right.x * OFFSET.right,
      OFFSET.lookHeight + rise,
      z + forward.z * OFFSET.lookAhead + right.z * OFFSET.right,
    );
    this.camera.lookAt(this.lookAt);

    // The directional kick rides on top of the smoothed follow position and
    // springs back fast — a hit should displace the frame, not drag it.
    if (Math.abs(this.kick.x) + Math.abs(this.kick.z) > 0.0005) {
      this.camera.position.x += this.kick.x;
      this.camera.position.z += this.kick.z;
      const decay = Math.exp(-16 * dt);
      this.kick.x *= decay;
      this.kick.z *= decay;
    } else {
      this.kick.x = 0;
      this.kick.z = 0;
    }

    // Forward dolly-punch: shove the camera toward what it is looking at, then
    // let it spring back. Rides on top of the smoothed follow like the kick.
    if (this.punch > 0.0005) {
      this.camera.position.x += forward.x * this.punch;
      this.camera.position.z += forward.z * this.punch;
      this.punch *= Math.exp(-15 * dt);
    } else {
      this.punch = 0;
    }

    if (this.shake > 0.0005) {
      const s = this.shake;
      const t = elapsed * 47 + this.shakeSeed;
      this.camera.position.x += Math.sin(t * 1.7) * s;
      this.camera.position.y += Math.sin(t * 2.3) * s * 0.8;
      this.camera.position.z += Math.cos(t * 1.3) * s;
      this.camera.rotateZ(Math.sin(t * 2.9) * s * 0.35);
      this.shake *= Math.exp(-9 * dt);
    } else {
      this.shake = 0;
    }
  }
}
