/**
 * Where a fighter's hands and feet are, for effects that ride the body.
 *
 * The VFX layer only sees sim state; the body is posed by the fighter view.
 * Each view registers itself here by fighter id as it syncs, so effects can
 * attach the element to the casting hand or foot (the held element, limb
 * trails) without the game wiring anything new between the two layers. A
 * view that is disposed takes itself out again.
 */
import type * as THREE from 'three';

export type Limb = 'handL' | 'handR' | 'footL' | 'footR';
export const LIMBS: readonly Limb[] = ['handL', 'handR', 'footL', 'footR'];

export interface LimbSource {
  /** World position of a hand or foot (as last posed), written into `out`. */
  limbPosition(limb: Limb, out: THREE.Vector3): THREE.Vector3;
}

const sources = new Map<number, LimbSource>();

export const registerLimbs = (id: number, source: LimbSource): void => { sources.set(id, source); };
export const unregisterLimbs = (id: number, source: LimbSource): void => { if (sources.get(id) === source) sources.delete(id); };
export const limbsOf = (id: number): LimbSource | undefined => sources.get(id);
