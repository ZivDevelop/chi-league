import { PALETTE } from '@/render/materials';
export const OUTFITS = {
  pro: { name: 'League Kit', description: 'Club jersey · padded guards · league helmet' },
  sentinel: { name: 'Sentinel', description: 'Fitted cuirass · embroidered tabard · cloak' },
  wanderer: { name: 'Wanderer', description: 'Brimmed travel hat · wrapped tunic · travel leathers' },
  brawler: { name: 'Brawler', description: 'Sculpted physique · gladiator harness · wraps' },
  duelist: { name: 'Duelist', description: 'Tailored leather coat · buckles · riding boots' },
  warden: { name: 'Warden', description: 'Articulated plate · sallet visor · half-cloak' },
  mystic: { name: 'Mystic', description: 'Woven hood · layered robes · stitched hems' },
} as const;
export type Outfit = keyof typeof OUTFITS;
export interface Appearance {
  outfit: Outfit; skin: string; armor: string; cloth: string; trim: string; crest: boolean;
  /** Skinned characters: hair colour, portrait hair style (league Look.style) and face seed. */
  hair?: string; style?: number; face?: number;
}
export const defaultAppearance = (): Appearance => ({ outfit: 'sentinel', skin: `#${PALETTE.skin.toString(16).padStart(6,'0')}`, armor: '#244b58', cloth: '#eee0bd', trim: '#b99a61', crest: true });
export function normalizeAppearance(value: unknown): Appearance {
  const result = defaultAppearance();
  if (!value || typeof value !== 'object') return result;
  const raw = value as Record<string, unknown>;
  for (const key of ['skin','armor','cloth','trim'] as const) {
    if (typeof raw[key] === 'string' && /^#[0-9a-f]{6}$/i.test(raw[key])) result[key] = raw[key];
  }
  if (typeof raw.outfit === 'string' && Object.hasOwn(OUTFITS, raw.outfit)) result.outfit = raw.outfit as Outfit;
  if (typeof raw.crest === 'boolean') result.crest = raw.crest;
  return result;
}
