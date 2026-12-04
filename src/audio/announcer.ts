/**
 * The arena announcer. Every line is a short recorded clip (public/audio/vo),
 * and calls are built by chaining clips: "[the Scorchtails] [take the round!]",
 * "[the waterbender] [is OUT!]", then "[And now it's one versus three!]".
 *
 * Naming: the announcer cannot say arbitrary generated names, so teams are
 * called by MASCOT (every club's mascot comes from the voiced pool, including
 * the player's — picked at career start) and benders by ELEMENT. A team with
 * an unvoiced mascot falls back to "the home side" / "the visitors". A bender
 * is named with their team in ONE clip, "[Scorchtails FIREBENDER!]", so the
 * call lands as a single hyped shout rather than two stitched pieces.
 */
import type { ElementId } from '@/data/elements';

const ELEMENTS: ElementId[] = ['fire', 'water', 'earth', 'air'];

export const MASCOT_CLIPS: Record<string, string> = {
  'Grudge Badgers': 'the Grudge Badgers!', Shellshockers: 'the Shellshockers!', Scorchtails: 'the Scorchtails!',
  Bearknuckles: 'the Bearknuckles!', 'Nap Attack': 'the Nap Attack!', 'Live Wires': 'the Live Wires!',
  'Banana Bandits': 'the Banana Bandits!', Mooseketeers: 'the Mooseketeers!', Chompers: 'the Chompers!',
  'Battering Rhinos': 'the Battering Rhinos!', Stampede: 'the Stampede!', Nightmares: 'the Nightmares!',
  'Tuxedo Brawlers': 'the Tuxedo Brawlers!', 'Mane Event': 'the Mane Event!', Flamechasers: 'the Flamechasers!',
  Henchmen: 'the Henchmen!', 'Prickly Customers': 'the Prickly Customers!', 'Soggy Doggies': 'the Soggy Doggies!',
  'Leafy Menace': 'the Leafy Menace!', 'Night Shift': 'the Night Shift!', Underdogs: 'the Underdogs!',
};

