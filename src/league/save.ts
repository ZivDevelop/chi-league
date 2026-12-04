/**
 * Versioned localStorage saves. One career slot plus a small settings blob.
 * Storage can be missing or throw (private windows, blocked site data), so
 * every access is guarded and the game simply runs unsaved when it fails.
 */
import { ensureHistory } from './history';
import { ensureBoard } from './board';
import { CITY_RENAMES, MASCOT_RENAMES } from './generate';
import type { Career } from './types';
import { ensureTree } from './tree';
import { ensureContracts } from './contracts';
import { ensureMarket } from './market';
import { ensureSquad } from './squad';
import { keepLegacyMoves } from './ratings';

const CAREER_KEY = 'chi-league.career';
const SETTINGS_KEY = 'chi-league.settings';

/** Play-mode bot strength: Story softens opponents, Hard sharpens them. Never touches stats. */
import type { PlayDifficulty } from '@/ai/tiers';
export type { PlayDifficulty };

export interface Settings { volume: number; sensitivity: number; speed: number; skipIntros: boolean; music: boolean; textSize: number; difficulty: PlayDifficulty; /** Match voices: both booth voices, the announcer alone, or none. */ commentary: 'full' | 'solo' | 'off'; /** Ally/enemy colours on fighters, name plates and the kill feed. */ teamHighlight: TeamHighlight }
/** Red enemies and blue allies, colour-blind orange against blue, or off. */
export type TeamHighlight = 'standard' | 'colorblind' | 'off';
export const defaultSettings = (): Settings => ({ volume: 0.5, sensitivity: 1, speed: 1, skipIntros: false, music: true, textSize: 1, difficulty: 'normal', commentary: 'full', teamHighlight: 'standard' });

export const loadCareer = (): Career | null => {
  try {
    const raw = localStorage.getItem(CAREER_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Career;
    return c && c.version === 1 && c.teams && c.benders ? withTree(renameMascots(c)) : null;
  } catch {
    return null;
  }
};

/** One-time: benders from before the moveset change keep the moves they arrived with. */
const keepMoves = (c: Career): void => {
  if ((c.movesVersion ?? 1) >= 2) return;
  for (const b of Object.values(c.benders)) keepLegacyMoves(b);
  c.movesVersion = 2;
};

const withTree = (c: Career): Career => { keepMoves(c); ensureTree(c); ensureContracts(c); ensureMarket(c); ensureSquad(c); ensureBoard(c); ensureHistory(c); return c; };

/** Brings club names in older saves up to the current mascot list, news included. */
const renameMascots = (c: Career): Career => {
  const renames = { ...MASCOT_RENAMES, ...CITY_RENAMES };
  for (const t of Object.values(c.teams)) {
    t.mascot = MASCOT_RENAMES[t.mascot] ?? t.mascot;
    if (!t.isPlayer) t.city = CITY_RENAMES[t.city] ?? t.city; // the player typed theirs
    t.name = `${t.city} ${t.mascot}`;
  }
  for (const n of c.news) for (const [old, now] of Object.entries(renames)) n.text = n.text.split(old).join(now);
  return c;
};

export const saveCareer = (c: Career): void => {
  try { localStorage.setItem(CAREER_KEY, JSON.stringify(c)); } catch { /* unsaved */ }
};

export const deleteCareer = (): void => {
  try { localStorage.removeItem(CAREER_KEY); } catch { /* nothing to do */ }
};

export const loadSettings = (): Settings => {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...defaultSettings(), ...JSON.parse(raw) } : defaultSettings();
  } catch {
    return defaultSettings();
  }
};

export const saveSettings = (s: Settings): void => {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* unsaved */ }
};
