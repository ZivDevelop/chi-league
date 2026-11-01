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
};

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
 * Plays chained clips through WebAudio. Lines queue; a new call with higher
 * priority cuts a stale queue so the voice stays on top of the action.
 */
/** The voice sits well above music and crowd. */
const ANNOUNCER_BOOST = 2.2;

export class Announcer {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private readonly buffers = new Map<string, AudioBuffer | null>();
  private readonly loading = new Map<string, Promise<AudioBuffer | null>>();
  private queue: { clips: Clip[]; priority: number; at: number }[] = [];
  private busyUntil = 0;
  private speaking: AudioBufferSourceNode[] = [];
  private currentPriority = 0;
  private volume = 0.9;
  enabled = true;

  constructor(private readonly base = './audio/vo/') {}

  setVolume(v: number): void {
    this.volume = v;
    if (this.gain) this.gain.gain.value = v * ANNOUNCER_BOOST;
  }

  /** Fetches and decodes every clip up front so calls are instant. */
  preload(): void {
    for (const id of Object.keys(VO_LINES)) void this.load(id);
  }

  /**
   * Queue a call. Priority: 1 chatter, 2 plays, 3 ring-outs/round results,
   * 4 the numbers after a ring-out. A call that outranks the one being spoken
   * cuts it off; chatter is dropped while the voice is busy; anything queued
   * goes stale after ~0.9s (round results after 2.5s), since a late call
   * about something that already happened sounds wrong.
   */
  say(clips: Clip[], priority = 1): void {
    if (!this.enabled) return;
    const ctx = this.audio();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now < this.busyUntil) {
      if (priority > this.currentPriority) { this.stop(); this.queue = []; }
      else if (priority <= 1) return;
      else { this.queue = this.queue.filter((q) => q.priority > priority); this.queue.push({ clips, priority, at: now }); return; }
    }
    void this.play(clips, priority);
  }

  stop(): void {
    for (const s of this.speaking) { try { s.stop(); } catch { /* already done */ } }
    this.speaking = [];
    this.busyUntil = 0;
  }

  /** Seconds since the voice last finished speaking (0 while speaking). */
  idleFor(): number {
    if (!this.ctx) return 0;
    return Math.max(0, this.ctx.currentTime - this.busyUntil);
  }

  dispose(): void {
    this.stop();
    this.queue = [];
  }

  private async play(clips: Clip[], priority: number): Promise<void> {
    const ctx = this.audio()!;
    const buffers = await Promise.all(clips.map((c) => this.load(c)));
    const parts = buffers.filter((b): b is AudioBuffer => !!b);
    if (!parts.length) return;
    this.currentPriority = priority;
    let t = Math.max(ctx.currentTime + 0.02, this.busyUntil);
    for (const b of parts) {
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.connect(this.gain!);
      src.start(t);
      this.speaking.push(src);
      src.onended = () => { this.speaking = this.speaking.filter((s) => s !== src); };
      // Clips are trimmed tight, so a small gap reads as natural phrasing.
      t += b.duration + 0.02;
    }
    this.busyUntil = t;
    setTimeout(() => this.next(), Math.max(0, (t - ctx.currentTime) * 1000) + 20);
  }

  private next(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.currentTime < this.busyUntil - 0.01) return;
    this.currentPriority = 0;
    const fresh = this.queue.filter((q) => ctx.currentTime - q.at < (q.priority >= 3 ? 2.5 : 0.9));
    this.queue = [];
    const q = fresh.sort((a, b) => b.priority - a.priority)[0];
    if (q) void this.play(q.clips, q.priority);
  }

  private audio(): AudioContext | null {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        this.gain = this.ctx.createGain();
        this.gain.gain.value = this.volume * ANNOUNCER_BOOST;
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

/** One voice for the whole session. */
export const announcer = new Announcer();
