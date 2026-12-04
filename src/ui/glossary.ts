/**
 * Plain-language explanations for every bit of game jargon, in one place.
 * `info(term)` gives a small tappable "?" chip that opens the card, and
 * `term(term, label)` makes the label itself tappable. Both work on touch,
 * unlike hover-only `title` tooltips.
 */

import { h, modal } from './dom';
import { ui } from './ui-sfx';

export interface Entry { icon: string; name: string; text: string }

export const GLOSSARY = {
  ovr: { icon: '📊', name: 'OVR (overall rating)', text: 'One number for how good a bender is right now, from all their stats. Higher is better. A team\'s OVR is the average of its starting three.' },
  potential: { icon: '⭐', name: 'Potential (stars)', text: 'How good a bender can still become. More stars means they grow faster from training and matches. Young benders grow the most.' },
  quirks: { icon: '✨', name: 'Quirks', text: 'Personality traits that stay with a bender. Green quirks help, red ones hurt. Tap a quirk to see what it does.' },
  traits: { icon: '🧬', name: 'Traits and grades', text: 'Each bender has traits graded from F (weak) up to S (elite). A coach can raise a grade for coins and Training Points. Some pairs of traits combine into a bonus.' },
  trainingPoints: { icon: '💎', name: 'Training Points', text: 'Spend them on drills and on learning new moves. You get a fresh batch every week. Unspent points stop piling up at 9, so use them.' },
  skillPoints: { icon: '✦', name: 'Skill Points', text: 'Spend them on the Skill Tree for club-wide upgrades that last forever. Earned on match day: win +2, loss +1, promotion or trophy +3.' },
  hype: { icon: '📣', name: 'Hype', text: 'How excited the city is about your club. High hype grows your fan base faster. Wins and big moments raise it; losing streaks drain it.' },
  zones: { icon: '🗺️', name: 'Zones', text: 'Each side of the ring has three zones. Big hits knock a bender back a zone. Once pushed back you must stay in that deeper zone until the round ends. Get pushed off the back and you are out for the round.' },
  rounds: { icon: '🏆', name: 'How a match is won', text: 'Knock out the whole other team, or hold more ground when the clock runs out, to win a round. Rounds last 60 seconds and the first team to 4 rounds wins the match. If it is neck and neck at the bell, it goes to Sudden Death: the next team to gain ground wins. When both sides are down to one bender, it becomes a Clutch.' },
  clash: { icon: '⚔️', name: 'Clutch', text: 'When both teams are down to one bender, the round becomes a Clutch: both are patched up to at least half health, the zones stop mattering and a ring closes in on the middle of the deck. First knockout or ring-out wins the round.' },
  combos: { icon: '🤝', name: 'Team combos', text: 'Setup moves (Frost Line, Stone Shackle, Sky Hook, Searing Brand, and any freeze, root, launch, burn or soak) mark a foe. The bender who marked them presses R to call the combo: for a moment a teammate’s hit on that foe does about half again as much damage, and the right pairing sets off a reaction like Steam Burst or Shatter. Nobody can be locked twice in a row.' },
  promotion: { icon: '🚀', name: 'Promotion and relegation', text: 'Finish in the green zone to move up a league next season. Finish in the red zone and you drop down. The top 4 also play the playoffs for the trophy.' },
  difficulty: { icon: '🎚️', name: 'Play difficulty', text: 'Only matters when you play a match yourself. Story makes rival benders slower to react and less accurate; Hard makes them faster and sharper. Stats never change.' },
  botTier: { icon: '🎯', name: 'Opponent skill', text: 'How sharp the other team plays, from Practice up to Master. It comes from their stats and tactics, so stronger clubs read the game better.' },
  PIERCE: { icon: '🗡️', name: 'PIERCE', text: 'The shot goes through the first bender it hits and can hit the one behind too.' },
  BURST: { icon: '💥', name: 'BURST', text: 'Explodes on impact and hits everyone close by.' },
  BURN: { icon: '🔥', name: 'BURN', text: 'Sets the target on fire: they keep taking a little damage for a few seconds.' },
  ROOT: { icon: '🪨', name: 'ROOT', text: 'Holds the target in place for a moment. They can still attack but cannot move.' },
  SLOW: { icon: '🐌', name: 'SLOW', text: 'The target moves slower for a few seconds.' },
  FROST: { icon: '❄️', name: 'FROST', text: 'Chills the target: slower moves and slower attacks for a short time.' },
  LAUNCH: { icon: '🌪️', name: 'LAUNCH', text: 'Throws the target into the air. They can\'t act until they land.' },
  WALL: { icon: '🧱', name: 'WALL', text: 'Puts up a barrier that blocks shots for a while.' },
  HEAL: { icon: '💚', name: 'HEAL', text: 'Restores health.' },
  COMBO: { icon: '🔗', name: 'COMBO', text: 'Several hits in a row from one button press.' },
  CURVE: { icon: '↪️', name: 'CURVE', text: 'The shot bends in the air, so it can go around a bender in the way.' },
  LOB: { icon: '🏐', name: 'LOB', text: 'Arcs high and drops on the target, over anything in between.' },
  POOL: { icon: '🌊', name: 'POOL', text: 'Leaves a patch on the ground that hurts or slows anyone standing in it.' },
  CREEPS: { icon: '🐢', name: 'CREEPS', text: 'A slow shot. Easy to dodge alone, great for herding benders into other attacks.' },
  SPREAD: { icon: '🎆', name: 'SPREAD (×N)', text: 'Fires several shots at once in a fan.' },
} satisfies Record<string, Entry>;

export type Term = keyof typeof GLOSSARY;

/** Matches a move tag like "COMBO ×3" or "×5" to its entry. */
export const tagTerm = (tag: string): Term | null => {
  if (tag.startsWith('×')) return 'SPREAD';
  const word = tag.split(' ')[0];
  return word in GLOSSARY ? (word as Term) : null;
};

export const explain = (t: Term): void => explainEntry(GLOSSARY[t]);

/** Shows any entry, including ones built on the spot (a quirk, a trait). */
export const explainEntry = (e: Entry): void => {
  ui.click();
  const close = modal(h('div.gloss-card', null,
    h('div.gloss-icon', null, e.icon),
    h('h2', null, e.name),
    h('p', null, e.text),
    h('div.modal-actions', null, h('button.btn.primary', { onclick: () => close() }, 'Got it'))));
};

/** A small "?" chip that explains `t` when tapped. */
export const info = (t: Term): HTMLElement =>
  h('button.info-chip', { type: 'button', 'aria-label': `What is ${GLOSSARY[t].name}?`, onclick: (e: Event) => { e.stopPropagation(); explain(t); } }, '?');

/** Wraps an existing element (a tag, a pill) so tapping it explains `t`. */
export const explained = (t: Term, el: HTMLElement): HTMLElement => {
  el.classList.add('explained');
  el.setAttribute('role', 'button');
  el.setAttribute('tabindex', '0');
  el.addEventListener('click', (e) => { e.stopPropagation(); explain(t); });
  return el;
};
