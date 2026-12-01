/**
 * The commentary director: decides WHAT the booth says about each moment of a
 * match, and leaves HOW it reaches the air to the announcer's scheduler.
 *
 *  - Lines are drawn from shuffle bags, so nothing repeats until most of its
 *    bag has been heard, and never twice in a row.
 *  - Small moments have cooldowns and only air when the mic is free; the big
 *    ones always air. Notable moments that missed the mic are remembered and
 *    brought back in a quiet spell ("What a parry that was earlier!").
 *  - The co-host (clips `c_*`) only ever talks in the gaps: a reaction tacked
 *    on to a big call, banter in dead air, a word at the round break.
 */
import { announcer, type Clip } from './announcer';
import type { WorldState as World } from '@/sim/types';

export const BAGS = {
  out_named: ['out', 'out2', 'out3', 'out4', 'out5'],
  out_whole: ['w_out1', 'w_out2', 'w_out3', 'w_out4', 'w_out5'],
  flying: ['sent_flying', 'sent_flying2', 'sent_flying3'],
  hit_named: ['hit_big', 'hit_big2', 'hit_combo'],
  hit_whole: ['w_hit1', 'w_hit2', 'w_hit3', 'w_hit4'],
  scream: ['oh_my', 'damn', 'wtf', 'unbelievable', 'holy', 'ouch'],
  big_scream: ['holy', 'oh_my', 'unbelievable'],
  parry: ['parry', 'w_parry1', 'w_parry2'],
  block: ['block', 'w_block1', 'w_block2'],
  ult_whole: ['w_ult1', 'w_ult2', 'here_comes'],
  ult_land: ['w_ultland1', 'w_ultland2'],
  save_named: ['save', 'save2', 'save3'],
  save_whole: ['w_save1', 'w_save2'],
  zone2: ['w_zone2', 'w_zone2b'],
  take_round: ['take_round', 'take_round2', 'take_round3'],
  first_blood: ['first_blood1', 'first_blood2'],
  ko: ['ko1', 'ko2', 'ko3'],
  match_point: ['match_point1', 'match_point2'],
  overtime: ['ot1', 'ot2'],
  ready: ['ready', 'ready2'],
  go: ['bend', 'bend', 'go1', 'go2'],
  ten: ['ten', 'ten2'],
  filler: ['close1', 'close2', 'close3', 'close4', 'close5', 'close6'],
  hot_double: ['amazing', 'rampage'],
  hot_triple: ['unstoppable', 'one_man_army'],
  hot_amazing: ['amazing', 'game_of_life'],
  hot_cooking: ['cooking', 'amazing'],
  star_first: ['star_class', 'star_show'],
  star_more: ['star_hot', 'star_show', 'star_again', 'star_class'],
  stand_two: ['what_a_play', 'wtf'],
  stand_one: ['oh_my', 'damn'],
  recap: ['recap_parry', 'recap_hit'],
  c_react: ['c_wow', 'c_ouch', 'c_noway', 'c_brutal', 'c_love', 'c_laugh', 'c_textbook', 'c_cold', 'c_hurt'],
  c_react_out: ['c_towel', 'c_mistake', 'c_ouch', 'c_noway', 'c_laugh'],
  c_react_star: ['c_told', 'c_cold', 'c_textbook', 'c_love'],
  c_agree: ['c_agree', 'c_yeah'],
  c_banter: ['c_b_footwork', 'c_b_chi', 'c_b_patient', 'c_b_edge', 'c_b_zones', 'c_b_crowd', 'c_b_hot', 'c_b_move', 'c_b_legs'],
  c_round_won_big: ['c_rb_control', 'c_rb_momentum'],
  c_round_close: ['c_rb_close', 'c_rb_ult'],
  c_round_mine_lost: ['c_rb_shake', 'c_rb_adjust'],
  c_end: ['c_end_win', 'c_end_close'],
} satisfies Record<string, Clip[]>;
export type BagId = keyof typeof BAGS;

const SIT_B: Record<string, Clip> = { '1v3': 'sit_1v3b', '1v2': 'sit_1v2b', '1v1': 'sit_1v1b', '2v3': 'sit_2v3b', '2v2': 'sit_2v2b' };

