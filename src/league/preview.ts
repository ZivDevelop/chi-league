/**
 * THE PRE-MATCH SHOW. Before the benders walk on, the announcer runs a short
 * broadcast segment built from the career: how both clubs come in, the
 * head-to-head and any bad blood, the lane-by-lane matchups, a bit of gossip
 * and who the smart money is on. Each card is text for the screen plus the
 * chain of recorded clips the announcer reads over it.
 */
import type { ElementId } from '@/data/elements';
import { createRng, random, type RngState } from '@/sim/rng';
import { display, lineupOf, standings, teamOvr } from './career';
import { LEAGUES } from './generate';
import { benderOvr } from './ratings';
import type { Bender, Career, Fixture, Team } from './types';

export type PreviewKind = 'welcome' | 'form' | 'rivalry' | 'matchups' | 'gossip' | 'odds';

export interface PreviewCard {
  kind: PreviewKind;
  icon: string;
  title: string;
  text: string;
  /** Small print under the text. */
  sub?: string;
  /** Lane by lane: home bender, away bender, one line on the matchup. */
  pairs?: { home: Bender; away: Bender; note: string }[];
  /** Flames, 0..5, on a rivalry card. */
  heat?: number;
  /** Clip ids the announcer chains over the card. Team clips are written as `@home` / `@away`. */
  clips: string[];
}

const pick = <T,>(rng: RngState, list: readonly T[]): T => list[Math.floor(random(rng) * list.length)];

const ELEMENT_WORD: Record<ElementId, string> = { fire: 'firebender', water: 'waterbender', earth: 'earthbender', air: 'airbender' };

/** One line on how two elements meet. Order matters only for the wording. */
const clashLine = (a: ElementId, b: ElementId, rng: RngState): string => {
  if (a === b) return pick(rng, ['Mirror match. Same moves, different egos.', 'Same element. Somebody is about to find out who trained harder.']);
  const key = [a, b].sort().join('+');
  const lines: Record<string, string[]> = {
    'fire+water': ['Fire into water: expect a LOT of steam.', 'Fire versus water. The sauna is open.'],
    'earth+fire': ['Fire against earth. Somebody is getting toasted gravel.', 'Rocks versus flames: the lava lamp matchup.'],
    'air+fire': ['Air fans the flames. Dangerous for everyone, including the front row.', 'Fire versus air: who blows out whom?'],
    'earth+water': ['Earth and water. This is going to get muddy.', 'Water against rock. Patience versus a very large boulder.'],
    'air+water': ['Air and water: the deck is about to get rained on.', 'Waves versus wind. Bring a towel.'],
    'air+earth': ['The immovable rock against the person who never stands still.', 'Earth versus air: one plants their feet, the other forgets theirs exist.'],
  };
  return pick(rng, lines[key]);
};

/** A grudge needs a reason. Every pair of clubs gets one, always the same one. */
const GRUDGES = [
  'Nobody remembers how it started. Something about a borrowed ladder.',
  'Their mascot sat in our seats at the noodle festival. It has not been forgotten.',
  'One of their benders once called our deck "a puddle with opinions".',
  'They still owe us for a smashed lantern. And our pride.',
  'Their coach sends us a fruit basket every season. Every season, it is all lemons.',
  'Two seasons ago someone switched the towels. Nobody has dried off since.',
  'Their fans sing a song about our kit. It is catchy, which makes it worse.',
];

const hashOf = (s: string): number => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

/** A line about one bender, if they have something worth gossiping about. */
const gossipOf = (b: Bender, rng: RngState): string | null => {
  const n = display(b);
  const lines: string[] = [];
  if (b.quirks.includes('cabbage')) lines.push(`${n} has the Cabbage Curse. The groundskeeper has been warned. The cabbages have not.`);
  if (b.quirks.includes('showboat')) lines.push(`${n} spent forty minutes on their entrance pose. It is, admittedly, a great pose.`);
  if (b.quirks.includes('snacker')) lines.push(`${n} was seen eating dumplings in the tunnel. Six minutes before kickoff.`);
  if (b.quirks.includes('zen')) lines.push(`${n} has been meditating since breakfast. Nobody has checked if they are awake.`);
  if (b.quirks.includes('hothead')) lines.push(`${n} already argued with the referee. During the warm-up.`);
  if (b.quirks.includes('lazy')) lines.push(`${n} asked if they could bend from the bench today. The answer was no.`);
  if (b.quirks.includes('gymrat')) lines.push(`${n} did push-ups in the car park. In the rain. Shirtless.`);
  if (b.quirks.includes('lucky')) lines.push(`${n} found a coin on the way in. Heads up. That is apparently a very big deal.`);
  if (b.quirks.includes('nervous')) lines.push(`${n} has asked where the toilets are three times.`);
  if (b.quirks.includes('veteran')) lines.push(`${n} has been doing this since before the deck had rails. And they will tell you about it.`);
  if (b.quirks.includes('glass')) lines.push(`${n} bruised a finger opening the dressing room door. Fragile, but brave.`);
  if (b.quirks.includes('iron')) lines.push(`${n} ate a whole raw onion for breakfast. Like an apple.`);
  if (b.quirks.includes('hype')) lines.push(`Half the crowd tonight is wearing ${n}'s face on a T-shirt.`);
  if (b.quirks.includes('clutch')) lines.push(`Fall behind against ${n} at your peril. They LIKE it when it's close.`);
  if (b.age >= 34) lines.push(`${n} is ${b.age}. Their knees have filed a formal complaint.`);
  if (b.age <= 18) lines.push(`${n} is ${b.age} and had to get a permission slip signed for tonight.`);
  if (b.career.mvps >= 3) lines.push(`${n} has ${b.career.mvps} MVP awards. They keep them on the bathroom shelf.`);
  if (b.injuredWeeks === 0 && b.fatigue > 70) lines.push(`${n} looks exhausted. Somebody get them a dumpling.`);
  return lines.length ? pick(rng, lines) : null;
};

