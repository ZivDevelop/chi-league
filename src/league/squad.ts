/**
 * Squad dynamics: morale that has consequences. Benders expect a role from
 * where they rank in the squad, and sulk when benched below it; a long sulk
 * becomes a transfer request. Starting together builds bonds between pairs,
 * and a bonded three plays a little better. A captain spreads their mood
 * through the dressing room. Now and then a dilemma lands on the manager's
 * desk, and before every match there is a team talk to give.
 */
import { random } from '@/sim/rng';
import { display, lineupOf, moraleSwing, news, playerTeam, type Reward } from './career';
import { addLedger } from './club';
import { benderOvr } from './ratings';
import { tg } from './traits';
import type { Bender, Career, Dilemma } from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const rand = (c: Career): number => random(c.rng);
const pick = <T,>(c: Career, list: readonly T[]): T => list[Math.floor(rand(c) * list.length)];
const mood = (b: Bender, delta: number): void => { b.morale = clamp(b.morale + moraleSwing(b, delta), 5, 100); };

/** Weeks miserable before a bender hands in a transfer request. */
export const REQUEST_AFTER = 3;
const UNHAPPY = 25;

// ------------------------------------------------------------------ roles --

export type Role = 'starter' | 'rotation' | 'prospect';
export const ROLE_LABEL: Record<Role, string> = { starter: 'Expects to start', rotation: 'Rotation player', prospect: 'Happy to learn' };

/** What a bender thinks they deserve: the best three expect to start; the young are patient. */
export const expectedRole = (c: Career, b: Bender): Role => {
  const ranked = playerTeam(c).roster.map((id) => c.benders[id]).sort((x, y) => benderOvr(y) - benderOvr(x));
  const rank = ranked.indexOf(b);
  if (rank >= 0 && rank < 3) return 'starter';
  return b.age <= 20 ? 'prospect' : 'rotation';
};

// ------------------------------------------------------------------ bonds --

const key = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
const COMPLEMENT: Record<string, number> = { 'air|fire': 12, 'earth|water': 12, 'fire|water': -4, 'air|earth': 4 };

/** How well two benders understand each other, 0..100. */
export const bond = (c: Career, a: Bender, b: Bender): number => {
  const shared = c.bonds?.[key(a.id, b.id)] ?? 0;
  const els = [a.element, b.element].sort().join('|');
  let v = 40 + shared + (COMPLEMENT[els] ?? 0) + (a.element === b.element ? -4 : 0);
  const has = (q: Bender['quirks'][number]) => [a, b].filter((x) => x.quirks.includes(q)).length;
  if (has('hothead') && has('zen')) v -= 12;
  if (has('showboat') === 2) v -= 8;
  v += (tg(a, 'humble') + tg(b, 'humble')) * 2;
  return clamp(Math.round(v), 0, 100);
};

/** The starting three's average bond. */
export const lineupBond = (c: Career, l: Bender[] = lineupOf(c, playerTeam(c))): number => {
  const pairs: number[] = [];
  for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) pairs.push(bond(c, l[i], l[j]));
  return pairs.length ? Math.round(pairs.reduce((s, x) => s + x, 0) / pairs.length) : 0;
};

/** -1..1: the match edge a bond gives; worth about ±3 on every stat at the extremes. */
export const bondEdge = (v: number): number => clamp((v - 40) / 40, -1, 1);

export const bondLabel = (v: number): string => (v >= 80 ? 'Telepathic' : v >= 62 ? 'In sync' : v >= 45 ? 'Getting there' : v >= 30 ? 'Strangers' : 'At odds');

const noteBonds = (c: Career, l: Bender[], won: boolean): void => {
  c.bonds ??= {};
  for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
    const k = key(l[i].id, l[j].id);
    c.bonds[k] = Math.min(50, (c.bonds[k] ?? 0) + 2 + (won ? 1 : 0));
  }
};

// ----------------------------------------------------------------- captain --

export const captainOf = (c: Career): Bender | undefined => {
  const id = playerTeam(c).captain;
  return id && playerTeam(c).roster.includes(id) ? c.benders[id] : undefined;
};