/** What the director needs from the match it is calling. */
export interface Booth {
  world: World;
  /** The side the player manages. */
  mine: number;
  /** League tier: the Mudpit gets cabbage jokes. */
  tier: number;
  teamVo(side: number): Clip;
  /** A bender by team and element, as one clip list. */
  elVo(seat: number): Clip[];
  /** The bender the player controls, if any. */
  human?: number;
}

type Memory = { kind: 'parry' | 'hit' | 'save'; at: number };

export class Commentary {
  private readonly bags = new Map<BagId, Clip[]>();
  private readonly recent = new Map<BagId, Clip[]>();
  private readonly cooldown = new Map<string, number>();
  /** Notable moments that never reached the air, newest last. */
  private memory: Memory[] = [];
  private lastFiller = 0;
  private fillerTurn = 0;
  private lastReact = 0;
  private falls: { seat: number; at: number }[] = [];
  private clutchAt = new Map<number, number>();
  private ultAt = new Map<number, { at: number; landed: boolean }>();
  private combo = new Map<number, { n: number; at: number }>();
  private downSeen: boolean[] = [];
  /** Benders who went over the edge this round: their knockdown was the ring-out call. */
  private fell = new Set<number>();
  private lowCalled = new Set<number>();
  private firstBloodDone = false;
  private bigDeficit = [false, false];
  private comebackCalled = false;

  constructor(private readonly b: Booth) {}

  private get now(): number { return performance.now() / 1000; }

  /** A line from a bag: shuffled, every clip heard before any repeats, never the same twice in a row. */
  draw(bag: BagId): Clip {
    const all = (BAGS[bag] as Clip[]).filter((c) => announcer.has(c));
    const pool = all.length ? all : (BAGS[bag] as Clip[]);
    let order = this.bags.get(bag)?.filter((c) => pool.includes(c));
    if (!order?.length) {
      const last = this.recent.get(bag) ?? [];
      order = [...pool].sort(() => Math.random() - 0.5);
      // A fresh shuffle must not open with what just played.
      if (order.length > 1 && order[0] === last[last.length - 1]) order.push(order.shift()!);
    }
    const pick = order.shift()!;
    this.bags.set(bag, order);
    const r = this.recent.get(bag) ?? [];
    r.push(pick); if (r.length > 3) r.shift();
    this.recent.set(bag, r);
    return pick;
  }

  /** True (and the cooldown restarted) when `key` has been quiet for `secs`. */
  private ready(key: string, secs: number): boolean {
    const t = this.now;
    if (t - (this.cooldown.get(key) ?? -1e9) < secs) return false;
    this.cooldown.set(key, t);
    return true;
  }

  private chance(p: number): boolean { return Math.random() < p; }

  /** The co-host chimes in after a big call, sometimes. */
  private react(bag: BagId = 'c_react', p = 0.35): Clip[] {
    if (this.now - this.lastReact < 7 || !this.chance(p)) return [];
    this.lastReact = this.now;
    return [this.draw(bag)];
  }

  private remember(kind: Memory['kind']): void {
    this.memory.push({ kind, at: this.now });
    if (this.memory.length > 4) this.memory.shift();
  }

  /** The numbers after someone leaves the deck, from the side that is short: "[ONE versus THREE!]". */
  private numbers(team: number): Clip[] {
    const w = this.b.world;
    const alive = (t: number) => w.fighters.filter((f) => (f.team ?? 0) === t && !f.benched && f.state !== 'down' && !f.falling).length;
    const a = alive(team), c = alive(1 - team);
    const [lo, hi] = a <= c ? [a, c] : [c, a];
    if (lo <= 0) return [];
    const key = `${lo}v${hi}`;
    const call: Clip[] = [SIT_B[key] && this.chance(0.5) ? SIT_B[key] : `sit_${key}`];
    const h = this.b.human;
    if (h !== undefined && w.fighters[h].state !== 'down' && alive(w.fighters[h].team ?? 0) === 1 && lo === 1) call.push('all_on_you');
    else if (this.b.tier === 0 && this.chance(0.12)) call.push('cabbage');
    return call;
  }

  // ------------------------------------------------------------ the action --