/** Every recordable line: clip id → exact script. Ids double as file names. */
export const VO_LINES: Record<string, string> = {
  ...Object.fromEntries(Object.keys(MASCOT_CLIPS).map((m) => [`team_${slug(m)}`, `the ${m.toUpperCase()}!`])),
  team_home: 'the HOME SIDE!',
  team_away: 'the VISITORS!',
  ...Object.fromEntries([...Object.keys(MASCOT_CLIPS).map(slug), 'home', 'away'].flatMap((t) => ELEMENTS.map((e) => [`bn_${t}_${e}`, `${t === 'home' ? 'Home side' : t === 'away' ? 'Visitors' : Object.keys(MASCOT_CLIPS).find((m) => slug(m) === t)} ${e.toUpperCase()}BENDER!`]))),
  star_hot: 'is UNSTOPPABLE tonight!', star_class: 'PURE CLASS! The best bender on the deck!',
  star_show: 'is putting on a SHOW! What a player!', star_again: 'AGAIN! Somebody STOP this bender!',
  star_watch: 'Keep your eyes on this one, folks! A SUPERSTAR!',
  el_fire: 'FIREBENDER!', el_water: 'WATERBENDER!', el_earth: 'EARTHBENDER!', el_air: 'AIRBENDER!',
  lg_0: 'the MUDPIT LEAGUE!', lg_1: 'the HARBOR CIRCUIT!', lg_2: 'the PROVINCIAL CUP!', lg_3: 'the GRAND ARENA CHAMPIONSHIP!',
  welcome: 'LADIES AND GENTLEMEN! Welcome to', versus: 'versus', tonight: 'Tonight, it is',
  r1: 'ROUND ONE!', r2: 'ROUND TWO!', r3: 'ROUND THREE!', r4: 'ROUND FOUR!', r5: 'ROUND FIVE! Winner takes ALL!',
  clash: 'ELEMENT CLASH! One on one, winner takes ALL!', ready: 'Benders ready...', bend: 'BEEEND!',
  save: 'with the CLUTCH SAVE! Unbelievable!', save2: 'is BACK from the brink!', save3: 'WHAT A SAVE! Not going in the water today!',
  hit_big: 'just DESTROYED them!', hit_big2: 'lands a MONSTER shot!', hit_combo: 'is on FIRE!',
  push_z3: 'gets BLASTED all the way to zone three! Jesus!',
  advance: 'charge into enemy territory!',
  out: 'is OUT!!', out2: 'is GONE! Bye bye!', out3: 'takes a SWIM!',
  ult: 'goes for the ULTIMATE!', here_comes: 'Here it comes! HERE IT COMES!',
  parry: 'PARRIED! Are you KIDDING me?!', block: 'What a BLOCK! Hell yes!',
  take_round: 'take the round! HELL YEAH!', win_match: 'WIN THE MATCH! HOLY SHIT!', draw: 'Time! It is a damn DRAW!',
  ten: 'TEN SECONDS! Move your asses!', time: 'TIME! That is the round!', last_one: 'is the LAST ONE STANDING! This is insane!',
  timeout: 'Timeout called by', sub: 'A substitution for',
  oh_my: 'OH MY GOD!', unbelievable: 'UN-BE-LIEVABLE!', what_a_play: 'WHAT A PLAY! Holy shit!', crowd: 'The crowd is going absolutely APESHIT!',
  ouch: 'OOOH! That had to hurt like hell!', full_time: 'AND THAT IS THE MATCH!', upset: 'WHAT AN UPSET! Nobody saw that shit coming!',
  cabbage: 'And some idiot threw a CABBAGE!',
  // Standalone screams the director drops in on the biggest moments.
  holy: 'HOLY SHIIIIT!', wtf: 'What the HELL was that?!', damn: 'DAAAMN!',
  sent_flying: 'is sent FLYING!', sent_flying2: 'gets launched into ORBIT!', sent_flying3: 'is BLASTED clean off the deck!',
  // The numbers after a ring-out, from the short-handed side: [their count]v[the other side's].
  sit_1v3: "And now it's ONE versus THREE! Can they do the IMPOSSIBLE?!", sit_1v2: 'One against TWO! Can they pull it off?!',
  sit_1v1: "It's ONE on ONE! THIS IS IT!", sit_2v3: 'Three on two! The pressure is ON!',
  sit_2v2: "Two on two! Anybody's game!",
  all_on_you: "It's ALL on you now!",
  // Filler for a tight round when nothing big is happening.
  close1: 'This one is NECK AND NECK!', close2: 'Nobody is giving an INCH out there!',
  close3: 'You could cut the tension with a KNIFE!', close4: 'Back and forth, back and forth! What a FIGHT!',
  close5: "Anybody's round! ANYBODY'S!", close6: 'Both teams trading HAYMAKERS out there!',
  comeback: 'HOLY SHIT, WHAT A COMEBACK!', back_in_it: 'and they are RIGHT back in this thing!',
  // The last bender standing against two or three: [team] [ELEMENT] [line].
  last_stand: 'is making a LAST STAND! Look at those EYES!',
  // Hot hands: [team] [ELEMENT] [line].
  amazing: 'is AMAZING today!', rampage: 'is on a RAMPAGE!', unstoppable: 'cannot be STOPPED! Somebody DO something!',
  one_man_army: 'is a one-person ARMY!', game_of_life: 'is having the game of their LIFE!', cooking: 'is absolutely COOKING out there!',
  // The pre-match show.
  pre_playoffs: "It's PLAYOFF night! Lose and you go HOME!",
  pre_last_won: 'won last time out, and they want MORE!', pre_last_lost: 'lost last time out, and they are ANGRY about it!',
  pre_streak: 'are on a HOT streak! Can anybody stop them?!', pre_skid: "can't buy a win right now! Tonight HAS to be different!",
  pre_first_meeting: 'These two have NEVER met before! Fresh blood!',
  pre_rivalry: 'Oh, there is BAD BLOOD between these two!', pre_grudge: 'And these two have HISTORY!',
  pre_revenge: 'want REVENGE tonight!',
  pre_matchup: 'Look at THIS matchup!', pre_mirror: 'A MIRROR match! Same element, ONE winner!',
  pre_fun_fact: 'Fun fact from the tunnel!', pre_cabbage: 'Somebody hide the CABBAGES!',
  pre_top: "It's a battle at the TOP of the table!", pre_bottom: 'Somebody down at the bottom has to win ONE eventually!',
  pre_favorites: 'are the big FAVORITES tonight!', pre_underdog: 'Nobody gives them a CHANCE! I LOVE it!',
  pre_tossup: 'On paper? This one is a COIN FLIP!',
  pre_zones: 'Benders, take your ZONES!',
  ...NEW_LINES_PBP(),
  ...NEW_LINES_COLOR(),
};

