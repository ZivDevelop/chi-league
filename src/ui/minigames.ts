/**
 * Training drills as 15-second canvas mini-games. Each one resolves to a
 * score in 0..1 that the career turns into stat gains. They take pointer,
 * touch and keyboard input so they play the same on a phone.
 */
import type { Drill } from '@/league/career';
import type { Bender } from '@/league/types';
import { h, modal } from './dom';
import { ELEMENT_COLOR } from './portrait';
import { ui } from './ui-sfx';

type Game = Exclude<Drill, 'rest'>;

const W = 640;
const H = 400;
const DURATION = 15;

const HELP: Record<Game, string> = {
  dodge: 'Move with the mouse, a finger or ←/→. Dodge the boulders!',
  target: 'Click or tap the targets before they vanish. Smaller ring = more points.',
  meditate: 'Click, tap or press Space when the breath ring meets the gold circle.',
  fire: 'Hold the mouse, a finger or Space to stoke the flame. Keep its heat inside the gold band!',
  water: 'Move up and down (mouse, finger or ↑/↓) to ride inside the current.',
  earth: 'Stomp each stone as it hits the line: tap its lane or press A / S / D.',
  air: 'Hold the mouse, a finger or Space to rise. Glide through the rings!',
};

interface Ctx {
  g: CanvasRenderingContext2D;
  t: number;
  dt: number;
  px: number;
  py: number;
  keys: Set<string>;
  /** Pointer or Space held down, for the hold-to-charge drills. */
  down: boolean;
  color: string;
}

interface Logic {
  update(c: Ctx): void;
  draw(c: Ctx): void;
  tap?(c: Ctx): void;
  score(): number;
  label(): string;
}

/** Plays one drill in a modal. Resolves with the 0..1 score, or null if abandoned. */
export const playDrill = (drill: Game, bender: Bender): Promise<number | null> => new Promise((resolve) => {
  const canvas = h('canvas', { width: W, height: H }) as HTMLCanvasElement;
  const scoreEl = h('div.mg-score', null, '0');
  const timeEl = h('div', null, `${DURATION}s`);
  const startBtn = h('button.btn.primary.big', null, '▶ Start');
  const body = h('div.mg', null,
    h('div.mg-top', null, timeEl, scoreEl),
    canvas,
    h('div.mg-help', null, HELP[drill]),
    h('div.row', { style: 'justify-content:center' }, startBtn),
  );
  let done = false;
  let raf = 0;
  const finish = (v: number | null) => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    close();
    resolve(v);
  };
  const close = modal(body, { wide: true, onClose: () => finish(null) });

  const g = canvas.getContext('2d')!;
  const color = ELEMENT_COLOR[bender.element];
  const c: Ctx = { g, t: 0, dt: 0, px: W / 2, py: H / 2, keys: new Set(), down: false, color };
  const logic = GAMES[drill]();
  let running = false;

  const toLocal = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    c.px = ((e.clientX - r.left) / r.width) * W;
    c.py = ((e.clientY - r.top) / r.height) * H;
  };
  canvas.addEventListener('pointermove', toLocal);
  canvas.addEventListener('pointerdown', (e) => { toLocal(e); c.down = true; if (running) logic.tap?.(c); });
  const release = () => { c.down = false; };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointerleave', release);
  const onKeyDown = (e: KeyboardEvent) => {
    c.keys.add(e.code);
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) { c.down = true; if (running) logic.tap?.(c); } }
  };
  const onKeyUp = (e: KeyboardEvent) => { c.keys.delete(e.code); if (e.code === 'Space') c.down = false; };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  const backdrop = () => {
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#1d1533');
    grad.addColorStop(1, '#0e0a18');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
  };
  backdrop();
  logic.draw(c);
  g.fillStyle = 'rgba(0,0,0,.45)';
  g.fillRect(0, 0, W, H);

  startBtn.addEventListener('click', () => {
    startBtn.remove();
    ui.whistle();
    running = true;
    let last = performance.now();
    const loop = (now: number) => {
      if (done) return;
      c.dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      c.t += c.dt;
      logic.update(c);
      backdrop();
      logic.draw(c);
      scoreEl.textContent = logic.label();
      timeEl.textContent = `${Math.max(0, Math.ceil(DURATION - c.t))}s`;
      if (c.t >= DURATION) {
        running = false;
        ui.good();
        setTimeout(() => finish(Math.max(0, Math.min(1, logic.score()))), 350);
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  });
});

