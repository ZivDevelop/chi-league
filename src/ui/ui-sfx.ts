/**
 * Menu sounds, synthesised on the fly: clicks, coin ticks, whooshes and a
 * fanfare. Kept separate from the combat Sfx so the management screens work
 * before any match has created an audio context.
 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let volume = 0.5;

const audio = (): AudioContext | null => {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = volume * 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
};

const tone = (freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.3, slide = 0, delay = 0): void => {
  const a = audio();
  if (!a || !master) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
};

const noise = (dur: number, gain = 0.2, freq = 1200, delay = 0): void => {
  const a = audio();
  if (!a || !master) return;
  const t = a.currentTime + delay;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.setValueAtTime(freq, t);
  f.frequency.exponentialRampToValueAtTime(freq * 3, t + dur);
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master);
  src.start(t);
};

let lastCoin = 0;
export const ui = {
  setVolume(v: number): void {
    volume = v;
    if (master) master.gain.value = v * 0.5;
    if (musicOut) musicOut.gain.value = v * 1.2;
  },
  click(): void { tone(620, 0.05, 'triangle', 0.18, 200); },
  soft(): void { tone(420, 0.06, 'sine', 0.12, 120); },
  back(): void { tone(500, 0.07, 'triangle', 0.14, -200); },
  whoosh(): void { noise(0.25, 0.18, 500); },
  coin(): void {
    const now = performance.now();
    if (now - lastCoin < 45) return;
    lastCoin = now;
    tone(1320 + Math.random() * 120, 0.07, 'square', 0.05);
  },
  good(): void { tone(660, 0.12, 'triangle', 0.2); tone(990, 0.18, 'triangle', 0.18, 0, 0.08); },
  bad(): void { tone(300, 0.2, 'sawtooth', 0.1, -120); },
  level(): void { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'triangle', 0.2, 0, i * 0.07)); },
  stamp(): void { noise(0.18, 0.4, 200); tone(90, 0.3, 'sine', 0.5, -40); },
  fanfare(): void {
    [392, 523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, i === 6 ? 0.7 : 0.16, 'triangle', 0.22, 0, i * 0.12));
    noise(0.6, 0.12, 2500, 0.84);
  },
  sad(): void { [392, 349, 311, 262].forEach((f, i) => tone(f, 0.3, 'sine', 0.18, 0, i * 0.2)); },
  whistle(): void { tone(2100, 0.35, 'sine', 0.15, 300); tone(2300, 0.35, 'sine', 0.08, 300, 0.02); },
};

/**
 * Lobby music: a small, cheerful loop synthesised live, so it costs no
 * download. Eight bars of C–Am–F–G with a plucked arpeggio, a soft pad, a
 * bouncy bass, a brushed hat and a little pentatonic tune on top. A
 * look-ahead scheduler queues each eighth note just before it is due.
 */
const BPM = 104;
const EIGHTH = 60 / BPM / 2;
const CHORDS = [
  [48, 52, 55, 60], [45, 48, 52, 57], [41, 45, 48, 53], [43, 47, 50, 55],
  [48, 52, 55, 60], [45, 48, 52, 57], [41, 45, 48, 53], [43, 47, 50, 55],
];
// One note per eighth (0 = rest), two bars per line; answers itself on the repeat.
const TUNE = [
  72, 0, 76, 0, 79, 0, 76, 74, 72, 0, 0, 0, 69, 0, 72, 0,
  74, 0, 72, 0, 69, 0, 67, 0, 69, 0, 0, 0, 0, 0, 67, 69,
  72, 0, 76, 0, 79, 0, 81, 79, 76, 0, 0, 0, 72, 0, 74, 0,
  77, 0, 76, 74, 72, 0, 74, 0, 72, 0, 0, 0, 0, 0, 0, 0,
];
const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

let musicGain: GainNode | null = null;
let musicLimiter: DynamicsCompressorNode | null = null;
/** Music has its own output level: through the menu master it was too faint to hear. */
let musicOut: GainNode | null = null;
let musicTimer = 0;
let musicStep = 0;
let musicNext = 0;
let musicWanted = false;

const note = (a: AudioContext, out: GainNode, t: number, freq: number, dur: number, type: OscillatorType, gain: number, attack = 0.01): void => {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.05);
};

const hat = (a: AudioContext, out: GainNode, t: number, gain: number): void => {
  const len = Math.ceil(a.sampleRate * 0.05);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = 7000;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(out);
  src.start(t);
};

const scheduleMusic = (): void => {
  const a = ctx;
  if (!a || !musicGain) return;
  while (musicNext < a.currentTime + 0.15) {
    const t = musicNext;
    const step = musicStep % (CHORDS.length * 8);
    const bar = Math.floor(step / 8);
    const beat = step % 8;
    const chord = CHORDS[bar];
    if (beat === 0) for (const m of chord.slice(0, 3)) note(a, musicGain, t, hz(m), EIGHTH * 8, 'sine', 0.07, 0.25);
    if (beat === 0 || beat === 3 || beat === 4 || beat === 6) note(a, musicGain, t, hz(chord[0] + (beat === 6 ? 7 : 0)), EIGHTH * 1.6, 'triangle', 0.28);
    note(a, musicGain, t, hz(chord[[0, 1, 2, 3, 2, 1, 2, 3][beat]] + 12), EIGHTH * 1.3, 'triangle', 0.13);
    if (beat % 2 === 1) hat(a, musicGain, t, 0.14);
    const tune = TUNE[step % TUNE.length];
    if (tune && Math.floor(musicStep / TUNE.length) % 2 === 0) note(a, musicGain, t, hz(tune), EIGHTH * 1.8, 'square', 0.07, 0.015);
    if (tune && Math.floor(musicStep / TUNE.length) % 2 === 1) note(a, musicGain, t, hz(tune + 12), EIGHTH * 1.4, 'sine', 0.16, 0.01);
    musicStep++;
    musicNext += EIGHTH;
  }
};

export const lobbyMusic = {
  /** Starts (or keeps) the loop. Needs a prior user gesture to be audible. */
  play(): void {
    musicWanted = true;
    const a = audio();
    if (!a || !master || musicTimer) return;
    musicGain = a.createGain();
    musicGain.gain.setValueAtTime(0.0001, a.currentTime);
    musicGain.gain.exponentialRampToValueAtTime(2, a.currentTime + 1.2);
    // A limiter keeps the louder mix from clipping when the parts stack up.
    if (!musicLimiter) {
      musicLimiter = a.createDynamicsCompressor();
      musicLimiter.threshold.value = -10;
      musicLimiter.ratio.value = 12;
      musicOut = a.createGain();
      musicOut.gain.value = volume * 1.2;
      musicLimiter.connect(musicOut).connect(a.destination);
    }
    musicGain.connect(musicLimiter);
    musicNext = a.currentTime + 0.1;
    musicTimer = window.setInterval(scheduleMusic, 30);
    scheduleMusic();
  },
  /** Fades the loop out and frees its nodes. */
  stop(): void {
    musicWanted = false;
    halt();
  },
};

const halt = (): void => {
  if (!musicTimer) return;
  window.clearInterval(musicTimer);
  musicTimer = 0;
  const g = musicGain;
  musicGain = null;
  if (g && ctx) {
    g.gain.cancelScheduledValues(ctx.currentTime);
    g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
    window.setTimeout(() => g.disconnect(), 800);
  }
};

// Background tabs throttle timers, which would garble the beat; rest instead.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) halt();
  else if (musicWanted) lobbyMusic.play();
});
