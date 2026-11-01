import type { ElementId } from '@/data/elements';

/** How far a guard's footsteps carry, in metres. */
const STEP_RANGE = 26;
/** Below this speed a guard is standing, shuffling, or fighting — not walking. */
const STEP_MIN_SPEED = 0.6;
/** Concurrent walk loops. Past a handful it is a crowd, not information. */
const STEP_MAX_VOICES = 6;
/**
 * Fully synthesized audio — no sample files, so the whole soundscape is
 * version-controlled as text and ships with zero asset licensing.
 *
 * Signal flow:
 *   voices -> dry -----------------\
 *          \-> send -> convolver ---> master -> limiter -> out
 *
 * The convolver runs a generated impulse response. Reverb is what makes
 * synthesized hits stop sounding like a beep in a vacuum and start sounding
 * like a sound happening in an arena — it matters more than any single voice.
 *
 * Must be constructed from a user gesture; browsers will not start an
 * AudioContext otherwise.
 */
export class Sfx {
  private readonly samples = new Map<string, AudioBuffer>();
  /** The looping walk cycle every moving guard is heard through. */
  private footsteps: AudioBuffer | null = null;
  /** One live walk loop per audible guard, keyed by fighter id. */
  private readonly walkers = new Map<number, { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode; rate: number }>();
  private voices = 0;
  private sampleVoices = 0;

  private async loadSamples(): Promise<void> {
    await Promise.all(['fire', 'water', 'earth', 'air', 'body', 'guard', 'whoosh', 'gravel'].map(async name => {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}audio/combat/${name}.wav`);
        if (!response.ok) return;
        this.samples.set(name, await this.ctx.decodeAudioData(await response.arrayBuffer()));
      } catch { /* Procedural layers remain available if an asset cannot load. */ }
    }));
  }

  private async loadFootsteps(): Promise<void> {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}audio/grunts/footsteps.mp3`);
      if (!response.ok) return;
      this.footsteps = await this.ctx.decodeAudioData(await response.arrayBuffer());
    } catch { /* Silent guards beat a broken audio graph. */ }
  }

  private sample(name: string, gain = 0.35, pitch = 1): void {
    const buffer = this.samples.get(name);
    if (!buffer || this.sampleVoices >= 16) return;
    const source = this.ctx.createBufferSource();
    const envelope = this.ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = this.vary(pitch, 0.06);
    envelope.gain.value = gain;
    source.connect(envelope).connect(this.dry);
    this.sampleVoices++;
    source.onended = () => { this.sampleVoices--; source.disconnect(); envelope.disconnect(); };
    source.start();
  }

  assassination(element:ElementId,variant:number,phase:'start'|'capture'|'contact'):void {
    const pitch=[.8,1.15,.6][variant];
    if(phase==='start'){this.sample('whoosh',.06,.7);return;}
    if(phase==='capture'){
      if(element==='fire'){this.hiss({duration:variant===1?1.2:.65,gain:.2,type:'bandpass',from:600,to:2800,q:.7});this.sample('fire',.25,pitch);}
      if(element==='water'){
        this.hiss({duration:variant===0?1.4:.5,gain:.12,type:'lowpass',from:900,to:200,q:2});
        for(let i=0;i<8;i++)this.tone({duration:.1,gain:.035,from:(variant===0?220:900)+i*47,to:120+i*21,type:'sine',delay:i*.085});
      }
      if(element==='earth'){this.sample('gravel',.35,pitch);this.tone({duration:.8,gain:.1,from:75,to:32,type:'sine'});}
      if(element==='air'){this.hiss({duration:variant===0?.3:1.1,gain:.13,type:'bandpass',from:350,to:variant===1?180:2400,q:1.5});}
      return;
    }
    this.sample(element,.65,pitch);this.sample(element==='earth'?'gravel':element==='air'?'whoosh':'body',.3,pitch);
    this.elemental(element,variant===2?1.3:.7);
    if((element==='water'&&variant===0)||(element==='air'&&variant===1))this.tone({duration:.18,gain:.08,from:110,to:35,type:'sine'});else this.connect(variant===0?.65:1.1);
  }

