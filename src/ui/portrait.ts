/**
 * Procedural bender portraits as inline SVG: a shoulders-up bust in the team's
 * colours, over an element-tinted backdrop. Face features come from the look's
 * seed, so every bender keeps the same face for their whole career.
 */
import type { ElementId } from '@/data/elements';
import type { Bender, TeamColors } from '@/league/types';
import { MASCOTS, PLAYER_NAMES } from '@/league/generate';
import { MASCOT_ART } from './icons';
import { flairOf } from '@/league/flair';
import { flairSvg } from './flair-art';

export const ELEMENT_COLOR: Record<ElementId, string> = { fire: '#ff6a3d', water: '#3fb6ff', earth: '#8fd35a', air: '#ffc94a' };
export const ELEMENT_ICON: Record<ElementId, string> = { fire: '🔥', water: '💧', earth: '⛰️', air: '🌪️' };
export const ELEMENT_NAME: Record<ElementId, string> = { fire: 'Fire', water: 'Water', earth: 'Earth', air: 'Air' };

/** Element glyphs as small SVG paths, for badges where an emoji would be too loud. */
export const elementGlyph = (e: ElementId, size = 16): string => {
  const c = ELEMENT_COLOR[e];
  const paths: Record<ElementId, string> = {
    fire: '<path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-6 1-9z"/>',
    water: '<path d="M12 2c3 5 7 9 7 13a7 7 0 0 1-14 0c0-4 4-8 7-13z"/>',
    earth: '<path d="M3 20 9 6l4 6 3-4 5 12z"/>',
    air: '<path d="M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h7" fill="none" stroke-width="2.4" stroke-linecap="round" stroke="currentColor"/>',
  };
  return `<svg class="glyph" viewBox="0 0 24 24" width="${size}" height="${size}" style="color:${c};fill:${c}" aria-hidden="true">${paths[e]}</svg>`;
};

const shade = (hex: string, amt: number): string => {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v + 255 * amt)));
  const r = ch(n >> 16), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
};

let uid = 0;

/** A tiny seeded generator, so a bender's extra features never change between renders. */
const featureRng = (seed: number): ((n: number) => number) => {
  let s = seed >>> 0 || 1;
  return (n) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) % n);
  };
};

const INK = '#1b1210';
/** Where the top of the hair is, for hairstyles that stand up above the head (buns, mohawk, afro). */
const FLAIR_TOP: Partial<Record<number, number>> = { 1: 17, 5: 13, 6: 18, 7: 10, 11: 17 };
const LIP = '#3a1d14';

/**
 * A bender's face. Hair, skin and the base face come from their look; head
 * shape, eyes, nose, mouth, facial hair and accessories are rolled from their
 * id, and quirks show up as props (the cabbage leaf, the snack crumbs, the
 * nervous sweat drop), so you can read a bender's personality off their card.
 */
