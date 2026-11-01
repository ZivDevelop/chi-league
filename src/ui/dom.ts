/**
 * Tiny DOM toolkit for the management UI: an element builder, HTML escaping,
 * number tick-ups, toasts and confetti. No framework — every screen is a
 * function that returns a fresh element, and the app re-renders on change.
 */

export const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | null | undefined>;

/** `h('div.card.big', { onclick }, child, …)`. Classes come from the dotted tag. */
export const h = (tag: string, attrs: Attrs | null = null, ...children: (Child | Child[])[]): HTMLElement => {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k === 'html') el.innerHTML = String(v);
      else if (k === 'class') el.className += ` ${v}`;
      else if (k === 'style') el.setAttribute('style', String(v));
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
};

/** Raw HTML into an element — only ever with escaped or literal content. */
export const raw = (html: string, tag = 'span'): HTMLElement => {
  const el = document.createElement(tag);
  el.innerHTML = html;
  return el;
};

export const fmt = (n: number): string => {
  const a = Math.abs(n);
  if (a >= 100000) return `${(n / 1000).toFixed(0)}k`;
  if (a >= 10000) return `${(n / 1000).toFixed(1)}k`;
  return Math.round(n).toLocaleString('en-US');
};

/** Animates the number in `el` from `from` to `to`. Calls `tick` on each step for sound. */
export const countUp = (el: HTMLElement, from: number, to: number, ms = 700, prefix = '', tick?: () => void): Promise<void> =>
  new Promise((resolve) => {
    const start = performance.now();
    let lastShown = from;
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      const v = Math.round(from + (to - from) * eased);
      if (v !== lastShown) { lastShown = v; tick?.(); }
      el.textContent = `${prefix}${fmt(v)}`;
      if (t < 1) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });

export const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

let toastRoot: HTMLElement | null = null;
export const toast = (text: string, tone: 'good' | 'bad' | 'info' = 'info', icon = ''): void => {
  if (!toastRoot) { toastRoot = h('div.toasts'); document.body.append(toastRoot); }
  const t = h(`div.toast.${tone}`, null, icon ? h('span.toast-icon', null, icon) : null, h('span', null, text));
  toastRoot.append(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3000);
};

/** A burst of confetti from the top of the screen. Pure DOM, cleaned up after. */
export const confetti = (count = 120, colors = ['#ffcf4a', '#ff6a3d', '#3fb6ff', '#8fe36b', '#f6f1e7']): void => {
  const layer = h('div.confetti');
  document.body.append(layer);
  for (let i = 0; i < count; i++) {
    const p = h('i');
    const x = Math.random() * 100;
    const drift = (Math.random() - 0.5) * 40;
    p.style.left = `${x}vw`;
    p.style.background = colors[i % colors.length];
    p.style.setProperty('--drift', `${drift}vw`);
    p.style.setProperty('--spin', `${(Math.random() - 0.5) * 1440}deg`);
    p.style.animationDelay = `${Math.random() * 0.5}s`;
    p.style.animationDuration = `${2.2 + Math.random() * 1.8}s`;
    if (Math.random() < 0.4) p.style.borderRadius = '50%';
    layer.append(p);
  }
  setTimeout(() => layer.remove(), 5000);
};

/** Modal sheet on top of everything. Returns a close function. */
export const modal = (content: HTMLElement, opts: { wide?: boolean; dismissable?: boolean; className?: string; onClose?: () => void } = {}): (() => void) => {
  const backdrop = h(`div.modal-backdrop${opts.className ? '.' + opts.className : ''}`);
  const sheet = h(`div.modal${opts.wide ? '.wide' : ''}`, null, content);
  backdrop.append(sheet);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdrop.classList.add('closing');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => backdrop.remove(), 180);
    opts.onClose?.();
  };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && opts.dismissable !== false) close(); };
  if (opts.dismissable !== false) {
    backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey);
  }
  document.body.append(backdrop);
  return close;
};

export const bar = (value: number, max = 100, cls = ''): HTMLElement => {
  const b = h(`div.meter${cls ? '.' + cls : ''}`);
  const fill = h('i');
  fill.style.setProperty('--v', String(Math.max(0, Math.min(1, value / max))));
  b.append(fill);
  return b;
};
