/**
 * The transfer market tabs on the Scout screen: the free-agent pool and the
 * inbox of rival bids. Both call the pure rules in league/market; `onChange`
 * saves and re-renders the shell.
 */
import { display, playerTeam, ROSTER_MAX } from '@/league/career';
import { contractLabel, wageDemand } from '@/league/contracts';
import { LEAGUES } from '@/league/generate';
import { acceptBid, freeAgents, haggleBid, openBids, rejectBid, signBlock, signFreeAgent, signingBonus, valuation, WINDOW, windowOpen } from '@/league/market';
import { benderOvr } from '@/league/ratings';
import { tg } from '@/league/traits';
import type { Career, TeamColors } from '@/league/types';
import { confetti, h, toast } from '../dom';
import { flairBadge } from '../flair-art';
import { crest, ELEMENT_ICON, portrait } from '../portrait';
import { ui } from '../ui-sfx';

const html = (s: string): HTMLElement => h('span', { html: s });
const form = (c: Career, id: string): string => {
  const log = (c.benders[id].career.log ?? []).slice(0, 4);
  return log.length ? (log.reduce((s, l) => s + l.rating, 0) / log.length).toFixed(1) : '—';
};
const tierOf = (c: Career, team: string): number => c.tiers.findIndex((ids) => ids.includes(team));

export const freeAgentsPanel = (c: Career, colors: TeamColors, onChange: () => void): HTMLElement => {
  const pool = freeAgents(c);
  if (!pool.length) return h('div.panel.empty-note', null, 'Nobody is on the market right now. Clubs release benders in the off-season.');
  return h('div.mkt-list', null,
    h('p.mkt-note', null, `No transfer fee — a signing bonus of three weeks' wages, and four more in the bank. Stars won't drop far below their level. Roster ${playerTeam(c).roster.length}/${ROSTER_MAX}.`),
    ...pool.map((b) => {
      const wage = wageDemand(c, b);
      const bonus = signingBonus(c, b);
      const blocked = signBlock(c, b);
      return h('div.mkt-row', null,
        html(portrait(b, colors, { size: 52, mood: 'neutral' })),
        h('div.mkt-who', null,
          h('b', null, display(b), ' ', flairBadge(b)),
          h('span', null, `${ELEMENT_ICON[b.element]} ${b.name} · ${b.age}y`),
          h('span', null, `${b.career.matches} career matches${b.career.mvps ? ` · ${b.career.mvps} MVP` : ''}`)),
        h('div.mkt-ovr', null, h('b', null, String(benderOvr(b))), h('span', null, 'OVR')),
        h('div.mkt-deal', null,
          h('span', null, h('b', null, `${wage}/wk`), ' wage'),
          h('span', null, h('b', null, `${bonus} 💰`), ' to sign')),
        h('button.btn.small.good', {
          disabled: !!blocked,
          title: blocked ?? '',
          onclick: () => {
            const err = signFreeAgent(c, b.id);
            if (err) { toast(err, 'bad'); ui.bad(); return; }
            ui.fanfare(); confetti(50); toast(`${b.name} signed!`, 'good', '✍️'); onChange();
          },
        }, '✍️ Sign'));
    }));
};

export const offersPanel = (c: Career, colors: TeamColors, onChange: () => void): HTMLElement => {
  const bids = openBids(c);
  const when = c.phase === 'offseason'
    ? 'Off-season offers lapse when the new season starts.'
    : windowOpen(c) ? `The transfer window is open until week ${WINDOW.to}. Offers lapse after two weeks.`
      : c.week < WINDOW.from ? `The transfer window opens in week ${WINDOW.from}. Benders in form draw offers.` : 'The transfer window is closed until the off-season.';
  if (!bids.length) return h('div.mkt-list', null, h('p.mkt-note', null, when), h('div.panel.empty-note', null, 'No offers on the table.'));
  return h('div.mkt-list', null, h('p.mkt-note', null, when),
    ...bids.map((bid) => {
      const b = c.benders[bid.bender];
      const team = c.teams[bid.team];
      const worth = valuation(c, b);
      const ambitious = tg(b, 'humble') < 0;
      const tier = tierOf(c, team.id);
      return h('div.mkt-row.offer', null,
        html(portrait(b, colors, { size: 52, mood: ambitious ? 'happy' : 'neutral' })),
        h('div.mkt-who', null,
          h('b', null, display(b)),
          h('span', null, `OVR ${benderOvr(b)} · form ${form(c, b.id)} · ${contractLabel(b) ?? ''}`),
          ambitious ? h('span.warn', null, 'Wants the move: refusing hurts their mood') : h('span', null, `Mood ${b.morale}`)),
        h('div.mkt-club', null, html(crest(team.name, team.colors, 30)),
          h('div', null, h('b', null, team.name), h('span', null, tier >= 0 ? LEAGUES[tier].short : ''))),
        h('div.mkt-deal', null,
          h('span', null, h('b.fee', null, `${bid.fee} 💰`)),
          h('span', null, `Valued ~${worth}${bid.raised ? ' · final offer' : ''}`)),
        h('div.mkt-acts', null,
          h('button.btn.small.good', { onclick: () => {
            if (!confirm(`Sell ${b.name} to ${team.name} for ${bid.fee}?`)) return;
            const err = acceptBid(c, bid.id);
            if (err) { toast(err, 'bad'); ui.bad(); return; }
            ui.fanfare(); toast(`${display(b)} sold for ${bid.fee}!`, 'good', '💰'); onChange();
          } }, '💰 Accept'),
          h('button.btn.small', { onclick: () => {
            const res = haggleBid(c, bid.id);
            if (res.kind === 'raised') { ui.soft(); toast(res.text, 'good', '🤝'); } else { ui.bad(); toast(res.text, 'bad', '🚪'); }
            onChange();
          } }, bid.raised ? '🤝 Push again' : '🤝 Ask more'),
          h('button.btn.small.danger', { onclick: () => {
            const text = rejectBid(c, bid.id);
            ui.back(); toast(text, ambitious ? 'bad' : 'info', '🔒'); onChange();
          } }, '🔒 Refuse')));
    }));
};
