/**
 * Legacy: end-of-season awards across the player's league, the club records
 * book, and a season-by-season history of the career. The player's benders
 * are judged on their real match lines; AI benders, whose matches are
 * simulated without a box score, get a season line estimated from their
 * rating and their club's results.
 */
import { display, lineupOf, news, playerTeam, type MatchReport, type Reward } from './career';
import { LEAGUES } from './generate';
import { benderOvr } from './ratings';
import type { Award, AwardId, Bender, Career, ClubRecord, Fixture, RecordId, SeasonEntry, Standing } from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
/** Stable 0..1 noise per bender and season, so awards never disturb the career's dice. */
export const noise = (c: Career, id: string, salt: number): number => {
  let x = (c.seed ^ (c.season * 2654435761) ^ (salt * 40503)) >>> 0;
  for (let i = 0; i < id.length; i++) x = Math.imul(x ^ id.charCodeAt(i), 2246822519) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 3266489917) >>> 0; x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
};

export const AWARDS: Record<AwardId, { name: string; icon: string; blurb: string }> = {
  mvp: { name: 'Player of the Season', icon: '👑', blurb: 'Best average match rating' },
  rookie: { name: 'Rookie of the Year', icon: '✨', blurb: 'Best bender aged 20 or under' },
  striker: { name: 'Golden Fist', icon: '🥊', blurb: 'Most knockouts' },
  wall: { name: 'The Wall', icon: '🛡️', blurb: 'Most parries' },
  clutch: { name: 'Clutch Player', icon: '🦁', blurb: 'Most rounds won alone on a Last Stand' },
};
export const AWARD_IDS = Object.keys(AWARDS) as AwardId[];

export const RECORDS: Record<RecordId, { name: string; icon: string; unit: string }> = {
  rating: { name: 'Best match rating', icon: '⭐', unit: '' },
  kosMatch: { name: 'Most KOs in a match', icon: '💥', unit: 'KOs' },
  kosSeason: { name: 'Most KOs in a season', icon: '🥊', unit: 'KOs' },
  streak: { name: 'Longest win streak', icon: '🔥', unit: 'wins' },
  winsSeason: { name: 'Most wins in a season', icon: '🏆', unit: 'wins' },
  sweep: { name: 'Clean sweeps (3–0)', icon: '⚡', unit: 'sweeps' },
  standsSeason: { name: 'Most Last Stands won in a season', icon: '🦁', unit: 'stands' },
};
export const RECORD_IDS = Object.keys(RECORDS) as RecordId[];

interface Line { bender: Bender; team: string; matches: number; rating: number; kos: number; parries: number; stands: number }

/** Every lineup bender's season, real for the player's club and estimated for the rest. */
const seasonLines = (c: Career, table: Standing[]): Line[] => {
  const lines: Line[] = [];
  const avgOvr = table.reduce((s, row) => s + lineupOf(c, c.teams[row.team]).reduce((t, b) => t + benderOvr(b), 0) / 3, 0) / Math.max(1, table.length);
  for (const row of table) {
    const team = c.teams[row.team];
    if (row.team === c.playerTeam) {
      for (const id of team.roster) {
        const b = c.benders[id];
        const log = (b.career.log ?? []).filter((m) => m.season === c.season);
        if (!log.length) continue;
        lines.push({
          bender: b, team: row.team, matches: log.length,
          rating: log.reduce((s, m) => s + m.rating, 0) / log.length,
          kos: log.reduce((s, m) => s + m.knockouts, 0),
          parries: log.reduce((s, m) => s + m.parries, 0),
          stands: log.reduce((s, m) => s + (m.stands ?? 0), 0),
        });
      }
      continue;
    }
    const winRate = row.won / Math.max(1, row.played);
    for (const b of lineupOf(c, team)) {
      const edge = benderOvr(b) - avgOvr;
      const matches = row.played;
      lines.push({
        bender: b, team: row.team, matches,
        rating: clamp(5 + edge * 0.06 + (winRate - 0.5) * 1.6 + (noise(c, b.id, 1) - 0.5) * 1.1, 2, 9.5),
        kos: Math.round(matches * clamp(0.55 + edge * 0.02 + (b.stats.power - 50) / 120 + (noise(c, b.id, 2) - 0.5) * 0.5, 0.05, 2)),
        parries: Math.round(matches * clamp(1 + edge * 0.03 + (b.stats.reflexes - 50) / 60 + (noise(c, b.id, 3) - 0.5) * 0.8, 0.1, 4)),
        // Rare: about one a season for a good bender, more for the ones built for it.
        stands: Math.floor(matches * clamp(0.04 + edge * 0.003 + (b.quirks.includes('clutch') ? 0.06 : 0), 0, 0.2) + noise(c, b.id, 4)),
      });
    }
  }
  return lines;
};