/**
 * Second recording session (one take each, kept under a 3,500 character budget;
 * see tools/vo-check.ts). Whole sentences with no names in them, so the common
 * moments can be called in one breath instead of stitched from pieces.
 */
function NEW_LINES_PBP(): Record<string, string> {
  return {
    // Whole-sentence calls.
    w_out1: "And they're OUT! Into the drink!", w_out2: 'Ring-out! GOODBYE!', w_out3: 'Over the edge and into the WATER!',
    w_out4: 'SPLASHDOWN! See you next round!', w_out5: "That's a ring-out, folks!",
    w_hit1: 'What a HIT! Right on the button!', w_hit2: 'BOOM! Felt that one up here!', w_hit3: "Oh, that one's gonna leave a MARK!",
    w_hit4: 'Clean shot, right down the middle!', w_combo: "They're stringing a COMBO together!",
    w_parry1: 'Turned it right back! What timing!', w_parry2: 'Read it like a BOOK!',
    w_block1: 'Guard is UP! Nothing gets through!', w_block2: 'Shrugged that right off!',
    w_ult1: 'Here comes the BIG one!', w_ult2: "They're charging the ULTIMATE!",
    w_ultland1: 'The ultimate CONNECTS! Devastating!', w_ultland2: 'Full power, direct HIT!', w_ultmiss: 'The ultimate goes WIDE! What a waste!',
    w_save1: 'Hanging on by their FINGERNAILS!', w_save2: 'Saved it at the very last second!',
    w_zone2: 'Pushed back to zone two!', w_zone2b: 'Losing ground! Back they go!', w_push3: 'Back to zone three! On the edge!',
    w_round1: 'And that is the ROUND!', w_round_rout: "Round over, and it wasn't even CLOSE!", w_round_close: 'By the skin of their TEETH! What a round!',
    // Moments that had no voice.
    first_blood1: 'FIRST BLOOD!', first_blood2: 'And we have our first knockout!',
    ko1: 'Down they go! Out cold!', ko2: 'Knocked OUT! Lights out!', ko3: "That's a knockout! They are DONE!",
    match_point1: "MATCH POINT! One more round!", match_point2: 'This is it. Match point!',
    surge_spent: 'The surge is GONE! Running on fumes!', clutch_fail: 'Tried to save it, and NO! Into the water!',
    rival_sub: 'Fresh legs coming on!', rival_timeout: 'They need to talk this one over!',
    ot1: 'SUDDEN DEATH! Next push wins it!', ot2: 'Overtime! Nobody wants to blink!',
    low_hp: 'Hanging on by a THREAD!', rout: 'This is turning into a ROUT!', sweep: 'A clean SWEEP! Not a single round dropped!',
    comeback_on: "Don't look now, but a COMEBACK is on!", double_out: 'TWO in the water at once! Chaos!',
    recap_parry: 'What a parry that was earlier!', recap_hit: 'Still thinking about that big hit!',
    // More takes on the most frequent calls.
    out4: 'is in the WATER!', out5: 'is all washed up!',
    sit_2v3b: 'Down a bender! Three against two!', sit_1v2b: 'Last one standing, against TWO!', sit_2v2b: 'Even numbers again! Two apiece!',
    sit_1v1b: 'One on one! Winner takes the round!', sit_1v3b: 'Alone against THREE! Good luck!',
    take_round2: 'grab the round! What a performance!', take_round3: 'take it! That round is THEIRS!',
    go1: 'Here we GO!', go2: 'FIGHT!', ready2: 'Benders, get set...', ten2: 'Ten seconds left! Make it count!',
  };
}

