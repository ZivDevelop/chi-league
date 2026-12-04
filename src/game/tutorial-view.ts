/**
 * The first-run tutorial: the player learns every move of each element on a
 * training dummy before founding a club. A bare 1v1 duel world, not a LeagueMatch: no rounds,
 * zones or broadcast, just the real sim, effects and shoulder camera, so every
 * hit feels the way it will in a match.
 *
 * After the four elements comes TEAM PLAY: the five-press string, a setup move
 * (Frost Line), Call Combo with a scripted teammate who cashes it in, and what
 * a Clutch is. Those lessons use a third fighter: the ally, on the player's team.
 */
import { FIGHTER } from '@/data/arena';
import type { Appearance } from '@/data/appearance';
import { REACTIONS } from '@/data/combos';
import { ABILITY_SLOTS, SLOT_KEYS, abilityOf, type AbilityDef, type AbilitySlot, type ElementId } from '@/data/elements';
import { BUTTON, emptyCommand, type InputCommand } from '@/input/command';
import { aimConvergence } from '@/render/camera';
import { FighterView } from '@/render/fighter-view';
import { createFighter, resetForRound } from '@/sim/fighter';
import { TICK_DT, ticks, type SimEvent, type WorldState } from '@/sim/types';
import { dirToYaw } from '@/sim/vec';
import { createWorld, step } from '@/sim/world';
import { controlsCard } from '@/ui/controls';
import { h } from '@/ui/dom';
import { ELEMENT_COLOR, ELEMENT_ICON, ELEMENT_NAME } from '@/ui/portrait';
import { ui } from '@/ui/ui-sfx';
import type { Engine, FrameOwner } from './engine';

export interface TutorialOptions {
  /** Finished or skipped: either way the tutorial is over. */
  onFinish(): void;
}

const STAGES: { element: ElementId; line: string }[] = [
  { element: 'fire', line: 'Fast and fierce. Jabs, bolts and a burn that keeps on hurting.' },
  { element: 'water', line: 'Flowing whips and freezing splashes that slow them down.' },
  { element: 'earth', line: 'Heavy rocks and walls. Slow to swing, brutal when it lands.' },
  { element: 'air', line: 'Quick gusts that shove them around. Push them off the edge!' },
];
/** Hits (or uses, for moves that don't hurt) each move asks for. */
const GOAL: Record<AbilitySlot, number> = { primary: 2, secondary: 1, utility: 1, ultimate: 1 };
const SLOT_ROLE: Record<AbilitySlot, string> = { primary: 'Main attack', secondary: 'Second attack', utility: 'Special move', ultimate: 'Ultimate' };
/** Moves you hold down rather than tap. */
const HELD = new Set<AbilityDef['kind']>(['channel', 'selfHeal', 'guard']);
/** Casts without a hit before a move counts anyway: nobody gets stuck on a whiff. */
const GIVE_UP = 4;
const PLAYER = 0;
const DUMMY = 1;
const ALLY = 2;

