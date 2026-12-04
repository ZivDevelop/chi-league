/**
 * The wire between a browser and the Chi League game server. Both sides import
 * this file, so a message the server sends is typed the same way the client
 * reads it. Everything travels as JSON text over one WebSocket.
 *
 * The server is the only hub: it holds the seats, the seed and the bots, runs
 * the match itself, and broadcasts the agreed frame for every tick. Clients
 * send their own command for a future tick and roll back when a frame differs
 * from what they predicted.
 */
import type { ElementId, Loadout } from '@/data/elements';
import type { InputCommand } from '@/input/command';
import type { TeamCall } from '@/league/match';

export const SEATS = 6;

export interface LobbyPlayer { id: string; token: string; name: string; seat: number; element: ElementId; loadout?: Loadout; away?: boolean }
/** `hostId` is the room owner: the one who may change settings and start. The server runs the match either way. */
export interface LobbyState { code: string; hostId: string; players: LobbyPlayer[]; noAi?: boolean; customMoves: true }
/** Who fills each seat when the match starts; `peer` is the player's id, or null for an AI seat. */
export interface SeatPlan { element: ElementId; name: string | null; peer: string | null; team?: 0 | 1; loadout?: Loadout }
export interface MatchStart { seed: number; delay: number; seats: SeatPlan[] }
export interface NetCall { seat: number; order: TeamCall }
export interface NetFrame { inputs: (InputCommand | null)[]; calls: NetCall[]; drops: number[]; back?: number[] }

export type MatchMode = 'ranked' | 'unranked' | 'custom';
export type QueueMode = 'ranked' | 'unranked';

/** A player's visible standing. `level` counts divisions from the bottom (0 = Tier 1, division 1). */
export interface RankView {
  level: number;
  rr: number;
  /** Ranked games still to play before a rank is shown. 0 once placed. */
  placementsLeft: number;
  /** Set when the player is on the Top 500 list. */
  top500?: number;
  name: string;
}

export interface ProfileView {
  id: number;
  name: string;
  rank: RankView;
  wins: number;
  losses: number;
  peak: RankView;
  season: number;
  /** Until when (ms since epoch) the player may not queue, after leaving a match. */
  cooldownUntil?: number;
}

export interface PlayerResult {
  seat: number;
  name: string | null;
  team: 0 | 1;
  human: boolean;
  damage: number;
  knockouts: number;
  clutchWins: number;
  left: boolean;
  /** Ranked only. */
  rrDelta?: number;
  rankAfter?: RankView;
  placementsLeft?: number;
}

export interface MatchResult {
  matchId: number;
  mode: MatchMode;
  winner: number | null;
  score: [number, number];
  /** How much of a full RR change this match was worth (fewer humans, less RR). */
  rrScale?: number;
  players: PlayerResult[];
}

export interface QueueState { mode: QueueMode; since: number; partySize: number; searching: number }
export interface PartyMember { id: string; name: string; element: ElementId; loadout?: Loadout }
export interface PartyState { code: string; leader: string; members: PartyMember[] }

/** Client → server. */
export type ClientMsg =
  | { type: 'hello'; token: string }
  | { type: 'room.create' }
  | { type: 'room.join'; code: string }
  | { type: 'room.leave' }
  | { type: 'pick'; seat: number; element: ElementId; loadout?: Loadout }
  | { type: 'loadout'; element: ElementId; loadout: Loadout }
  | { type: 'noAi'; on: boolean }
  | { type: 'begin' }
  | { type: 'queue'; mode: QueueMode; element: ElementId; loadout?: Loadout }
  | { type: 'unqueue' }
  | { type: 'party.create'; element: ElementId; loadout?: Loadout }
  | { type: 'party.join'; code: string; element: ElementId; loadout?: Loadout }
  | { type: 'party.pick'; element: ElementId; loadout?: Loadout }
  | { type: 'party.leave' }
  | { type: 'in'; t: number; cmd: InputCommand; call?: TeamCall }
  | { type: 'hash'; t: number; h: number }
  | { type: 'skip' }
  | { type: 'introDone' };

/** Server → client. */
export type ServerMsg =
  | { type: 'welcome'; you: { id: string; name: string }; profile: ProfileView }
  | { type: 'lobby'; state: LobbyState }
  | { type: 'roomGone' }
  | { type: 'start'; start: MatchStart; mode: MatchMode }
  | { type: 'rejoin'; start: MatchStart; mode: MatchMode; state: LobbyState; from: number; frames: (NetFrame | null)[] }
  | { type: 'frame'; t: number; f: NetFrame; p?: number }
  | { type: 'slack'; m: number }
  | { type: 'desync'; t: number }
  | { type: 'skipVotes'; votes: number; need: number }
  | { type: 'skipGo' }
  | { type: 'lobbyBack' }
  | { type: 'result'; result: MatchResult; profile: ProfileView }
  | { type: 'queue'; state: QueueState | null; cooldownUntil?: number }
  | { type: 'party'; state: PartyState | null }
  | { type: 'refuse'; reason: string }
  | { type: 'kicked'; reason: string };

/** Close codes the server ends a socket with. */
export const CLOSE = { auth: 4001, replaced: 4002, abuse: 4003 } as const;