/** The co-host: calmer, drier, talks in the gaps. Every id starts with `c_`. */
function NEW_LINES_COLOR(): Record<string, string> {
  return {
    // Reactions after a big call.
    c_wow: 'Wow. Just wow.', c_ouch: 'Oof. I felt that from here.', c_told: "I told you! Didn't I tell you?",
    c_textbook: 'Textbook. Absolutely textbook.', c_noway: 'No way. No WAY!', c_mistake: 'Big mistake. Huge.',
    c_brutal: 'That is just brutal.', c_love: 'Oh, I love that. I LOVE that.', c_cold: 'Ice cold. Not even blinking.',
    c_hurt: "That's gonna hurt in the morning.", c_laugh: 'Ha! Unreal!', c_towel: 'Hope they packed a towel!',
    c_agree: 'You got that right!', c_yeah: 'Oh, absolutely!',
    // Dead air.
    c_b_footwork: "Watch the footwork. Rounds are won there.", c_b_chi: "Somebody's sitting on a lot of chi.",
    c_b_patient: 'Both sides being real patient right now.', c_b_edge: 'Nobody wants to be near that edge.',
    c_b_zones: "It's all about holding the middle.", c_b_crowd: 'Listen to this crowd! They want more!',
    c_b_hot: 'Is it just me, or is it hot in here?', c_b_move: "Somebody's gotta make a move soon.",
    c_b_cabbage: 'Who threw a cabbage? Seriously?', c_b_legs: 'You can see the legs getting heavy now.',
    // Round breaks.
    c_rb_momentum: "Momentum's all one way right now.", c_rb_adjust: 'They need to adjust, and fast.',
    c_rb_close: 'Could have gone either way.', c_rb_control: 'Total control. Nothing to fix there.',
    c_rb_shake: "Shake it off. Next round's a new round.", c_rb_ult: 'Saving those ultimates is gonna matter.',
    // After the match.
    c_end_win: 'What a performance. They earned that.', c_end_upset: 'Nobody saw that coming. Nobody!',
    c_end_close: 'Instant classic. I need to sit down.', c_end_rout: 'Over early. Total domination.',
    // Looking back in a quiet moment.
    c_rc_parry: "Still can't believe that parry.", c_rc_hit: 'That big hit earlier changed everything.',
    c_rc_save: 'That edge save earlier? Unreal.',
  };
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '');
}

export type Clip = keyof typeof VO_LINES | string;

export const teamClip = (mascot: string, side: 0 | 1): Clip => (MASCOT_CLIPS[mascot] ? `team_${slug(mascot)}` : side === 0 ? 'team_home' : 'team_away');
export const elementClip = (e: ElementId): Clip => `el_${e}`;
/** One clip for a bender: their team and element in a single shout. */
export const benderClip = (mascot: string, side: 0 | 1, e: ElementId): Clip =>
  `bn_${MASCOT_CLIPS[mascot] ? slug(mascot) : side === 0 ? 'home' : 'away'}_${e}`;

/**
 * The broadcast booth: two voices sharing one mic. The play-by-play announcer
 * calls the action; the co-host (clip ids starting `c_`) reacts in the gaps.
 *
 * How a call reaches the air:
 *  - Calls made within one short window are MERGED: the best one leads and any
 *    result or follow-up rides on after it, so a fall, the ring-out numbers and
 *    the round result come out as one sentence instead of three fighting calls.
 *  - Nothing is cut mid-word. A bigger call waits for the clip on air to end
 *    and takes over from there; only a much bigger call (two levels up) with a
 *    long clip still to go cuts in, and then with a short fade.
 *  - `follow` calls chain on to the line on air ("[X is OUT!] [ONE versus THREE!]").
 *  - Everything else waits in a small queue and goes stale after its `ttl`, since
 *    a late call about something that already happened sounds wrong.
 */
export interface SayOptions {
  /** 1 chatter, 2 plays, 3 knockouts and results, 4 the numbers and big swings, 5 must-air moments. */
  pri?: number;
  /** Seconds the call may wait for the mic before it is dropped. */
  ttl?: number;
  /** Chain on to the line on air rather than compete with it. */
  follow?: boolean;
}

