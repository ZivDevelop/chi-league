/**
 * Flair drawn onto a portrait: one SVG layer over the head (see league/flair.ts
 * for who gets what). Motion is CSS on the groups (the .fl-* classes in
 * league.css), and stops under prefers-reduced-motion.
 */
import { ELEMENT_ITEMS, flairTier, TIER_INFO, type Flair } from '@/league/flair';
import type { Bender } from '@/league/types';
import { h } from './dom';

/** The head the flair sits on, in the portrait's 100×100 space. */
export interface HeadGeometry { top: number; rx: number; cy: number; eyeY: number }

const n = (v: number) => Math.round(v * 10) / 10;

/** An n-pointed star centred on (x, y). */
const star = (x: number, y: number, r: number, fill: string, points = 5, inner = 0.45): string => {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const rr = i % 2 ? r * inner : r;
    pts.push(`${n(x + Math.cos(a) * rr)},${n(y + Math.sin(a) * rr)}`);
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}"/>`;
};
const sparkle = (x: number, y: number, r: number, fill: string) => star(x, y, r, fill, 4, 0.28);

/** A group spinning around (x, y), flattened so it reads as an orbit round the head. */
const orbit = (x: number, y: number, flat: number, secs: number, phase: number, body: string, reverse = false) =>
  `<g transform="translate(${n(x)} ${n(y)}) scale(1 ${flat})"><g class="fl-spin${reverse ? ' rev' : ''}" style="animation-duration:${secs}s;animation-delay:-${n(phase * secs)}s">${body}</g></g>`;
const anim = (cls: string, body: string, secs = 2, phase = 0) =>
  `<g class="${cls}" style="animation-duration:${secs}s;animation-delay:-${n(phase * secs)}s">${body}</g>`;
/** Items spread evenly round a circle of radius r. */
const ring = (count: number, r: number, draw: (x: number, y: number, i: number) => string) =>
  Array.from({ length: count }, (_, i) => { const a = (i / count) * Math.PI * 2; return draw(Math.cos(a) * r, Math.sin(a) * r, i); }).join('');

