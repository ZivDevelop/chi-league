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
 * Lobby music: the arena track, played softer under the menus so the hub and
 * the matches share one sound. Decoded once and looped from memory.
 */
let musicTrack: Promise<AudioBuffer | null> | null = null;
let musicGain: GainNode | null = null;
let musicSource: AudioBufferSourceNode | null = null;
/** Music has its own output level: through the menu master it was too faint to hear. */
let musicOut: GainNode | null = null;
let musicWanted = false;
const LOBBY_LEVEL = 0.55;

export const lobbyMusic = {
  /** Starts (or keeps) the loop. Needs a prior user gesture to be audible. */
  play(): void {
    musicWanted = true;
    const a = audio();
    if (!a || !master || musicGain) return;
    const g = a.createGain();
    musicGain = g;
    g.gain.setValueAtTime(0.0001, a.currentTime);
    if (!musicOut) {
      musicOut = a.createGain();
      musicOut.gain.value = volume * 1.2;
      musicOut.connect(a.destination);
    }
    g.connect(musicOut);
    musicTrack ??= fetch("./audio/arena-music.mp3").then((r) => r.arrayBuffer()).then((d) => a.decodeAudioData(d)).catch(() => null);
    void musicTrack.then((buf) => {
      if (!buf || musicGain !== g) return;
      const src = a.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(g);
      src.start();
      musicSource = src;
      g.gain.setValueAtTime(0.0001, a.currentTime);
      g.gain.exponentialRampToValueAtTime(LOBBY_LEVEL, a.currentTime + 1.5);
    });
  },
  /** Fades the loop out and frees its nodes. */
  stop(): void {
    musicWanted = false;
    halt();
  },
};

const halt = (): void => {
  const g = musicGain;
  const src = musicSource;
  musicGain = null;
  musicSource = null;
  if (g && ctx) {
    g.gain.cancelScheduledValues(ctx.currentTime);
    g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
    window.setTimeout(() => { src?.stop(); g.disconnect(); }, 800);
  }
};

// Pause the music in background tabs.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) halt();
  else if (musicWanted) lobbyMusic.play();
});