export type CommentaryMode = 'full' | 'solo' | 'off';

/** The voice sits well above music and crowd. */
const ANNOUNCER_BOOST = 2.2;
/** How long calls are gathered before the best of them goes on air. */
const MERGE_WINDOW = 0.06;
/** Clips are trimmed to a short tail; joins inside one speaker overlap that tail. */
const JOIN_OVERLAP = 0.03;
/** A breath between the two voices handing over. */
const HANDOVER_GAP = 0.18;
const DEFAULT_TTL = (pri: number) => (pri <= 1 ? 1.2 : pri === 2 ? 2 : 3.5);

interface Call { clips: Clip[]; pri: number; ttl: number; follow: boolean; at: number; retried?: boolean }
interface Part { src: AudioBufferSourceNode; gain: GainNode; start: number; end: number; color: boolean }

export const isColor = (c: Clip): boolean => c.startsWith('c_');

const DEBUG = typeof location !== 'undefined' && /[?&]vo=debug\b/.test(location.search);

export class Announcer {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private pans: { pbp: StereoPannerNode; color: StereoPannerNode } | null = null;
  private readonly buffers = new Map<string, AudioBuffer | null>();
  private readonly loading = new Map<string, Promise<AudioBuffer | null>>();
  private queue: Call[] = [];
  private pending: Call[] = [];
  private pendingTimer = 0;
  private parts: Part[] = [];
  private busyUntil = 0;
  private currentPri = 0;
  private nextTimer = 0;
  private volume = 0.9;
  private speaking = false;
  mode: CommentaryMode = 'full';
  /** Told when the booth starts and stops talking (the music ducks under it). */
  onSpeaking: ((on: boolean) => void) | null = null;
  /** Per outcome counts, for `?vo=debug` and the tools. */
  readonly stats: Record<string, number> = { said: 0, merged: 0, followed: 0, queued: 0, stale: 0, dropped: 0, cut: 0, takeover: 0, handover: 0 };

  constructor(private readonly base = './audio/vo/') {}

  get enabled(): boolean { return this.mode !== 'off'; }
  set enabled(on: boolean) { this.mode = on ? (this.mode === 'off' ? 'full' : this.mode) : 'off'; }

  setVolume(v: number): void {
    this.volume = v;
    if (this.gain) this.gain.gain.value = v * ANNOUNCER_BOOST;
  }

  setMode(mode: CommentaryMode): void {
    this.mode = mode;
    if (mode === 'off') this.stop(true);
  }

  /** Fetches and decodes every clip up front so calls are instant. */
  preload(): void {
    for (const id of Object.keys(VO_LINES)) void this.load(id);
  }

  /** False once a clip is known to have no recording, or the co-host is muted (so callers can pick another). */
  has(id: Clip): boolean {
    if (this.mode === 'solo' && isColor(id)) return false;
    return this.buffers.get(id) !== null;
  }

  /** Priority of the line on air (0 when quiet). */
  get onAir(): number { return this.speakingNow() ? this.currentPri : 0; }

  /** Queue a call. `opts` may be a bare priority, as before. */
  say(clips: Clip[], opts: SayOptions | number = {}): void {
    if (!this.enabled) return;
    const ctx = this.audio();
    if (!ctx) return;
    const o = typeof opts === 'number' ? { pri: opts } : opts;
    const pri = o.pri ?? 1;
    const list = this.mode === 'solo' ? clips.filter((c) => !isColor(c)) : clips;
    if (!list.length) return;
    this.pending.push({ clips: list, pri, ttl: o.ttl ?? DEFAULT_TTL(pri), follow: !!o.follow, at: ctx.currentTime });
    if (!this.pendingTimer) this.pendingTimer = window.setTimeout(() => this.flush(), MERGE_WINDOW * 1000);
  }

  /** Silence the booth. With `fade`, the line on air dips out over a moment instead of clicking off. */
  stop(fade = false): void {
    clearTimeout(this.pendingTimer); this.pendingTimer = 0; this.pending = [];
    this.queue = [];
    this.cut(fade ? 0.15 : 0.01);
  }

  /** Seconds since the voice last finished speaking (0 while speaking). */
  idleFor(): number {
    if (!this.ctx) return 999;
    return Math.max(0, this.ctx.currentTime - this.busyUntil);
  }