export const setCaptain = (c: Career, id: string): void => {
  const team = playerTeam(c);
  if (!team.roster.includes(id)) return;
  const old = captainOf(c);
  team.captain = id;
  const b = c.benders[id];
  mood(b, 8);
  if (old && old.id !== id) mood(old, -6);
  news(c, `${b.name} is the new captain of the ${team.mascot}.${old && old.id !== id ? ` ${display(old)} handed over the armband with a forced smile.` : ''}`, 'good', 'club', `${display(b).toUpperCase()} NAMED CAPTAIN`);
};

// ------------------------------------------------------------- the match --

/** After the player's match: every pair in the starting three grows closer, more so in victory. */
export const squadAfterMatch = (c: Career, won: boolean): void => {
  noteBonds(c, lineupOf(c, playerTeam(c)), won);
};

// --------------------------------------------------------------- the week --

/**
 * Weekly, in season: benched benders who expect to start lose heart, the
 * captain lifts or sinks the room, and anyone miserable for too long asks
 * to leave. Also rolls the odd dilemma.
 */
export const squadWeek = (c: Career, rewards: Reward[]): void => {
  const team = playerTeam(c);
  const roster = team.roster.map((id) => c.benders[id]);
  const lineup = lineupOf(c, team);
  const cap = captainOf(c);
  for (const b of roster) {
    if (c.phase === 'season' && !lineup.includes(b) && b.injuredWeeks === 0) {
      const role = expectedRole(c, b);
      const hit = role === 'starter' ? 6 : role === 'rotation' ? 2 : 0;
      if (hit) mood(b, -Math.round(hit * (1 - 0.15 * tg(b, 'humble'))));
    }
    if (cap && b !== cap) {
      const lift = (cap.morale >= 70 ? 1 : cap.morale <= 30 ? -2 : 0) + Math.round(tg(cap, 'leader') / 2);
      if (lift) mood(b, lift);
    }
    b.unhappy = b.morale < UNHAPPY ? (b.unhappy ?? 0) + 1 : 0;
    if (!b.request && b.unhappy >= REQUEST_AFTER && team.roster.length > 3) {
      b.request = true;
      news(c, `${b.name} has handed in a transfer request. "I need to play," says their agent, who is also their mum.`, 'bad', 'transfer', `${display(b).toUpperCase()} WANTS OUT`);
      rewards.push({ kind: 'morale', label: `${display(b)} asked for a transfer`, bender: b.id, good: false });
    }
  }
  if (!c.dilemma && c.phase === 'season' && rand(c) < 0.2) rollDilemma(c);
};

/** The manager sits them down. Works better on the humble and with a good captain. */
export const persuade = (c: Career, id: string): { ok: boolean; text: string } => {
  const b = c.benders[id];
  const stamp = c.season * 1000 + c.week;
  if (b.talked === stamp) return { ok: false, text: `You already talked to ${display(b)} this week.` };
  b.talked = stamp;
  const cap = captainOf(c);
  const chance = 0.4 + 0.08 * tg(b, 'humble') + (cap && cap !== b ? 0.05 * tg(cap, 'leader') : 0) + (lineupOf(c, playerTeam(c)).includes(b) ? 0.2 : 0);
  if (rand(c) < chance) {
    b.request = false;
    b.unhappy = 0;
    mood(b, 14);
    news(c, `${b.name} withdraws their transfer request after a long talk over tea.`, 'good', 'transfer');
    return { ok: true, text: `${display(b)} is staying. For now.` };
  }
  mood(b, -4);
  return { ok: false, text: `${display(b)} is not convinced. Playing time talks louder than words.` };
};

// ---------------------------------------------------------------- dilemmas --

export interface DilemmaView { icon: string; title: string; text: string; options: { label: string; hint: string }[] }

