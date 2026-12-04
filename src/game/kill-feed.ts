import { relationCss, type Relation } from '@/render/team-aura';

/** One side of a feed line: a name, and who they are to the viewer. */
export interface FeedParty { name: string; rel: Relation }

const LIFE_MS = 3200;
const MAX_LINES = 5;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The kill feed: knockouts as small lines in the top-right corner instead of
 * a card across the middle of the fight. Attacker, icon, victim, each name in
 * its relation colour (you, ally, enemy), newest on top, gone after ~3 s.
 */
export class KillFeed {
  readonly el: HTMLElement;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'kill-feed';
    this.el.setAttribute('aria-live', 'polite');
  }

  /** A knockout. `by` is null when nobody gets the credit (walked off, fell on their own). */
  push(by: FeedParty | null, icon: string, victim: FeedParty, note = ''): void {
    const line = document.createElement('div');
    const mine = by?.rel === 'self' || victim.rel === 'self';
    line.className = `kf-line${mine ? ' kf-you' : ''}${victim.rel === 'enemy' ? ' kf-good' : victim.rel !== 'none' ? ' kf-bad' : ''}`;
    const who = (p: FeedParty) => `<b class="kf-name kf-${p.rel}" style="--rc:${relationCss(p.rel, '#e9edf5')}">${esc(p.name)}</b>`;
    line.innerHTML = `${by ? who(by) : ''}<span class="kf-icon">${icon}</span>${who(victim)}${note ? `<span class="kf-note">${esc(note)}</span>` : ''}`;
    this.el.prepend(line);
    while (this.el.children.length > MAX_LINES) this.el.lastElementChild?.remove();
    setTimeout(() => {
      line.classList.add('out');
      setTimeout(() => line.remove(), 400);
    }, LIFE_MS);
  }

  clear(): void { this.el.replaceChildren(); }
}
