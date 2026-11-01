/**
 * Trailer capture mode (?trailer): hotkeys for recording clean footage. Hides
 * the HUD and menus, sets the crowd to any tier, forces the big moments
 * (ultimates, ring-outs, the Element Clash) and holds slow motion or a frame.
 * A small key card shows what is on; it hides itself along with the HUD.
 */
import type { Engine } from '@/game/engine';
import { MatchView } from '@/game/match-view';
import { Sfx } from '@/render/audio';
import { announcer } from '@/audio/announcer';

type AudioCall = { t: number; who: 'sfx' | 'vo'; name: string; args: unknown[] };

/**
 * Records every combat sound and announcer call with its page time, so a
 * frame-stepped capture can rebuild the exact soundtrack offline afterwards.
 */
function logAudio(engine: Engine): AudioCall[] {
  const log: AudioCall[] = [];
  let depth = 0;
  const wrap = (target: Record<string, unknown>, proto: object, who: AudioCall['who'], only?: string[]) => {
    for (const name of only ?? Object.getOwnPropertyNames(proto)) {
      const fn = Object.getOwnPropertyDescriptor(proto, name)?.value;
      if (name === 'constructor' || name === 'resume' || typeof fn !== 'function') continue;
      target[name] = function (this: unknown, ...args: unknown[]) {
        // Only the outermost call: the sounds' own helpers replay with it.
        if (depth === 0) log.push({ t: performance.now() / 1000, who, name, args: JSON.parse(JSON.stringify(args ?? [])) });
        depth++;
        try { return fn.apply(this, args); } finally { depth--; }
      };
    }
  };
  wrap(engine.sfx as unknown as Record<string, unknown>, Sfx.prototype, 'sfx');
  wrap(announcer as unknown as Record<string, unknown>, Object.getPrototypeOf(announcer), 'vo', ['say', 'stop']);
  return log;
}

// Tier 0 is a trailer-only near-empty house, for the Mudpit gag.
const CROWD = [0.04, 0.35, 0.6, 0.85, 1];
const KEYS: [string, string][] = [
  ['H', 'hide HUD + menus'], ['L', 'letterbox bars'], ['M', 'music'],
  ['[ ]', 'crowd: Mudpit ↔ Grand Arena'], ['U', 'charge all ultimates'], ['K', 'ring-out'],
  ['N', 'jump to Element Clash'], ['J', 'slow-mo 0.35x'], ['P', 'freeze frame'],
  ['F', 'fire bender POV: eyes → shoulder → off'],
];
const POV = ['off', 'eyes', 'shoulder'] as const;

export function installTrailer(engine: Engine): void {
  // The console handle, in capture builds too: handy for lining up a shot by hand.
  Object.assign(window, { chiEngine: engine, chiAudio: { Sfx, announcer, log: logAudio(engine) } });
  const style = document.createElement('style');
  style.textContent = `
    body.trailer-clean #hud > :not(.letterbox), body.trailer-clean #app, body.trailer-clean .trailer-keys { display: none !important; }
    body.trailer-bars #hud .letterbox { display: block !important; }
    body.trailer-bars #hud .letterbox i { transform: none !important; }
    body.trailer-nobars #hud .letterbox { display: none !important; }
    .trailer-keys { position: fixed; right: 10px; bottom: 10px; z-index: 99; padding: 8px 10px; border-radius: 8px;
      background: rgba(6, 10, 20, 0.82); color: #e8ecf8; font: 12px/1.5 Rubik, sans-serif; pointer-events: none; }
    .trailer-keys b { color: #ffb44a; display: inline-block; min-width: 30px; }
    .trailer-keys .on { color: #7dffa0; }`;
  document.head.append(style);

  const card = document.createElement('div');
  card.className = 'trailer-keys';
  document.body.append(card);

  let crowd = -1;
  let bars: 'auto' | 'on' | 'off' = 'auto';
  let music = false;
  let slow = false;
  let frozen = false;
  let pov = 0;
  engine.sfx.setAmbienceEnabled(music);

  const draw = () => {
    const state: Record<string, string> = {
      L: bars, M: music ? 'on' : 'off', F: pov ? `${POV[pov]} on` : 'off', J: slow ? 'on' : 'off', P: frozen ? 'on' : 'off',
      '[ ]': crowd < 0 ? 'match default' : `tier ${crowd + 1}`,
    };
    card.innerHTML = `<div><b>TRAILER</b> mode</div>${KEYS.map(([k, what]) =>
      `<div><b>${k}</b>${what}${state[k] ? ` · <span class="${/on|tier/.test(state[k]) ? 'on' : ''}">${state[k]}</span>` : ''}</div>`).join('')}`;
  };
  draw();

  const match = (): MatchView | null => (engine.owner instanceof MatchView ? engine.owner : null);
  let lastOwner: unknown = null;
  // A new match resets its own crowd, slow-mo and pause: put the trailer's choices back.
  const keepUp = () => {
    if (engine.owner !== lastOwner) {
      lastOwner = engine.owner;
      slow = false; frozen = false; pov = 0;
      if (crowd >= 0) engine.stage.setCrowd(CROWD[crowd]);
      draw();
    }
    requestAnimationFrame(keepUp);
  };
  keepUp();

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const m = match();
    const tier = e.code === 'BracketLeft' ? -1 : e.code === 'BracketRight' ? 1 : 0;
    switch (true) {
      case e.code === 'KeyH': document.body.classList.toggle('trailer-clean'); break;
      case e.code === 'KeyL':
        bars = bars === 'auto' ? 'on' : bars === 'on' ? 'off' : 'auto';
        document.body.classList.toggle('trailer-bars', bars === 'on');
        document.body.classList.toggle('trailer-nobars', bars === 'off');
        break;
      case e.code === 'KeyM': music = !music; engine.sfx.setAmbienceEnabled(music); break;
      case tier !== 0:
        crowd = Math.max(0, Math.min(CROWD.length - 1, Math.max(crowd, 0) + tier));
        engine.stage.setCrowd(CROWD[crowd]); engine.stage.cheer(1);
        break;
      // While riding with the fire bender, the ultimate is theirs.
      case e.code === 'KeyU': m?.trailerUltimates(pov && m ? m.trailerSeat('fire') : undefined); break;
      case e.code === 'KeyK': m?.trailerRingOut(); break;
      case e.code === 'KeyN': m?.trailerClash(); break;
      case e.code === 'KeyJ': slow = !slow; m?.trailerSlow(slow ? 0.35 : 1); break;
      case e.code === 'KeyP': if (m) frozen = m.trailerFreeze(); break;
      case e.code === 'KeyF': {
        if (!m) break;
        const seat = m.trailerSeat('fire');
        pov = seat < 0 ? 0 : (pov + 1) % POV.length;
        m.trailerPov(pov ? seat : null, pov === 2 ? 'shoulder' : 'eyes');
        break;
      }
      default: return;
    }
    e.stopImmediatePropagation();
    draw();
  }, true);
}
