/**
 * Dev page (moves.html): one bender squares up to a dummy and plays every
 * ability's body animation in turn (cast, strike, hitstop, recovery), with each
 * chain step shown on its own. Speed slider, pause and single-frame step.
 * Query: ?el=water starts on an element, ?id=water_whip on a move, ?paused, ?a= camera angle, ?z= zoom.
 * The move's effects play too: a shadow sim presses the button on the same
 * tick and its events feed a real Vfx layer (?fx=0 turns them off).
 */
import * as THREE from 'three';
import { FighterView } from '@/render/fighter-view';
import { Vfx } from '@/render/vfx';
import { step as stepWorld } from '@/sim/world';
import { BUTTON, emptyCommand } from '@/input/command';
import { flushSkins, skinnedReady } from '@/render/skinned-body';
import { PARTICLE_LAYER, particleMaterial } from '@/render/particles';
import { allMoveKeys } from '@/render/move-anim';
import { createWorld } from '@/sim/world';
import { TICK_RATE, ticks, type WorldState } from '@/sim/types';
import { chainStepOf, type AbilityDef, type AbilitySlot, type ElementId } from '@/data/elements';
import type { Appearance } from '@/data/appearance';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Number(new URLSearchParams(location.search).get("dpr") ?? devicePixelRatio));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1528);
scene.add(new THREE.HemisphereLight(0x6a78a0, 0x2a1a0c, 0.9));
const keyLight = new THREE.DirectionalLight(0xfff1d6, 3.4);
keyLight.position.set(3, 30, -6);
scene.add(keyLight);
const rim = new THREE.DirectionalLight(0x6f9dff, 0.9);
rim.position.set(-16, 10, 22);
scene.add(rim);
const floor = new THREE.Mesh(new THREE.CircleGeometry(8, 64), new THREE.MeshStandardMaterial({ color: 0x5d574e, roughness: 0.8 }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);

const COLOR: Record<ElementId, string> = { fire: '#ff6a3d', water: '#3fb6ff', earth: '#8fd35a', air: '#ffc94a' };

/** One press: a chained ability contributes one entry per step. */
interface Entry { element: ElementId; id: string; key: string; slot: AbilitySlot; step: number; def: AbilityDef; cast: number; active: number; recovery: number; label: string }
const ENTRIES: Entry[] = [];
for (const m of allMoveKeys()) {
  const steps = m.def.chain?.length ?? 1;
  for (let s = 0; s < steps; s++) {
    const d = chainStepOf(m.def, s);
    const sustained = d.kind === 'channel' || d.kind === 'dash';
    ENTRIES.push({
      element: m.element as ElementId, id: m.id, key: m.key, slot: m.def.slot, step: s, def: d,
      cast: ticks(d.castTime), active: sustained ? ticks(0.4) : 0, recovery: ticks(d.recovery),
      label: `${m.def.name ?? m.id}${steps > 1 ? ` · step ${s + 1}/${steps}` : ''}${m.key !== m.id ? ' (projectile variant)' : ''}`,
    });
  }
}

const look = (element: ElementId): Appearance =>
  ({ outfit: 'pro', skin: '#e0ac69', armor: COLOR[element], cloth: '#1d1a2b', trim: '#ffffff', crest: false });
const DUMMY_LOOK: Appearance = { outfit: 'wanderer', skin: '#d8b26a', armor: '#8a7a5c', cloth: '#c9a86a', trim: '#5a4a32', crest: false };
const DUMMY_Z = -2.6;

let world: WorldState = createWorld({ elements: ['fire', 'earth'] });
let views: FighterView[] = [];
let element: ElementId | null = null;
const setElement = (el: ElementId) => {
  if (el === element) return;
  element = el;
  for (const v of views) { scene.remove(v.group); v.dispose(); }
  world = createWorld({ elements: [el, 'earth'] });
  world.round.phase = 'fight';
  const [f, d] = world.fighters;
  // Yaw 0 faces world -Z, yaw PI faces +Z: square the two up.
  f.pos.x = 0; f.pos.z = 0; f.yaw = 0;
  d.pos.x = 0; d.pos.z = DUMMY_Z; d.yaw = Math.PI;
  views = [new FighterView(f, look(el), 0x2f7de1), new FighterView(d, DUMMY_LOOK, 0x8a7a5c)];
  views.forEach((v, i) => { scene.add(v.group); v.snapTo(world.fighters[i].pos.x, world.fighters[i].pos.z); });
};

// ------------------------------------------------------------- controls --
const params = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const pick = $<HTMLSelectElement>('pick');
ENTRIES.forEach((e, i) => {
  const o = document.createElement('option');
  o.value = String(i); o.textContent = `${e.element} · ${e.slot} · ${e.label}`;
  pick.append(o);
});
const wantId = params.get('id'), wantEl = params.get('el');
let index = Math.max(0, ENTRIES.findIndex((e) => (wantId ? e.key === wantId : wantEl ? e.element === wantEl : true)));
let clock = 0; // render ticks into the current entry
let paused = params.has('paused');
let speed = Number(params.get('speed') ?? 1);
const IDLE = 18, HITSTOP = 5;

const playLabel = () => { $('play').textContent = paused ? 'Play' : 'Pause'; };
const select = (i: number, at = 0) => { index = (i + ENTRIES.length) % ENTRIES.length; clock = at; pick.value = String(index); };
const loop = $<HTMLInputElement>('loop');
const stopBox = $<HTMLInputElement>('stop');
const length = (e: Entry) => IDLE + e.cast + e.active + (stopBox.checked ? HITSTOP : 0) + e.recovery + IDLE;
const advance = (n: number) => {
  clock += n;
  if (clock >= length(ENTRIES[index])) { if (loop.checked) clock = 0; else select(index + 1); }
};
pick.onchange = () => select(Number(pick.value));
$('prev').onclick = () => select(index - 1);
$('next').onclick = () => select(index + 1);
$('play').onclick = () => { paused = !paused; playLabel(); };
$('step').onclick = () => { paused = true; playLabel(); advance(1); };
const speedInput = $<HTMLInputElement>('speed');
speedInput.value = String(speed);
$('speedv').textContent = `${speed}×`;
speedInput.oninput = () => { speed = Number(speedInput.value); $('speedv').textContent = `${speed}×`; };
loop.checked = params.has('loop');
playLabel();
select(index, Number(params.get('t') ?? 0));

/** Writes the sim-side state the renderer reads at the current clock. */
const apply = (at = clock): { sub: number; phase: string } => {
  const e = ENTRIES[index];
  setElement(e.element);
  const f = world.fighters[0];
  f.loadout = { ...f.loadout, [e.slot]: e.id };
  const whole = Math.floor(at), sub = at - whole;
  const t0 = 1000, castAt = t0 + IDLE, activeAt = castAt + e.cast;
  const stopAt = activeAt + e.active, recAt = stopAt + (stopBox.checked ? HITSTOP : 0), doneAt = recAt + e.recovery;
  let tick = t0 + whole;
  world.hitstop = 0;
  f.chainStep = e.step;
  let phase = 'idle';
  if (tick < castAt || tick >= doneAt) {
    f.state = 'idle'; f.activeAbility = null;
  } else {
    f.activeAbility = e.id; f.castStartedAt = castAt;
    if (tick < activeAt) { f.state = 'cast'; f.stateUntil = activeAt; phase = 'cast'; }
    else if (tick < stopAt) { f.state = e.def.kind === 'channel' ? 'channel' : e.def.kind === 'dash' ? 'dash' : 'active'; f.stateUntil = stopAt; phase = f.state; }
    else {
      f.state = 'recovery'; f.recoveryStartedAt = recAt; f.stateUntil = doneAt; phase = 'recovery';
      // Hitstop freezes the world on the strike; the renderer must hold the contact pose.
      if (tick < recAt) { world.hitstop = recAt - tick; tick = recAt; phase = 'hitstop'; }
    }
  }
  world.tick = tick;
  return { sub: world.hitstop > 0 ? 0 : sub, phase };
};

/* ------------------------------------------------------------ effects --
 * The preview poses the body by writing sim state straight from the clock, so
 * nothing in `world` ever fires. A second, real world runs alongside it: the
 * bender presses the move's button on the tick the preview starts its cast,
 * and that world's events and projectiles drive a Vfx layer. Scrubbing
 * backwards rebuilds it and fast-forwards, posing the body at every tick so
 * hand-attached effects see the same limbs the camera does.
 */
const fxOn = params.get('fx') !== '0';
let vfx: Vfx | null = null;
let shadow: WorldState | null = null;
let shadowFor = -1;
const fxLog: string[] = [];
const resetShadow = () => {
  if (vfx) { scene.remove(vfx.group); vfx.dispose(); }
  vfx = new Vfx();
  scene.add(vfx.group);
  const e = ENTRIES[index];
  shadow = createWorld({ elements: [e.element, 'earth'], loadouts: [{ [e.slot]: e.id }, undefined] });
  shadow.round.phase = 'fight'; shadow.round.phaseUntil = 1e9; shadow.round.clock = 1e9;
  const [f, d] = shadow.fighters;
  f.pos = { x: 0, z: 0 }; f.yaw = 0; f.ult = 100; f.chi = 1e4; f.chiCap = 1e4;
  d.pos = { x: 0, z: DUMMY_Z }; d.yaw = Math.PI; d.hp = 1e6; d.maxHp = 1e6;
  shadowFor = index;
  fxLog.length = 0;
};
const shadowStep = () => {
  const e = ENTRIES[index], w = shadow!, f = w.fighters[0];
  const t = w.tick;
  if (t === IDLE) { f.chainIndex = e.step; f.chainResetAt = 1e9; f.chi = 1e4; f.ult = 100; }
  const sustained = e.def.kind === 'channel' || e.def.kind === 'guard';
  const press = t === IDLE || (sustained && t > IDLE && t < IDLE + e.cast + e.active);
  const cmd = { ...emptyCommand(), aimYaw: 0, buttons: press ? BUTTON[e.slot] : 0 };
  const dummy = { ...emptyCommand(), aimYaw: Math.PI };
  stepWorld(w, [cmd, dummy]);
  w.fighters[1].hp = 1e6;
  for (const ev of w.events) fxLog.push(`${w.tick}:${ev.type}`);
  if (fxLog.length > 60) fxLog.splice(0, fxLog.length - 60);
  vfx!.consume(w, w.events, (id) => (id === 0 ? views[0]?.emissionPoint(world, world.fighters[0]) : undefined) ?? new THREE.Vector3(0, 1.3, -0.6));
  vfx!.update(w, 1 / TICK_RATE, w.tick / TICK_RATE);
};
/** Brings the effects world up to the preview clock. */
let fxFrozen = false;
const syncEffects = () => {
  if (!fxOn || fxFrozen) return;
  const target = Math.floor(clock);
  if (!shadow || shadowFor !== index || shadow.tick > target) resetShadow();
  while (shadow!.tick < target) {
    // Pose the body at this tick first: the effects read its limbs.
    apply(shadow!.tick);
    world.fighters.forEach((f, i) => views[i]?.sync(world, f, f.pos.x, f.pos.z, 1 / TICK_RATE, shadow!.tick / TICK_RATE, 0));
    shadowStep();
  }
};

const resize = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize);
resize();

