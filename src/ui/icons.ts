/**
 * The game's icon set: small flat duotone drawings on a 24-unit grid, plus the
 * mascot emblems used on crests. No emoji anywhere on screen — they render
 * differently on every OS and clash with the art style.
 *
 * Copy still carries emoji as shorthand (it reads well in source), and
 * `iconize` swaps each one for its drawing as the DOM is built.
 */

const O = '#2a1d3d'; // outline ink
const G = '#ffcf4a';
const G2 = '#e89a1c';
const R = '#ff5d6c';
const B = '#4fb4ff';
const B2 = '#2a6fd6';
const GR = '#5be08b';
const GR2 = '#2f9e5a';
const W = '#f7f2e8';
const S = '#b9b1cf';
const BR = '#a8774c';
const BR2 = '#6e4a2c';

const st = `stroke="${O}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"`;

/** name → inner SVG on a 0 0 24 24 canvas. */
export const ICONS: Record<string, string> = {
  coin: `<circle cx="12" cy="12" r="9" fill="${G}" ${st}/><circle cx="12" cy="12" r="5.6" fill="none" stroke="${G2}" stroke-width="1.6"/><path d="M12 8.6v6.8M10 10.4h3.2a1.2 1.2 0 0 1 0 2.4h-2.4a1.2 1.2 0 0 0 0 2.4H14" fill="none" stroke="${G2}" stroke-width="1.4" stroke-linecap="round"/>`,
  moneyOut: `<rect x="3" y="7" width="18" height="11" rx="2" fill="${GR}" ${st}/><circle cx="12" cy="12.5" r="2.6" fill="${GR2}"/><path d="M17 3l3 3-3 3" fill="none" ${st}/>`,
  fire: `<path d="M12 2.5c1 3.4 5.6 5.4 5.6 10.4a5.6 5.6 0 0 1-11.2 0c0-2.6 1.5-4 2.6-5.2.2 1.8 1 2.6 1.9 2.8C10.4 7.6 11 5 12 2.5z" fill="#ff7a3d" ${st}/><path d="M12 12c.8 1.4 2.6 2.2 2.6 4.2a2.6 2.6 0 0 1-5.2 0c0-1.6 1.4-2.4 2.6-4.2z" fill="${G}"/>`,
  water: `<path d="M12 2.8c3.2 4.4 6.4 7.8 6.4 11.6a6.4 6.4 0 0 1-12.8 0C5.6 10.6 8.8 7.2 12 2.8z" fill="${B}" ${st}/><path d="M9 14.6a3 3 0 0 0 3 3" fill="none" stroke="${W}" stroke-width="1.6" stroke-linecap="round"/>`,
  earth: `<path d="M2.5 20 9 7.5l3.4 5.4 2.2-3L21.5 20z" fill="${BR}" ${st}/><path d="M9 7.5l2.2 3.6-1.4-.6-1.6 1.6-1-1.2z" fill="${W}"/><path d="M14.6 9.9l1.6 2.6-1.4-.4-.8.8z" fill="${W}"/>`,
  peak: `<path d="M2.5 20 10 5l4 7 2-3 5.5 11z" fill="#8fa3c9" ${st}/><path d="M10 5l2.6 4.6-1.6-.8-1 1.4-1.4-1.2z" fill="${W}"/>`,
  air: `<path d="M3 9h11a3 3 0 1 0-3-3" fill="none" ${st} stroke="#7fe0d0" stroke-width="2.4"/><path d="M3 14h15a3 3 0 1 1-3 3" fill="none" stroke="#7fe0d0" stroke-width="2.4" stroke-linecap="round"/><path d="M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3" fill="none" stroke="${O}" stroke-width=".7" stroke-linecap="round" opacity=".5"/>`,
  dash: `<path d="M3 8h10M6 12h13M3 16h9" fill="none" stroke="#7fe0d0" stroke-width="2.4" stroke-linecap="round"/>`,
  swirl: `<path d="M12 12a2 2 0 1 1 2-2 4 4 0 1 1-4-4 6 6 0 1 1-6 6" fill="none" stroke="#7fe0d0" stroke-width="2.2" stroke-linecap="round"/>`,
  wave: `<path d="M2.5 15c2.4 0 2.4-2.4 4.8-2.4s2.4 2.4 4.8 2.4 2.4-2.4 4.8-2.4 2.4 2.4 4.6 2.4V21H2.5z" fill="${B}" ${st}/><path d="M7 11c0-3 2.4-5.6 5.6-5.6 1.6 0 2.8.6 3.6 1.6-2.4-.4-4.2 1.2-4.2 3.4" fill="none" ${st}/>`,
  leaf: `<path d="M5 19C5 10 10 5 20 4c0 9-5 15-13 15z" fill="${GR}" ${st}/><path d="M5 19c3-4 6-7 10-10" fill="none" stroke="${GR2}" stroke-width="1.4" stroke-linecap="round"/>`,
  trophy: `<path d="M7 3.5h10v5a5 5 0 0 1-10 0z" fill="${G}" ${st}/><path d="M7 5H4.5v1.5A3 3 0 0 0 7.4 9.5M17 5h2.5v1.5a3 3 0 0 1-2.9 3" fill="none" ${st}/><path d="M10.5 13.4h3l.6 3.6h-4.2z" fill="${G2}" ${st}/><rect x="7.5" y="17" width="9" height="3.5" rx="1" fill="${BR2}" ${st}/>`,
  scope: `<path d="M4 14.5 15.5 7l2 3.4L6 17.8z" fill="#8fa3c9" ${st}/><path d="M15.5 7 19 4.8l2 3.5-3.5 2.1z" fill="${B}" ${st}/><path d="M10 15.5 7.5 21M10 15.5l3 5.5" fill="none" ${st}/>`,
  search: `<path d="m14.5 14.5 6 6" stroke="${O}" stroke-width="4.6" stroke-linecap="round"/><path d="m14.5 14.5 6 6" stroke="${BR}" stroke-width="2.4" stroke-linecap="round"/><circle cx="10.5" cy="10.5" r="6.4" fill="${G}" ${st}/><circle cx="10.5" cy="10.5" r="4.2" fill="${B}" ${st}/><path d="M8.6 9a2.4 2.4 0 0 1 2-1.4" fill="none" stroke="${W}" stroke-width="1.4" stroke-linecap="round"/>`,
  handshake: `<path d="M2.5 9.5 7 6l4 2 3-1.5 4 1 3.5 2.5-3 5-5 4-6-4.5z" fill="${G}" ${st}/><path d="M9 11l3 3M11 10l3.2 3.2M13.4 9.6l2.6 2.6" fill="none" stroke="${G2}" stroke-width="1.4" stroke-linecap="round"/>`,
  target: `<circle cx="12" cy="12" r="9" fill="${R}" ${st}/><circle cx="12" cy="12" r="6" fill="${W}"/><circle cx="12" cy="12" r="3" fill="${R}"/><path d="M12 12 20 4M17 4h3v3" fill="none" ${st}/>`,
  injury: `<circle cx="12" cy="12" r="9" fill="${G}" ${st}/><path d="M5.5 8.5 18.5 7" fill="none" stroke="${W}" stroke-width="3.6" stroke-linecap="round"/><path d="M5.5 8.5 18.5 7" fill="none" stroke="${O}" stroke-width=".8" stroke-dasharray="1.4 1.4"/><path d="M8.5 12.6h1.6M14 12.6h1.6M9.4 16.6c1.6-1 3.6-1 5.2 0" fill="none" ${st}/>`,
  bandage: `<rect x="2.5" y="8.5" width="19" height="7" rx="3.5" transform="rotate(-35 12 12)" fill="#f2c79b" ${st}/><rect x="9" y="9" width="6" height="6" rx="1" transform="rotate(-35 12 12)" fill="${W}"/>`,
  megaphone: `<path d="M3 10h4l9-5v14l-9-5H3z" fill="${R}" ${st}/><path d="M7 14l1.4 5h2.6l-1.2-4" fill="${S}" ${st}/><path d="M19 9.5c1 1 1 4 0 5" fill="none" ${st}/>`,
  gem: `<path d="M6 4h12l3.5 5L12 20.5 2.5 9z" fill="#7fd8ff" ${st}/><path d="M2.5 9h19M9 4 7.5 9l4.5 11.5M15 4l1.5 5L12 20.5" fill="none" stroke="${B2}" stroke-width="1.1" stroke-linejoin="round"/>`,
  repeat: `<path d="M4 11V9a3 3 0 0 1 3-3h11l-3-3M20 13v2a3 3 0 0 1-3 3H6l3 3" fill="none" ${st} stroke-width="2"/>`,
  rocket: `<path d="M12 2.5c3.4 2.4 5 6 5 10l-2 3H9l-2-3c0-4 1.6-7.6 5-10z" fill="${W}" ${st}/><circle cx="12" cy="9.5" r="2" fill="${B}" ${st}/><path d="M7 12.5 4 16l3.4.6M17 12.5l3 3.5-3.4.6" fill="${R}" ${st}/><path d="M10 15.5c0 2.6 1 4.4 2 6 1-1.6 2-3.4 2-6" fill="#ff7a3d" ${st}/>`,
  sparkle: `<path d="M10 3c.8 4.2 2.8 6.2 7 7-4.2.8-6.2 2.8-7 7-.8-4.2-2.8-6.2-7-7 4.2-.8 6.2-2.8 7-7z" fill="${G}" ${st}/><path d="M18.5 14c.4 1.8 1.2 2.6 3 3-1.8.4-2.6 1.2-3 3-.4-1.8-1.2-2.6-3-3 1.8-.4 2.6-1.2 3-3z" fill="${G}" ${st}/>`,
  star: `<path d="m12 2.8 2.8 5.8 6.4.9-4.6 4.5 1.1 6.3L12 17.3l-5.7 3 1.1-6.3-4.6-4.5 6.4-.9z" fill="${G}" ${st}/>`,
  timer: `<circle cx="12" cy="13.5" r="7.5" fill="${W}" ${st}/><path d="M12 13.5V9.5M12 13.5l2.6 1.6M10 3h4M12 3v3" fill="none" ${st}/>`,
  arena: `<ellipse cx="12" cy="15" rx="9.5" ry="4.5" fill="${R}" ${st}/><ellipse cx="12" cy="14" rx="5.6" ry="2.2" fill="${GR}" ${st}/><path d="M2.5 15V9.5C2.5 7 7 5 12 5s9.5 2 9.5 4.5V15" fill="none" ${st}/><path d="M6 5.8V3.5l2 1-2 1M18 5.8V3.5l2 1-2 1" fill="${G}" ${st}/>`,
  fans: `<circle cx="8" cy="8" r="3.2" fill="#f2c79b" ${st}/><circle cx="16.5" cy="8.5" r="2.8" fill="#c99a6e" ${st}/><path d="M2.5 20c0-4 2.4-6.6 5.5-6.6s5.5 2.6 5.5 6.6z" fill="${B}" ${st}/><path d="M12.4 14.6c1-1 2.4-1.6 4-1.6 3 0 5 2.6 5 7h-7.6" fill="${R}" ${st}/>`,
  gear: `<path d="M10.3 2.5h3.4l.5 2.6 1.9.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.9 2.6.5v3.4l-2.6.5-.8 1.9 1.5 2.2-2.4 2.4-2.2-1.5-1.9.8-.5 2.6h-3.4l-.5-2.6-1.9-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.9-2.6-.5v-3.4l2.6-.5.8-1.9-1.5-2.2 2.4-2.4 2.2 1.5 1.9-.8z" fill="${S}" ${st}/><circle cx="12" cy="12" r="3.2" fill="${O}"/>`,
  map: `<path d="M3 6l5.5-2.5 7 2.5L21 3.5v14.5L15.5 20.5l-7-2.5L3 20.5z" fill="#f2deb0" ${st}/><path d="M8.5 3.5V18M15.5 6v14.5" fill="none" ${st}/><path d="M10.5 10.5l3 3M13.5 10.5l-3 3" fill="none" stroke="${R}" stroke-width="1.8" stroke-linecap="round"/>`,
  gamepad: `<path d="M7 7h10a5 5 0 0 1 4.8 6.4l-1 3.4a2.4 2.4 0 0 1-4.1.9L14.5 15h-5l-2.2 2.7a2.4 2.4 0 0 1-4.1-.9l-1-3.4A5 5 0 0 1 7 7z" fill="#9b8cf0" ${st}/><path d="M7.5 9.5v4M5.5 11.5h4" fill="none" ${st}/><circle cx="15.5" cy="10.5" r="1.1" fill="${R}"/><circle cx="17.8" cy="12.6" r="1.1" fill="${G}"/>`,
  burst: `<path d="M12 2l2 5.5 5.5-2.5-2.5 5.5L22 12l-5 2 2.5 5.5L14 17l-2 5-2-5-5.5 2.5L7 14l-5-2 5-1.5L4.5 5 10 7.5z" fill="#ff7a3d" ${st}/><circle cx="12" cy="12" r="3.4" fill="${G}"/>`,
  camera: `<rect x="2.5" y="7" width="13" height="10" rx="2" fill="#8fa3c9" ${st}/><path d="M15.5 10.5 21.5 7v10l-6-3.5z" fill="${S}" ${st}/><circle cx="6.5" cy="4.5" r="2" fill="${R}" ${st}/><circle cx="11.5" cy="4.5" r="2" fill="${R}" ${st}/>`,
  dumbbell: `<rect x="2.5" y="8" width="3.4" height="8" rx="1" fill="${S}" ${st}/><rect x="18.1" y="8" width="3.4" height="8" rx="1" fill="${S}" ${st}/><rect x="5.9" y="6.5" width="2.6" height="11" rx="1" fill="${R}" ${st}/><rect x="15.5" y="6.5" width="2.6" height="11" rx="1" fill="${R}" ${st}/><path d="M8.5 12h7" ${st} stroke-width="2.4"/>`,
  news: `<rect x="3" y="4" width="15" height="16" rx="1.6" fill="${W}" ${st}/><path d="M18 8h3v10a2 2 0 0 1-2 2h-1" fill="${S}" ${st}/><rect x="6" y="7" width="9" height="4" fill="${R}"/><path d="M6 14h9M6 17h6" fill="none" ${st}/>`,
  smile: `<circle cx="12" cy="12" r="9" fill="${G}" ${st}/><path d="M8.6 10h.1M15.3 10h.1" ${st} stroke-width="2.6"/><path d="M8 14c2.2 2.6 5.8 2.6 8 0" fill="none" ${st}/>`,
  laugh: `<circle cx="12" cy="12" r="9" fill="${G}" ${st}/><path d="M7.5 9.6l2 1-2 1M16.5 9.6l-2 1 2 1" fill="none" ${st}/><path d="M7.5 13.5h9a4.5 4.5 0 0 1-9 0z" fill="${R}" ${st}/>`,
  blank: `<circle cx="12" cy="12" r="9" fill="${S}" ${st}/><path d="M8.6 10.5h.1M15.3 10.5h.1" ${st} stroke-width="2.6"/>`,
  sweat: `<circle cx="11" cy="12" r="8.5" fill="${G}" ${st}/><path d="M7.6 10.4h2M12.6 10.4h2M9.5 15.5h3" fill="none" ${st}/><path d="M17.5 12h4M18.5 15h3" fill="none" stroke="#7fe0d0" stroke-width="2" stroke-linecap="round"/>`,
  clown: `<circle cx="12" cy="13" r="8" fill="${W}" ${st}/><circle cx="12" cy="14" r="2" fill="${R}" ${st}/><path d="M4 9c-2-2-1-5 1.5-4.5M20 9c2-2 1-5-1.5-4.5" fill="none" stroke="${R}" stroke-width="2.4" stroke-linecap="round"/><path d="M8.6 11h.1M15.3 11h.1" ${st} stroke-width="2.6"/><path d="M8.5 17c2 1.4 5 1.4 7 0" fill="none" ${st}/>`,
  sleep: `<path d="M4 6h5l-5 6h5M12 11h4l-4 5h4M17 3h3.5L17 7.5h3.5" fill="none" stroke="${B}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  down: `<path d="M3 5l6 6 4-3 8 9" fill="none" stroke="${R}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M15 17h6v-6" fill="none" stroke="${R}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  up: `<path d="M12 20V5M6 11l6-6 6 6" fill="none" stroke="${GR}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  play: `<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>`,
  pause: `<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/>`,
  back: `<path d="M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 -3)"/>`,
  close: `<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  arrowR: `<path d="M4 12h15M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  plus: `<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  minus: `<path d="M5 12h14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  eye: `<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="${W}" ${st}/><circle cx="12" cy="12" r="3.4" fill="${B}" ${st}/><circle cx="12" cy="12" r="1.3" fill="${O}"/>`,
  book: `<path d="M12 6.5C9.5 4.8 6 4.6 3 5.2v13c3-.6 6.5-.4 9 1.3 2.5-1.7 6-1.9 9-1.3v-13c-3-.6-6.5-.4-9 1.3z" fill="${W}" ${st}/><path d="M12 6.5v13" ${st}/>`,
  globe: `<circle cx="12" cy="12" r="9" fill="${B}" ${st}/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" fill="none" stroke="${O}" stroke-width="1.4"/><path d="M6.5 7.5c1.5 1 2.5.4 3.5 1.8s-.5 2.6.8 3.6M15 16c.8-1.4 2.4-1.2 3.2-2.6" fill="none" stroke="${GR}" stroke-width="2" stroke-linecap="round"/>`,
  link: `<path d="M10.5 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M13.5 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2" fill="none" stroke="${S}" stroke-width="2.8" stroke-linecap="round"/>`,
  note: `<path d="M9 17V5l10-2v12" fill="none" stroke="${W}" stroke-width="2.2" stroke-linejoin="round"/><ellipse cx="6.5" cy="17.5" rx="3" ry="2.4" fill="#c27cff" ${st}/><ellipse cx="16.5" cy="15.5" rx="3" ry="2.4" fill="#c27cff" ${st}/><path d="M9 8l10-2" stroke="${W}" stroke-width="2.2"/>`,
  mute: `<path d="M4 9h4l5-4v14l-5-4H4z" fill="${S}" ${st}/><path d="M16 9l5 6M21 9l-5 6" fill="none" stroke="${R}" stroke-width="2.6" stroke-linecap="round"/>`,
  help: `<circle cx="12" cy="12" r="9" fill="${G}" ${st}/><path d="M9.4 9.4a2.7 2.7 0 1 1 3.8 2.5c-.8.4-1.2 1-1.2 1.9" fill="none" stroke="${O}" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="17" r="1.3" fill="${O}"/>`,
  next: `<path d="M5 5v14l9-7zM15 5h3v14h-3z" fill="currentColor"/>`,
  fast: `<path d="M3 5v14l9-7zM12 5v14l9-7z" fill="currentColor"/>`,
  fish: `<path d="M3 12c3-5 9-6 13-2l5-3v10l-5-3c-4 4-10 3-13-2z" fill="#7fb8d8" ${st}/><circle cx="8" cy="11" r="1" fill="${O}"/>`,
  bench: `<rect x="3" y="8" width="18" height="4" rx="1" fill="${BR}" ${st}/><path d="M5 12v7M19 12v7M3 15h18" fill="none" ${st}/>`,
  build: `<path d="M5 21V4h2.5v17M5 4h15l-3 3" fill="none" ${st}/><path d="M17 7v5" ${st}/><rect x="14.5" y="12" width="5" height="4" fill="${G}" ${st}/><rect x="3" y="18" width="7" height="3" fill="${S}" ${st}/>`,
  confetti: `<path d="M3 21 8 7l9 9z" fill="${G}" ${st}/><path d="M12 5l1-2M17 8l3-1M15 4l1.5 1.5M19 12l2 1" fill="none" stroke="${R}" stroke-width="2" stroke-linecap="round"/><circle cx="20" cy="4" r="1.2" fill="${B}"/><circle cx="11" cy="9" r="1" fill="${B}"/>`,
  check: `<circle cx="12" cy="12" r="9" fill="${GR}" ${st}/><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="${W}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  tick: `<path d="M5 12.5l4.5 4.5L19 7" fill="none" stroke="${GR}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
  scale: `<path d="M12 3.5v16M6 21h12M4 6.5h16" fill="none" stroke="${G}" stroke-width="2.6" stroke-linecap="round"/><path d="M12 3.5v16M6 21h12M4 6.5h16" fill="none" ${st} stroke-width=".8"/><path d="M4 6.5 1.8 12h4.4zM20 6.5 17.8 12h4.4z" fill="none" ${st}/><path d="M1.8 12a2.2 2.2 0 0 0 4.4 0M17.8 12a2.2 2.2 0 0 0 4.4 0" fill="${G}" ${st}/>`,
  lotus: `<path d="M12 5c2 2.4 2.6 6 0 10-2.6-4-2-7.6 0-10z" fill="#f59ac4" ${st}/><path d="M12 15c-3-.2-6.5-2-8-5.5 3.2-.4 6 1.2 8 5.5zM12 15c3-.2 6.5-2 8-5.5-3.2-.4-6 1.2-8 5.5z" fill="#f7bcd8" ${st}/><path d="M4 18.5h16" ${st}/>`,
  pen: `<path d="M4 20l1-4.5L16 4.5l3.5 3.5-11 11z" fill="${G}" ${st}/><path d="M14 6.5 17.5 10M4 20l4.5-1" fill="none" ${st}/>`,
  cabbage: `<circle cx="12" cy="13" r="8" fill="#9ad66a" ${st}/><path d="M12 5.5v15M12 10c-2.4-1.6-4.6-1.6-6.5 0M12 10c2.4-1.6 4.6-1.6 6.5 0M12 15c-2.6-1.6-5-1.4-7 .4M12 15c2.6-1.6 5-1.4 7 .4" fill="none" stroke="${GR2}" stroke-width="1.3" stroke-linecap="round"/>`,
  bot: `<rect x="4" y="7" width="16" height="12" rx="3" fill="${S}" ${st}/><circle cx="9" cy="12.5" r="1.6" fill="${B}"/><circle cx="15" cy="12.5" r="1.6" fill="${B}"/><path d="M12 7V4M9.5 16.2h5" fill="none" ${st}/><circle cx="12" cy="3.5" r="1.2" fill="${R}"/>`,
  clipboard: `<rect x="4.5" y="4.5" width="15" height="17" rx="2" fill="${BR}" ${st}/><rect x="7" y="7" width="10" height="12" fill="${W}"/><rect x="8.5" y="2.5" width="7" height="3.5" rx="1" fill="${S}" ${st}/><path d="M9 11h6M9 14h6M9 17h3" fill="none" ${st} stroke-width="1.2"/>`,
  bank: `<path d="M2.5 9 12 3.5 21.5 9z" fill="${G}" ${st}/><path d="M5 9.5v8M9.5 9.5v8M14.5 9.5v8M19 9.5v8" fill="none" ${st} stroke-width="2"/><rect x="3" y="17.5" width="18" height="3" fill="${S}" ${st}/>`,
  trash: `<path d="M5.5 7h13l-1.2 13.5h-10.6z" fill="${S}" ${st}/><path d="M3.5 7h17M9.5 7V4h5v3M10 10.5v7M14 10.5v7" fill="none" ${st}/>`,
  door: `<rect x="5" y="3" width="12" height="18" rx="1" fill="${BR}" ${st}/><circle cx="14" cy="12.5" r="1" fill="${G}"/><path d="M17 21h3" ${st}/>`,
  moon: `<path d="M15.5 3.5A8.5 8.5 0 1 0 20.5 15 7 7 0 0 1 15.5 3.5z" fill="${G}" ${st}/>`,
  swords: `<path d="M4 4l10 10M20 4 10 14" fill="none" stroke="${S}" stroke-width="2.6" stroke-linecap="round"/><path d="M4 4l10 10M20 4 10 14" fill="none" stroke="${O}" stroke-width=".8" stroke-linecap="round"/><path d="M12.5 15.5l3.5-3.5M11.5 15.5 8 12M16 18l2.5 2.5M8 18l-2.5 2.5" fill="none" stroke="${BR2}" stroke-width="2.4" stroke-linecap="round"/>`,
  home: `<path d="M3 11 12 3.5 21 11" fill="none" ${st} stroke-width="2"/><path d="M5.5 9.5v11h13v-11" fill="${W}" ${st}/><rect x="10" y="14" width="4" height="6.5" fill="${R}" ${st}/>`,
  bus: `<rect x="3.5" y="4" width="17" height="14" rx="2.5" fill="${G}" ${st}/><rect x="5.5" y="6.5" width="13" height="5" rx="1" fill="${B}" ${st}/><circle cx="7.5" cy="18.5" r="2" fill="${O}"/><circle cx="16.5" cy="18.5" r="2" fill="${O}"/>`,
  tv: `<rect x="2.5" y="6" width="19" height="13" rx="2" fill="#8fa3c9" ${st}/><rect x="5" y="8.5" width="14" height="8" rx="1" fill="${B}"/><path d="M8 2.5 12 6l4-3.5" fill="none" ${st}/>`,
  mouse: `<rect x="6" y="3" width="12" height="18" rx="6" fill="${W}" ${st}/><path d="M12 3v6M6 9.5h12" fill="none" ${st}/>`,
  bolt: `<path d="M13.5 2.5 5 13.5h6l-1.5 8 8.5-11h-6z" fill="${G}" ${st}/>`,
  pin: `<path d="M12 21.5s-6.5-6.4-6.5-11.5a6.5 6.5 0 0 1 13 0c0 5.1-6.5 11.5-6.5 11.5z" fill="${R}" ${st}/><circle cx="12" cy="10" r="2.4" fill="${W}"/>`,
  scroll: `<path d="M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7" fill="#f2deb0" ${st}/><path d="M6 4a2 2 0 0 0-2 2v2h4V6a2 2 0 0 0-2-2zM7 20a2 2 0 0 0 2-2v-1H5v1a2 2 0 0 0 2 2" fill="#e3c88a" ${st}/><path d="M10 9h6M10 12h6M10 15h4" fill="none" ${st} stroke-width="1.2"/>`,
  warn: `<path d="M12 3 22 20H2z" fill="${G}" ${st}/><path d="M12 9.5v5" ${st} stroke-width="2.2"/><circle cx="12" cy="17.2" r="1.1" fill="${O}"/>`,
  lane: `<path d="M8 2.5 5 21.5M16 2.5l3 19" fill="none" ${st} stroke-width="2"/><path d="M12 4v3M12 10.5v3M12 17v3" fill="none" stroke="${G}" stroke-width="2.2" stroke-linecap="round"/>`,
  bed: `<path d="M2.5 19V7M2.5 15h19v4M21.5 15v-3a2.5 2.5 0 0 0-2.5-2.5H10V15" fill="none" ${st}/><rect x="10" y="9.5" width="11.5" height="5.5" rx="1.5" fill="${B}" ${st}/><ellipse cx="6.2" cy="12" rx="2.4" ry="1.8" fill="${W}" ${st}/>`,
  lock: `<rect x="5" y="10.5" width="14" height="10" rx="2" fill="${G}" ${st}/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" fill="none" ${st} stroke-width="2"/><circle cx="12" cy="15.5" r="1.4" fill="${O}"/>`,
  medic: `<path d="M3 15a9 9 0 0 1 18 0z" fill="${W}" ${st}/><rect x="2" y="15" width="20" height="3" rx="1.5" fill="${S}" ${st}/><path d="M12 8v5M9.5 10.5h5" ${st} stroke="${R}" stroke-width="2.4"/>`,
  tea: `<path d="M4 10h12v4a6 6 0 0 1-12 0z" fill="${GR}" ${st}/><path d="M16 11.5h1.5a2.5 2.5 0 0 1 0 5H15" fill="none" ${st}/><path d="M8 3.5c-1 1.4 1 2 0 3.5M12 3.5c-1 1.4 1 2 0 3.5" fill="none" stroke="${S}" stroke-width="1.4" stroke-linecap="round"/>`,
  noodles: `<path d="M3 11h18a9 9 0 0 1-18 0z" fill="${R}" ${st}/><path d="M7 11c0-2 1-2 1-4M11 11c0-2 1-2 1-4M15 11c0-2 1-2 1-4" fill="none" stroke="${G}" stroke-width="1.6" stroke-linecap="round"/><path d="M14 2.5 21 8M17 2 22 6" fill="none" stroke="${BR}" stroke-width="1.6" stroke-linecap="round"/>`,
  chili: `<path d="M5 19c6 0 12-4 13-11l-3-1C13 13 8 15 4 15c-1.6 0-1.6 4 1 4z" fill="${R}" ${st}/><path d="M16.5 7c0-2 1-3.5 3-4" fill="none" stroke="${GR2}" stroke-width="2" stroke-linecap="round"/>`,
  lantern: `<path d="M12 2.5v2.5" ${st}/><rect x="9" y="4.5" width="6" height="2" rx=".6" fill="${O}"/><ellipse cx="12" cy="12" rx="7" ry="6" fill="${R}" ${st}/><path d="M12 6v12M8.4 6.8c-1.6 3.2-1.6 7.2 0 10.4M15.6 6.8c1.6 3.2 1.6 7.2 0 10.4" fill="none" stroke="#b8323e" stroke-width="1.2"/><rect x="9" y="17.5" width="6" height="2" rx=".6" fill="${O}"/><path d="M12 19.5v2.5" stroke="${G}" stroke-width="1.6" stroke-linecap="round"/>`,
  castle: `<path d="M3.5 20.5V8h3v2.5h3V8h5v2.5h3V8h3v12.5z" fill="${S}" ${st}/><path d="M10 20.5v-4a2 2 0 0 1 4 0v4" fill="${BR2}" ${st}/><path d="M12 8V3.5l3 1.2-3 1.2" fill="${R}" ${st}/>`,
  bow: `<path d="M7 3c6.5 2 9 5.6 9 9s-2.5 7-9 9" fill="none" stroke="${BR}" stroke-width="2.6" stroke-linecap="round"/><path d="M7 3v18" stroke="${W}" stroke-width="1.1"/><path d="M3 12h18M18 9.4l3 2.6-3 2.6" fill="none" stroke="${S}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 12 1.8 9.8M3 12l-1.2 2.2" stroke="${R}" stroke-width="1.8" stroke-linecap="round"/>`,
  comet: `<path d="M3 3l8 4.5M3 8l6.5 3M8 3l3 6.5" stroke="${G}" stroke-width="2.2" stroke-linecap="round"/><circle cx="15" cy="15" r="6" fill="#ff7a3d" ${st}/><circle cx="13.4" cy="13.4" r="2" fill="${G}"/>`,
  dice: `<rect x="3.5" y="3.5" width="17" height="17" rx="4" fill="${W}" ${st}/><circle cx="8.5" cy="8.5" r="1.6" fill="${R}"/><circle cx="12" cy="12" r="1.6" fill="${R}"/><circle cx="15.5" cy="15.5" r="1.6" fill="${R}"/>`,
  dagger: `<path d="M20.5 3.5 19.6 8 10 17.6 6.4 14 16 4.4z" fill="${S}" ${st}/><path d="M5 12.5l6.5 6.5" fill="none" stroke="${G}" stroke-width="2.4" stroke-linecap="round"/><path d="M7.4 16.6 3.5 20.5" stroke="${BR}" stroke-width="3" stroke-linecap="round"/>`,
  shield: `<path d="M12 2.5 20 5.5v6c0 5-3.6 8.6-8 10-4.4-1.4-8-5-8-10v-6z" fill="${B}" ${st}/><path d="M12 5.6v12.6M7 10.5h10" stroke="${W}" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>`,
  cards: `<rect x="3" y="5" width="11" height="15" rx="2" transform="rotate(-12 8.5 12.5)" fill="${W}" ${st}/><rect x="10" y="4" width="11" height="15" rx="2" transform="rotate(10 15.5 11.5)" fill="${W}" ${st}/><path d="M15.6 8.4l2.1 3.1-2.1 3.1-2.1-3.1z" fill="${R}"/>`,
  arrows: `<path d="M3 12h18M7 7.5 2.5 12 7 16.5M17 7.5l4.5 4.5-4.5 4.5" fill="none" stroke="${B}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  anchor: `<circle cx="12" cy="5" r="2.2" fill="none" stroke="${S}" stroke-width="2"/><path d="M12 7.2V20M8 11h8M4.5 13.5c0 4 3.4 6.5 7.5 6.5s7.5-2.5 7.5-6.5" fill="none" stroke="${S}" stroke-width="2.4" stroke-linecap="round"/>`,
  stethoscope: `<path d="M6 3.5v5a4.5 4.5 0 0 0 9 0v-5" fill="none" stroke="${S}" stroke-width="2.4" stroke-linecap="round"/><path d="M10.5 13v2.5a4 4 0 0 0 8 0V13" fill="none" stroke="${S}" stroke-width="2.4" stroke-linecap="round"/><circle cx="18.5" cy="11" r="2.6" fill="${R}" ${st}/><circle cx="6" cy="3.5" r="1.3" fill="${G}"/><circle cx="15" cy="3.5" r="1.3" fill="${G}"/>`,
  gi: `<path d="M7 3.5 3 7l2.5 3.5L7 9.5V20.5h10V9.5l1.5 1L21 7l-4-3.5-5 4.5z" fill="${W}" ${st}/><path d="M7 3.5l5 7 5-7" fill="none" ${st}/><path d="M6.5 13.5h11" stroke="${O}" stroke-width="3.4"/><path d="M10 13.5l-1.5 4M14 13.5l1.5 4" stroke="${O}" stroke-width="1.8" stroke-linecap="round"/>`,
  scarf: `<path d="M4 6c5 2.5 11 2.5 16 0v4c-5 2.5-11 2.5-16 0z" fill="${R}" ${st}/><path d="M13.5 10.5 12 21h4.5l1-10.5z" fill="${R}" ${st}/><path d="M8 7.6v4M12 8.2v4M16 7.6v4M13 15h4" stroke="${W}" stroke-width="1.4" opacity=".8"/><path d="M12.5 21v1.5M14.5 21v1.5M16.5 21v1.5" stroke="${G}" stroke-width="1.2"/>`,
  mentor: `<path d="M12 2 5.5 15h13z" fill="#8a6bff" ${st}/><path d="M3.5 15.5h17" stroke="${O}" stroke-width="3.6" stroke-linecap="round"/><path d="M3.5 15.5h17" stroke="#8a6bff" stroke-width="2" stroke-linecap="round"/><path d="M9 17.5c0 3 1.4 4.5 3 4.5s3-1.5 3-4.5" fill="${W}" ${st}/><path d="M10.5 8.5l.6 1.3 1.4.2-1 1 .2 1.4-1.2-.7-1.2.7.2-1.4-1-1 1.4-.2z" fill="${G}"/>`,
  backpack: `<path d="M9 5.5V4a3 3 0 0 1 6 0v1.5" fill="none" ${st}/><rect x="5" y="5.5" width="14" height="16" rx="4" fill="#ff8a4a" ${st}/><rect x="8" y="13" width="8" height="6" rx="1.5" fill="${G}" ${st}/><path d="M8 10h8" ${st}/>`,
  radio: `<path d="M6 7.5 16 3" stroke="${S}" stroke-width="1.8" stroke-linecap="round"/><rect x="3" y="7.5" width="18" height="13" rx="3" fill="${BR}" ${st}/><circle cx="9" cy="14" r="3.6" fill="${BR2}" ${st}/><circle cx="9" cy="14" r="1.2" fill="${S}"/><path d="M14.5 11.5h4M14.5 14h4M14.5 16.5h4" stroke="${G}" stroke-width="1.6" stroke-linecap="round"/>`,
  bucket: `<path d="M5 8.5h14l-1.8 12H6.8z" fill="${S}" ${st}/><ellipse cx="12" cy="8.5" rx="7" ry="2.2" fill="${B}" ${st}/><path d="M5 8.5C5 3 19 3 19 8.5" fill="none" ${st}/><path d="M6.3 14h11.4" stroke="${O}" stroke-width="1" opacity=".5"/>`,
  pennant: `<path d="M5 2.5v19" stroke="${BR}" stroke-width="2.4" stroke-linecap="round"/><path d="M6 4h13l-3 4 3 4H6z" fill="${R}" ${st}/><circle cx="11" cy="8" r="1.8" fill="${G}"/>`,
  dragon: `<path d="M3.5 15c2-6 7-9 12.5-8.5l4 1.5-1.5 2.5-3-.5c-2 3-1.5 5.5 1 7.5-4 1-7.5 0-9-2.5L5 17z" fill="${GR}" ${st}/><path d="M10 8 8.5 4.5l3.5 2.3M14 7l.5-3.5 2 3.3" fill="${G}" ${st}/><circle cx="16.3" cy="8.6" r=".9" fill="${O}"/><path d="M9 13l1.5 1.5M11.5 12l1.5 1.5" stroke="${GR2}" stroke-width="1.4" stroke-linecap="round"/>`,
  volcano: `<path d="M2 21 8.5 9h7L22 21z" fill="${BR2}" ${st}/><path d="M8.5 9h7l-1.5 3.5-2-1.5-2 2.5z" fill="#ff7a3d" ${st}/><path d="M12 7c-1-2 0-3.5 1.5-4.5M9 6.5c-1.5-1-1.5-2.5-.5-3.5M15 6.5c1.5-1 2-2.5 1-3.8" fill="none" stroke="${S}" stroke-width="1.6" stroke-linecap="round"/>`,
  crown: `<path d="M3 8l4.5 4L12 4.5l4.5 7.5L21 8l-2 11H5z" fill="${G}" ${st}/><path d="M5 16.5h14" stroke="${G2}" stroke-width="1.6"/><circle cx="12" cy="13" r="1.6" fill="${R}"/><circle cx="7.5" cy="14" r="1.1" fill="${B}"/><circle cx="16.5" cy="14" r="1.1" fill="${B}"/>`,
  calendar: `<rect x="3.5" y="5" width="17" height="15.5" rx="2.5" fill="${W}" ${st}/><path d="M3.5 7.5a2.5 2.5 0 0 1 2.5-2.5h12a2.5 2.5 0 0 1 2.5 2.5V10h-17z" fill="${R}" ${st}/><path d="M8 3v4M16 3v4" ${st} stroke-width="2"/><path d="M7.5 13.5h2M11 13.5h2M14.5 13.5h2M7.5 17h2M11 17h2" stroke="${S}" stroke-width="1.8" stroke-linecap="round"/>`,
  chart: `<rect x="3.5" y="3.5" width="17" height="17" rx="3" fill="${W}" ${st}/><path d="M7.5 17v-4M12 17V8M16.5 17v-6" stroke-width="3" stroke-linecap="round" stroke="${B}"/>`,
  ticket: `<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z" fill="${G}" ${st}/><path d="M15 7v10" stroke="${O}" stroke-width="1.2" stroke-dasharray="1.5 1.5"/>`,
  tree: `<path d="M10.5 14h3v7h-3z" fill="${BR}" ${st}/><circle cx="12" cy="8.5" r="5.5" fill="${GR}" ${st}/><circle cx="7" cy="12" r="3.6" fill="${GR}" ${st}/><circle cx="17" cy="12" r="3.6" fill="${GR}" ${st}/><circle cx="10" cy="7" r="1.3" fill="${GR2}"/><circle cx="15" cy="10" r="1.1" fill="${G}"/><circle cx="7.5" cy="12.5" r="1" fill="${G}"/>`,
  brain: `<path d="M12 4.5C10.5 3 7 3.4 6.4 6 4 6.4 3 9 4.3 11 2.8 13 4 16 6.5 16.2 7 19 10.5 19.8 12 18z" fill="#ff9ec4" ${st}/><path d="M12 4.5c1.5-1.5 5-1.1 5.6 1.5 2.4.4 3.4 3 2.1 5 1.5 2 .3 5-2.2 5.2-.5 2.8-4 3.6-5.5 1.8z" fill="#ffb8d4" ${st}/><path d="M12 4.5V18M8 9c1 .4 1.6 1.4 1.4 2.6M16 9c-1 .4-1.6 1.4-1.4 2.6M7.5 14c1-.6 2-.4 2.6.4M16.5 14c-1-.6-2-.4-2.6.4" fill="none" stroke="${O}" stroke-width="1.2" stroke-linecap="round"/>`,
  glove: `<path d="M6 10c0-4 2.5-6.5 6.5-6.5S19 6 19 10v3.5c0 2.5-1.5 4-3.5 4h-6C7.5 17.5 6 16 6 13.5z" fill="${R}" ${st}/><path d="M6 11c-2 0-3 1.2-3 2.6S4 16 6 16" fill="${R}" ${st}/><path d="M8 17.5h9v3.5H8z" fill="${W}" ${st}/><path d="M10 8.5c1.5-1 4-1 5.5.5" fill="none" stroke="#ffb1b8" stroke-width="1.6" stroke-linecap="round"/>`,
  masks: `<path d="M3 5.5c3 1.2 6 1.2 9 0v6c0 3-2 5.5-4.5 5.5S3 14.5 3 11.5z" fill="${G}" ${st}/><path d="M12 8.5c3 1.2 6 1.2 9 0v6c0 3-2 5.5-4.5 5.5S12 17.5 12 14.5z" fill="${B}" ${st}/><path d="M5.3 9.5h1.6M8.3 9.5h1.6M5.8 13c1 1 2.4 1 3.4 0M14.3 12.5h1.6M17.3 12.5h1.6M14.8 17c1-1 2.4-1 3.4 0" fill="none" stroke="${O}" stroke-width="1.4" stroke-linecap="round"/>`,
  ice: `<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z" fill="#bfe9ff" ${st}/><path d="M12 3v18M4 7.5l8 4.5 8-4.5" fill="none" stroke="${B}" stroke-width="1.2"/><path d="M7 9.5l2 1" stroke="${W}" stroke-width="1.6" stroke-linecap="round"/>`,
  sunrise: `<path d="M5 16a7 7 0 0 1 14 0z" fill="${G}" ${st}/><path d="M12 3.5v3M5 7l2 2M19 7l-2 2M2.5 13h2.5M19 13h2.5" stroke="${G2}" stroke-width="1.8" stroke-linecap="round"/><path d="M2.5 16h19M5.5 19.5h13" stroke="${O}" stroke-width="1.6" stroke-linecap="round"/>`,
  medal: `<path d="M7 2.5h4l2 6H9zM17 2.5h-4l-2 6h4z" fill="${B}" ${st}/><circle cx="12" cy="15" r="6" fill="${G}" ${st}/><path d="M12 11.5l1.1 2.2 2.4.3-1.8 1.6.5 2.4-2.2-1.2-2.2 1.2.5-2.4-1.8-1.6 2.4-.3z" fill="${G2}"/>`,
  duck: `<path d="M4 14c0 4 3.4 6 8 6s8-2 8-6c-2 1-4 1-6 0 2-2 2-6-1.5-7.5C9 5 7 9 9 12c-2 .6-4 1-5 2z" fill="${G}" ${st}/><path d="M9 8.5 6 9.5l3 1" fill="#ff9a1f" ${st}/><circle cx="11.4" cy="8.4" r=".9" fill="${O}"/>`,
};

