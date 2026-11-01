/**
 * The club's history on screen: the records book and a season-by-season
 * timeline with finishes, trophies, board verdicts and award winners.
 */
import { AWARDS, RECORD_IDS, RECORDS } from '@/league/history';
import { LEAGUES } from '@/league/generate';
import type { Career, TeamColors } from '@/league/types';
import { h } from '../dom';
import { portrait } from '../portrait';

const html = (s: string): HTMLElement => h('span', { html: s });

export const historyPanel = (c: Career, colors: TeamColors): HTMLElement => {
  const recs = c.records ?? {};
  const seasons = [...(c.history ?? [])].reverse();
  return h('div.history', null,
    h('h3.sec', null, '📜 Records book'),
    h('div.rec-grid', null, ...RECORD_IDS.map((id) => {
      const r = recs[id];
      const b = r?.bender ? c.benders[r.bender] : undefined;
      return h(`div.rec${r ? '' : '.empty'}`, null,
        h('div.rec-i', null, RECORDS[id].icon),
        h('div.rec-body', null,
          h('div.rec-n', null, RECORDS[id].name),
          h('div.rec-v', null, r ? `${r.value}${RECORDS[id].unit ? ` ${RECORDS[id].unit}` : ''}` : '—'),
          h('div.rec-t', null, r ? `${r.text} · S${r.season}` : 'Not set yet')),
        b ? html(portrait(b, colors, { size: 40 })) : null);
    })),
    h('h3.sec', null, '📊 Seasons'),
    seasons.length ? h('div.timeline', null, ...seasons.map((s) => h(`div.tl-item${s.trophy ? '.gold' : s.moved === 'up' ? '.up' : s.moved === 'down' ? '.down' : ''}`, null,
      h('div.tl-dot', null, s.trophy ? '🏆' : s.moved === 'up' ? '🚀' : s.moved === 'down' ? '📉' : String(s.pos)),
      h('div.tl-card', null,
        h('div.tl-head', null,
          h('b', null, `Season ${s.season}`),
          h('span', null, `${LEAGUES[s.tier].name} · finished #${s.pos}`),
          s.grade ? h('span.grade-chip', { title: 'Board verdict' }, s.grade) : null),
        h('div.tl-line', null,
          s.trophy ? '🏆 Champions!' : s.champion ? `Champions: ${s.champion}` : '',
          s.moved === 'up' ? ' · Promoted' : s.moved === 'down' ? ' · Relegated' : '',
          s.top ? ` · Club star: ${s.top.name}` : ''),
        h('div.tl-awards', null, ...s.awards.map((a) => h(`span.aw${a.mine ? '.mine' : ''}`, { title: `${AWARDS[a.id].name} — ${a.value}` },
          `${AWARDS[a.id].icon} ${a.name.split(' ')[0]}`, h('small', null, a.mine ? 'ours' : a.team)))))))) :
      h('div.club-note', null, 'Finish your first season to start the history book. Awards are handed out on the last day of every season.'),
  );
};