let last = performance.now();
/** One rendered frame; the contact sheet calls it directly with a synthetic clock. */
const frame = (now: number) => {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!paused) advance(dt * TICK_RATE * speed);
  syncEffects();
  const { sub, phase } = apply();
  const e = ENTRIES[index];
  $('name').textContent = `${e.element.toUpperCase()} · ${e.label}`;
  $('name').style.color = COLOR[e.element];
  $('phase').textContent = `${e.key} (${e.def.kind}) · ${phase} · tick ${clock.toFixed(1)} / ${length(e)} · #${index + 1} of ${ENTRIES.length}`;
  // The skin eases its blend weights by dt, so a paused frame still needs real time or the move never shows.
  const step = paused ? dt : dt * speed;
  world.fighters.forEach((f, i) => views[i]?.sync(world, f, f.pos.x, f.pos.z, step, now / 1000, sub));
  flushSkins();
  const a = Number(params.get('a') ?? 1.2), zoom = Number(params.get('z') ?? 1);
  const cz = DUMMY_Z * 0.4;
  camera.position.set(Math.sin(a) * 7.5 / zoom, 1.1 + 0.9 / zoom, cz + Math.cos(a) * 7.5 / zoom);
  camera.lookAt(0, 0.95, cz);
  renderer.render(scene, camera);
  // Particles live on their own layer (the game draws them in a pass over the scene).
  if (vfx) {
    const u = particleMaterial().uniforms;
    u.uSoft.value = 0; u.uHaze.value = 0; u.uNear.value = camera.near; u.uFar.value = camera.far;
    renderer.getDrawingBufferSize(u.uRes.value);
    renderer.autoClear = false;
    const bg = scene.background; scene.background = null;
    camera.layers.set(PARTICLE_LAYER);
    renderer.render(scene, camera);
    camera.layers.set(0);
    scene.background = bg;
    renderer.autoClear = true;
  }
};
let sheetMode = false;
renderer.setAnimationLoop((now) => { if (!sheetMode) frame(now); });