const rollDilemma = (c: Career): void => {
  const roster = playerTeam(c).roster.map((id) => c.benders[id]);
  const a = pick(c, roster);
  const others = roster.filter((x) => x !== a);
  const kinds: Dilemma['kind'][] = ['shoot', 'party', 'charity'];
  if (a.contract && a.contract.years >= 1 && a.morale >= 40 && benderOvr(a) >= Math.max(...roster.map(benderOvr)) - 3) kinds.push('raise');
  if (others.length) kinds.push('feud');
  const kind = pick(c, kinds);
  c.dilemma = { kind, a: a.id, b: kind === 'feud' ? pick(c, others).id : undefined, week: c.week, season: c.season };
};

const scale = (c: Career): number => c.tier + 1;

export const dilemmaView = (c: Career, d: Dilemma): DilemmaView => {
  const a = c.benders[d.a];
  const b = d.b ? c.benders[d.b] : undefined;
  const A = display(a);
  switch (d.kind) {
    case 'shoot': return {
      icon: '📣', title: 'Photo shoot', text: `A sponsor wants ${A} for a poster shoot the day before the match. ${60 * scale(c)} coins, but it is a long day under hot lamps.`,
      options: [{ label: 'Do the shoot', hint: `+${60 * scale(c)} 💰 · ${A} +20 fatigue` }, { label: 'Decline politely', hint: `${A} +4 mood` }],
    };
    case 'raise': return {
      icon: '💰', title: 'Pay rise', text: `${A} has been your best bender and knows it. They want 3 more coins a week, starting now.`,
      options: [{ label: 'Give them the raise', hint: `+3/wk on their contract · +15 mood` }, { label: 'Promise it next contract', hint: '−3 mood' }, { label: 'Refuse', hint: '−12 mood (less if humble)' }],
    };
    case 'feud': return {
      icon: '⚔️', title: 'Dressing-room feud', text: `${A} and ${display(b!)} are not speaking after an argument about whose turn it was to clean the pool.`,
      options: [{ label: `Side with ${A}`, hint: `${A} +8 · ${display(b!)} −12` }, { label: 'Team dinner', hint: `−${30 * scale(c)} 💰 · both +6 · bond +10` }, { label: 'Let them sort it out', hint: 'A coin toss: bond ±' }],
    };
    case 'party': return {
      icon: '🏮', title: 'Night out', text: 'The squad wants a night on the town at the lantern festival before the match.',
      options: [{ label: 'Let them go', hint: 'Everyone +8 mood, +12 fatigue' }, { label: 'Curfew', hint: 'Everyone −4 mood, hotheads −8' }],
    };
    case 'charity': return {
      icon: '🍜', title: 'Charity noodle drive', text: `${A} has been invited to serve noodles at the orphanage. The papers will be there.`,
      options: [{ label: 'Send them', hint: `+${20 * scale(c)} fans · ${A} +10 fatigue, +5 mood` }, { label: 'Not this week', hint: '−3 hype' }],
    };
  }
};

