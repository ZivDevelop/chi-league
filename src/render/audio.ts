import type { ElementId } from '@/data/elements';

/** How far a guard's footsteps carry, in metres. */
const STEP_RANGE = 26;
/** Below this speed a guard is standing, shuffling, or fighting — not walking. */
const STEP_MIN_SPEED = 0.6;
/** Concurrent walk loops. Past a handful it is a crowd, not information. */
const STEP_MAX_VOICES = 6;

/** Concurrent voices per kind. Over the cap, a new voice steals the least important old one. */
const SYNTH_CAP = 9;
const SAMPLE_CAP = 6;

/** Distance attenuation: full level inside REF metres, then an inverse rolloff. */
const DIST_REF = 6;
const DIST_ROLLOFF = 0.09;
const DIST_FLOOR = 0.12;

/**
 * How much a voice matters when the pool is full. A stolen voice is always
 * one of equal or lower priority, oldest first, so a KO never loses its
 * voice to a footstep and a flurry of chip hits recycles its own voices.
 */
const Pri = { Bed: 0, Detail: 1, Move: 2, Contact: 3, Big: 4 } as const;

/** Sample banks. Each name maps to 3–5 recorded variants in public/audio/sfx/manifest.json. */
type Bank =
  | 'fire_ignite' | 'fire_roar' | 'fire_loop'
  | 'wind_gust' | 'whoosh' | 'water_splash'
  | 'rock_crack' | 'rock_crumble'
  | 'hit_light' | 'hit_heavy' | 'block' | 'parry' | 'dodge'
  | 'grunt_a' | 'grunt_b' | 'grunt_c' | 'hurt_a' | 'hurt_b' | 'hurt_c'
  | 'step_stone' | 'step_dirt'
  | 'crowd_gasp' | 'crowd_swell' | 'crowd_roar';

interface Voice { kind: 'synth' | 'sample'; pri: number; born: number; env: GainNode; src: AudioScheduledSourceNode }

interface PlayOpts {
  gain?: number;
  pitch?: number;
  /** Random spread applied to both pitch and gain (0.12 = ±12%). */
  spread?: number;
  delay?: number;
  send?: number;
  pri?: number;
  /** Start this many seconds into the buffer. */
  offset?: number;
  /** Fade out and stop after this many seconds (for trimming long beds). */
  length?: number;
}

/** Which effort voice an element's fighters use when the caller doesn't say. */
const VOICE_OF: Record<ElementId, number> = { fire: 0, water: 1, earth: 2, air: 1 };

/**
 * Combat audio: recorded samples first, synthesis underneath.
 *
 * Every event plays a round-robin variant of a recorded sample with a little
 * pitch and gain spread, so twenty hits in a row are twenty different hits.
 * The old procedural voices stay as the fallback when a bank failed to load,
 * and as a quiet low-end layer that gives the recordings weight.
 *
 * Signal flow:
 *   voice -> [spatial gain+pan] -> dry -------------------\
 *                               \-> send -> convolver ----> master -> limiter -> out
 *
 * Positional: call `listen()` once a frame with the camera, then
 * `sfx.at(pos).hit(...)` — every voice that call starts is attenuated and
 * panned from the camera. Without `at()` a sound plays centred at full level.
 *
 * Sample sources and licences: public/CREDITS.md.
 *
 * Must be constructed from a user gesture; browsers will not start an
 * AudioContext otherwise.
 */
export class Sfx {
  private readonly banks = new Map<Bank, AudioBuffer[]>();
  /** Shuffle-bag order per bank: every variant plays once before any repeats. */
  private readonly bags = new Map<Bank, number[]>();
  private readonly lastPlayed = new Map<Bank, number>();
  private readonly live = new Set<Voice>();

  /** The looping walk cycle every moving guard is heard through. */
  private footsteps: AudioBuffer | null = null;
  /** One live walk loop per audible guard, keyed by fighter id. */
  private readonly walkers = new Map<number, { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode; rate: number }>();

  private listener: { x: number; z: number; yaw: number } | null = null;
  /** Where the sounds of the current call come from; cleared after the call's synchronous work. */
  private emitter: { x: number; z: number } | null = null;
  /** Cached spatial node for the current emitter, so one event's voices share a single gain+pan. */
  private spatial: { dry: GainNode; send: GainNode } | null = null;
  /** Priority given to voices started by the current public call. */
  private pri: number = Pri.Move;

  private readonly ctx: AudioContext;
  private readonly master: GainNode;
  private readonly duckBus: GainNode;
  get volume(): number { return this.master.gain.value; }
  private readonly dry: GainNode;
  private readonly send: GainNode;
  private readonly noise: AudioBuffer;
  /** The music bed's own fader, dipped while the booth is talking. */
  private readonly bed: GainNode;

  /** Sustained flame-jet voice, non-null only while the stream is firing. */
  private jetVoice: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  /** The arena music loop. Null when it is off or has never been started. */
  private ambience: { gain: GainNode; source: AudioBufferSourceNode } | null = null;
  private music: Promise<AudioBuffer | null> | null = null;
  private ambienceEnabled = true;

  constructor(volume = 0.5, ambienceEnabled = true) {
    this.ambienceEnabled = ambienceEnabled;
    this.ctx = new AudioContext();

    // A limiter on the master bus: layered voices clip easily, and clipping is
    // the single fastest way to make audio sound amateur.
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    limiter.connect(this.ctx.destination);

    // Everything dips together while the booth is talking (see duck()).
    this.duckBus = this.ctx.createGain();
    this.duckBus.connect(limiter);
    this.master = this.ctx.createGain();
    this.master.gain.value = volume;
    this.master.connect(this.duckBus);

    this.dry = this.ctx.createGain();
    this.dry.gain.value = 0.85;
    this.dry.connect(this.master);

    const convolver = this.ctx.createConvolver();
    convolver.buffer = this.makeImpulse(0.8, 3.2);
    const wet = this.ctx.createGain();
    wet.gain.value = 0.08;
    convolver.connect(wet).connect(this.master);

    this.send = this.ctx.createGain();
    this.send.gain.value = 0.2;
    this.send.connect(convolver);

    // The music bed runs through its own fader so it can sit under the announcer.
    this.bed = this.ctx.createGain();
    this.bed.connect(this.dry);
    const bedTap = this.ctx.createGain();
    bedTap.gain.value = 0.5;
    this.bed.connect(bedTap).connect(this.send);

    this.noise = this.makeNoise();
    void this.loadBanks();
    void this.loadFootsteps();
  }

  // ---------------------------------------------------------------- //
  // loading
  // ---------------------------------------------------------------- //