  /** Let the line on air finish, then go quiet. */
  dispose(): void {
    clearTimeout(this.pendingTimer); this.pendingTimer = 0; this.pending = [];
    this.queue = [];
    if (DEBUG) console.info('[vo] match stats', { ...this.stats });
  }

  // ------------------------------------------------------------ scheduling --

  private flush(): void {
    this.pendingTimer = 0;
    const batch = this.pending.sort((a, b) => b.pri - a.pri);
    this.pending = [];
    if (!batch.length) return;
    // The best call leads; follow-ups and results ride along behind it, the rest compete as usual.
    const lead = { ...batch[0], clips: [...batch[0].clips] };
    const rest: Call[] = [];
    for (const c of batch.slice(1)) {
      if ((c.follow || c.pri >= 3) && lead.clips.length + c.clips.length <= 6) { lead.clips.push(...c.clips); this.stats.merged++; this.log('merged', c); }
      else rest.push(c);
    }
    this.offer(lead);
    for (const c of rest) this.offer(c);
  }

  private offer(c: Call): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    if (!this.speakingNow()) { this.play(c, now); return; }
    // Chain on to the line on air.
    if (c.follow && this.busyUntil - now < c.ttl) { this.stats.followed++; this.log('follow', c); this.play(c, this.busyUntil, true); return; }
    if (c.pri > this.currentPri) {
      const onAir = this.parts.find((p) => p.start <= now + 0.01 && p.end > now);
      const left = onAir ? onAir.end - now : 0;
      if (c.pri >= this.currentPri + 2 && left > 0.7) {
        // Much bigger news with a long clip still going: dip it out and take the mic.
        this.stats.cut++; this.log('cut-in', c);
        this.cut(0.08);
        this.play(c, now + 0.08);
        return;
      }
      // Bigger news: let the clip on air land, drop the rest of that line, then take over.
      const at = onAir ? onAir.end - JOIN_OVERLAP : now;
      this.dropAfter(at);
      this.stats.takeover++; this.log('takeover', c);
      this.play(c, Math.max(now, at));
      return;
    }
    if (c.pri <= 1 && this.queue.some((q) => q.pri > 1)) { this.stats.dropped++; this.log('dropped', c); return; }
    this.queue.push(c);
    this.queue.sort((a, b) => b.pri - a.pri || a.at - b.at);
    for (const d of this.queue.splice(3)) { this.stats.dropped++; this.log('dropped', d); }
    this.stats.queued++; this.log('queued', c);
  }

  /**
   * Books a call on air from `at`. Clips are normally preloaded, so this runs
   * synchronously; one still loading is skipped rather than stalling the line.
   */
  private play(c: Call, at: number, append = false): void {
    const ctx = this.ctx!;
    const parts = c.clips.map((id) => ({ id, b: this.buffers.get(id) })).filter((p): p is { id: string; b: AudioBuffer } => !!p.b);
    const missing = c.clips.filter((id) => !this.buffers.has(id));
    if (missing.length && !c.retried) {
      // Not decoded yet (the very first calls of a session): wait for it once, then go.
      void Promise.all(missing.map((id) => this.load(id))).then(() => this.offer({ ...c, retried: true }));
      return;
    }
    if (!parts.length) { this.log('silent', c); return; }
    let t = Math.max(ctx.currentTime + 0.02, at);
    if (append) t = Math.max(t, this.busyUntil - JOIN_OVERLAP);
    this.currentPri = append ? Math.max(this.currentPri, c.pri) : c.pri;
    let prev: boolean | null = append ? (this.parts[this.parts.length - 1]?.color ?? null) : null;
    for (const { id, b } of parts) {
      const color = isColor(id);
      // Handing the mic to the other voice gets a breath; one speaker runs straight on.
      if (prev !== null && prev !== color) { t += HANDOVER_GAP + JOIN_OVERLAP; this.stats.handover++; }
      const src = ctx.createBufferSource();
      src.buffer = b;
      const g = ctx.createGain();
      src.connect(g).connect(color ? this.pans!.color : this.pans!.pbp);
      src.start(t);
      const part: Part = { src, gain: g, start: t, end: t + b.duration, color };
      this.parts.push(part);
      src.onended = () => { this.parts = this.parts.filter((p) => p !== part); };
      t += b.duration - JOIN_OVERLAP;
      prev = color;
    }
    this.busyUntil = t + JOIN_OVERLAP;
    this.stats.said++;
    this.log(append ? 'chained' : 'said', c);
    this.setSpeaking(true);
    this.armNext();
  }

  private armNext(): void {
    const ctx = this.ctx!;
    clearTimeout(this.nextTimer);
    this.nextTimer = window.setTimeout(() => this.next(), Math.max(0, (this.busyUntil - ctx.currentTime) * 1000) + 15);
  }

  private next(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.currentTime < this.busyUntil - 0.01) { this.armNext(); return; }
    this.currentPri = 0;
    const now = ctx.currentTime;
    const fresh = this.queue.filter((q) => now - q.at < q.ttl);
    for (const s of this.queue) if (!fresh.includes(s)) { this.stats.stale++; this.log('stale', s); }
    this.queue = [];
    if (fresh[0]) { this.play(fresh[0], now); return; }
    this.setSpeaking(false);
  }

  /** Stop every clip booked to start at or after `t`; the one on air keeps going. */
  private dropAfter(t: number): void {
    for (const p of this.parts) if (p.start >= t - 0.005) { try { p.src.stop(); } catch { /* not started */ } }
    this.parts = this.parts.filter((p) => p.start < t - 0.005);
    this.busyUntil = Math.min(this.busyUntil, t + JOIN_OVERLAP);
  }

  /** Fade out whatever is on air over `fade` seconds and clear the booking. */
  private cut(fade: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const p of this.parts) {
      try {
        if (p.start > now) { p.src.stop(); continue; }
        p.gain.gain.setValueAtTime(p.gain.gain.value, now);
        p.gain.gain.linearRampToValueAtTime(0.0001, now + fade);
        p.src.stop(now + fade + 0.01);
      } catch { /* already done */ }
    }
    this.parts = [];
    this.busyUntil = Math.min(this.busyUntil, now + fade);
    this.currentPri = 0;
    this.armNext();
  }

  private speakingNow(): boolean {
    return !!this.ctx && this.ctx.currentTime < this.busyUntil - 0.01;
  }

  private setSpeaking(on: boolean): void {
    if (on === this.speaking) return;
    this.speaking = on;
    this.onSpeaking?.(on);
  }

  private log(what: string, c: Call): void {
    if (DEBUG) console.debug(`[vo] ${what.padEnd(8)} p${c.pri} ${c.clips.join(' + ')}`);
  }

  private audio(): AudioContext | null {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        this.gain = this.ctx.createGain();
        this.gain.gain.value = this.volume * ANNOUNCER_BOOST;
        // Two seats in the booth: the caller a touch left, the co-host a touch right.
        const pbp = this.ctx.createStereoPanner(); pbp.pan.value = -0.12;
        const color = this.ctx.createStereoPanner(); color.pan.value = 0.18;
        pbp.connect(this.gain); color.connect(this.gain);
        this.pans = { pbp, color };
        // A limiter keeps the boosted voice loud without clipping on the screams.
        const limiter = this.ctx.createDynamicsCompressor();
        limiter.threshold.value = -10; limiter.ratio.value = 12; limiter.attack.value = 0.003; limiter.release.value = 0.15;
        this.gain.connect(limiter).connect(this.ctx.destination);
      } catch { return null; }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private load(id: string): Promise<AudioBuffer | null> {
    if (this.buffers.has(id)) return Promise.resolve(this.buffers.get(id)!);
    const pending = this.loading.get(id);
    if (pending) return pending;
    const ctx = this.audio();
    if (!ctx) return Promise.resolve(null);
    const p = fetch(`${this.base}${id}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
      .then((data) => ctx.decodeAudioData(data))
      .catch(() => null)
      .then((b) => { this.buffers.set(id, b); this.loading.delete(id); return b; });
    this.loading.set(id, p);
    return p;
  }
}

/** One booth for the whole session. */
export const announcer = new Announcer();