/** emoji → icon name. Variation selectors are stripped before lookup. */
const EMOJI: Record<string, string> = {
  '💰': 'coin', '💸': 'moneyOut', '🔥': 'fire', '💧': 'water', '⛰': 'earth', '🏔': 'peak', '🌪': 'air', '💨': 'dash',
  '🌀': 'swirl', '🌊': 'wave', '🍃': 'leaf', '🏆': 'trophy', '🔭': 'scope', '🔍': 'search', '🤝': 'handshake',
  '🎯': 'target', '🤕': 'injury', '🩹': 'bandage', '📣': 'megaphone', '💎': 'gem', '🔁': 'repeat', '🚀': 'rocket',
  '✨': 'sparkle', '⭐': 'star', '⏱': 'timer', '🏟': 'arena', '👥': 'fans', '🧑‍🤝‍🧑': 'fans', '⚙': 'gear',
  '🗺': 'map', '🎮': 'gamepad', '💥': 'burst', '🎥': 'camera', '💪': 'dumbbell', '🏋': 'dumbbell', '📰': 'news',
  '😊': 'smile', '😂': 'laugh', '😶': 'blank', '😮‍💨': 'sweat', '🤡': 'clown', '😴': 'sleep', '📉': 'down',
  '⬆': 'up', '▶': 'play', '⏸': 'pause', '⏭': 'next', '⏩': 'fast', '🐟': 'fish', '🪑': 'bench', '🏗': 'build',
  '🎉': 'confetti', '✅': 'check', '✔': 'tick', '⚖': 'scale', '🧘': 'lotus', '✍': 'pen', '🥬': 'cabbage',
  '🤖': 'bot', '📋': 'clipboard', '🏦': 'bank', '🗑': 'trash', '🚪': 'door', '🌙': 'moon', '⚔': 'swords',
  '🏠': 'home', '🚌': 'bus', '📺': 'tv', '🖱': 'mouse', '⚡': 'bolt', '📌': 'pin', '📍': 'pin', '📜': 'scroll',
  '⚠': 'warn', '🛤': 'lane', '🛌': 'bed', '🔒': 'lock', '⛑': 'medic', '🍵': 'tea', '🍜': 'noodles',
  '🌶': 'chili', '🏮': 'lantern', '🦆': 'duck', '🐢': 'turtle',
  '🩺': 'stethoscope', '🥋': 'gi', '🧣': 'scarf', '🧙': 'mentor', '🎒': 'backpack', '📻': 'radio', '🪣': 'bucket',
  '🎏': 'pennant', '🐉': 'dragon', '🌋': 'volcano', '👑': 'crown', '📅': 'calendar', '📊': 'chart', '🎟': 'ticket',
  '🏯': 'castle', '🏹': 'bow', '☄': 'comet', '🎲': 'dice', '🗡': 'dagger', '🛡': 'shield', '🃏': 'cards',
  '↔': 'arrows', '⚓': 'anchor', '🧱': 'castle',
  '🌳': 'tree', '🧠': 'brain', '🥊': 'glove', '🎭': 'masks', '🧊': 'ice', '🌅': 'sunrise', '🏅': 'medal',
  '↩': 'back', '✖': 'close', '➡': 'arrowR', '➕': 'plus', '➖': 'minus', '👀': 'eye', '📖': 'book', '⏰': 'timer',
  '🌐': 'globe', '🔗': 'link', '🎵': 'note', '🔇': 'mute', '❓': 'help', '✏': 'pen', '🔓': 'lock', '⏳': 'timer',
  '✈': 'bus', '🌟': 'star', '🥇': 'medal', '🎖': 'medal', '📈': 'up', '🗞': 'news', '🧰': 'backpack', '🎛': 'gear',
  '🎚': 'gear', '↪': 'arrowR', '🆚': 'swords', '📚': 'book', '🔄': 'repeat', '❄': 'ice', '🪨': 'earth', '🎙': 'radio',
  '📡': 'radio', '⏮': 'back',
};

