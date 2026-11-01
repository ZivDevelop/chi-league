/**
 * Play Online: make or join a room by code, take a seat in a 3v3 lobby, pick
 * an element, and the host starts the match. Empty seats are AI benders.
 */
import type { ElementId } from '@/data/elements';
import type { Engine } from '@/game/engine';
import { MatchView } from '@/game/match-view';
import { buildOnlineMatch } from '@/net/online-match';
import { Room, SEATS, type LobbyState } from '@/net/room';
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

const PICKS: ElementId[] = ['fire', 'water', 'earth', 'air'];
const NAME_KEY = 'chi-online-name';

const savedName = (): string => { try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; } };
const saveName = (n: string): void => { try { localStorage.setItem(NAME_KEY, n); } catch { /* private window */ } };

/** The "Play Online" dialog: a name, then make a room or join one by code. */
export const openOnline = (host: OnlineHost): void => {
  const name = h('input', { type: 'text', maxlength: 14, placeholder: 'Your name', value: savedName() }) as HTMLInputElement;
  const code = h('input', { type: 'text', maxlength: 5, placeholder: 'CODE', style: 'text-transform:uppercase;letter-spacing:4px;width:120px;text-align:center' }) as HTMLInputElement;
  const status = h('div.online-status');
  const buttons: HTMLButtonElement[] = [];
  const busy = (on: boolean, text = '') => { buttons.forEach((b) => { b.disabled = on; }); status.textContent = text; };
  const who = () => { const n = name.value.trim() || `Bender${Math.floor(Math.random() * 900 + 100)}`; saveName(name.value.trim()); return n; };
  const go = async (make: () => Promise<Room>, text: string) => {
    busy(true, text);
    try {
      const room = await make();
      close();
      ui.good();
      lobby(host, room);
    } catch (e) {
      ui.bad();
      busy(false, e instanceof Error ? e.message : String(e));
    }
  };
  const create = h('button.btn.primary.big', { onclick: () => void go(() => Room.host(who()), 'Opening a room…') }, '🏟️ Create room') as HTMLButtonElement;
  const join = h('button.btn.big', {
    onclick: () => {
      if (code.value.trim().length < 4) { status.textContent = 'Type the room code your friend gave you.'; return; }
      void go(() => Room.join(code.value, who()), 'Joining…');
    },
  }, 'Join →') as HTMLButtonElement;
  buttons.push(create, join);
  code.addEventListener('keydown', (e) => { if (e.key === 'Enter') join.click(); });
  const close = modal(h('div', null,
    h('h2', null, '🌐 Play Online'),
    h('p.lead', null, '3v3 with friends. Up to six players; AI benders fill any empty seat.'),
    h('div.field', null, h('label', null, 'Your name'), name),
    h('div.online-choices', null,
      h('div.online-choice', null, h('h3', null, 'Host'), h('p', null, 'Make a room and send the code to your friends.'), create),
      h('div.online-choice', null, h('h3', null, 'Join'), h('p', null, 'Got a code? Type it here.'), h('div.row', null, code, join))),
    status,
    h('div.modal-actions', null, h('button.btn.ghost', { onclick: () => close() }, 'Back')),
  ));
  setTimeout(() => name.focus(), 50);
};

/** The room: six seats, your element, and the host's Start button. */
const lobby = (host: OnlineHost, room: Room): void => {
  let view: MatchView | null = null;
  const leave = () => { room.onClose = () => undefined; room.leave(); window.removeEventListener('beforeunload', unload); host.exit(); };
  const unload = () => room.leave();
  window.addEventListener('beforeunload', unload);

  const render = (s: LobbyState) => {
    if (view) return;
    const me = room.me;
    const seat = (i: number) => {
      const p = s.players.find((q) => q.seat === i);
      const mine = p && p.id === room.myId;
      if (!p) {
        return h('button.seat.empty', { onclick: () => { ui.soft(); room.pick(i, me?.element ?? 'fire'); }, title: 'Sit here' },
          h('span.seat-icon', null, '🤖'), h('span.seat-name', null, 'AI bender'), h('span.seat-hint', null, 'Click to sit here'));
      }
      return h(`div.seat${mine ? '.me' : ''}`, { style: `--el:${ELEMENT_COLOR[p.element]}` },
        h('span.seat-icon', null, ELEMENT_ICON[p.element]),
        h('span.seat-name', null, p.name, p.id === s.hostId ? ' 👑' : '', mine ? ' (you)' : ''),
        h('span.seat-hint', null, ELEMENT_NAME[p.element]));
    };
    const side = (label: string, from: number) => h('div.lobby-side', null, h('h3', null, label), ...[0, 1, 2].map((k) => seat(from + k)));
    const picker = h('div.el-picks', null, ...PICKS.map((e) => h(`button.btn.small${me?.element === e ? '.primary' : ''}`, {
      onclick: () => { ui.soft(); room.pick(me?.seat ?? 0, e); },
    }, `${ELEMENT_ICON[e]} ${ELEMENT_NAME[e]}`)));
    const humans = s.players.length;
    host.root.className = '';
    host.root.replaceChildren(h('div.title.online-lobby', null,
      h('div.logo', null, h('span.l1', null, 'ROOM'), h('span.l2', null, s.code)),
      h('div.tag', null, room.isHost ? 'Send this code to your friends. They open the game, click 🌐 Play Online and type it in.' : 'You are in! Pick a seat and an element. The host starts the match.'),
      h('div.lobby-teams', null, side('🏠 Home', 0), h('div.lobby-vs', null, 'VS'), side('✈️ Away', 3)),
      h('div.field', null, h('label', null, 'Your element'), picker),
      h('div.menu', null,
        room.isHost
          ? h('button.btn.primary.big', { onclick: () => { ui.good(); room.begin(); } }, `▶ Start match (${humans} player${humans === 1 ? '' : 's'} + ${SEATS - humans} AI)`)
          : h('div.save-info', null, '⏳ Waiting for the host to start…'),
        h('button.btn.ghost', { onclick: () => { ui.click(); leave(); } }, 'Leave room')),
      h('div.foot', null, 'Online · peer-to-peer · the host\'s connection runs the match'),
    ));
  };

  const back = () => {
    view = null;
    host.setInMatch(false);
    if (host.music()) lobbyMusic.play();
    host.engine.dimmed = false;
    render(room.state);
  };

  room.onLobby = render;
  room.onStart = (start) => {
    const { match, teams } = buildOnlineMatch(start);
    const seat = room.seat;
    const mine = (seat >= 3 ? 1 : 0) as 0 | 1;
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
  };
  room.onLobbyBack = () => {
    // The usual case: our view is finishing its own full-time. Otherwise the host cut the match short.
    if (!view || view.done) return;
    view.dispose();
    toast('The host ended the match.', 'info', '🏟️');
    back();
  };
  room.onClose = (reason) => {
    view?.dispose();
    view = null;
    host.setInMatch(false);
    window.removeEventListener('beforeunload', unload);
    toast(reason, 'bad', '📡');
    host.exit();
  };
  room.onDesync = (tick) => {
    console.warn(`online desync at tick ${tick}`);
    toast('Out of sync with the host — this match may look different for each player.', 'bad', '⚠️');
  };
  render(room.state);
};