/** Applies the manager's choice and clears the dilemma. */
export const resolveDilemma = (c: Career, choice: number): string => {
  const d = c.dilemma;
  if (!d) return '';
  c.dilemma = undefined;
  const a = c.benders[d.a];
  const b = d.b ? c.benders[d.b] : undefined;
  if (!a || !playerTeam(c).roster.includes(a.id)) return 'It sorted itself out.';
  const roster = playerTeam(c).roster.map((id) => c.benders[id]);
  const A = display(a);
  switch (d.kind) {
    case 'shoot':
      if (choice === 0) { const fee = 60 * scale(c); c.money += fee; addLedger(c, 'Sponsors', fee); a.fatigue = clamp(a.fatigue + 20, 0, 100); return `${A} smouldered for the camera. +${fee} coins.`; }
      mood(a, 4); return `${A} appreciated the early night.`;
    case 'raise':
      if (choice === 0) { if (a.contract) a.contract.wage += 3; a.salary += 3; mood(a, 15); news(c, `${a.name} gets a pay rise.`, 'good', 'money'); return `${A} is delighted.`; }
      if (choice === 1) { mood(a, -3); return `${A} will hold you to that.`; }
      mood(a, -Math.round(12 * (1 - 0.2 * tg(a, 'humble')))); return `${A} stormed out of the office.`;
    case 'feud': {
      if (!b || !playerTeam(c).roster.includes(b.id)) return 'It blew over.';
      const k = key(a.id, b.id);
      c.bonds ??= {};
      if (choice === 0) { mood(a, 8); mood(b, -12); c.bonds[k] = (c.bonds[k] ?? 0) - 6; return `${A} feels vindicated. ${display(b)} does not.`; }
      if (choice === 1) { const cost = 30 * scale(c); c.money -= cost; addLedger(c, 'Team dinners', -cost); mood(a, 6); mood(b, 6); c.bonds[k] = (c.bonds[k] ?? 0) + 10; return 'Dumplings fixed everything. Mostly.'; }
      if (rand(c) < 0.5) { c.bonds[k] = (c.bonds[k] ?? 0) + 6; return 'They hugged it out. Bond up.'; }
      c.bonds[k] = (c.bonds[k] ?? 0) - 10; mood(a, -5); mood(b, -5); return 'It got worse. Someone filled a locker with eels.';
    }
    case 'party':
      if (choice === 0) { for (const x of roster) { mood(x, 8); x.fatigue = clamp(x.fatigue + 12, 0, 100); } return 'A great night. A slow morning.'; }
      for (const x of roster) mood(x, x.quirks.includes('hothead') ? -8 : -4); return 'Lights out at nine. Groans all round.';
    case 'charity':
      if (choice === 0) { const fans = 20 * scale(c); c.fans += fans; a.fatigue = clamp(a.fatigue + 10, 0, 100); mood(a, 5); news(c, `${a.name} served four hundred bowls of noodles at the orphanage.`, 'good', 'club'); return `+${fans} fans.`; }
      c.hype = clamp(c.hype - 3, 0, 100); return 'The papers noticed you did not show.';
  }
};

// -------------------------------------------------------------- team talk --

export type TalkId = 'calm' | 'fire' | 'demand';
export const TALKS: Record<TalkId, { icon: string; name: string; blurb: string }> = {
  calm: { icon: '🍵', name: 'Keep calm', blurb: 'Steadies nerves. Helps the low and the hotheaded.' },
  fire: { icon: '🔥', name: 'Fire them up', blurb: 'A big lift for most. Hotheads love it.' },
  demand: { icon: '📋', name: 'Demand more', blurb: 'Confident benders rise to it. Fragile ones crack.' },
};

const talkStamp = (c: Career): string => `${c.season}:${c.week}:${c.phase}:${c.playoff?.final ? 'f' : ''}`;
export const talkGiven = (c: Career): boolean => c.talked === talkStamp(c);

/** The pre-match talk to the starting three. Returns each bender's mood change. */
export const teamTalk = (c: Career, id: TalkId): { bender: Bender; delta: number }[] => {
  if (talkGiven(c)) return [];
  c.talked = talkStamp(c);
  return lineupOf(c, playerTeam(c)).map((b) => {
    const before = b.morale;
    const hot = b.quirks.includes('hothead') || tg(b, 'temper') < 0;
    if (id === 'calm') { mood(b, b.morale < 50 ? 6 : 1); if (hot) mood(b, 3); b.fatigue = clamp(b.fatigue - 3, 0, 100); }
    if (id === 'fire') mood(b, hot ? 10 : b.quirks.includes('zen') ? 1 : 6);
    if (id === 'demand') mood(b, b.morale >= 60 || tg(b, 'temper') >= 1 ? 9 : -6);
    return { bender: b, delta: b.morale - before };
  });
};

// ------------------------------------------------------------- housekeeping --

/** Drops bonds for benders who left, and stale captain ids. */
export const ensureSquad = (c: Career): void => {
  const team = playerTeam(c);
  const ids = new Set(team.roster);
  if (team.captain && !ids.has(team.captain)) team.captain = undefined;
  if (c.bonds) for (const k of Object.keys(c.bonds)) { const [a, b] = k.split('|'); if (!ids.has(a) || !ids.has(b)) delete c.bonds[k]; }
  if (c.dilemma && !ids.has(c.dilemma.a)) c.dilemma = undefined;
};
