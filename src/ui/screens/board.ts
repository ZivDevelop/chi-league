/**
 * The board on screen: confidence and this season's objectives on the hub,
 * and the vote-of-no-confidence modal. Rules live in league/board.
 */
import { confidenceLabel, ensureBoard, progressOf, resolveUltimatum, ultimatumOptions, WARN_LINE } from '@/league/board';
import type { Career } from '@/league/types';
import { h, modal, toast } from '../dom';
import { ui } from '../ui-sfx';

export const boardPanel = (c: Career): HTMLElement => {
  const b = ensureBoard(c);
  const tone = b.confidence >= 60 ? 'good' : b.confidence >= 40 ? '' : 'bad';
  const last = b.verdicts[b.verdicts.length - 1];
  return h('div.panel.board', null,
    h('h3', null, '⚖️ The Board', h('span.right', null, last ? h('span.grade-chip', { title: `Season ${last.season} verdict` }, `S${last.season} ${last.grade}`) : null)),
    h('div.conf', null,
      h('div.conf-top', null, h('span', null, 'Confidence'), h(`b.${tone || 'mid'}`, null, `${b.confidence} · ${confidenceLabel(b.confidence)}`)),
      h('div.conf-track', null, h(`i.${tone || 'mid'}`, { style: `width:${b.confidence}%` }), h('em', { style: `left:${WARN_LINE}%`, title: 'Below this the board issues a warning' }))),
    h('div.objs', null, ...b.objectives.map((o) => {
      const p = progressOf(c, o);
      const state = c.phase === 'offseason' && o.done !== undefined ? (o.done ? 'done' : 'miss') : p.met ? 'on' : 'off';
      return h(`div.obj.${state}`, null,
        h('span.obj-i', null, state === 'done' || state === 'on' ? '✅' : state === 'miss' ? '📉' : '⏱️'),
        h('div', null, h('div.obj-t', null, o.label), h('div.obj-s', null, p.text)));
    })),
    h('div.obj-foot', null, `Each objective met pays ${100 * (c.tier + 1)} coins at season end. Two bad seasons in a row and the board will act.`),
  );
};

export const openUltimatum = (c: Career, onDone: () => void): void => {
  ui.bad();
  const body = h('div.ultimatum', null,
    h('div.kicker', null, 'Vote of no confidence'),
    h('h2', null, '⚖️ The board want changes'),
    h('p', null, 'Two seasons in a row have gone badly. Before the next one starts, something has to give. You keep your job either way.'),
    h('div.dl-opts', null, ...ultimatumOptions(c).map((o) => h('button.dl-opt', { onclick: () => {
      const text = resolveUltimatum(c, o.id);
      close();
      toast(text, 'info', '⚖️');
      onDone();
    } }, h('b', null, o.label), h('span', null, o.text)))));
  const close = modal(body, { dismissable: false });
};