export interface PreviewContext {
  c: Career;
  fixture: Fixture;
  /** The player's side: 0 home, 1 away. */
  mine: 0 | 1;
}

/** Builds the show. Deterministic per fixture, so the same match tells the same story. */
export const buildPreview = ({ c, fixture, mine }: PreviewContext): PreviewCard[] => {
  const rng = createRng(hashOf(`${c.seed}:${c.season}:${c.week}:${fixture.home}:${fixture.away}`));
  const home = c.teams[fixture.home];
  const away = c.teams[fixture.away];
  const sides: [Team, Team] = [home, away];
  const me = sides[mine];
  const them = sides[1 - mine];
  const meAt = mine === 0 ? '@home' : '@away';
  const themAt = mine === 0 ? '@away' : '@home';
  const league = LEAGUES[c.tier];
  const playoffs = c.phase === 'playoffs';
  const cards: PreviewCard[] = [];

  // 1. Welcome.
  cards.push({
    kind: 'welcome', icon: playoffs ? '🏆' : '🎙️',
    title: playoffs ? 'PLAYOFF NIGHT' : `${league.name.toUpperCase()} · WEEK ${c.week}`,
    text: `${home.name} vs ${away.name}`,
    sub: `Live from ${league.venue}. ${pick(rng, [
      'The lanterns are lit and the pool is freezing.',
      'Sold out, if you count the seagulls.',
      'The crowd is loud, the snacks are overpriced, the deck is wet.',
      `${league.blurb}`,
    ])}`,
    clips: playoffs ? ['welcome', `lg_${c.tier}`, 'pre_playoffs', '@home', 'versus', '@away'] : ['welcome', `lg_${c.tier}`, 'tonight', '@home', 'versus', '@away'],
  });

  // 2. Form: how we come in.
  const last = c.lastMatch;
  if (last && c.teams[last.opponent]) {
    const opp = c.teams[last.opponent];
    const score = `${last.mine}–${last.theirs}`;
    const streak = c.streak;
    const streakLine = streak >= 3 ? `${streak} wins in a row. The locker room smells of confidence and liniment.`
      : streak <= -3 ? `${-streak} losses on the bounce. The coach has started talking to the mascot for advice.`
      : last.won ? 'Spirits are high. Somebody brought cake.' : 'The bus ride home was very, very quiet.';
    const clips = [meAt, last.won ? 'pre_last_won' : 'pre_last_lost'];
    if (streak >= 3) clips.push(meAt, 'pre_streak');
    else if (streak <= -3) clips.push(meAt, 'pre_skid');
    cards.push({
      kind: 'form', icon: last.won ? '📈' : '📉',
      title: 'LAST TIME OUT',
      text: last.won
        ? `${me.name} beat ${opp.name} ${score}${last.mvp ? `, with ${last.mvp} taking MVP` : ''}.`
        : `${me.name} went down ${score} to ${opp.name}${last.mvp ? ` despite a big night from ${last.mvp}` : ''}.`,
      sub: streakLine,
      clips,
    });
  }

  // 3. Rivalry: the head-to-head, and why it matters.
  const r = c.rivals?.[them.id];
  const grudge = GRUDGES[hashOf([me.id, them.id].sort().join('|')) % GRUDGES.length];
  if (r && r.won + r.lost > 0) {
    const flames = Math.min(5, Math.ceil(r.heat / 2));
    const bad = r.heat >= 5 || r.won + r.lost >= 3;
    const revenge = r.last && !r.last.won;
    const lastLine = r.last
      ? `Last meeting: ${r.last.won ? `${me.name} won` : `${them.name} won`} ${Math.max(r.last.mine, r.last.theirs)}–${Math.min(r.last.mine, r.last.theirs)}${r.last.playoffs ? ' in the playoffs' : ''}${r.last.season !== c.season ? ', last season' : ''}.`
      : '';
    const clips = [bad ? 'pre_rivalry' : 'pre_grudge'];
    if (revenge) clips.push(meAt, 'pre_revenge');
    else if (r.last?.won) clips.push(themAt, 'pre_revenge');
    cards.push({
      kind: 'rivalry', icon: bad ? '😤' : '⚔️',
      title: bad ? 'BAD BLOOD' : 'THE HEAD-TO-HEAD',
      text: `${me.name} ${r.won}–${r.lost} ${them.name}. ${lastLine}`,
      sub: revenge ? `${me.name} have been waiting for this one. ${grudge}` : r.last?.won ? `${them.name} want payback. ${grudge}` : grudge,
      heat: flames,
      clips,
    });
  } else {
    cards.push({
      kind: 'rivalry', icon: '🤝',
      title: 'FIRST MEETING',
      text: `${me.name} and ${them.name} have never met on the deck.`,
      sub: `That changes tonight. Rumour has it: ${grudge.charAt(0).toLowerCase()}${grudge.slice(1)}`,
      heat: 1,
      clips: ['pre_first_meeting'],
    });
  }

  // 4. Matchups, lane by lane, with the marquee one called out.
  const lh = lineupOf(c, home);
  const la = lineupOf(c, away);
  if (lh.length && la.length) {
    const pairs = lh.slice(0, 3).map((b, i) => ({ home: b, away: la[i] ?? la[0], note: '' }));
    for (const p of pairs) {
      const gap = benderOvr(p.home) - benderOvr(p.away);
      const edge = Math.abs(gap) <= 2 ? 'Dead even on paper.' : `${display(gap > 0 ? p.home : p.away)} has the edge (+${Math.abs(gap)} OVR).`;
      p.note = `${clashLine(p.home.element, p.away.element, rng)} ${edge}`;
    }
    // The marquee: the two best benders, or a mirror match if there is one.
    const mirror = pairs.find((p) => p.home.element === p.away.element);
    const star = mirror ?? [...pairs].sort((a, b) => benderOvr(b.home) + benderOvr(b.away) - benderOvr(a.home) - benderOvr(a.away))[0];
    cards.push({
      kind: 'matchups', icon: '🆚',
      title: 'TALE OF THE TAPE',
      text: `Marquee matchup: ${display(star.home)} the ${ELEMENT_WORD[star.home.element]} against ${display(star.away)} the ${ELEMENT_WORD[star.away.element]}.`,
      pairs,
      clips: [mirror ? 'pre_mirror' : 'pre_matchup', '@home', `el_${star.home.element}`, 'versus', '@away', `el_${star.away.element}`],
    });
  }

  // 5. Gossip from the tunnel.
  const gossip = [...lh, ...la].map((b) => gossipOf(b, rng)).filter((g): g is string => !!g);
  if (gossip.length) {
    const cabbage = [...lh, ...la].some((b) => b.quirks.includes('cabbage'));
    const line = pick(rng, gossip);
    cards.push({
      kind: 'gossip', icon: '🗞️',
      title: 'FROM THE TUNNEL',
      text: line,
      clips: cabbage && line.includes('Cabbage') ? ['pre_fun_fact', 'pre_cabbage'] : ['pre_fun_fact'],
    });
  }

  // 6. The odds: table and ratings.
  const table = standings(c);
  const posOf = (id: string) => table.findIndex((s) => s.team === id) + 1;
  const [ph, pa] = [posOf(home.id), posOf(away.id)];
  const gap = teamOvr(c, me) - teamOvr(c, them);
  const odds = gap >= 5 ? 'fav' : gap <= -5 ? 'dog' : 'even';
  const played = table.some((s) => s.played > 0);
  const tableLine = played && !playoffs && ph > 0 && pa > 0 ? `${home.name} sit ${ordinal(ph)}, ${away.name} ${ordinal(pa)}.` : '';
  const topClash = played && !playoffs && Math.max(ph, pa) <= 2;
  const bottomClash = played && !playoffs && Math.min(ph, pa) >= table.length - 1;
  const clips: string[] = [];
  if (topClash) clips.push('pre_top');
  else if (bottomClash) clips.push('pre_bottom');
  clips.push(...(odds === 'fav' ? [meAt, 'pre_favorites'] : odds === 'dog' ? [meAt, 'pre_underdog'] : ['pre_tossup']));
  cards.push({
    kind: 'odds', icon: '🎲',
    title: 'THE SMART MONEY',
    text: odds === 'fav' ? `${me.name} are favourites by ${gap} team OVR.` : odds === 'dog' ? `${them.name} are favourites by ${-gap} team OVR. Upset alert!` : 'Too close to call. Flip a coin. Then flip it again.',
    sub: [tableLine, topClash ? 'Top of the table on the line.' : bottomClash ? 'Somebody has to win one eventually.' : ''].filter(Boolean).join(' ') || undefined,
    clips,
  });

  return cards;
};

const ordinal = (n: number): string => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