/** Picks the season's award winners. Call before the table is torn up for promotion. */
export const seasonAwards = (c: Career, table: Standing[]): Award[] => {
  const lines = seasonLines(c, table).filter((l) => l.matches >= Math.min(5, Math.max(1, table[0]?.played ?? 1) / 2));
  const award = (id: AwardId, pool: Line[], score: (l: Line) => number, value: (l: Line) => string): Award | null => {
    const best = [...pool].sort((a, b) => score(b) - score(a))[0];
    if (!best) return null;
    return { id, bender: best.bender.id, name: best.bender.name, team: c.teams[best.team].name, mine: best.team === c.playerTeam, value: value(best) };
  };
  return [
    award('mvp', lines, (l) => l.rating, (l) => `${l.rating.toFixed(1)} avg`),
    award('rookie', lines.filter((l) => l.bender.age <= 20), (l) => l.rating, (l) => `${l.rating.toFixed(1)} avg, age ${l.bender.age}`),
    award('striker', lines, (l) => l.kos + l.rating / 100, (l) => `${l.kos} KOs`),
    award('wall', lines, (l) => l.parries + l.rating / 100, (l) => `${l.parries} parries`),
    award('clutch', lines.filter((l) => l.stands > 0), (l) => l.stands + l.rating / 100, (l) => `${l.stands} Last Stand${l.stands > 1 ? 's' : ''} won`),
  ].filter((a): a is Award => !!a);
};

/**
 * Files the season into the history book and hands out the awards: winners
 * at the player's club get a morale lift and a line on their record.
 */
export const fileSeason = (
  c: Career, entry: Omit<SeasonEntry, 'awards' | 'top'>, awards: Award[], table: Standing[], rewards: Reward[],
): void => {
  c.history ??= [];
  const mineLines = (playerTeam(c).roster.map((id) => c.benders[id]))
    .map((b) => ({ b, log: (b.career.log ?? []).filter((m) => m.season === c.season) }))
    .filter((x) => x.log.length)
    .sort((x, y) => y.log.reduce((s, m) => s + m.rating, 0) / y.log.length - x.log.reduce((s, m) => s + m.rating, 0) / x.log.length);
  const top = mineLines[0]?.b;
  c.history.push({ ...entry, awards, top: top ? { id: top.id, name: top.name } : undefined });
  if (c.history.length > 60) c.history.shift();

  for (const a of awards) {
    const def = AWARDS[a.id];
    if (a.mine) {
      const b = c.benders[a.bender];
      if (b) {
        b.awards = [...(b.awards ?? []), `S${c.season} ${def.name}`];
        b.morale = clamp(b.morale + 12, 5, 100);
      }
      c.fans += 25 * (entry.tier + 1);
      rewards.push({ kind: 'trophy', label: `${def.icon} ${def.name}: ${b ? display(b) : a.name}`, bender: a.bender, good: true });
    }
  }
  const mvp = awards.find((a) => a.id === 'mvp');
  if (mvp) news(c, `${mvp.name} (${mvp.team}) is the ${LEAGUES[entry.tier].short} Player of the Season with a ${mvp.value} rating.${awards.filter((a) => a.mine).length ? ` ${playerTeam(c).name} pick up ${awards.filter((a) => a.mine).length} award${awards.filter((a) => a.mine).length > 1 ? 's' : ''} on the night.` : ''}`, mvp.mine ? 'good' : 'neutral', 'league', 'AWARDS NIGHT');

  // Season records.
  const mine = table.find((r) => r.team === c.playerTeam);
  if (mine) setRecord(c, 'winsSeason', mine.won, `${mine.won}–${mine.lost} in the ${LEAGUES[entry.tier].short}`);
  for (const { b, log } of mineLines) {
    setRecord(c, 'kosSeason', log.reduce((s, m) => s + m.knockouts, 0), display(b), b.id);
    setRecord(c, 'standsSeason', log.reduce((s, m) => s + (m.stands ?? 0), 0), display(b), b.id);
  }
};

/** After every player match: single-match records and streaks. */
export const recordsAfterMatch = (c: Career, fixture: Fixture, report: MatchReport, won: boolean): void => {
  const home = fixture.home === c.playerTeam;
  for (const b of lineupOf(c, playerTeam(c))) {
    const last = b.career.log?.[0];
    if (!last || last.season !== c.season || last.week !== c.week) continue;
    setRecord(c, 'rating', last.rating, `${display(b)} vs ${last.opponent}`, b.id);
    setRecord(c, 'kosMatch', last.knockouts, `${display(b)} vs ${last.opponent}`, b.id);
  }
  if (won) setRecord(c, 'streak', c.streak, `ending S${c.season} W${c.week}`);
  const theirs = home ? report.awayRounds : report.homeRounds;
  if (won && theirs === 0) {
    const r = (c.records ??= {}).sweep;
    const n = (r?.value ?? 0) + 1;
    c.records.sweep = { value: n, text: `latest vs ${c.teams[home ? fixture.away : fixture.home]?.name ?? '?'}`, season: c.season };
  }
};

/** Sets a record when beaten. Returns true (and files a story) on a new record. */
const setRecord = (c: Career, id: RecordId, value: number, text: string, bender?: string): boolean => {
  c.records ??= {};
  const old = c.records[id];
  if (value <= 0 || (old && value <= old.value)) return false;
  const rec: ClubRecord = { value: Math.round(value * 10) / 10, text, season: c.season, bender };
  c.records[id] = rec;
  // The first season sets every record; only announce real milestones.
  if (old && c.season > 1) news(c, `New club record — ${RECORDS[id].name.toLowerCase()}: ${rec.value} (${text}).`, 'good', 'club', 'CLUB RECORD');
  return true;
};

export const ensureHistory = (c: Career): void => {
  c.history ??= [];
  c.records ??= {};
};