// Lets the page be driven from the console / automation: __moves.select(i, t), __moves.entries.
(window as unknown as { __moves: unknown }).__moves = { entries: ENTRIES, select, views: () => views, fx: () => ({ log: fxLog, shadow }), pause: () => { paused = true; playLabel(); } };

/**
 * Contact sheet: ?sheet=el:fire (or a comma list of entry indices) tiles each
 * move at one instant. &at=strike|load|follow picks the instant.
 */
const sheetArg = params.get('sheet');
if (sheetArg) {
  const pickIdx = sheetArg.startsWith('el:')
    ? ENTRIES.flatMap((e, i) => (e.element === sheetArg.slice(3) ? [i] : []))
    : sheetArg.split(',').map(Number);
  const at = params.get('at') ?? 'strike';
  void (async () => {
    paused = true; playLabel();
    // Skinned assets, then render synchronously: a hidden tab gets no animation frames.
    for (let i = 0; i < 600 && !skinnedReady(); i++) await new Promise((r) => setTimeout(r, 50));
    sheetMode = true;
    let fake = performance.now();
    const tickFrame = () => { fake += 1000 / 60; frame(fake); };
    for (let f = 0; f < 4; f++) tickFrame();
    const cols = Number(params.get('cols') ?? 4), w = 360, h = 300, out = document.createElement('canvas');
    // Crop around the bender, with the dummy's near edge in frame.
    const proj = (x: number, y: number, z: number) => { const v = new THREE.Vector3(x, y, z).project(camera); return { x: (v.x + 1) / 2 * canvas.width, y: (1 - v.y) / 2 * canvas.height }; };
    const head = proj(0, 2.75, 0), foot = proj(0, -0.15, 0), mid = proj(0, 1, DUMMY_Z * 0.35);
    const ch = foot.y - head.y, cw = ch * (w / h);
    out.width = w * cols; out.height = h * Math.ceil(pickIdx.length / cols);
    const g = out.getContext('2d')!;
    g.fillStyle = '#000'; g.fillRect(0, 0, out.width, out.height);
    for (let k = 0; k < pickIdx.length; k++) {
      const e = ENTRIES[pickIdx[k]];
      const t = at === 'load' ? IDLE + e.cast * 0.62 : at === 'follow' ? IDLE + e.cast + e.active + HITSTOP + e.recovery * 0.3 : IDLE + e.cast - 0.01;
      select(pickIdx[k], t);
      for (let f = 0; f < 12; f++) tickFrame();
      g.drawImage(canvas, mid.x - cw / 2, head.y, cw, ch, (k % cols) * w, Math.floor(k / cols) * h, w, h);
      g.fillStyle = '#fff'; g.font = '14px sans-serif';
      g.fillText(`${e.key}${e.def.chain || e.step ? ` #${e.step + 1}` : ''}`, (k % cols) * w + 6, Math.floor(k / cols) * h + 18);
    }
    const img = document.createElement('img');
    img.id = 'sheet';
    img.style.cssText = 'position:fixed;inset:0;margin:auto;max-width:100%;max-height:100%;z-index:9;background:#000';
    img.src = out.toDataURL();
    img.onclick = () => img.remove();
    document.body.append(img);
    // &post=<url> hands the PNG to a local receiver, for review outside the browser.
    const post = params.get('post');
    if (post) void fetch(`${post}${post.includes("?") ? "&" : "?"}name=${encodeURIComponent(`${sheetArg.replace(/\W/g, '')}-${at}`)}`, { method: 'POST', body: img.src });
  })();
}

/**
 * Combo sheet: ?combos tiles the team-combo visuals on the dummy: each mark
 * held on the body, the call, and every reaction a beat after it lands.
 */
if (params.has('combos')) {
  void (async () => {
    for (let i = 0; i < 600 && !skinnedReady(); i++) await new Promise((r) => setTimeout(r, 50));
    paused = true; sheetMode = true;
    let fake = performance.now();
    const tickFrame = () => { fake += 1000 / 60; frame(fake); };
    for (let f = 0; f < 4; f++) tickFrame();
    fxFrozen = true;
    type Ev = { type: string; [k: string]: unknown };
    const marks = ['frozen', 'pinned', 'airborne', 'scorched', 'drenched'];
    const reactions = ['steamBurst', 'shatter', 'skyStrike', 'wildfire', 'scald', 'undertow', 'crush', 'combo'];
    const shots: { label: string; events: Ev[]; ticks: number }[] = [
      ...marks.map((kind) => ({ label: `mark: ${kind}`, ticks: 30, events: [{ type: 'mark', fighter: 1, kind, by: 0, until: 1e9, lock: kind === 'frozen' || kind === 'pinned' }] })),
      { label: 'call', ticks: 10, events: [{ type: 'mark', fighter: 1, kind: 'frozen', by: 0, until: 1e9, lock: true }, { type: 'comboCall', fighter: 0, target: 1, kind: 'frozen', until: 1e9 }] },
      ...reactions.map((reaction) => ({ label: reaction, ticks: 8, events: [{ type: 'combo', reaction, attacker: 0, target: 1, mult: 1.8, pos: { x: 0, z: DUMMY_Z } }] })),
    ];
    const cols = 4, w = 360, h = 300, out = document.createElement('canvas');
    out.width = w * cols; out.height = h * Math.ceil(shots.length / cols);
    const g = out.getContext('2d')!;
    const proj = (x: number, y: number, z: number) => { const v = new THREE.Vector3(x, y, z).project(camera); return { x: (v.x + 1) / 2 * canvas.width, y: (1 - v.y) / 2 * canvas.height }; };
    for (let k = 0; k < shots.length; k++) {
      const s = shots[k];
      select(index, 0); resetShadow();
      const w0 = shadow!;
      vfx!.consume(w0, s.events as unknown as WorldState['events']);
      for (let t = 0; t < s.ticks; t++) { w0.tick++; vfx!.update(w0, 1 / TICK_RATE, w0.tick / TICK_RATE); }
      tickFrame();
      const head = proj(0, 3.6, DUMMY_Z), foot = proj(0, -0.4, DUMMY_Z);
      const ch = foot.y - head.y, cw = ch * (w / h);
      g.drawImage(canvas, head.x - cw / 2, head.y, cw, ch, (k % cols) * w, Math.floor(k / cols) * h, w, h);
      g.fillStyle = '#fff'; g.font = '14px sans-serif';
      g.fillText(s.label, (k % cols) * w + 6, Math.floor(k / cols) * h + 18);
    }
    const img = document.createElement('img');
    img.id = 'sheet';
    img.style.cssText = 'position:fixed;inset:0;margin:auto;max-width:100%;max-height:100%;z-index:9;background:#000';
    img.src = out.toDataURL();
    document.body.append(img);
    const post = params.get('post');
    if (post) void fetch(`${post}${post.includes('?') ? '&' : '?'}name=combos`, { method: 'POST', body: img.src });
  })();
}
