/**
 * Ranked bits of the online screens: the rank badge, the post-match result
 * card (from the server's verdict), and the leaderboard.
 */
import type { MatchResult, ProfileView, RankView } from '@/net/protocol';
import { DIVISIONS, MAX_LEVEL, PLACEMENT_GAMES, TIERS, TOP_500, rankColor, rankIcon, rankLabel } from '@/net/ranks';
import { leaderboard } from '@/net/account';
import { h, modal } from '../dom';

/** "🔥 Tier 3 II · 42 RR", or the placements left. */
export const rankBadge = (r: RankView, opts: { big?: boolean } = {}): HTMLElement => {
  const placing = r.placementsLeft > 0;
  const rr = placing ? `${PLACEMENT_GAMES - r.placementsLeft}/${PLACEMENT_GAMES} placements` : `${r.rr} RR`;
  return h(`span.rank-badge${opts.big ? '.big' : ''}`, { style: `--rank:${rankColor(r)}`, title: placing ? 'Win or lose, play your placement games to get a rank.' : undefined },
    h('span.rank-icon', null, rankIcon(r)),
    h('span.rank-name', null, rankLabel(r)),
    h('span.rank-rr', null, rr));
};

/** A bar of the player's progress through the current division. */
export const rrBar = (r: RankView): HTMLElement => {
  const pct = r.placementsLeft > 0 ? ((PLACEMENT_GAMES - r.placementsLeft) / PLACEMENT_GAMES) * 100 : r.level >= MAX_LEVEL ? 100 : Math.min(100, r.rr);
  return h('div.rr-bar', { style: `--rank:${rankColor(r)}` }, h('div.rr-fill', { style: `width:${pct}%` }));
};

/** The server's verdict on the match: score, every seat's line, and your RR. */
export const showResult = (result: MatchResult, profile: ProfileView, mySeat: number, onClose: () => void): void => {
  const mine = result.players.find((p) => p.seat === mySeat);
  const myTeam = mine?.team ?? 0;
  const won = result.winner === myTeam;
  const draw = result.winner === null;
  const head = draw ? 'Draw' : won ? 'Victory' : 'Defeat';
  const rows = [0, 1].map((team) => h('div.result-side', null,
    h('h3', null, team === myTeam ? 'Your side' : 'Rivals', ' ', h('span.result-score', null, String(result.score[team]))),
    ...result.players.filter((p) => p.team === team).map((p) => h(`div.result-row${p.seat === mySeat ? '.me' : ''}`, null,
      h('span.result-name', null, p.human ? p.name ?? 'Player' : `🤖 ${p.name ?? 'AI'}`, p.left ? ' (left)' : ''),
      h('span', null, `${p.damage} dmg`),
      h('span', null, `${p.knockouts} KO`),
      p.clutchWins ? h('span.result-clutch', null, `${p.clutchWins} clutch`) : null))));
  const rr: HTMLElement[] = [];
  if (result.mode === 'ranked' && mine) {
    if (mine.rrDelta !== undefined) {
      const d = mine.rrDelta;
      rr.push(h(`div.rr-delta${d >= 0 ? '.up' : '.down'}`, null, `${d >= 0 ? '+' : ''}${d} RR`));
    } else if (mine.placementsLeft !== undefined) {
      rr.push(h('div.rr-delta', null, mine.placementsLeft > 0 ? `Placement game done · ${mine.placementsLeft} to go` : 'Placements complete!'));
    }
    rr.push(rankBadge(profile.rank, { big: true }), rrBar(profile.rank));
    if (result.rrScale !== undefined && result.rrScale < 1) {
      rr.push(h('p.muted', null, `Bots filled some seats, so this match was worth ${Math.round(result.rrScale * 100)}% of the usual RR.`));
    }
    if (mine.left) rr.push(h('p.bad', null, 'You left (or went idle) during the match: extra RR lost, and a short wait before your next search.'));
  }
  const close = modal(h('div.result-card', null,
    h(`h2.result-head${won ? '.good' : draw ? '' : '.bad'}`, null, head, ' ', `${result.score[myTeam]} – ${result.score[1 - myTeam]}`),
    h('div.result-mode', null, result.mode === 'ranked' ? '🏆 Ranked' : result.mode === 'unranked' ? '⚔️ Unranked' : '🏟️ Custom room'),
    ...rr,
    h('div.result-sides', null, ...rows),
    h('div.modal-actions', null, h('button.btn.primary', { onclick: () => close() }, 'Continue')),
  ), { wide: true, onClose });
};

/** The ladder: Top 500 first, then everyone placed, best first. */
export const openLeaderboard = async (me?: string): Promise<void> => {
  const list = h('div.leaderboard', null, h('p.muted', null, 'Loading…'));
  const close = modal(h('div', null,
    h('h2', null, '🏆 Leaderboard'),
    h('p.lead', null, `Ranks run from ${TIERS[0].name} to ${TIERS[TIERS.length - 1].name}, ${DIVISIONS} divisions each. The best ${TOP_500.size} at the top reach ${TOP_500.name}.`),
    list,
    h('div.modal-actions', null, h('button.btn.ghost', { onclick: () => close() }, '↩ Back')),
  ), { wide: true });
  try {
    const board = await leaderboard();
    if (!board.entries.length) { list.replaceChildren(h('p.muted', null, `Nobody has finished their ${PLACEMENT_GAMES} placement games this season yet.`)); return; }
    list.replaceChildren(
      h('div.lb-season', null, `Season ${board.season}`),
      ...board.entries.map((r, i) => h(`div.lb-row${r.name === me ? '.me' : ''}`, null,
        h('span.lb-pos', null, `#${board.offset + i + 1}`),
        h('span.lb-name', null, r.name),
        rankBadge(r))));
  } catch (e) {
    list.replaceChildren(h('p.bad', null, e instanceof Error ? e.message : String(e)));
  }
};