export const gradeOf = (score: number): { grade: string; color: string } =>
  score >= 0.9 ? { grade: 'S', color: '#ffcf4a' }
    : score >= 0.75 ? { grade: 'A', color: '#5be08b' }
      : score >= 0.55 ? { grade: 'B', color: '#69b8ff' }
        : score >= 0.35 ? { grade: 'C', color: '#c9c2dc' }
          : { grade: 'D', color: '#ff5d6c' };

// ------------------------------------------------------------ the games --

const dodge = (): Logic => {
  let x = W / 2;
  const rocks: { x: number; y: number; r: number; v: number; spin: number }[] = [];
  let spawn = 0;
  let hits = 0;
  let dodged = 0;
  let flash = 0;
  const pr = 16;
  const py = H - 40;
  return {
    update(c) {
      const keyDir = (c.keys.has('ArrowRight') || c.keys.has('KeyD') ? 1 : 0) - (c.keys.has('ArrowLeft') || c.keys.has('KeyA') ? 1 : 0);
      if (keyDir) { x += keyDir * 420 * c.dt; c.px = x; } else x += (c.px - x) * Math.min(1, c.dt * 14);
      x = Math.max(pr, Math.min(W - pr, x));
      spawn -= c.dt;
      const rate = 0.55 - c.t * 0.022;
      if (spawn <= 0) {
        spawn = Math.max(0.16, rate);
        rocks.push({ x: 20 + Math.random() * (W - 40), y: -30, r: 14 + Math.random() * 18, v: 180 + c.t * 16 + Math.random() * 80, spin: Math.random() * 6 });
      }
      for (const r of rocks) { r.y += r.v * c.dt; r.spin += c.dt * 3; }
      for (let i = rocks.length - 1; i >= 0; i--) {
        const r = rocks[i];
        if (Math.hypot(r.x - x, r.y - py) < r.r + pr - 4) { rocks.splice(i, 1); hits++; flash = 0.25; ui.bad(); continue; }
        if (r.y > H + 40) { rocks.splice(i, 1); dodged++; if (Math.abs(r.x - x) < 80) ui.coin(); }
      }
      flash = Math.max(0, flash - c.dt);
    },
    draw(c) {
      const g = c.g;
      g.fillStyle = '#2a2140';
      g.fillRect(0, H - 18, W, 18);
      for (const r of rocks) {
        g.save();
        g.translate(r.x, r.y);
        g.rotate(r.spin);
        g.fillStyle = '#8a6a4a';
        g.beginPath();
        for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2; const rr = r.r * (0.8 + ((k * 37) % 5) / 20); g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
        g.closePath();
        g.fill();
        g.fillStyle = 'rgba(255,255,255,.15)';
        g.beginPath(); g.arc(-r.r * 0.3, -r.r * 0.3, r.r * 0.3, 0, Math.PI * 2); g.fill();
        g.restore();
        g.fillStyle = 'rgba(0,0,0,.25)';
        // Rocks spawn above the canvas: a negative radius makes ellipse() throw.
        g.beginPath(); g.ellipse(r.x, H - 12, r.r * Math.max(0, Math.min(1, r.y / H)), 4, 0, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = flash > 0 ? '#ff5d6c' : c.color;
      g.shadowColor = c.color; g.shadowBlur = 18;
      g.beginPath(); g.arc(x, py, pr, 0, Math.PI * 2); g.fill();
      g.shadowBlur = 0;
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(x - 5, py - 3, 3, 0, Math.PI * 2); g.arc(x + 5, py - 3, 3, 0, Math.PI * 2); g.fill();
    },
    score: () => Math.max(0, 1 - hits / 7) * Math.min(1, 0.6 + dodged / 60),
    label: () => `💥 ${hits}  ·  ✔ ${dodged}`,
  };
};

const target = (): Logic => {
  const targets: { x: number; y: number; age: number; life: number }[] = [];
  const pops: { x: number; y: number; t: number; pts: number }[] = [];
  let spawn = 0;
  let points = 0;
  let spawned = 0;
  let misses = 0;
  const R = 34;
  return {
    update(c) {
      spawn -= c.dt;
      if (spawn <= 0 && targets.length < 4) {
        spawn = Math.max(0.35, 0.8 - c.t * 0.03);
        targets.push({ x: 50 + Math.random() * (W - 100), y: 50 + Math.random() * (H - 100), age: 0, life: Math.max(1.1, 2 - c.t * 0.05) });
        spawned++;
      }
      for (let i = targets.length - 1; i >= 0; i--) {
        targets[i].age += c.dt;
        if (targets[i].age > targets[i].life) { targets.splice(i, 1); misses++; }
      }
      for (const p of pops) p.t += c.dt;
      while (pops.length && pops[0].t > 0.6) pops.shift();
    },
    tap(c) {
      for (let i = targets.length - 1; i >= 0; i--) {
        const t = targets[i];
        const d = Math.hypot(t.x - c.px, t.y - c.py);
        if (d < R) {
          const pts = d < R * 0.33 ? 3 : d < R * 0.66 ? 2 : 1;
          points += pts;
          pops.push({ x: t.x, y: t.y, t: 0, pts });
          targets.splice(i, 1);
          if (pts === 3) ui.good(); else ui.coin();
          return;
        }
      }
      misses += 0.5;
      ui.soft();
    },
    draw(c) {
      const g = c.g;
      for (const t of targets) {
        const k = 1 - t.age / t.life;
        const s = Math.min(1, t.age * 6);
        [[R, '#ff5d6c'], [R * 0.66, '#fff'], [R * 0.33, c.color]].forEach(([r, col]) => {
          g.fillStyle = col as string;
          g.beginPath(); g.arc(t.x, t.y, (r as number) * s, 0, Math.PI * 2); g.fill();
        });
        g.strokeStyle = 'rgba(255,207,74,.9)';
        g.lineWidth = 3;
        g.beginPath(); g.arc(t.x, t.y, R + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); g.stroke();
      }
      for (const p of pops) {
        g.globalAlpha = 1 - p.t / 0.6;
        g.fillStyle = '#ffcf4a';
        g.font = "28px 'Lilita One', sans-serif";
        g.textAlign = 'center';
        g.fillText(`+${p.pts}`, p.x, p.y - p.t * 60);
        g.globalAlpha = 1;
      }
      g.strokeStyle = 'rgba(255,255,255,.6)';
      g.lineWidth = 2;
      g.beginPath(); g.arc(c.px, c.py, 10, 0, Math.PI * 2); g.moveTo(c.px - 16, c.py); g.lineTo(c.px + 16, c.py); g.moveTo(c.px, c.py - 16); g.lineTo(c.px, c.py + 16); g.stroke();
    },
    score: () => Math.min(1, points / Math.max(1, spawned * 2.2)) * Math.max(0.4, 1 - misses / 30),
    label: () => `🎯 ${points}`,
  };
};

const meditate = (): Logic => {
  const PERIOD = 1.5;
  let beat = 0;
  let total = 0;
  let count = 0;
  let pressedThisBeat = false;
  let last = '';
  let lastT = -1;
  const ringR = (t: number) => 40 + 110 * (0.5 - 0.5 * Math.cos((t / PERIOD) * Math.PI * 2));
  const TARGET = 150;
  return {
    update(c) {
      const b = Math.floor(c.t / PERIOD);
      if (b !== beat) {
        if (!pressedThisBeat && beat >= 0) { count++; last = 'Missed'; lastT = c.t; }
        beat = b;
        pressedThisBeat = false;
      }
    },
    tap(c) {
      if (pressedThisBeat) return;
      pressedThisBeat = true;
      const err = Math.abs(ringR(c.t) - TARGET);
      const acc = Math.max(0, 1 - err / 50);
      total += acc;
      count++;
      last = acc > 0.85 ? 'Perfect!' : acc > 0.55 ? 'Good' : acc > 0.2 ? 'Okay' : 'Off-beat';
      lastT = c.t;
      if (acc > 0.85) ui.good(); else if (acc > 0.2) ui.coin(); else ui.soft();
    },
    draw(c) {
      const g = c.g;
      const cx = W / 2; const cy = H / 2;
      g.strokeStyle = 'rgba(255,207,74,.9)';
      g.lineWidth = 6;
      g.beginPath(); g.arc(cx, cy, TARGET, 0, Math.PI * 2); g.stroke();
      const r = ringR(c.t);
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, 'rgba(255,255,255,.05)');
      grad.addColorStop(1, c.color);
      g.fillStyle = grad;
      g.globalAlpha = 0.55;
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = c.color;
      g.lineWidth = 3;
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#fff';
      g.font = "22px 'Lilita One', sans-serif";
      g.textAlign = 'center';
      g.fillText(r < 95 ? 'breathe in…' : 'breathe out…', cx, cy + 8);
      if (lastT >= 0 && c.t - lastT < 0.7) {
        g.globalAlpha = 1 - (c.t - lastT) / 0.7;
        g.fillStyle = last === 'Perfect!' ? '#ffcf4a' : last === 'Missed' || last === 'Off-beat' ? '#ff5d6c' : '#5be08b';
        g.font = "34px 'Lilita One', sans-serif";
        g.fillText(last, cx, 50);
        g.globalAlpha = 1;
      }
    },
    score: () => (count ? total / count : 0),
    label: () => `🧘 ${Math.round((count ? total / count : 0) * 100)}%`,
  };
};

// ------------------------------------------------- signature drills --

const furnace = (): Logic => {
  let heat = 0.2;
  let inside = 0;
  let total = 0;
  const embers: { x: number; y: number; v: number; life: number }[] = [];
  const band = (t: number) => 0.5 + 0.25 * Math.sin(t * 0.9) + 0.1 * Math.sin(t * 2.3 + 1);
  const HALF = 0.11;
  const cx = W / 2 + 60;
  const base = H - 60;
  return {
    update(c) {
      heat = Math.max(0, Math.min(1, heat + (c.down ? 0.85 : -0.65) * c.dt));
      total += c.dt;
      if (Math.abs(heat - band(c.t)) < HALF) inside += c.dt;
      if (Math.random() < heat * 0.9) embers.push({ x: cx + (Math.random() - 0.5) * 60 * heat, y: base - 20, v: 60 + Math.random() * 140 * heat, life: 1 });
      for (const e of embers) { e.y -= e.v * c.dt; e.life -= c.dt * 1.3; }
      while (embers.length && embers[0].life <= 0) embers.shift();
    },
    draw(c) {
      const g = c.g;
      // Gauge on the left: the gold band is where the heat should sit.
      const gx = 70; const gy = 40; const gh = H - 80;
      const b = band(c.t);
      const ok = Math.abs(heat - b) < HALF;
      g.fillStyle = '#2a2140'; g.fillRect(gx, gy, 34, gh);
      g.fillStyle = 'rgba(255,207,74,.35)'; g.fillRect(gx - 6, gy + gh * (1 - b - HALF), 46, gh * HALF * 2);
      g.strokeStyle = '#ffcf4a'; g.lineWidth = 2; g.strokeRect(gx - 6, gy + gh * (1 - b - HALF), 46, gh * HALF * 2);
      g.fillStyle = ok ? '#5be08b' : '#ff5d6c'; g.fillRect(gx - 10, gy + gh * (1 - heat) - 3, 54, 6);
      // The flame grows with heat.
      const fh = 40 + heat * 220;
      for (let i = 3; i >= 0; i--) {
        const k = i / 3;
        g.fillStyle = ['#fff6c8', '#ffcf4a', '#ff8a3d', c.color][i];
        const w = (30 + heat * 60) * (0.4 + k * 0.6);
        const hh = fh * (0.45 + k * 0.55) * (1 + Math.sin(c.t * 18 + i) * 0.05);
        g.beginPath();
        g.moveTo(cx - w, base);
        g.quadraticCurveTo(cx - w * 0.9, base - hh * 0.5, cx + Math.sin(c.t * 7 + i) * 8, base - hh);
        g.quadraticCurveTo(cx + w * 0.9, base - hh * 0.5, cx + w, base);
        g.closePath(); g.fill();
      }
      g.fillStyle = '#ffcf4a';
      for (const e of embers) { g.globalAlpha = Math.max(0, e.life); g.fillRect(e.x, e.y, 3, 3); }
      g.globalAlpha = 1;
      g.fillStyle = '#3a2d55'; g.fillRect(cx - 90, base, 180, 14);
      g.fillStyle = ok ? '#5be08b' : '#ff5d6c'; g.font = "26px 'Lilita One', sans-serif"; g.textAlign = 'center';
      g.fillText(ok ? 'In the zone!' : heat > b ? 'Too hot!' : 'Too cold!', cx, 44);
    },
    score: () => (total ? Math.min(1, (inside / total) * 1.15) : 0),
    label: () => `🔥 ${Math.round((total ? inside / total : 0) * 100)}%`,
  };
};

const current = (): Logic => {
  let y = H / 2;
  let inside = 0;
  let total = 0;
  const X = 170;
  const mid = (x: number, t: number) => H / 2 + Math.sin((x + t * 160) * 0.011) * 95 * Math.min(1, 0.5 + t / 10) + Math.sin((x + t * 160) * 0.023 + 2) * 30;
  const half = (t: number) => Math.max(24, 46 - t * 1.4);
  return {
    update(c) {
      const keyDir = (c.keys.has('ArrowDown') || c.keys.has('KeyS') ? 1 : 0) - (c.keys.has('ArrowUp') || c.keys.has('KeyW') ? 1 : 0);
      if (keyDir) { y += keyDir * 300 * c.dt; c.py = y; } else y += (c.py - y) * Math.min(1, c.dt * 10);
      y = Math.max(10, Math.min(H - 10, y));
      total += c.dt;
      if (Math.abs(y - mid(X, c.t)) < half(c.t)) inside += c.dt;
    },
    draw(c) {
      const g = c.g;
      const hw = half(c.t);
      g.fillStyle = 'rgba(64,140,255,.28)';
      g.beginPath();
      for (let x = 0; x <= W; x += 10) g.lineTo(x, mid(x, c.t) - hw);
      for (let x = W; x >= 0; x -= 10) g.lineTo(x, mid(x, c.t) + hw);
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(160,210,255,.7)'; g.lineWidth = 2;
      for (const sgn of [-1, 1]) {
        g.beginPath();
        for (let x = 0; x <= W; x += 10) g.lineTo(x, mid(x, c.t) + sgn * hw);
        g.stroke();
      }
      // Flow streaks sell the speed of the water.
      g.strokeStyle = 'rgba(255,255,255,.25)';
      for (let i = 0; i < 9; i++) {
        const x = W - ((c.t * 260 + i * 83) % (W + 60));
        const yy = mid(x, c.t) + ((i * 29) % (hw * 1.4)) - hw * 0.7;
        g.beginPath(); g.moveTo(x, yy); g.lineTo(x + 28, yy); g.stroke();
      }
      const ok = Math.abs(y - mid(X, c.t)) < hw;
      g.fillStyle = ok ? c.color : '#ff5d6c';
      g.shadowColor = c.color; g.shadowBlur = ok ? 20 : 0;
      g.beginPath(); g.arc(X, y, 15, 0, Math.PI * 2); g.fill();
      g.shadowBlur = 0;
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(X + 4, y - 4, 3, 0, Math.PI * 2); g.arc(X + 10, y - 4, 3, 0, Math.PI * 2); g.fill();
    },
    score: () => (total ? Math.min(1, (inside / total) * 1.1) : 0),
    label: () => `🌊 ${Math.round((total ? inside / total : 0) * 100)}%`,
  };
};

const stomp = (): Logic => {
  const LANE_KEYS = [['KeyA', 'ArrowLeft', 'KeyJ'], ['KeyS', 'ArrowDown', 'KeyK'], ['KeyD', 'ArrowRight', 'KeyL']];
  const LINE = H - 70;
  const laneX = (i: number) => W / 2 + (i - 1) * 150;
  const stones: { lane: number; y: number }[] = [];
  const fx: { lane: number; t: number; text: string; col: string }[] = [];
  const held = new Set<string>();
  let spawn = 0.6;
  let points = 0;
  let notes = 0;
  const hit = (lane: number, t: number) => {
    let best = -1;
    let bestD = 1e9;
    stones.forEach((s, i) => { const d = Math.abs(s.y - LINE); if (s.lane === lane && d < bestD) { best = i; bestD = d; } });
    if (best >= 0 && bestD < 46) {
      stones.splice(best, 1);
      const perfect = bestD < 16;
      points += perfect ? 1 : 0.6;
      fx.push({ lane, t, text: perfect ? 'CRUSH!' : 'Good', col: perfect ? '#ffcf4a' : '#5be08b' });
      if (perfect) ui.good(); else ui.coin();
    } else {
      points = Math.max(0, points - 0.25);
      fx.push({ lane, t, text: 'Whiff', col: '#ff5d6c' });
      ui.soft();
    }
  };
  return {
    update(c) {
      for (let lane = 0; lane < 3; lane++) {
        for (const k of LANE_KEYS[lane]) {
          if (c.keys.has(k) && !held.has(k)) { held.add(k); hit(lane, c.t); }
          if (!c.keys.has(k)) held.delete(k);
        }
      }
      spawn -= c.dt;
      if (spawn <= 0 && c.t < 13.5) {
        spawn = Math.max(0.32, 0.75 - c.t * 0.03);
        stones.push({ lane: Math.floor(Math.random() * 3), y: -30 });
        notes++;
      }
      const v = 230 + c.t * 9;
      for (const s of stones) s.y += v * c.dt;
      for (let i = stones.length - 1; i >= 0; i--) {
        if (stones[i].y > LINE + 50) { fx.push({ lane: stones[i].lane, t: c.t, text: 'Miss', col: '#ff5d6c' }); stones.splice(i, 1); }
      }
      while (fx.length && c.t - fx[0].t > 0.6) fx.shift();
    },
    tap(c) { hit(Math.max(0, Math.min(2, Math.round((c.px - W / 2) / 150) + 1)), c.t); },
    draw(c) {
      const g = c.g;
      g.font = "20px 'Lilita One', sans-serif"; g.textAlign = 'center';
      for (let i = 0; i < 3; i++) {
        g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(laneX(i) - 60, 0, 120, H);
        g.fillStyle = '#ffcf4a'; g.fillText('ASD'[i], laneX(i), H - 20);
      }
      g.strokeStyle = 'rgba(255,207,74,.85)'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(laneX(0) - 70, LINE); g.lineTo(laneX(2) + 70, LINE); g.stroke();
      for (const s of stones) {
        const x = laneX(s.lane);
        g.fillStyle = '#8a6a4a'; g.fillRect(x - 38, s.y - 22, 76, 44);
        g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(x - 30, s.y - 16, 30, 8);
        g.strokeStyle = c.color; g.lineWidth = 2; g.strokeRect(x - 38, s.y - 22, 76, 44);
      }
      g.font = "26px 'Lilita One', sans-serif";
      for (const f of fx) {
        const k = (c.t - f.t) / 0.6;
        g.globalAlpha = Math.max(0, 1 - k);
        g.fillStyle = f.col; g.fillText(f.text, laneX(f.lane), LINE - 40 - k * 40);
      }
      g.globalAlpha = 1;
    },
    score: () => Math.min(1, points / Math.max(1, notes)),
    label: () => `⛰️ ${Math.round(points)}`,
  };
};

const rings = (): Logic => {
  let y = H / 2;
  let vy = 0;
  let passed = 0;
  let total = 0;
  let spawn = 0.4;
  const X = 150;
  const hoops: { x: number; y: number; gap: number; done: boolean }[] = [];
  const trail: { x: number; y: number }[] = [];
  return {
    update(c) {
      vy += (c.down || c.keys.has('ArrowUp') || c.keys.has('KeyW') ? -900 : 620) * c.dt;
      vy = Math.max(-320, Math.min(360, vy));
      y += vy * c.dt;
      if (y < 14) { y = 14; vy = 0; }
      if (y > H - 14) { y = H - 14; vy = 0; }
      spawn -= c.dt;
      if (spawn <= 0 && c.t < 14) {
        spawn = Math.max(0.85, 1.4 - c.t * 0.03);
        const last = hoops.length ? hoops[hoops.length - 1].y : H / 2;
        hoops.push({ x: W + 40, y: Math.max(70, Math.min(H - 70, last + (Math.random() - 0.5) * 220)), gap: Math.max(52, 78 - c.t * 1.6), done: false });
      }
      const v = 240 + c.t * 6;
      for (const r of hoops) {
        r.x -= v * c.dt;
        if (!r.done && r.x < X) {
          r.done = true;
          total++;
          if (Math.abs(y - r.y) < r.gap) { passed++; ui.good(); } else ui.soft();
        }
      }
      while (hoops.length && hoops[0].x < -60) hoops.shift();
      for (const p of trail) p.x -= v * c.dt;
      trail.push({ x: X, y });
      if (trail.length > 24) trail.shift();
    },
    draw(c) {
      const g = c.g;
      g.fillStyle = 'rgba(255,255,255,.06)';
      for (let i = 0; i < 6; i++) {
        const x = W - ((c.t * 60 + i * 130) % (W + 120));
        g.beginPath(); g.ellipse(x, 60 + ((i * 53) % 250), 60, 16, 0, 0, Math.PI * 2); g.fill();
      }
      for (const r of hoops) {
        g.strokeStyle = r.done ? (Math.abs(r.y - y) < r.gap ? '#5be08b' : 'rgba(255,93,108,.6)') : '#ffcf4a';
        g.lineWidth = 7;
        g.beginPath(); g.ellipse(r.x, r.y, 14, r.gap, 0, 0, Math.PI * 2); g.stroke();
      }
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 3;
      g.beginPath(); trail.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
      g.save(); g.translate(X, y); g.rotate(Math.max(-0.5, Math.min(0.5, vy / 600)));
      g.fillStyle = c.color;
      g.beginPath(); g.moveTo(22, 0); g.lineTo(-18, -14); g.lineTo(-10, 0); g.lineTo(-18, 14); g.closePath(); g.fill();
      g.restore();
    },
    score: () => (total ? Math.min(1, (passed / total) * 1.05) : 0),
    label: () => `🌀 ${passed}/${total}`,
  };
};

const GAMES: Record<Game, () => Logic> = { dodge, target, meditate, fire: furnace, water: current, earth: stomp, air: rings };
