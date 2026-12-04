/**
 * The management game: title screen, the club shell (hub, roster, tactics,
 * training, scouting, league, club, news) and the match flow — watch, play or
 * sim, then the results reveal and the week/playoff/season progression.
 * Every screen is a function of the Career; after any change the app saves
 * and re-renders the current screen.
 */
import { flairTier, refreshFlair, TIER_INFO } from '@/league/flair';
import { flairBadge, flairLine } from './flair-art';
import { ABILITY_SLOTS, MOVE_BOOK, abilityById, type AbilityDef, type AbilitySlot, type ElementId } from '@/data/elements';
import { Engine } from '@/game/engine';
import { MatchView } from '@/game/match-view';
import { TutorialView } from '@/game/tutorial-view';
import { announcer } from '@/audio/announcer';
import {
  AUTO_SCORE, autoScore, DRILLS, SIGNATURE_DRILLS, LINEUP, autoTrain, ROSTER_MAX, advanceWeek, buyUpgrade, display, fogged, leagueTeams, lineupOf, newCareer,
  nextFixture, playerTeam, position, progressPlayoffs, recordPlayerMatch, refreshProspects, release, scout, scoutCost, seasonOver,
  seasonWeeks, sign, sponsorOffers, standings, startNewSeason, swapRoster, takeSponsor, teamOvr, train, wageBill, xpToLevel,
  equipMove, learnMove, moveCost,
  mentorTrait,
  type Drill, type MatchReport, type Reward,
} from '@/league/career';
import { aiPrestige, clubIdentity, facilityCost, FACILITIES, FACILITY_IDS, FACILITY_MAX, lvl, mentorCap, mentorCost, merchIncome, PRESTIGE, prestigeOf, sponsorSlots, stadiumName, upkeep, type FacilityId } from '@/league/club';
import { CLASSIFIEDS, formOf, paperName, playerOfTheWeek, powerRankings, traitLine } from '@/league/press';
import { counterTo, familiarityBonus, fullTactics, LOSING_PLANS, matchup, PLAYBOOK_IDS, PLAYBOOKS, roleOf, ROLE_IDS, ROLES, setPlaybook, SHAPES, TARGETS, TEMPOS, ULT_PLANS, WINNING_PLANS, type PlaybookId } from '@/league/tactics';
import { bonusText, COMBO_GRADE, gradeLetter, TRAIT_COMBOS, traitCombos, traitsOf, TRAITS, type TraitId } from '@/league/traits';
import { LEAGUES, MASCOTS, PALETTES, PLAYER_NAMES } from '@/league/generate';
import type { LeagueMatch } from '@/league/match';
import { buildMatch, reportOf } from '@/league/play';
import { buildPreview } from '@/league/preview';
import { QUIRKS, benderOvr, effectiveStats, knownMoves, movesOf, ovr, synergiesOf, tierOf } from '@/league/ratings';
import { skillName } from '@/ai/tiers';
import { deleteCareer, loadCareer, loadSettings, saveCareer, saveSettings, type Settings } from '@/league/save';
import { teamHighlight } from '@/render/team-aura';
import { STAT_IDS, STAT_LABEL, STAT_SHORT, type Bender, type Career, type Fixture, type Prospect, type Team, type TeamColors } from '@/league/types';
import { bar, confetti, countUp, esc, fmt, h, modal, toast, wait } from './dom';
import { gradeOf, playDrill } from './minigames';
import { ELEMENT_COLOR, ELEMENT_ICON, ELEMENT_NAME, crest, elementGlyph, portrait } from './portrait';
import { lobbyMusic, ui } from './ui-sfx';
import { explain, explained, explainEntry, info, tagTerm } from './glossary';
import { controlsCard } from './controls';
import { contractLabel, openRenewals } from '@/league/contracts';
import { legendsPanel, openContracts } from './screens/contracts';
import { freeAgentsPanel, offersPanel } from './screens/market';
import { openBids } from '@/league/market';
import { captainOf, expectedRole, persuade, ROLE_LABEL, setCaptain, talkGiven } from '@/league/squad';
import { bondMeter, dilemmaPanel, openTeamTalk } from './screens/squad';
import { boardPanel, openUltimatum } from './screens/board';
import { historyPanel } from './screens/history';
import { openOnline, type OnlineHost } from './screens/online';
import { BRANCHES, BRANCH_IDS, NODE, branchNodes, nodeState, unlockNode, type BranchId, type NodeId } from '@/league/tree';

type Screen = 'hub' | 'roster' | 'tactics' | 'moves' | 'train' | 'tree' | 'scout' | 'league' | 'news' | 'club';
/**
 * One flat dock of big icon tiles along the bottom: every screen is one tap
 * away, no sections and no tabs inside tabs. Each tile has its own colour and
 * a one-line hint, so the icon alone tells you where it goes. `group` only
 * adds a little gap between related tiles.
 */
interface DockItem { screen: Screen; icon: string; label: string; hint: string; tint: string; group: number }
const DOCK: DockItem[] = [
  { screen: 'hub', icon: '🏟️', label: 'Home', hint: 'Next match', tint: '#ffcf4a', group: 0 },
  { screen: 'roster', icon: '🧑‍🤝‍🧑', label: 'Squad', hint: 'Your benders', tint: '#4fb4ff', group: 1 },
  { screen: 'tactics', icon: '📋', label: 'Tactics', hint: 'Game plan & roles', tint: '#d79a5c', group: 1 },
  { screen: 'moves', icon: '🌀', label: 'Moves', hint: 'Teach & equip moves', tint: '#45d6c4', group: 1 },
  { screen: 'train', icon: '💪', label: 'Train', hint: 'Drill mini-games', tint: '#ff5d6c', group: 2 },
  { screen: 'tree', icon: '🌳', label: 'Skills', hint: 'Club-wide upgrades', tint: '#5be08b', group: 2 },
  { screen: 'scout', icon: '🔭', label: 'Transfers', hint: 'Scout & sign benders', tint: '#9b8cf0', group: 3 },
  { screen: 'league', icon: '🏆', label: 'Table', hint: 'League standings', tint: '#ffb340', group: 4 },
  { screen: 'news', icon: '📰', label: 'News', hint: 'Papers & gossip', tint: '#e8e2d4', group: 4 },
  { screen: 'club', icon: '🏦', label: 'Club', hint: 'Money & buildings', tint: '#f0a830', group: 5 },
];

/**
 * Systems a new career unlocks over its first season, Hades-style, instead of
 * all at once. Week 1 is just the squad, the table and the match; the deeper
 * systems arrive mid-season. Locked things are hidden, not shown with a 🔒.
 */
type Feature = 'training' | 'tactics' | 'transfers' | 'moves' | 'club' | 'tree' | 'finetune' | 'drama';
const UNLOCKS: Record<Feature, { week: number; icon: string; name: string; text: string; screen?: Screen }> = {
  training: { week: 2, icon: '💪', name: 'Training', screen: 'train', text: 'Spend Training Points on short drill mini-games to raise your benders\' stats. You get more points every week.' },
  tactics: { week: 3, icon: '📋', name: 'Tactics', screen: 'tactics', text: 'Pick a playbook for the team and a role for each starter. In matches you can now call a ⏱️ Timeout too.' },
  transfers: { week: 4, icon: '🔭', name: 'Transfers', screen: 'scout', text: 'Scout and sign new benders, and answer offers for yours. A 4th bender on the bench covers injuries and lets you 🔁 Sub in matches.' },
  moves: { week: 5, icon: '🌀', name: 'Moves', screen: 'moves', text: 'Teach your benders new moves and pick one per slot. In matches you can now give 📣 Calls to your team.' },
  club: { week: 6, icon: '🏦', name: 'Club', screen: 'club', text: 'Your money, sponsors and facilities. Build a gym or a dojo, but mind the weekly upkeep.' },
  tree: { week: 7, icon: '🌳', name: 'Skill Tree', screen: 'tree', text: 'Mid-season! Spend Skill Points in 🌳 Skills on upgrades that power up the whole club for good. Win +2, loss +1.' },
  finetune: { week: 7, icon: '🎛️', name: 'Tactics fine-tuning', screen: 'tactics', text: 'In 📋 Tactics you can now fine-tune aggression, tempo, targets and more. The defaults are fine.' },
  drama: { week: 8, icon: '📰', name: 'News & squad life', screen: 'news', text: 'The papers, the Board\'s demands, team talks and squad bonds. Your benders have opinions now, and in a 2–2 decider you pick who duels.' },
};
const FEATURE_IDS = Object.keys(UNLOCKS) as Feature[];
const SCREEN_OF: Partial<Record<Screen, Feature>> = { train: 'training', tactics: 'tactics', scout: 'transfers', moves: 'moves', club: 'club', tree: 'tree', news: 'drama' };

/** A short tip the first time each screen opens. The "?" in the top bar shows it again. */
const TIPS: Record<Screen, [string, string]> = {
  hub: ['🏟️', 'Home is your match day. Check what is at stake, sort anything under "Before the match", then hit Play match.'],
  roster: ['🧑‍🤝‍🧑', 'Your squad. The first three are your starters. Tap a bender to see their stats, moves and traits, or to swap them in or out.'],
  tactics: ['📋', 'Pick a playbook for the whole team and a role for each starter. Some playbooks beat others: check what the opponent plays.'],
  moves: ['🌀', 'Each bender has four move slots. Learn new moves with Training Points and coins, then pick one per slot.'],
  train: ['💪', 'Drills are short mini-games. Score well to raise a stat. Training Points refill every week, so spend them.'],
  tree: ['🌳', 'Club-wide upgrades bought with Skill Points. Each branch powers up one part of the game for good.'],
  scout: ['🔭', 'Scout prospects to learn more about them, then sign the ones you like. Offers for your benders also land here.'],
  league: ['🏆', 'The table. Green rows go up a league, red rows go down, and the top 4 play the playoffs.'],
  news: ['📰', 'What the city is saying about the league, your club and your benders.'],
  club: ['🏦', 'Your money, sponsors and facilities. Keep an eye on weekly upkeep so you stay out of debt.'],
};
const ALL_ELEMENTS: ElementId[] = ['fire', 'water', 'earth', 'air'];
const REWARD_ICON: Record<Reward['kind'], string> = {
  money: '💰', fans: '👥', xp: '⭐', level: '⬆️', morale: '😊', injury: '🤕', sponsor: '🤝', streak: '🔥', hype: '📣', news: '📰',
  trophy: '🏆', promotion: '🚀', relegation: '📉',
};
const WIN_LINES = ['The crowd threw cabbages. Happy cabbages.', 'Somebody call the newspapers!', 'Not bad for a team that trains behind a fish stall.', 'The underdogs bite back!', 'Pure, unfiltered bending.'];
const LOSS_LINES = ['Well. At least nobody drowned.', 'The fish market has seen worse. Barely.', 'Character building!', 'We lost the match but won the vibes.', 'Back to the drawing board. And the gym.'];

const TEXT_SIZES: [string, number][] = [['Normal', 1], ['Large', 1.15], ['Extra large', 1.3]];
/** Every font size in the CSS is `calc(Npx * var(--ts))`, so one variable scales all text. */
const applyTextSize = (v: number): void => { document.documentElement.style.setProperty('--ts', String(v)); };

/** Set once the training-dummy tutorial has been finished or skipped, so New Career stops showing it. */
const TUTORIAL_KEY = 'chi-tutorial-done';
const tutorialDone = (): boolean => { try { return localStorage.getItem(TUTORIAL_KEY) === '1'; } catch { return true; } };
const markTutorialDone = (): void => { try { localStorage.setItem(TUTORIAL_KEY, '1'); } catch { /* private window */ } };

const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
const html = (s: string, tag = 'span'): HTMLElement => h(tag, { html: s });
const stars = (potential: number): HTMLElement => {
  const n = Math.max(1, Math.min(5, Math.round(potential / 20)));
  return html(`${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span>`, 'span.stars'.split('.')[0]);
};
const starsEl = (potential: number): HTMLElement => { const s = stars(potential); s.className = 'stars'; return s; };
const odds = (mine: number, theirs: number): number => 1 / (1 + Math.exp(-(mine - theirs) / 6));

/** A combo's strength as a word the player can feel. */
const tierLabel = (t: number): string => ['', 'Good', 'Strong', 'Elite', 'Legendary'][Math.max(1, Math.min(4, t))];

export class App {
  private readonly root: HTMLElement;
  private career: Career | null;
  private settings: Settings;
  private screen: Screen = 'hub';
  private selectedTrainee: string | null = null;
  private lastChips: Record<string, number> = {};
  private inMatch = false;

