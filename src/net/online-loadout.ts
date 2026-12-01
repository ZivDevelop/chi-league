import { ARENA_POOL, PLAYABLE_ELEMENTS, normalizeLoadout, type ElementId, type Loadout } from '@/data/elements';

const PRESET_KEY = 'chi-online-loadout';

export type OnlinePresets = Partial<Record<ElementId, Loadout>>;

export const arenaStaples = (element: ElementId): Loadout => {
  const pool = ARENA_POOL[element];
  return { primary: pool.primary[0], secondary: pool.secondary[0], utility: pool.utility[0], ultimate: pool.ultimate[0] };
};

export const readOnlinePresets = (): OnlinePresets => {
  try {
    const saved = JSON.parse(localStorage.getItem(PRESET_KEY) ?? '{}') as OnlinePresets;
    const presets: OnlinePresets = {};
    for (const element of PLAYABLE_ELEMENTS) {
      if (saved?.[element]) presets[element] = normalizeLoadout(element, saved[element]);
    }
    return presets;
  } catch { return {}; }
};

export const saveOnlinePresets = (presets: OnlinePresets): void => {
  try { localStorage.setItem(PRESET_KEY, JSON.stringify(presets)); } catch { /* private window */ }
};