const BAD: Record<string, (f: Flair, g: HeadGeometry) => string> = {
  flies: (f, g) => {
    const count = 2 + f.variant % 2 + f.level;
    const fly = (x: number, y: number) => `<g transform="translate(${n(x)} ${n(y)})"><ellipse cx="-1.4" cy="-1.4" rx="1.6" ry="1" fill="#fff" opacity=".85"/><ellipse cx="1.4" cy="-1.4" rx="1.6" ry="1" fill="#fff" opacity=".85"/><circle r="1.5" fill="#1b1512"/></g>`;
    const r = g.rx + 5;
    return orbit(50, g.top + 6, 0.38, 2.4 + f.variant * 0.4, f.phase, anim('fl-buzz', ring(count, r, fly), 0.3))
      + (f.level === 2 ? orbit(50, g.top - 2, 0.3, 3.4, f.phase + 0.5, anim('fl-buzz', ring(2, r - 6, fly), 0.25), true) : '');
  },
  cloud: (f, g) => {
    const c = f.level === 2 ? '#6c757d' : '#adb5bd';
    const y = g.top - 9;
    const drops = [-6, 0, 6].map((dx, i) => anim('fl-drip', `<path d="M${50 + dx} ${y + 6} q-1.4 2.6 0 3.6 q1.4 -1 0 -3.6z" fill="#7cc8ff"/>`, 1.1, f.phase + i * 0.33)).join('');
    const bolt = f.level === 2 && f.variant % 2 ? anim('fl-blink', `<path d="M51 ${y + 4} l-3 5 h3 l-2 5 5 -7 h-3 l2 -3z" fill="#ffd43b"/>`, 2.2) : '';
    return `${drops}${bolt}${anim('fl-bob', `<g fill="${c}"><circle cx="44" cy="${y}" r="5"/><circle cx="51" cy="${y - 3}" r="6.5"/><circle cx="57" cy="${y + 0.5}" r="4.5"/><rect x="40" y="${y}" width="21" height="5" rx="2.5"/></g>`, 3, f.phase)}`;
  },
  dizzy: (f, g) => orbit(50, g.top + 2, 0.35, 1.6 + f.variant * 0.3, f.phase,
    ring(3 + f.level, g.rx - 2, (x, y, i) => (i % 2 && f.variant > 1 ? `<circle cx="${n(x)}" cy="${n(y)}" r="1.8" fill="${f.tint}"/>` : star(x, y, 3, '#ffd43b')))),
  dunce: (f, g) => {
    const h = 20 + f.level * 3;
    return `<g transform="rotate(${f.variant % 2 ? 10 : -10} 50 ${g.top + 2})"><path d="M41 ${g.top + 3} L50 ${g.top - h} L59 ${g.top + 3}z" fill="#f8f9fa" stroke="#ced4da" stroke-width=".8"/><path d="M42.6 ${g.top - 1} L57.4 ${g.top - 1} L56.3 ${g.top - 4} L43.7 ${g.top - 4}z" fill="${f.tint}"/><text x="50" y="${g.top - 7}" text-anchor="middle" font-family="Inter, sans-serif" font-weight="800" font-size="7" fill="#495057">D</text></g>`;
  },
  bandage: (f, g) => {
    const x = 50 + (f.variant % 2 ? 7 : -7);
    const y = g.top + 6;
    const strip = (rot: number) => `<rect x="${x - 8}" y="${y - 2.2}" width="16" height="4.4" rx="1.6" fill="#f4e3c8" stroke="#d9c3a0" stroke-width=".5" transform="rotate(${rot} ${x} ${y})"/>`;
    return strip(30) + strip(-30) + (f.level === 2 ? `<circle cx="${x + 1}" cy="${y}" r="1" fill="#e03131" opacity=".7"/>` : '') + (f.variant > 1 ? `<path d="M${x - 1} ${y - 1} h2" stroke="#d9c3a0" stroke-width=".5"/>` : '');
  },
  pot: (f, g) => {
    const metal = ['#adb5bd', '#c0703d', '#495057', f.tint][f.variant];
    const y = g.top - 3;
    return `<g transform="rotate(${f.level === 2 ? -8 : 4} 50 ${y})"><path d="M${50 - g.rx + 1} ${y + 7} h${2 * g.rx - 2} l-2 -11 h-${2 * g.rx - 6}z" fill="${metal}" stroke="#343a40" stroke-width=".6"/><rect x="${50 - g.rx - 1}" y="${y + 6}" width="${2 * g.rx + 2}" height="2.6" rx="1.2" fill="${metal}" stroke="#343a40" stroke-width=".5"/><path d="M${50 + g.rx - 3} ${y - 1} h8 v2.4 h-8" fill="#343a40"/><rect x="46" y="${y - 6.5}" width="8" height="2.6" rx="1.2" fill="#343a40"/></g>`;
  },
  nest: (f, g) => {
    const y = g.top - 1;
    const twigs = Array.from({ length: 7 }, (_, i) => `<path d="M${38 + i * 3.6} ${y + 2 + (i % 2)} q${3 - (i % 3) * 2} -4 ${7 - (i % 2) * 2} 0" stroke="#7a4f2a" stroke-width="1.1" fill="none"/>`).join('');
    const eggs = f.level === 2
      ? anim('fl-bob', `<circle cx="50" cy="${y - 4}" r="3.6" fill="#ffd43b"/><path d="M53 ${y - 4.5} l3 1 -3 1z" fill="#f08c00"/><circle cx="51.2" cy="${y - 5.2}" r=".7" fill="#1b1512"/>`, 0.8, f.phase)
      : `<ellipse cx="48" cy="${y - 2}" rx="2.6" ry="3.2" fill="${f.tint}"/>${f.variant > 1 ? `<ellipse cx="53" cy="${y - 1.6}" rx="2.4" ry="3" fill="#f8f9fa"/>` : ''}`;
    return `${eggs}<ellipse cx="50" cy="${y + 2}" rx="13" ry="4.6" fill="#a9733f"/>${twigs}`;
  },
  stink: (f, g) => {
    const c = ['#94d82d', '#a9e34b', '#c0eb75', f.tint][f.variant];
    const line = (x: number, i: number) => anim('fl-rise', `<path d="M${x} ${g.top + 4} q-3 -4 0 -8 q3 -4 0 -8" stroke="${c}" stroke-width="1.8" fill="none" stroke-linecap="round" opacity=".85"/>`, 1.8, f.phase + i * 0.3);
    const xs = f.level === 2 ? [36, 44, 56, 64] : [40, 60];
    return xs.map(line).join('') + (f.level === 2 ? `<circle cx="70" cy="${g.top - 2}" r="1.3" fill="#1b1512"/>` : '');
  },
  question: (f, g) => orbit(50, g.top - 2, 0.42, 3 + f.variant * 0.4, f.phase,
    ring(2 + f.level, g.rx - 1, (x, y, i) => `<text x="${n(x)}" y="${n(y + 3)}" text-anchor="middle" font-family="Inter, sans-serif" font-weight="800" font-size="${8 + (i % 2) * 2}" fill="${i % 2 ? f.tint : '#fff'}" stroke="#343a40" stroke-width=".5">?</text>`)),
  sock: (f, g) => {
    const y = g.top;
    const stripes = f.variant % 2 ? `<path d="M41 ${y - 3} h13 M41.5 ${y - 7} h12.5" stroke="#fff" stroke-width="1.6"/>` : '';
    const hole = f.level === 2 ? `<circle cx="47" cy="${y - 9}" r="1.4" fill="#343a40"/>` : '';
    return `<path d="M40 ${y + 3} v-12 q0 -4 5 -4 h4 q5 0 5 4 v6 q7 0 10 5 q2 4 -2 5 h-22z" fill="${f.tint}" stroke="#495057" stroke-width=".6" transform="rotate(-6 50 ${y})"/>${stripes}${hole}`;
  },
  sprout: (f, g) => {
    const y = g.top + 1;
    const leaf = f.level === 2 ? '#a68a4a' : '#82c91e';
    return anim('fl-sway', `<path d="M50 ${y} q-1 -9 4 -12 q4 -2 5 2" stroke="#5c940d" stroke-width="1.4" fill="none"/><path d="M59 ${y - 10} q4 2 3 8 q-5 -2 -3 -8z" fill="${leaf}"/>${f.variant > 1 ? `<path d="M51 ${y - 5} q-5 -2 -7 2 q4 2 7 -2z" fill="${leaf}"/>` : ''}`, 3.2, f.phase);
  },
  propeller: (f, g) => {
    const y = g.top + 1;
    const cap = ['#e03131', '#1971c2', '#2f9e44', f.tint][f.variant];
    return `<path d="M${50 - g.rx + 2} ${y + 4} q0 -11 ${g.rx - 2} -11 q${g.rx - 2} 0 ${g.rx - 2} 11z" fill="${cap}"/><path d="M50 ${y - 7} v${4 + 7} M${50 - g.rx + 6} ${y - 2} q${g.rx - 6} 4 ${2 * g.rx - 12} 0" stroke="#ffd43b" stroke-width="1.2" fill="none"/><rect x="49.2" y="${y - 11}" width="1.6" height="4" fill="#495057"/>`
      + anim('fl-prop', `<path d="M50 ${y - 11} q-7 -2.6 -10 0 q3 2.6 10 0 q7 -2.6 10 0 q-3 2.6 -10 0z" fill="#ffd43b" stroke="#e67700" stroke-width=".5"/>`, f.level === 2 ? 0.25 : 0.6);
  },
  sweat: (f, g) => {
    const drop = (x: number, y: number, i: number) => anim('fl-drip', `<path d="M${x} ${y} q-1.6 3 0 4.2 q1.6 -1.2 0 -4.2z" fill="#7cc8ff" stroke="#fff" stroke-width=".4"/>`, 0.9 + (i % 2) * 0.3, f.phase + i * 0.27);
    const pts: [number, number][] = [[50 - g.rx - 2, g.top + 8], [50 + g.rx + 2, g.top + 8], [50 - g.rx + 3, g.top + 1], [50 + g.rx - 3, g.top + 1], [50, g.top - 3]];
    return pts.slice(0, 2 + f.variant % 2 + f.level).map(([x, y], i) => drop(x, y, i)).join('');
  },
  banana: (f, g) => {
    const y = g.top;
    return `<g transform="rotate(${f.variant % 2 ? 12 : -12} 50 ${y})"><path d="M44 ${y + 2} q-6 2 -8 9 q4 -2 6 -6z M56 ${y + 2} q6 2 8 9 q-4 -2 -6 -6z M48 ${y + 2} q-1 6 -3 10 q4 -3 5 -9z" fill="#ffe066" stroke="#c9a227" stroke-width=".5"/><ellipse cx="50" cy="${y}" rx="8" ry="3.4" fill="#ffd43b" stroke="#c9a227" stroke-width=".6"/><path d="M50 ${y - 3} q1 -4 3 -5" stroke="#5c3a1f" stroke-width="1.4" fill="none"/></g>`
      + (f.level === 2 ? `<circle cx="47" cy="${y}" r=".8" fill="#5c3a1f"/><circle cx="53" cy="${y + 1}" r=".7" fill="#5c3a1f"/>` : '');
  },
  battery: (f, g) => {
    const y = g.top - 12;
    const bar = f.level === 2 ? 2.4 : 5;
    return anim('fl-bob', `<rect x="41" y="${y}" width="16" height="8" rx="1.6" fill="#212529" stroke="#f8f9fa" stroke-width="1"/><rect x="57.5" y="${y + 2.4}" width="2" height="3.2" rx=".6" fill="#f8f9fa"/>${anim('fl-blink', `<rect x="42.8" y="${y + 1.8}" width="${bar}" height="4.4" rx=".6" fill="${f.level === 2 ? '#fa5252' : '#fd7e14'}"/>`, 1.2)}${f.variant > 1 ? `<path d="M${61} ${y + 1} l2 -2 M${62} ${y + 4} h2.4" stroke="#f8f9fa" stroke-width=".8"/>` : ''}`, 2.6, f.phase);
  },
  snail: (f, g) => {
    const y = g.top - 1;
    const x = 50 + (f.variant % 2 ? 4 : -4);
    const shell = f.tint;
    return anim('fl-crawl', `<path d="M${x - 10} ${y + 2} q10 2 18 0 q3 -1 3 -4 l1 -4 M${x + 9} ${y - 2} l3 -5" stroke="#c5a880" stroke-width="2.2" fill="none" stroke-linecap="round"/><circle cx="${x + 10}" cy="${y - 6.4}" r=".9" fill="#1b1512"/><circle cx="${x + 12.2}" cy="${y - 7.4}" r=".9" fill="#1b1512"/><circle cx="${x - 2}" cy="${y - 3}" r="${f.level === 2 ? 6.6 : 5.4}" fill="${shell}" stroke="#5c3a1f" stroke-width=".8"/><path d="M${x - 2} ${y - 3} m-3 0 a3 3 0 1 1 3 3 a1.6 1.6 0 1 1 1 -2" stroke="#5c3a1f" stroke-width=".8" fill="none"/>`, 4, f.phase);
  },
};