/** The team-play lessons, taught after every element's moves. */
type TeamLesson = 'string' | 'setup' | 'call' | 'clutch';
const TEAM_LESSONS: { id: TeamLesson; key: string; name: string; role: string; blurb: string; goal: number }[] = [
  { id: 'string', key: 'L-Click', name: 'The Five-Hit String', role: 'Combo',
    blurb: 'Keep tapping your main attack in rhythm: jab, snap kick, cross, spinning kick, then a big finisher. Wait too long and it starts over.', goal: 5 },
  { id: 'setup', key: 'E', name: 'Frost Line', role: 'Setup move',
    blurb: 'Setup moves barely hurt. They lock a foe in place so your team can punish them. Frost Line runs along the ground and freezes the first foe it reaches. Don\'t bend while you hold the ice.', goal: 1 },
  { id: 'call', key: 'R', name: 'Call Combo', role: 'Team combo',
    blurb: 'While your setup holds, press R. Your teammate sees the call and hits the target for bonus damage, with a reaction for the pair: fire on ice is a Steam Burst. When a teammate calls, you cash it in the same way.', goal: 1 },
  { id: 'clutch', key: 'Enter', name: 'The Clutch', role: 'Match rule',
    blurb: 'When each team is down to its last bender, the round turns into a Clutch 1v1. The ring closes in over 20 seconds, both of you heal to at least half health, and the first knockout or ring-out takes the round. First team to 4 rounds wins.', goal: 1 },
];
/** Which tray slot each team lesson lights up. */
const TEAM_FOCUS: Record<TeamLesson, string> = { string: 'primary', setup: 'utility', call: 'call', clutch: '' };
/** Freezes and calls that never paid off before the lesson lets you move on anyway. */
const TEAM_GIVE_UP = 4;
/** Primary presses before the string lesson counts anyway. */
const STRING_GIVE_UP = 20;
/** Where the ally stands, beside the player, with a clear line to the dummy. */
const ALLY_HOME = { x: -2.8, z: -1.5 };
/** Team play starts in whip range of the dummy: the water string is close work. */
const TEAM_HOME = { x: 0, z: -0.5 };
/** Close enough that the first shot lands, far enough to see it fly. */
const DUMMY_HOME = { x: 0, z: 3 };
/** Mouse buttons spelled out on the ability tray. */
const TRAY_KEY: Record<string, string> = { LMB: 'L-Click', RMB: 'R-Click' };
const keyOf = (slot: AbilitySlot): string => TRAY_KEY[SLOT_KEYS[slot]] ?? SLOT_KEYS[slot];
/** Straw hat and sackcloth: unmistakably not a bender. */
const DUMMY_LOOK: Appearance = { outfit: 'wanderer', skin: '#d8b26a', armor: '#8a7a5c', cloth: '#c9a86a', trim: '#5a4a32', crest: false };

