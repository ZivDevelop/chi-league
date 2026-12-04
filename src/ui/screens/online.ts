/**
 * Play Online: make or join a room by code (or an invite link), take a seat in
 * the lobby, pick an element, and the host starts the match. Empty seats are AI
 * benders unless the host turns AI off, which allows 1v1, 1v2 and so on.
 */
import { ABILITY_SLOTS, PLAYABLE_ELEMENTS, SLOT_KEYS, abilityById, slotOptions, type ElementId, type Loadout } from '@/data/elements';
import type { Engine } from '@/game/engine';
import { MatchView } from '@/game/match-view';
import { arenaStaples } from '@/net/online-loadout';
import { buildOnlineMatch } from '@/net/online-match';
import { Room, SEATS, type LobbyPlayer, type LobbyState } from '@/net/room';
import { h, modal, toast } from '../dom';
import { ELEMENT_COLOR, ELEMENT_ICON, ELEMENT_NAME } from '../portrait';
import { lobbyMusic, ui } from '../ui-sfx';

export interface OnlineHost {
  engine: Engine;
  root: HTMLElement;
  music(): boolean;
  /** Toggled around a live match, so the shell keeps its hands off. */
  setInMatch(on: boolean): void;
  /** Back to the title screen. */
  exit(): void;
}

const NAME_KEY = 'chi-online-name';
/** How hard a dropped guest tries to get back in before giving up. */
const RETRIES = 6;
const RETRY_MS = 3000;

const savedName = (): string => { try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; } };
const saveName = (n: string): void => { try { localStorage.setItem(NAME_KEY, n); } catch { /* private window */ } };
const randomName = (): string => `Bender${Math.floor(Math.random() * 900 + 100)}`;

/** The link that drops a friend straight into this room. */
const inviteLink = (code: string): string => `${location.origin}${location.pathname}?join=${code}`;

/** Keep ?join=CODE in a guest's address bar, so a refresh walks back into the room. */
const markUrl = (code: string | null): void => {
  const url = new URL(location.href);
  if (code) url.searchParams.set('join', code); else url.searchParams.delete('join');
  history.replaceState(null, '', url);
};

const copy = async (text: string): Promise<boolean> => {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* no clipboard permission */ }
  const box = h('textarea', { style: 'position:fixed;opacity:0' }) as HTMLTextAreaElement;
  box.value = text;
  document.body.append(box);
  box.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* old browser */ }
  box.remove();
  return ok;
};

/** The "Play Online" dialog: a name, then make a room or join one by code. With an invite code it joins at once. */
export const openOnline = (host: OnlineHost, invite?: string): void => {
  const name = h('input', { type: 'text', maxlength: 14, placeholder: 'Your name', value: savedName() }) as HTMLInputElement;
  const code = h('input', { type: 'text', maxlength: 5, placeholder: 'CODE', value: invite?.toUpperCase() ?? '', style: 'text-transform:uppercase;letter-spacing:4px;width:120px;text-align:center' }) as HTMLInputElement;
  const status = h('div.online-status');
  const buttons: HTMLButtonElement[] = [];
  const busy = (on: boolean, text = '') => { buttons.forEach((b) => { b.disabled = on; }); status.textContent = text; };
  const who = () => { const n = name.value.trim() || randomName(); saveName(name.value.trim()); return n; };
  const go = async (make: () => Promise<Room>, text: string) => {
    busy(true, text);
    try {
      const room = await make();
      close();
      ui.good();
      lobby(host, room, room.isHost ? null : who());
    } catch (e) {
      ui.bad();
      if (invite) markUrl(null);
      busy(false, e instanceof Error ? e.message : String(e));
    }
  };
  const create = h('button.btn.primary.big', { onclick: () => void go(() => Room.host(who()), 'Opening a room…') }, '🏟️ Create room') as HTMLButtonElement;
  const join = h('button.btn.big', {
    onclick: () => {
      if (code.value.trim().length < 4) { status.textContent = 'Type the room code your friend gave you.'; return; }
      void go(() => Room.join(code.value, who()), 'Joining…');
    },
  }, '🚪 Join') as HTMLButtonElement;
  buttons.push(create, join);
  code.addEventListener('keydown', (e) => { if (e.key === 'Enter') join.click(); });
  const close = modal(h('div', null,
    h('h2', null, '🌐 Play Online'),
    h('p.lead', null, 'Play with friends. Up to six players; AI benders can fill empty seats, or turn them off for 1v1s.'),
    h('div.field', null, h('label', null, 'Your name'), name),
    h('div.online-choices', null,
      h('div.online-choice', null, h('h3', null, 'Host'), h('p', null, 'Make a room and send the invite link to your friends.'), create),
      h('div.online-choice', null, h('h3', null, 'Join'), h('p', null, 'Got a code? Type it here.'), h('div.row', null, code, join))),
    status,
    h('div.modal-actions', null, h('button.btn.ghost', { onclick: () => { if (invite) markUrl(null); close(); } }, '↩ Back')),
  ));
  if (invite) join.click();
  else setTimeout(() => name.focus(), 50);
};

