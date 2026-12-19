/**
 * The player's account on the game server: where the server is, the saved
 * session, and the HTTP calls for logging in, profiles and the leaderboard.
 */
import type { ProfileView, RankView } from './protocol';

const SESSION_KEY = 'chi-session';

/**
 * The game server's base URL (http or https). Set VITE_SERVER_URL when building
 * for the web; in development it defaults to a server on this machine.
 */
export const serverUrl = (): string | null => {
  const set = (import.meta.env.VITE_SERVER_URL as string | undefined)?.trim();
  // 'same-origin': the page's own host also serves the game server (the
  // launcher proxies /api and /ws), so one shared link works for everyone.
  if (set === 'same-origin') return location.origin;
  if (set) return set.replace(/\/+$/, '');
  if (import.meta.env.DEV) return `http://${location.hostname || 'localhost'}:8787`;
  return null;
};

export const socketUrl = (): string | null => {
  const base = serverUrl();
  return base ? `${base.replace(/^http/, 'ws')}/ws` : null;
};

export interface Session { token: string; name: string }

export const savedSession = (): Session | null => {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    return s && typeof s.token === 'string' ? s : null;
  } catch { return null; }
};
const saveSession = (s: Session | null): void => {
  try { if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s)); else localStorage.removeItem(SESSION_KEY); } catch { /* private window */ }
};

const call = async <T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> => {
  const base = serverUrl();
  if (!base) throw new Error('Online play is not set up for this copy of the game.');
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: init.method ?? 'GET',
      headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch { throw new Error('Could not reach the game server. Check your connection.'); }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    if (res.status === 401 && init.token) saveSession(null);
    throw new Error(data.error ?? `Server error (${res.status}).`);
  }
  return data;
};

export const register = async (name: string, password: string): Promise<ProfileView> => {
  const r = await call<{ token: string; profile: ProfileView }>('/api/register', { method: 'POST', body: { name, password } });
  saveSession({ token: r.token, name: r.profile.name });
  return r.profile;
};

export const login = async (name: string, password: string): Promise<ProfileView> => {
  const r = await call<{ token: string; profile: ProfileView }>('/api/login', { method: 'POST', body: { name, password } });
  saveSession({ token: r.token, name: r.profile.name });
  return r.profile;
};

export const logout = async (): Promise<void> => {
  const s = savedSession();
  saveSession(null);
  if (s) await call('/api/logout', { method: 'POST', token: s.token }).catch(() => undefined);
};

export interface RecentMatch { id: number; mode: string; ended: number; winner: number | null; score: string; team: number; element: string; won: number; left: number; rrDelta: number | null; damage: number; knockouts: number; clutchWins: number }
export interface SeasonLine { season: number; level: number; rr: number; peakLevel: number; wins: number; losses: number; placed: number }
export interface ProfilePage { profile: ProfileView; recent: RecentMatch[]; seasons: SeasonLine[] }

export const me = (): Promise<ProfilePage> => {
  const s = savedSession();
  if (!s) return Promise.reject(new Error('Not logged in.'));
  return call<ProfilePage>('/api/me', { token: s.token });
};

export const profileOf = (name: string): Promise<ProfilePage> => call<ProfilePage>(`/api/profile/${encodeURIComponent(name)}`);

export const leaderboard = (offset = 0): Promise<{ season: number; entries: RankView[]; offset: number }> =>
  call(`/api/leaderboard?offset=${offset}`);
