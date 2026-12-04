/**
 * Play Online, through the Chi League game server: log in (or make an
 * account), then queue for ranked or unranked 3v3 (alone or in a party of up
 * to three), or make or join a custom room by code or invite link. Empty seats
 * are AI benders. The server runs every match; this screen only shows it.
 */
import { ABILITY_SLOTS, PLAYABLE_ELEMENTS, SLOT_KEYS, abilityById, slotOptions, type ElementId, type Loadout } from '@/data/elements';
import type { Engine } from '@/game/engine';
import { MatchView } from '@/game/match-view';
import { login, logout, register, savedSession, serverUrl } from '@/net/account';
import { arenaStaples } from '@/net/online-loadout';
import { buildOnlineMatch } from '@/net/online-match';
import type { LobbyState, MatchStart } from '@/net/protocol';
import { Room, SEATS } from '@/net/room';
import { h, modal, toast } from '../dom';
import { ELEMENT_COLOR, ELEMENT_ICON, ELEMENT_NAME } from '../portrait';
import { lobbyMusic, ui } from '../ui-sfx';
import { openProfile } from './profile';
import { openLeaderboard, rankBadge, rrBar, showResult } from './ranked';

export interface OnlineHost {
  engine: Engine;
  root: HTMLElement;
  music(): boolean;
  /** Toggled around a live match, so the shell keeps its hands off. */
  setInMatch(on: boolean): void;
  /** Back to the title screen. */
  exit(): void;
}

const ELEMENT_KEY = 'chi-online-element';
/** How hard a dropped player tries to get back in before giving up. */
const RETRIES = 8;
const RETRY_MS = 3000;
/** How long the result card waits for the server's verdict after the final whistle on screen. */
const RESULT_WAIT_MS = 6000;

const savedElement = (): ElementId => {
  try { const e = localStorage.getItem(ELEMENT_KEY) as ElementId | null; return e && PLAYABLE_ELEMENTS.includes(e) ? e : 'fire'; } catch { return 'fire'; }
};
const saveElement = (e: ElementId): void => { try { localStorage.setItem(ELEMENT_KEY, e); } catch { /* private window */ } };

/** The link that drops a friend straight into this room. */
const inviteLink = (code: string): string => `${location.origin}${location.pathname}?join=${code}`;

/** Keep ?join=CODE in the address bar while in a room, so a refresh walks back in. */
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

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// ---------------------------------------------------------------- entry --

/** The "Play Online" button (or an invite link): log in if needed, connect, and open the online hub. */
export const openOnline = (host: OnlineHost, invite?: string): void => {
  if (!serverUrl()) {
    const close = modal(h('div', null,
      h('h2', null, '🌐 Play Online'),
      h('p.lead', null, 'Online play is not set up for this copy of the game (no game server address was built in).'),
      h('div.modal-actions', null, h('button.btn.ghost', { onclick: () => { markUrl(null); close(); } }, '↩ Back'))));
    return;
  }
  if (!savedSession()) { authDialog(host, invite); return; }
  void connect(host, invite);
};

const connect = async (host: OnlineHost, invite?: string): Promise<void> => {
  const session = savedSession();
  if (!session) { authDialog(host, invite); return; }
  const wait = h('div.online-status', null, 'Connecting to the game server…');
  const close = modal(h('div', null, h('h2', null, '🌐 Play Online'), wait));
  try {
    const room = await Room.connect(session.token);
    close();
    ui.good();
    new Online(host, room, invite);
  } catch (e) {
    close();
    ui.bad();
    if (/log in/i.test(errText(e))) { await logout(); authDialog(host, invite, 'Your session ran out. Please log in again.'); return; }
    toast(errText(e), 'bad', '📡');
    if (invite) markUrl(null);
  }
};