  fall(seat: number): void {
    const f = this.b.world.fighters[seat];
    const t = this.now;
    this.falls = this.falls.filter((x) => t - x.at < 1.2);
    const double = this.falls.length > 0;
    this.falls.push({ seat, at: t });
    this.fell.add(seat);
    this.firstBloodDone = true;
    if (double) { announcer.say(['double_out'], { pri: 4, follow: true }); return; }
    const battered = f.hp < (f.maxHp ?? 100) * 0.35;
    const named = this.chance(0.6);
    let call: Clip[];
    if (battered) call = [...this.b.elVo(seat), this.draw('flying')];
    else call = named ? [...this.b.elVo(seat), this.draw('out_named')] : [this.draw('out_whole')];
    if (battered && this.chance(0.35)) call.unshift(this.draw('big_scream'));
    announcer.say(call, { pri: 3 });
  }

  ringOut(seat: number): void {
    const team = this.b.world.fighters[seat].team ?? 0;
    const lead: Clip[] = [];
    const c = this.clutchAt.get(seat);
    if (c !== undefined && this.now - c < 5) { lead.push('clutch_fail'); this.clutchAt.delete(seat); }
    const nums = this.numbers(team);
    if (!lead.length && !nums.length) return;
    // Rides on the knockout call already on air.
    announcer.say([...lead, ...nums, ...this.react('c_react_out', 0.3)], { pri: 4, follow: true, ttl: 3 });
  }

  hit(by: number | undefined, weight: number, star: boolean): void {
    if (by === undefined) return;
    const t = this.now;
    // An ultimate landing gets its own call, once.
    const u = this.ultAt.get(by);
    if (u && !u.landed && t - u.at < 3 && weight > 0.45) {
      u.landed = true;
      announcer.say([this.draw('ult_land'), ...this.react('c_react', 0.4)], { pri: 2 });
      return;
    }
    // Strings of hits from one bender.
    const k = this.combo.get(by);
    const n = k && t - k.at < 2.2 ? k.n + 1 : 1;
    this.combo.set(by, { n, at: t });
    if (n === 4 && this.ready('combo', 8)) { announcer.say(this.chance(0.5) ? ['w_combo'] : [...this.b.elVo(by), 'hit_combo'], { pri: 2, ttl: 1.2 }); return; }
    if (weight < 0.7 || star) return;
    if (announcer.onAir >= 2) { if (weight > 0.85) this.remember('hit'); return; }
    if (!this.ready('hit', weight > 0.88 ? 3.5 : 6)) return;
    const call: Clip[] = weight > 0.88 && this.chance(0.5) ? [...this.b.elVo(by), this.draw('hit_named')]
      : this.chance(0.55) ? [this.draw('hit_whole')] : [this.draw('scream')];
    announcer.say([...call, ...(weight > 0.88 ? this.react('c_react', 0.3) : [])], { pri: weight > 0.88 ? 2 : 1, ttl: 1 });
  }

  block(): void {
    if (announcer.onAir || !this.ready('block', 9) || !this.chance(0.3)) return;
    announcer.say([this.draw('block')], { pri: 1, ttl: 0.8 });
  }

  parry(): void {
    if (!this.ready('parry', 4)) { this.remember('parry'); return; }
    if (announcer.onAir >= 3) { this.remember('parry'); return; }
    announcer.say([this.draw('parry'), ...this.react('c_react', 0.3)], { pri: 2, ttl: 1.2 });
  }

  ultCast(seat: number): void {
    this.ultAt.set(seat, { at: this.now, landed: false });
    announcer.say(this.chance(0.55) ? [...this.b.elVo(seat), 'ult'] : [this.draw('ult_whole')], { pri: 2, ttl: 1.5 });
  }

  ultMissed(seat: number): void {
    const u = this.ultAt.get(seat);
    if (!u || u.landed || this.now - u.at > 4) return;
    u.landed = true;
    if (announcer.onAir < 2) announcer.say(['w_ultmiss'], { pri: 1, ttl: 1.2 });
  }

  zonePush(seat: number, zone: number): void {
    if (zone >= 3) {
      if (!this.ready('z3', 6) || !this.chance(0.6)) return;
      announcer.say(this.chance(0.5) ? [...this.b.elVo(seat), 'push_z3'] : ['w_push3'], { pri: 2, ttl: 1.2 });
    } else if (zone === 2 && !announcer.onAir && this.ready('z2', 10) && this.chance(0.35)) {
      announcer.say([this.draw('zone2')], { pri: 1, ttl: 0.8 });
    }
  }

  clutch(seat: number): void {
    this.clutchAt.set(seat, this.now);
    this.remember('save');
    announcer.say(this.chance(0.6) ? [...this.b.elVo(seat), this.draw('save_named')] : [this.draw('save_whole')], { pri: 5 });
  }