/** An icon as inline SVG markup. */
export const icon = (name: string, cls = ''): string => {
  const body = ICONS[name] ?? MASCOT_ART[name];
  if (!body) return '';
  const box = MASCOT_ART[name] && !ICONS[name] ? '0 0 40 40' : '0 0 24 24';
  return `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="${box}" aria-hidden="true">${body}</svg>`;
};

const EMOJI_RE = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}️?)*️?/gu;

/** Swaps every emoji in a string of plain text for its drawing (HTML out). */
export const iconizeText = (text: string): string =>
  text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!).replace(EMOJI_RE, (e) => {
    const name = EMOJI[e] ?? EMOJI[e.replace(/️/g, '')];
    return name ? icon(name) : '';
  });

/** Plain-text contexts (option labels, titles) can't hold drawings: drop the emoji. */
export const stripEmoji = (text: string): string => text.replace(EMOJI_RE, '').replace(/\s{2,}/g, ' ').trim();

const hasEmoji = (s: string) => { EMOJI_RE.lastIndex = 0; const r = EMOJI_RE.test(s); EMOJI_RE.lastIndex = 0; return r; };

const swap = (node: Text): void => {
  const parent = node.parentElement;
  if (!parent || !hasEmoji(node.data)) return;
  if (parent.closest('option, title, textarea, script, style')) { node.data = stripEmoji(node.data); return; }
  const span = document.createElement('span');
  span.className = 'ictext';
  span.innerHTML = iconizeText(node.data);
  // Single-icon text nodes collapse into the drawing itself.
  if (span.childNodes.length === 1) parent.replaceChild(span.firstChild!, node);
  else parent.replaceChild(span, node);
};

