/**
 * Seeded PRNG (mulberry32). The simulation must never touch Math.random —
 * determinism is what makes the balance harness reproducible and keeps the
 * door open for rollback netcode.
 */

export interface RngState {
  seed: number;
}

export const createRng = (seed: number): RngState => ({ seed: seed >>> 0 });

/** Uniform [0, 1). */
export const random = (rng: RngState): number => {
  rng.seed = (rng.seed + 0x6d2b79f5) >>> 0;
  let t = rng.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Uniform [min, max). */
export const randomRange = (rng: RngState, min: number, max: number): number =>
  min + random(rng) * (max - min);

/** Uniform [-spread, spread]. */
export const randomSpread = (rng: RngState, spread: number): number =>
  (random(rng) * 2 - 1) * spread;