const moveNames = (element: ElementId, loadout: Loadout): string =>
  ABILITY_SLOTS.map((slot) => abilityById(element, loadout[slot])?.name).join(' · ');

const editMoves = (player: LobbyPlayer, equip: (draft: Loadout) => void, onClose: () => void): (() => void) => {
  const { element } = player;
  const draft = { ...(player.loadout ?? arenaStaples(element)) };
  const fields = ABILITY_SLOTS.map((slot) => {
    const options = slotOptions(element, slot);
    const picker = h('select', { id: `online-move-${slot}` },
      ...options.map((move) => h('option', { value: move.id }, move.name))) as HTMLSelectElement;
    const description = h('p.loadout-blurb', { id: `online-move-${slot}-description` });
    const details = h('p.loadout-stats');
    picker.setAttribute('aria-describedby', description.id);
    const display = () => {
      picker.value = draft[slot];
      const move = options.find((option) => option.id === draft[slot])!;
      description.textContent = move.blurb;
      details.textContent = slot === 'ultimate'
        ? `${move.castTime}s wind-up · Ultimate charge`
        : `${move.chiCost} chi · ${move.cooldown}s cooldown`;
    };
    picker.addEventListener('change', () => { draft[slot] = picker.value; display(); });
    display();
    return { picker, display, row: h('div.loadout-slot', null,
      h('label', { for: picker.id }, slot, h('kbd', null, SLOT_KEYS[slot])), picker, description, details) };
  });
  const reset = h('button.btn.ghost', { type: 'button', onclick: () => {
    Object.assign(draft, arenaStaples(element));
    fields.forEach((field) => field.display());
  } }, 'Use arena staples') as HTMLButtonElement;
  const save = h('button.btn.primary', { type: 'submit' }, 'Equip moves') as HTMLButtonElement;
  const form = h('form.online-loadout', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'online-loadout-title', onsubmit: (event) => {
    event.preventDefault();
    fields.forEach((field) => { field.picker.disabled = true; });
    reset.disabled = save.disabled = true;
    save.textContent = 'Equipping…';
    equip(draft);
  } },
  h('h2', { id: 'online-loadout-title' }, `${ELEMENT_NAME[element]} moves`),
  h('p.lead', null, 'Choose one move per slot. Close-range attacks may need an opponent near the center line.'),
  h('div.loadout-grid', null, ...fields.map((field) => field.row)),
  h('div.modal-actions', null, reset, h('button.btn.ghost', { type: 'button', onclick: () => close() }, 'Cancel'), save));
  const close = modal(form, { wide: true, className: 'online-loadout-backdrop', onClose });
  fields[0].picker.focus();
  return close;
};