const GOOD: Record<string, (f: Flair, g: HeadGeometry) => string> = {
  crown: (f, g) => {
    const metal = ['#ffd43b', '#dee2e6', '#63e6be', '#ffd43b'][f.variant];
    const edge = ['#c99a1e', '#868e96', '#0ca678', '#c99a1e'][f.variant];
    const tall = f.level === 2 ? 4 : 0;
    const y = g.top + 2;
    const w = 13;
    const spikes = f.level === 2 ? 5 : 3;
    let d = `M${50 - w} ${y}`;
    for (let i = 0; i <= spikes * 2; i++) {
      const x = 50 - w + (i * 2 * w) / (spikes * 2);
      d += ` L${n(x)} ${i % 2 ? y - 10 - tall : y - 4}`;
    }
    d += ` L${50 + w} ${y}z`;
    const gems = Array.from({ length: spikes }, (_, i) => `<circle cx="${n(50 - w + ((2 * i + 1) * 2 * w) / (spikes * 2))}" cy="${y - 10 - tall}" r="1.4" fill="${f.tint}"/>`).join('');
    return anim('fl-bob', `<path d="${d}" fill="${metal}" stroke="${edge}" stroke-width=".8" stroke-linejoin="round"/><rect x="${50 - w}" y="${y - 3}" width="${2 * w}" height="3.4" fill="${edge}" opacity=".55"/>${gems}<circle cx="50" cy="${y - 1.3}" r="1.6" fill="${f.tint}"/>`, 3, f.phase)
      + (f.level === 2 ? anim('fl-twinkle', sparkle(50 + w + 2, y - 12, 2.6, '#fff'), 1.6, f.phase) : '');
  },
  halo: (f, g) => {
    const c = ['#fff3bf', '#ffe066', '#e7f5ff', f.tint][f.variant];
    const y = g.top - 7;
    return anim('fl-bob', `<ellipse cx="50" cy="${y}" rx="${g.rx - 3}" ry="3.6" fill="none" stroke="${c}" stroke-width="5" opacity=".3"/><ellipse cx="50" cy="${y}" rx="${g.rx - 3}" ry="3.6" fill="none" stroke="${c}" stroke-width="2.2"/>${f.level === 2 ? `<ellipse cx="50" cy="${y - 4}" rx="${g.rx - 8}" ry="2.4" fill="none" stroke="${c}" stroke-width="1.4" opacity=".8"/>` : ''}`, 2.6, f.phase);
  },
  laurel: (f, g) => {
    const c = f.level === 2 ? '#ffd43b' : ['#69db7c', '#40c057', '#8ce99a', '#94d82d'][f.variant];
    const leaf = (x: number, y: number, rot: number) => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="3.4" ry="1.6" fill="${c}" transform="rotate(${n(rot)} ${n(x)} ${n(y)})"/>`;
    const side = (s: number) => Array.from({ length: 5 }, (_, i) => {
      const a = Math.PI + s * (0.25 + i * 0.22);
      return leaf(50 + Math.cos(a) * s * -(g.rx + 1), g.cy - 4 + Math.sin(a) * (g.cy - g.top), s * (60 - i * 25));
    }).join('');
    return side(1) + side(-1) + (f.variant > 1 ? `<circle cx="50" cy="${g.top + 1}" r="1.8" fill="${f.tint}"/>` : '');
  },
  flamecrown: (f, g) => {
    const c = f.element;
    const y = g.top + 2;
    const count = f.level === 2 ? 5 : 3;
    return Array.from({ length: count }, (_, i) => {
      const x = 50 + (i - (count - 1) / 2) * (22 / count);
      const h = 9 + (i === (count - 1) / 2 ? 4 : 0) + f.level * 2;
      return anim('fl-flicker', `<path d="M${n(x - 3.6)} ${y} q-1 -${h / 2} ${3.6} -${h} q4.6 ${h / 2} 3.6 ${h}z" fill="${c}" opacity=".9"/><path d="M${n(x - 1.6)} ${y} q0 -${h / 3} 1.6 -${h / 1.8} q2 ${h / 3} 1.6 ${h / 1.8}z" fill="#fff" opacity=".7"/>`, 0.5 + i * 0.07, f.phase + i * 0.2);
    }).join('');
  },
  sparkles: (f, g) => anim('fl-slow', ring(4 + f.level + f.variant % 2, g.rx + 6, (x, y, i) =>
    anim('fl-twinkle', sparkle(50 + x, g.cy - 6 + y * 0.8, 2.2 + (i % 2) * 1.4, i % 3 ? '#fff8b0' : f.tint), 1.4 + (i % 3) * 0.3, f.phase + i * 0.17)), 20, f.phase),
  orbs: (f, g) => orbit(50, g.top - 3, 1, 2.8 + f.variant * 0.5, f.phase,
    ring(1 + f.level + (f.variant > 1 ? 1 : 0), 8, (x, y) => `<circle cx="${n(x)}" cy="${n(y)}" r="6.5" fill="#fff" opacity=".35"/><circle cx="${n(x)}" cy="${n(y)}" r="4" fill="${f.element}" stroke="#fff" stroke-width="1"/><circle cx="${n(x - 1.2)}" cy="${n(y - 1.2)}" r="1.3" fill="#fff"/>`)),
  circlet: (f, g) => {
    const y = g.eyeY - 9;
    const metal = f.variant % 2 ? '#dee2e6' : '#ffd43b';
    return `<path d="M${50 - g.rx + 1} ${y + 1} q${g.rx - 1} -5 ${2 * g.rx - 2} 0" stroke="${metal}" stroke-width="1.8" fill="none"/>` + anim('fl-twinkle', star(50, y - 2.6, f.level === 2 ? 5 : 3.6, metal) + `<circle cx="50" cy="${y - 2.4}" r="1.2" fill="${f.tint}"/>`, 2.4, f.phase);
  },
  feather: (f, g) => {
    const x = 50 + (f.variant % 2 ? -g.rx + 2 : g.rx - 2);
    const s = f.variant % 2 ? -1 : 1;
    const y = g.top + 6;
    const c1 = ['#ff922b', '#f03e3e', '#fcc419', f.tint][f.variant];
    return anim('fl-sway', `<path d="M${x} ${y} q${s * 4} -10 ${s * 12} -${18 + f.level * 3} q${s * -2} 12 ${s * -10} ${18 + f.level * 3}z" fill="${c1}"/><path d="M${x} ${y} q${s * 4} -10 ${s * 12} -${18 + f.level * 3}" stroke="#fff3bf" stroke-width=".7" fill="none"/><path d="M${x + s * 4} ${y - 6} q${s * 4} -6 ${s * 6} -12" stroke="#ffe066" stroke-width="2.4" fill="none" opacity=".7"/>`, 3.4, f.phase);
  },
  headband: (f, g) => {
    const y = g.eyeY - 11;
    return `<rect x="${50 - g.rx}" y="${y}" width="${2 * g.rx}" height="4.4" rx="2" fill="${f.tint}"/>` + star(50, y + 2.2, f.level === 2 ? 3.6 : 2.6, '#ffd43b')
      + anim('fl-sway', `<path d="M${50 + g.rx - 1} ${y + 2} q7 ${2 + f.variant} 11 ${8 + f.variant} M${50 + g.rx - 1} ${y + 2} q5 4 6 11" stroke="${f.tint}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`, 1.4, f.phase);
  },
  tiara: (f, g) => {
    const y = g.top + 3;
    const metal = f.variant % 2 ? '#e9ecef' : '#ffd43b';
    return `<path d="M${50 - 12} ${y} q12 -${10 + f.level * 2} 24 0" stroke="${metal}" stroke-width="1.8" fill="none"/><path d="M44 ${y - 4} l1 -3 1 3 M54 ${y - 4} l1 -3 1 3" stroke="${metal}" stroke-width="1.2" fill="none"/>`
      + anim('fl-twinkle', `<path d="M50 ${y - 13 - f.level * 2} l3 4 -3 4 -3 -4z" fill="${f.tint}" stroke="${metal}" stroke-width=".8"/>`, 2, f.phase)
      + (f.level === 2 ? `<circle cx="42.5" cy="${y - 4}" r="1.2" fill="${f.tint}"/><circle cx="57.5" cy="${y - 4}" r="1.2" fill="${f.tint}"/>` : '');
  },
  dragon: (f, g) => {
    const c = f.tint;
    const body = `<path d="M0 0 q-6 -4 -12 0 q-6 4 -12 0" stroke="${c}" stroke-width="2.8" fill="none" stroke-linecap="round"/><circle cx="1" cy="0" r="2.6" fill="${c}"/><path d="M2 -2 l2.6 -2 M2 2 l2.6 2" stroke="${c}" stroke-width=".8"/><circle cx="1.6" cy="-.8" r=".6" fill="#fff"/><path d="M-12 -1 l-2 -4 3 2z" fill="${c}"/>`;
    return orbit(50, g.top + 4, 0.38, 4 - f.variant * 0.4, f.phase, `<g transform="translate(${g.rx + 6} 0) rotate(90)">${body}</g>` + (f.level === 2 ? `<g transform="translate(${-g.rx - 6} 0) rotate(-90)">${body}</g>` : ''));
  },
  aura: (f, g) => anim('fl-pulse', `<circle cx="50" cy="${g.cy}" r="${g.rx + 8}" fill="none" stroke="${f.element}" stroke-width="${3 + f.level}" opacity=".35"/><circle cx="50" cy="${g.cy}" r="${g.rx + 8}" fill="none" stroke="#fff" stroke-width=".8" opacity=".6"/>${f.variant > 1 ? `<circle cx="50" cy="${g.cy}" r="${g.rx + 13}" fill="none" stroke="${f.element}" stroke-width="1.2" opacity=".3"/>` : ''}`, 2.4, f.phase),
  mane: (f, g) => {
    const c = ['#fff3bf', '#ffd43b', '#ffa94d', f.tint][f.variant];
    const count = 7 + f.level * 2;
    const rays = Array.from({ length: count }, (_, i) => {
      const a = Math.PI + (Math.PI * (i + 0.5)) / count;
      const r0 = g.rx + 3; const r1 = g.rx + 9 + (i % 2) * 4;
      return `<path d="M${n(50 + Math.cos(a) * r0)} ${n(g.cy - 4 + Math.sin(a) * r0)} L${n(50 + Math.cos(a) * r1)} ${n(g.cy - 4 + Math.sin(a) * r1)}" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>`;
    }).join('');
    return anim('fl-pulse', rays, 2.2, f.phase);
  },
  sparks: (f, g) => {
    const bolt = (x: number, s: number, i: number) => anim('fl-blink', `<path d="M${x} ${g.top + 2} l${s * 3} -5 h${-s * 2.4} l${s * 3} -6" stroke="${f.element}" stroke-width="1.6" fill="none" stroke-linejoin="round"/><path d="M${x} ${g.top + 2} l${s * 3} -5 h${-s * 2.4} l${s * 3} -6" stroke="#fff" stroke-width=".6" fill="none"/>`, 0.7 + i * 0.13, f.phase + i * 0.3);
    const xs: [number, number][] = [[50 - g.rx + 1, -1], [50 + g.rx - 1, 1], [44, -1], [56, 1]];
    return xs.slice(0, 2 + f.level + (f.variant > 2 ? 0 : 0)).map(([x, s], i) => bolt(x, s, i)).join('');
  },
  crescent: (f, g) => {
    const y = g.eyeY - 13;
    const metal = f.variant % 2 ? '#e7f5ff' : '#ffe066';
    const r = f.level === 2 ? 5.6 : 4.4;
    return `<path d="M${50 - g.rx + 2} ${y + 3} q${g.rx - 2} -4 ${2 * g.rx - 4} 0" stroke="${metal}" stroke-width="1.4" fill="none"/>`
      + anim('fl-bob', `<path d="M50 ${y - r * 2} a${r} ${r} 0 1 0 0 ${r * 2} a${r * 0.75} ${r * 0.75} 0 1 1 0 -${r * 2}z" fill="${metal}" transform="rotate(-30 50 ${y - r})"/><circle cx="${50 + r * 0.6}" cy="${y - r}" r="1" fill="${f.tint}"/>`, 3, f.phase);
  },
  trophy: (f, g) => {
    const y = g.top - 13;
    const metal = ['#ffd43b', '#dee2e6', '#e8a35e', '#ffd43b'][f.variant];
    return anim('fl-bob', `<path d="M44 ${y} h12 v3 q0 6 -6 7 q-6 -1 -6 -7z" fill="${metal}" stroke="#c99a1e" stroke-width=".5"/><path d="M44 ${y + 1.4} q-3 0 -3 2.4 q0 2.6 3.6 2.6 M56 ${y + 1.4} q3 0 3 2.4 q0 2.6 -3.6 2.6" stroke="${metal}" stroke-width="1.2" fill="none"/><rect x="48.8" y="${y + 9.6}" width="2.4" height="2.4" fill="${metal}"/><rect x="46" y="${y + 11.8}" width="8" height="2" rx=".6" fill="#8d5a3b"/>${f.level === 2 ? star(50, y + 3.4, 2.2, f.tint) : ''}`, 2.4, f.phase)
      + (f.level === 2 ? anim('fl-twinkle', sparkle(58, y - 1, 2.4, '#fff'), 1.5, f.phase) : '');
  },
};

/** The flair layer for a portrait, or '' for a mid-table bender. */
export const flairSvg = (f: Flair | null, g: HeadGeometry): string => {
  if (!f) return '';
  const draw = (f.tier === 'star' || f.tier === 'legend' ? GOOD : BAD)[f.item];
  return draw ? `<g class="flair flair-${f.tier}${ELEMENT_ITEMS.has(f.item) ? ' el' : ''}">${draw(f, g)}</g>` : '';
};

/** "👑 Legend" chip for cards and lists, or null for a mid-table bender. */
export const flairBadge = (b: Bender): HTMLElement | null => {
  const t = flairTier(b);
  return t ? h(`span.flair-badge.${t}`, { title: TIER_INFO[t].text }, `${TIER_INFO[t].icon} ${TIER_INFO[t].name}`) : null;
};

/** One line for the bender sheet explaining what the look over their head means. */
export const flairLine = (b: Bender): HTMLElement | null => {
  const t = flairTier(b);
  return t ? h('p.muted', { style: 'margin:2px 0 10px' }, flairBadge(b), ' ', TIER_INFO[t].text) : null;
};