export class TutorialView implements FrameOwner {
  private readonly world: WorldState;
  private readonly views: FighterView[] = [];
  private readonly previous = [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }];
  private readonly hud: HTMLElement;
  private readonly card: HTMLElement;
  private readonly tray: HTMLElement;
  private readonly cross: HTMLElement;
  private gate: HTMLElement | null = null;
  private stage = -1;
  private lesson = 0;
  private progress = 0;
  private tries = 0;
  private lastSlot: AbilitySlot | null = null;
  private lastCastAt = 0;
  private advancing = false;
  private started = false;
  private disposed = false;
  private accumulator = 0;
  private rigYaw = 0;
  private timer = 0;
  /** The team-play lessons are running (after every element). */
  private team = false;
  /** The ally keeps firing at the called target until this tick. */
  private allyFireUntil = 0;
  /** String lesson: the furthest press of the current string that landed. */
  private stringBest = 0;
  private pressCount = 0;
  private readonly onKey: (e: KeyboardEvent) => void;
  private readonly onLock: () => void;
  private readonly onNoInput: () => void;

  constructor(private readonly engine: Engine, private readonly opts: TutorialOptions) {
    this.world = createWorld({ elements: [STAGES[0].element, 'earth'] });
    // No intro, no clock: the fight is always on.
    this.world.round.phase = 'fight';
    this.world.round.clock = ticks(60 * 60);

    this.cross = h('div.crosshair');
    this.tray = h('div.tray');
    this.card = h('div.tut-card');
    this.hud = h('div#hud.tut-hud', null, this.cross, this.tray, this.card,
      h('button.btn.small.tut-skip', { onclick: (e: Event) => { e.stopPropagation(); this.finish(); } }, 'Skip tutorial ⏭'));
    this.hud.id = 'hud';
    document.body.append(this.hud);

    this.onLock = () => this.lockChanged();
    this.onNoInput = () => this.showGate(true);
    this.onKey = (e) => { if (e.code === 'Enter' && this.team && this.teamLesson()?.id === 'clutch' && !this.advancing) this.count(true); };
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('pointerlockchange', this.onLock);
    window.addEventListener('gameinputunavailable', this.onNoInput);

    this.views[DUMMY] = this.makeView(DUMMY);
    this.resetDummy();
    // Dev: ?tutteam starts at the team-play lessons.
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('tutteam')) {
      this.stage = STAGES.length - 1;
      (window as unknown as { __tut: unknown }).__tut = this;
    }
    this.nextStage();

    engine.camera.reset();
    engine.camera.camera.fov = 62;
    engine.camera.camera.updateProjectionMatrix();
    engine.stage.setCrowd(0.35);
    engine.sfx.startAmbience();
    engine.owner = this;
    // Hold the picture until the shaders are built, as a match does.
    engine.warming = true;
    const ready = () => { engine.warming = false; };
    setTimeout(() => { if (!this.disposed) void engine.warmUp().then(ready); }, 30);
    setTimeout(ready, 2500);
    this.showGate(false);
  }

  private makeView(i: number): FighterView {
    const f = this.world.fighters[i];
    const view = i === DUMMY
      ? new FighterView(f, DUMMY_LOOK, 0x8a7a5c)
      : i === ALLY
        ? new FighterView(f, { outfit: 'pro', skin: '#c68642', armor: ELEMENT_COLOR[f.element], cloth: '#1d1a2b', trim: '#ffffff', crest: false }, 0x2f7de1)
      : new FighterView(f, { outfit: 'pro', skin: '#e0ac69', armor: ELEMENT_COLOR[f.element], cloth: '#1d1a2b', trim: '#ffffff', crest: false }, 0x2f7de1);
    this.engine.stage.shakeRoot.add(view.group);
    view.snapTo(f.pos.x, f.pos.z);
    this.previous[i] = { x: f.pos.x, z: f.pos.z };
    return view;
  }

  // ----------------------------------------------------------- stages --

  private nextStage(): void {
    this.stage += 1;
    if (this.stage === STAGES.length) { this.startTeam(); return; }
    if (this.stage > STAGES.length) { this.showDone(); return; }
    const { element } = STAGES[this.stage];
    // Same world, new bender: projectile ids keep counting, so effects never mix up.
    const old = this.views[PLAYER];
    if (old) { this.engine.stage.shakeRoot.remove(old.group); old.dispose(); }
    const f = createFighter(PLAYER, element);
    resetForRound(f, this.world.tick);
    this.world.fighters[PLAYER] = f;
    this.views[PLAYER] = this.makeView(PLAYER);
    this.engine.input.setYaw(f.yaw);
    this.rigYaw = f.yaw;
    this.tray.replaceChildren(...ABILITY_SLOTS.map((slot) =>
      h('div.slot.ready', { 'data-slot': slot }, h('span.k', null, keyOf(slot)), h('span.nm', null, abilityOf(f, slot).name))));
    this.hud.style.setProperty('--el', ELEMENT_COLOR[element]);
    this.lesson = -1;
    this.nextLesson();
  }

  /** One move at a time: L-Click, R-Click, E, then Q. */
  private nextLesson(): void {
    this.lesson += 1;
    this.progress = 0;
    this.tries = 0;
    this.advancing = false;
    if (this.lesson >= (this.team ? TEAM_LESSONS.length : ABILITY_SLOTS.length)) { this.nextStage(); return; }
    // Every move starts with the dummy back on its spot, not wherever the last one threw it.
    this.resetDummy();
    this.stringBest = 0;
    this.pressCount = 0;
    this.allyFireUntil = 0;
    if (this.team) {
      // No waiting out the last lesson's Frost Line or call cooldown.
      const me = this.world.fighters[PLAYER];
      me.cooldowns = {};
      me.callReadyAt = 0;
    }
    const focus = this.team ? TEAM_FOCUS[TEAM_LESSONS[this.lesson].id] : this.slot();
    this.tray.querySelectorAll<HTMLElement>('.slot').forEach((el) => el.classList.toggle('tut-focus', el.dataset.slot === focus));
    this.drawCard();
  }

  /**
   * Team play: the player becomes a water bender holding Frost Line, and a fire
   * bender joins on their side. The ally only moves when the player calls.
   */
  private startTeam(): void {
    this.team = true;
    const w = this.world;
    const old = this.views[PLAYER];
    if (old) { this.engine.stage.shakeRoot.remove(old.group); old.dispose(); }
    const me = createFighter(PLAYER, 'water', { utility: 'frost_line' });
    me.team = 0;
    resetForRound(me, w.tick);
    me.pos.x = TEAM_HOME.x;
    me.pos.z = TEAM_HOME.z;
    me.previousPos = { ...me.pos };
    w.fighters[PLAYER] = me;
    this.views[PLAYER] = this.makeView(PLAYER);
    w.fighters[DUMMY].team = 1;
    const ally = createFighter(ALLY, 'fire');
    ally.team = 0;
    w.fighters[ALLY] = ally;
    this.homeAlly();
    this.views[ALLY] = this.makeView(ALLY);
    this.engine.input.setYaw(me.yaw);
    this.rigYaw = me.yaw;
    this.tray.replaceChildren(
      ...ABILITY_SLOTS.map((slot) => h('div.slot.ready', { 'data-slot': slot }, h('span.k', null, keyOf(slot)), h('span.nm', null, abilityOf(me, slot).name))),
      h('div.slot.ready', { 'data-slot': 'call' }, h('span.k', null, 'R'), h('span.nm', null, 'Call Combo')));
    this.hud.style.setProperty('--el', ELEMENT_COLOR.water);
    this.lesson = -1;
    this.nextLesson();
  }

  private teamLesson() { return this.team ? TEAM_LESSONS[this.lesson] : undefined; }

  private homeAlly(): void {
    const a = this.world.fighters[ALLY];
    if (!a) return;
    resetForRound(a, this.world.tick);
    a.state = 'idle';
    a.falling = false;
    a.pos.x = ALLY_HOME.x;
    a.pos.z = ALLY_HOME.z;
    a.previousPos = { ...a.pos };
    this.previous[ALLY] = { ...ALLY_HOME };
    this.views[ALLY]?.snapTo(a.pos.x, a.pos.z);
  }

  /** The scripted teammate: answers a call by firing at the target, and otherwise waits. */
  private allyCommand(): InputCommand {
    const cmd = emptyCommand();
    const w = this.world;
    const a = w.fighters[ALLY];
    if (!a) return cmd;
    const d = w.fighters[DUMMY];
    cmd.aimYaw = dirToYaw({ x: d.pos.x - a.pos.x, z: d.pos.z - a.pos.z });
    // Tap, don't hold: each new press is the next step of the string.
    if (w.tick < this.allyFireUntil && w.tick % 12 < 3) cmd.buttons |= BUTTON.primary;
    return cmd;
  }

  private slot(): AbilitySlot { return ABILITY_SLOTS[this.lesson]; }
  private move(): AbilityDef { return abilityOf(this.world.fighters[PLAYER], this.slot()); }
  /** Heals, walls and shields can't be proven on a dummy's health bar: using them is enough. */
  private hurts(): boolean { const d = this.move(); return d.damage > 0 || !!d.studioHits?.length; }

  private drawCard(): void {
    const tl = this.teamLesson();
    if (tl) {
      const goalText = this.advancing ? 'Nice!'
        : tl.id === 'string' ? 'Press L-Click 5 times in a row and land the finisher'
          : tl.id === 'setup' ? 'Press E to freeze the dummy'
            : tl.id === 'call' ? 'Freeze the dummy (E), then press R while it\'s frozen'
              : 'Press Enter to finish';
      this.card.replaceChildren(
        h('div.tut-step', null, `🤝 Team play · lesson ${this.lesson + 1}/${TEAM_LESSONS.length}`),
        h('div.tut-title', null, h('span.tut-key', null, tl.key), ` ${tl.name}`),
        h('div.tut-role', null, tl.role),
        h('p', null, tl.blurb),
        h('p.tut-goal', null, goalText),
        ...(tl.goal > 1 ? [h('div.tut-pips', null, ...Array.from({ length: tl.goal }, (_, i) => h(`i${i < this.progress ? '.on' : ''}`)))] : []));
      return;
    }
    const { element, line } = STAGES[this.stage];
    const slot = this.slot();
    const def = this.move();
    const key = keyOf(slot);
    const goal = GOAL[slot];
    const times = goal > 1 ? ` ${goal} times` : '';
    const press = HELD.has(def.kind) ? `Hold ${key}` : `Press ${key}`;
    this.card.replaceChildren(
      h('div.tut-step', null, `${ELEMENT_ICON[element]} ${ELEMENT_NAME[element]} · element ${this.stage + 1}/${STAGES.length} · move ${this.lesson + 1}/${ABILITY_SLOTS.length}`),
      ...(this.lesson === 0 ? [h('p.tut-el', null, line)] : []),
      h('div.tut-title', null, h('span.tut-key', null, key), ` ${def.name}`),
      h('div.tut-role', null, SLOT_ROLE[slot]),
      h('p', null, def.blurb),
      h('p.tut-goal', null, this.advancing ? 'Nice!' : this.hurts() ? `${press} and hit the dummy${times}` : `${press} to try it${times}`),
      h('div.tut-pips', null, ...Array.from({ length: goal }, (_, i) => h(`i${i < this.progress ? '.on' : ''}`))));
  }

  private showDone(): void {
    this.started = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.gate?.remove();
    this.card.remove();
    this.tray.remove();
    this.cross.remove();
    this.hud.querySelector('.tut-skip')?.remove();
    ui.fanfare();
    this.gate = h('div.hint.tut-gate', null,
      h('div.tut-title', null, '🏆 You\'re ready!'),
      h('p', null, 'You have tried every move of all four elements and the team plays. In a real match you lead a team of three, and the AI plays whoever you don\'t: freeze, call, and let them cash it in.'),
      h('button.btn.primary.big', { onclick: (e: Event) => { e.stopPropagation(); this.finish(); } }, 'Now found your club →'));
    this.hud.append(this.gate);
  }

  // ------------------------------------------------------------- input --

  private showGate(failed: boolean): void {
    if (this.stage > STAGES.length) return;
    this.gate?.remove();
    this.card.hidden = true;
    this.gate = h('div.hint.tut-gate', null,
      h('div.tut-title', null, failed ? 'Mouse capture blocked' : this.stage === 0 && !this.started ? '🎯 Training Dummy' : '⏸ Paused'),
      h('p', null, 'Learn every move of all four elements on a dummy, then the team plays: combos, setups, Call Combo and the Clutch. It won\'t fight back.'),
      controlsCard(),
      h('div.row', { style: 'justify-content:center;margin-top:10px' },
        h('button.btn.primary', { onclick: (e: Event) => { e.stopPropagation(); this.engine.input.requestLock(); } }, '🎮 Click to start'),
        h('button.btn.small', { onclick: (e: Event) => { e.stopPropagation(); this.finish(); } }, 'Skip tutorial')));
    this.hud.append(this.gate);
  }

  private lockChanged(): void {
    if (this.disposed || this.stage > STAGES.length) return;
    if (this.engine.input.pointerLocked) {
      this.gate?.remove();
      this.gate = null;
      this.card.hidden = false;
      this.started = true;
      this.engine.input.resetLock();
    } else {
      this.started = false;
      this.showGate(false);
    }
  }

  private sample(): InputCommand {
    const me = this.world.fighters[PLAYER];
    const foe = this.world.fighters[DUMMY];
    const dx = foe.pos.x - me.pos.x;
    const dz = foe.pos.z - me.pos.z;
    this.engine.input.trackOpponent(dx, dz, TICK_DT);
    const cmd = this.engine.input.sample();
    this.rigYaw = cmd.aimYaw;
    cmd.aimYaw = this.rigYaw + aimConvergence(Math.hypot(dx, dz));
    return cmd;
  }

  // ------------------------------------------------------------- frame --

  frame(dt: number, elapsed: number): void {
    if (this.disposed) return;
    const w = this.world;
    const engine = this.engine;
    if (this.started) {
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= TICK_DT && steps < 6) {
        w.fighters.forEach((f, i) => { this.previous[i].x = f.pos.x; this.previous[i].z = f.pos.z; });
        const me = w.fighters[PLAYER];
        // Nothing should stand between a new player and trying a move.
        me.chi = me.chiCap ?? FIGHTER.maxChi;
        me.ult = FIGHTER.maxUlt;
        w.fighters[DUMMY].hp = FIGHTER.maxHp;
        const ally = w.fighters[ALLY];
        if (ally) { ally.chi = ally.chiCap ?? FIGHTER.maxChi; ally.hp = FIGHTER.maxHp; }
        step(w, [this.sample(), emptyCommand(), ...(this.team ? [this.allyCommand()] : [])]);
        engine.vfx.consume(w, w.events, (id) => this.views[id].emissionPoint(w, w.fighters[id]));
        engine.impact.consume(w, w.events, engine.toScreen);
        this.present(w.events);
        this.repair();
        this.accumulator -= TICK_DT;
        steps += 1;
      }
    } else this.accumulator = 0;

    const alpha = this.started ? Math.min(this.accumulator / TICK_DT, 1) : 0;
    w.fighters.forEach((f, i) => {
      const x = this.previous[i].x + (f.pos.x - this.previous[i].x) * alpha;
      const z = this.previous[i].z + (f.pos.z - this.previous[i].z) * alpha;
      this.views[i].sync(w, f, x, z, dt, elapsed, w.hitstop > 0 ? 0 : alpha);
      if (i === PLAYER) engine.camera.update(f, x, z, this.rigYaw, dt, elapsed);
    });
    engine.vfx.update(w, dt, elapsed);
    this.updateTray();
  }

  /** The dummy never stays down and nobody stays in the water: the drill just carries on. */
  private repair(): void {
    const w = this.world;
    const r = w.round;
    if (r.phase !== 'fight') {
      r.phase = 'fight';
      r.lastWinner = null;
      r.matchWinner = null;
      r.clock = ticks(60 * 60);
      w.fighters.forEach((f) => { f.roundWins = 0; });
    }
    const dummy = w.fighters[DUMMY];
    if (dummy.state === 'down' || (dummy.falling && dummy.y < -1.5)) this.resetDummy();
    const ally = w.fighters[ALLY];
    if (ally && (ally.state === 'down' || (ally.falling && ally.y < -1.5))) this.homeAlly();
    const me = w.fighters[PLAYER];
    if (me.state === 'down' || (me.falling && me.y < -1.5)) {
      resetForRound(me, w.tick);
      me.state = 'idle';
      this.previous[PLAYER] = { x: me.pos.x, z: me.pos.z };
      this.views[PLAYER].snapTo(me.pos.x, me.pos.z);
    }
  }

  private resetDummy(): void {
    const d = this.world.fighters[DUMMY];
    resetForRound(d, this.world.tick);
    d.state = 'idle';
    d.falling = false;
    d.pos.x = DUMMY_HOME.x;
    d.pos.z = DUMMY_HOME.z;
    d.previousPos = { ...d.pos };
    this.previous[DUMMY] = { ...DUMMY_HOME };
    this.views[DUMMY]?.snapTo(d.pos.x, d.pos.z);
  }

  private present(events: SimEvent[]): void {
    const sfx = this.engine.sfx;
    const w = this.world;
    for (const e of events) {
      if (e.type === 'cast' && e.fighter === PLAYER) this.cast(e.ability);
      if (this.team) this.teamEvent(e);
      if (e.type === 'release' || e.type === 'arc') {
        const f = w.fighters[e.fighter];
        if (e.fighter === PLAYER) sfx.attack(f.element, e.type === 'release' && abilityOf(f, 'primary').id !== e.ability);
      } else if (e.type === 'cast' && e.fighter === PLAYER && e.ability === abilityOf(w.fighters[PLAYER], 'ultimate').id) {
        sfx.charge(w.fighters[PLAYER].element);
        this.engine.stage.cheer(0.6);
      } else if (e.type === 'hit' && e.target === DUMMY && e.by === ALLY) {
        sfx.hit(e.damage, e.element);
        sfx.connect(e.weight);
      } else if (e.type === 'hit' && e.target === DUMMY && e.by === PLAYER) {
        sfx.hit(e.damage, e.element);
        sfx.connect(e.weight);
        this.engine.camera.addShake(0.02 + e.weight * 0.14);
        this.cross.classList.remove('hit'); void this.cross.offsetWidth; this.cross.classList.add('hit');
        this.landed();
      } else if (e.type === 'land' && e.speed > 6) {
        this.views[e.fighter]?.triggerLand(e.speed);
        sfx.land(e.speed);
      } else if (e.type === 'wallUp') sfx.wallUp();
      else if (e.type === 'aoe') sfx.quake(e.ultimate);
      else if (e.type === 'vortex') sfx.vortex(e.inward);
      else if (e.type === 'beam') sfx.beam();
    }
  }

  private cast(ability: string): void {
    const f = this.world.fighters[PLAYER];
    this.lastSlot = ABILITY_SLOTS.find((s) => abilityOf(f, s).id === ability) ?? null;
    this.lastCastAt = this.world.tick;
    const tl = this.teamLesson();
    if (tl) {
      if (this.advancing) return;
      if (tl.id === 'string' && this.lastSlot === 'primary' && ++this.pressCount >= STRING_GIVE_UP) this.count(true);
      if (tl.id === 'setup' && this.lastSlot === 'utility' && ++this.tries >= TEAM_GIVE_UP) this.count(true);
      return;
    }
    if (this.advancing || this.lastSlot !== this.slot()) return;
    if (!this.hurts()) this.count();
    else if (++this.tries >= GIVE_UP + this.progress) this.count(true);
  }

  /** A hit only counts for the move being taught, from its latest cast. */
  private landed(): void {
    const tl = this.teamLesson();
    if (tl) {
      // The string: pips fill press by press; a lapse starts the count over.
      if (tl.id !== 'string' || this.advancing || this.lastSlot !== 'primary') return;
      const step = this.world.fighters[PLAYER].chainStep;
      if (step < this.stringBest - 1) this.stringBest = 0;
      this.stringBest = Math.max(this.stringBest, step + 1);
      this.progress = this.stringBest;
      if (step >= tl.goal - 1) this.count(true);
      else { ui.soft(); this.drawCard(); }
      return;
    }
    if (this.advancing || this.lastSlot !== this.slot() || this.world.tick - this.lastCastAt > ticks(4)) return;
    this.count();
  }

  private count(all = false): void {
    const goal = this.teamLesson()?.goal ?? GOAL[this.slot()];
    this.progress = all ? goal : this.progress + 1;
    if (this.progress >= goal) {
      this.advancing = true;
      ui.good();
      this.timer = window.setTimeout(() => { if (!this.disposed) this.nextLesson(); }, 1300);
    } else ui.soft();
    this.drawCard();
  }

  /** Team lessons are proven by the sim's own combo events. */
  private teamEvent(e: SimEvent): void {
    const tl = this.teamLesson();
    if (!tl || this.advancing) return;
    if (e.type === 'mark' && !e.ended && e.fighter === DUMMY && e.by === PLAYER && e.kind === 'frozen') {
      if (tl.id === 'setup') this.count(true);
    } else if (e.type === 'comboCall' && e.fighter === PLAYER) {
      // The ally hears the call and opens fire for as long as the window is open.
      this.allyFireUntil = e.until;
      this.engine.sfx.connect(0.4);
      if (tl.id === 'call' && ++this.tries >= TEAM_GIVE_UP) this.count(true);
    } else if (e.type === 'combo' && e.target === DUMMY && e.attacker === ALLY) {
      this.engine.camera.addShake(0.12);
      this.engine.stage.cheer(0.7);
      if (tl.id === 'call') {
        this.count(true);
        this.card.querySelector('.tut-goal')!.textContent = `${REACTIONS[e.reaction].name}! Nice combo.`;
      }
    }
  }

  private updateTray(): void {
    const f = this.world.fighters[PLAYER];
    for (const slot of ABILITY_SLOTS) {
      const el = this.tray.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
      if (!el) continue;
      const left = slot === 'ultimate' ? 0 : Math.max(0, (f.cooldowns[abilityOf(f, slot).id] ?? 0) - this.world.tick);
      el.classList.toggle('charged', slot === 'ultimate');
      el.classList.toggle('ready', left === 0);
    }
    const call = this.tray.querySelector<HTMLElement>('[data-slot="call"]');
    call?.classList.toggle('ready', this.world.tick >= f.callReadyAt);
  }

  // ---------------------------------------------------------- teardown --

  private finish(): void {
    if (this.disposed) return;
    ui.click();
    this.dispose();
    this.opts.onFinish();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    clearTimeout(this.timer);
    document.removeEventListener('pointerlockchange', this.onLock);
    window.removeEventListener('gameinputunavailable', this.onNoInput);
    window.removeEventListener('keydown', this.onKey);
    if (document.pointerLockElement) document.exitPointerLock();
    for (const v of this.views) { this.engine.stage.shakeRoot.remove(v.group); v.dispose(); }
    this.hud.remove();
    this.engine.stopAudio();
    this.engine.camera.camera.fov = 62;
    this.engine.camera.camera.updateProjectionMatrix();
    if (this.engine.owner === this) { this.engine.owner = null; this.engine.warming = false; }
  }
}
