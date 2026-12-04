/**
 * The server's SQLite store: accounts, sessions, ranked standing, match
 * records, review flags and seasons. One file on a persistent volume.
 */
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { MAX_LEVEL, PLACEMENT_GAMES, TOP_500 } from '@/net/ranks';
import type { ProfileView, RankView } from '@/net/protocol';
import { START } from './glicko';

export interface UserRow {
  id: number;
  name: string;
  pass: string;
  created: number;
  mmr: number;
  rd: number;
  vol: number;
  level: number;
  rr: number;
  placements: number;
  wins: number;
  losses: number;
  peak_level: number;
  peak_rr: number;
  cooldown_until: number;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass TEXT NOT NULL,
  created INTEGER NOT NULL,
  mmr REAL NOT NULL, rd REAL NOT NULL, vol REAL NOT NULL,
  level INTEGER NOT NULL DEFAULT 0,
  rr INTEGER NOT NULL DEFAULT 0,
  placements INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  peak_level INTEGER NOT NULL DEFAULT 0,
  peak_rr INTEGER NOT NULL DEFAULT 0,
  cooldown_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS seasons (
  id INTEGER PRIMARY KEY,
  started INTEGER NOT NULL,
  ended INTEGER
);
CREATE TABLE IF NOT EXISTS season_history (
  user_id INTEGER NOT NULL, season INTEGER NOT NULL,
  level INTEGER NOT NULL, rr INTEGER NOT NULL, peak_level INTEGER NOT NULL,
  wins INTEGER NOT NULL, losses INTEGER NOT NULL, placed INTEGER NOT NULL,
  PRIMARY KEY (user_id, season)
);
CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  season INTEGER NOT NULL,
  mode TEXT NOT NULL,
  started INTEGER NOT NULL,
  ended INTEGER NOT NULL,
  winner INTEGER,
  seed INTEGER NOT NULL,
  humans INTEGER NOT NULL,
  ticks INTEGER NOT NULL,
  hash INTEGER NOT NULL,
  score TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS match_players (
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seat INTEGER NOT NULL,
  user_id INTEGER,
  team INTEGER NOT NULL,
  element TEXT NOT NULL,
  won INTEGER NOT NULL,
  left_match INTEGER NOT NULL,
  rr_delta INTEGER,
  mmr_before REAL, mmr_after REAL,
  damage REAL NOT NULL, knockouts INTEGER NOT NULL, clutch_wins INTEGER NOT NULL,
  PRIMARY KEY (match_id, seat)
);
CREATE INDEX IF NOT EXISTS match_players_user ON match_players(user_id);
CREATE TABLE IF NOT EXISTS flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  match_id INTEGER,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL,
  at INTEGER NOT NULL
);
`;

export class Store {
  readonly db: Database.Database;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.exec(SCHEMA);
    if (!this.db.prepare('SELECT id FROM seasons WHERE ended IS NULL').get()) {
      this.db.prepare('INSERT INTO seasons (id, started) VALUES ((SELECT IFNULL(MAX(id), 0) + 1 FROM seasons), ?)').run(Date.now());
    }
  }

  get season(): number { return (this.db.prepare('SELECT id FROM seasons WHERE ended IS NULL').get() as { id: number }).id; }

  // -------------------------------------------------------------- users --

  createUser(name: string, pass: string): UserRow {
    const info = this.db.prepare('INSERT INTO users (name, pass, created, mmr, rd, vol) VALUES (?, ?, ?, ?, ?, ?)')
      .run(name, pass, Date.now(), START.mmr, START.rd, START.vol);
    return this.user(Number(info.lastInsertRowid))!;
  }

  user(id: number): UserRow | undefined { return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined; }
  userByName(name: string): UserRow | undefined { return this.db.prepare('SELECT * FROM users WHERE name = ?').get(name) as UserRow | undefined; }

  saveStanding(u: Pick<UserRow, 'id' | 'mmr' | 'rd' | 'vol' | 'level' | 'rr' | 'placements' | 'wins' | 'losses' | 'peak_level' | 'peak_rr'>): void {
    this.db.prepare(`UPDATE users SET mmr = @mmr, rd = @rd, vol = @vol, level = @level, rr = @rr, placements = @placements,
      wins = @wins, losses = @losses, peak_level = @peak_level, peak_rr = @peak_rr WHERE id = @id`).run(u);
  }

  setCooldown(id: number, until: number): void { this.db.prepare('UPDATE users SET cooldown_until = MAX(cooldown_until, ?) WHERE id = ?').run(until, id); }

  // ----------------------------------------------------------- sessions --

  addSession(hash: string, userId: number, expires: number): void {
    this.db.prepare('INSERT INTO sessions (hash, user_id, expires) VALUES (?, ?, ?)').run(hash, userId, expires);
    // A user keeps at most ten live sessions: the oldest go first.
    this.db.prepare(`DELETE FROM sessions WHERE user_id = ? AND hash NOT IN
      (SELECT hash FROM sessions WHERE user_id = ? ORDER BY expires DESC LIMIT 10)`).run(userId, userId);
  }

  session(hash: string): { user_id: number; expires: number } | undefined {
    return this.db.prepare('SELECT user_id, expires FROM sessions WHERE hash = ?').get(hash) as { user_id: number; expires: number } | undefined;
  }

  dropSession(hash: string): void { this.db.prepare('DELETE FROM sessions WHERE hash = ?').run(hash); }
  sweepSessions(): void { this.db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now()); }

  // ------------------------------------------------------------ ranking --

  /** The player's place on the Top 500 list, if they are on it. */
  top500Of(u: UserRow): number | undefined {
    if (u.placements < PLACEMENT_GAMES || u.level < MAX_LEVEL) return undefined;
    const ahead = (this.db.prepare(`SELECT COUNT(*) n FROM users WHERE placements >= ? AND level = ? AND
      (rr > ? OR (rr = ? AND id < ?))`).get(PLACEMENT_GAMES, MAX_LEVEL, u.rr, u.rr, u.id) as { n: number }).n;
    return ahead < TOP_500.size ? ahead + 1 : undefined;
  }

  rankOf(u: UserRow): RankView {
    const placementsLeft = Math.max(0, PLACEMENT_GAMES - u.placements);
    const view: RankView = { level: u.level, rr: u.rr, placementsLeft, name: u.name };
    const top = this.top500Of(u);
    if (top) view.top500 = top;
    return view;
  }

  profile(u: UserRow): ProfileView {
    const view: ProfileView = {
      id: u.id, name: u.name, rank: this.rankOf(u), wins: u.wins, losses: u.losses,
      peak: { level: u.peak_level, rr: u.peak_rr, placementsLeft: u.placements >= PLACEMENT_GAMES ? 0 : 1, name: u.name },
      season: this.season,
    };
    if (u.cooldown_until > Date.now()) view.cooldownUntil = u.cooldown_until;
    return view;
  }

  leaderboard(limit = 100, offset = 0): RankView[] {
    const rows = this.db.prepare(`SELECT * FROM users WHERE placements >= ? ORDER BY level DESC, rr DESC, id ASC LIMIT ? OFFSET ?`)
      .all(PLACEMENT_GAMES, limit, offset) as UserRow[];
    let top = 0;
    return rows.map((u, i) => {
      const r: RankView = { level: u.level, rr: u.rr, placementsLeft: 0, name: u.name };
      // Ordered by level then RR, so the Top 500 list is the head of this one.
      if (u.level === MAX_LEVEL && offset + i < TOP_500.size) r.top500 = offset + (++top);
      return r;
    });
  }

  recentMatches(userId: number, limit = 10): unknown[] {
    return this.db.prepare(`SELECT m.id, m.mode, m.ended, m.winner, m.score, p.team, p.element, p.won, p.left_match AS left, p.rr_delta AS rrDelta,
      p.damage, p.knockouts, p.clutch_wins AS clutchWins FROM match_players p JOIN matches m ON m.id = p.match_id
      WHERE p.user_id = ? ORDER BY m.id DESC LIMIT ?`).all(userId, limit);
  }

  // ------------------------------------------------------------ matches --

  recordMatch(m: { mode: string; started: number; winner: number | null; seed: number; humans: number; ticks: number; hash: number; score: [number, number] }): number {
    const info = this.db.prepare(`INSERT INTO matches (season, mode, started, ended, winner, seed, humans, ticks, hash, score)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(this.season, m.mode, m.started, Date.now(), m.winner, m.seed, m.humans, m.ticks, m.hash, JSON.stringify(m.score));
    return Number(info.lastInsertRowid);
  }

  recordPlayer(p: { match: number; seat: number; user: number | null; team: number; element: string; won: boolean; left: boolean;
    rrDelta: number | null; mmrBefore: number | null; mmrAfter: number | null; damage: number; knockouts: number; clutchWins: number }): void {
    this.db.prepare(`INSERT INTO match_players (match_id, seat, user_id, team, element, won, left_match, rr_delta, mmr_before, mmr_after, damage, knockouts, clutch_wins)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(p.match, p.seat, p.user, p.team, p.element, p.won ? 1 : 0, p.left ? 1 : 0,
      p.rrDelta, p.mmrBefore, p.mmrAfter, p.damage, p.knockouts, p.clutchWins);
  }

  flag(userId: number, matchId: number | null, kind: string, detail: string): void {
    this.db.prepare('INSERT INTO flags (user_id, match_id, kind, detail, at) VALUES (?, ?, ?, ?, ?)').run(userId, matchId, kind, detail, Date.now());
  }

  flags(userId?: number): { user_id: number; kind: string; detail: string }[] {
    return (userId === undefined
      ? this.db.prepare('SELECT * FROM flags ORDER BY id DESC LIMIT 200').all()
      : this.db.prepare('SELECT * FROM flags WHERE user_id = ? ORDER BY id DESC').all(userId)) as { user_id: number; kind: string; detail: string }[];
  }

  // ------------------------------------------------------------ seasons --

  /**
   * End the season: archive every placed player's finish, then start fresh.
   * Hidden ratings are pulled halfway back to the middle and made less certain,
   * so the new placements matter; visible ranks reset and must be placed again.
   */
  newSeason(): number {
    const now = Date.now();
    const season = this.season;
    this.db.transaction(() => {
      this.db.prepare(`INSERT OR REPLACE INTO season_history (user_id, season, level, rr, peak_level, wins, losses, placed)
        SELECT id, ?, level, rr, peak_level, wins, losses, CASE WHEN placements >= ? THEN 1 ELSE 0 END FROM users WHERE placements > 0`)
        .run(season, PLACEMENT_GAMES);
      this.db.prepare('UPDATE seasons SET ended = ? WHERE id = ?').run(now, season);
      this.db.prepare('INSERT INTO seasons (id, started) VALUES (?, ?)').run(season + 1, now);
      this.db.prepare(`UPDATE users SET mmr = 1500 + (mmr - 1500) * 0.5, rd = MAX(rd, 200), level = 0, rr = 0, placements = 0,
        wins = 0, losses = 0, peak_level = 0, peak_rr = 0`).run();
    })();
    return season + 1;
  }

  history(userId: number): unknown[] {
    return this.db.prepare('SELECT season, level, rr, peak_level AS peakLevel, wins, losses, placed FROM season_history WHERE user_id = ? ORDER BY season DESC').all(userId);
  }

  close(): void { this.db.close(); }
}