  /**
   * Spatialized guard footsteps, driven once a frame from the render loop.
   *
   * A looping bed per guard rather than per-step triggers: the source clip is a
   * walk cycle, and a loop whose gain and rate follow the guard stays in step
   * with them for free, through corners and stairs, with no stride phase to
   * keep synchronized against the animation.
   *
   * Hearing an unseen patrol approach is the whole point, so the loops are
   * panned by bearing and attenuated by distance — a guard behind a wall is
   * quieter, not silent, which is what makes sneaking readable by ear.
   */
  steps(
    walkers: Array<{ id: number; x: number; z: number; speed: number }>,
    listener: { x: number; z: number; yaw: number },
  ): void {
    if (!this.footsteps) return;
    // Nearest-first, so a crowded courtyard spends its voices on what matters.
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
      // Squared falloff: close guards dominate, far ones sit under the mix.
      const falloff = Math.pow(1 - w.distance / STEP_RANGE, 2);
      const gain = falloff * (0.35 + Math.min(w.speed / 6, 1) * 0.3);
      // Bearing relative to where the player is facing; sin() puts a guard
      // directly ahead or behind in the centre and one abeam hard to a side.
      const bearing = Math.atan2(w.x - listener.x, -(w.z - listener.z)) - listener.yaw;
      // A run is a faster, slightly higher walk cycle than a patrol stroll.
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
    this.route(gain, 0.3);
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

  miss(element: ElementId): void { this.sample('whoosh', 0.16, element === 'earth' ? 0.75 : 1.15); }
  rail(speed: number): void { this.sample('guard', Math.min(0.45, speed / 55), 0.55); this.sample('gravel', 0.2); }
  private readonly ctx: AudioContext;
  private readonly master: GainNode;
  get volume():number{return this.master.gain.value;}
  private readonly dry: GainNode;
  private readonly send: GainNode;
  private readonly noise: AudioBuffer;

  /** Sustained flame-jet voice, non-null only while the stream is firing. */
  private jetVoice: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  /** The arena music loop. Null when it is off or has never been started. */
  private ambience: { gain: GainNode; source: AudioBufferSourceNode } | null = null;
  private music: Promise<AudioBuffer | null> | null = null;
  private ambienceEnabled = true;

  constructor(volume = 0.5, ambienceEnabled = true) {
    this.ambienceEnabled = ambienceEnabled;
    this.ctx = new AudioContext();

    // A limiter on the master bus: layered additive voices clip easily, and
    // clipping is the single fastest way to make audio sound amateur.
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    limiter.connect(this.ctx.destination);

    this.master = this.ctx.createGain();
    this.master.gain.value = volume;
    this.master.connect(limiter);

    this.dry = this.ctx.createGain();
    this.dry.gain.value = 1;
    this.dry.connect(this.master);

    const convolver = this.ctx.createConvolver();
    convolver.buffer = this.makeImpulse(0.8, 3.2);
    const wet = this.ctx.createGain();
    wet.gain.value = 0.22;
    convolver.connect(wet).connect(this.master);

    this.send = this.ctx.createGain();
    this.send.gain.value = 0.32;
    this.send.connect(convolver);

    this.noise = this.makeNoise();
    void this.loadSamples();
    void this.loadFootsteps();
  }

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
        // Slight early-reflection bump keeps it from sounding like a smear.
        const early = i < rate * 0.03 ? 1.6 : 1;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * early;
      }
    }
    return impulse;
  }

  /** Routes a voice to both the dry bus and the reverb send. */
  private route(node: AudioNode, sendAmount = 1): void {
    node.connect(this.dry);
    if (sendAmount > 0) {
      const tap = this.ctx.createGain();
      tap.gain.value = sendAmount;
      node.connect(tap).connect(this.send);
    }
  }

  /** Filtered noise burst — the basis of every impact and whoosh. */
  private hiss(opts: {
    duration: number;
    gain: number;
    type: BiquadFilterType;
    from: number;
    to: number;
    q?: number;
    delay?: number;
    send?: number;
  }): void {
    if (this.voices >= 40) return;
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
    this.voices++;
    src.onended = () => { this.voices--; src.disconnect(); filter.disconnect(); env.disconnect(); };
    src.stop(t0 + duration + 0.05);
  }

  /** Pitched tone with an exponential sweep. */
  private tone(opts: {
    duration: number;
    gain: number;
    from: number;
    to: number;
    type?: OscillatorType;
    delay?: number;
    send?: number;
    detune?: number;
  }): void {
    if (this.voices >= 40) return;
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
    this.voices++;
    osc.onended = () => { this.voices--; osc.disconnect(); env.disconnect(); };
    osc.stop(t0 + duration + 0.05);
  }

  /** Small random spread so repeated shots never sound machine-gunned. */
  private vary(base: number, amount = 0.12): number {
    return base * (1 - amount + Math.random() * amount * 2);
  }

  /** Material voices: combustion, liquid droplets, stone debris, and wind. */
  elemental(element: ElementId, strength = 1): void {
    const g = Math.max(0.15, Math.min(strength, 1.5));
    if (element === 'fire') {
      this.hiss({duration:0.34, gain:0.24*g, type:'lowpass', from:1800, to:180, send:0.45});
      for(let i=0;i<7;i++) this.hiss({duration:0.025+i*0.004, gain:0.11*g, type:'highpass', from:this.vary(3800), to:1700, delay:i*0.038, send:0.2});
      this.tone({duration:0.22,gain:0.1*g,from:130,to:43,type:'sine'});
    } else if (element === 'water') {
      this.hiss({duration:0.36,gain:0.23*g,type:'bandpass',from:650,to:3100,q:0.6,send:0.35});
      for(let i=0;i<6;i++) this.tone({duration:0.055+i*0.012,gain:0.065*g,from:this.vary(420+i*190),to:220+i*100,type:'sine',delay:0.035+i*0.033,send:0.4});
      this.hiss({duration:0.22,gain:0.09*g,type:'highpass',from:4500,to:7000,delay:0.08,send:0.25});
    } else if (element === 'earth') {
      this.tone({duration:0.42,gain:0.21*g,from:95,to:28,type:'sine',send:0.3});
      this.hiss({duration:0.38,gain:0.23*g,type:'lowpass',from:720,to:85,send:0.3});
      for(let i=0;i<6;i++) this.hiss({duration:0.05,gain:0.12*g,type:'bandpass',from:this.vary(850+i*210),to:260,q:1.8,delay:i*0.048,send:0.2});
    } else {
      for(let i=0;i<3;i++) this.hiss({duration:0.32,gain:0.12*g,type:'bandpass',from:500+i*450,to:4200-i*700,q:0.7,delay:i*0.045,send:0.65});
      this.tone({duration:0.28,gain:0.035*g,from:750,to:1400,type:'sine',send:0.6});
    }
  }

  attack(element: ElementId, heavy = false): void {
    this.sample(element, heavy ? 0.42 : 0.27, heavy ? 0.85 : 1.1);
    this.sample('whoosh', 0.18);
    this.elemental(element, heavy ? 1.3 : 0.85);
  }

  // ---------------------------------------------------------------- //
  // fire
  // ---------------------------------------------------------------- //

  /**
   * Fire bolt: a whoosh of air, a crackle of combustion, and a low body.
   * Three layers, because a single filtered noise burst always sounds thin.
   */
  bolt(): void {
    this.hiss({ duration: 0.22, gain: 0.26, type: 'bandpass', from: this.vary(2400), to: 520, q: 1.3 });
    this.hiss({ duration: 0.1, gain: 0.16, type: 'highpass', from: 3400, to: 5200, q: 0.7, send: 0.4 });
    this.tone({ duration: 0.2, gain: 0.13, from: this.vary(360), to: 105, type: 'sawtooth' });
    this.tone({ duration: 0.14, gain: 0.08, from: this.vary(150), to: 58, type: 'sine' });
  }

  /**
   * Fire's chain steps. The jab is a tight dart of air; the palm blast is the
   * same gesture an octave lower with a body behind it, so the third press is
   * audible as the payoff without needing to be looked at.
   */
  dart(): void {
    this.hiss({ duration: 0.13, gain: 0.2, type: 'bandpass', from: this.vary(3200), to: 900, q: 2 });
    this.tone({ duration: 0.11, gain: 0.09, from: this.vary(520), to: 190, type: 'sawtooth' });
  }

  blast(): void {
    this.hiss({ duration: 0.3, gain: 0.3, type: 'bandpass', from: this.vary(1700), to: 300, q: 1 });
    this.hiss({ duration: 0.12, gain: 0.18, type: 'highpass', from: 2600, to: 4400, send: 0.5 });
    this.tone({ duration: 0.3, gain: 0.18, from: this.vary(240), to: 62, type: 'sawtooth' });
    this.tone({ duration: 0.22, gain: 0.12, from: this.vary(110), to: 40, type: 'sine' });
  }

  /** Water's whip: a wet crack, close and immediate — no travel, no tail. */
  lash(): void {
    this.hiss({ duration: 0.09, gain: 0.26, type: 'bandpass', from: 900, to: 4200, q: 2.4, send: 0.4 });
    this.hiss({ duration: 0.2, gain: 0.14, type: 'lowpass', from: 2200, to: 380, delay: 0.03 });
    this.tone({ duration: 0.14, gain: 0.11, from: this.vary(680), to: 200, type: 'triangle' });
  }

  /** Earth's lob: the grunt of shifting a boulder, then stone leaving the hand. */
  lob(): void {
    this.hiss({ duration: 0.26, gain: 0.2, type: 'lowpass', from: 700, to: 150 });
    this.tone({ duration: 0.22, gain: 0.14, from: this.vary(150), to: 70, type: 'triangle' });
    this.hiss({ duration: 0.3, gain: 0.1, type: 'bandpass', from: 380, to: 200, q: 1.6, delay: 0.04 });
  }

  /** Air's fan: two blade-whooshes a hair apart, matching the two crescents. */
  gust(): void {
    [0, 0.035].forEach((delay) => {
      this.hiss({
        duration: 0.18,
        gain: 0.15,
        type: 'bandpass',
        from: this.vary(1200),
        to: 3600,
        q: 2.2,
        delay,
        send: 0.5,
      });
    });
    this.tone({ duration: 0.14, gain: 0.06, from: 300, to: 780, type: 'sine', send: 0.3 });
  }

  /** A projectile breaking apart: gravel, not an explosion. */
  shatter(): void {
    this.hiss({ duration: 0.3, gain: 0.22, type: 'bandpass', from: 2200, to: 420, q: 0.9 });
    this.tone({ duration: 0.2, gain: 0.12, from: this.vary(180), to: 52, type: 'triangle' });
    this.hiss({ duration: 0.36, gain: 0.1, type: 'highpass', from: 3400, to: 1600, delay: 0.04, send: 0.5 });
  }

  /** Starts the sustained flame roar. Idempotent. */
  jetStart(): void {
    if (this.jetVoice) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;

    // Two filters in series: a broad body plus a resonant peak that gives the
    // roar its pitch without it sounding like plain static.
    const body = this.ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 1500;
    body.Q.value = 0.6;

    const peak = this.ctx.createBiquadFilter();
    peak.type = 'bandpass';
    peak.frequency.value = 620;
    peak.Q.value = 1.1;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, this.now);
    gain.gain.exponentialRampToValueAtTime(0.3, this.now + 0.07);

    src.connect(body).connect(peak).connect(gain);
    this.route(gain, 0.55);
    src.start();

    this.jetVoice = { source: src, gain };
  }

  jetStop(): void {
    const voice = this.jetVoice;
    if (!voice) return;
    this.jetVoice = null;

    const end = this.now + 0.14;
    voice.gain.gain.cancelScheduledValues(this.now);
    voice.gain.gain.setValueAtTime(Math.max(voice.gain.gain.value, 0.0001), this.now);
    voice.gain.gain.exponentialRampToValueAtTime(0.0001, end);
    voice.source.stop(end + 0.05);
  }

  /** Impact weight scales with damage, so a chip hit and an ultimate differ. */
  hit(damage: number, element: ElementId = 'fire'): void {
    this.sample('body', Math.min(0.6, 0.2 + damage / 100), damage > 18 ? 0.8 : 1.1);
    this.sample(element, 0.25, 0.85);
    this.impact(element, 0.6 + Math.min(damage / 40, 0.8));
    const weight = Math.min(damage / 30, 1.4);
    // Transient click first — this is what the ear reads as "impact".
    this.hiss({ duration: 0.03, gain: 0.3, type: 'highpass', from: 5000, to: 3000, send: 0.25 });
    this.hiss({ duration: 0.14 + weight * 0.1, gain: 0.26, type: 'lowpass', from: 1700, to: 190 });
    this.tone({ duration: 0.18, gain: 0.2 + weight * 0.16, from: 210 - weight * 60, to: 42, type: 'triangle' });
    this.tone({ duration: 0.26, gain: 0.1 * weight, from: 90, to: 34, type: 'sine', delay: 0.01 });
  }

  /**
   * What each element sounds like landing on a body, so a hit can be told
   * apart with eyes closed: fire WHOOMPHS and sizzles, water SPLASHES and
   * drips, earth CRUNCHES into gravel, air SLAPS and whistles away.
   */
  impact(element: ElementId, strength = 1): void {
    const g = Math.max(0.3, Math.min(strength, 1.5));
    if (element === 'fire') {
      // The whoomph: a low swell as the flame wraps the target...
      this.tone({ duration: 0.3, gain: 0.22 * g, from: 70, to: 150, type: 'sine', send: 0.3 });
      this.hiss({ duration: 0.32, gain: 0.3 * g, type: 'lowpass', from: 300, to: 2400, send: 0.4 });
      // ...then the sizzle: crackling pops over a hot hiss tail.
      this.hiss({ duration: 0.55, gain: 0.12 * g, type: 'highpass', from: 5200, to: 3000, delay: 0.12, send: 0.3 });
      for (let i = 0; i < 6; i++) this.hiss({ duration: 0.018, gain: 0.16 * g, type: 'bandpass', from: this.vary(3000), to: 2000, q: 3, delay: 0.1 + i * 0.05 + Math.random() * 0.03, send: 0.2 });
    } else if (element === 'water') {
      // The splash: a broad wet burst that opens up, then droplets falling.
      this.hiss({ duration: 0.3, gain: 0.34 * g, type: 'bandpass', from: 500, to: 2600, q: 0.8, send: 0.45 });
      this.hiss({ duration: 0.18, gain: 0.14 * g, type: 'highpass', from: 3500, to: 6500, delay: 0.03, send: 0.3 });
      this.tone({ duration: 0.12, gain: 0.14 * g, from: 180, to: 70, type: 'sine' });
      for (let i = 0; i < 5; i++) this.tone({ duration: 0.06, gain: 0.08 * g, from: this.vary(900 + i * 140), to: this.vary(1800 + i * 200), type: 'sine', delay: 0.12 + i * 0.055 + Math.random() * 0.03, send: 0.5 });
    } else if (element === 'earth') {
      // The crunch: a heavy thud, a cracking transient and rattling gravel.
      this.sample('gravel', 0.4 * g, 0.9);
      this.tone({ duration: 0.3, gain: 0.3 * g, from: 120, to: 32, type: 'sine', send: 0.2 });
      this.hiss({ duration: 0.05, gain: 0.32 * g, type: 'bandpass', from: 1800, to: 700, q: 2, send: 0.15 });
      for (let i = 0; i < 7; i++) this.hiss({ duration: 0.035, gain: 0.13 * g, type: 'bandpass', from: this.vary(1300 + i * 160), to: 500, q: 2.4, delay: 0.04 + i * 0.035 + Math.random() * 0.02, send: 0.15 });
    } else {
      // The slap: a sharp clap of compressed air, then a whistle rushing past.
      this.sample('whoosh', 0.35 * g, 1.3);
      this.hiss({ duration: 0.04, gain: 0.34 * g, type: 'bandpass', from: 2200, to: 1600, q: 1.2, send: 0.3 });
      this.hiss({ duration: 0.4, gain: 0.16 * g, type: 'bandpass', from: 900, to: 4800, q: 1.5, delay: 0.03, send: 0.7 });
      this.tone({ duration: 0.35, gain: 0.05 * g, from: 1100, to: 2300, type: 'sine', delay: 0.04, send: 0.7 });
    }
  }

  block(): void {
    this.sample('guard', 0.38, 0.8);
    // Two detuned partials: a struck-metal ring rather than a filtered thud.
    this.hiss({ duration: 0.11, gain: 0.2, type: 'bandpass', from: 5400, to: 2600, q: 6 });
    this.tone({ duration: 0.26, gain: 0.11, from: 1180, to: 900, type: 'sine' });
    this.tone({ duration: 0.24, gain: 0.07, from: 1760, to: 1400, type: 'sine', detune: 12 });
  }

  /**
   * A timed-block PARRY. Harder and brighter than a plain block: a sharp
   * metallic 'ting' with a bright transient in front of it, so a deflect reads
   * as a skilled read and not just cover being held.
   */
  parry(): void {
    this.sample('guard', 0.5, 1.5);
    // Bright transient click — the "cling" onset.
    this.hiss({ duration: 0.03, gain: 0.34, type: 'highpass', from: 7000, to: 5200, send: 0.3 });
    this.hiss({ duration: 0.13, gain: 0.24, type: 'bandpass', from: 6200, to: 3200, q: 7 });
    // A ringing pair of partials, slightly upward — a spring under tension.
    this.tone({ duration: 0.34, gain: 0.15, from: 1500, to: 1720, type: 'triangle', send: 0.6 });
    this.tone({ duration: 0.3, gain: 0.09, from: 2260, to: 2520, type: 'sine', detune: 10, send: 0.6 });
  }

  /**
   * A short confirm tick layered on the player's OWN landed hits, so connecting
   * feels crunchier than watching a distant hit chip in. Weight brightens it.
   */
  connect(weight: number): void {
    this.hiss({ duration: 0.035, gain: 0.18 + weight * 0.14, type: 'highpass', from: 5200, to: 3600, send: 0.15 });
    this.tone({ duration: 0.06, gain: 0.1 + weight * 0.1, from: 900 + weight * 500, to: 320, type: 'triangle', send: 0.2 });
  }

  dodge(element: ElementId = 'air'): void {
    this.sample('whoosh', 0.35, 0.85);
    this.elemental(element, 0.55);
    this.hiss({ duration: 0.26, gain: 0.15, type: 'bandpass', from: 700, to: 3000, q: 2.2, send: 0.4 });
  }

  jump(): void {
    this.hiss({ duration: 0.16, gain: 0.1, type: 'bandpass', from: 520, to: 1800, q: 1.5, send: 0.3 });
    this.tone({ duration: 0.14, gain: 0.05, from: 240, to: 420, type: 'sine', send: 0.2 });
  }

  /** Weight of the landing scales with the fall speed. */
  land(speed: number): void {
    this.sample('gravel', Math.min(0.45, speed / 40), 0.85);
    const weight = Math.min(speed / 9, 1);
    this.hiss({ duration: 0.13, gain: 0.09 + weight * 0.12, type: 'lowpass', from: 800, to: 110 });
    this.tone({ duration: 0.12, gain: 0.07 + weight * 0.1, from: 140, to: 48, type: 'sine' });
  }

  /** The ultimate's windup — a rising whine that warns the other player. */
  charge(element: ElementId = 'fire'): void {
    this.elemental(element, 0.8);
    this.tone({ duration: 1.35, gain: 0.12, from: 150, to: 1650, type: 'sawtooth', send: 0.3 });
    this.tone({ duration: 1.35, gain: 0.07, from: 152, to: 1670, type: 'square', detune: 9, send: 0.3 });
    this.hiss({ duration: 1.3, gain: 0.09, type: 'bandpass', from: 400, to: 4200, q: 3, send: 0.4 });
  }

  /** Lightning: pre-crack, broadband crack, sub boom, long tail. */
  beam(): void {
    this.hiss({ duration: 0.02, gain: 0.34, type: 'highpass', from: 7000, to: 6000, send: 0.2 });
    this.hiss({ duration: 0.28, gain: 0.44, type: 'highpass', from: 1100, to: 4600, delay: 0.015, send: 1 });
    this.hiss({ duration: 0.5, gain: 0.26, type: 'lowpass', from: 2600, to: 260, delay: 0.02, send: 1 });
    this.tone({ duration: 0.24, gain: 0.22, from: 1600, to: 80, type: 'square', delay: 0.012 });
    this.tone({ duration: 0.75, gain: 0.2, from: 76, to: 30, type: 'sine', delay: 0.03, send: 0.8 });
  }

  stagger(): void {
    this.tone({ duration: 0.32, gain: 0.18, from: 300, to: 58, type: 'triangle' });
    this.hiss({ duration: 0.2, gain: 0.12, type: 'lowpass', from: 900, to: 200 });
  }

  // ---------------------------------------------------------------- //
  // the other three disciplines
  // ---------------------------------------------------------------- //

  /** Two shots annihilating: a sharp crack with a bright shimmer over it. */
  clash(): void {
    this.hiss({ duration: 0.04, gain: 0.32, type: 'highpass', from: 6000, to: 4200, send: 0.3 });
    this.hiss({ duration: 0.22, gain: 0.26, type: 'bandpass', from: 3200, to: 900, q: 1.2 });
    this.tone({ duration: 0.2, gain: 0.16, from: this.vary(720), to: 120, type: 'square' });
    this.tone({ duration: 0.3, gain: 0.1, from: 120, to: 44, type: 'sine', delay: 0.02 });
  }

  /** Air Shield returning a shot — a taut, springy snap. */
  reflect(): void {
    this.tone({ duration: 0.16, gain: 0.2, from: 380, to: 1500, type: 'triangle' });
    this.hiss({ duration: 0.18, gain: 0.14, type: 'bandpass', from: 1800, to: 5200, q: 3 });
  }

  /** Seismic Slam / Quake Column. The ultimate gets a much longer tail. */
  quake(ultimate: boolean): void {
    const g = ultimate ? 1.5 : 1;
    this.hiss({ duration: 0.5 * g, gain: 0.3, type: 'lowpass', from: 700, to: 60, send: 1 });
    this.tone({ duration: 0.6 * g, gain: 0.3, from: 90, to: 26, type: 'sine' });
    this.tone({ duration: 0.35 * g, gain: 0.2, from: 210, to: 44, type: 'triangle', delay: 0.01 });
    // Rock grinding on rock.
    this.hiss({ duration: 0.7 * g, gain: 0.16, type: 'bandpass', from: 420, to: 180, q: 1.4, delay: 0.05 });
    if (ultimate) {
      this.hiss({ duration: 1.4, gain: 0.14, type: 'lowpass', from: 300, to: 40, delay: 0.2, send: 1 });
    }
  }

  /** Tidal Coil pulls (rising), Vacuum Vortex shoves (falling). */
  vortex(inward: boolean): void {
    this.elemental(inward ? 'water' : 'air', 1.4);
    this.tone({
      duration: 0.8,
      gain: 0.22,
      from: inward ? 120 : 900,
      to: inward ? 900 : 90,
      type: 'sine',
      send: 0.9,
    });
    this.hiss({
      duration: 0.85,
      gain: 0.24,
      type: 'bandpass',
      from: inward ? 400 : 2600,
      to: inward ? 2600 : 300,
      q: 1.8,
      send: 1,
    });
    this.tone({ duration: 0.5, gain: 0.12, from: 70, to: 34, type: 'sine', delay: 0.1, send: 0.8 });
  }

  /** Stone tearing out of the ground. */
  wallUp(): void {
    this.hiss({ duration: 0.34, gain: 0.26, type: 'lowpass', from: 900, to: 160 });
    this.tone({ duration: 0.3, gain: 0.18, from: 70, to: 150, type: 'sine' });
    this.hiss({ duration: 0.4, gain: 0.14, type: 'bandpass', from: 500, to: 240, q: 1.6, delay: 0.03 });
  }

  wallBreak(): void {
    this.hiss({ duration: 0.45, gain: 0.28, type: 'bandpass', from: 1600, to: 300, q: 0.9 });
    this.tone({ duration: 0.3, gain: 0.16, from: 130, to: 40, type: 'triangle' });
  }

  /** Healing Flow: soft, rising, unmistakably not an attack. */
  heal(): void {
    this.tone({ duration: 0.5, gain: 0.09, from: 520, to: 900, type: 'sine', send: 0.9 });
    this.tone({ duration: 0.5, gain: 0.05, from: 784, to: 1180, type: 'sine', delay: 0.05, send: 0.9 });
  }

  /** The third frost stack landing: a hard crystalline snap. */
  freeze(): void {
    this.hiss({ duration: 0.1, gain: 0.26, type: 'highpass', from: 6500, to: 4000, send: 0.5 });
    this.tone({ duration: 0.4, gain: 0.16, from: 1500, to: 620, type: 'sine', send: 0.9 });
    this.tone({ duration: 0.45, gain: 0.1, from: 2260, to: 900, type: 'sine', detune: 8, send: 0.9 });
    this.hiss({ duration: 0.5, gain: 0.1, type: 'bandpass', from: 3200, to: 1400, q: 4, delay: 0.04 });
  }

  ko(): void {
    this.tone({ duration: 1.0, gain: 0.26, from: 260, to: 40, type: 'sawtooth' });
    this.hiss({ duration: 0.9, gain: 0.24, type: 'lowpass', from: 1500, to: 80, send: 1 });
    this.tone({ duration: 1.4, gain: 0.14, from: 58, to: 26, type: 'sine', delay: 0.05, send: 1 });
  }

  /** Going over the edge: a rush of air that hands off to the ring-out. */
  fall(): void {
    this.hiss({ duration: 0.9, gain: 0.2, type: 'bandpass', from: 2400, to: 500, q: 1.2, send: 0.8 });
    this.tone({ duration: 0.9, gain: 0.1, from: 620, to: 190, type: 'sine', send: 0.7 });
  }

  ringOut(): void {
    // Falling pitch — the sound of going over the edge.
    this.tone({ duration: 1.2, gain: 0.24, from: 780, to: 38, type: 'sine', send: 0.9 });
    this.hiss({ duration: 1.0, gain: 0.14, type: 'bandpass', from: 1800, to: 200, q: 2, send: 1 });
  }

  /** Struck gong: a stack of inharmonic partials, the way real metal rings. */
  private gong(root: number, gain: number, delay = 0): void {
    [1, 2.41, 3.86, 5.12].forEach((ratio, i) => {
      this.tone({
        duration: 1.6 - i * 0.22,
        gain: gain / (i + 1.4),
        from: root * ratio,
        to: root * ratio * 0.985,
        type: 'sine',
        delay,
        send: 0.9,
      });
    });
    this.hiss({ duration: 0.16, gain: gain * 0.5, type: 'bandpass', from: 3200, to: 1400, q: 3, delay });
  }

  /** Three rising notes; the third lands on "fight". */
  /** The decider's duel ring grinding up out of the deck: a long low rumble. */
  ringRise(seconds = 1.6): void {
    this.hiss({ duration: seconds + 0.4, gain: 0.22, type: 'lowpass', from: 220, to: 70, send: 1 });
    this.tone({ duration: seconds + 0.3, gain: 0.2, from: 34, to: 52, type: 'sine', send: 0.6 });
    this.hiss({ duration: seconds, gain: 0.12, type: 'bandpass', from: 300, to: 520, q: 1.2, delay: 0.1 });
    for (let i = 0; i < 4; i++) this.hiss({ duration: 0.22, gain: 0.1, type: 'bandpass', from: 900, to: 260, q: 1.5, delay: 0.2 + i * seconds / 4 });
  }

  /** A Last Stand waking up: a deep swell into a gong. */
  standSurge(): void {
    this.tone({ duration: 1.3, gain: 0.3, from: 40, to: 110, type: 'sawtooth', send: 1 });
    this.hiss({ duration: 1.1, gain: 0.18, type: 'bandpass', from: 300, to: 2400, q: 1.4, send: 1 });
    this.gong(123, 0.26, 0.9);
  }

  /** Going Avatar: a choir-like chord swelling up an octave, then the shove. */
  avatarRise(): void {
    for (const [i, hz] of [130.8, 196, 261.6, 329.6].entries()) {
      this.tone({ duration: 1.1, gain: 0.11, from: hz, to: hz * 2, type: 'triangle', delay: i * 0.05, send: 1 });
    }
    this.hiss({ duration: 0.95, gain: 0.16, type: 'bandpass', from: 400, to: 5200, q: 1.2, send: 1 });
    this.gong(65, 0.3, 0.9);
  }

  /** The entry shockwave going off. */
  avatarBurst(): void {
    this.tone({ duration: 0.6, gain: 0.4, from: 90, to: 30, type: 'sine', send: 1 });
    this.hiss({ duration: 0.7, gain: 0.32, type: 'lowpass', from: 3000, to: 120, send: 1 });
  }

  /** A turn of the element cycle: a bright chime, pitched per element. */
  avatarTurn(element: ElementId): void {
    const hz = { fire: 784, air: 988, water: 659, earth: 523 }[element];
    this.tone({ duration: 0.35, gain: 0.12, from: hz, to: hz, type: 'sine', send: 1 });
    this.tone({ duration: 0.3, gain: 0.06, from: hz * 1.5, to: hz * 1.5, type: 'sine', delay: 0.04, send: 1 });
  }

  /** One heartbeat, for the last seconds of a surge. */
  heartbeat(): void {
    this.tone({ duration: 0.18, gain: 0.32, from: 70, to: 40, type: 'sine' });
    this.tone({ duration: 0.2, gain: 0.22, from: 64, to: 36, type: 'sine', delay: 0.22 });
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

  /** The ring locking into place: a heavy stone "thoom" under a gong swell. */
  ringLock(): void {
    this.tone({ duration: 1.1, gain: 0.42, from: 70, to: 24, type: 'sine', send: 1 });
    this.tone({ duration: 0.5, gain: 0.22, from: 150, to: 40, type: 'triangle' });
    this.hiss({ duration: 0.9, gain: 0.3, type: 'lowpass', from: 900, to: 50, send: 1 });
    this.gong(98, 0.24, 0.05);
    this.gong(147, 0.14, 0.1);
  }

  roundStart(): void {
    [0, 0.17, 0.34].forEach((delay, i) => {
      this.tone({
        duration: 0.3,
        gain: 0.15,
        from: 330 + i * 190,
        to: 326 + i * 188,
        type: 'triangle',
        delay,
        send: 0.7,
      });
    });
    this.gong(196, 0.2, 0.52);
  }

  victory(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone({ duration: 0.6, gain: 0.14, from: f, to: f, type: 'triangle', delay: i * 0.11, send: 0.9 });
      this.tone({ duration: 0.6, gain: 0.06, from: f * 2, to: f * 2, type: 'sine', delay: i * 0.11, send: 0.9 });
    });
    this.gong(261.6, 0.16, 0.48);
  }

  /**
   * Turns the ambient wind bed on or off. Off stops it immediately and keeps it
   * off through every later `startAmbience` — a match start, a rematch — until
   * it is turned back on.
   */
  setAmbienceEnabled(on: boolean): void {
    this.ambienceEnabled = on;
    if (on) this.startAmbience();
    else this.stopAmbience();
  }

  /**
   * Low ambient bed: wind through the arena plus an implied crowd. Quiet
   * enough to be subliminal, but silence between exchanges is what made the
   * old mix feel empty. Some people hear it as hiss, so it is a setting —
   * see setAmbienceEnabled.
   */
  startAmbience(): void {
    if (this.ambience || !this.ambienceEnabled) return;
    this.music ??= fetch('./audio/arena-music.mp3').then((r) => r.arrayBuffer()).then((d) => this.ctx.decodeAudioData(d)).catch(() => null);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, this.now);
    const src = this.ctx.createBufferSource();
    src.loop = true;
    src.connect(gain);
    this.route(gain, 0.5);
    this.ambience = { gain, source: src };
    void this.music.then((buf) => {
      if (!buf || this.ambience?.source !== src) return;
      src.buffer = buf;
      src.start();
      gain.gain.exponentialRampToValueAtTime(0.32, this.now + 2.5);
    });
  }

  /**
   * Fades the bed out and tears down its nodes.
   *
   * The fade matters: cutting a sustained noise source dead produces an audible
   * click, which is a worse artifact than the hiss being complained about. The
   * oscillator and buffer source are stopped after it, so nothing is left
   * running in the graph.
   */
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