export const portrait = (b: Bender, colors: TeamColors, opts: { size?: number; mood?: 'happy' | 'sad' | 'neutral'; flair?: boolean } = {}): string => {
  const size = opts.size ?? 96;
  const { skin, hair, face, style } = b.look;
  const el = ELEMENT_COLOR[b.element];
  const id = `p${uid++}`;
  const r = featureRng(nameHash(`${b.id}:${face}`));
  const q = (k: Bender['quirks'][number]) => b.quirks.includes(k);
  const mood = opts.mood ?? (b.morale > 65 ? 'happy' : b.morale < 30 ? 'sad' : 'neutral');
  const dark = shade(skin, -0.2);

  // Head shape.
  const [rx, ry] = [[20, 22], [17.5, 24], [22.5, 20], [21, 23.5], [19, 21]][r(5)];
  const headCx = 50; const headCy = 48;
  const head = r(4) === 0
    // Pear: wide jaw, narrow crown.
    ? `<path d="M${50 - rx + 3} 34 Q50 ${headCy - ry - 4} ${50 + rx - 3} 34 Q${50 + rx + 3} ${headCy + ry - 4} 50 ${headCy + ry} Q${50 - rx - 3} ${headCy + ry - 4} ${50 - rx + 3} 34Z" fill="${skin}"/>`
    : `<ellipse cx="${headCx}" cy="${headCy}" rx="${rx}" ry="${ry}" fill="${skin}"/>`;
  const bigEars = r(5) === 0;
  const ear = (x: number) => `<ellipse cx="${x}" cy="50" rx="${bigEars ? 6 : 3.5}" ry="${bigEars ? 8 : 5}" fill="${shade(skin, -0.06)}"/>${bigEars ? `<ellipse cx="${x}" cy="50" rx="2.6" ry="4.5" fill="${shade(skin, -0.16)}"/>` : ''}`;
  const ears = ear(50 - rx - (bigEars ? 2.5 : 0.5)) + ear(50 + rx + (bigEars ? 2.5 : 0.5));

  // Eyes.
  const eyeY = 47 + (face % 3);
  const eyeGap = 8 + r(5);
  const zen = q('zen') && r(2) === 0;
  const eyeKind = zen ? 2 : r(10);
  const eye = (x: number, side: number): string => {
    const white = (w: number, h: number) => `<ellipse cx="${x}" cy="${eyeY}" rx="${w}" ry="${h}" fill="#fff"/>`;
    switch (eyeKind) {
      case 0: return `<circle cx="${x}" cy="${eyeY}" r="2.6" fill="${INK}"/>`;
      case 1: return `${white(3.4, 2.4)}<circle cx="${x}" cy="${eyeY}" r="1.8" fill="${INK}"/>`;
      case 2: return `<path d="M${x - 3.5} ${eyeY} q3.5 -3 7 0" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
      case 3: return `<ellipse cx="${x}" cy="${eyeY}" rx="2.2" ry="3" fill="${INK}"/><circle cx="${x + 0.8}" cy="${eyeY - 1}" r="0.8" fill="#fff"/>`;
      case 4: { // Googly: mismatched and looking two ways at once.
        const big = side < 0 ? 4.6 : 3.2;
        return `<circle cx="${x}" cy="${eyeY}" r="${big}" fill="#fff" stroke="${INK}" stroke-width=".8"/><circle cx="${x + side * 1.4}" cy="${eyeY + (side < 0 ? 1.6 : -1)}" r="${big * 0.45}" fill="${INK}"/>`;
      }
      case 5: // Sleepy: heavy lids.
        return `${white(3.6, 2.6)}<circle cx="${x}" cy="${eyeY + 0.8}" r="1.7" fill="${INK}"/><path d="M${x - 4} ${eyeY - 0.2} h8" stroke="${shade(skin, -0.25)}" stroke-width="2.6" stroke-linecap="round"/><path d="M${x - 3.8} ${eyeY - 2.4} q3.8 -1.6 7.6 0 v2.2 h-7.6z" fill="${shade(skin, -0.05)}"/>`;
      case 6: // Cross-eyed.
        return `${white(3.6, 3)}<circle cx="${x - side * 1.6}" cy="${eyeY}" r="1.6" fill="${INK}"/>`;
      case 7: // Startled.
        return `${white(4.4, 4.4)}<circle cx="${x}" cy="${eyeY}" r="1.1" fill="${INK}"/>`;
      case 8: // A wink.
        return side > 0
          ? `<path d="M${x - 3.5} ${eyeY} q3.5 2.6 7 0" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`
          : `${white(3.4, 2.8)}<circle cx="${x}" cy="${eyeY}" r="1.9" fill="${INK}"/>`;
      default: // Narrowed and suspicious.
        return `<path d="M${x - 3.8} ${eyeY} h7.6" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/><circle cx="${x + side * 1}" cy="${eyeY + 0.4}" r="1" fill="${INK}"/>`;
    }
  };

  // Brows.
  const browKind = q('hothead') ? 2 : q('iron') && r(2) === 0 ? 3 : r(6);
  const browTilt = ((face >> 4) % 3) - 1;
  const browCol = shade(hair, -0.1);
  const brow = (x: number, dir: number): string => {
    const y = eyeY - 6;
    if (browKind === 1) return `<path d="M${x - 4.5} ${y + 0.5} q4.5 -3 9 0" stroke="${browCol}" stroke-width="3.6" fill="none" stroke-linecap="round"/>`;
    if (browKind === 2) return `<path d="M${x - 4} ${y - 2 * dir} L${x + 4} ${y + 2 * dir}" stroke="${browCol}" stroke-width="3" stroke-linecap="round"/>`;
    if (browKind === 4) return dir > 0 ? `<path d="M${x - 4} ${y - 2.5} q4 -3 8 0" stroke="${browCol}" stroke-width="2.4" fill="none" stroke-linecap="round"/>` : `<path d="M${x - 4} ${y} h8" stroke="${browCol}" stroke-width="2.4" stroke-linecap="round"/>`;
    if (browKind === 5) return `<path d="M${x - 4} ${y - 1} q2 -3 4 -1 q2 2 4 -1" stroke="${browCol}" stroke-width="2" fill="none" stroke-linecap="round"/>`;
    return `<path d="M${x - 4} ${y + browTilt * dir} L${x + 4} ${y - browTilt * dir}" stroke="${browCol}" stroke-width="2.4" stroke-linecap="round"/>`;
  };
  const brows = browKind === 3
    ? `<path d="M${50 - eyeGap - 5} ${eyeY - 6} q${eyeGap + 5} -3 ${2 * eyeGap + 10} 0" stroke="${browCol}" stroke-width="3.6" fill="none" stroke-linecap="round"/>`
    : brow(50 - eyeGap, 1) + brow(50 + eyeGap, -1);

  // Nose.
  const ny = eyeY + 3;
  const nose = [
    `<path d="M50 ${ny} q-2 6 0 8" stroke="${dark}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`,
    `<circle cx="50" cy="${ny + 6}" r="2.4" fill="${shade(skin, -0.1)}"/>`,
    `<ellipse cx="50" cy="${ny + 6}" rx="5" ry="4.2" fill="${shade(skin, -0.08)}"/><ellipse cx="48.4" cy="${ny + 4.6}" rx="1.4" ry="1" fill="#fff" opacity=".35"/>`,
    `<path d="M50 ${ny} l-6 9 h6" fill="${shade(skin, -0.06)}" stroke="${dark}" stroke-width="1.2" stroke-linejoin="round"/>`,
    `<ellipse cx="50" cy="${ny + 6}" rx="4" ry="3" fill="#f19a9a" stroke="${dark}" stroke-width=".8"/><circle cx="48.6" cy="${ny + 6}" r=".9" fill="${LIP}"/><circle cx="51.4" cy="${ny + 6}" r=".9" fill="${LIP}"/>`,
    `<path d="M49 ${ny - 1} q5 4 3 9 q-2 1 -4 -1" fill="${shade(skin, -0.05)}" stroke="${dark}" stroke-width="1.3" stroke-linejoin="round"/>`,
  ][q('hothead') && r(3) === 0 ? 2 : r(6)];

  // Mouth: the mood picks the family, the roll picks the flavour.
  const my = 63;
  const m = r(4);
  let mouth: string;
  if (mood === 'happy') {
    mouth = [
      `<path d="M43 ${my} q7 7 14 0" stroke="${LIP}" stroke-width="2.4" fill="#7a2a22" stroke-linecap="round"/>`,
      `<path d="M41 ${my - 1} q9 10 18 0z" fill="#7a2a22" stroke="${LIP}" stroke-width="2" stroke-linejoin="round"/><path d="M42.5 ${my - 0.5} h15 v2.2 h-15z" fill="#fff"/>`,
      `<path d="M43 ${my} q7 7 14 0" stroke="${LIP}" stroke-width="2.4" fill="#7a2a22" stroke-linecap="round"/><path d="M48 ${my + 3} q2.5 6 5 0" fill="#ff6f7d" stroke="${LIP}" stroke-width="1"/>`,
      `<path d="M43 ${my} q7 6 14 0" stroke="${LIP}" stroke-width="2.4" fill="none" stroke-linecap="round"/><rect x="47.2" y="${my + 0.5}" width="2.6" height="3.4" rx=".6" fill="#fff" stroke="${LIP}" stroke-width=".6"/><rect x="50.2" y="${my + 0.5}" width="2.6" height="3.4" rx=".6" fill="#fff" stroke="${LIP}" stroke-width=".6"/>`,
    ][m];
  } else if (mood === 'sad') {
    mouth = [
      `<path d="M44 ${my + 3} q6 -5 12 0" stroke="${LIP}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
      `<path d="M43 ${my + 3} q2 -3 4 -1 q2 2 3 -1 q2 -2 3 1 q2 2 4 0" stroke="${LIP}" stroke-width="2" fill="none" stroke-linecap="round"/>`,
      `<ellipse cx="50" cy="${my + 1.5}" rx="3" ry="2.2" fill="#7a2a22" stroke="${LIP}" stroke-width="1.6"/>`,
      `<path d="M44 ${my + 3} q6 -5 12 0" stroke="${LIP}" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M${50 + eyeGap + 1} ${eyeY + 3} q-1.6 3 0 4.2 q1.6 -1.2 0 -4.2z" fill="#7cc8ff"/>`,
    ][m];
  } else {
    mouth = [
      `<path d="M45 ${my + 1} h10" stroke="${LIP}" stroke-width="2.4" stroke-linecap="round"/>`,
      `<path d="M45 ${my + 2} q6 0 10 -3" stroke="${LIP}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
      `<path d="M44 ${my + 1} q1.5 -2 3 0 q1.5 2 3 0 q1.5 -2 3 0 q1.5 2 3 0" stroke="${LIP}" stroke-width="2" fill="none" stroke-linecap="round"/>`,
      `<path d="M45 ${my + 1} h10" stroke="${LIP}" stroke-width="2.4" stroke-linecap="round"/><rect x="48.4" y="${my + 1.6}" width="3.2" height="3" rx=".5" fill="#fff" stroke="${LIP}" stroke-width=".6"/>`,
    ][m];
  }

  // Facial hair, on about a third of the roster.
  const fh = r(9);
  const hc = shade(hair, -0.05);
  const facial = [
    // Handlebar.
    `<path d="M50 ${my - 3} q-5 -2 -9 1 q-2 2 -4 -1 q2 5 7 3 q4 -1 6 -2 q2 1 6 2 q5 2 7 -3 q-2 3 -4 1 q-4 -3 -9 -1z" fill="${hc}"/>`,
    // Bushy mustache.
    `<path d="M41 ${my - 1} q4 -6 9 -3 q5 -3 9 3 q-4 1 -9 -1 q-5 2 -9 1z" fill="${hc}"/>`,
    // Goatee.
    `<path d="M46 ${my + 5} q4 8 8 0 q-4 2 -8 0z" fill="${hc}"/>`,
    // Full beard.
    `<path d="M${50 - rx + 1} 52 q2 ${ry - 2} ${rx - 1} ${ry - 2} q${rx - 3} 0 ${rx - 1} -${ry - 2} q-3 10 -9 10 q-4 -4 -10 -4 q-6 0 -10 4 q-6 0 -9 -10z" fill="${hc}"/>`,
    // Stubble.
    Array.from({ length: 22 }, (_, i) => `<circle cx="${40 + (i % 11) * 2 + (i > 10 ? 1 : 0)}" cy="${my + 4 + (i > 10 ? 3 : 0) + ((i * 7) % 3) * 0.6}" r=".55" fill="${hc}" opacity=".6"/>`).join(''),
    // Mutton chops.
    `<path d="M${50 - rx + 1} 46 q0 12 7 16 q-1 -8 -3 -16z M${50 + rx - 1} 46 q0 12 -7 16 q1 -8 3 -16z" fill="${hc}"/>`,
  ][fh] ?? '';

  // Hair.
  const hairBack = style === 2 ? `<path d="M26 44 q-4 30 6 42 h36 q10 -12 6 -42z" fill="${hair}"/>` : '';
  const hairStyle = r(3) === 0 ? 6 + r(6) : style % 6;
  const cap = `<path d="M29 46 q-1 -22 21 -23 q22 1 21 23 q-6 -10 -21 -10 q-15 0 -21 10z" fill="${hair}"/>`;
  const hairTop = [
    cap,
    `${cap}<ellipse cx="50" cy="20" rx="6" ry="5" fill="${hair}"/><rect x="47" y="23" width="6" height="3" rx="1" fill="${colors.trim}"/>`,
    `<path d="M28 48 q-2 -25 22 -25 q24 0 22 25 q-4 -12 -22 -13 q-18 1 -22 13z" fill="${hair}"/>`,
    `<path d="M30 42 q4 -18 20 -18 q16 0 20 18 l-4 -6 -4 4 -4 -6 -4 5 -4 -6 -4 5 -4 -5 -4 5z" fill="${hair}"/>`,
    '',
    `${cap}<circle cx="50" cy="18" r="8" fill="${hair}"/>`,
    // Mohawk.
    `<path d="M45 34 l-2 -8 4 2 -1 -9 4 4 0 -10 4 7 2 -8 2 9 4 -4 -2 10 4 -2 -3 9z" fill="${hair}"/>`,
    // Afro.
    `<circle cx="50" cy="28" r="22" fill="${hair}"/><circle cx="31" cy="38" r="9" fill="${hair}"/><circle cx="69" cy="38" r="9" fill="${hair}"/>`,
    // Pigtails.
    `${cap}<circle cx="25" cy="40" r="7" fill="${hair}"/><circle cx="75" cy="40" r="7" fill="${hair}"/><rect x="28" y="37" width="3" height="6" fill="${colors.trim}"/><rect x="69" y="37" width="3" height="6" fill="${colors.trim}"/>`,
    // Big side swoop over one eye.
    `${cap}<path d="M30 40 q10 -20 38 -12 q-8 2 -14 14 q-3 6 -10 8 q4 -8 2 -12 q-8 2 -16 2z" fill="${hair}"/>`,
    // Flat-top.
    `<path d="M29 44 v-16 q0 -6 6 -6 h30 q6 0 6 6 v16 q-6 -10 -21 -10 q-15 0 -21 10z" fill="${hair}"/>`,
    // Wild bed-head.
    `${cap}<path d="M32 30 l-6 -8 9 3 -2 -10 8 7 3 -11 5 10 6 -9 1 11 8 -6 -3 10 9 -2 -8 8z" fill="${hair}"/>`,
  ][hairStyle];
  const bald = hairStyle === 4 ? `<path d="M36 30 q14 -8 28 0" stroke="${shade(skin, 0.15)}" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/>` : '';

  // Accessories: at most two, never clashing over the eyes.
  const extras: string[] = [];
  const overEyes: string[] = [];
  const pick = r(14);
  const pick2 = r(14);
  for (const k of [pick, pick2]) {
    switch (k) {
      case 0: extras.push(Array.from({ length: 8 }, (_, i) => `<circle cx="${(i < 4 ? 50 - eyeGap - 1 : 50 + eyeGap + 1) + ((i % 4) - 1.5) * 2.4}" cy="${eyeY + 6 + (i % 2) * 1.6}" r=".8" fill="#a5532e" opacity=".7"/>`).join('')); break;
      case 1: extras.push(`<path d="M${50 + eyeGap + 2} ${eyeY + 4} l6 6 M${50 + eyeGap + 3} ${eyeY + 8} l3 -2 M${50 + eyeGap + 5} ${eyeY + 9.5} l2 -2" stroke="${shade(skin, -0.3)}" stroke-width="1.2" stroke-linecap="round"/>`); break;
      case 2: extras.push(`<circle cx="${50 - rx - 0.5}" cy="56" r="2" fill="none" stroke="#ffd34d" stroke-width="1.2"/>`); break;
      case 3: if (!overEyes.length) overEyes.push(`<circle cx="${50 - eyeGap}" cy="${eyeY}" r="5.2" fill="#fff" fill-opacity=".12" stroke="${INK}" stroke-width="1.4"/><circle cx="${50 + eyeGap}" cy="${eyeY}" r="5.2" fill="#fff" fill-opacity=".12" stroke="${INK}" stroke-width="1.4"/><path d="M${50 - eyeGap + 5.2} ${eyeY} h${2 * eyeGap - 10.4}" stroke="${INK}" stroke-width="1.4"/>`); break;
      case 4: if (!overEyes.length) overEyes.push(`<path d="M${50 - eyeGap - 6} ${eyeY - 3} h${2 * eyeGap + 12} l-1 4 q-1 4 -5 4 h-${eyeGap - 4} q-3 0 -4 -4 h-2 q-1 4 -4 4 h-${eyeGap - 4} q-4 0 -5 -4z" fill="${INK}"/><path d="M${50 - eyeGap - 3} ${eyeY - 1.5} l3 2" stroke="#fff" stroke-width="1" opacity=".6"/>`); break;
      case 5: if (!overEyes.length) overEyes.push(`<circle cx="${50 + eyeGap}" cy="${eyeY}" r="5" fill="#fff" fill-opacity=".15" stroke="#ffd34d" stroke-width="1.3"/><path d="M${50 + eyeGap + 4} ${eyeY + 3} q3 8 1 16" stroke="#ffd34d" stroke-width=".8" fill="none"/>`); break;
      case 6: if (!overEyes.length) overEyes.push(`<path d="M${50 - rx} ${eyeY - 9} L${50 + rx} ${eyeY - 2}" stroke="${INK}" stroke-width="1.3"/><ellipse cx="${50 - eyeGap}" cy="${eyeY}" rx="4.4" ry="4" fill="${INK}"/>`); break;
      case 7: extras.push(`<rect x="${50 - rx}" y="33" width="${2 * rx}" height="5" rx="2" fill="${colors.secondary}"/><path d="M${50 + rx - 2} 35 l7 -3 -1 5 4 2z" fill="${colors.secondary}"/>`); break;
      case 8: extras.push(`<g transform="translate(${50 + rx - 1} 34)"><circle r="2.2" fill="#ffe066"/>${[0, 72, 144, 216, 288].map((a) => `<circle cx="${Math.cos(a * Math.PI / 180) * 3.6}" cy="${Math.sin(a * Math.PI / 180) * 3.6}" r="2.4" fill="#ff8fc7"/>`).join('')}<circle r="2" fill="#ffe066"/></g>`); break;
      case 9: extras.push(`<rect x="44" y="${ny + 3}" width="12" height="4" rx="1.6" fill="#f2c79a" transform="rotate(-12 50 ${ny + 5})"/><circle cx="48.5" cy="${ny + 5.4}" r=".4" fill="#b98a5e"/><circle cx="51.5" cy="${ny + 4.8}" r=".4" fill="#b98a5e"/>`); break;
      case 10: extras.push(`<ellipse cx="${50 - eyeGap - 4}" cy="${eyeY + 9}" rx="3.8" ry="2.2" fill="#ff7b6b" opacity=".45"/><ellipse cx="${50 + eyeGap + 4}" cy="${eyeY + 9}" rx="3.8" ry="2.2" fill="#ff7b6b" opacity=".45"/>`); break;
      case 11: extras.push(`<path d="M${50 - eyeGap - 7} ${eyeY - 1} q-2 2 0 4 M${50 + eyeGap + 7} ${eyeY - 1} q2 2 0 4" stroke="${shade(skin, -0.22)}" stroke-width="1" fill="none"/><path d="M${50 - 6} ${eyeY - 11} h12 M${50 - 5} ${eyeY - 13} h10" stroke="${shade(skin, -0.18)}" stroke-width=".9"/>`); break;
      default: break;
    }
  }

  // Quirk props.
  const props: string[] = [];
  if (q('cabbage')) props.push(`<g transform="translate(${hairStyle === 7 ? 58 : 56} ${hairStyle === 7 ? 9 : 19}) rotate(-15)"><ellipse rx="7.5" ry="5" fill="#8fd35a" stroke="#4e8c2c" stroke-width="1"/><path d="M-6 0 q6 -3 12 0 M0 -4.5 v9" stroke="#4e8c2c" stroke-width=".8" fill="none"/></g>`);
  if (q('snacker')) props.push(`<circle cx="44" cy="${my + 5}" r=".9" fill="#d9a35b"/><circle cx="56" cy="${my + 6}" r="1.1" fill="#d9a35b"/><circle cx="53" cy="${my + 8}" r=".7" fill="#d9a35b"/><circle cx="41" cy="${my + 2}" r=".8" fill="#d9a35b"/>`);
  if (q('lazy')) props.push(`<text x="72" y="26" font-family="Inter, sans-serif" font-weight="800" font-size="9" fill="#fff" opacity=".85">z</text><text x="79" y="18" font-family="Inter, sans-serif" font-weight="800" font-size="12" fill="#fff" opacity=".85">Z</text>`);
  if (q('nervous')) props.push(`<path d="M${50 + rx - 2} 36 q-3 5 0 7 q3 -2 0 -7z" fill="#7cc8ff" stroke="#fff" stroke-width=".6"/>`);
  if (q('hothead')) props.push(`<path d="M${50 - rx - 4} 26 q-3 -4 0 -7 q3 -3 0 -7 M${50 + rx + 4} 26 q3 -4 0 -7 q-3 -3 0 -7" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" opacity=".7"/><path d="M${50 + 8} 36 l2 2 -2 2 2 2" stroke="#d6453a" stroke-width="1.2" fill="none"/>`);
  if (q('showboat')) props.push(`<path d="M18 22 l1.6 3.6 3.6 1.6 -3.6 1.6 -1.6 3.6 -1.6 -3.6 -3.6 -1.6 3.6 -1.6z" fill="#fff8b0"/><path d="M82 30 l1.2 2.6 2.6 1.2 -2.6 1.2 -1.2 2.6 -1.2 -2.6 -2.6 -1.2 2.6 -1.2z" fill="#fff8b0"/>`);
  if (q('gymrat')) props.push(`<rect x="${50 - rx}" y="34" width="${2 * rx}" height="4.5" rx="2" fill="#fff" opacity=".92"/><rect x="${50 - rx}" y="35.6" width="${2 * rx}" height="1.3" fill="${colors.primary}"/>`);
  if (q('lucky')) props.push(`<g transform="translate(${50 - eyeGap - 6} ${eyeY + 10})">${[0, 90, 180, 270].map((a) => `<circle cx="${Math.cos(a * Math.PI / 180) * 1.6}" cy="${Math.sin(a * Math.PI / 180) * 1.6}" r="1.6" fill="#4fbf5a"/>`).join('')}</g>`);
  if (q('veteran')) props.push(`<path d="M${50 - 12} 28 q6 -3 10 0" stroke="#d8d8d8" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".9"/>`);
  if (q('hype')) props.push(`<path d="M${50 - eyeGap - 2} ${eyeY + 9} l2.2 -3 2.2 3z" fill="${colors.trim}"/><path d="M${50 + eyeGap - 2} ${eyeY + 9} l2.2 -3 2.2 3z" fill="${colors.trim}"/>`);

  const headband = style === 4 && hairStyle === 4 ? `<rect x="30" y="36" width="40" height="4" rx="2" fill="${colors.secondary}" opacity=".95"/>` : '';
  const injured = b.injuredWeeks > 0 ? `<rect x="58" y="34" width="14" height="5" rx="2" fill="#f4efe4" transform="rotate(25 65 36)"/><rect x="58" y="34" width="14" height="5" rx="2" fill="#f4efe4" transform="rotate(-25 65 36)"/>` : '';
  return `<svg class="portrait" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">
<defs><radialGradient id="${id}" cx="50%" cy="35%" r="75%"><stop offset="0" stop-color="${shade(el, 0.12)}"/><stop offset="1" stop-color="${shade(el, -0.45)}"/></radialGradient></defs>
<rect width="100" height="100" fill="url(#${id})"/>
<circle cx="50" cy="44" r="40" fill="#fff" opacity=".07"/>
${hairStyle === 7 ? hairTop : ''}${hairBack}
<path d="M14 100 q4 -26 36 -28 q32 2 36 28z" fill="${colors.primary}"/>
<path d="M38 74 l12 14 l12 -14" fill="none" stroke="${colors.trim}" stroke-width="3.5" stroke-linejoin="round"/>
<path d="M14 100 q2 -12 12 -18 l6 18z M86 100 q-2 -12 -12 -18 l-6 18z" fill="${colors.secondary}" opacity=".85"/>
<rect x="44" y="62" width="12" height="12" rx="3" fill="${shade(skin, -0.08)}"/>
${ears}${head}
${hairStyle === 7 ? '' : hairTop}${bald}${headband}
${extras.join('')}
${brows}
${eye(50 - eyeGap, -1)}${eye(50 + eyeGap, 1)}
${overEyes.join('')}
${nose}${facial}${mouth}
${props.join('')}${injured}
${opts.flair === false ? '' : flairSvg(flairOf(b), { top: FLAIR_TOP[hairStyle] ?? Math.min(23, headCy - ry), rx, cy: headCy, eyeY })}
</svg>`;
};

/** Every mascot's drawn emblem (see MASCOT_ART in icons.ts). */
const MASCOT_LOGO: Record<string, string> = {
  'Grudge Badgers': 'badger', Shellshockers: 'turtle', Scorchtails: 'fox', Bearknuckles: 'bear', 'Nap Attack': 'koala',
  'Live Wires': 'eel', 'Banana Bandits': 'monkey', Mooseketeers: 'moose', Chompers: 'croc', 'Battering Rhinos': 'rhino',
  Stampede: 'bison', Nightmares: 'horse', 'Tuxedo Brawlers': 'penguin', 'Mane Event': 'lion', Flamechasers: 'moth',
  Henchmen: 'chicken', 'Prickly Customers': 'hedgehog', 'Soggy Doggies': 'pup', 'Leafy Menace': 'cabbage', 'Night Shift': 'bat',
  Underdogs: 'dog',
};

/** The emblem drawing for a team name ("Bamboo Row Grudge Badgers" → badger), if its mascot has one. */
export const mascotLogo = (name: string): string | null => {
  const key = Object.keys(MASCOT_LOGO).find((m) => name.endsWith(m));
  return key ? MASCOT_ART[MASCOT_LOGO[key]] : null;
};

/** Badge silhouettes on a 48×54 grid. Each team keeps one for life, picked from its name. */
const CREST_SHAPES = [
  // Classic heater shield.
  'M24 2 L45 8 V25 C45 39 35 47 24 52 C13 47 3 39 3 25 V8 Z',
  // Flat-topped pro shield with notched shoulders.
  'M3 5 H17 L24 2 L31 5 H45 V27 C45 40 35 47 24 52 C13 47 3 40 3 27 Z',
  // Hex badge.
  'M24 2 L45 13 V37 L24 52 L3 37 V13 Z',
  // Round seal.
  'M24 3 A23 23 0 1 1 23.99 3 Z',
];
let crestIds = 0;
const nameHash = (name: string): number => {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
};
/** "Bamboo Row Grudge Badgers" → "BR": the city's initials for the ribbon. */
const crestInitials = (name: string): string => {
  const mascot = [...MASCOTS, PLAYER_NAMES.mascot].find((m) => name.endsWith(` ${m}`));
  const city = (mascot ? name.slice(0, -mascot.length) : name).trim() || name;
  return city.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 3).toUpperCase();
};

/**
 * A team crest: a badge in team colours with a stripe pattern, a ringed plate
 * carrying the mascot emblem and, at sizes where it can be read, a ribbon with
 * the city's initials. Shape and pattern come from the name, so every club
 * looks different but always the same.
 */
export const crest = (name: string, colors: TeamColors, size = 40): string => {
  const h = nameHash(name);
  const shape = CREST_SHAPES[h % CREST_SHAPES.length];
  const pattern = (h >>> 4) % 5;
  const id = `cr${h.toString(36)}-${++crestIds}`;
  const big = size >= 40;
  const dark = shade(colors.primary, -0.5);
  const inner = 'translate(24 27) scale(0.84) translate(-24 -27)';
  const stripes = [
    `<path d="M-4 40 L40 -4 H56 L12 56 Z" fill="${colors.secondary}"/>`,
    `<rect x="18" y="0" width="12" height="56" fill="${colors.secondary}"/>`,
    `<path d="M0 30 L24 44 L48 30 V40 L24 54 L0 40 Z M0 14 L24 28 L48 14 V20 L24 34 L0 20 Z" fill="${colors.secondary}"/>`,
    `<rect x="24" y="0" width="24" height="56" fill="${colors.secondary}"/>`,
    `<path d="M0 0 H48 V8 H0 Z M0 16 H48 V24 H0 Z M0 32 H48 V40 H0 Z M0 48 H48 V56 H0 Z" fill="${colors.secondary}" opacity=".7"/>`,
  ][pattern];
  const logo = mascotLogo(name);
  const emblem = logo
    ? `<svg x="10" y="10" width="28" height="28" viewBox="0 0 40 40">${logo}</svg>`
    : `<text x="24" y="31.5" text-anchor="middle" font-family="Inter, 'Arial Black', sans-serif" font-weight="800" font-size="18" fill="#fff" stroke="${dark}" stroke-width="1.2" paint-order="stroke">${(name.trim()[0] ?? '?').toUpperCase()}</text>`;
  const ribbon = big
    ? `<path d="M5 40 H43 L40 44.5 L43 49 H5 L8 44.5 Z" fill="${dark}" stroke="${colors.trim}" stroke-width="1"/>
<text x="24" y="47.2" text-anchor="middle" font-family="Inter, 'Arial Black', sans-serif" font-weight="800" font-size="6.4" letter-spacing=".8" fill="${colors.trim}">${crestInitials(name).replace(/[^A-Z0-9]/g, '')}</text>`
    : '';
  const star = big ? `<path d="M24 4.2l1.2 2.5 2.7.3-2 1.9.5 2.7-2.4-1.3-2.4 1.3.5-2.7-2-1.9 2.7-.3z" fill="${colors.trim}"/>` : '';
  return `<svg class="crest" viewBox="0 0 48 54" width="${size}" height="${size * 1.125}" aria-hidden="true">
<defs><clipPath id="${id}"><path d="${shape}" transform="${inner}"/></clipPath>
<linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
<path d="${shape}" fill="${dark}" transform="translate(0 1.6)" opacity=".55"/>
<path d="${shape}" fill="${colors.trim}" stroke="${dark}" stroke-width="1"/>
<g clip-path="url(#${id})"><rect width="48" height="56" fill="${colors.primary}"/>${stripes}<rect width="48" height="56" fill="url(#${id}g)"/></g>
<path d="${shape}" transform="${inner}" fill="none" stroke="${dark}" stroke-width="1" opacity=".6"/>
${star}
<circle cx="24" cy="${big ? 23.5 : 25}" r="${big ? 13.2 : 15}" fill="${dark}" stroke="${colors.trim}" stroke-width="1.6"/>
<circle cx="24" cy="${big ? 23.5 : 25}" r="${big ? 11.4 : 13.2}" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width=".6"/>
<g transform="${big ? 'translate(24 23.5) scale(0.86) translate(-24 -24)' : 'translate(24 25) scale(1.0) translate(-24 -24)'}">${emblem}</g>
${ribbon}
</svg>`;
};