  private async decode(path: string): Promise<AudioBuffer | null> {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}${path}`);
      if (!response.ok) return null;
      return await this.ctx.decodeAudioData(await response.arrayBuffer());
    } catch { return null; }
  }

  private async loadBanks(): Promise<void> {
    let manifest: Partial<Record<Bank, string[]>>;
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}audio/sfx/manifest.json`);
      if (!response.ok) return;
      manifest = await response.json() as Partial<Record<Bank, string[]>>;
    } catch { return; /* Procedural voices remain the whole soundscape. */ }
    await Promise.all(Object.entries(manifest).map(async ([bank, files]) => {
      const buffers = (await Promise.all((files ?? []).map(f => this.decode(`audio/sfx/${f}`))))
        .filter((b): b is AudioBuffer => b !== null);
      if (buffers.length) this.banks.set(bank as Bank, buffers);
    }));
  }

  private async loadFootsteps(): Promise<void> {
    this.footsteps = await this.decode('audio/sfx/footsteps_loop.mp3');
  }

  /** True once a bank has at least one decoded variant. */
  has(bank: Bank): boolean { return this.banks.has(bank); }

  // ---------------------------------------------------------------- //
  // voice pool
  // ---------------------------------------------------------------- //

  /**
   * Makes room for one more voice of `kind` at `pri`. Under the cap that is
   * free; over it, the least important voice no more important than this one
   * (oldest first among equals) is faded out in 25 ms and its slot reused.
   * Returns false only when everything playing outranks the newcomer.
   */
  private claim(kind: Voice['kind'], pri: number): boolean {
    const cap = kind === 'synth' ? SYNTH_CAP : SAMPLE_CAP;
    let count = 0;
    let victim: Voice | null = null;
    for (const v of this.live) {
      if (v.kind !== kind) continue;
      count++;
      if (v.pri <= pri && (!victim || v.pri < victim.pri || (v.pri === victim.pri && v.born < victim.born))) victim = v;
    }
    if (count < cap) return true;
    if (!victim) return false;
    this.kill(victim);
    return true;
  }

  private kill(v: Voice): void {
    this.live.delete(v);
    const t = this.now;
    v.env.gain.cancelScheduledValues(t);
    v.env.gain.setValueAtTime(Math.max(0.0001, v.env.gain.value), t);
    v.env.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
    try { v.src.stop(t + 0.03); } catch { /* already stopped */ }
  }

  private track(kind: Voice['kind'], pri: number, env: GainNode, src: AudioScheduledSourceNode, cleanup: () => void): void {
    const voice: Voice = { kind, pri, born: this.now, env, src };
    this.live.add(voice);
    src.onended = () => { this.live.delete(voice); cleanup(); };
  }

  /** Voices currently sounding, by kind — for the debug overlay and tests. */
  private readonly gates = new Map<string, number>();
  /** True (skip) when the same kind of sound fired less than `ms` ago: a burst of hits reads as one beat, not a pile-up. */
  private gate(key: string, ms: number): boolean {
    const now = performance.now();
    const last = this.gates.get(key) ?? -1e9;
    if (now - last < ms) return true;
    this.gates.set(key, now);
    return false;
  }

  voiceCount(): { synth: number; sample: number } {
    let synth = 0;
    let sample = 0;
    for (const v of this.live) if (v.kind === 'synth') synth++; else sample++;
    return { synth, sample };
  }

  // ---------------------------------------------------------------- //
  // spatialisation
  // ---------------------------------------------------------------- //

  /** The camera, once a frame. Bearing uses the same convention as `steps()`. */
  listen(x: number, z: number, yaw = 0): void {
    this.listener = { x, z, yaw };
  }

  /**
   * Positions the sounds started by the next call(s) in this tick:
   * `sfx.at(e.pos).hit(dmg, el)`. Cleared automatically afterwards.
   */
  at(pos: { x: number; z: number } | null | undefined): this {
    if (!pos) return this;
    if (!this.emitter) queueMicrotask(() => { this.emitter = null; this.spatial = null; });
    this.emitter = { x: pos.x, z: pos.z };
    this.spatial = null;
    return this;
  }

  /** Dry and send inputs for the current emitter: attenuated by distance, panned by bearing. */
  private outputs(): { dry: AudioNode; send: AudioNode } {
    const e = this.emitter;
    const l = this.listener;
    if (!e || !l) return { dry: this.dry, send: this.send };
    if (this.spatial) return this.spatial;
    const dx = e.x - l.x;
    const dz = e.z - l.z;
    const distance = Math.hypot(dx, dz);
    const level = Math.max(DIST_FLOOR, 1 / (1 + DIST_ROLLOFF * Math.max(0, distance - DIST_REF)));
    const bearing = Math.atan2(dx, -dz) - l.yaw;
    const pan = this.ctx.createStereoPanner();
    // Distant sounds pan fully; one at the camera's feet sits in the middle.
    pan.pan.value = Math.sin(bearing) * 0.75 * Math.min(1, distance / 3);
    const dry = this.ctx.createGain();
    dry.gain.value = level;
    // Reverb falls off slower than direct sound: distance reads as "more room".
    const send = this.ctx.createGain();
    send.gain.value = Math.sqrt(level);
    dry.connect(pan).connect(this.dry);
    send.connect(this.send);
    this.spatial = { dry, send };
    // Released once every voice through it has ended; generous because tails are long.
    window.setTimeout(() => { dry.disconnect(); pan.disconnect(); send.disconnect(); }, 6000);
    return this.spatial;
  }

  /** Routes a voice to both the dry bus and the reverb send. */
  private route(node: AudioNode, sendAmount = 1): void {
    const out = this.outputs();
    node.connect(out.dry);
    if (sendAmount > 0) {
      const tap = this.ctx.createGain();
      tap.gain.value = sendAmount;
      node.connect(tap).connect(out.send);
    }
  }

  // ---------------------------------------------------------------- //
  // sample playback
  // ---------------------------------------------------------------- //

  /** Next variant from the bank's shuffle bag, never the one just played. */
  private pick(bank: Bank, buffers: AudioBuffer[]): AudioBuffer {
    if (buffers.length === 1) return buffers[0];
    let bag = this.bags.get(bank);
    if (!bag || bag.length === 0) {
      bag = buffers.map((_, i) => i);
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
      // pop() takes from the end: don't let a fresh bag open with the variant that just closed the last one.
      if (bag[bag.length - 1] === this.lastPlayed.get(bank)) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
      this.bags.set(bank, bag);
    }
    const index = bag.pop()!;
    this.lastPlayed.set(bank, index);
    return buffers[index];
  }

  /**
   * Plays one variant of a bank. Returns false when the bank is not loaded
   * (yet, or at all) so the caller can fall back to synthesis.
   */
  private play(bank: Bank, opts: PlayOpts = {}): boolean {
    const buffers = this.banks.get(bank);
    if (!buffers) return false;
    const { gain = 0.5, pitch = 1, spread = 0.12, delay = 0, send = 0.35, pri = this.pri, offset = 0, length } = opts;
    if (!this.claim('sample', pri)) return true; // Outranked: the bank exists, the moment is just full.
    const t0 = this.now + delay;
    const buffer = this.pick(bank, buffers);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = this.vary(pitch, spread);
    const env = this.ctx.createGain();
    const level = this.vary(gain, spread);
    env.gain.setValueAtTime(level, t0);
    source.connect(env);
    this.route(env, send);
    source.start(t0, Math.min(offset, Math.max(0, buffer.duration - 0.05)));
    if (length !== undefined && length < buffer.duration) {
      env.gain.setValueAtTime(level, t0 + Math.max(0.01, length - 0.12));
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
      source.stop(t0 + length + 0.02);
    }
    this.track('sample', pri, env, source, () => { source.disconnect(); env.disconnect(); });
    return true;
  }

  /** Plays the first bank that is loaded. */
  private playAny(banks: Bank[], opts: PlayOpts = {}): boolean {
    for (const b of banks) if (this.play(b, opts)) return true;
    return false;
  }

  /** Runs `fn` with every voice it starts at priority `pri`. */
  private withPri(pri: number, fn: () => void): void {
    const prev = this.pri;
    this.pri = pri;
    try { fn(); } finally { this.pri = prev; }
  }

  // ---------------------------------------------------------------- //
  // synthesis (fallback + low-end layer)
  // ---------------------------------------------------------------- //

  resume(): void {
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolume(value: number): void {
    this.master.gain.setTargetAtTime(value, this.ctx.currentTime, 0.02);
  }

  private get now(): number {
    return this.ctx.currentTime;
  }

  private makeNoise(): AudioBuffer {
    const length = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  /** Exponentially decaying noise — a serviceable stand-in for a real room. */
  private makeImpulse(seconds: number, decay: number): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const impulse = this.ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const early = i < rate * 0.03 ? 1.6 : 1;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * early;
      }
    }
    return impulse;
  }

  /** Filtered noise burst. */
  private hiss(opts: {
    duration: number; gain: number; type: BiquadFilterType; from: number; to: number;
    q?: number; delay?: number; send?: number;
  }): void {
    if (!this.claim('synth', this.pri)) return;
    const { duration, gain, type, from, to, q = 1, delay = 0, send = 0.7 } = opts;
    const t0 = this.now + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, to), t0 + duration);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.012, duration * 0.2));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter).connect(env);
    this.route(env, send);
    src.start(t0);
    src.stop(t0 + duration + 0.05);
    this.track('synth', this.pri, env, src, () => { src.disconnect(); filter.disconnect(); env.disconnect(); });
  }

  /** Pitched tone with an exponential sweep. */
  private tone(opts: {
    duration: number; gain: number; from: number; to: number;
    type?: OscillatorType; delay?: number; send?: number; detune?: number;
  }): void {
    if (!this.claim('synth', this.pri)) return;
    const { duration, gain, from, to, type = 'sawtooth', delay = 0, send = 0.5, detune = 0 } = opts;
    const t0 = this.now + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(from, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + duration);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.014, duration * 0.15));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(env);
    this.route(env, send);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
    this.track('synth', this.pri, env, osc, () => { osc.disconnect(); env.disconnect(); });
  }

  /** Small random spread so repeated shots never sound machine-gunned. */
  private vary(base: number, amount = 0.12): number {
    return base * (1 - amount + Math.random() * amount * 2);
  }

  /** A short sine thump under a recording: weight a small speaker can't show but a sub can. */
  private sub(gain: number, from = 110, to = 38, duration = 0.22, delay = 0): void {
    this.tone({ duration, gain, from: this.vary(from, 0.08), to, type: 'sine', delay, send: 0.2 });
  }

  // ---------------------------------------------------------------- //
  // voices and crowd
  // ---------------------------------------------------------------- //

  /**
   * An effort grunt. Three voice types (0 light, 1 mid, 2 deep); `hurt` picks
   * the pain set instead of the effort set. `chance` keeps grunts from
   * becoming a metronome on every swing.
   */
  grunt(voice = 0, hurt = false, chance = 1): void {
    if (Math.random() > chance) return;
    const v = (['a', 'b', 'c'] as const)[((Math.floor(voice) % 3) + 3) % 3];
    const bank = `${hurt ? 'hurt' : 'grunt'}_${v}` as Bank;
    this.withPri(Pri.Move, () => { this.playAny([bank, hurt ? 'hurt_a' : 'grunt_a'], { gain: 0.3, spread: 0.08, send: 0.15 }); });
  }

  /** Crowd reaction: a gasp at a big moment, a swell as tension builds, a roar on a payoff. */
  crowd(kind: 'gasp' | 'swell' | 'roar', strength = 1): void {
    // One reaction at a time, with room to breathe between them.
    if (this.gate("crowd", 3000)) return;
    const g = Math.max(0.2, Math.min(strength, 1.5));
    const saved = this.emitter;
    // The crowd surrounds the arena; it never comes from one point.
    this.emitter = null;
    this.spatial = null;
    this.withPri(Pri.Big, () => {
      this.play(`crowd_${kind}` as Bank, { gain: 0.2 * g, spread: 0.1, send: 0.4, length: kind === 'roar' ? 3 : kind === 'swell' ? 2.4 : 1.5 });
    });
    this.emitter = saved;
    this.spatial = null;
  }

  // ---------------------------------------------------------------- //
  // footsteps
  // ---------------------------------------------------------------- //

  /**
   * Spatialized guard footsteps, driven once a frame from the render loop.
   *
   * A looping bed per guard rather than per-step triggers: the source clip is a
   * walk cycle, and a loop whose gain and rate follow the guard stays in step
   * with them for free, with no stride phase to keep synchronized.
   */
  steps(
    walkers: Array<{ id: number; x: number; z: number; speed: number }>,
    listener: { x: number; z: number; yaw: number },
  ): void {
    if (!this.footsteps) return;
    const audible = walkers
      .map(w => ({ ...w, distance: Math.hypot(w.x - listener.x, w.z - listener.z) }))
      .filter(w => w.speed > STEP_MIN_SPEED && w.distance < STEP_RANGE)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, STEP_MAX_VOICES);

    const live = new Set<number>();
    for (const w of audible) {
      live.add(w.id);
      const voice = this.walker(w.id);
      if (!voice) continue;
      const falloff = Math.pow(1 - w.distance / STEP_RANGE, 2);
      const gain = falloff * (0.35 + Math.min(w.speed / 6, 1) * 0.3);
      const bearing = Math.atan2(w.x - listener.x, -(w.z - listener.z)) - listener.yaw;
      const rate = Math.max(0.75, Math.min(w.speed / 2.6, 1.7));
      voice.gain.gain.setTargetAtTime(gain, this.now, 0.08);
      voice.pan.pan.setTargetAtTime(Math.sin(bearing) * 0.85, this.now, 0.08);
      if (Math.abs(rate - voice.rate) > 0.02) {
        voice.rate = rate;
        voice.source.playbackRate.setTargetAtTime(rate, this.now, 0.12);
      }
    }
    for (const id of [...this.walkers.keys()]) if (!live.has(id)) this.stopWalker(id);
  }

  /** Stops every walk loop — a pause, an ending, a cut to a cinematic. */
  stepsStop(): void {
    for (const id of [...this.walkers.keys()]) this.stopWalker(id);
  }

  /** One footstep, for a fighter's own stride or a landing. */
  step(surface: 'stone' | 'dirt' = 'stone', gain = 0.3): void {
    this.withPri(Pri.Detail, () => { this.playAny([`step_${surface}` as Bank, 'step_stone'], { gain, spread: 0.14, send: 0.15 }); });
  }

  private walker(id: number): { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode; rate: number } | null {
    const existing = this.walkers.get(id);
    if (existing) return existing;
    if (!this.footsteps) return null;
    const source = this.ctx.createBufferSource();
    source.buffer = this.footsteps;
    source.loop = true;
    source.playbackRate.value = 1;
    const pan = this.ctx.createStereoPanner();
    const gain = this.ctx.createGain();
    gain.gain.value = 0.0001;
    source.connect(pan).connect(gain);
    gain.connect(this.dry);
    const tap = this.ctx.createGain();
    tap.gain.value = 0.3;
    gain.connect(tap).connect(this.send);
    // A random entry point keeps two guards walking together from sounding
    // like one guard played twice as loud.
    source.start(this.now, Math.random() * this.footsteps.duration);
    const voice = { source, gain, pan, rate: 1 };
    this.walkers.set(id, voice);
    return voice;
  }

  private stopWalker(id: number): void {
    const voice = this.walkers.get(id);
    if (!voice) return;
    this.walkers.delete(id);
    const end = this.now + 0.14;
    voice.gain.gain.cancelScheduledValues(this.now);
    voice.gain.gain.setValueAtTime(Math.max(0.0001, voice.gain.gain.value), this.now);
    voice.gain.gain.exponentialRampToValueAtTime(0.0001, end);
    voice.source.stop(end + 0.05);
    window.setTimeout(() => { voice.gain.disconnect(); voice.pan.disconnect(); }, 500);
  }

  // ---------------------------------------------------------------- //
  // elements
  // ---------------------------------------------------------------- //

  /** The recording that says "this is fire / water / earth / air". */
  private materialBank(element: ElementId): Bank {
    return element === 'fire' ? 'fire_ignite' : element === 'water' ? 'water_splash' : element === 'earth' ? 'rock_crack' : 'wind_gust';
  }

  /** Material voices: combustion, liquid, stone, and wind. */
  elemental(element: ElementId, strength = 1): void {
    if (this.gate("elemental", 90)) return;
    const g = Math.max(0.15, Math.min(strength, 1.5));
    if (this.play(this.materialBank(element), { gain: 0.4 * g, pitch: g > 1 ? 0.9 : 1.05, length: 1.2 })) {
      if (element === 'earth') this.sub(0.12 * g, 95, 30, 0.35);
      return;
    }
    this.elementalSynth(element, g);
  }

  private elementalSynth(element: ElementId, g: number): void {
    if (element === 'fire') {
      this.hiss({ duration: 0.34, gain: 0.24 * g, type: 'lowpass', from: 1800, to: 180, send: 0.45 });
      for (let i = 0; i < 4; i++) this.hiss({ duration: 0.025 + i * 0.004, gain: 0.11 * g, type: 'highpass', from: this.vary(3800), to: 1700, delay: i * 0.038, send: 0.2 });
      this.tone({ duration: 0.22, gain: 0.1 * g, from: 130, to: 43, type: 'sine' });
    } else if (element === 'water') {
      this.hiss({ duration: 0.36, gain: 0.23 * g, type: 'bandpass', from: 650, to: 3100, q: 0.6, send: 0.35 });
      for (let i = 0; i < 4; i++) this.tone({ duration: 0.055 + i * 0.012, gain: 0.065 * g, from: this.vary(420 + i * 190), to: 220 + i * 100, type: 'sine', delay: 0.035 + i * 0.033, send: 0.4 });
    } else if (element === 'earth') {
      this.tone({ duration: 0.42, gain: 0.21 * g, from: 95, to: 28, type: 'sine', send: 0.3 });
      this.hiss({ duration: 0.38, gain: 0.23 * g, type: 'lowpass', from: 720, to: 85, send: 0.3 });
      for (let i = 0; i < 4; i++) this.hiss({ duration: 0.05, gain: 0.12 * g, type: 'bandpass', from: this.vary(850 + i * 210), to: 260, q: 1.8, delay: i * 0.048, send: 0.2 });
    } else {
      for (let i = 0; i < 3; i++) this.hiss({ duration: 0.32, gain: 0.12 * g, type: 'bandpass', from: 500 + i * 450, to: 4200 - i * 700, q: 0.7, delay: i * 0.045, send: 0.65 });
      this.tone({ duration: 0.28, gain: 0.035 * g, from: 750, to: 1400, type: 'sine', send: 0.6 });
    }
  }

  /** A cast leaving the hand: a body whoosh, the element, and — on heavies — an effort grunt. */
  attack(element: ElementId, heavy = false, voice: number = VOICE_OF[element]): void {
    this.withPri(Pri.Move, () => {
      if (!this.play('whoosh', { gain: heavy ? 0.4 : 0.28, pitch: heavy ? 0.85 : 1.1 })) {
        this.hiss({ duration: 0.2, gain: 0.14, type: 'bandpass', from: this.vary(1200), to: 3200, q: 1.5, send: 0.4 });
      }
      this.elemental(element, heavy ? 1.2 : 0.75);
      this.grunt(voice, false, heavy ? 0.35 : 0.06);
    });
  }

  assassination(element: ElementId, variant: number, phase: 'start' | 'capture' | 'contact'): void {
    const pitch = [0.8, 1.15, 0.6][variant] ?? 1;
    this.withPri(Pri.Big, () => {
      if (phase === 'start') { this.play('whoosh', { gain: 0.2, pitch: 0.7 }); return; }
      if (phase === 'capture') {
        if (element === 'fire') this.playAny(['fire_roar', 'fire_ignite'], { gain: 0.5, pitch, length: variant === 1 ? 1.2 : 0.7 });
        else if (element === 'water') this.play('water_splash', { gain: 0.45, pitch });
        else if (element === 'earth') { this.play('rock_crumble', { gain: 0.5, pitch, length: 1.5 }); this.sub(0.14, 75, 32, 0.8); }
        else this.play('wind_gust', { gain: 0.45, pitch: variant === 1 ? 0.8 : 1.1 });
        return;
      }
      this.elemental(element, variant === 2 ? 1.3 : 0.9);
      this.play('hit_heavy', { gain: 0.6, pitch });
      this.grunt(VOICE_OF[element], true, 1);
      this.sub(0.2, 120, 34, 0.3);
    });
  }

  miss(element: ElementId): void {
    this.withPri(Pri.Detail, () => {
      if (!this.play('whoosh', { gain: 0.22, pitch: element === 'earth' ? 0.75 : 1.15 })) this.hiss({ duration: 0.18, gain: 0.1, type: 'bandpass', from: 900, to: 2800, q: 1.6 });
    });
  }

  rail(speed: number): void {
    this.withPri(Pri.Detail, () => {
      if (!this.play('block', { gain: Math.min(0.45, speed / 50), pitch: 0.6 })) this.hiss({ duration: 0.2, gain: 0.15, type: 'bandpass', from: 1400, to: 500, q: 3 });
      this.play('rock_crumble', { gain: 0.15, pitch: 1.2, length: 0.5 });
    });
  }

  // ---------------------------------------------------------------- //
  // fire
  // ---------------------------------------------------------------- //

  /** Fire bolt: an ignition burst over a low body. */
  bolt(): void {
    this.withPri(Pri.Move, () => {
      if (this.play('fire_ignite', { gain: 0.45, pitch: 1.1 })) { this.sub(0.08, 150, 58, 0.14); return; }
      this.hiss({ duration: 0.22, gain: 0.26, type: 'bandpass', from: this.vary(2400), to: 520, q: 1.3 });
      this.tone({ duration: 0.2, gain: 0.13, from: this.vary(360), to: 105, type: 'sawtooth' });
      this.tone({ duration: 0.14, gain: 0.08, from: this.vary(150), to: 58, type: 'sine' });
    });
  }

  /** Fire's chain jab: a tight dart. */
  dart(): void {
    this.withPri(Pri.Move, () => {
      if (this.play('fire_ignite', { gain: 0.3, pitch: 1.3, length: 0.35 })) { this.play('whoosh', { gain: 0.18, pitch: 1.3 }); return; }
      this.hiss({ duration: 0.13, gain: 0.2, type: 'bandpass', from: this.vary(3200), to: 900, q: 2 });
      this.tone({ duration: 0.11, gain: 0.09, from: this.vary(520), to: 190, type: 'sawtooth' });
    });
  }

  /** The chain's palm blast: the same gesture an octave lower with a body behind it. */
  blast(): void {
    this.withPri(Pri.Move, () => {
      if (this.play('fire_roar', { gain: 0.5, pitch: 0.95, length: 0.8 })) { this.sub(0.14, 110, 40, 0.24); return; }
      this.hiss({ duration: 0.3, gain: 0.3, type: 'bandpass', from: this.vary(1700), to: 300, q: 1 });
      this.tone({ duration: 0.3, gain: 0.18, from: this.vary(240), to: 62, type: 'sawtooth' });
      this.tone({ duration: 0.22, gain: 0.12, from: this.vary(110), to: 40, type: 'sine' });
    });
  }

  /** Water's whip: a wet crack, close and immediate. */
  lash(): void {
    this.withPri(Pri.Move, () => {
      if (this.play('water_splash', { gain: 0.4, pitch: 1.25, length: 0.5 })) { this.play('whoosh', { gain: 0.15, pitch: 1.4 }); return; }
      this.hiss({ duration: 0.09, gain: 0.26, type: 'bandpass', from: 900, to: 4200, q: 2.4, send: 0.4 });
      this.tone({ duration: 0.14, gain: 0.11, from: this.vary(680), to: 200, type: 'triangle' });
    });
  }

  /** Earth's lob: the grunt of shifting a boulder, then stone leaving the hand. */
  lob(): void {
    this.withPri(Pri.Move, () => {
      this.grunt(2, false, 0.8);
      if (this.play('rock_crack', { gain: 0.38, pitch: 0.9 })) { this.sub(0.1, 150, 70, 0.2); return; }
      this.hiss({ duration: 0.26, gain: 0.2, type: 'lowpass', from: 700, to: 150 });
      this.tone({ duration: 0.22, gain: 0.14, from: this.vary(150), to: 70, type: 'triangle' });
    });
  }

  /** Air's fan: two blade-whooshes a hair apart. */
  gust(): void {
    this.withPri(Pri.Move, () => {
      if (this.play('wind_gust', { gain: 0.42 })) { this.play('whoosh', { gain: 0.25, pitch: 1.2, delay: 0.035 }); return; }
      [0, 0.035].forEach((delay) => this.hiss({ duration: 0.18, gain: 0.15, type: 'bandpass', from: this.vary(1200), to: 3600, q: 2.2, delay, send: 0.5 }));
    });
  }

  /** A projectile breaking apart: gravel, not an explosion. */
  shatter(): void {
    this.withPri(Pri.Contact, () => {
      if (this.play('rock_crumble', { gain: 0.45, pitch: 1.1, length: 1.0 })) return;
      this.hiss({ duration: 0.3, gain: 0.22, type: 'bandpass', from: 2200, to: 420, q: 0.9 });
      this.tone({ duration: 0.2, gain: 0.12, from: this.vary(180), to: 52, type: 'triangle' });
    });
  }

  /** Starts the sustained flame roar. Idempotent. */
  jetStart(): void {
    if (this.jetVoice) return;
    const loop = this.banks.get('fire_loop');
    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, this.now);
    if (loop) {
      src.buffer = this.pick('fire_loop', loop);
      src.loop = true;
      src.playbackRate.value = this.vary(1, 0.08);
      src.connect(gain);
      gain.gain.exponentialRampToValueAtTime(0.5, this.now + 0.07);
      this.withPri(Pri.Move, () => { this.play('fire_ignite', { gain: 0.4, pitch: 0.9 }); });
    } else {
      src.buffer = this.noise;
      src.loop = true;
      // A broad body plus a resonant peak gives the roar pitch without static.
      const body = this.ctx.createBiquadFilter();
      body.type = 'lowpass';
      body.frequency.value = 1500;
      body.Q.value = 0.6;
      const peak = this.ctx.createBiquadFilter();
      peak.type = 'bandpass';
      peak.frequency.value = 620;
      peak.Q.value = 1.1;
      src.connect(body).connect(peak).connect(gain);
      gain.gain.exponentialRampToValueAtTime(0.3, this.now + 0.07);
    }
    this.route(gain, 0.55);
    src.start(this.now, loop ? Math.random() * (src.buffer?.duration ?? 0) : 0);
    this.jetVoice = { source: src, gain };
  }

  jetStop(): void {
    const voice = this.jetVoice;
    if (!voice) return;
    this.jetVoice = null;
    const end = this.now + 0.18;
    voice.gain.gain.cancelScheduledValues(this.now);
    voice.gain.gain.setValueAtTime(Math.max(voice.gain.gain.value, 0.0001), this.now);
    voice.gain.gain.exponentialRampToValueAtTime(0.0001, end);
    voice.source.stop(end + 0.05);
    window.setTimeout(() => voice.gain.disconnect(), 400);
  }

  // ---------------------------------------------------------------- //
  // contact
  // ---------------------------------------------------------------- //

  /**
   * Impact weight scales with damage, so a chip hit and an ultimate differ.
   * A handful of voices, not twelve: a recorded body hit, the element landing,
   * a sub thump for weight, a pained grunt on the big ones.
   */
  hit(damage: number, element: ElementId = 'fire', voice: number = VOICE_OF[element]): void {
    if (this.gate("hit", 70)) return;
    const weight = Math.min(damage / 30, 1.4);
    this.withPri(Pri.Contact, () => {
      const heavy = damage > 16;
      const body = this.play(heavy ? 'hit_heavy' : 'hit_light', { gain: Math.min(0.75, 0.38 + damage / 70), pitch: heavy ? 0.92 : 1.05 });
      this.impact(element, 0.5 + Math.min(damage / 40, 0.8));
      if (body) {
        this.sub(0.1 + weight * 0.14, 150 - weight * 40, 36, 0.2 + weight * 0.08);
        if (damage > 12) this.grunt(voice, true, heavy ? 0.5 : 0.12);
      } else {
        this.hiss({ duration: 0.03, gain: 0.3, type: 'highpass', from: 5000, to: 3000, send: 0.25 });
        this.hiss({ duration: 0.14 + weight * 0.1, gain: 0.26, type: 'lowpass', from: 1700, to: 190 });
        this.tone({ duration: 0.18, gain: 0.2 + weight * 0.16, from: 210 - weight * 60, to: 42, type: 'triangle' });
      }
    });
    if (damage >= 45) this.crowd('gasp', Math.min(1.1, damage / 50));
  }

  /**
   * What each element sounds like landing on a body: fire whoomphs, water
   * splashes, earth crunches into gravel, air slaps and whistles away.
   */
  impact(element: ElementId, strength = 1): void {
    if (this.gate("impact", 110)) return;
    const g = Math.max(0.3, Math.min(strength, 1.5));
    this.withPri(Pri.Contact, () => {
      if (element === 'fire') {
        if (this.play('fire_roar', { gain: 0.38 * g, pitch: 1.1, length: 0.6 + 0.3 * g })) return;
        this.tone({ duration: 0.3, gain: 0.22 * g, from: 70, to: 150, type: 'sine', send: 0.3 });
        this.hiss({ duration: 0.32, gain: 0.3 * g, type: 'lowpass', from: 300, to: 2400, send: 0.4 });
        this.hiss({ duration: 0.55, gain: 0.12 * g, type: 'highpass', from: 5200, to: 3000, delay: 0.12, send: 0.3 });
      } else if (element === 'water') {
        if (this.play('water_splash', { gain: 0.45 * g, length: 1.2 })) return;
        this.hiss({ duration: 0.3, gain: 0.34 * g, type: 'bandpass', from: 500, to: 2600, q: 0.8, send: 0.45 });
        this.tone({ duration: 0.12, gain: 0.14 * g, from: 180, to: 70, type: 'sine' });
      } else if (element === 'earth') {
        if (this.play('rock_crack', { gain: 0.45 * g, pitch: 0.95 })) {
          if (g > 0.9) this.play('rock_crumble', { gain: 0.25 * g, delay: 0.05, length: 1.2 });
          return;
        }
        this.tone({ duration: 0.3, gain: 0.3 * g, from: 120, to: 32, type: 'sine', send: 0.2 });
        this.hiss({ duration: 0.05, gain: 0.32 * g, type: 'bandpass', from: 1800, to: 700, q: 2, send: 0.15 });
        for (let i = 0; i < 4; i++) this.hiss({ duration: 0.035, gain: 0.13 * g, type: 'bandpass', from: this.vary(1300 + i * 160), to: 500, q: 2.4, delay: 0.04 + i * 0.035, send: 0.15 });
      } else {
        if (this.play('wind_gust', { gain: 0.4 * g, pitch: 1.2, length: 0.8 })) { this.play('whoosh', { gain: 0.25 * g, pitch: 1.3 }); return; }
        this.hiss({ duration: 0.04, gain: 0.34 * g, type: 'bandpass', from: 2200, to: 1600, q: 1.2, send: 0.3 });
        this.hiss({ duration: 0.4, gain: 0.16 * g, type: 'bandpass', from: 900, to: 4800, q: 1.5, delay: 0.03, send: 0.7 });
      }
    });
  }

  block(): void {
    if (this.gate("block", 90)) return;
    this.withPri(Pri.Contact, () => {
      if (this.play('block', { gain: 0.55, pitch: 0.95 })) { this.sub(0.07, 160, 60, 0.12); return; }
      this.hiss({ duration: 0.11, gain: 0.2, type: 'bandpass', from: 5400, to: 2600, q: 6 });
      this.tone({ duration: 0.26, gain: 0.11, from: 1180, to: 900, type: 'sine' });
      this.tone({ duration: 0.24, gain: 0.07, from: 1760, to: 1400, type: 'sine', detune: 12 });
    });
  }

  /**
   * A timed-block PARRY. Harder and brighter than a plain block, so a deflect
   * reads as a skilled read and not just cover being held.
   */
  parry(): void {
    if (this.gate("parry", 120)) return;
    this.withPri(Pri.Contact, () => {
      if (this.play('parry', { gain: 0.6, spread: 0.08 })) {
        // A quiet bright ring over the recording: the "cling" that says skill.
        this.tone({ duration: 0.3, gain: 0.05, from: 1500, to: 1720, type: 'triangle', send: 0.6 });
        return;
      }
      this.hiss({ duration: 0.03, gain: 0.34, type: 'highpass', from: 7000, to: 5200, send: 0.3 });
      this.hiss({ duration: 0.13, gain: 0.24, type: 'bandpass', from: 6200, to: 3200, q: 7 });
      this.tone({ duration: 0.34, gain: 0.15, from: 1500, to: 1720, type: 'triangle', send: 0.6 });
      this.tone({ duration: 0.3, gain: 0.09, from: 2260, to: 2520, type: 'sine', detune: 10, send: 0.6 });
    });
  }

  /** A short confirm tick on the player's OWN landed hits. Weight brightens it. */
  connect(weight: number): void {
    if (this.gate("connect", 100)) return;
    this.withPri(Pri.Detail, () => {
      this.hiss({ duration: 0.035, gain: 0.14 + weight * 0.12, type: 'highpass', from: 5200, to: 3600, send: 0.15 });
      this.tone({ duration: 0.06, gain: 0.08 + weight * 0.08, from: 900 + weight * 500, to: 320, type: 'triangle', send: 0.2 });
    });
  }

  dodge(element: ElementId = 'air'): void {
    this.withPri(Pri.Move, () => {
      if (this.play('dodge', { gain: 0.45 })) {
        this.play('whoosh', { gain: 0.22, pitch: 0.9 });
        if (element === 'air' || element === 'water') this.play(this.materialBank(element), { gain: 0.15, pitch: 1.2, length: 0.5 });
        this.step('stone', 0.18);
        return;
      }
      this.elementalSynth(element, 0.55);
      this.hiss({ duration: 0.26, gain: 0.15, type: 'bandpass', from: 700, to: 3000, q: 2.2, send: 0.4 });
    });
  }

  jump(): void {
    this.withPri(Pri.Detail, () => {
      if (this.play('dodge', { gain: 0.25, pitch: 1.15 })) { this.step('dirt', 0.22); return; }
      this.hiss({ duration: 0.16, gain: 0.1, type: 'bandpass', from: 520, to: 1800, q: 1.5, send: 0.3 });
      this.tone({ duration: 0.14, gain: 0.05, from: 240, to: 420, type: 'sine', send: 0.2 });
    });
  }

  /** Weight of the landing scales with the fall speed. */
  land(speed: number): void {
    if (this.gate("land", 120)) return;
    const weight = Math.min(speed / 9, 1);
    this.withPri(Pri.Detail, () => {
      const stepped = this.play('step_stone', { gain: 0.3 + weight * 0.25, pitch: 0.85 });
      this.play('step_dirt', { gain: 0.2 + weight * 0.2, pitch: 0.8, delay: 0.03 });
      if (speed > 12) this.play('rock_crumble', { gain: Math.min(0.35, speed / 50), length: 0.6 });
      if (stepped) { this.sub(0.06 + weight * 0.1, 140, 48, 0.12); return; }
      this.hiss({ duration: 0.13, gain: 0.09 + weight * 0.12, type: 'lowpass', from: 800, to: 110 });
      this.tone({ duration: 0.12, gain: 0.07 + weight * 0.1, from: 140, to: 48, type: 'sine' });
    });
  }

  /** The ultimate's windup — a rising whine that warns the other player. */
  charge(element: ElementId = 'fire'): void {
    this.withPri(Pri.Big, () => {
      this.elemental(element, 0.8);
      if (element === 'fire') this.play('fire_roar', { gain: 0.35, pitch: 0.85, length: 1.4 });
      else if (element === 'air') this.play('wind_gust', { gain: 0.35, pitch: 0.8, length: 1.4 });
      this.tone({ duration: 1.35, gain: 0.08, from: 150, to: 1650, type: 'sawtooth', send: 0.3 });
      this.hiss({ duration: 1.3, gain: 0.07, type: 'bandpass', from: 400, to: 4200, q: 3, send: 0.4 });
      this.grunt(VOICE_OF[element], false, 1);
    });
    this.crowd('swell', 0.8);
  }

  /** Lightning: pre-crack, broadband crack, sub boom, long tail. */
  beam(): void {
    this.withPri(Pri.Big, () => {
      this.play('parry', { gain: 0.35, pitch: 0.6 });
      this.play('rock_crack', { gain: 0.4, pitch: 1.4 });
      this.hiss({ duration: 0.02, gain: 0.34, type: 'highpass', from: 7000, to: 6000, send: 0.2 });
      this.hiss({ duration: 0.28, gain: 0.36, type: 'highpass', from: 1100, to: 4600, delay: 0.015, send: 1 });
      this.tone({ duration: 0.24, gain: 0.18, from: 1600, to: 80, type: 'square', delay: 0.012 });
      this.tone({ duration: 0.75, gain: 0.2, from: 76, to: 30, type: 'sine', delay: 0.03, send: 0.8 });
    });
  }

  stagger(): void {
    this.withPri(Pri.Contact, () => {
      this.grunt(Math.floor(Math.random() * 3), true, 1);
      if (this.play('hit_light', { gain: 0.3, pitch: 0.8 })) return;
      this.tone({ duration: 0.32, gain: 0.18, from: 300, to: 58, type: 'triangle' });
      this.hiss({ duration: 0.2, gain: 0.12, type: 'lowpass', from: 900, to: 200 });
    });
  }

  // ---------------------------------------------------------------- //
  // the other three disciplines
  // ---------------------------------------------------------------- //

  /** Two shots annihilating: a sharp crack with a bright shimmer over it. */
  clash(): void {
    if (this.gate("clash", 180)) return;
    this.withPri(Pri.Contact, () => {
      if (this.play('parry', { gain: 0.5, pitch: 0.85 })) { this.play('hit_heavy', { gain: 0.35, pitch: 1.2 }); this.sub(0.1, 120, 44, 0.3); return; }
      this.hiss({ duration: 0.04, gain: 0.32, type: 'highpass', from: 6000, to: 4200, send: 0.3 });
      this.hiss({ duration: 0.22, gain: 0.26, type: 'bandpass', from: 3200, to: 900, q: 1.2 });
      this.tone({ duration: 0.2, gain: 0.16, from: this.vary(720), to: 120, type: 'square' });
    });
  }

  /** Air Shield returning a shot — a taut, springy snap. */
  reflect(): void {
    this.withPri(Pri.Contact, () => {
      if (this.play('parry', { gain: 0.45, pitch: 1.3 })) { this.play('wind_gust', { gain: 0.25, pitch: 1.4, length: 0.5 }); return; }
      this.tone({ duration: 0.16, gain: 0.2, from: 380, to: 1500, type: 'triangle' });
      this.hiss({ duration: 0.18, gain: 0.14, type: 'bandpass', from: 1800, to: 5200, q: 3 });
    });
  }

  /** Seismic Slam / Quake Column. The ultimate gets a much longer tail. */
  quake(ultimate: boolean): void {
    if (this.gate("quake", 400)) return;
    const g = ultimate ? 1.5 : 1;
    this.withPri(ultimate ? Pri.Big : Pri.Contact, () => {
      const rec = this.play('rock_crack', { gain: 0.6, pitch: ultimate ? 0.7 : 0.85 });
      this.play('rock_crumble', { gain: 0.45 * g, pitch: ultimate ? 0.75 : 0.9, delay: 0.06, length: ultimate ? 3 : 1.6 });
      this.tone({ duration: 0.6 * g, gain: 0.28, from: 90, to: 26, type: 'sine' });
      if (!rec) {
        this.hiss({ duration: 0.5 * g, gain: 0.3, type: 'lowpass', from: 700, to: 60, send: 1 });
        this.hiss({ duration: 0.7 * g, gain: 0.16, type: 'bandpass', from: 420, to: 180, q: 1.4, delay: 0.05 });
      }
    });
    if (ultimate) this.crowd('roar', 1);
  }

  /** Tidal Coil pulls (rising), Vacuum Vortex shoves (falling). */
  vortex(inward: boolean): void {
    this.withPri(Pri.Big, () => {
      const rec = this.play(inward ? 'water_splash' : 'wind_gust', { gain: 0.5, pitch: inward ? 0.8 : 0.9 });
      this.play('wind_gust', { gain: 0.35, pitch: inward ? 0.7 : 1.1, delay: 0.15, length: 1.2 });
      this.tone({ duration: 0.8, gain: rec ? 0.1 : 0.22, from: inward ? 120 : 900, to: inward ? 900 : 90, type: 'sine', send: 0.9 });
      if (!rec) this.hiss({ duration: 0.85, gain: 0.24, type: 'bandpass', from: inward ? 400 : 2600, to: inward ? 2600 : 300, q: 1.8, send: 1 });
      this.sub(0.12, 70, 34, 0.5, 0.1);
    });
  }

  /** Stone tearing out of the ground. */
  wallUp(): void {
    this.withPri(Pri.Move, () => {
      if (this.play('rock_crumble', { gain: 0.5, pitch: 0.85, length: 1.2 })) { this.play('rock_crack', { gain: 0.3, pitch: 0.8 }); this.sub(0.12, 70, 140, 0.3); return; }
      this.hiss({ duration: 0.34, gain: 0.26, type: 'lowpass', from: 900, to: 160 });
      this.tone({ duration: 0.3, gain: 0.18, from: 70, to: 150, type: 'sine' });
    });
  }

  wallBreak(): void {
    this.withPri(Pri.Contact, () => {
      if (this.play('rock_crack', { gain: 0.55 })) { this.play('rock_crumble', { gain: 0.45, delay: 0.04, length: 1.5 }); return; }
      this.hiss({ duration: 0.45, gain: 0.28, type: 'bandpass', from: 1600, to: 300, q: 0.9 });
      this.tone({ duration: 0.3, gain: 0.16, from: 130, to: 40, type: 'triangle' });
    });
  }

  /** Healing Flow: soft, rising, unmistakably not an attack. */
  heal(): void {
    this.withPri(Pri.Move, () => {
      this.play('water_splash', { gain: 0.15, pitch: 1.4, length: 0.8 });
      this.tone({ duration: 0.5, gain: 0.09, from: 520, to: 900, type: 'sine', send: 0.9 });
      this.tone({ duration: 0.5, gain: 0.05, from: 784, to: 1180, type: 'sine', delay: 0.05, send: 0.9 });
    });
  }

  /** The third frost stack landing: a hard crystalline snap. */
  freeze(): void {
    this.withPri(Pri.Contact, () => {
      this.play('parry', { gain: 0.35, pitch: 1.6 });
      this.play('rock_crack', { gain: 0.25, pitch: 1.8 });
      this.tone({ duration: 0.4, gain: 0.12, from: 1500, to: 620, type: 'sine', send: 0.9 });
      this.tone({ duration: 0.45, gain: 0.07, from: 2260, to: 900, type: 'sine', detune: 8, send: 0.9 });
    });
  }

  ko(): void {
    this.withPri(Pri.Big, () => {
      this.play('hit_heavy', { gain: 0.7, pitch: 0.8 });
      this.grunt(Math.floor(Math.random() * 3), true, 1);
      this.tone({ duration: 1.4, gain: 0.16, from: 58, to: 26, type: 'sine', delay: 0.05, send: 1 });
      if (!this.has('hit_heavy')) {
        this.tone({ duration: 1.0, gain: 0.26, from: 260, to: 40, type: 'sawtooth' });
        this.hiss({ duration: 0.9, gain: 0.24, type: 'lowpass', from: 1500, to: 80, send: 1 });
      }
    });
    this.crowd('roar', 1.1);
  }

  /** Going over the edge: a rush of air that hands off to the ring-out. */
  fall(): void {
    this.withPri(Pri.Big, () => {
      if (this.play('wind_gust', { gain: 0.45, pitch: 0.8 })) { this.grunt(Math.floor(Math.random() * 3), true, 0.8); return; }
      this.hiss({ duration: 0.9, gain: 0.2, type: 'bandpass', from: 2400, to: 500, q: 1.2, send: 0.8 });
      this.tone({ duration: 0.9, gain: 0.1, from: 620, to: 190, type: 'sine', send: 0.7 });
    });
    this.crowd('gasp', 1);
  }

  ringOut(): void {
    this.withPri(Pri.Big, () => {
      this.tone({ duration: 1.2, gain: 0.14, from: 780, to: 38, type: 'sine', send: 0.9 });
      if (!this.has('crowd_roar')) this.hiss({ duration: 1.0, gain: 0.14, type: 'bandpass', from: 1800, to: 200, q: 2, send: 1 });
    });
    this.crowd('roar', 1.2);
  }

  /** Struck gong: a stack of inharmonic partials, the way real metal rings. */
  private gong(root: number, gain: number, delay = 0): void {
    [1, 2.41, 3.86, 5.12].forEach((ratio, i) => {
      this.tone({ duration: 1.6 - i * 0.22, gain: gain / (i + 1.4), from: root * ratio, to: root * ratio * 0.985, type: 'sine', delay, send: 0.9 });
    });
    this.hiss({ duration: 0.16, gain: gain * 0.5, type: 'bandpass', from: 3200, to: 1400, q: 3, delay });
  }

  /** The decider's duel ring grinding up out of the deck: a long low rumble. */
  ringRise(seconds = 1.6): void {
    this.withPri(Pri.Big, () => {
      if (this.play('rock_crumble', { gain: 0.5, pitch: 0.6, length: seconds + 0.4 })) {
        this.play('rock_crumble', { gain: 0.3, pitch: 0.75, delay: seconds * 0.45, length: seconds * 0.6 });
      } else {
        this.hiss({ duration: seconds + 0.4, gain: 0.22, type: 'lowpass', from: 220, to: 70, send: 1 });
      }
      this.tone({ duration: seconds + 0.3, gain: 0.2, from: 34, to: 52, type: 'sine', send: 0.6 });
    });
    this.crowd('swell', 0.9);
  }

  /** A Last Stand waking up: a deep swell into a gong. */
  standSurge(): void {
    this.withPri(Pri.Big, () => {
      this.tone({ duration: 1.3, gain: 0.22, from: 40, to: 110, type: 'sawtooth', send: 1 });
      this.play('wind_gust', { gain: 0.35, pitch: 0.7, length: 1.2 });
      this.gong(123, 0.26, 0.9);
    });
    this.crowd('swell', 1.2);
  }

  /** One heartbeat, for the last seconds of a surge. */
  heartbeat(): void {
    this.withPri(Pri.Big, () => {
      this.tone({ duration: 0.18, gain: 0.32, from: 70, to: 40, type: 'sine' });
      this.tone({ duration: 0.2, gain: 0.22, from: 64, to: 36, type: 'sine', delay: 0.22 });
    });
  }

  /** The arena music leans in while a Last Stand surge is up: a touch faster and louder. */
  setSurge(on: boolean): void {
    const bed = this.ambience;
    if (!bed) return;
    const t = this.now;
    bed.source.playbackRate.cancelScheduledValues(t);
    bed.source.playbackRate.setValueAtTime(bed.source.playbackRate.value, t);
    bed.source.playbackRate.linearRampToValueAtTime(on ? 1.1 : 1, t + 0.8);
    bed.gain.gain.cancelScheduledValues(t);
    bed.gain.gain.setValueAtTime(Math.max(0.0001, bed.gain.gain.value), t);
    bed.gain.gain.linearRampToValueAtTime(on ? 0.5 : 0.32, t + 0.8);
  }

  /** Music dips about 6 dB while the announcer talks, and comes back up gently after. */
  duck(on: boolean): void {
    const t = this.now;
    this.bed.gain.cancelScheduledValues(t);
    this.bed.gain.setValueAtTime(this.bed.gain.value, t);
    this.bed.gain.setTargetAtTime(on ? 0.5 : 1, t, on ? 0.06 : 0.35);
    // Effects and crowd step back about 4 dB so every word lands.
    this.duckBus.gain.cancelScheduledValues(t);
    this.duckBus.gain.setValueAtTime(this.duckBus.gain.value, t);
    this.duckBus.gain.setTargetAtTime(on ? 0.62 : 1, t, on ? 0.05 : 0.4);
  }

  /** The ring locking into place: a heavy stone "thoom" under a gong swell. */
  ringLock(): void {
    this.withPri(Pri.Big, () => {
      this.play('rock_crack', { gain: 0.6, pitch: 0.6 });
      this.tone({ duration: 1.1, gain: 0.36, from: 70, to: 24, type: 'sine', send: 1 });
      this.gong(98, 0.24, 0.05);
      this.gong(147, 0.14, 0.1);
    });
    this.crowd('roar', 0.8);
  }

  roundStart(): void {
    this.withPri(Pri.Big, () => {
      [0, 0.17, 0.34].forEach((delay, i) => {
        this.tone({ duration: 0.3, gain: 0.15, from: 330 + i * 190, to: 326 + i * 188, type: 'triangle', delay, send: 0.7 });
      });
      this.gong(196, 0.2, 0.52);
    });
    this.crowd('swell', 0.9);
  }

  victory(): void {
    this.withPri(Pri.Big, () => {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        this.tone({ duration: 0.6, gain: 0.14, from: f, to: f, type: 'triangle', delay: i * 0.11, send: 0.9 });
        this.tone({ duration: 0.6, gain: 0.06, from: f * 2, to: f * 2, type: 'sine', delay: i * 0.11, send: 0.9 });
      });
      this.gong(261.6, 0.16, 0.48);
    });
    this.crowd('roar', 1.3);
  }

  // ---------------------------------------------------------------- //
  // music bed
  // ---------------------------------------------------------------- //

  /**
   * Turns the music bed on or off. Off stops it immediately and keeps it off
   * through every later `startAmbience` until it is turned back on.
   */
  setAmbienceEnabled(on: boolean): void {
    this.ambienceEnabled = on;
    if (on) this.startAmbience();
    else this.stopAmbience();
  }

  startAmbience(): void {
    if (this.ambience || !this.ambienceEnabled) return;
    this.music ??= fetch('./audio/arena-music.mp3').then((r) => r.arrayBuffer()).then((d) => this.ctx.decodeAudioData(d)).catch(() => null);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, this.now);
    const src = this.ctx.createBufferSource();
    src.loop = true;
    src.connect(gain);
    gain.connect(this.bed);
    this.ambience = { gain, source: src };
    void this.music.then((buf) => {
      if (!buf || this.ambience?.source !== src) return;
      src.buffer = buf;
      src.start();
      gain.gain.exponentialRampToValueAtTime(0.32, this.now + 2.5);
    });
  }

  /** Fades the bed out and tears down its nodes; a hard cut would click. */
  stopAmbience(): void {
    const bed = this.ambience;
    if (!bed) return;
    this.ambience = null;
    const end = this.now + 0.35;
    bed.gain.gain.cancelScheduledValues(this.now);
    bed.gain.gain.setValueAtTime(Math.max(0.0001, bed.gain.gain.value), this.now);
    bed.gain.gain.exponentialRampToValueAtTime(0.0001, end);
    if (bed.source.buffer) bed.source.stop(end + 0.05);
    window.setTimeout(() => bed.gain.disconnect(), 500);
  }
}