  constructor(private readonly engine: Engine) {
    this.root = document.getElementById('app')!;
    this.career = loadCareer();
    this.settings = loadSettings();
    applyTextSize(this.settings.textSize);
    engine.setVolume(this.settings.volume);
    ui.setVolume(this.settings.volume);
    announcer.setVolume(this.settings.volume);
    announcer.setMode(this.settings.commentary);
    // Decode the voice clips on the first click, long before the first match needs them.
    window.addEventListener('pointerdown', () => announcer.preload(), { once: true });
    // Browsers only let audio start from a gesture, so the music waits for the first click.
    const startMusic = () => { if (this.settings.music && !this.inMatch) lobbyMusic.play(); };
    for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, startMusic, { once: true });
    engine.input.setSensitivity(this.settings.sensitivity);
    window.addEventListener('keydown', (e) => this.hotkey(e));
    this.title();
    // An invite link (…?join=CODE) goes straight into that room.
    const invite = new URLSearchParams(location.search).get('join');
    if (invite) openOnline(this.onlineHost(), invite);
  }

  private onlineHost(): OnlineHost {
    return { engine: this.engine, root: this.root, music: () => this.settings.music, setInMatch: (on) => { this.inMatch = on; }, exit: () => this.title() };
  }

  /** Title-screen music switch; the first click on it also unlocks audio. */
  private musicToggle(): HTMLElement {
    const btn = h('button.btn.ghost');
    const draw = () => { btn.textContent = this.settings.music ? '🎵 Music: on' : '🔇 Music: off'; };
    btn.addEventListener('click', () => {
      this.settings.music = !this.settings.music;
      saveSettings(this.settings);
      if (this.settings.music) lobbyMusic.play(); else lobbyMusic.stop();
      ui.soft(); draw();
    });
    draw();
    return btn;
  }

  // ------------------------------------------------------------ helpers --

  private get c(): Career { return this.career!; }
  private get me(): Team { return playerTeam(this.c); }
  private benders(team: Team = this.me): Bender[] { return team.roster.map((id) => this.c.benders[id]); }
  private save(): void { if (this.career) saveCareer(this.career); }
  private commit(): void { this.save(); this.render(); }
  private go(screen: Screen): void {
    if (this.screen !== screen) ui.soft();
    this.screen = screen;
    this.render();
    this.root.querySelector('.main')?.scrollTo({ top: 0 });
  }

  /** The dock tiles that are open right now (locked systems stay hidden). */
  private dockItems(): DockItem[] {
    return DOCK.filter((d) => !this.lockOf(d.screen));
  }

  /** Only careers started with onboarding lock anything; older saves and season 2+ see everything. */
  private unlocked(feat: Feature): boolean {
    const c = this.c;
    if (!c.flags.onboarding || c.season > 1 || c.phase !== 'season') return true;
    return c.week >= UNLOCKS[feat].week;
  }

  private lockOf(s: Screen): Feature | null {
    const feat = SCREEN_OF[s];
    return feat && !this.unlocked(feat) ? feat : null;
  }

  /** The next system still to open this season, for the teaser on Home. */
  private nextUnlock(): Feature | null {
    return FEATURE_IDS.filter((f) => !this.unlocked(f)).sort((a, b) => UNLOCKS[a].week - UNLOCKS[b].week)[0] ?? null;
  }

  /** One "New!" card per system the first time it opens up. */
  private announceUnlocks(): void {
    const c = this.c;
    if (!this.career || this.inMatch || !c.flags.onboarding || !c.flags.tutorial || document.querySelector('.modal-backdrop, .coach-layer')) return;
    const feat = FEATURE_IDS.find((k) => this.unlocked(k) && !c.flags[`new_${k}`]);
    if (!feat) return;
    c.flags[`new_${feat}`] = true;
    this.save();
    const F = UNLOCKS[feat];
    ui.level();
    const close = modal(h('div.new-card', null,
      h('div.nc-badge', null, 'NEW!'),
      h('div.nc-icon', null, F.icon),
      h('h2', null, `${F.name} unlocked`),
      h('p.lead', null, F.text),
      h('div.modal-actions', null,
        h('button.btn.ghost', { onclick: () => close() }, '⏰ Later'),
        F.screen ? h('button.btn.primary', { onclick: () => { close(); this.go(F.screen!); } }, '👀 Show me') : null)));
  }

  /** The first-visit tip for the current screen, as one dismissible line, or null once dismissed. */
  private tipBanner(): HTMLElement | null {
    const c = this.c;
    if (!c.flags.tutorial || c.flags[`tip_${this.screen}`]) return null;
    const [icon, text] = TIPS[this.screen];
    const el = h('div.tip-line', null, h('span', null, icon), h('p', null, text),
      h('button.tip-x', { onclick: () => { c.flags[`tip_${this.screen}`] = true; this.save(); el.remove(); ui.soft(); }, 'aria-label': 'Dismiss tip' }, '✕'));
    return el;
  }

  private showTip(): void {
    const [icon, text] = TIPS[this.screen];
    ui.click();
    const close = modal(h('div.gloss-card', null, h('div.gloss-icon', null, icon), h('p', null, text),
      h('div.modal-actions', null,
        h('button.btn.ghost', { onclick: () => { close(); this.tour(); } }, '🗺️ Replay the tour'),
        h('button.btn.primary', { onclick: () => close() }, '✅ Got it'))));
  }

  private hotkey(e: KeyboardEvent): void {
    if (!this.career || this.inMatch || document.querySelector('.modal-backdrop')) return;
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (!/^[0-9]$/.test(e.key)) return;
    // 1–9 then 0 for the tenth tile, in dock order.
    const item = this.dockItems()[e.key === '0' ? 9 : Number(e.key) - 1];
    if (item) this.go(item.screen);
  }

  // -------------------------------------------------------------- title --

  private title(): void {
    this.engine.dimmed = false;
    const saved = this.career;
    const info = saved ? `Season ${saved.season} · ${LEAGUES[saved.tier].name} · ${saved.phase === 'offseason' ? 'Off-season' : saved.phase === 'playoffs' ? 'Playoffs' : `Week ${saved.week}`}` : '';
    const menu = h('div.menu', null,
      saved ? h('button.btn.primary.big', { onclick: () => { ui.good(); this.enterShell(); } }, `▶ Continue`) : null,
      saved ? h('div.save-info', null, `${playerTeam(saved).name} — ${info}`) : null,
      h(`button.btn${saved ? '' : '.primary'}.big`, {
        onclick: () => {
          ui.click();
          // First time here: try the elements on a dummy before founding a club.
          if (tutorialDone()) this.newCareerModal(); else this.runTutorial(() => this.newCareerModal());
        },
      }, '✨ New Career'),
      h('button.btn', { onclick: () => { ui.click(); this.runTutorial(); } }, '🎯 Tutorial'),
      h('button.btn.big', {
        onclick: () => {
          ui.click();
          openOnline(this.onlineHost());
        },
      }, '🌐 Play Online'),
      h('button.btn', { onclick: () => { ui.click(); this.settingsModal(); } }, '⚙️ Settings'),
      this.musicToggle(),
    );
    this.root.className = '';
    this.root.replaceChildren(h('div.title', null,
      h('div.elements', null, ...ALL_ELEMENTS.map((e) => h('span', null, html(elementGlyph(e, 40))))),
      h('div.logo', null, h('span.l1', null, 'CHI'), h('span.l2', null, 'LEAGUE')),
      h('div.tag', null, 'Take the worst 3v3 bending team in the land from a muddy fish-market pit to the Grand Arena. Draft. Train. Coach. Or jump in and bend yourself.'),
      menu,
      h('div.foot', null, 'An original pro-bending management game · number keys switch screens · Esc pauses'),
    ));
  }

  /** The training-dummy tutorial, then back to the title (and `then`, if given). */
  private runTutorial(then?: () => void): void {
    this.inMatch = true;
    lobbyMusic.stop();
    this.root.className = 'in-match';
    this.root.replaceChildren();
    this.engine.dimmed = false;
    new TutorialView(this.engine, {
      onFinish: () => {
        markTutorialDone();
        this.inMatch = false;
        if (this.settings.music) lobbyMusic.play();
        this.title();
        then?.();
      },
    });
  }

  private newCareerModal(): void {
    let palette = 0;
    const name = h('input', { type: 'text', maxlength: 18, value: PLAYER_NAMES.city }) as HTMLInputElement;
    const mascot = h('select', null, ...[PLAYER_NAMES.mascot, ...MASCOTS].map((m) => h('option', { value: m }, m))) as HTMLSelectElement;
    const full = () => `${name.value.trim() || PLAYER_NAMES.city} ${mascot.value}`;
    const preview = h('div', { style: 'display:grid;place-items:center;gap:6px;text-align:center' });
    const drawPreview = () => preview.replaceChildren(html(crest(full(), PALETTES[palette], 84)), h('div', { style: 'font-family:var(--display);font-size:calc(19px * var(--ts, 1));max-width:150px' }, full()));
    name.addEventListener('input', drawPreview);
    mascot.addEventListener('change', () => { ui.soft(); drawPreview(); });
    const swatches = h('div.swatches');
    const drawSwatches = () => swatches.replaceChildren(...PALETTES.map((p, i) => h(`button.swatch${i === palette ? '.on' : ''}`, {
      onclick: () => { palette = i; ui.soft(); drawSwatches(); drawPreview(); }, 'aria-label': `Colours ${i + 1}`,
    }, h('i', { style: `background:${p.primary}` }), h('i', { style: `background:${p.trim}` }))));
    drawSwatches();
    drawPreview();
    const start = () => {
      if (this.career && !confirm('Start over? Your current career will be replaced.')) return;
      const c = newCareer((Date.now() ^ (Math.random() * 1e9)) >>> 0, { city: name.value, mascot: mascot.value });
      c.teams.player.colors = { ...PALETTES[palette] };
      c.flags.onboarding = true;
      this.career = c;
      this.save();
      close();
      ui.fanfare();
      this.screen = 'hub';
      this.enterShell();
    };
    const close = modal(h('div', null,
      h('h2', null, 'Found your club'),
      h('p.lead', null, 'Every legend starts somewhere. Yours starts behind a fish market.'),
      h('div.grid', { style: 'grid-template-columns:1fr auto;align-items:center' },
        h('div', null,
          h('div.field', null, h('label', null, 'Home town'), name),
          h('div.field', null, h('label', null, 'Mascot — the announcer will shout it 📣'), mascot),
          h('div.field', null, h('label', null, 'Team colours'), swatches)),
        preview),
      h('div.modal-actions', null,
        h('button.btn.ghost', { onclick: () => close() }, '↩ Cancel'),
        h('button.btn.primary.big', { onclick: start }, '🚀 Start career')),
    ));
    setTimeout(() => name.select(), 50);
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') start(); });
  }

  private settingsModal(): void {
    const s = this.settings;
    const vol = h('input', { type: 'range', min: 0, max: 100, value: Math.round(s.volume * 100) }) as HTMLInputElement;
    const volOut = h('span', null, `${Math.round(s.volume * 100)}%`);
    vol.addEventListener('input', () => {
      s.volume = Number(vol.value) / 100;
      volOut.textContent = `${vol.value}%`;
      this.engine.setVolume(s.volume);
      ui.setVolume(s.volume);
      announcer.setVolume(s.volume);
      saveSettings(s);
    });
    vol.addEventListener('change', () => ui.coin());
    const sens = h('input', { type: 'range', min: 20, max: 300, value: Math.round(s.sensitivity * 100) }) as HTMLInputElement;
    const sensOut = h('span', null, s.sensitivity.toFixed(2));
    sens.addEventListener('input', () => {
      s.sensitivity = Number(sens.value) / 100;
      sensOut.textContent = s.sensitivity.toFixed(2);
      this.engine.input.setSensitivity(s.sensitivity);
      saveSettings(s);
    });
    const speed = h('div.seg');
    const drawSpeed = () => speed.replaceChildren(...[1, 2, 4].map((v) => h(`button${s.speed === v ? '.on' : ''}`, {
      onclick: () => { s.speed = v; saveSettings(s); ui.soft(); drawSpeed(); },
    }, `${v}x`)));
    drawSpeed();
    const show = h('div.seg');
    const drawShow = () => show.replaceChildren(...([['On', false], ['Skip it', true]] as const).map(([label, skip]) => h(`button${s.skipIntros === skip ? '.on' : ''}`, {
      onclick: () => { s.skipIntros = skip; saveSettings(s); ui.soft(); drawShow(); },
    }, label)));
    drawShow();
    const music = h('div.seg');
    const drawMusic = () => music.replaceChildren(...([['On', true], ['Off', false]] as const).map(([label, on]) => h(`button${s.music === on ? '.on' : ''}`, {
      onclick: () => { s.music = on; saveSettings(s); ui.soft(); if (on) lobbyMusic.play(); else lobbyMusic.stop(); drawMusic(); },
    }, label)));
    drawMusic();
    const voices = h('div.seg');
    const drawVoices = () => voices.replaceChildren(...([['Full booth', 'full'], ['Announcer only', 'solo'], ['Off', 'off']] as const).map(([label, v]) => h(`button${s.commentary === v ? '.on' : ''}`, {
      onclick: () => { s.commentary = v; saveSettings(s); announcer.setMode(v); ui.soft(); drawVoices(); },
    }, label)));
    drawVoices();
    const text = h('div.seg');
    const drawText = () => text.replaceChildren(...TEXT_SIZES.map(([label, v]) => h(`button${s.textSize === v ? '.on' : ''}`, {
      onclick: () => { s.textSize = v; saveSettings(s); applyTextSize(v); ui.soft(); drawText(); },
    }, label)));
    drawText();
    const diff = h('div.seg');
    const drawDiff = () => diff.replaceChildren(...([['Story', 'story'], ['Normal', 'normal'], ['Hard', 'hard']] as const).map(([label, v]) => h(`button${s.difficulty === v ? '.on' : ''}`, {
      onclick: () => { s.difficulty = v; saveSettings(s); ui.soft(); drawDiff(); },
    }, label)));
    drawDiff();
    const team = h('div.seg');
    const drawTeam = () => team.replaceChildren(...([['Red / blue', 'standard'], ['Orange / blue (colour-blind)', 'colorblind'], ['Off', 'off']] as const).map(([label, v]) => h(`button${(s.teamHighlight ?? 'standard') === v ? '.on' : ''}`, {
      onclick: () => { s.teamHighlight = v; saveSettings(s); teamHighlight(true); ui.soft(); drawTeam(); },
    }, label)));
    drawTeam();
    const close = modal(h('div', null,
      h('h2', null, '⚙️ Settings'),
      h('div.field', null, h('label', null, 'Text size'), text),
      h('div.field', null, h('label', null, 'Play difficulty', info('difficulty')), diff,
        h('p.field-note', null, 'How sharp rival benders are when you play a match yourself. Their stats never change, only how fast they react and aim.')),
      h('div.field', null, h('label', null, 'Volume'), h('div.row', null, vol, volOut)),
      h('div.field', null, h('label', null, 'Mouse sensitivity (play mode)'), h('div.row', null, sens, sensOut)),
      h('div.field', null, h('label', null, 'Team colours in matches'), team,
        h('p.field-note', null, 'A glow, a foot ring and name plates show who is on your side and who is a rival, whatever kits they wear. Applies from the next match.')),
      h('div.field', null, h('label', null, 'Default watch speed'), speed),
      h('div.field', null, h('label', null, 'Pre-match show'), show),
      h('div.field', null, h('label', null, 'Lobby music'), music),
      h('div.field', null, h('label', null, 'Commentary'), voices,
        h('p.field-note', null, 'Full booth adds a co-host who reacts to big plays and talks in the quiet moments.')),
      this.career ? h('div.field', null, h('label', null, 'Help'), h('button.btn.small', { onclick: () => { close(); this.tour(); } }, '🗺️ Replay the tour')) : null,
      this.career?.flags.onboarding && this.nextUnlock() ? h('div.field', null, h('label', null, 'Features'),
        h('button.btn.small', {
          onclick: () => {
            if (!confirm('Open every screen and system now? New careers normally unlock them over the first season.')) return;
            this.c.flags.onboarding = false;
            close();
            ui.good();
            this.commit();
          },
        }, '🔓 Show all features'),
        h('p.field-note', null, 'For experienced coaches. New careers open one system every week or so.')) : null,
      this.career ? h('div.field', null, h('label', null, 'Danger zone'), h('button.btn.danger.small', {
        onclick: () => {
          if (!confirm('Delete your career save? This cannot be undone.')) return;
          deleteCareer();
          this.career = null;
          close();
          this.title();
        },
      }, '🗑️ Delete career save')) : null,
      h('div.modal-actions', null, h('button.btn.primary', { onclick: () => close() }, '✅ Done')),
    ));
  }

  // -------------------------------------------------------------- shell --

  private enterShell(): void {
    this.engine.dimmed = true;
    this.render();
    if (!this.c.flags.tutorial) this.tour();
  }

  private render(): void {
    if (!this.career || this.inMatch) return;
    const c = this.c;
    const me = this.me;
    // Flair tiers follow the league's spread of OVRs; one of ours climbing to the top earns a shout.
    for (const id of refreshFlair(c)) {
      const t = me.roster.includes(id) ? flairTier(c.benders[id]) : null;
      if (t) toast(`${display(c.benders[id])} is now a ${TIER_INFO[t].name}! ${t === 'legend' ? 'The crown fits.' : 'Look at that shine.'}`, 'good', TIER_INFO[t].icon);
    }
    const offers = c.flags.sponsorOffer && c.sponsors.length < 2;
    const live = c.phase !== 'offseason';
    const bids = openBids(c).length;
    const badges: Partial<Record<Screen, string>> = {
      train: c.trainingPoints > 0 && live ? String(c.trainingPoints) : '',
      tree: this.canUnlock() ? '✦' : '',
      club: offers ? '!' : '',
      scout: bids ? String(bids) : c.phase === 'offseason' ? '!' : '',
    };
    const played = c.fixtures.filter((f) => f.result && (f.home === c.playerTeam || f.away === c.playerTeam)).sort((a, b) => a.week - b.week);
    const form = played.slice(-5).map((f) => f.result!.winner === c.playerTeam);
    const weeks = seasonWeeks(c);
    const items = this.dockItems();
    const dock = h('nav.dock', { 'aria-label': 'Screens' }, ...items.flatMap((d, i) => {
      const on = this.screen === d.screen;
      const key = i < 9 ? String(i + 1) : i === 9 ? '0' : '';
      const btn = h(`button.dock-btn${on ? '.on' : ''}`, {
        style: `--tint:${d.tint}`, 'data-hint': d.hint, 'aria-label': `${d.label}: ${d.hint}`, 'aria-current': on ? 'page' : null,
        onclick: () => this.go(d.screen),
      },
      h('span.dock-ico', null, d.icon),
      h('span.dock-lbl', null, d.label),
      key ? h('span.dock-key', null, key) : null,
      badges[d.screen] ? h('span.dock-badge', null, badges[d.screen]!) : null);
      return i > 0 && items[i - 1].group !== d.group ? [h('i.dock-gap'), btn] : [btn];
    }));
    // The hover hint: one bubble above whichever tile the mouse is on (mouse only; touch has the labels).
    document.querySelector('.dock-tip')?.remove();
    const showTip = (e: PointerEvent) => {
      document.querySelector('.dock-tip')?.remove();
      const btn = (e.target as HTMLElement).closest<HTMLElement>('.dock-btn');
      if (!btn || e.pointerType !== 'mouse') return;
      const r = btn.querySelector('.dock-ico')!.getBoundingClientRect();
      document.body.append(h('div.dock-tip', { style: `left:${r.left + r.width / 2}px;top:${r.top - 12}px` }, btn.dataset.hint ?? ''));
    };
    dock.addEventListener('pointerover', showTip);
    dock.addEventListener('pointerleave', () => document.querySelector('.dock-tip')?.remove());
    dock.addEventListener('click', () => document.querySelector('.dock-tip')?.remove());
    // The season at a glance: week progress and the last five results, in the top bar.
    const season = h('div.season-pill', { title: 'Season progress and last five results' },
      h('span.sp-wk', null, c.phase === 'offseason' ? 'Off-season' : c.phase === 'playoffs' ? 'Playoffs' : `Week ${c.week}/${weeks}`),
      bar(c.phase === 'season' ? c.week - 1 : weeks, weeks),
      h('div.form-dots', null, ...Array.from({ length: 5 }, (_, i) => {
        const r = form[i - (5 - form.length)];
        return h(`i${r === undefined ? '' : r ? '.w' : '.l'}`, null, r === undefined ? '·' : r ? 'W' : 'L');
      })));
    const roundBtn = (icon: string, label: string, fn: () => void) =>
      h('button.round-btn', { onclick: fn, title: label, 'aria-label': label }, icon);
    const chip = (key: string, icon: string, value: number, label: string, title: string, extra = '') => {
      const changed = this.lastChips[key] !== undefined && this.lastChips[key] !== value;
      this.lastChips[key] = value;
      return h(`div.chip${changed ? '.bump' : ''}${extra}`, { title }, h('span.ico', null, icon), h('span', null, fmt(value)), h('span.lbl', null, label));
    };
    const topbar = h('header.topbar', null,
      h('div.brand', null, html(crest(me.name, me.colors, 34)), h('div', { style: 'min-width:0' },
        h('div.team-name', null, me.name),
        h('div.league-name', null, `${LEAGUES[c.tier].name} · Season ${c.season}`))),
      season,
      h('div.res', null,
        chip('money', '💰', c.money, 'coins', 'Coins', c.money < 0 ? '.pulse' : ''),
        chip('fans', '👥', c.fans, 'fans', 'Fans')),
      h('div.round-btns', null,
        h('button.round-btn.help', { onclick: () => this.showTip(), title: 'What is this screen?', 'aria-label': 'Help for this screen' }, '?'),
        roundBtn('⚙️', 'Settings', () => { ui.click(); this.settingsModal(); }),
        roundBtn('🚪', 'Back to title', () => { ui.back(); this.title(); })),
    );
    const main = h('main.main', null, this.screenEl());
    this.root.className = '';
    this.root.replaceChildren(h('div.shell.docked', { style: `--club:${me.colors.primary};--club2:${me.colors.secondary}` }, topbar, main, dock));
    // After any results or season modals have had a chance to open.
    window.setTimeout(() => this.announceUnlocks(), 700);
  }

  private screenEl(): HTMLElement {
    if (this.lockOf(this.screen)) this.screen = 'hub';
    const inner = this.tabEl(this.screen);
    // At most one strip above the content: the first-visit tip or the points summary.
    const strip = this.tipBanner() ?? this.pointsBar();
    if (strip) inner.prepend(strip);
    return inner;
  }

  private tabEl(s: Screen): HTMLElement {
    switch (s) {
      case 'hub': return this.hub();
      case 'roster': return this.roster();
      case 'tactics': return this.withBranch('mind', this.tactics());
      case 'moves': return this.withBranch('spirit', this.movesScreen());
      case 'train': return this.withBranch('body', this.trainScreen());
      case 'tree': return this.treeView();
      case 'scout': return this.scoutScreen();
      case 'league': return this.leagueScreen();
      case 'news': return this.newsScreen();
      case 'club': return this.club();
    }
  }

  /** Training and Skill Points as one short line, only on the screens that spend them. */
  private pointsBar(): HTMLElement | null {
    const training = this.screen === 'train' || this.screen === 'tree';
    if (!training && this.screen !== 'moves') return null;
    const c = this.c;
    return h('div.points-line', null,
      h('span', { title: 'Training Points: spend them on drills and moves. You get more every week.' }, '💎 ', h('b', null, String(c.trainingPoints)), ' Training Points'),
      training && this.unlocked('tree') ? h('span', { title: 'Skill Points: spend them on the Skill Tree. Win +2, loss +1.' }, '✦ ', h('b', null, String(c.skillPoints ?? 0)), ' Skill Points') : null);
  }

  private head(title: string, sub: string, ...actions: (HTMLElement | null)[]): HTMLElement {
    return h('div.screen-head', null, h('div', null, h('h2', null, title), h('div.sub', null, sub)), h('div.actions', null, ...actions));
  }

  /**
   * The first-week tour: a welcome card, then a spotlight on each part of Home
   * and the nav in turn. Replayable from the "?" button and Settings.
   */
  private tour(): void {
    if (this.screen !== 'hub') this.go('hub');
    const steps: [() => HTMLElement | null, string, string][] = [
      [() => null, `Welcome, coach!`, `Meet the ${this.me.name}: three benders, zero trophies and a home ring behind a fish market. Here's a quick look around.`],
      [() => this.root.querySelector('.hero'), 'Your next match', 'Every week you play one match. Press Play match to watch it, play it yourself, or skip to the result. Finish top 2 to go up a league.'],
      [() => this.root.querySelector('.dock'), 'Your club', 'Every screen is one tap away down here: your squad, the league table and more. A new tile appears every week or so, with a "NEW!" card when it does.'],
    ];
    let i = 0;
    const layer = h('div.coach-layer');
    const ring = h('div.coach-ring');
    const bubble = h('div.coach-bubble');
    layer.append(ring, bubble);
    document.body.append(layer);
    const done = () => {
      layer.remove();
      window.removeEventListener('resize', draw);
      this.c.flags.tutorial = true;
      this.save();
      this.render();
    };
    function place(target: HTMLElement | null): void {
      if (!target) {
        ring.style.display = 'none';
        bubble.className = 'coach-bubble center';
        bubble.style.left = bubble.style.top = '';
        return;
      }
      target.scrollIntoView({ block: 'nearest' });
      const r = target.getBoundingClientRect();
      const pad = 8;
      ring.style.display = '';
      Object.assign(ring.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
      bubble.className = 'coach-bubble';
      const bw = Math.min(420, window.innerWidth - 32);
      const right = r.right + 20 + bw < window.innerWidth;
      const below = r.bottom + 20 + 220 < window.innerHeight;
      const left = right && r.width < window.innerWidth / 3 ? r.right + 20 : Math.max(16, Math.min(r.left, window.innerWidth - bw - 16));
      const top = right && r.width < window.innerWidth / 3 ? Math.max(16, r.top) : below ? r.bottom + 20 : Math.max(16, r.top - 240);
      Object.assign(bubble.style, { left: `${left}px`, top: `${top}px`, width: `${bw}px` });
    }
    const draw = () => {
      const [target, title, text] = steps[i];
      bubble.replaceChildren(
        h('div.cb-step', null, `${i + 1} / ${steps.length}`),
        h('h3', null, title),
        h('p', null, text),
        h('div.cb-actions', null,
          h('button.btn.ghost.small', { onclick: () => { ui.soft(); done(); } }, '⏭ Skip tour'),
          h('button.btn.primary', { onclick: () => { ui.click(); if (++i >= steps.length) done(); else draw(); } }, i === steps.length - 1 ? "🚀 Let's go!" : '➡ Next')));
      place(target());
    };
    window.addEventListener('resize', draw);
    draw();
  }

  // ---------------------------------------------------------------- hub --

  private hub(): HTMLElement {
    const c = this.c;
    const f = nextFixture(c);
    // Three blocks: the match, what to do before it, and who starts. Nothing nested.
    const drama = this.unlocked('drama');
    return h('div.screen', null, h('div.stack', null, drama ? dilemmaPanel(c, () => this.commit()) : null, this.hero(f),
      this.nextUnlockLine(),
      h('div.hub-grid.even', null, this.todoPanel(), this.lineupPanel())));
  }

  /** "Next unlock: Tactics — week 3", while a new career is still opening up. */
  private nextUnlockLine(): HTMLElement | null {
    const next = this.c.flags.onboarding ? this.nextUnlock() : null;
    if (!next) return null;
    const U = UNLOCKS[next];
    const wait = U.week - this.c.week;
    return h('div.next-unlock', null, h('span', null, '🔓'), h('span', null, 'Next unlock: ', h('b', null, `${U.icon} ${U.name}`),
      ` · week ${U.week}${wait === 1 ? ' (after this match)' : ` (in ${wait} weeks)`}`));
  }

  private hero(f: Fixture | undefined): HTMLElement {
    const c = this.c;
    if (c.phase === 'offseason') {
      const last = c.trophies.find((t) => t.season === c.season);
      const talks = openRenewals(c).length;
      // Three numbered steps; the first one not done yet is the highlighted one.
      const steps: [string, string, string, boolean, () => void][] = [
        ['✍️', talks ? `Contracts (${talks} to settle)` : 'Contracts', 'Re-sign the benders you want to keep. Unsigned ones leave.', talks === 0, () => this.contracts()],
        ['🔭', 'Draft day', `${c.prospects.length} prospects are waiting. Sign one to fill your bench.`, !!c.flags.draftSeen, () => { c.flags.draftSeen = true; this.save(); this.go('scout'); }],
        ['🚀', `Start season ${c.season + 1}`, `Kick off in the ${LEAGUES[c.tier].name}.`, false, () => this.kickOffSeason()],
      ];
      const current = steps.findIndex((x) => !x[3]);
      return h('div.hero', null,
        h('div.kicker', null, '🌙 Off-season'),
        h('h2', { style: 'font-size:calc(34px * var(--ts, 1));margin:12px 0 6px' }, last ? `🏆 ${last.title}!` : `Season ${c.season} is in the books`),
        h('ol.stepper', null, ...steps.map(([icon, title, sub, done, fn], i) => h(`li${done ? '.done' : ''}${i === current ? '.now' : ''}`, null,
          h('span.st-num', null, done ? '✓' : String(i + 1)),
          h('div', null, h('b', null, `${icon} ${title}`), h('small', null, sub)),
          h(`button.btn${i === current ? '.primary' : ''}`, { onclick: () => { ui.click(); fn(); } }, i === steps.length - 1 ? '▶ Start' : done ? '👀 Open' : '➡ Go')))),
      );
    }
    if (!f) {
      return h('div.hero', null, h('div.kicker', null, 'Playoffs'), h('h2', { style: 'margin:12px 0' }, 'Waiting on other results…'),
        h('div.cta-row', null, h('button.btn.primary.big', { onclick: () => { this.afterMatchFlow([]); } }, '➡ Continue')));
    }
    const mine = f.home === c.playerTeam ? 0 : 1;
    const teams = [c.teams[f.home], c.teams[f.away]] as const;
    const opp = teams[1 - mine];
    const myOvr = teamOvr(c, this.me);
    const oppOvr = teamOvr(c, opp);
    const p = odds(myOvr + (mine === 0 ? 2 : 0), oppOvr + (mine === 1 ? 2 : 0));
    const kicker = c.phase === 'playoffs'
      ? (c.playoff?.final === f ? '🏆 THE FINAL' : '⚔️ PLAYOFF SEMI-FINAL')
      : `Week ${c.week} of ${seasonWeeks(c)} · ${LEAGUES[c.tier].short} · You are #${position(c)} of ${standings(c).length}`;
    const side = (t: Team) => {
      const l = lineupOf(c, t);
      return h('div.vs-team', null,
        html(crest(t.name, t.colors, 72)),
        h('div.tname', null, t.name),
        h('div.tmeta', null, t.id === c.playerTeam ? 'Your team' : this.recordOf(t.id)),
        explained('ovr', h('div.ovr-pill', null, `OVR ${teamOvr(c, t)}`)),
        t.id === c.playerTeam
          ? h('div.side-tag', null, `📣 Hype ${c.hype}`, info('hype'))
          : h('div.side-tag', null, `🎯 Plays like: ${this.skillOf(t)}`, info('botTier')),
        h('div.faces', null, ...l.map((b) => html(portrait(b, t.colors, { size: 36 })))));
    };
    const quip = p > 0.7 ? 'Heavy favourites. Do not trip.' : p > 0.5 ? 'Slight edge to us.' : p > 0.3 ? 'Underdogs. We love underdogs.' : p > 0.12 ? 'The bookies are laughing.' : 'The bookies have stopped laughing and started worrying for us.';
    const touch = matchMedia('(pointer: coarse)').matches;
    return h('div.hero', { style: `--home:${teams[0].colors.primary};--away:${teams[1].colors.primary}` },
      h('div.kicker', null, h('span.live', null, 'NEXT'), kicker, h('span', { style: 'margin-left:auto;color:var(--muted)' }, mine === 0 ? '🏠 Home' : '🚌 Away')),
      h('div.versus', null, side(teams[0]), h('div.vs-mid', null, h('div.vs', null, 'VS'), h('div.odds', null, `Win chance ${Math.round(p * 100)}%`),
        h('div.win-bar', { title: 'Win chance' }, h('i.h', { style: `width:${Math.round((mine === 0 ? p : 1 - p) * 100)}%` }), h('i.a', { style: `flex:1` }))), side(teams[1])),
      h('div.odds', { style: 'margin:-6px 0 10px' }, quip),
      h('div.stakes', null, h('b', null, 'At stake: '), this.stakesLine(f)),
      h('div.cta-row.play-row', null,
        h('button.btn.primary.huge', { onclick: () => this.modeChooser(touch) }, '▶ Play match'),
        this.unlocked('drama') && !talkGiven(c) ? h('button.btn.big.attn', { onclick: () => openTeamTalk(c, this.me.colors, () => this.commit()) },
          h('span.stackt', null, '📣 Team talk', h('small', null, 'Lift the mood first'))) : null),
    );
  }

  /** How you want to play this week's match, each with one line on what it means. */
  private modeChooser(touch: boolean): void {
    const pick = (icon: string, title: string, sub: string, fn: () => void, primary = false) =>
      h(`button.mode-card${primary ? '.primary' : ''}`, { onclick: () => { close(); fn(); } }, h('span.mc-icon', null, icon), h('b', null, title), h('small', null, sub));
    const close = modal(h('div', null,
      h('h2', null, 'How do you want to play?'),
      h('div.mode-cards', null,
        pick('📺', 'Watch live', 'Coach from the sideline in 3D. Call timeouts and make subs.', () => this.startMatch('watch'), true),
        pick('🎮', 'Play as a bender', touch ? 'Needs a mouse and keyboard.' : `Control one bender yourself. The AI plays the other two. Difficulty: ${this.settings.difficulty[0].toUpperCase()}${this.settings.difficulty.slice(1)}.`,
          () => touch ? toast('Playing as a bender needs a mouse & keyboard.', 'info', '🖱️') : this.chooseSeat()),
        pick('⚡', 'Quick sim', 'Skip straight to the result.', () => this.startMatch('sim'))),
      h('div.modal-actions', null, h('button.btn.ghost', { onclick: () => explain('rounds') }, '🎯 How a match is won'), h('button.btn.ghost', { onclick: () => close() }, '↩ Back'))));
  }

  /** The opponent's skill as a name (Pushover … Master), from their starting three. */
  private skillOf(t: Team): string {
    const l = lineupOf(this.c, t);
    if (!l.length) return '—';
    const avg = l.reduce((sum, b) => sum + tierOf(b, effectiveStats(b), t.tactics).reactionTicks, 0) / l.length;
    return skillName(avg);
  }

  /** One line on what this match means for the season. */
  private stakesLine(f: Fixture): string {
    const c = this.c;
    if (c.phase === 'playoffs') return c.playoff?.final === f ? `Win and you are champions of the ${LEAGUES[c.tier].name}!` : 'Win → into the final. Lose → the season is over.';
    const table = standings(c);
    const n = table.length;
    const pos = position(c);
    const me = table[pos - 1];
    const promo = c.tier < 3;
    const releg = c.tier > 0;
    if (!me.played) return 'Win → start the season on top. Top 4 make the playoffs' + (promo ? ', top 2 go up a league.' : '.');
    const gap = (i: number) => Math.max(0, table[i].points - me.points);
    const behind = (i: number, place: string) => (gap(i) ? ` (${gap(i)} pts behind ${place})` : '');
    if (promo && pos <= 2) return 'Win → stay in the promotion zone.';
    if (releg && pos > n - 2) return `Win → climb out of the relegation zone${gap(n - 3) ? ` (${gap(n - 3)} pts to safety)` : ''}.`;
    if (pos <= 4) return promo ? `Win → chase promotion${behind(1, '2nd')}. You're in a playoff spot.` : 'Win → stay in the top 4 for the playoffs.';
    return `Win → chase the playoffs${behind(3, '4th')}.`;
  }

  private recordOf(teamId: string): string {
    const s = standings(this.c).find((x) => x.team === teamId);
    return s ? `${s.won}W ${s.lost}L · ${s.points} pts` : '';
  }

  private lineupPanel(): HTMLElement {
    const l = lineupOf(this.c, this.me);
    const syn = synergiesOf(l.map((b) => b.element));
    return h('div.panel', null,
      h('h3', null, 'Starting three', h('span.right', null, h('button.btn.small.ghost', { onclick: () => this.go('roster') }, '✍️ Edit lineup'))),
      h('div.lineup-strip', null, ...l.map((b) => this.mini(b, () => this.benderModal(b)))),
      this.unlocked('drama') ? bondMeter(this.c) : null,
      this.unlocked('drama') ? this.chemChips(l, syn) : null,
    );
  }

  private mini(b: Bender, onclick?: () => void, extra = ''): HTMLElement {
    const injured = b.injuredWeeks > 0;
    return h(`div.mini-bender${extra}`, { onclick: onclick ? () => { ui.click(); onclick(); } : null },
      html(portrait(b, this.me.colors, { size: 44 })),
      h('div', { style: 'min-width:0' },
        h('div.mn', null, b.nickname || b.name.split(' ')[0]),
        h('div.ms', null, injured ? `🤕 Injured ${b.injuredWeeks}wk` : `${ELEMENT_ICON[b.element]} ${ELEMENT_NAME[b.element]} · LV ${b.level}`)),
      h('div.mo', null, String(benderOvr(b))));
  }

  private todoPanel(): HTMLElement {
    const c = this.c;
    const items: [string, string, string, () => void][] = [];
    const talks = openRenewals(c).length;
    const bids = openBids(c).length;
    const wantOut = this.benders().filter((b) => b.request);
    const open = (f: Feature) => this.unlocked(f);
    if (c.board?.ultimatum) items.push(['⚖️', 'The board have lost faith', 'Decide what gives before the new season.', () => openUltimatum(c, () => this.commit())]);
    if (wantOut.length && open('drama')) items.push(['🚪', `${display(wantOut[0])} wants out`, 'Start them, sit down for a talk, or sell.', () => this.benderModal(wantOut[0])]);
    if (bids && open('transfers')) items.push(['💰', `${bids} transfer offer${bids > 1 ? 's' : ''}`, 'Rival clubs want your benders. Offers lapse in two weeks.', () => { this.scoutTab = 'offers'; this.go('scout'); }]);
    if (talks) items.push(['✍️', `${talks} contract${talks > 1 ? 's' : ''} to settle`, 'Unsigned benders leave when the season starts.', () => this.contracts()]);
    if (c.trainingPoints > 0 && c.phase !== 'offseason' && open('training')) items.push(['💎', `Spend ${c.trainingPoints} training point${c.trainingPoints > 1 ? 's' : ''}`, 'Drills make benders better. Unspent points cap at 9.', () => this.go('train')]);
    if (c.flags.sponsorOffer && c.sponsors.length < sponsorSlots(c) && open('club')) items.push(['🤝', 'Sponsor offers waiting', 'Free money for silly goals.', () => this.go('club')]);
    const hurt = this.benders().filter((b) => b.injuredWeeks > 0);
    if (hurt.length) items.push(['🤕', `${hurt.length} bender${hurt.length > 1 ? 's' : ''} injured`, 'Check your lineup.', () => this.go('roster')]);
    const tired = lineupOf(c, this.me).filter((b) => b.fatigue >= 60);
    if (tired.length) items.push(['😮‍💨', `${display(tired[0])} is exhausted`, 'Rest them or sub in fresh legs.', () => this.go(open('training') ? 'train' : 'roster')]);
    if (this.me.roster.length < 4 && open('transfers')) items.push(['🪑', 'No bench!', 'Sign a 4th bender so you can sub and cover injuries.', () => this.go('scout')]);
    const cheapest = FACILITY_IDS.filter((u) => lvl(c, u) < FACILITY_MAX).map((u) => facilityCost(c, u)).sort((a, b) => a - b)[0];
    if (cheapest !== undefined && c.money >= cheapest + 150 && open('club')) items.push(['🏗️', 'You can afford a facility', 'Build up the club. Mind the weekly upkeep.', () => this.go('club')]);
    if (c.money < 0) items.push(['💸', 'You are in debt!', 'Win matches, get sponsors, or release someone.', () => this.go(open('club') ? 'club' : 'roster')]);
    // Items are pushed most urgent first; show three, the rest on request.
    const row = ([i, t, s, fn]: typeof items[number]) => h('div.todo', { onclick: () => { ui.click(); fn(); } },
      h('span.ti', null, i), h('div', null, h('div.tt', null, t), h('div.ts', null, s)), h('span.go', null, '→'));
    const list = h('div.stack', { style: 'gap:8px' }, ...items.slice(0, 3).map(row));
    const more = items.length > 3 ? h('button.btn.small.ghost', { onclick: () => { list.append(...items.slice(3).map(row)); more!.remove(); } }, `➕ More (${items.length - 3})`) : null;
    return h('div.panel', null, h('h3', null, '📌 Before the match'),
      items.length ? h('div', null, list, more) : h('div', { style: 'color:var(--muted);font-size:calc(17px * var(--ts, 1))' }, 'All caught up. Go win a match! 🎉'));
  }

  private seasonPanel(): HTMLElement {
    const c = this.c;
    const pos = position(c);
    const table = standings(c);
    const s = table.find((x) => x.team === c.playerTeam);
    const weeks = seasonWeeks(c);
    const done = c.phase === 'season' ? c.week - 1 : weeks;
    return h('div.panel', null,
      h('h3', null, '🏔️ The climb', h('span.right', null, `Best: ${LEAGUES[c.best.tier].short}`)),
      h('div.ladder', null, ...LEAGUES.map((l, i) => h(`div.rung${i < c.tier ? '.done' : i === c.tier ? '.here' : ''}`, null, h('b', null, `${i + 1}`), l.short))),
      h('div.sep'),
      c.phase === 'offseason' ? h('div', { style: 'color:var(--muted);font-size:calc(17px * var(--ts, 1))' }, 'Off-season. Fresh table next season.') : h('div', null,
        h('div.row', { style: 'justify-content:space-between;font-weight:700' }, h('span', null, `Position #${pos} of ${table.length}`), h('span', null, s ? `${s.won}W – ${s.lost}L` : '')),
        h('div', { style: 'font-size:calc(15px * var(--ts, 1));color:var(--muted);margin:6px 0' }, c.phase === 'playoffs' ? 'Playoffs!' : `${done}/${weeks} weeks played · Top 4 make the playoffs${c.tier < 3 ? ' · Top 2 promoted' : ''}`),
        bar(done, weeks, 'info')),
      c.streak >= 2 ? h('div', { style: 'margin-top:10px;font-weight:700;color:var(--fire)' }, `🔥 ${c.streak}-match win streak`) : null,
    );
  }

  private newsItem(x: Career['news'][number]): HTMLElement {
    const tag = { good: '✅', bad: '⚠️', funny: '😂', neutral: '📣' }[x.tone];
    return h(`div.news-item.${x.tone}`, null, h('span.nw', null, `S${x.season} W${x.week}`), h('span.ntag', null, tag),
      h('span', null, x.headline ? h('b.nh', null, x.headline) : null, x.text));
  }

  /** A bender's three traits as F–S grade chips. Hidden ones show as question marks. */
  private traitChips(b: Bender, hidden = false): HTMLElement {
    const linked = this.linkedTraits(b);
    return h('div.traits', null, ...traitsOf(b).map((t) => {
      const def = TRAITS[t.id];
      const g = gradeLetter(t.grade);
      const combo = linked.get(t.id);
      return hidden ? h('span.trait.g-unknown', { title: 'Scout more to reveal' }, `${def.icon} ${def.name} `, h('b', null, '?'))
        : h(`span.trait.g-${g}${combo ? '.linked' : ''}`, { title: `${def.name} ${g}: ${def.effect(t.grade - 3)}${combo ? `\n🔗 Powers the ${combo} combo` : ''}` },
          combo ? h('i.link', null, '🔗') : null, `${def.icon} ${def.name} `, h('b', null, g));
    }));
  }

  /** For a starter: which of their traits feed an active combo (trait → combo name). */
  private linkedTraits(b: Bender): Map<TraitId, string> {
    const out = new Map<TraitId, string>();
    const l = lineupOf(this.c, this.me);
    if (!l.includes(b)) return out;
    for (const a of traitCombos(l).active) {
      a.combo.pair.forEach((id, i) => { if (a.holders[i] === b) out.set(id, a.combo.name); });
    }
    return out;
  }

  /** Small chips for the hub: element combos and trait combos that are on. */
  private chemChips(l: Bender[], syn: ReturnType<typeof synergiesOf>): HTMLElement | null {
    const { active } = traitCombos(l);
    if (!syn.length && !active.length) return null;
    return h('div.row.wrap', { style: 'margin-top:10px;gap:6px' },
      ...syn.map((s) => h('span.quirk', { title: s.desc }, `✨ ${s.name}`)),
      ...active.map((a) => h(`span.combo-chip.t${Math.min(3, a.tier)}`, { title: `${a.combo.flavour} ${bonusText(a.bonus)} to the lineup` }, `${a.combo.icon} ${a.combo.name} `, h('b', null, tierLabel(a.tier)))));
  }

  /**
   * Team chemistry: the trait combos the starting three have switched on,
   * the ones a single trait away, and the element combo. Shown on Roster
   * and Tactics so it is obvious that good traits pay off together.
   */
  private chemistryPanel(l: Bender[], compact = false): HTMLElement {
    const { active, near } = traitCombos(l);
    const syn = synergiesOf(l.map((b) => b.element));
    const who = (b: Bender) => b.nickname || b.name.split(' ')[0];
    const tag = (b: Bender, id: TraitId) => {
      const t = traitsOf(b).find((x) => x.id === id);
      const g = gradeLetter(t ? t.grade : 3);
      return h(`span.trait.g-${g}`, null, `${TRAITS[id].icon} ${who(b)} `, h('b', null, g));
    };
    const activeCards = active.map((a) => h(`div.combo.on.t${Math.min(3, a.tier)}`, null,
      h('div.combo-icon', null, a.combo.icon),
      h('div.combo-body', null,
        h('div.combo-name', null, a.combo.name, h('span.combo-tier', null, tierLabel(a.tier)), a.holders[0] === a.holders[1] ? h('span.combo-solo', { title: 'One bender has both halves: one tier better' }, 'SOLO') : null),
        h('div.combo-pair', null, tag(a.holders[0], a.combo.pair[0]), h('span.plus', null, '+'), tag(a.holders[1], a.combo.pair[1])),
        h('div.combo-bonus', null, `${bonusText(a.bonus)} to all three`))));
    const nearRows = (compact ? near.slice(0, 2) : near).map((n) => h('div.combo.near', null,
      h('div.combo-icon', null, n.combo.icon),
      h('div.combo-body', null,
        h('div.combo-name', null, n.combo.name, h('span.combo-tier.dim', null, 'one trait away')),
        h('div.combo-pair', null, tag(n.have.bender, n.have.trait), h('span.plus', null, '+'),
          h('span.trait.g-unknown.need', null, `${TRAITS[n.need].icon} ${TRAITS[n.need].name} `, h('b', null, `${gradeLetter(COMBO_GRADE)}+`))),
        h('div.combo-bonus.dim', null, n.best >= 0 ? `Best in lineup: ${gradeLetter(n.best)}. Coach it up, or start someone with it.` : 'Nobody in the lineup has it. Start or sign a bender who does.'))));
    return h('div.panel.chem', null,
      h('h3', null, '🔗 Team chemistry', h('span.chem-count', null, active.length ? `${active.length} combo${active.length > 1 ? 's' : ''} on` : 'no combos yet')),
      h('div.chem-hint', null, `Two traits click when both are ${gradeLetter(COMBO_GRADE)} or better in your starting three. The higher the grades, the bigger the bonus.`),
      activeCards.length ? h('div.combos', null, ...activeCards) : null,
      nearRows.length ? h('div.combos', null, ...nearRows) : null,
      !activeCards.length && !nearRows.length ? h('div.chem-empty', null, 'No B-grade traits in the lineup yet, so no combos are close. Coach traits up in the Mentor Hall, or sign stronger benders.') : null,
      h('div.chem-el', null, syn.length ? `✨ Element combo: ${syn.map((x) => `${x.name} (${x.desc})`).join(' · ')}` : '✨ No element combo. Mix elements to unlock one.'));
  }

  // ------------------------------------------------------------- roster --

  private roster(): HTMLElement {
    const list = this.benders();
    return h('div.screen', null,
      this.head('Squad', `${list.length}/${ROSTER_MAX} benders · the first ${LINEUP} healthy ones start · tap a bender for everything about them`,
        this.unlocked('transfers') ? h('button.btn', { onclick: () => this.go('scout') }, '🔭 Find benders') : null),
      h('div.cards', null, ...list.map((b, i) => this.card(b, i))),
      this.unlocked('drama') ? this.chemistryPanel(lineupOf(this.c, this.me)) : null);
  }

  private card(b: Bender, slot: number, colors: TeamColors = this.me.colors, onclick?: () => void): HTMLElement {
    const injured = b.injuredWeeks > 0;
    const starter = lineupOf(this.c, this.me).includes(b);
    const tag = injured ? h('span.slot-tag.hurt', null, `HURT ${b.injuredWeeks}W`) : slot >= 0 ? h(`span.slot-tag${starter ? '.starter' : ''}`, null, starter ? 'STARTER' : 'BENCH') : null;
    const card = h(`div.bcard.${b.element}${injured ? '.injured' : ''}`, { onclick: () => { ui.click(); (onclick ?? (() => this.benderModal(b)))(); }, style: `animation-delay:${Math.max(0, slot) * 50}ms` },
      tag,
      h('div.top', null,
        html(portrait(b, colors, { size: 72 })),
        h('div.who', null,
          h('div.ovr', null, String(benderOvr(b))), explained('ovr', h('div.ovr-l', null, 'OVR')),
          h('div.nick', null, b.nickname ? `"${b.nickname}"` : b.name.split(' ')[0]),
          h('div.realname', null, `${b.name} · ${b.age}y`),
          h('div.elem', null, html(elementGlyph(b.element, 14)), ELEMENT_NAME[b.element]))),
      // Their three best stats only; the full sheet, traits, mood and fatigue live in the bender modal.
      h('div.stats', null, ...[...STAT_IDS].sort((x, y) => b.stats[y] - b.stats[x]).slice(0, 3)
        .map((s) => h('div.st', null, h('span', null, STAT_SHORT[s]), bar(b.stats[s]), h('b', null, String(b.stats[s]))))),
      h('div.foot', null, h('span.lvl', null, `LV ${b.level}`), starsEl(b.potential), flairBadge(b), this.squadChips(b), ...b.quirks.slice(0, 1).map((q) => this.quirkChip(q))),
    );
    return card;
  }

  /** Captain's armband and a transfer request, for the player's own benders. */
  private squadChips(b: Bender): HTMLElement | null {
    if (!this.me.roster.includes(b.id)) return null;
    const cap = captainOf(this.c)?.id === b.id;
    if (!cap && !b.request) return null;
    return h('span.row', { style: 'gap:4px' }, cap ? h('span.cap-chip', { title: 'Captain' }, 'C') : null, b.request ? h('span.contract-chip.warn', { title: 'Transfer request' }, '🚪 Wants out') : null);
  }

  private contracts(): void {
    openContracts(this.c, this.me.colors, () => this.commit());
  }

  private benderModal(b: Bender): void {
    const c = this.c;
    const roster = this.me.roster;
    const idx = roster.indexOf(b.id);
    const starter = idx >= 0 && idx < LINEUP;
    const mood = b.morale > 65 ? 'Buzzing' : b.morale > 40 ? 'Content' : b.morale > 20 ? 'Grumpy' : 'Miserable';
    const swapButtons = idx < 0 ? [] : roster.map((id, j) => ({ other: c.benders[id], j })).filter(({ j }) => (starter ? j >= LINEUP : j < LINEUP))
      .map(({ other, j }) => h('button.btn.small', { onclick: () => { swapRoster(c, idx, j); ui.good(); toast(starter ? `${display(other)} moves into the lineup` : `${display(b)} is starting!`, 'good', '🔁'); close(); this.commit(); } },
        starter ? `⇄ Bench for ${display(other)}` : `⇄ Start over ${display(other)}`));
    // Three tabs instead of one long scroll: who they are, how they fight, what they're made of.
    let tab: 'overview' | 'moves' | 'traits' = 'overview';
    const overview = () => h('div', null,
      flairLine(b),
      h('div.row', { style: 'margin-top:4px' }, h('span.lvl', null, `Level ${b.level} · XP ${b.xp}/${xpToLevel(b.level)}`), h('div', { style: 'flex:1' }, bar(b.xp, xpToLevel(b.level), 'info'))),
      h('div.stat-rows', null, ...STAT_IDS.map((s) => h('div.stat-row', null, h('span', null, STAT_LABEL[s]), bar(b.stats[s], 100, 'thick'), h('b', null, String(b.stats[s]))))),
      b.quirks.length ? h('div.sublabel', null, 'QUIRKS', info('quirks')) : null,
      h('div.row.wrap', { style: 'gap:6px;margin-bottom:12px' }, ...b.quirks.map((q) => h(`span.quirk${QUIRKS[q].good ? '' : '.neg'}`, null, `${QUIRKS[q].name} — ${QUIRKS[q].desc}`))),
      h('div.bm-status', null,
        h('span', null, `Mood: ${mood}`), h('span', null, `Fatigue ${b.fatigue}`),
        b.injuredWeeks ? h('span.bad', null, `Injured ${b.injuredWeeks} week(s)`) : null,
        idx >= 0 ? h('span', null, ROLE_LABEL[expectedRole(c, b)]) : null),
      h('div.kv.kv-click', { title: 'Open full stats', onclick: () => { ui.click(); this.statsModal(b); } },
        h('div', null, h('b', null, String(b.career.matches)), h('span', null, 'Matches')),
        h('div', null, h('b', null, b.career.rated ? ((b.career.ratingSum ?? 0) / b.career.rated).toFixed(1) : '—'), h('span', null, 'Avg rating')),
        h('div', null, h('b', null, String(b.career.knockouts)), h('span', null, 'Knockouts')),
        h('div', null, h('b', null, String(b.career.mvps)), h('span', null, 'MVPs'))),
      h('button.btn.small', { style: 'margin-top:8px', onclick: () => { ui.click(); this.statsModal(b); } }, '📊 Full career stats'),
      b.awards?.length ? h('div.tl-awards', { style: 'margin-top:10px' }, ...b.awards.map((t) => h('span.aw.mine', null, `🏅 ${t}`))) : null);
    const movesTab = () => h('div', null,
      h('div.bm-moves', null, ...ABILITY_SLOTS.map((slot) => {
        const m = abilityById(b.element, movesOf(b)[slot]);
        return m ? h('div.bm-move', null, h('span', null, slot === 'ultimate' ? 'Ultimate' : slot[0].toUpperCase() + slot.slice(1)), h('b', null, m.name), h('p', null, m.blurb)) : null;
      })),
      idx >= 0 ? h('button.btn.small.primary', { style: 'margin-top:10px', onclick: () => { close(); this.selectedTrainee = b.id; this.go('moves'); } }, '🌀 Learn new moves') : null);
    const traitsTab = () => h('div', null, h('div.sublabel', null, 'TRAITS', info('traits')), this.traitPanel(b, idx >= 0, () => close()), this.comboHints(b));
    const content = h('div.bm-content');
    const tabBar = h('div.dojo-tabs.bm-tabs');
    const draw = () => {
      tabBar.replaceChildren(...([['overview', '📋', 'Overview'], ['moves', '🌀', 'Moves'], ['traits', '🧬', 'Traits']] as const).map(([k, icon, label]) =>
        h(`button${tab === k ? '.on' : ''}`, { onclick: () => { if (tab === k) return; tab = k; ui.soft(); draw(); } }, h('span', null, icon), h('b', null, label))));
      content.replaceChildren(tab === 'overview' ? overview() : tab === 'moves' ? movesTab() : traitsTab());
    };
    draw();
    const body = h('div.detail', null,
      h('div.big-portrait', null, html(portrait(b, this.me.colors, { size: 200 })),
        h('div', { style: 'text-align:center;margin-top:10px' }, starsEl(b.potential), h('div', { style: 'font-size:calc(14px * var(--ts, 1));color:var(--muted)' }, 'Potential', info('potential')))),
      h('div', null,
        h('div', { style: `color:${ELEMENT_COLOR[b.element]};font-weight:800;letter-spacing:1px;font-size:calc(15px * var(--ts, 1));text-transform:uppercase` }, `${ELEMENT_ICON[b.element]} ${ELEMENT_NAME[b.element]}bender · Age ${b.age}`),
        h('h2', null, b.nickname ? `"${b.nickname}"` : b.name),
        h('div', { style: 'color:var(--muted)' }, `${b.name} · `, explained('ovr', h('span', null, `OVR ${benderOvr(b)}`)), ` · ${b.salary} coins/wk${idx >= 0 && contractLabel(b) ? ` · ${contractLabel(b)}` : ''}`),
        b.request && idx >= 0 ? h('div.request-note', null, `🚪 ${display(b)} has asked for a transfer. Rival clubs know it. Start them, talk them round, or sell when an offer comes.`) : null,
        tabBar, content,
        idx >= 0 ? h('div.modal-actions', { style: 'justify-content:flex-start' }, ...swapButtons,
          captainOf(c)?.id !== b.id ? h('button.btn.small', { onclick: () => { setCaptain(c, b.id); ui.good(); toast(`${display(b)} is captain`, 'good', '⭐'); close(); this.commit(); } }, '⭐ Make captain') : null,
          b.request ? h('button.btn.small.primary', { onclick: () => { const r = persuade(c, b.id); r.ok ? ui.good() : ui.bad(); toast(r.text, r.ok ? 'good' : 'bad', '🍵'); close(); this.commit(); } }, '🍵 Talk them round') : null,
          h('button.btn.small', { onclick: () => { ui.click(); close(); this.renameModal(b); } }, '✏️ Rename'),
          h('button.btn.small.danger', { onclick: () => {
            if (!confirm(`Release ${b.name}? They will leave the club for good.`)) return;
            const err = release(c, b.id);
            if (err) { toast(err, 'bad'); ui.bad(); return; }
            ui.back(); close(); this.commit();
          } }, 'Release')) : null,
      ),
    );
    const close = modal(body, { wide: true });
  }

/**
   * One bender's career, the way a shooter shows your profile: a big rating,
   * per-match averages, a form graph, their best night and every recent match.
   */
  private statsModal(b: Bender): void {
    const k = b.career;
    const log = k.log ?? [];
    // Only matches since ratings existed are rated; older ones count for the totals.
    const avg = k.rated ? (k.ratingSum ?? 0) / k.rated : 0;
    const per = (n: number | undefined) => (k.matches ? ((n ?? 0) / k.matches) : 0);
    const tracked = log.length > 0 || (k.damage ?? 0) > 0;
    const tierOf = (r: number) => (r >= 8 ? 'radiant' : r >= 6.5 ? 'gold' : r >= 5 ? 'silver' : r > 0 ? 'bronze' : 'none');
    const rankName = (r: number) => (r >= 8 ? 'Legend' : r >= 6.5 ? 'Star' : r >= 5 ? 'Solid' : r > 0 ? 'Struggling' : 'Unrated');
    const big = (v: string, label: string, sub = '') => h('div.st-big', null, h('b', null, v), h('span', null, label), sub ? h('i', null, sub) : null);
    const small = (v: string, label: string) => h('div.st-small', null, h('b', null, v), h('span', null, label));
    const kd = (k.ringOuts ?? 0) ? (k.knockouts / (k.ringOuts ?? 1)).toFixed(2) : k.knockouts ? '∞' : '—';
    const body = h('div.stats-page', null,
      h(`div.st-hero.${b.element}`, null,
        html(portrait(b, this.me.colors, { size: 96 })),
        h('div', { style: 'flex:1;min-width:0' },
          h('div.st-el', { style: `color:${ELEMENT_COLOR[b.element]}` }, `${ELEMENT_ICON[b.element]} ${ELEMENT_NAME[b.element]}bender · Age ${b.age} · OVR ${benderOvr(b)}`),
          h('h2', null, b.nickname ? `"${b.nickname}"` : b.name),
          h('div.st-sub', null, `${k.matches} matches · ${k.wins}W–${k.matches - k.wins}L`)),
        h(`div.st-rank.${tierOf(avg)}`, null, h('b', null, avg ? avg.toFixed(1) : '—'), h('span', null, rankName(avg)), h('i', null, 'Avg rating'))),
      h('div.st-bigs', null,
        big(k.matches ? `${Math.round((k.wins / k.matches) * 100)}%` : '—', 'Win rate'),
        big(per(k.knockouts).toFixed(2), 'KOs / match'),
        big(tracked ? String(Math.round(per(k.damage))) : '—', 'Damage / match'),
        big(kd, 'KO : Out ratio', 'knockouts per time knocked out'),
        big(String(k.mvps), 'MVPs', k.matches ? `${Math.round((k.mvps / k.matches) * 100)}% of matches` : '')),
      h('div.st-smalls', null,
        small(String(k.knockouts), 'Knockouts'),
        small(String(k.pushes), 'Zone pushes'),
        small(tracked ? String(k.parries ?? 0) : '—', 'Parries'),
        small(tracked ? String(k.damage ?? 0) : '—', 'Damage dealt'),
        small(tracked ? String(k.taken ?? 0) : '—', 'Damage taken'),
        small(tracked ? String(k.ringOuts ?? 0) : '—', 'Times knocked out'),
        small(String(k.stands ?? 0), 'Last Stands won'),
        small(String(k.armies ?? 0), 'One-Man Army (1 vs 3)')),
      log.length ? h('div.st-section', null,
        h('div.sublabel', null, 'FORM · LAST ' + log.length),
        h('div.st-form', null, ...[...log].reverse().map((l) => h(`div.st-bar.${tierOf(l.rating)}${l.won ? '' : '.lost'}`, { style: `height:${Math.max(6, l.rating * 10)}%`, title: `${l.rating.toFixed(1)} vs ${l.opponent} (${l.won ? 'W' : 'L'} ${l.score})` }, l.mvp ? h('i', null, '⭐') : null)))) : null,
      k.best ? h('div.st-best', null,
        h('span.st-best-tag', null, '🏅 BEST MATCH'),
        h('b', null, k.best.rating.toFixed(1)),
        h('div', null, h('div', null, `vs ${k.best.opponent} · ${k.best.won ? 'Won' : 'Lost'} ${k.best.score}`), h('i', null, `S${k.best.season} W${k.best.week} · ${k.best.damage} dmg · ${k.best.knockouts} KO · ${k.best.pushes} pushes${k.best.mvp ? ' · MVP' : ''}`))) : null,
      h('div.st-section', null,
        h('div.sublabel', null, 'MATCH HISTORY'),
        log.length ? h('div.st-table', null,
          h('div.st-row.head', null, h('span', null, ''), h('span', null, 'Opponent'), h('span', null, 'Score'), h('span', null, 'Rating'), h('span', null, 'DMG'), h('span', null, 'KO'), h('span', null, 'Push'), h('span', null, 'Parry')),
          ...log.map((l) => h(`div.st-row${l.won ? '.win' : '.loss'}`, null,
            h('span.st-wl', null, l.won ? 'W' : 'L'),
            h('span.st-opp', null, h('b', null, l.opponent), h('i', null, `S${l.season} · W${l.week}`)),
            h('span', null, l.score),
            h(`span.st-rt.${tierOf(l.rating)}`, null, l.rating.toFixed(1), l.mvp ? ' ⭐' : ''),
            h('span', null, String(l.damage)), h('span', null, String(l.knockouts)), h('span', null, String(l.pushes)), h('span', null, String(l.parries)))))
          : h('div', { style: 'color:var(--muted);font-size:calc(17px * var(--ts, 1))' }, k.matches ? 'Match-by-match tracking starts from their next match.' : 'No matches yet. Put them in the lineup!')),
      h('div.modal-actions', null, h('button.btn', { onclick: () => close() }, '✖ Close')));
    const close = modal(body, { wide: true });
  }

  /** In the bender modal: the combos this bender's traits can join, and whether they are live. */
  private comboHints(b: Bender): HTMLElement | null {
    const l = lineupOf(this.c, this.me);
    const live = new Set(l.includes(b) ? traitCombos(l).active.map((a) => a.combo.id) : []);
    const mine = new Map(traitsOf(b).map((t) => [t.id, t.grade]));
    const rows = TRAIT_COMBOS.filter((c) => c.pair.some((id) => mine.has(id))).map((c) => {
      const [own, other] = mine.has(c.pair[0]) ? c.pair : [c.pair[1], c.pair[0]];
      const g = mine.get(own)!;
      const ready = g >= COMBO_GRADE;
      const both = mine.has(other);
      return h(`div.combo-hint${live.has(c.id) ? '.live' : ready ? '' : '.weak'}`, { title: `${c.flavour} ${bonusText(c.per)} per tier` },
        h('span', null, c.icon), h('b', null, c.name),
        h('span.ch-what', null, both ? `${TRAITS[own].name} + ${TRAITS[other].name}, both on this bender` : `${TRAITS[own].name} + ${TRAITS[other].name}`),
        h('span.ch-state', null, live.has(c.id) ? '● Active' : !ready ? `Needs ${TRAITS[own].name} ${gradeLetter(COMBO_GRADE)}+` : both ? 'Needs both B+' : `Pair with a ${gradeLetter(COMBO_GRADE)}+ ${TRAITS[other].name}`));
    });
    return rows.length ? h('div.combo-hints', null, h('div.sublabel', null, '🔗 TRAIT COMBOS'), ...rows) : null;
  }

  /** A quirk tag; tapping it explains the quirk. */
  private quirkChip(q: Bender['quirks'][number]): HTMLElement {
    const Q = QUIRKS[q];
    return explained('quirks', h(`span.quirk${Q.good ? '' : '.neg'}`, { onclick: (e: Event) => { e.stopImmediatePropagation(); explainEntry({ icon: Q.good ? '✨' : '⚠️', name: Q.name, text: Q.desc }); } }, Q.name));
  }

  /** The traits in full: grade, what it does, flavour, and the Mentor's coaching. */
  private traitPanel(b: Bender, mine: boolean, close: () => void): HTMLElement {
    const c = this.c;
    const cap = mentorCap(c);
    return h('div.trait-list', null, ...traitsOf(b).map((t) => {
      const def = TRAITS[t.id];
      const g = gradeLetter(t.grade);
      const cost = mentorCost(c, t.grade);
      const coach = mine && cap >= 0 && t.grade < cap ? h('button.btn.small', {
        title: `The mentor coaches ${def.name} up to ${gradeLetter(t.grade + 1)}`,
        onclick: () => {
          const err = mentorTrait(c, b.id, t.id);
          if (err) { toast(err, 'bad'); ui.bad(); return; }
          ui.level(); toast(`${def.name} is now ${gradeLetter(t.grade)}!`, 'good', '🧙'); close(); this.commit(); this.benderModal(b);
        },
      }, `🧙 → ${gradeLetter(t.grade + 1)} · ${cost.money}💰${cost.points ? ` ${cost.points}💎` : ''}`) : null;
      return h(`div.trait-row.g-${g}`, null,
        h('span.tg', null, g),
        h('div', { style: 'flex:1;min-width:0' },
          h('div', { style: 'font-weight:800' }, `${def.icon} ${def.name}`, h('span', { style: 'font-weight:600;color:var(--muted);font-size:calc(15px * var(--ts, 1));margin-left:8px' }, def.effect(t.grade - 3))),
          h('div', { style: 'font-size:calc(15px * var(--ts, 1));color:var(--muted);font-style:italic' }, t.grade > 3 ? def.high : t.grade < 3 ? def.low : 'Average. Nothing to write home about.')),
        coach);
    }), mine && cap < 0 ? h('div', { style: 'font-size:calc(15px * var(--ts, 1));color:var(--muted)' }, '🧙 Build the Mentor Hall in the Club tab to coach traits up.') : null);
  }

  /** Your benders, your names: a full name and an optional nickname the HUD and feed use. */
  private renameModal(b: Bender): void {
    const name = h('input', { type: 'text', maxlength: 24, value: b.name }) as HTMLInputElement;
    const nick = h('input', { type: 'text', maxlength: 16, value: b.nickname, placeholder: 'Optional' }) as HTMLInputElement;
    const save = () => {
      const n = name.value.trim().replace(/\s+/g, ' ');
      if (!n) { toast('Every bender needs a name', 'bad'); ui.bad(); name.focus(); return; }
      b.name = n;
      b.nickname = nick.value.trim().replace(/^"+|"+$/g, '');
      ui.good();
      toast(`Say hello to ${display(b)}!`, 'good', '✏️');
      close();
      this.commit();
      this.benderModal(b);
    };
    const back = () => { close(); this.benderModal(b); };
    const close = modal(h('div', null,
      h('h2', null, 'Rename bender'),
      h('p.lead', null, 'The nickname is what the scoreboard and the commentary call them.'),
      h('div.field', null, h('label', null, 'Full name'), name),
      h('div.field', null, h('label', null, 'Nickname'), nick),
      h('div.modal-actions', null,
        h('button.btn.ghost', { onclick: back }, '↩ Cancel'),
        h('button.btn.primary', { onclick: save }, '✅ Save'))));
    for (const el of [name, nick]) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    setTimeout(() => name.select(), 50);
  }

  // ------------------------------------------------------------ tactics --

  /** Whether the optional fine-tuning drawer on the Tactics screen is open. */
  private tuneOpen = false;

  // --------------------------------------------------------- skill tree --

  private freshNode: NodeId | null = null;

  /** True when some open node on the tree is affordable right now. */
  private canUnlock(): boolean {
    const sp = this.c.skillPoints ?? 0;
    return BRANCH_IDS.some((b) => branchNodes(b).some((n) => nodeState(this.c, n.id) === 'open' && n.cost <= sp));
  }

  private buyNode(id: NodeId): void {
    const n = NODE[id];
    const err = unlockNode(this.c, id);
    if (err) { ui.bad(); toast(err, 'bad', '✦'); return; }
    ui.level(); confetti(90, [BRANCHES[n.branch].color, '#ffffff', '#ffcf4a']);
    toast(`${n.name} unlocked! ${n.desc}`, 'good', n.icon);
    this.freshNode = id;
    this.commit();
    window.setTimeout(() => { this.freshNode = null; }, 1200);
  }

  /** Tactics, Drills and Moves each show their Skill Tree branch on top. */
  private withBranch(branch: BranchId, inner: HTMLElement): HTMLElement {
    if (this.unlocked('tree')) inner.prepend(this.perkStrip(branch));
    return inner;
  }

  /** The branch strip on top of Tactics / Training / Moves: what you own and what is next. */
  private perkStrip(branch: BranchId): HTMLElement {
    const c = this.c;
    const br = BRANCHES[branch];
    const nodes = branchNodes(branch);
    const next = nodes.find((n) => nodeState(c, n.id) === 'open');
    const sp = c.skillPoints ?? 0;
    return h('div.perk-strip', { style: `--br:${br.color}` },
      h('div.ps-head', null, h('span', null, br.icon), h('b', null, `${br.name} branch`)),
      h('div.ps-nodes', null, ...nodes.map((n) => h(`span.ps-node.${nodeState(c, n.id)}`, { title: `${n.name}: ${n.desc}` }, n.icon))),
      next ? h('div.ps-next', null, h('small', null, 'Next'), h('b', null, `${next.icon} ${next.name}`), h('span', null, next.desc)) : h('div.ps-next', null, h('b', null, 'Branch mastered! 🏅')),
      next ? h(`button.btn.small${sp >= next.cost ? '.primary' : ''}`, { disabled: sp < next.cost, onclick: () => this.buyNode(next.id) }, `🔒 Unlock · ${next.cost} ✦`) : null);
  }

  private treeView(): HTMLElement {
    const c = this.c;
    const sp = c.skillPoints ?? 0;
    const owned = this.me.tree?.length ?? 0;
    const total = BRANCH_IDS.length * 5;
    const node = (id: NodeId, i: number) => {
      const n = NODE[id];
      const state = nodeState(c, id);
      const afford = state === 'open' && sp >= n.cost;
      return h(`button.tnode.${state}${afford ? '.afford' : ''}${this.freshNode === id ? '.fresh' : ''}`, {
        style: `--i:${i}`, disabled: state !== 'open',
        onclick: () => this.buyNode(id),
        title: state === 'locked' ? 'Unlock the node below first' : n.desc,
      },
        h('span.tn-orb', null, h('span.tn-icon', null, n.icon), state === 'owned' ? h('i.tn-check', null, '✓') : state === 'locked' ? h('i.tn-lock', null, '🔒') : null),
        h('span.tn-text', null,
          h('b', null, n.name),
          h('span', null, n.desc),
          state === 'owned' ? h('em.tn-cost.own', null, 'OWNED') : h('em.tn-cost', null, `${n.cost} ✦`)));
    };
    const branch = (b: BranchId) => {
      const br = BRANCHES[b];
      const nodes = branchNodes(b);
      const have = nodes.filter((n) => nodeState(c, n.id) === 'owned').length;
      return h(`div.tbranch${have === 5 ? '.mastered' : ''}`, { style: `--br:${br.color};--fill:${have / 5}` },
        h('div.tb-head', null,
          h('span.tb-icon', null, br.icon),
          h('div', null, h('b', null, br.name), h('small', null, `${br.blurb}`)),
          h('span.tb-count', null, `${have}/5`)),
        h('div.tb-track', null,
          h('i.tb-line'), h('i.tb-fill'),
          ...nodes.map((n, i) => node(n.id, i))),
        h('button.btn.small.ghost.tb-go', { onclick: () => this.go(b === 'mind' ? 'tactics' : b === 'body' ? 'train' : 'moves') }, `➡ ${br.tab}`));
    };
    return h('div.screen.tree-screen', null,
      h('div.tree-core', null,
        h('div.core-orb', null, h('span', null, '✦'), h('b', null, String(sp))),
        h('div.core-text', null,
          h('h2', null, 'Skill Tree'),
          h('p', null, 'Win matches to earn Skill Points (✦). Win +2, loss +1, promotion or trophy +3. Every node powers up the whole club for good.'),
          h('div.core-prog', null, h('span', null, `${owned}/${total} nodes`), bar(owned, total, 'good')))),
      h('div.tree-grid', null, ...BRANCH_IDS.map(branch)));
  }

  private tactics(): HTMLElement {
    const c = this.c;
    const t = this.me.tactics;
    const plan = fullTactics(this.me);
    const l = lineupOf(c, this.me);
    const f = nextFixture(c);
    const opp = f ? c.teams[f.home === c.playerTeam ? f.away : f.home] : null;
    const theirs = opp ? fullTactics(opp) : null;
    const pickPlaybook = (id: PlaybookId) => {
      if (plan.playbook === id) return;
      setPlaybook(this.me, id); ui.soft();
      toast(id === t.drilled ? `${PLAYBOOKS[id].name}: the squad already knows it.` : `${PLAYBOOKS[id].name} installed. It gets stronger every match you use it.`, 'info', PLAYBOOKS[id].icon);
      this.commit();
    };

    // The opponent, and what beats them.
    const edge = theirs ? matchup(plan.playbook, theirs.playbook) : 0;
    const counters = theirs ? counterTo(theirs.playbook) : [];
    const versus = opp && theirs ? h('div.tx-versus', null,
      html(crest(opp.name, opp.colors, 48)),
      h('div.tx-vs-text', null,
        h('div.tx-kicker', null, 'NEXT OPPONENT'),
        h('div.tx-vs-name', null, opp.name),
        h('div.tx-vs-style', null, `They play ${PLAYBOOKS[theirs.playbook].icon} ${PLAYBOOKS[theirs.playbook].name}`)),
      h(`div.tx-verdict.${edge > 0 ? 'good' : edge < 0 ? 'bad' : 'even'}`, null,
        edge > 0 ? '✓ You counter them' : edge < 0 ? '✗ They counter you' : counters.length ? 'Even matchup' : 'No counter exists'),
      edge <= 0 && counters.length ? h('button.btn.small.primary', { onclick: () => pickPlaybook(counters[0]) }, `Use ${PLAYBOOKS[counters[0]].icon} ${PLAYBOOKS[counters[0]].name}`) : null,
      h('button.btn.small.ghost', { onclick: () => this.clubProfile(opp) }, '🔍 Scout them')) : null;

    // Step 1: the playbook.
    const pb = PLAYBOOKS[plan.playbook];
    const known = familiarityBonus(plan.familiarity);
    const step1 = h('div.panel.tx-step', null,
      h('div.tx-step-head', null, h('span.tx-num', null, '1'), h('h3', null, 'Playbook'), h('span.tx-hint', null, 'How the whole team plays')),
      h('div.tx-books', null, ...PLAYBOOK_IDS.map((id) => {
        const vs = theirs ? matchup(id, theirs.playbook) : 0;
        return h(`button.tx-book${plan.playbook === id ? '.on' : ''}`, { onclick: () => pickPlaybook(id), title: PLAYBOOKS[id].desc },
          h('span.tx-book-icon', null, PLAYBOOKS[id].icon),
          h('span.tx-book-name', null, PLAYBOOKS[id].name),
          vs > 0 ? h('span.tx-dot.good', { title: 'Counters your next opponent' }) : vs < 0 ? h('span.tx-dot.bad', { title: 'Countered by your next opponent' }) : null);
      })),
      h('div.tx-chosen', null,
        h('div.tx-chosen-desc', null, h('b', null, `${pb.icon} ${pb.name}. `), pb.desc),
        h('div.tx-fam', null, h('span', null, `Squad knows it`), bar(plan.familiarity, 100, plan.familiarity >= 75 ? 'good' : 'info'), h('b', null, known ? `+${known} stats` : 'new'))));

    // Step 2: a job for each starter.
    const step2 = h('div.panel.tx-step', null,
      h('div.tx-step-head', null, h('span.tx-num', null, '2'), h('h3', null, 'Roles'), h('span.tx-hint', null, 'A job for each starter')),
      h('div.tx-roles', null, ...l.map((b) => {
        const current = roleOf(plan, b);
        return h('div.tx-role', null,
          html(portrait(b, this.me.colors, { size: 52 })),
          h('div.tx-role-body', null,
            h('div.tx-role-name', null, display(b), h('span', null, `${ELEMENT_ICON[b.element]} ${benderOvr(b)}`)),
            h('div.tx-role-pick', null, ...ROLE_IDS.map((r) => h(`button${current === r ? '.on' : ''}`, {
              title: `${ROLES[r].name}: ${ROLES[r].desc}`,
              onclick: () => { t.roles = { ...(t.roles ?? {}), [b.id]: r }; ui.soft(); this.commit(); },
            }, ROLES[r].icon))),
            h('div.tx-role-desc', null, h('b', null, ROLES[current].name), ` — ${ROLES[current].desc}`)));
      })),
      );
    const chem = this.chemistryPanel(l, true);

    // Step 3: everything else, folded away.
    const row = <T extends string>(label: string, defs: Record<T, { name: string; icon: string; desc: string }>, value: T, set: (v: T) => void) =>
      h('div.tx-tune-row', null,
        h('div.tx-tune-label', null, label),
        h('div', null,
          h('div.seg', null, ...(Object.keys(defs) as T[]).map((k) => h(`button${value === k ? '.on' : ''}`, { onclick: () => { set(k); ui.soft(); this.commit(); } }, `${defs[k].icon} ${defs[k].name}`))),
          h('div.tx-tune-desc', null, defs[value].desc)));
    const aggLabel = (a: number) => a < 30 ? '🐢 Careful' : a < 60 ? '⚖️ Balanced' : a < 85 ? '🔥 Aggressive' : '💥 All-out';
    const aggText = h('b', null, aggLabel(t.aggression));
    const slider = h('input', { type: 'range', min: 0, max: 100, value: t.aggression }) as HTMLInputElement;
    slider.addEventListener('input', () => { t.aggression = Number(slider.value); aggText.textContent = aggLabel(t.aggression); });
    slider.addEventListener('change', () => { ui.soft(); this.save(); });
    const tune = h('details.panel.tx-step.tx-tune', { open: this.tuneOpen || undefined },
      h('summary', null, h('span.tx-num', null, '3'), h('h3', null, 'Fine-tuning'), h('span.tx-hint', null, 'Optional. The defaults are fine.'), h('span.tx-chev', null, '▾')),
      h('div.tx-tune-row', null, h('div.tx-tune-label', null, 'Aggression'), h('div', null, h('div.tx-agg', null, slider, aggText))),
      row('Targets', TARGETS, plan.target, (v) => { t.target = v; }),
      plan.target === 'focus' ? h('div.tx-tune-row', null, h('div.tx-tune-label', null, 'Element'),
        h('div.seg', null, ...ALL_ELEMENTS.map((e) => h(`button${t.focusElement === e ? '.on' : ''}`, { onclick: () => { t.focusElement = e; ui.soft(); this.commit(); } }, `${ELEMENT_ICON[e]} ${ELEMENT_NAME[e]}`)))) : null,
      row('Ultimates', ULT_PLANS, plan.ults, (v) => { t.ults = v; }),
      row('Tempo', TEMPOS, plan.tempo, (v) => { t.tempo = v; }),
      row('Shape', SHAPES, plan.shape, (v) => { t.shape = v; }),
      row('When behind', LOSING_PLANS, plan.whenLosing, (v) => { t.whenLosing = v; }),
      row('When ahead', WINNING_PLANS, plan.whenWinning, (v) => { t.whenWinning = v; }));
    tune.addEventListener('toggle', () => { this.tuneOpen = (tune as HTMLDetailsElement).open; });

    return h('div.screen.tx', null,
      this.head('Tactics', 'Pick a playbook and give everyone a job. That is all you need.'),
      versus, step1, step2, this.unlocked('drama') ? chem : null, this.unlocked('finetune') ? tune : null);
  }

  // -------------------------------------------------------------- moves --

  /** Learn techniques with training points and cash, and pick one per slot. */
  private movesScreen(): HTMLElement {
    const c = this.c;
    const list = this.benders();
    if (!this.selectedTrainee || !list.some((b) => b.id === this.selectedTrainee)) this.selectedTrainee = list[0]?.id ?? null;
    const b = this.selectedTrainee ? c.benders[this.selectedTrainee] : null;
    const SLOT_LABEL: Record<AbilitySlot, [string, string]> = {
      primary: ['⚡', 'Primary · the jab'], secondary: ['💥', 'Secondary · the heavy'], utility: ['🧰', 'Utility · the trick'], ultimate: ['🌟', 'Ultimate · the finisher'],
    };
    const tags = (m: AbilityDef): string[] => {
      const t: string[] = [];
      if (m.spread) t.push(`×${m.spread.count}`);
      if (m.projectile?.pierce) t.push('PIERCE');
      if (m.onImpact) t.push('BURST');
      if (m.status?.burnSeconds || m.onImpact?.status?.burnSeconds) t.push('BURN');
      if (m.status?.rootSeconds) t.push('ROOT');
      if (m.status?.slow) t.push('SLOW');
      if (m.status?.frost) t.push('FROST');
      if (m.status?.knockup || m.onImpact?.status?.knockup) t.push('LAUNCH');
      if (m.kind === 'wall') t.push('WALL');
      if (m.heal) t.push('HEAL');
      if (m.chain) t.push(`COMBO ×${m.chain.length}`);
      if (m.projectile?.curve || m.chain?.some((x) => x.projectile?.curve)) t.push('CURVE');
      if (m.projectile?.rise) t.push('LOB');
      if (m.hazard) t.push('POOL');
      if (m.projectile && m.projectile.speed < 12) t.push('CREEPS');
      return t;
    };
    const meter = (label: string, v: number, max: number) => h('div.mv-stat', null, h('span', null, label), h('i', null, h('b', { style: `width:${Math.min(100, Math.round(v / max * 100))}%` })));
    const slotPanel = (bender: Bender, slot: AbilitySlot) => {
      const known = knownMoves(bender);
      const equipped = movesOf(bender)[slot];
      const cost = moveCost(slot, c);
      const cards = MOVE_BOOK[bender.element][slot].map((id) => {
        const m = abilityById(bender.element, id);
        if (!m) return null;
        const has = known.has(id);
        const on = equipped === id;
        const afford = c.trainingPoints >= cost.points && c.money >= cost.money;
        const count = m.spread?.count ?? 1;
        const action = on ? h('span.mv-on', null, '✓ Equipped')
          : has ? h('button.btn.small', { onclick: () => { equipMove(c, bender.id, slot, id); ui.good(); toast(`${display(bender)} will bring ${m.name}.`, 'good', '🌀'); this.commit(); } }, '🎒 Equip')
          : h(`button.btn.small.primary${afford ? '' : '.dim'}`, { onclick: () => this.learnMoveFlow(bender, slot, m) }, `📖 Learn · ${cost.points} 💎 · ${cost.money}`);
        return h(`div.mv-card.${bender.element}${on ? '.on' : ''}${has ? '' : '.locked'}`, null,
          h('div.mv-top', null, h('b.mv-name', null, m.name), has ? null : h('span.mv-lock', null, '🔒')),
          h('div.mv-blurb', null, m.blurb),
          h('div.mv-stats', null,
            meter('DMG', m.damage * count, 30),
            meter('PUSH', m.knockback, 22),
            slot === 'ultimate' ? meter('WIND-UP', m.castTime, 1.5) : meter('CHI', m.chiCost, 30)),
          h('div.mv-tags', null, ...tags(m).map((t) => { const g = tagTerm(t); return g ? explained(g, h('span', null, t)) : h('span', null, t); })),
          h('div.mv-act', null, action));
      });
      return h('div.panel.mv-slot', null, h('h3', null, SLOT_LABEL[slot][0], SLOT_LABEL[slot][1]), h('div.mv-grid', null, ...cards));
    };
    return h('div.screen.moves-screen', null,
      this.head('Moves & Techniques', 'Teach your benders new techniques with training points and cash, then pick what each one brings to the deck.'),
      h('div.pick-row', null, ...list.map((x) => this.mini(x, () => { this.selectedTrainee = x.id; this.render(); }, x.id === this.selectedTrainee ? '.on' : ''))),
      b ? h('div.mv-wrap', null, ...ABILITY_SLOTS.map((slot) => slotPanel(b, slot))) : null,
    );
  }

  private learnMoveFlow(b: Bender, slot: AbilitySlot, m: AbilityDef): void {
    const err = learnMove(this.c, b.id, slot, m.id);
    if (err) { toast(err, 'bad', '🔒'); ui.bad(); return; }
    this.save();
    ui.level(); confetti(30);
    const close = modal(h('div.mv-learned', null,
      h('div.mv-burst', { html: elementGlyph(b.element, 72) }),
      h('div.mv-kicker', null, 'NEW TECHNIQUE'),
      h('h2', null, m.name),
      h('div', { style: 'color:var(--muted);max-width:340px;margin:0 auto 14px' }, `${display(b)} learned it and will bring it to the next match. ${m.blurb}`),
      h('div.modal-actions', { style: 'justify-content:center' }, h('button.btn.primary', { onclick: () => close() }, "🚀 Let's go")),
    ), { onClose: () => this.render() });
  }

  // -------------------------------------------------------------- train --

  private trainScreen(): HTMLElement {
    const c = this.c;
    const list = this.benders();
    if (!this.selectedTrainee || !list.some((b) => b.id === this.selectedTrainee)) this.selectedTrainee = list[0]?.id ?? null;
    const b = this.selectedTrainee ? c.benders[this.selectedTrainee] : null;
    const tp = h('div.tp-big', null, ...Array.from({ length: 9 }, (_, i) => h(`i${i < c.trainingPoints ? '.on' : ''}`)));
    const drillCard = (id: Exclude<Drill, 'rest'>, icon: string, cls = '') => h(`button.drill${cls}`, { onclick: () => this.runDrill(id), title: DRILLS[id].blurb },
      cls ? h('span.sig', null, '★ Signature +25%') : null,
      h('span.di', null, icon), h('span.dn', null, DRILLS[id].name), h('span.dt', null, ...DRILLS[id].stats.map((t) => h('span', null, STAT_SHORT[t]))));
    const auto = h('button.btn.primary.auto-train', { onclick: () => this.runAutoTrain(), disabled: c.trainingPoints <= 0 },
      h('span', null, '⚡ Auto Train'), h('small', null, c.trainingPoints > 0 ? `Spend all ${c.trainingPoints} 💎` : 'No points left'));
    return h('div.screen.train-screen', null,
      this.head('Training', 'Play drills for big gains, or Auto Train to spend every point safely at a C grade.', tp, auto),
      h('div.pick-row', null, ...list.map((x) => this.mini(x, () => { this.selectedTrainee = x.id; this.render(); }, x.id === this.selectedTrainee ? '.on' : ''))),
      b ? h('div.grid.train-grid', null,
        h('div.drills', null,
          drillCard(SIGNATURE_DRILLS[b.element], ELEMENT_ICON[b.element], '.signature'),
          drillCard('dodge', '💨'),
          drillCard('target', '🎯'),
          drillCard('meditate', '🧘'),
          h('button.drill.rest', { onclick: () => this.runDrill('rest'), title: 'No mini-game. −35 fatigue, +morale.' },
            h('span.di', null, '🛌'), h('span.dn', null, 'Hammock Day'), h('span.dt', null, h('span', null, '−35 FATIGUE')))),
        this.card(b, -1)) : null,
    );
  }

  /** Spends every point through the career auto-planner, then reveals the haul bender by bender. */
  private runAutoTrain(): void {
    const c = this.c;
    if (c.trainingPoints <= 0) { toast('No training points left. They refill each week.', 'bad', '💎'); ui.bad(); return; }
    const list = this.benders();
    const before = Object.fromEntries(list.map((b) => [b.id, benderOvr(b)]));
    const sessions = autoTrain(c, list.map((b) => b.id));
    if (!sessions.length) { toast('Everyone is injured. Nobody can train this week.', 'bad', '🤕'); ui.bad(); return; }
    this.save();
    const rows = list.map((b) => {
      const mine = sessions.filter((x) => x.benderId === b.id);
      if (!mine.length) return null;
      const gains: Record<string, number> = {};
      for (const x of mine) for (const [st, v] of Object.entries(x.result.gains)) gains[st] = (gains[st] ?? 0) + (v ?? 0);
      const rests = mine.filter((x) => x.drill === 'rest').length;
      const after = benderOvr(b);
      return h('div.auto-row', null,
        h('span', { html: portrait(b, this.me.colors, { size: 44 }) }),
        h('div.auto-who', null, h('b', null, display(b)), h('small', null, `${mine.length - rests} drill${mine.length - rests === 1 ? '' : 's'}${rests ? ` · ${rests} rest` : ''} · fatigue ${b.fatigue}`)),
        h('div.gains', null, ...Object.entries(gains).map(([st, v], i) => h('div.gain', { style: `animation-delay:${0.15 + i * 0.1}s` }, h('b', null, `+${v}`), h('span', null, STAT_SHORT[st as keyof typeof STAT_SHORT])))),
        after > before[b.id] ? h('div.auto-ovr', null, `${before[b.id]} → ${after}`) : h('div.auto-ovr.flat', null, String(after)));
    });
    const levelled = list.some((b) => benderOvr(b) > before[b.id]);
    if (levelled) { ui.level(); confetti(40); } else ui.good();
    const close = modal(h('div', null,
      h('h2', { style: 'text-align:center' }, `Auto Train · ${sessions.length} sessions`),
      h('div', { style: 'text-align:center;color:var(--muted);margin-bottom:12px' }, `Steady ${autoScore(c) > AUTO_SCORE ? 'B' : 'C'}-grade work (${Math.round(autoScore(c) * 100)}%). Play the drills yourself for bigger gains.`),
      h('div.auto-list', null, ...rows),
      h('div.modal-actions', { style: 'justify-content:center' }, h('button.btn.primary', { onclick: () => close() }, 'Nice')),
    ), { onClose: () => this.render() });
  }

  private async runDrill(drill: Drill): Promise<void> {
    const c = this.c;
    const b = this.selectedTrainee ? c.benders[this.selectedTrainee] : null;
    if (!b) return;
    if (c.phase === 'offseason' && drill !== 'rest') { /* off-season training is allowed */ }
    if (c.trainingPoints <= 0) { toast('No training points left. They refill each week.', 'bad', '💎'); ui.bad(); return; }
    if (b.injuredWeeks > 0) { toast(`${display(b)} is injured. Let them heal.`, 'bad', '🤕'); ui.bad(); return; }
    let score = 0;
    if (drill !== 'rest') {
      const s = await playDrill(drill, b);
      if (s === null) return;
      score = s;
    }
    const before = benderOvr(b);
    const res = train(c, b.id, drill, score);
    this.save();
    const grade = gradeOf(score);
    const gains = Object.entries(res.gains);
    const after = benderOvr(b);
    if (res.injury) ui.sad(); else if (after > before) ui.level(); else ui.good();
    const close = modal(h('div', { style: 'text-align:center' },
      drill !== 'rest' ? h('div.grade', { style: `color:${grade.color}` }, grade.grade) : h('div', { style: 'font-size:calc(64px * var(--ts, 1))' }, '😴'),
      h('h2', null, res.text),
      gains.length ? h('div.gains', { style: 'margin:14px 0' }, ...gains.map(([s, v], i) => h('div.gain', { style: `animation-delay:${0.2 + i * 0.15}s` }, h('b', null, `+${v}`), h('span', null, STAT_LABEL[s as keyof typeof STAT_LABEL])))) : null,
      after > before ? h('div', { style: 'font-family:var(--display);font-size:calc(24px * var(--ts, 1));color:var(--gold)' }, `OVR ${before} → ${after}!`) : null,
      h('div', { style: 'color:var(--muted);margin-top:8px' }, `Fatigue ${res.fatigue > 0 ? '+' : ''}${res.fatigue} → ${b.fatigue}`),
      res.injury ? h('div', { style: 'color:var(--bad);font-weight:800;margin-top:8px' }, `🤕 Overdid it! Injured for ${res.injury} week(s).`) : null,
      h('div.modal-actions', { style: 'justify-content:center' },
        c.trainingPoints > 0 && !res.injury && drill !== 'rest' ? h('button.btn', { onclick: () => { close(); void this.runDrill(drill); } }, `🔁 Again (${c.trainingPoints} 💎 left)`) : null,
        h('button.btn.primary', { onclick: () => close() }, 'Nice')),
    ), { onClose: () => this.render() });
    if (after > before) confetti(40);
  }

  // -------------------------------------------------------------- scout --

  private scoutTab: 'prospects' | 'free' | 'offers' = 'prospects';

  private scoutScreen(): HTMLElement {
    const c = this.c;
    const cost = scoutCost(c);
    const tripCost = cost * 2;
    const offseason = c.phase === 'offseason';
    const bids = openBids(c).length;
    const tabs: [typeof this.scoutTab, string][] = [['prospects', `🔭 Prospects ${c.prospects.length}`], ['free', `🤝 Free agents ${c.freeAgents?.length ?? 0}`], ['offers', `💰 Offers${bids ? ` ${bids}` : ''}`]];
    const tab = this.scoutTab;
    const body = tab === 'free' ? freeAgentsPanel(c, this.me.colors, () => this.commit())
      : tab === 'offers' ? offersPanel(c, this.me.colors, () => this.commit())
        : c.prospects.length ? h('div.cards', null, ...c.prospects.map((p, i) => this.prospectCard(p, i)))
          : h('div.panel', null, 'No prospects right now. Go on a scouting trip!');
    return h('div.screen', null,
      this.head(offseason ? '🎉 Transfer market' : 'Transfers', tab === 'prospects'
        ? `Ratings are foggy until you scout. Each report costs ${cost} 💰 and sharpens the picture. Roster ${this.me.roster.length}/${ROSTER_MAX}.`
        : tab === 'free' ? 'Unattached benders: released, walked out or between clubs. Ratings are public.' : 'Rival clubs want your benders. Sell, refuse, or hold out for more.',
        tab === 'prospects' ? h('button.btn', { onclick: () => {
          if (c.money < tripCost) { toast('Not enough coins for a scouting trip.', 'bad', '💰'); ui.bad(); return; }
          c.money -= tripCost; refreshProspects(c, 5); ui.whoosh(); toast('Fresh prospects found!', 'good', '🔭'); this.commit();
        } }, '🗺️ New scouting trip ', h('span.cost', null, `${tripCost} 💰`)) : null),
      h('div.seg.club-tabs', null, ...tabs.map(([k, l]) => h(`button${tab === k ? '.on' : ''}${k === 'offers' && bids ? '.attn' : ''}`, { onclick: () => { this.scoutTab = k; ui.soft(); this.render(); } }, l))),
      body);
  }

  private prospectCard(p: Prospect, i: number): HTMLElement {
    const c = this.c;
    const b = p.bender;
    const lows = {} as Bender['stats'];
    const highs = {} as Bender['stats'];
    for (const s of STAT_IDS) { const [lo, hi] = fogged(p, s); lows[s] = lo; highs[s] = hi; }
    const oLo = ovr(lows); const oHi = ovr(highs);
    const eye = h('span.scout-eye', null, ...[0, 1, 2].map((k) => h(`i${k < p.scouted ? '.on' : ''}`)));
    const full = p.scouted >= 3;
    return h(`div.bcard.prospect.${b.element}`, { style: `animation-delay:${i * 60}ms;cursor:default` },
      h('span.slot-tag', null, 'PROSPECT'),
      h('div.top', null,
        html(portrait(b, { primary: '#4a3d6b', secondary: '#241c3e', trim: '#c9c2dc' }, { size: 72, mood: 'neutral', flair: full })),
        h('div.who', null,
          h('div.ovr', null, full ? String(oLo) : `${oLo}–${oHi}`), explained('ovr', h('div.ovr-l', null, 'OVR')),
          h('div.nick', null, b.nickname ? `"${b.nickname}"` : b.name.split(' ')[0]),
          h('div.realname', null, `${b.name} · ${b.age}y`),
          h('div.elem', null, html(elementGlyph(b.element, 14)), ELEMENT_NAME[b.element]))),
      h('div.stats', null, ...STAT_IDS.map((s) => {
        const fog = h(`div.fog${full ? '.sharp' : ''}`, null, h('i', { style: `left:${lows[s]}%;width:${Math.max(2, highs[s] - lows[s])}%` }));
        return h('div.st', null, h('span', null, STAT_SHORT[s]), fog, h('b.range', null, full ? String(lows[s]) : '?'));
      })),
      h('div.foot', null,
        h('span.scout-level', null, 'SCOUTED'), eye,
        p.scouted >= 2 ? starsEl(b.potential) : h('span.stars', null, h('span.off', null, '★★★★★')),
        ...(p.scouted >= 1 ? b.quirks.map((q) => this.quirkChip(q)) : [h('span.quirk', null, '??? quirks')])),
      this.traitChips(b, p.scouted < 2 && lvl(c, 'scouting') < 5),
      h('div.row', { style: 'margin-top:12px' },
        h('span.fee', null, `💰 ${p.askingFee}`),
        h('span', { style: 'flex:1' }),
        !full ? h('button.btn.small', { onclick: () => {
          if (!scout(c, i)) { toast(`Scouting costs ${scoutCost(c)} coins.`, 'bad', '💰'); ui.bad(); return; }
          ui.whoosh(); this.commit();
        } }, `🔍 Scout ${scoutCost(c)}`) : null,
        h('button.btn.small.good', { onclick: () => {
          const err = sign(c, i);
          if (err) { toast(err, 'bad'); ui.bad(); return; }
          ui.fanfare(); confetti(70); toast(`${b.name} signed!`, 'good', '✍️'); this.commit();
        } }, '✍️ Sign')),
    );
  }

  // ------------------------------------------------------------- league --

  private leagueScreen(): HTMLElement {
    const c = this.c;
    if (c.phase === 'offseason') {
      const teams = leagueTeams(c).map((id) => c.teams[id]).sort((a, b) => teamOvr(c, b) - teamOvr(c, a));
      return h('div.screen', null, this.head(LEAGUES[c.tier].name, `Next season · ${LEAGUES[c.tier].venue}`),
        h('div.panel', null, h('h3', null, 'Who you will face'),
          h('table.tbl', null, h('tr', null, h('th', null, '#'), h('th', null, 'Team'), h('th.n', null, 'OVR')),
            ...teams.map((t, i) => h(`tr.click${t.id === c.playerTeam ? '.me' : ''}`, { onclick: () => this.clubProfile(t) }, h('td.pos', null, String(i + 1)),
              h('td', null, h('div.tcell', null, html(crest(t.name, t.colors, 24)), t.name)), h('td.n', null, String(teamOvr(c, t))))))),
        this.ladderPanel());
    }
    const table = standings(c);
    const form = (id: string) => c.fixtures.filter((f) => f.result && (f.home === id || f.away === id)).sort((a, b) => a.week - b.week).slice(-5)
      .map((f) => h(`i.${f.result!.winner === id ? 'w' : 'l'}`, null, f.result!.winner === id ? 'W' : 'L'));
    const n = table.length;
    const tbl = h('table.tbl', null,
      h('tr', null, h('th', null, '#'), h('th', null, 'Team'), h('th.n', null, 'P'), h('th.n', null, 'W'), h('th.n', null, 'L'), h('th.n.hide-m', null, 'RD'), h('th.n', null, 'Pts'), h('th.hide-m', null, 'Form')),
      ...table.map((s, i) => {
        const t = c.teams[s.team];
        const cls = [s.team === c.playerTeam ? 'me' : '', i < 2 && c.tier < 3 ? 'promo' : i < 4 ? 'playoff' : '', i >= n - 2 && c.tier > 0 ? 'releg' : ''].filter(Boolean).join('.');
        return h(`tr.click${cls ? '.' + cls : ''}`, { onclick: () => { ui.click(); this.clubProfile(t); }, title: 'Open club file' },
          h('td.pos', null, String(i + 1)),
          h('td', null, h('div.tcell', null, html(crest(t.name, t.colors, 24)), h('span', null, t.name))),
          h('td.n', null, String(s.played)), h('td.n', null, String(s.won)), h('td.n', null, String(s.lost)),
          h('td.n.hide-m', null, `${s.roundsFor - s.roundsAgainst > 0 ? '+' : ''}${s.roundsFor - s.roundsAgainst}`),
          h('td.n', null, h('b', null, String(s.points))),
          h('td.hide-m', null, h('div.form', null, ...form(s.team))));
      }));
    const week = c.phase === 'season' ? c.week : seasonWeeks(c);
    const fx = (f: Fixture) => {
      const mine = f.home === c.playerTeam || f.away === c.playerTeam;
      const r = f.result;
      return h(`div.fixture${mine ? '.mine' : ''}`, null,
        h('span.fh', { class: r && r.winner === f.home ? 'w' : '' }, c.teams[f.home].name),
        h('span.score', null, r ? `${r.homeRounds}–${r.awayRounds}` : 'vs'),
        h('span', { class: r && r.winner === f.away ? 'w' : '' }, c.teams[f.away].name));
    };
    const myFixtures = c.fixtures.filter((f) => f.home === c.playerTeam || f.away === c.playerTeam).sort((a, b) => a.week - b.week);
    const bracket = c.playoff ? h('div.panel', null, h('h3', null, '🏆 Playoffs'),
      h('div.bracket', null,
        h('div.stack', { style: 'gap:10px' }, ...c.playoff.semis.map((f) => this.bracketMatch(f))),
        c.playoff.final ? this.bracketMatch(c.playoff.final) : h('div.bm', null, h('div', null, 'Final: TBD'))),
      c.playoff.champion ? h('div', { style: 'margin-top:10px;font-weight:800;color:var(--gold)' }, `Champion: ${c.teams[c.playoff.champion].name}`) : null) : null;
    // The table and your schedule up front; everything else folded into one "More".
    const more = h('details.panel.league-more', null,
      h('summary', null, h('h3', null, '➕ More: this week, the climb, the ladder')),
      h('div.hub-grid', null,
        h('div.stack', null,
          h('div.panel', null, h('h3', null, `Week ${week}`), ...c.fixtures.filter((f) => f.week === week).map(fx)),
          c.phase === 'season' ? this.seasonPanel() : null),
        this.ladderPanel()));
    return h('div.screen', null,
      this.head(LEAGUES[c.tier].name, `${LEAGUES[c.tier].venue} — ${LEAGUES[c.tier].blurb}`),
      h('div.hub-grid', null,
        h('div.stack', null, c.phase === 'playoffs' ? bracket : null, h('div.panel', null, h('h3', null, 'Standings', info('promotion')), tbl,
          h('div.legend', null,
            c.tier < 3 ? h('span', null, h('i', { style: 'background:var(--good)' }), 'Promotion') : null,
            h('span', null, h('i', { style: 'background:#7fd8ff' }), 'Playoffs (top 4)'),
            c.tier > 0 ? h('span', null, h('i', { style: 'background:var(--bad)' }), 'Relegation') : null),
          h('p.field-note', { style: 'margin-top:8px' }, '3 points per win. The playoff champion is always promoted.'))),
        h('div.panel', null, h('h3', null, 'Your schedule'), ...myFixtures.map((f) => {
          const el = fx(f);
          el.title = `Week ${f.week}`;
          return el;
        }))),
      more);
  }

  private bracketMatch(f: Fixture): HTMLElement {
    const c = this.c;
    const r = f.result;
    const mine = f.home === c.playerTeam || f.away === c.playerTeam;
    const line = (id: string, rounds?: number) => h(`div${r && r.winner === id ? '.win' : ''}`, null, h('span', null, c.teams[id].name), h('span', null, rounds === undefined ? '' : String(rounds)));
    return h(`div.bm${mine ? '.mine' : ''}`, null, line(f.home, r?.homeRounds), line(f.away, r?.awayRounds));
  }

  private ladderPanel(): HTMLElement {
    const c = this.c;
    return h('div.panel', null, h('h3', null, '🏔️ The ladder'),
      ...LEAGUES.map((l, i) => h('div.goal', null,
        h('span.gi', null, i < c.tier ? '✅' : i === c.tier ? '📍' : '🔒'),
        h('span.gt', null, l.name), h('span.gr', null, `prize ${fmt(l.prize)}`),
        h('div', { style: 'grid-column:2/4;font-size:calc(15px * var(--ts, 1));color:var(--muted)' }, `${l.venue} — ${l.blurb}`))));
  }

  // --------------------------------------------------------------- club --

  private club(): HTMLElement {
    const c = this.c;
    const me = this.me;
    const league = LEAGUES[c.tier];
    const id = clubIdentity(c, me);
    const pr = prestigeOf(c);
    const gate = Math.round(league.ticket * (1 + c.fans / 1500) * (1 + [0, 0.25, 0.5, 0.7, 1, 1.25][lvl(c, 'arena')]));
    const slots = sponsorSlots(c);
    const offers = c.sponsors.length < slots ? sponsorOffers(c).filter((o) => !c.sponsors.some((s) => s.name === o.name)) : [];
    const weekly = Math.round(upkeep(c));
    const merch = merchIncome(c);
    const ledgerRows = (l: Record<string, number> | undefined) => {
      const rows = Object.entries(l ?? {}).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
      const net = rows.reduce((s, [, v]) => s + v, 0);
      return rows.length ? h('div.ledger', null, ...rows.map(([k, v]) => h('div', null, h('span', null, k), h(`b.${v > 0 ? 'in' : 'out'}`, null, `${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}`))),
        h('div.net', null, h('span', null, 'Net'), h(`b.${net >= 0 ? 'in' : 'out'}`, null, `${net >= 0 ? '+' : '−'}${fmt(Math.abs(net))}`)))
        : h('div', { style: 'color:var(--muted);font-size:calc(17px * var(--ts, 1))' }, 'Nothing yet.');
    };
    const pct = pr.next ? Math.round(((pr.points - [0, 60, 150, 280, 450, 680, 950][pr.level]) / (pr.next - [0, 60, 150, 280, 450, 680, 950][pr.level])) * 100) : 100;
    // One line per facility: what it does now, what the next level adds, one button.
    const facility = (fid: FacilityId) => {
      const f = FACILITIES[fid];
      const level = lvl(c, fid);
      const max = level >= FACILITY_MAX;
      const cost = facilityCost(c, fid);
      const now = level ? f.perks[level - 1] : f.desc;
      return h(`div.fac-row${level ? '.built' : ''}`, { title: f.perks.map((p, k) => `L${k + 1}: ${p}`).join('\n') },
        h('span.ui', null, f.icon),
        h('div.fac-main', null,
          h('div.fac-top', null, h('b', null, f.name), h('div.pips', null, ...Array.from({ length: FACILITY_MAX }, (_, k) => h(`i${k < level ? '.on' : ''}`)))),
          h('div.fac-now', null, now),
          !max ? h('div.fac-next', null, `Next: ${f.perks[level]}`) : null),
        h(`button.btn.small${!max && c.money >= cost ? '.primary' : ''}`, {
          disabled: max || c.money < cost,
          onclick: () => { if (buyUpgrade(c, fid)) { ui.level(); confetti(50); toast(`${f.name} is now level ${lvl(c, fid)}!`, 'good', f.icon); this.commit(); } },
        }, max ? '🏅 MAXED' : `⬆ ${fmt(cost)} 💰`));
    };
    const net = Object.values(c.lastLedger ?? {}).reduce((t, v) => t + v, 0);
    const tile = (icon: string, big: string, label: string, sub: HTMLElement | string | null = null, cls = '') =>
      h(`div.club-tile${cls}`, null, h('span.ct-icon', null, icon), h('b', null, big), h('span', null, label), sub);
    // Three tabs: Money (with sponsors), Facilities, and History (with the Hall of Fame) once there is any.
    const hasHistory = c.season > 1 || (c.legends?.length ?? 0) > 0;
    const tabs: [typeof this.clubTab, string][] = [['money', `💰 Money & sponsors${offers.length ? ' !' : ''}`], ['facilities', '🏗️ Facilities']];
    if (hasHistory) tabs.push(['history', '📜 History']);
    if (!tabs.some(([k]) => k === this.clubTab)) this.clubTab = 'money';
    const tab = this.clubTab;
    const board = this.unlocked('drama') ? boardPanel(c) : null;
    return h('div.screen', null,
      h('div.club-hero', { style: `--c1:${me.colors.primary};--c2:${me.colors.secondary}` },
        html(crest(me.name, me.colors, 72)),
        h('div', { style: 'flex:1;min-width:0' },
          h('div.club-name', null, me.name),
          h('div.club-motto', null, `“${id.motto}” · 🏟️ ${stadiumName(c, me)}`)),
        h('div.prestige-badge', null, h('span', null, pr.icon), h('b', null, pr.name))),
      h('div.club-tiles', null,
        tile('💰', fmt(c.money), 'Coins', h(`i.${net >= 0 ? 'in' : 'out'}`, null, `${net >= 0 ? '+' : '−'}${fmt(Math.abs(net))} last week`), c.money < 0 ? '.bad' : ''),
        tile('👥', fmt(c.fans), 'Fans', h('i', null, `Hype ${c.hype}`)),
        tile(pr.icon, pr.name, 'Prestige', h('div', { style: 'width:100%' }, bar(pct, 100, 'good'))),
        tile('🏆', String(c.trophies.length), 'Trophies', h('i', null, `${c.stats.wins}W–${c.stats.matches - c.stats.wins}L all time`))),
      h('div.seg.club-tabs', null, ...tabs.map(([k, l]) => h(`button${tab === k ? '.on' : ''}`, { onclick: () => { this.clubTab = k; ui.soft(); this.render(); } }, l))),
      board,
      tab === 'facilities' ? h('div.fac-list', null, ...FACILITY_IDS.map(facility),
        h('div.club-note', null, `Upkeep ${weekly}/week. Hover a facility to see every level.`)) : null,
      tab === 'money' ? h('div.stack', null,
        h('h3.sub-h', null, `🤝 Sponsors ${c.sponsors.length}/${slots}`),
        c.sponsors.length ? h('div.panel', null, ...c.sponsors.map((sp) => h('div.goal', null, h('span.gi', null, '🎯'), h('span.gt', null, `${sp.name}: ${sp.goal}`), h('span.gr', null, `💰 ${sp.reward}`), bar(sp.progress, sp.target, 'good')))) : null,
        offers.length ? h('div.stack', { style: 'gap:10px' }, ...offers.map((o) => h('div.sponsor', null,
          h('div.logo', null, pick(['🥬', '🍵', '🍜', '🌶️', '🐟', '🏮', '🐢', '🦆'])),
          h('div', null, h('div.sn', null, o.name), h('div.sg', null, o.goal)),
          h('div', null, h('div.sr', null, `💰 ${o.reward}`), h('button.btn.small.good', { onclick: () => { takeSponsor(c, o); ui.fanfare(); toast(`${o.name} signed on!`, 'good', '🤝'); this.commit(); } }, '✍️ Sign')))))
          : h('div.club-note', null, c.sponsors.length >= slots ? `All ${slots} slots are full. Finish a deal to sign another.` : 'No offers this week. Check back after the next match.')) : null,
      tab === 'money' ? h('div.grid.g2', null,
        h('div.panel', null, h('h3', null, 'Every week'),
          h('div.ledger', null,
            h('div', null, h('span', null, 'Wages'), h('b.out', null, `−${wageBill(c)}`)),
            h('div', null, h('span', null, 'Facility upkeep'), h('b.out', null, `−${weekly}`)),
            merch ? h('div', null, h('span', null, 'Merch'), h('b.in', null, `+${merch}`)) : null,
            h('div', null, h('span', null, 'Home match gate'), h('b.in', null, `+${fmt(gate)}`)),
            h('div', null, h('span', null, 'Prize per win'), h('b.in', null, `+${fmt(league.prize)}`)))),
        h('div.panel', null, h('h3', null, 'This season'), ledgerRows(c.ledger))) : null,
      tab === 'history' ? h('div.stack', null, historyPanel(c, me.colors), c.legends?.length ? legendsPanel(c, me.colors) : null) : null,
      c.trophies.length ? h('div.cabinet', { style: 'margin-top:16px' }, ...c.trophies.map((t) => h('div.trophy', { title: `Season ${t.season}` }, h('span', null, t.tier >= 3 ? '🏆' : t.tier >= 2 ? '🥇' : t.tier >= 1 ? '🏅' : '🎖️'), h('b', null, t.title), h('i', null, `S${t.season}`)))) : null,
    );
  }

  private clubTab: 'facilities' | 'money' | 'history' = 'money';

  /** Any club's file: identity, prestige, style, squad and your history with them. */
  private clubProfile(t: Team): void {
    const c = this.c;
    const mine = t.id === c.playerTeam;
    const id = clubIdentity(c, t);
    const level = mine ? prestigeOf(c).level : aiPrestige(c, t);
    const plan = fullTactics(t);
    const rival = c.rivals?.[t.id];
    const s = standings(c).find((x) => x.team === t.id);
    const squad = t.roster.map((b) => c.benders[b]).filter(Boolean);
    const trophies = mine ? c.trophies.length : t.trophies ?? 0;
    const form = formOf(c, t.id);
    const close = modal(h('div.profile', null,
      h('div.club-hero', { style: `--c1:${t.colors.primary};--c2:${t.colors.secondary}` },
        html(crest(t.name, t.colors, 72)),
        h('div', { style: 'flex:1;min-width:0' },
          h('div.club-name', null, t.name),
          h('div.club-motto', null, `“${id.motto}”`),
          h('div.club-facts', null,
            h('span', null, `🏟️ ${stadiumName(c, t)}`),
            h('span', null, `📅 Founded ${id.founded}`),
            h('span', null, `🏆 ${trophies} title${trophies === 1 ? '' : 's'}`))),
        h('div.prestige-badge', null, h('span', null, PRESTIGE[level].icon), h('b', null, PRESTIGE[level].name))),
      h('div.report-grid', { style: 'margin:14px 0' },
        h('div', null, h('span', null, 'Squad OVR'), h('b', null, String(teamOvr(c, t)))),
        h('div', null, h('span', null, 'Record'), h('b', null, s ? `${s.won}W–${s.lost}L (${s.points} pts)` : '—')),
        h('div', null, h('span', null, 'Form'), h('b', null, form || '—')),
        h('div', null, h('span', null, 'Playbook'), h('b', null, `${PLAYBOOKS[plan.playbook].icon} ${PLAYBOOKS[plan.playbook].name}`)),
        !mine ? h('div', null, h('span', null, 'Head to head'), h('b', null, rival ? `${rival.won}W–${rival.lost}L` : 'Never met')) : null,
        !mine && rival && rival.heat >= 3 ? h('div', null, h('span', null, 'Rivalry'), h('b', { style: 'color:var(--fire)' }, '🔥'.repeat(Math.min(5, Math.ceil(rival.heat / 3))))) : null),
      h('div.sublabel', null, 'SQUAD'),
      h('div.stack', { style: 'gap:8px' }, ...squad.map((b, i) => h('div.mini-bender', { style: 'cursor:default' },
        html(portrait(b, t.colors, { size: 44 })),
        h('div', { style: 'min-width:0;flex:1' },
          h('div.mn', null, `${display(b)}${i < LINEUP ? '' : ' (bench)'}`),
          h('div.ms', null, `${ELEMENT_ICON[b.element]} ${ELEMENT_NAME[b.element]} · ${b.age}y · ${traitLine(b)}`),
          this.traitChips(b)),
        h('div.mo', null, String(benderOvr(b)))))),
      h('div.modal-actions', null, h('button.btn', { onclick: () => close() }, '✖ Close'))), { wide: true });
  }

  // --------------------------------------------------------------- news --

  private newsFilter: 'all' | 'mine' | 'league' = 'all';

  private newsScreen(): HTMLElement {
    const c = this.c;
    const lead = c.news.find((x) => x.headline);
    // Three filters: everything, the stories about your club, and the rest of the league.
    const kinds: [typeof this.newsFilter, string][] = [['all', '🗞️ All'], ['mine', '🏦 My club'], ['league', '🏆 League']];
    const ours = (x: Career['news'][number]) => (x.kind ?? 'club') !== 'league' && (x.kind ?? 'club') !== 'gossip';
    const items = c.news.filter((x) => x !== lead && (this.newsFilter === 'all' || (this.newsFilter === 'mine') === ours(x)));
    const ranks = c.phase === 'offseason' ? [] : powerRankings(c);
    const potw = playerOfTheWeek(c);
    const ad = CLASSIFIEDS[(c.season * 7 + c.week) % CLASSIFIEDS.length];
    const ad2 = CLASSIFIEDS[(c.season * 7 + c.week + 3) % CLASSIFIEDS.length];
    const issue = (c.season - 1) * 20 + c.week;
    return h('div.screen.paper', null,
      h('div.masthead', null,
        h('div.mast-meta', null, h('span', null, `Issue No. ${issue}`), h('span', null, `Season ${c.season} · Week ${c.week}`), h('span', null, '2 copper')),
        h('div.mast-name', null, paperName(c)),
        h('div.mast-tag', null, `“All the news that fits” · Covering the ${LEAGUES[c.tier].name}`)),
      lead ? h(`div.lead-story.${lead.tone}`, null,
        h('div.kicker', null, `${(lead.kind ?? 'club').toUpperCase()} · S${lead.season} W${lead.week}`),
        h('h1', null, lead.headline),
        h('p', null, lead.text)) : null,
      h('div.paper-grid', null,
        h('div.stack', null,
          h('div.seg.news-tabs', null, ...kinds.map(([k, l]) => h(`button${this.newsFilter === k ? '.on' : ''}`, { onclick: () => { this.newsFilter = k; ui.soft(); this.render(); } }, l))),
          h('div.panel.paper-col', null, items.length ? h('div', null, ...items.map((x) => this.newsItem(x))) : h('div', { style: 'color:var(--muted)' }, 'Nothing to report. Slow week at the Gazette.'))),
        h('div.stack', null,
          ranks.length ? h('div.panel.paper-col', null, h('h3', null, '📈 Power rankings'),
            h('div.ranks', null, ...ranks.map((r, i) => h(`div.rank${r.team.id === c.playerTeam ? '.me' : ''}`, { onclick: () => { ui.click(); this.clubProfile(r.team); } },
              h('b.rn', null, String(i + 1)),
              h(`span.mv.${r.move > 0 ? 'up' : r.move < 0 ? 'down' : 'flat'}`, null, r.move > 0 ? `▲${r.move}` : r.move < 0 ? `▼${-r.move}` : '–'),
              html(crest(r.team.name, r.team.colors, 22)),
              h('div', { style: 'min-width:0;flex:1' }, h('div.rt', null, r.team.name), h('div.rb', null, r.blurb)),
              h('span.rf', null, r.form || '—'))))) : null,
          potw ? h('div.panel.paper-col.potw', null, h('h3', null, '⭐ Player of the week'),
            h('div.row', { style: 'gap:12px;align-items:center' }, html(portrait(potw, this.me.colors, { size: 64 })),
              h('div', null, h('div', { style: 'font-family:var(--display);font-size:calc(24px * var(--ts, 1))' }, display(potw)),
                h('div', { style: 'font-size:calc(16px * var(--ts, 1));color:var(--muted)' }, `${ELEMENT_ICON[potw.element]} OVR ${benderOvr(potw)} · ${potw.career.mvps} career MVPs`),
                h('div', { style: 'font-style:italic;margin-top:4px' }, `“${traitLine(potw)}”`)))) : null,
          h('div.panel.paper-col.classifieds', null, h('h3', null, '📌 Classifieds'), h('p', null, ad), h('p', null, ad2)))));
  }

  // ------------------------------------------------------------ matches --

  private chooseSeat(): void {
    const c = this.c;
    const l = lineupOf(c, this.me);
    const close = modal(h('div', null,
      h('h2', null, '🎮 Who are you?'),
      h('p.lead', null, 'Take control of one bender. The AI plays the other two.'),
      controlsCard(),
      h('div.stack', { style: 'gap:8px' }, ...l.map((b, i) => this.mini(b, () => { close(); this.startMatch('play', i); }))),
    ));
  }

  private startMatch(mode: 'watch' | 'play' | 'sim', lineupIndex = 0): void {
    const c = this.c;
    const f = nextFixture(c);
    if (!f) return;
    const mine = (f.home === c.playerTeam ? 0 : 1) as 0 | 1;
    ui.whistle();
    if (mode === 'sim') { this.quickSim(f, mine); return; }
    const seat = mode === 'play' ? mine * LINEUP + lineupIndex : undefined;
    const match = buildMatch(c, f, seat, this.settings.difficulty);
    const teams: [Team, Team] = [c.teams[f.home], c.teams[f.away]];
    const lineup = lineupOf(c, this.me);
    const bench = this.benders().filter((b) => !lineup.includes(b) && b.injuredWeeks === 0);
    this.inMatch = true;
    lobbyMusic.stop();
    this.root.className = 'in-match';
    this.root.replaceChildren();
    this.engine.dimmed = false;
    const firstPlay = mode === 'play' && !c.flags.controlsShown;
    new MatchView(this.engine, {
      match, mode, mine, teams, bench, speed: this.settings.speed, tier: c.tier,
      preview: this.settings.skipIntros ? undefined : buildPreview({ c, fixture: f, mine }),
      showControls: firstPlay,
      locks: { timeout: !this.unlocked('tactics'), sub: !this.unlocked('transfers'), calls: !this.unlocked('moves'), duelPick: !this.unlocked('drama') },
      onFinish: () => {
        this.inMatch = false;
        if (firstPlay) c.flags.controlsShown = true;
        if (this.settings.music) lobbyMusic.play();
        this.engine.dimmed = true;
        this.root.className = '';
        this.finishMatch(f, match, mode === 'play' ? 'live' : 'watched', mine);
      },
    });
  }

  private quickSim(f: Fixture, mine: 0 | 1): void {
    const c = this.c;
    const match = buildMatch(c, f);
    const [home, away] = [c.teams[f.home], c.teams[f.away]];
    const score = h('div.sc', null, html(crest(home.name, home.colors, 46)), h('span', null, '0 – 0'), html(crest(away.name, away.colors, 46)));
    const feed = h('div.feed');
    const status = h('div', { style: 'color:var(--muted);font-size:calc(16px * var(--ts, 1))' }, 'Round 1');
    let shown = 0;
    let skip = false;
    const close = modal(h('div.simbox', null,
      h('div.simt', null, `${home.name} vs ${away.name}`), score, status, feed,
      h('div.row', { style: 'justify-content:center' }, h('button.btn.small.ghost', { onclick: () => { skip = true; } }, 'Skip ⏭')),
    ), { dismissable: false });
    const step = () => {
      const chunk = skip ? 1e6 : 420;
      for (let i = 0; i < chunk && !match.done; i++) match.tick();
      const wins = match.world.round.teamWins ?? [0, 0];
      score.children[1].textContent = `${wins[0]} – ${wins[1]}`;
      status.textContent = match.done ? 'FULL TIME' : `Round ${match.world.round.number}`;
      const fresh = match.feed.slice(shown);
      shown = match.feed.length;
      for (const line of fresh.slice(-3)) {
        feed.append(h('div', { style: line.tone === 'hype' ? 'color:var(--gold)' : line.tone === 'bad' ? 'color:#ff9aa5' : '' }, line.text));
        if (line.tone === 'hype') ui.coin();
      }
      while (feed.children.length > 8) feed.firstElementChild!.remove();
      if (match.done) { setTimeout(() => { close(); this.finishMatch(f, match, 'sim', mine); }, skip ? 100 : 900); return; }
      setTimeout(step, 140);
    };
    setTimeout(step, 300);
  }

  /** Records the result, runs the calendar forward and reveals everything. */
  private finishMatch(f: Fixture, match: LeagueMatch, played: MatchReport['played'], mine: 0 | 1): void {
    const c = this.c;
    const report = reportOf(match, played);
    const won = (match.winner ?? 0) === mine;
    const regPos = position(c);
    const matchRewards = recordPlayerMatch(c, f, report);
    const weekRewards = this.progress();
    this.save();
    void this.results(f, match, report, won, matchRewards, weekRewards, regPos);
  }

  /** Moves the calendar after the player's match. */
  private progress(): Reward[] {
    const c = this.c;
    const out: Reward[] = [];
    out.push(...advanceWeek(c));
    if (c.phase === 'playoffs') out.push(...progressPlayoffs(c));
    if (c.phase === 'playoffs' && !nextFixture(c) && !seasonOver(c)) out.push(...progressPlayoffs(c));
    return out;
  }

  private afterMatchFlow(rewards: Reward[]): void {
    this.c && rewards.push(...this.progress());
    this.save();
    this.render();
  }

  private async results(f: Fixture, match: LeagueMatch, report: MatchReport, won: boolean, matchRewards: Reward[], weekRewards: Reward[], regPos: number): Promise<void> {
    const c = this.c;
    const [home, away] = [c.teams[f.home], c.teams[f.away]];
    const mvp = report.mvp ? c.benders[report.mvp] : undefined;
    const mvpTeam = mvp && (home.roster.includes(mvp.id) ? home : away);
    const rewardsEl = h('div.rewards');
    const cont = h('button.btn.primary.big', { onclick: () => { skip = true; } }, 'Skip ⏭');
    let skip = false;
    const myBox = report.box.filter((x) => this.me.roster.includes(x.bender) || match.benders.slice(0, 3).some((b) => b.id === x.bender) || match.benders.slice(3).some((b) => b.id === x.bender));
    const boxTable = h('table.tbl.box-table', null,
      h('tr', null, h('th', null, 'Bender'), h('th.n', null, 'DMG'), h('th.n', null, 'KO'), h('th.n', null, 'Push'), h('th.n.hide-m', null, 'Parry')),
      ...myBox.map((x) => {
        const b = c.benders[x.bender] ?? match.benders.find((m) => m.id === x.bender);
        const mineRow = this.me.roster.includes(x.bender);
        return h(`tr${mineRow ? '.me' : ''}`, null, h('td', null, b ? `${ELEMENT_ICON[b.element]} ${b.nickname || b.name}` : '?'),
          h('td.n', null, String(x.damage)), h('td.n', null, String(x.knockouts)), h('td.n', null, String(x.pushes)), h('td.n.hide-m', null, String(x.parries)));
      }));
    const body = h('div.results', null,
      h(`div.result-stamp.${won ? 'win' : 'loss'}`, null, won ? 'VICTORY!' : 'DEFEAT'),
      h('div.result-score', null, html(crest(home.name, home.colors, 44)), h('span', null, `${report.homeRounds} – ${report.awayRounds}`), html(crest(away.name, away.colors, 44))),
      h('div.result-sub', null, `${home.name} vs ${away.name} · ${won ? pick(WIN_LINES) : pick(LOSS_LINES)}`),
      mvp && mvpTeam ? h('div.mvp-card', null, html(portrait(mvp, mvpTeam.colors, { size: 64, mood: 'happy' })),
        h('div', null, h('div.mk', null, '⭐ MATCH MVP'), h('div.mn', null, mvp.nickname ? `"${mvp.nickname}"` : mvp.name), h('div', { style: 'font-size:calc(15px * var(--ts, 1));color:var(--muted)' }, mvpTeam.name))) : null,
      h('div.grid.g2', null,
        h('div', null, h('h3', { style: 'margin-bottom:8px' }, 'Rewards'), rewardsEl),
        h('div.stack', { style: 'gap:12px' },
          report.highlights.length ? h('div', null, h('h3', { style: 'margin-bottom:8px' }, 'Highlights'), h('div.highlights', null, ...report.highlights.slice(0, 6).map((t) => h('div', null, t)))) : null,
          h('div', null, h('h3', { style: 'margin-bottom:8px' }, 'Box score'), boxTable))),
      h('div.modal-actions', { style: 'justify-content:center' }, cont),
    );
    const close = modal(body, { wide: true, dismissable: false });
    if (won) { ui.fanfare(); confetti(110); } else ui.sad();
    await wait(700);

    const reveal = async (r: Reward) => {
      const big = r.kind === 'trophy' || r.kind === 'promotion';
      const cls = r.kind === 'level' ? '.level' : big ? '.big' : '';
      const value = h('span.rv');
      const el = h(`div.reward.${r.good ? 'good' : 'bad'}${cls}`, null, h('span.ri', null, REWARD_ICON[r.kind]), h('span.rl', null, r.label), value);
      rewardsEl.append(el);
      el.scrollIntoView({ block: 'nearest' });
      if (r.amount !== undefined) {
        const suffix = r.kind === 'xp' ? ' XP' : '';
        const sign = r.amount > 0 ? '+' : '';
        if (skip) value.textContent = `${sign}${fmt(r.amount)}${suffix}`;
        else {
          await countUp(value, 0, r.amount, Math.min(700, 250 + Math.abs(r.amount) * 3), sign, () => ui.coin());
          value.textContent = `${sign}${fmt(r.amount)}${suffix}`;
        }
      }
      if (r.kind === 'level') ui.level();
      else if (r.kind === 'injury' || r.kind === 'relegation') ui.bad();
      else if (big) { ui.fanfare(); confetti(160); }
      else if (r.kind === 'sponsor' || r.kind === 'streak') ui.good();
      if (!skip) await wait(big ? 900 : 260);
    };
    for (const r of matchRewards) await reveal(r);
    const weekShown = weekRewards.filter((r) => !(r.kind === 'money' && r.label === 'Wages paid' && r.amount === 0));
    if (weekShown.length) {
      rewardsEl.append(h('div', { style: 'font-size:calc(14px * var(--ts, 1));font-weight:800;letter-spacing:2px;color:var(--muted);margin-top:8px' }, 'END OF WEEK'));
      for (const r of weekShown) await reveal(r);
    }
    cont.textContent = 'Continue →';
    cont.onclick = () => {
      close();
      ui.click();
      if (c.phase === 'offseason') this.seasonReview(regPos, [...matchRewards, ...weekRewards]);
      else {
        this.screen = 'hub';
        this.render();
        if (c.flags.sponsorOffer && c.sponsors.length < 2 && this.unlocked('club')) toast('New sponsor offers in the Club tab!', 'info', '🤝');
      }
    };
  }

  private seasonReview(regPos: number, rewards: Reward[]): void {
    const c = this.c;
    const promoted = rewards.some((r) => r.kind === 'promotion');
    const relegated = rewards.some((r) => r.kind === 'relegation');
    const trophy = rewards.find((r) => r.kind === 'trophy');
    const headline = trophy ? '🏆 CHAMPIONS!' : promoted ? '🚀 PROMOTED!' : relegated ? '📉 Relegated' : `Season ${c.season} complete`;
    if (promoted || trophy) { ui.fanfare(); confetti(220); setTimeout(() => confetti(160), 900); } else if (relegated) ui.sad(); else ui.good();
    const close = modal(h('div', { style: 'text-align:center' },
      h('div', { style: 'font-size:calc(15px * var(--ts, 1));letter-spacing:3px;color:var(--muted);font-weight:800' }, `SEASON ${c.season} REVIEW`),
      h(`div.result-stamp.${promoted || trophy ? 'win' : 'loss'}`, { style: 'font-size:clamp(40px,8vw,72px);margin:10px 0' }, headline),
      h('p.lead', null, promoted ? `Next stop: the ${LEAGUES[c.tier].name}. Bigger crowds, bigger purses, much scarier benders.` : relegated ? `Back to the ${LEAGUES[c.tier].name}. Regroup, rebuild, return.` : `Another year in the ${LEAGUES[c.tier].name}. Build the squad and go again.`),
      h('div.kv', { style: 'margin:16px 0' },
        h('div', null, h('b', null, `#${regPos}`), h('span', null, 'Regular season')),
        h('div', null, h('b', null, String(c.stats.wins)), h('span', null, 'Career wins')),
        h('div', null, h('b', null, fmt(c.fans)), h('span', null, 'Fans')),
        h('div', null, h('b', null, String(c.trophies.length)), h('span', null, 'Trophies'))),
      c.board?.verdicts.length ? h('p', { style: 'font-size:calc(18px * var(--ts, 1))' }, `⚖️ Board verdict: `, h('b', null, c.board.verdicts[c.board.verdicts.length - 1].grade), ` — ${c.board.verdicts[c.board.verdicts.length - 1].met}/${c.board.verdicts[c.board.verdicts.length - 1].of} objectives met, confidence ${c.board.confidence}.`) : null,
      h('p', { style: 'color:var(--muted);font-size:calc(17px * var(--ts, 1))' }, `Everyone is a year older. ${c.prospects.length} fresh prospects have arrived for Draft Day.`),
      h('div.modal-actions', { style: 'justify-content:center' },
        h('button.btn.primary.big', { onclick: () => { close(); this.screen = 'scout'; this.render(); } }, '🔭 To Draft Day')),
    ), { dismissable: false });
  }

  private kickOffSeason(): void {
    const c = this.c;
    const talks = openRenewals(c);
    if (talks.length && !confirm(`${talks.map((r) => display(c.benders[r.bender])).join(', ')} still ${talks.length > 1 ? 'have' : 'has'} no contract and will leave the club. Start the season anyway?`)) {
      this.contracts();
      return;
    }
    if (c.board?.ultimatum) { openUltimatum(c, () => this.commit()); return; }
    startNewSeason(c);
    ui.fanfare();
    confetti(80);
    toast(`Season ${c.season} begins! ${LEAGUES[c.tier].name}`, 'good', '🚀');
    this.screen = 'hub';
    this.commit();
  }
}

// keep esc referenced for future rich-text use in news items
void esc;