  /** A saved bender landed safe: the save worked. */
  clutchLanded(seat: number): void {
    this.clutchAt.delete(seat);
    announcer.say(this.react('c_react', 0.5), { pri: 2, follow: true, ttl: 2 });
  }

  backInIt(): void { announcer.say(['back_in_it'], { pri: 4, follow: true }); }
  overtime(): void { announcer.say([this.draw('big_scream'), this.draw('overtime')], { pri: 4 }); }
  tenSeconds(): void { announcer.say([this.draw('ten')], { pri: 2 }); }
  surgeSpent(): void { announcer.say(['surge_spent'], { pri: 2, ttl: 1.5 }); }

  hot(seat: number, kind: 'triple' | 'double' | 'amazing' | 'cooking'): void {
    const bag: BagId = kind === 'triple' ? 'hot_triple' : kind === 'double' ? 'hot_double' : kind === 'amazing' ? 'hot_amazing' : 'hot_cooking';
    announcer.say([...this.b.elVo(seat), this.draw(bag), ...this.react('c_react_star', 0.4)], { pri: 3 });
  }

  star(seat: number, first: boolean, pri: number): void {
    announcer.say([...this.b.elVo(seat), this.draw(first ? 'star_first' : 'star_more'), ...this.react('c_react_star', 0.3)], { pri });
  }

  starWatch(seat: number): void { announcer.say(['star_watch', ...this.b.elVo(seat), ...this.react('c_agree', 0.5)], { pri: 1, ttl: 2 }); }

  lastStand(seat: number, level: number): void { announcer.say([...this.b.elVo(seat), 'last_stand'], { pri: level === 2 ? 4 : 3 }); }
  standKo(need: number): void { announcer.say([this.draw(need === 1 ? 'stand_one' : 'stand_two')], { pri: 3 }); }

  clutchHero(seat: number, level: number): void {
    announcer.say([this.draw('big_scream'), ...this.b.elVo(seat), level === 2 ? 'one_man_army' : 'game_of_life', 'crowd', ...this.react('c_react_star', 0.6)], { pri: 5 });
  }

  timeout(team: number): void {
    announcer.say(['timeout', this.b.teamVo(team), ...(team !== this.b.mine ? ['rival_timeout'] : [])], { pri: 2, ttl: 3 });
  }

  substitution(team: number): void {
    announcer.say(['sub', this.b.teamVo(team), ...(team !== this.b.mine ? ['rival_sub'] : [])], { pri: 2, ttl: 3 });
  }

  // ------------------------------------------------------------ the rounds --

  roundStart(n: number, wins: number[], toWin: number, clash?: string | null, duel?: boolean): void {
    this.lowCalled.clear();
    this.fell.clear();
    this.combo.clear();
    this.ultAt.clear();
    if (clash || duel) {
      announcer.say(clash ? ['clash', `el_${clash}`, 'ready', 'bend'] : ['r5', this.draw('ready'), this.draw('go')], { pri: 3 });
      return;
    }
    const call: Clip[] = [`r${Math.min(5, n)}`];
    if (wins.some((w) => w === toWin - 1)) call.push(this.draw('match_point'));
    // Down two and back within one: say it.
    for (const t of [0, 1]) if (wins[1 - t] - wins[t] >= 2) this.bigDeficit[t] = true;
    if (!this.comebackCalled && [0, 1].some((t) => this.bigDeficit[t] && wins[1 - t] - wins[t] === 1)) { this.comebackCalled = true; call.push('comeback_on'); }
    call.push(this.draw('ready'), this.draw('go'));
    announcer.say(call, { pri: 3, ttl: 2 });
  }

