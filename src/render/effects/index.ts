/**
 * The per-ability effect registry.
 *
 * `Vfx.consume` looks an ability up here first and falls back to its generic
 * per-event effect when there is no entry. Adding a bespoke visual is therefore
 * purely additive: nothing breaks while the other abilities are still generic,
 * which is the only way an overhaul across 33 abilities can land in pieces.
 */
import { AIR_EFFECTS } from './air';
import { EARTH_EFFECTS } from './earth';
import { FIRE_EFFECTS } from './fire';
import { ULTIMATE_EFFECTS } from './ultimates';
import { WATER_EFFECTS } from './water';
import { MOVE_EFFECTS } from './moves';
import { SIGNATURE_EFFECTS } from './signature';
import type { AbilityEffects } from './types';

// Keyed by ability id, so the four element files can never collide.
const EFFECTS: Record<string, AbilityEffects> = {
  ...AIR_EFFECTS,
  ...WATER_EFFECTS,
  ...FIRE_EFFECTS,
  ...EARTH_EFFECTS,
  ...ULTIMATE_EFFECTS,
  ...MOVE_EFFECTS,
  // Bespoke looks for the moves that used to fall back to the generic visuals.
  ...SIGNATURE_EFFECTS,
};

export const effectsFor = (ability: string): AbilityEffects | undefined => EFFECTS[ability];

export type { AbilityEffects, Anchor, ChannelFrame, DashFrame, EffectContext } from './types';
export { setOpacity } from './types';