/** Log in or make an account. Names are public; passwords are only ever sent to the game server. */
const authDialog = (host: OnlineHost, invite?: string, note?: string): void => {
  const name = h('input', { type: 'text', maxlength: 16, placeholder: 'Name (3–16 letters, numbers or _)', autocomplete: 'username', value: savedSession()?.name ?? '' }) as HTMLInputElement;
  const pass = h('input', { type: 'password', maxlength: 128, placeholder: 'Password (8+ characters)', autocomplete: 'current-password' }) as HTMLInputElement;
  const status = h('div.online-status', null, note ?? '');
  const buttons: HTMLButtonElement[] = [];
  const busy = (on: boolean, text = '') => { buttons.forEach((b) => { b.disabled = on; }); status.textContent = text; };
  const go = async (make: boolean) => {
    if (!name.value.trim() || !pass.value) { status.textContent = 'Type your name and password.'; return; }
    busy(true, make ? 'Making your account…' : 'Logging in…');
    try {
      await (make ? register(name.value.trim(), pass.value) : login(name.value.trim(), pass.value));
      close();
      void connect(host, invite);
    } catch (e) { ui.bad(); busy(false, errText(e)); }
  };
  const loginBtn = h('button.btn.primary', { type: 'submit' }, 'Log in') as HTMLButtonElement;
  const signupBtn = h('button.btn', { type: 'button', onclick: () => void go(true) }, 'Create account') as HTMLButtonElement;
  buttons.push(loginBtn, signupBtn);
  const form = h('form.online-auth', { onsubmit: (e: Event) => { e.preventDefault(); void go(false); } },
    h('h2', null, '🌐 Play Online'),
    h('p.lead', null, 'Log in to play ranked and unranked 3v3s, or make a room for friends. New here? Pick a name and password and create an account.'),
    h('div.field', null, h('label', null, 'Name'), name),
    h('div.field', null, h('label', null, 'Password'), pass),
    status,
    h('div.modal-actions', null,
      h('button.btn.ghost', { type: 'button', onclick: () => { if (invite) markUrl(null); close(); } }, '↩ Back'),
      signupBtn, loginBtn));
  const close = modal(form);
  setTimeout(() => (name.value ? pass : name).focus(), 50);
};

// ---------------------------------------------------------------- moves --

const moveNames = (element: ElementId, loadout: Loadout): string =>
  ABILITY_SLOTS.map((slot) => abilityById(element, loadout[slot])?.name).join(' · ');