  /** `standing` is how many of the winners are still on the deck. */
  roundEnd(winner: number | null, wins: number[], toWin: number, levelled: boolean, standing: number, closeOne: boolean): void {
    if (winner === null) { announcer.say(['draw', ...this.react('c_round_close', 0.5)], { pri: 3 }); return; }
    if (wins[winner] >= toWin) return; // the match call has it
    let call: Clip[];
    if (levelled) call = [this.draw('big_scream'), this.b.teamVo(winner), 'back_in_it'];
    else if (standing >= 3 && this.chance(0.6)) call = ['w_round_rout', this.b.teamVo(winner), this.draw('take_round')];
    else if (closeOne && this.chance(0.6)) call = ['w_round_close', this.b.teamVo(winner), this.draw('take_round')];
    else call = [this.b.teamVo(winner), this.draw('take_round')];
    // The co-host gets the round break.
    const bag: BagId = winner !== this.b.mine && this.chance(0.5) ? 'c_round_mine_lost' : standing >= 3 ? 'c_round_won_big' : 'c_round_close';
    call.push(...this.react(bag, 0.7));
    announcer.say(call, { pri: 3, follow: true, ttl: 3.5 });
  }

  matchEnd(winner: number | null, wins: number[], comeback: boolean, upset: boolean): void {
    if (winner === null) return;
    const sweep = wins[1 - winner] === 0;
    const call: Clip[] = comeback ? ['comeback', this.b.teamVo(winner), 'win_match', 'crowd']
      : ['full_time', this.b.teamVo(winner), 'win_match'];
    if (!comeback) call.push(sweep ? 'sweep' : upset ? 'upset' : this.chance(0.5) ? 'crowd' : 'what_a_play');
    call.push(upset ? 'c_end_upset' : sweep ? 'c_end_rout' : this.draw('c_end'));
    announcer.say(call, { pri: 3, follow: true, ttl: 4 });
  }

  // ------------------------------------------------------------ every frame --

  /** Watches for what no event reports (knockdowns, hanging by a thread) and fills dead air. */
  tick(fighting: boolean, clockSecs: number): void {
    const w = this.b.world;
    w.fighters.forEach((f, i) => {
      const down = f.state === 'down';
      if (down && !this.downSeen[i] && !f.falling && f.hp <= 0 && !this.fell.has(i)) {
        // A knockdown by damage, no ring-out: the deck numbers change all the same.
        const first = !this.firstBloodDone;
        this.firstBloodDone = true;
        announcer.say([this.draw(first ? 'first_blood' : 'ko'), ...this.numbers(f.team ?? 0)], { pri: 3 });
      }
      this.downSeen[i] = down;
      if (fighting && !down && !f.benched && f.hp > 0 && f.hp < (f.maxHp ?? 100) * 0.15 && !this.lowCalled.has(i)) {
        this.lowCalled.add(i);
        if (!announcer.onAir && this.chance(0.5)) announcer.say(['low_hp'], { pri: 1, ttl: 1 });
      }
    });
    if (!fighting || clockSecs <= 12) return;
    this.deadAir();
  }

  /** Fill a quiet spell: bring back something that missed the air, call a tight round, or let the co-host talk. */
  private deadAir(): void {
    const t = this.now;
    if (t - this.lastFiller < 9 || announcer.idleFor() < 4) return;
    this.lastFiller = t;
    const mem = this.memory.filter((m) => t - m.at < 25).pop();
    if (mem && this.chance(0.6)) {
      this.memory = this.memory.filter((m) => m !== mem);
      const pbp = this.chance(0.5) && mem.kind !== 'save';
      const clip: Clip = pbp ? (mem.kind === 'parry' ? 'recap_parry' : 'recap_hit')
        : mem.kind === 'parry' ? 'c_rc_parry' : mem.kind === 'save' ? 'c_rc_save' : 'c_rc_hit';
      announcer.say([clip], { pri: 1, ttl: 1 });
      return;
    }
    const w = this.b.world;
    const side = (s: number) => w.fighters.filter((f) => (f.team ?? 0) === s && !f.benched && f.state !== 'down');
    const a = side(0), c = side(1);
    const hp = (fs: typeof a) => fs.reduce((s, f) => s + f.hp / (f.maxHp ?? 100), 0) / Math.max(1, fs.length);
    const tight = a.length === c.length && a.length > 0 && Math.abs(hp(a) - hp(c)) < 0.18;
    // Alternate the two voices so the booth sounds like a conversation.
    const coHost = announcer.mode === 'full' && (tight ? this.fillerTurn++ % 2 === 1 : this.chance(0.5));
    if (coHost) announcer.say([this.b.tier === 0 && this.chance(0.15) ? 'c_b_cabbage' : this.draw('c_banter')], { pri: 1, ttl: 1 });
    else if (tight) announcer.say([this.draw('filler'), ...this.react('c_agree', 0.3)], { pri: 1, ttl: 1 });
  }
}