const walk = (root: Node): void => {
  if (root.nodeType === Node.TEXT_NODE) { swap(root as Text); return; }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const el = root as Element;
  if (el.namespaceURI === 'http://www.w3.org/2000/svg') return;
  for (const attr of ['title', 'placeholder', 'aria-label']) {
    const v = el.getAttribute(attr);
    if (v && hasEmoji(v)) el.setAttribute(attr, stripEmoji(v));
  }
  const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (tw.nextNode()) texts.push(tw.currentNode as Text);
  texts.forEach(swap);
};

/**
 * Watches the document and replaces emoji with drawings as screens, toasts
 * and the match HUD are built. Text the HUD rewrites every frame never holds
 * emoji, so the check is a cheap regex miss.
 */
export const installIconizer = (): void => {
  walk(document.body);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') swap(r.target as Text);
      else r.addedNodes.forEach(walk);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
};

// --------------------------------------------------------- mascot art --
// Front-facing heads on a 40-unit canvas, drawn to sit inside a crest disc.

const so = `stroke="${O}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"`;
const eyes = (y = 19, dx = 5, r = 1.8) => `<circle cx="${20 - dx}" cy="${y}" r="${r}" fill="${O}"/><circle cx="${20 + dx}" cy="${y}" r="${r}" fill="${O}"/><circle cx="${20 - dx + 0.6}" cy="${y - 0.6}" r=".6" fill="#fff"/><circle cx="${20 + dx + 0.6}" cy="${y - 0.6}" r=".6" fill="#fff"/>`;
const nose = (y = 25, c = O) => `<ellipse cx="20" cy="${y}" rx="2.4" ry="1.6" fill="${c}"/>`;

