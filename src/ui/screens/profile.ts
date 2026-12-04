/** A player's online profile: rank, peak, record, recent matches and past seasons. */
import { profileOf, me, type ProfilePage } from '@/net/account';
import { rankLabel } from '@/net/ranks';
import { h, modal } from '../dom';
import { ELEMENT_ICON } from '../portrait';
import { rankBadge, rrBar } from './ranked';
import type { ElementId } from '@/data/elements';

const when = (ms: number): string => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const MODE: Record<string, string> = { ranked: '🏆', unranked: '⚔️', custom: '🏟️' };

export const openProfile = async (name?: string): Promise<void> => {
  const body = h('div.profile', null, h('p.muted', null, 'Loading…'));
  const close = modal(h('div', null, body, h('div.modal-actions', null, h('button.btn.ghost', { onclick: () => close() }, '↩ Back'))), { wide: true });
  let page: ProfilePage;
  try { page = name ? await profileOf(name) : await me(); } catch (e) {
    body.replaceChildren(h('p.bad', null, e instanceof Error ? e.message : String(e)));
    return;
  }
  const p = page.profile;
  const games = p.wins + p.losses;
  body.replaceChildren(
    h('h2', null, `👤 ${p.name}`),
    h('div.profile-rank', null, rankBadge(p.rank, { big: true }), rrBar(p.rank)),
    h('div.profile-stats', null,
      h('div', null, h('b', null, String(p.wins)), ' wins'),
      h('div', null, h('b', null, String(p.losses)), ' losses'),
      h('div', null, h('b', null, games ? `${Math.round((p.wins / games) * 100)}%` : '–'), ' win rate'),
      h('div', null, 'Peak ', h('b', null, p.peak.placementsLeft ? '–' : rankLabel(p.peak))),
      h('div', null, 'Season ', h('b', null, String(p.season)))),
    h('h3', null, 'Recent matches'),
    page.recent.length
      ? h('div.profile-recent', null, ...page.recent.map((m) => {
        const score = JSON.parse(m.score) as [number, number];
        return h(`div.recent-row${m.won ? '.win' : '.loss'}`, null,
          h('span', null, MODE[m.mode] ?? ''),
          h('span', null, ELEMENT_ICON[m.element as ElementId] ?? ''),
          h('span.recent-res', null, m.winner === null ? 'Draw' : m.won ? 'Win' : 'Loss', ` ${score[m.team]}–${score[1 - m.team]}`),
          h('span', null, `${Math.round(m.damage)} dmg · ${m.knockouts} KO${m.clutchWins ? ` · ${m.clutchWins} clutch` : ''}`),
          h('span.recent-rr', null, m.rrDelta === null ? '' : `${m.rrDelta >= 0 ? '+' : ''}${m.rrDelta} RR`),
          m.left ? h('span.bad', null, 'left') : null,
          h('span.muted', null, when(m.ended)));
      }))
      : h('p.muted', null, 'No matches yet.'),
    page.seasons.length
      ? h('div', null, h('h3', null, 'Past seasons'), ...page.seasons.map((s) => h('div.recent-row', null,
        h('span', null, `Season ${s.season}`),
        h('span', null, s.placed ? rankLabel({ level: s.level, rr: s.rr, placementsLeft: 0, name: p.name }) : 'Unranked'),
        h('span.muted', null, `${s.wins}W ${s.losses}L`))))
      : '',
  );
};
