/**
 * Off-season contract talks and the Hall of Fame. Both read the Career and
 * call the pure rules in league/contracts; `onChange` saves and re-renders
 * the shell behind the modal.
 */
import { display } from '@/league/career';
import { changeYears, letGo, offerContract, openRenewals, preferredYears } from '@/league/contracts';
import { benderOvr } from '@/league/ratings';
import type { Career, Renewal, TeamColors } from '@/league/types';
import { confetti, h, modal, toast } from '../dom';
import { ELEMENT_ICON, portrait } from '../portrait';
import { ui } from '../ui-sfx';

const html = (s: string): HTMLElement => h('span', { html: s });
const avgRating = (k: { ratingSum?: number; rated?: number }): string => (k.rated ? ((k.ratingSum ?? 0) / k.rated).toFixed(1) : '—');

export const openContracts = (c: Career, colors: TeamColors, onChange: () => void): void => {
  const body = h('div.contracts');
  // The wage on the table for each talk, kept between re-renders.
  const offers = new Map<string, number>();

  const row = (r: Renewal): HTMLElement => {
    const b = c.benders[r.bender];
    const open = r.status === 'open';
    const offer = offers.get(r.bender) ?? Math.round(r.ask * 0.9);
    const set = (v: number) => { offers.set(r.bender, Math.max(1, v)); draw(); };
    const act = (wage: number) => {
      const res = offerContract(c, r, wage);
      if (res.kind === 'accept') { ui.fanfare(); confetti(40); toast(res.text, 'good', '✍️'); }
      else if (res.kind === 'walk') { ui.bad(); toast(res.text, 'bad', '🚪'); }
      else { ui.soft(); toast(res.text, 'info', '🤝'); offers.set(r.bender, Math.min(res.ask, offer)); }
      onChange();
      draw();
    };
    return h(`div.renewal${open ? '' : `.${r.status}`}`, null,
      html(portrait(b, colors, { size: 56, mood: r.status === 'walked' ? 'sad' : r.status === 'agreed' ? 'happy' : 'neutral' })),
      h('div.rn-who', null,
        h('b', null, display(b)),
        h('span', null, `${ELEMENT_ICON[b.element]} ${b.age}y · OVR ${benderOvr(b)} · avg ${avgRating(b.career)} · ${b.career.matches} matches`),
        h('span', null, `Was ${b.salary}/wk · mood ${b.morale}`)),
      open ? h('div.rn-deal', null,
        h('div.rn-ask', null, 'Asks ', h('b', null, `${r.ask}/wk`), ` for ${r.years} season${r.years > 1 ? 's' : ''}`,
          h('span.rn-patience', { title: 'Offers left before they walk' }, '●'.repeat(Math.max(0, r.patience)))),
        h('div.seg.rn-years', null, ...[1, 2, 3].map((y) => h(`button${r.years === y ? '.on' : ''}`, {
          title: y === preferredYears(b) ? 'Their preferred length' : 'Off their preference: they want a little more',
          onclick: () => { changeYears(c, r, y); offers.delete(r.bender); ui.soft(); draw(); },
        }, `${y}y${y === preferredYears(b) ? ' ★' : ''}`))),
        h('div.rn-offer', null,
          h('button.btn.small', { onclick: () => set(offer - 1), 'aria-label': 'Lower offer', title: 'Lower offer' }, '➖'),
          h('b', null, `${offer}/wk`),
          h('button.btn.small', { onclick: () => set(offer + 1), 'aria-label': 'Raise offer', title: 'Raise offer' }, '➕'),
          h('button.btn.small.primary', { onclick: () => act(offer) }, '🤝 Offer'),
          h('button.btn.small.good', { onclick: () => act(r.ask) }, `✍️ Pay ${r.ask}`),
          h('button.btn.small.danger', { onclick: () => {
            if (!confirm(`Let ${b.name} go? They will leave the club.`)) return;
            letGo(c, r); ui.back(); onChange(); draw();
          } }, '🚪 Let go')))
        : h('div.rn-done', null, r.status === 'agreed' ? `✍️ Signed · ${b.contract?.years ?? r.years}y at ${b.salary}/wk` : '🚪 Gone'),
    );
  };

  const draw = () => {
    const all = c.renewals ?? [];
    const left = openRenewals(c).length;
    body.replaceChildren(
      h('h2', null, '✍️ Contract talks'),
      h('p', { style: 'color:var(--muted);margin:6px 0 14px' }, left
        ? `${left} bender${left > 1 ? 's' : ''} still unsigned. Anyone unsigned when the season starts leaves the club. Close offers get a counter; lowballs cost patience and mood.`
        : 'All talks are settled.'),
      all.length ? h('div.stack', { style: 'gap:10px' }, ...all.map(row)) : h('div', { style: 'color:var(--muted)' }, 'No contracts are up this year.'),
      h('div.modal-actions', null, h('button.btn.primary', { onclick: () => close() }, '✅ Done')),
    );
  };
  draw();
  const close = modal(body, { wide: true });
};

/** The Club screen's Hall of Fame: everyone who left after making their mark. */
export const legendsPanel = (c: Career, colors: TeamColors): HTMLElement => {
  const legends = [...(c.legends ?? [])].reverse();
  if (!legends.length) {
    return h('div.club-note', null, `No legends yet. A bender who plays 20 matches or wins 5 MVPs here joins the Hall of Fame when they leave.`);
  }
  const why = { retired: '🌙 Retired', left: '🚪 Walked out', released: '📜 Released', sold: '💰 Sold' } as const;
  return h('div.hof-list', null, ...legends.map((l) => {
    const b = c.benders[l.id];
    if (!b) return null;
    const k = b.career;
    return h('div.hof-card', null,
      html(portrait(b, colors, { size: 64, mood: 'happy' })),
      h('div', null,
        h('b', null, b.nickname ? `"${b.nickname}"` : b.name),
        h('span', null, `${ELEMENT_ICON[b.element]} ${b.name} · ${l.joined ? `S${l.joined}–` : 'until '}S${l.left} · ${why[l.reason]}`),
        h('div.hof-stats', null,
          h('i', null, h('b', null, String(k.matches)), 'matches'),
          h('i', null, h('b', null, String(k.wins)), 'wins'),
          h('i', null, h('b', null, String(k.knockouts)), 'KOs'),
          h('i', null, h('b', null, String(k.mvps)), 'MVPs'),
          h('i', null, h('b', null, avgRating(k)), 'avg'))));
  }));
};