export const MASCOT_ART: Record<string, string> = {
  badger: `<path d="M7 14 9 7l5 4M33 14l-2-7-5 4" fill="#8a8a96" ${so}/><ellipse cx="20" cy="22" rx="13" ry="12" fill="#e9e6ef" ${so}/><path d="M14 11c-1 6-1 14 2 22M26 11c1 6 1 14-2 22" fill="none" stroke="#2c2a33" stroke-width="5" stroke-linecap="round"/>${eyes(21, 6)}${nose(28)}`,
  turtle: `<ellipse cx="20" cy="27" rx="14" ry="9" fill="#5e9a4a" ${so}/><path d="M12 25l4-4h8l4 4-4 4h-8z" fill="#86c46a" ${so}/><circle cx="20" cy="13" r="7" fill="#9ad66a" ${so}/><path d="M17 16.5h6l-3 2.2z" fill="${G}" ${so}/>${eyes(12, 3, 1.3)}`,
  fox: `<path d="M7 6l6 9M33 6l-6 9" fill="none"/><path d="M6 5l9 8-6 3zM34 5l-9 8 6 3z" fill="#e8662a" ${so}/><path d="M6 15c2-4 8-6 14-6s12 2 14 6c-1 8-7 17-14 19C13 32 7 23 6 15z" fill="#f07a32" ${so}/><path d="M9 20c4 0 8 3 11 13 3-10 7-13 11-13" fill="#fff4e6" ${so}/>${eyes(19, 6)}${nose(30)}`,
  bear: `<circle cx="10" cy="10" r="5" fill="#8a5a36" ${so}/><circle cx="30" cy="10" r="5" fill="#8a5a36" ${so}/><circle cx="20" cy="21" r="13" fill="#a8774c" ${so}/><ellipse cx="20" cy="27" rx="7" ry="5" fill="#e3c08f" ${so}/><path d="M17 26h6l-3 2z" fill="${O}"/>${eyes(19, 5.5)}`,
  koala: `<circle cx="8" cy="15" r="7" fill="#b9b8c6" ${so}/><circle cx="32" cy="15" r="7" fill="#b9b8c6" ${so}/><circle cx="8" cy="15" r="3.6" fill="#f2d7e6"/><circle cx="32" cy="15" r="3.6" fill="#f2d7e6"/><ellipse cx="20" cy="22" rx="11" ry="11" fill="#c9c8d6" ${so}/><ellipse cx="20" cy="25" rx="3.6" ry="5" fill="#3b3a44"/>${eyes(19, 5.5, 1.5)}`,
  eel: `<path d="M8 34c0-8 4-10 8-14s4-8 2-12c6 0 12 5 12 12s-6 10-10 14" fill="#4fb07a" ${so}/><path d="M28 13c3 1 5 3 5 6-3 1-6 0-8-2" fill="#3a8f60" ${so}/><circle cx="25" cy="14" r="1.6" fill="${O}"/><path d="M12 30c2-1 4-1 6 0M15 25c2-1 4-1 6 0" fill="none" stroke="#a8f0c4" stroke-width="1.4" stroke-linecap="round"/>`,
  monkey: `<circle cx="7" cy="19" r="5" fill="#c99a6e" ${so}/><circle cx="33" cy="19" r="5" fill="#c99a6e" ${so}/><circle cx="20" cy="19" r="13" fill="#7a5134" ${so}/><path d="M11 21c0-6 4-8 9-6 5-2 9 0 9 6 0 6-4 11-9 11s-9-5-9-11z" fill="#e3c08f" ${so}/>${eyes(19, 4.5)}<path d="M16 27c2 1.6 6 1.6 8 0" fill="none" ${so}/>`,
  moose: `<path d="M13 12C8 12 4 9 3 4l3 1 1-3 2 4 2-3 1 5M27 12c5 0 9-3 10-8l-3 1-1-3-2 4-2-3-1 5" fill="#d9b27a" ${so}/><path d="M12 13c0-3 4-5 8-5s8 2 8 5v10c0 6-3 10-8 10s-8-4-8-10z" fill="#8a5a36" ${so}/><ellipse cx="20" cy="29" rx="6" ry="4" fill="#6e4a2c" ${so}/>${eyes(18, 4.5)}<circle cx="18" cy="29" r=".9" fill="${O}"/><circle cx="22" cy="29" r=".9" fill="${O}"/>`,
  croc: `<path d="M6 22c0-6 5-10 14-10s14 4 14 10v6c0 3-2 5-6 5H12c-4 0-6-2-6-5z" fill="#5e9a4a" ${so}/><path d="M8 26h24" ${so}/><path d="M10 26l2 2 2-2 2 2 2-2 2 2 2-2 2 2 2-2 2 2 2-2" fill="#fff" stroke="${O}" stroke-width="1" stroke-linejoin="round"/><circle cx="13" cy="13" r="4" fill="#86c46a" ${so}/><circle cx="27" cy="13" r="4" fill="#86c46a" ${so}/><circle cx="13" cy="13" r="1.6" fill="${O}"/><circle cx="27" cy="13" r="1.6" fill="${O}"/>`,
  rhino: `<path d="M10 9l3 5M30 9l-3 5" ${so}/><path d="M9 16c0-5 5-8 11-8s11 3 11 8v8c0 6-5 10-11 10S9 30 9 24z" fill="#9a97a8" ${so}/><path d="M17 24l3-14 3 14z" fill="#e9e6ef" ${so}/>${eyes(19, 7, 1.5)}<circle cx="17" cy="29" r="1" fill="${O}"/><circle cx="23" cy="29" r="1" fill="${O}"/>`,
  bison: `<path d="M9 14C4 14 3 9 5 6c1 3 4 4 6 4M31 14c5 0 6-5 4-8-1 3-4 4-6 4" fill="#e9e6ef" ${so}/><path d="M9 14c0-5 5-7 11-7s11 2 11 7v9c0 7-5 11-11 11S9 30 9 23z" fill="#7a5134" ${so}/><path d="M11 12c3-3 15-3 18 0-2 3-16 3-18 0z" fill="#4e3322"/><ellipse cx="20" cy="28" rx="6" ry="4" fill="#5c3c26" ${so}/>${eyes(19, 5)}`,
  horse: `<path d="M13 6l2 5M27 6l-2 5" ${so}/><path d="M11 12c0-4 4-6 9-6s9 2 9 6l-2 16c-1 4-4 6-7 6s-6-2-7-6z" fill="#b8865a" ${so}/><path d="M17 5c-1 4 0 7 3 9 1-3 3-6 6-7-3-2-6-3-9-2z" fill="#4e3322" ${so}/><ellipse cx="20" cy="29" rx="5" ry="4" fill="#d9b27a" ${so}/>${eyes(17, 5, 1.6)}`,
  penguin: `<ellipse cx="20" cy="21" rx="13" ry="13" fill="#2c2a3a" ${so}/><path d="M11 22c0-6 4-9 9-9s9 3 9 9-4 10-9 10-9-4-9-10z" fill="#fff"/><path d="M15 23l5-2 5 2-5 4z" fill="#ff9a1f" ${so}/>${eyes(19, 4.5, 1.6)}`,
  lion: `<circle cx="20" cy="20" r="15" fill="#d98a2b" ${so}/><circle cx="20" cy="21" r="10" fill="#f2c14e" ${so}/><circle cx="12" cy="12" r="3" fill="#f2c14e" ${so}/><circle cx="28" cy="12" r="3" fill="#f2c14e" ${so}/>${eyes(19, 4, 1.5)}<path d="M18 24h4l-2 2z" fill="${O}"/><path d="M17 28c2 1 4 1 6 0" fill="none" ${so}/>`,
  moth: `<path d="M20 12c-4-8-15-8-15 0 0 6 7 9 15 9zM20 12c4-8 15-8 15 0 0 6-7 9-15 9z" fill="#9b8cf0" ${so}/><path d="M20 21c-4 2-11 4-11 9 0 4 7 3 11-3zM20 21c4 2 11 4 11 9 0 4-7 3-11-3z" fill="#f59ac4" ${so}/><circle cx="12" cy="13" r="2.4" fill="${G}"/><circle cx="28" cy="13" r="2.4" fill="${G}"/><rect x="18.5" y="10" width="3" height="20" rx="1.5" fill="${O}"/><path d="M19 10c-1-3-3-4-5-4M21 10c1-3 3-4 5-4" fill="none" ${so}/>`,
  chicken: `<path d="M16 8c0-3 2-4 4-2 1-2 4-2 4 1 2 0 3 2 1 3z" fill="${R}" ${so}/><ellipse cx="20" cy="22" rx="12" ry="12" fill="#fff4e6" ${so}/><path d="M16 23l4-3 4 3-4 3z" fill="#ff9a1f" ${so}/><path d="M19 26c-1 2 0 4 1 4s2-2 1-4" fill="${R}"/>${eyes(18, 5, 1.6)}`,
  hedgehog: `<path d="M4 26 6 18 3 14l6-1 1-6 5 3 5-5 5 5 5-3 1 6 6 1-3 4 2 8z" fill="#7a5134" ${so}/><ellipse cx="20" cy="25" rx="11" ry="9" fill="#e3c08f" ${so}/>${eyes(23, 4.5, 1.5)}<circle cx="20" cy="29" r="1.8" fill="${O}"/>`,
  pup: `<path d="M8 10c-3 3-3 11 1 14l4-11zM32 10c3 3 3 11-1 14l-4-11z" fill="#8a5a36" ${so}/><circle cx="20" cy="20" r="11" fill="#e3c08f" ${so}/><ellipse cx="20" cy="26" rx="6" ry="4.5" fill="#fff4e6" ${so}/>${eyes(18, 4.5)}${nose(24.5)}<path d="M20 28.5c-1 2 0 3.5 1 3.5s1.5-1.5 0-3.5" fill="${R}"/>`,
  cabbage: `<circle cx="20" cy="22" r="13" fill="#9ad66a" ${so}/><path d="M20 9v26M20 16c-4-3-9-3-12 1M20 16c4-3 9-3 12 1M20 25c-5-3-10-2-13 2M20 25c5-3 10-2 13 2" fill="none" stroke="#2f9e5a" stroke-width="1.6" stroke-linecap="round"/><path d="M10 10c3-4 7-5 10-5s7 1 10 5" fill="none" stroke="#5e9a4a" stroke-width="2.4" stroke-linecap="round"/>`,
  bat: `<path d="M20 15c-3-6-10-9-17-6 2 2 2 5 0 8 3-1 5 1 5 4 3-2 6-1 7 2zM20 15c3-6 10-9 17-6-2 2-2 5 0 8-3-1-5 1-5 4-3-2-6-1-7 2z" fill="#5c4a8a" ${so}/><path d="M15 10l2-4 1 5M25 10l-2-4-1 5" fill="#5c4a8a" ${so}/><circle cx="20" cy="18" r="6" fill="#7a68aa" ${so}/>${eyes(17, 2.4, 1.1)}<path d="M18.5 21l.6 1.6.6-1.6M20.3 21l.6 1.6.6-1.6" fill="#fff"/>`,
  dog: `<path d="M9 8c-4 2-5 10-2 14l5-9zM31 8c4 2 5 10 2 14l-5-9z" fill="#4e3322" ${so}/><circle cx="20" cy="20" r="11" fill="#c99a6e" ${so}/><circle cx="15" cy="17" r="3.6" fill="#7a5134"/><ellipse cx="20" cy="26" rx="6" ry="4.5" fill="#fff4e6" ${so}/>${eyes(18, 4.5)}${nose(24.5)}`,
};