/** The room: six seats, your element, and the host's Start button. `guestName` is set for guests, who reconnect on a drop. */
const lobby = (host: OnlineHost, room: Room, guestName: string | null): void => {
  let view: MatchView | null = null;
  let closeEditor: (() => void) | undefined;
  let requestedMoves: Loadout | undefined;
  const code = room.state.code;
  const unload = () => room.leave();
  window.addEventListener('beforeunload', unload);
  if (!room.isHost) markUrl(code);
  const leave = () => {
    closeEditor?.();
    room.onClose = () => undefined;
    room.leave();
    window.removeEventListener('beforeunload', unload);
    if (!room.isHost) markUrl(null);
    host.exit();
  };

  const render = (s: LobbyState) => {
    if (view) return;
    const me = room.me;
    const equipped = me?.loadout;
    const pending = requestedMoves;
    const confirmed = pending && equipped && ABILITY_SLOTS.every((slot) => equipped[slot] === pending[slot]);
    if (confirmed) closeEditor?.();
    const noAi = !!s.noAi;
    const seat = (i: number) => {
      const p = s.players.find((q) => q.seat === i);
      const mine = p && p.id === room.myId;
      if (!p) {
        return h('button.seat.empty', { onclick: () => { ui.soft(); room.pick(i, me?.element ?? 'fire'); }, title: 'Sit here' },
          h('span.seat-icon', null, noAi ? '⬜' : '🤖'), h('span.seat-name', null, noAi ? 'Empty seat' : 'AI bender'), h('span.seat-hint', null, 'Click to sit here'));
      }
      return h(`div.seat${mine ? '.me' : ''}`, {
        style: `--el:${ELEMENT_COLOR[p.element]}`, title: p.loadout ? moveNames(p.element, p.loadout) : undefined,
      },
        h('span.seat-icon', null, ELEMENT_ICON[p.element]),
        h('span.seat-name', null, p.name, p.id === s.hostId ? ' 👑' : '', mine ? ' (you)' : ''),
        h('span.seat-hint', null, ELEMENT_NAME[p.element]));
    };
    const side = (label: string, from: number) => h('div.lobby-side', null, h('h3', null, label), ...[0, 1, 2].map((k) => seat(from + k)));
    const picker = h('div.el-picks', null, ...PLAYABLE_ELEMENTS.map((e) => h(`button.btn.small${me?.element === e ? '.primary' : ''}`, {
      onclick: () => { ui.soft(); room.pick(me?.seat ?? 0, e); },
    }, `${ELEMENT_ICON[e]} ${ELEMENT_NAME[e]}`)));
    const edit = h('button.btn.small', { disabled: !me, onclick: () => {
      if (!me || closeEditor) return;
      ui.click();
      closeEditor = editMoves(me, (draft) => {
        requestedMoves = draft;
        room.equipMoves(me.element, draft);
      }, () => {
        closeEditor = undefined;
        requestedMoves = undefined;
        edit.focus();
      });
    } }, 'Edit moves');

    const link = inviteLink(s.code);
    const copyBtn = h('button.btn.primary', {
      onclick: async () => {
        const ok = await copy(link);
        if (ok) { ui.good(); copyBtn.textContent = '✅ Copied!'; setTimeout(() => { copyBtn.textContent = '🔗 Copy invite link'; }, 1600); } else { ui.bad(); toast('Could not copy. Select the link and copy it yourself.', 'bad'); }
      },
    }, '🔗 Copy invite link') as HTMLButtonElement;
    const linkBox = h('input.invite-url', { type: 'text', readonly: true, value: link, onclick: (e: Event) => (e.target as HTMLInputElement).select() });
    const invite = h('div.invite-row', null, linkBox, copyBtn);

    const aiToggle = room.isHost
      ? h(`button.btn.small${noAi ? '' : '.primary'}`, { onclick: () => { ui.soft(); room.setNoAi(!noAi); } }, `🤖 AI fills empty seats: ${noAi ? 'Off' : 'On'}`)
      : h('div.save-info', null, noAi ? '🤖 AI off: players only' : '🤖 AI benders fill empty seats');

    const sides = [0, 1].map((t) => s.players.filter((p) => (p.seat >= 3 ? 1 : 0) === t).length);
    const humans = s.players.length;
    const blocker = room.blocker;
    const label = noAi ? `▶ Start match (${sides[0]}v${sides[1]})` : `▶ Start match (${humans} player${humans === 1 ? '' : 's'} + ${SEATS - humans} AI)`;
    const startBtn = h('button.btn.primary.big', { onclick: () => { ui.good(); room.begin(); } }, label) as HTMLButtonElement;
    startBtn.disabled = !!blocker;

    host.root.className = '';
    host.root.replaceChildren(h('div.title.online-lobby', null,
      h('div.logo', null, h('span.l1', null, 'ROOM'), h('span.l2', null, s.code)),
      h('div.tag', null, room.isHost ? 'Send your friends the invite link. It opens the game and puts them straight in this room.' : 'You are in! Pick a seat and an element. The host starts the match.'),
      invite,
      h('div.lobby-teams', null, side('🏠 Home', 0), h('div.lobby-vs', null, 'VS'), side('✈️ Away', 3)),
      h('div.online-kit', null, h('div.field', null, h('label', null, 'Your element'), picker),
        edit, me && equipped ? h('p.online-equipped', null, moveNames(me.element, equipped)) : null),
      h('div.ai-row', null, aiToggle),
      h('div.menu', null,
        ...(room.isHost
          ? [startBtn, ...(blocker ? [h('div.online-status', null, blocker)] : [])]
          : [h('div.save-info', null, '⏳ Waiting for the host to start…')]),
        h('button.btn.ghost', { onclick: () => { ui.click(); leave(); } }, '↩ Leave room')),
      h('div.foot', null, 'Online · peer-to-peer · the host\'s connection runs the match'),
    ));
    if (confirmed) { edit.focus({ preventScroll: true }); ui.good(); }
  };

  const back = () => {
    view = null;
    host.setInMatch(false);
    if (host.music()) lobbyMusic.play();
    host.engine.dimmed = false;
    render(room.state);
  };

  /** A guest lost the host: keep trying to get back in. */
  const reconnect = (reason: string) => {
    let stopped = false;
    let tries = 0;
    const note = h('div.online-status', null, 'Trying again…');
    host.root.className = '';
    host.root.replaceChildren(h('div.title.online-lobby', null,
      h('div.logo', null, h('span.l1', null, 'ROOM'), h('span.l2', null, code)),
      h('div.tag', null, `📡 ${reason} Reconnecting…`),
      note,
      h('div.menu', null, h('button.btn.ghost', { onclick: () => { stopped = true; ui.click(); markUrl(null); host.exit(); } }, '↩ Leave')),
    ));
    const attempt = async () => {
      if (stopped) return;
      tries++;
      note.textContent = `Attempt ${tries} of ${RETRIES}…`;
      try {
        const next = await Room.join(code, guestName ?? randomName());
        if (stopped) { next.leave(); return; }
        ui.good();
        toast('Reconnected!', 'good', '📡');
        lobby(host, next, guestName);
      } catch (e) {
        if (stopped) return;
        const msg = e instanceof Error ? e.message : String(e);
        if (tries >= RETRIES) { toast(`Could not get back in: ${msg}`, 'bad', '📡'); markUrl(null); host.exit(); return; }
        note.textContent = `${msg} Retrying…`;
        setTimeout(() => void attempt(), RETRY_MS);
      }
    };
    setTimeout(() => void attempt(), 800);
  };

  room.onLobby = render;
  room.onStart = (start, rejoined) => {
    closeEditor?.();
    const { match, teams } = buildOnlineMatch(start);
    const seat = room.seat;
    const mine = (start.seats[seat]?.team ?? (seat >= 3 ? 1 : 0)) as 0 | 1;
    view?.dispose();
    host.setInMatch(true);
    lobbyMusic.stop();
    host.root.className = 'in-match';
    host.root.replaceChildren();
    host.engine.dimmed = false;
    view = new MatchView(host.engine, {
      match, mode: 'play', mine, teams, bench: [], speed: 1, net: room,
      onFinish: () => {
        const won = match.winner === mine;
        const wins = match.world.round.teamWins ?? [0, 0];
        if (won) ui.fanfare(); else ui.bad();
        toast(`${won ? 'Victory!' : 'Defeat.'} ${wins[0]} – ${wins[1]}`, won ? 'good' : 'bad', won ? '🏆' : '💧');
        if (room.isHost) room.backToLobby();
        back();
      },
    });
    if (rejoined) { view.jumpIn = true; view.skipPreshow?.(); toast('Back in the match! Catching up…', 'good', '📡'); }
  };
  room.onLobbyBack = () => {
    // The usual case: our view is finishing its own full-time. Otherwise the host cut the match short.
    if (!view || view.done) return;
    view.dispose();
    toast('The host ended the match.', 'info', '🏟️');
    back();
  };
  room.onClose = (reason) => {
    closeEditor?.();
    view?.dispose();
    view = null;
    host.setInMatch(false);
    window.removeEventListener('beforeunload', unload);
    host.engine.dimmed = false;
    if (!room.isHost && guestName !== null) { reconnect(reason); return; }
    toast(reason, 'bad', '📡');
    host.exit();
  };
  room.onDesync = (tick) => {
    console.warn(`online desync at tick ${tick}`);
    toast('Out of sync with the host — this match may look different for each player.', 'bad', '⚠️');
  };
  render(room.state);
  room.ready();
};