const editMoves = (element: ElementId, current: Loadout | undefined, equip: (draft: Loadout) => void, onClose: () => void): (() => void) => {
  const draft = { ...(current ?? arenaStaples(element)) };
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

// --------------------------------------------------------------- online --

/** One connected session: the hub, a custom room's lobby, or a match. */
class Online {
  private view: MatchView | null = null;
  private screen: 'hub' | 'lobby' | 'match' = 'hub';
  private element = savedElement();
  private closeEditor: (() => void) | undefined;
  private requestedMoves: Loadout | undefined;
  private tickTimer = 0;
  private cooldownUntil = 0;
  /** Our seat and side in the running match. */
  private seated: { seat: number; mine: 0 | 1 } | null = null;
  private readonly unload = () => this.room.leave();

  constructor(private readonly host: OnlineHost, private readonly room: Room, invite?: string) {
    window.addEventListener('beforeunload', this.unload);
    if (room.profile.cooldownUntil) this.cooldownUntil = room.profile.cooldownUntil;
    room.onLobby = (s) => { if (this.screen !== 'match') { this.screen = 'lobby'; this.renderLobby(s); } };
    room.onStart = (start, rejoined) => this.startMatch(start, rejoined);
    room.onLobbyBack = () => {
      // The usual case: our view is finishing its own full time. Otherwise the match was cut short.
      if (!this.view || this.view.done) return;
      this.view.dispose();
      // A tab left in the background misses its own full time; the server's verdict still counts.
      if (this.room.lastResult && this.seated) this.finished(this.seated.seat, this.seated.mine);
      else { toast('The match ended.', 'info', '🏟️'); this.back(); }
    };
    room.onClose = (reason, retry) => this.lost(reason, retry);
    room.onDesync = (tick) => {
      console.warn(`online desync at tick ${tick}: resyncing onto the server's match`);
      toast('Out of sync with the server. Catching back up…', 'info', '📡');
    };
    room.onQueue = (_q, cooldown) => { if (cooldown) this.cooldownUntil = cooldown; if (this.screen === 'hub') this.renderHub(); };
    room.onParty = () => { if (this.screen === 'hub') this.renderHub(); };
    room.onRefuse = (reason) => { ui.bad(); toast(reason, 'bad', '⚠️'); };
    room.onResult = (_r, profile) => { if (profile.cooldownUntil) this.cooldownUntil = profile.cooldownUntil; };
    this.renderHub();
    room.ready();
    if (invite && !room.inMatch) void this.join(invite);
  }

  private leave(): void {
    this.closeEditor?.();
    clearInterval(this.tickTimer);
    this.room.onClose = () => undefined;
    this.room.leave();
    window.removeEventListener('beforeunload', this.unload);
    markUrl(null);
    this.host.exit();
  }

  private async join(code: string): Promise<void> {
    try { await this.room.joinRoom(code); ui.good(); } catch (e) { ui.bad(); toast(errText(e), 'bad', '🚪'); markUrl(null); this.renderHub(); }
  }

  // ------------------------------------------------------------- hub --

  private renderHub(): void {
    this.screen = 'hub';
    clearInterval(this.tickTimer);
    markUrl(null);
    const room = this.room;
    const p = room.profile;
    const q = room.queueState;
    const party = room.party;
    const leader = !party || party.leader === room.token;
    const loadout = room.presetFor(this.element);

    const picker = h('div.el-picks', null, ...PLAYABLE_ELEMENTS.map((e) => h(`button.btn.small${this.element === e ? '.primary' : ''}`, {
      disabled: !!q,
      onclick: () => { ui.soft(); this.element = e; saveElement(e); if (party) room.partyPick(e); this.renderHub(); },
    }, `${ELEMENT_ICON[e]} ${ELEMENT_NAME[e]}`)));
    const edit = h('button.btn.small', { disabled: !!q, onclick: () => {
      if (this.closeEditor) return;
      ui.click();
      this.closeEditor = editMoves(this.element, loadout, (draft) => {
        room.savePreset(this.element, draft);
        if (party) room.partyPick(this.element);
        this.closeEditor?.();
      }, () => { this.closeEditor = undefined; this.renderHub(); });
    } }, 'Edit moves');

    const cooling = this.cooldownUntil > Date.now();
    const queueBox = q
      ? h('div.queue-box.searching', null,
        h('div.queue-title', null, `${q.mode === 'ranked' ? '🏆 Ranked' : '⚔️ Unranked'} search`),
        h('div.queue-time', null, '0:00'),
        h('div.muted', null, `${q.searching} searching · party of ${q.partySize} · bots fill empty seats if it takes a while`),
        leader ? h('button.btn.ghost', { onclick: () => { ui.click(); room.unqueue(); } }, '✖ Cancel search') : h('div.muted', null, 'Your party leader started the search.'))
      : h('div.queue-box', null,
        h('button.btn.primary.big', { disabled: !leader || cooling, onclick: () => { ui.good(); room.queue('ranked', this.element); } }, '🏆 Play Ranked'),
        h('button.btn.big', { disabled: !leader || cooling, onclick: () => { ui.good(); room.queue('unranked', this.element); } }, '⚔️ Play Unranked'),
        !leader ? h('div.muted', null, 'Your party leader starts the search.') : null,
        cooling ? h('div.bad', null, `You left a match. You can search again at ${new Date(this.cooldownUntil).toLocaleTimeString()}.`) : null);

    const partyCode = h('input', { type: 'text', maxlength: 5, placeholder: 'CODE', style: 'text-transform:uppercase;letter-spacing:3px;width:96px;text-align:center' }) as HTMLInputElement;
    const partyBox = party
      ? h('div.online-choice', null,
        h('h3', null, `👥 Party ${party.code}`),
        h('p', null, 'Friends join with this code. You queue together, always on the same side.'),
        ...party.members.map((m) => h('div.party-member', { style: `--el:${ELEMENT_COLOR[m.element]}` },
          ELEMENT_ICON[m.element], ' ', m.name, m.id === party.leader ? ' 👑' : '', m.id === room.token ? ' (you)' : '')),
        h('div.row', null,
          h('button.btn.small', { onclick: async () => { const ok = await copy(party.code); toast(ok ? 'Party code copied.' : party.code, ok ? 'good' : 'info'); } }, '📋 Copy code'),
          h('button.btn.small.ghost', { disabled: !!q && !leader, onclick: () => { ui.click(); room.partyLeave(); } }, 'Leave party')))
      : h('div.online-choice', null,
        h('h3', null, '👥 Party'),
        h('p', null, 'Queue with up to two friends.'),
        h('button.btn', { disabled: !!q, onclick: () => { ui.soft(); room.partyCreate(this.element); } }, 'Create party'),
        h('div.row', null, partyCode, h('button.btn', { disabled: !!q, onclick: () => {
          if (partyCode.value.trim().length < 4) { toast('Type the party code.', 'info'); return; }
          room.partyJoin(partyCode.value, this.element);
        } }, 'Join')));

    const roomCode = h('input', { type: 'text', maxlength: 5, placeholder: 'CODE', style: 'text-transform:uppercase;letter-spacing:3px;width:96px;text-align:center' }) as HTMLInputElement;
    const joinRoom = () => {
      if (roomCode.value.trim().length < 4) { toast('Type the room code your friend gave you.', 'info'); return; }
      void this.join(roomCode.value);
    };
    roomCode.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); });
    const roomBox = h('div.online-choice', null,
      h('h3', null, '🏟️ Custom room'),
      h('p', null, 'Make a room and send friends the invite link. Pick seats, turn AI on or off.'),
      h('button.btn', { disabled: !!q || !!party, onclick: async () => {
        try { await room.createRoom(); ui.good(); } catch (e) { ui.bad(); toast(errText(e), 'bad'); }
      } }, 'Create room'),
      h('div.row', null, roomCode, h('button.btn', { disabled: !!q || !!party, onclick: joinRoom }, 'Join')));

    this.host.root.className = '';
    this.host.root.replaceChildren(h('div.title.online-lobby.online-hub', null,
      h('div.logo', null, h('span.l1', null, 'CHI LEAGUE'), h('span.l2', null, 'ONLINE')),
      h('div.hub-me', null,
        h('div.hub-name', null, `👤 ${p.name}`),
        rankBadge(p.rank, { big: true }), rrBar(p.rank),
        h('div.row', null,
          h('button.btn.small', { onclick: () => { ui.click(); void openProfile(); } }, '👤 Profile'),
          h('button.btn.small', { onclick: () => { ui.click(); void openLeaderboard(p.name); } }, '🏆 Leaderboard'),
          h('button.btn.small.ghost', { disabled: !!q, onclick: async () => { ui.click(); await logout(); this.leave(); } }, 'Log out'))),
      h('div.online-kit', null, h('div.field', null, h('label', null, 'Your element'), picker),
        edit, loadout ? h('p.online-equipped', null, moveNames(this.element, loadout)) : null),
      queueBox,
      h('div.online-choices', null, partyBox, roomBox),
      h('div.menu', null, h('button.btn.ghost', { onclick: () => { ui.click(); this.leave(); } }, '↩ Back to title')),
      h('div.foot', null, `Season ${p.season} · ${p.wins}W ${p.losses}L · matches run on the Chi League server`),
    ));
    if (q) {
      const clock = this.host.root.querySelector('.queue-time');
      const tick = () => {
        const s = Math.max(0, Math.floor((Date.now() - q.since) / 1000));
        if (clock) clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      };
      tick();
      this.tickTimer = window.setInterval(tick, 1000);
    }
  }

  // ----------------------------------------------------------- lobby --

  private renderLobby(s: LobbyState): void {
    if (this.view) return;
    clearInterval(this.tickTimer);
    const room = this.room;
    markUrl(s.code);
    const me = room.me;
    const equipped = me?.loadout;
    const pending = this.requestedMoves;
    const confirmed = pending && equipped && ABILITY_SLOTS.every((slot) => equipped[slot] === pending[slot]);
    if (confirmed) this.closeEditor?.();
    const noAi = !!s.noAi;
    const owner = room.isOwner;
    const seat = (i: number) => {
      const p = s.players.find((q) => q.seat === i);
      const mine = p && p.id === room.myId;
      if (!p) {
        return h('button.seat.empty', { onclick: () => { ui.soft(); room.pick(i, me?.element ?? this.element); }, title: 'Sit here' },
          h('span.seat-icon', null, noAi ? '⬜' : '🤖'), h('span.seat-name', null, noAi ? 'Empty seat' : 'AI bender'), h('span.seat-hint', null, 'Click to sit here'));
      }
      return h(`div.seat${mine ? '.me' : ''}`, {
        style: `--el:${ELEMENT_COLOR[p.element]}`, title: p.loadout ? moveNames(p.element, p.loadout) : undefined,
      },
        h('span.seat-icon', null, ELEMENT_ICON[p.element]),
        h('span.seat-name', null, p.name, p.id === s.hostId ? ' 👑' : '', mine ? ' (you)' : '', p.away ? ' (away)' : ''),
        h('span.seat-hint', null, ELEMENT_NAME[p.element]));
    };
    const side = (label: string, from: number) => h('div.lobby-side', null, h('h3', null, label), ...[0, 1, 2].map((k) => seat(from + k)));
    const picker = h('div.el-picks', null, ...PLAYABLE_ELEMENTS.map((e) => h(`button.btn.small${me?.element === e ? '.primary' : ''}`, {
      onclick: () => { ui.soft(); this.element = e; saveElement(e); room.pick(me?.seat ?? 0, e); },
    }, `${ELEMENT_ICON[e]} ${ELEMENT_NAME[e]}`)));
    const edit = h('button.btn.small', { disabled: !me, onclick: () => {
      if (!me || this.closeEditor) return;
      ui.click();
      this.closeEditor = editMoves(me.element, me.loadout, (draft) => {
        this.requestedMoves = draft;
        room.equipMoves(me.element, draft);
      }, () => {
        this.closeEditor = undefined;
        this.requestedMoves = undefined;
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

    const aiToggle = owner
      ? h(`button.btn.small${noAi ? '' : '.primary'}`, { onclick: () => { ui.soft(); room.setNoAi(!noAi); } }, `🤖 AI fills empty seats: ${noAi ? 'Off' : 'On'}`)
      : h('div.save-info', null, noAi ? '🤖 AI off: players only' : '🤖 AI benders fill empty seats');

    const sides = [0, 1].map((t) => s.players.filter((p) => (p.seat >= 3 ? 1 : 0) === t).length);
    const humans = s.players.length;
    const blocker = room.blocker;
    const label = noAi ? `▶ Start match (${sides[0]}v${sides[1]})` : `▶ Start match (${humans} player${humans === 1 ? '' : 's'} + ${SEATS - humans} AI)`;
    const startBtn = h('button.btn.primary.big', { onclick: () => { ui.good(); room.begin(); } }, label) as HTMLButtonElement;
    startBtn.disabled = !!blocker;

    this.host.root.className = '';
    this.host.root.replaceChildren(h('div.title.online-lobby', null,
      h('div.logo', null, h('span.l1', null, 'ROOM'), h('span.l2', null, s.code)),
      h('div.tag', null, owner ? 'Send your friends the invite link. It opens the game and puts them straight in this room.' : 'You are in! Pick a seat and an element. The room owner starts the match.'),
      h('div.invite-row', null, linkBox, copyBtn),
      h('div.lobby-teams', null, side('🏠 Home', 0), h('div.lobby-vs', null, 'VS'), side('✈️ Away', 3)),
      h('div.online-kit', null, h('div.field', null, h('label', null, 'Your element'), picker),
        edit, me && equipped ? h('p.online-equipped', null, moveNames(me.element, equipped)) : null),
      h('div.ai-row', null, aiToggle),
      h('div.menu', null,
        ...(owner
          ? [startBtn, ...(blocker ? [h('div.online-status', null, blocker)] : [])]
          : [h('div.save-info', null, '⏳ Waiting for the room owner to start…')]),
        h('button.btn.ghost', { onclick: () => { ui.click(); this.closeEditor?.(); room.leaveRoom(); this.renderHub(); } }, '↩ Leave room')),
      h('div.foot', null, 'Online · custom room · the Chi League server runs the match'),
    ));
    if (confirmed) { edit.focus({ preventScroll: true }); ui.good(); }
  }

  // ----------------------------------------------------------- match --

  private startMatch(start: MatchStart, rejoined: boolean): void {
    this.closeEditor?.();
    clearInterval(this.tickTimer);
    const room = this.room;
    const { match, teams } = buildOnlineMatch(start);
    const seat = room.seat;
    const mine = (start.seats[seat]?.team ?? (seat >= 3 ? 1 : 0)) as 0 | 1;
    this.seated = { seat, mine };
    this.view?.dispose();
    this.screen = 'match';
    room.lastResult = null;
    this.host.setInMatch(true);
    lobbyMusic.stop();
    this.host.root.className = 'in-match';
    this.host.root.replaceChildren();
    this.host.engine.dimmed = false;
    const view = new MatchView(this.host.engine, {
      match, mode: 'play', mine, teams, bench: [], speed: 1, net: room,
      onFinish: () => this.finished(seat, mine),
    });
    this.view = view;
    if (rejoined) { view.jumpIn = true; view.skipPreshow?.(); toast('Back in the match! Catching up…', 'good', '📡'); }
  }

  /** Full time on screen: show the server's verdict (it decides the result, not this screen), then go back. */
  private finished(seat: number, mine: 0 | 1): void {
    const room = this.room;
    const show = () => {
      const r = room.lastResult;
      if (!r) {
        toast('Match over. The server did not send a result.', 'info', '📡');
        this.back();
        return;
      }
      const won = r.result.winner === mine;
      if (won) ui.fanfare(); else ui.bad();
      room.profile = r.profile;
      this.back();
      showResult(r.result, r.profile, seat, () => { if (this.screen === 'hub') this.renderHub(); });
    };
    if (room.lastResult) { show(); return; }
    const until = performance.now() + RESULT_WAIT_MS;
    const wait = () => { if (room.lastResult || performance.now() > until || !room.open) show(); else setTimeout(wait, 200); };
    wait();
  }

  private back(): void {
    this.view = null;
    this.host.setInMatch(false);
    if (this.host.music()) lobbyMusic.play();
    this.host.engine.dimmed = false;
    if (this.room.state.code) { this.screen = 'lobby'; this.renderLobby(this.room.state); } else this.renderHub();
  }

  // --------------------------------------------------------- dropped --

  private lost(reason: string, retry: boolean): void {
    this.closeEditor?.();
    clearInterval(this.tickTimer);
    this.view?.dispose();
    this.view = null;
    this.host.setInMatch(false);
    window.removeEventListener('beforeunload', this.unload);
    this.host.engine.dimmed = false;
    if (!retry) {
      toast(reason, 'bad', '📡');
      markUrl(null);
      if (/log in/i.test(reason)) { void logout().then(() => authDialog(this.host)); return; }
      this.host.exit();
      return;
    }
    // Keep trying to get back in; the server keeps our seat (the AI covers meanwhile).
    let stopped = false;
    let tries = 0;
    const note = h('div.online-status', null, 'Trying again…');
    this.host.root.className = '';
    this.host.root.replaceChildren(h('div.title.online-lobby', null,
      h('div.logo', null, h('span.l1', null, 'CHI LEAGUE'), h('span.l2', null, 'ONLINE')),
      h('div.tag', null, `📡 ${reason} Reconnecting…`),
      note,
      h('div.menu', null, h('button.btn.ghost', { onclick: () => { stopped = true; ui.click(); markUrl(null); this.host.exit(); } }, '↩ Leave')),
    ));
    const code = this.room.state.code;
    const attempt = async () => {
      if (stopped) return;
      tries++;
      note.textContent = `Attempt ${tries} of ${RETRIES}…`;
      const session = savedSession();
      if (!session) { authDialog(this.host); return; }
      try {
        const next = await Room.connect(session.token);
        if (stopped) { next.leave(); return; }
        ui.good();
        toast('Reconnected!', 'good', '📡');
        new Online(this.host, next, code || undefined);
      } catch (e) {
        if (stopped) return;
        if (tries >= RETRIES) { toast(`Could not get back in: ${errText(e)}`, 'bad', '📡'); markUrl(null); this.host.exit(); return; }
        note.textContent = `${errText(e)} Retrying…`;
        setTimeout(() => void attempt(), RETRY_MS);
      }
    };
    setTimeout(() => void attempt(), 800);
  }
}
