/**
 * Squad dynamics on screen: the dilemma card on the hub, the pre-match team
 * talk, and the starting three's bond meter. Rules live in league/squad.
 */
import { display, lineupOf, playerTeam } from '@/league/career';
import { bond, bondEdge, bondLabel, dilemmaView, lineupBond, resolveDilemma, TALKS, teamTalk, type TalkId } from '@/league/squad';
import type { Career, TeamColors } from '@/league/types';
import { h, modal, toast } from '../dom';
import { portrait } from '../portrait';
import { ui } from '../ui-sfx';

const html = (s: string): HTMLElement => h('span', { html: s });

export const dilemmaPanel = (c: Career, onChange: () => void): HTMLElement | null => {
  if (!c.dilemma) return null;
  const v = dilemmaView(c, c.dilemma);
  return h('div.panel.dilemma', null,
    h('div.dl-head', null, h('span.dl-icon', null, v.icon), h('div', null, h('div.kicker', null, 'Decision needed'), h('h3', null, v.title))),
    h('p', null, v.text),
    h('div.dl-opts', null, ...v.options.map((o, i) => h('button.dl-opt', { onclick: () => {
      const text = resolveDilemma(c, i);
      ui.click(); toast(text, 'info', v.icon); onChange();
    } }, h('b', null, o.label), h('span', null, o.hint)))));
};

export const openTeamTalk = (c: Career, colors: TeamColors, onChange: () => void): void => {
  const l = lineupOf(c, playerTeam(c));
  const body = h('div.talk', null,
    h('h2', null, '📣 Team talk'),
    h('p', { style: 'color:var(--muted);margin:4px 0 14px' }, 'One talk before every match. How each bender takes it depends on their mood and temperament.'),
    h('div.talk-faces', null, ...l.map((b) => h('div.talk-face', null, html(portrait(b, colors, { size: 54, mood: b.morale > 65 ? 'happy' : b.morale < 35 ? 'sad' : 'neutral' })), h('b', null, display(b)), h('span', null, `Mood ${b.morale}`)))),
    h('div.dl-opts', null, ...(Object.keys(TALKS) as TalkId[]).map((id) => h('button.dl-opt', { onclick: () => {
      const res = teamTalk(c, id);
      const net = res.reduce((s, r) => s + r.delta, 0);
      net >= 0 ? ui.fanfare() : ui.bad();
      toast(res.map((r) => `${display(r.bender)} ${r.delta >= 0 ? '+' : ''}${r.delta}`).join(' · '), net >= 0 ? 'good' : 'bad', TALKS[id].icon);
      close(); onChange();
    } }, h('b', null, `${TALKS[id].icon} ${TALKS[id].name}`), h('span', null, TALKS[id].blurb)))));
  const close = modal(body);
};

/** The starting three's bond, with each pair on hover. */
export const bondMeter = (c: Career): HTMLElement => {
  const l = lineupOf(c, playerTeam(c));
  const v = lineupBond(c, l);
  const edge = bondEdge(v);
  const pairs: string[] = [];
  for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) pairs.push(`${display(l[i])} + ${display(l[j])}: ${bond(c, l[i], l[j])}`);
  return h('div.bond', { title: `Bonds grow every match the three start together.\n${pairs.join('\n')}` },
    h('span.bond-l', null, '🤝 Bond'),
    h('div.bond-track', null, h('i', { style: `width:${v}%` })),
    h('b', null, String(v)),
    h(`span.bond-tag${edge > 0.2 ? '.good' : edge < -0.2 ? '.bad' : ''}`, null, `${bondLabel(v)} ${edge >= 0 ? '+' : ''}${(edge * 3).toFixed(1)}`));
};
