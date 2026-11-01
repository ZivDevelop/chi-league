/**
 * The Dojo skill tree: a club-wide tree of three branches (Mind, Body,
 * Spirit), bought with skill points earned on match day. Owned nodes are
 * stored on the player's Team so the match engine can read them.
 */
import type { Career, Stats, Team } from './types';

export type BranchId = 'mind' | 'body' | 'spirit';
export type NodeId = 'm1' | 'm2' | 'm3' | 'm4' | 'm5' | 'b1' | 'b2' | 'b3' | 'b4' | 'b5' | 's1' | 's2' | 's3' | 's4' | 's5';

export interface TreeNode { id: NodeId; branch: BranchId; name: string; icon: string; cost: number; desc: string }

export const BRANCHES: Record<BranchId, { name: string; icon: string; color: string; tab: string; blurb: string }> = {
  mind: { name: 'Mind', icon: '🧠', color: '#5ec8ff', tab: 'Tactics', blurb: 'Read the game. Win the chalkboard battle.' },
  body: { name: 'Body', icon: '💪', color: '#ff7a45', tab: 'Training', blurb: 'Train harder, recover faster, peak on match day.' },
  spirit: { name: 'Spirit', icon: '🌀', color: '#b07cff', tab: 'Moves', blurb: 'Unlock the scrolls. Bend like a legend.' },
};
export const BRANCH_IDS: BranchId[] = ['mind', 'body', 'spirit'];

export const NODES: TreeNode[] = [
  { id: 'm1', branch: 'mind', name: 'Chalkboard', icon: '📋', cost: 1, desc: 'Playbook familiarity grows 50% faster.' },
  { id: 'm2', branch: 'mind', name: 'Counter-Punch', icon: '🥊', cost: 2, desc: 'Countering their playbook is worth double.' },
  { id: 'm3', branch: 'mind', name: 'Roles Mastery', icon: '🎭', cost: 2, desc: 'Every role bonus gets +1 stronger.' },
  { id: 'm4', branch: 'mind', name: 'Iron Will', icon: '🧊', cost: 3, desc: '+3 composure for every starter.' },
  { id: 'm5', branch: 'mind', name: 'Mastermind', icon: '👑', cost: 4, desc: '+2 to every stat when familiarity is 75 or more.' },
  { id: 'b1', branch: 'body', name: 'Early Riser', icon: '🌅', cost: 1, desc: '+1 training point every week.' },
  { id: 'b2', branch: 'body', name: 'Ice Baths', icon: '🧊', cost: 2, desc: 'Drills tire benders 30% less.' },
  { id: 'b3', branch: 'body', name: 'Pro Coaching', icon: '📣', cost: 2, desc: 'Drills give 25% bigger gains.' },
  { id: 'b4', branch: 'body', name: 'Auto-Pilot', icon: '🤖', cost: 3, desc: 'Auto Train runs at a B grade instead of a C.' },
  { id: 'b5', branch: 'body', name: 'Peak Form', icon: '🔥', cost: 4, desc: '+2 to every stat on match day.' },
  { id: 's1', branch: 'spirit', name: 'Open Scrolls', icon: '📜', cost: 1, desc: 'Techniques cost half the coins.' },
  { id: 's2', branch: 'spirit', name: 'Quick Study', icon: '⚡', cost: 2, desc: 'Basic techniques cost no training points.' },
  { id: 's3', branch: 'spirit', name: 'Chi Flow', icon: '🌊', cost: 2, desc: '+3 chi for every starter.' },
  { id: 's4', branch: 'spirit', name: 'Master Scrolls', icon: '🐉', cost: 3, desc: 'Ultimates cost 1 training point and half the coins.' },
  { id: 's5', branch: 'spirit', name: 'Spirit of the Four', icon: '✨', cost: 4, desc: '+3 power for every starter.' },
];
export const NODE: Record<NodeId, TreeNode> = Object.fromEntries(NODES.map((n) => [n.id, n])) as Record<NodeId, TreeNode>;
export const branchNodes = (b: BranchId): TreeNode[] => NODES.filter((n) => n.branch === b);

export const hasNode = (team: Team | undefined, id: NodeId): boolean => !!team?.tree?.includes(id);

const mine = (c: Career): Team => c.teams[c.playerTeam];

/** A node is open to buy once the one before it in its branch is owned. */
export const nodeState = (c: Career, id: NodeId): 'owned' | 'open' | 'locked' => {
  const team = mine(c);
  if (hasNode(team, id)) return 'owned';
  const list = branchNodes(NODE[id].branch);
  const i = list.findIndex((n) => n.id === id);
  return i === 0 || hasNode(team, list[i - 1].id) ? 'open' : 'locked';
};

export const unlockNode = (c: Career, id: NodeId): string | null => {
  if (nodeState(c, id) === 'owned') return 'Already unlocked.';
  if (nodeState(c, id) === 'locked') return 'Unlock the node before it first.';
  const cost = NODE[id].cost;
  if ((c.skillPoints ?? 0) < cost) return `Needs ${cost} skill point${cost > 1 ? 's' : ''}.`;
  c.skillPoints = (c.skillPoints ?? 0) - cost;
  const team = mine(c);
  team.tree = [...(team.tree ?? []), id];
  return null;
};

export const grantSkillPoints = (c: Career, n: number): void => { c.skillPoints = (c.skillPoints ?? 0) + n; };

/** Older saves predate the tree: hand them the points they would have earned. */
export const ensureTree = (c: Career): void => {
  const team = mine(c);
  if (!team || c.skillPoints !== undefined) return;
  team.tree = team.tree ?? [];
  c.skillPoints = Math.min(24, 2 + c.stats.wins + Math.floor(c.stats.matches * 0.5) + c.trophies.length * 3);
};

/** Flat match-day stat bonuses the tree gives one starter. */
export const treeStatBonus = (team: Team | undefined, familiarity: number): Partial<Stats> => {
  const out: Partial<Stats> = {};
  if (!team?.tree?.length) return out;
  const add = (k: keyof Stats, v: number) => { out[k] = (out[k] ?? 0) + v; };
  const all = (v: number) => { for (const k of ['power', 'speed', 'accuracy', 'reflexes', 'chi', 'composure'] as const) add(k, v); };
  if (hasNode(team, 'm4')) add('composure', 3);
  if (hasNode(team, 'm5') && familiarity >= 75) all(2);
  if (hasNode(team, 'b5')) all(2);
  if (hasNode(team, 's3')) add('chi', 3);
  if (hasNode(team, 's5')) add('power', 3);
  return out;
};

export const ownedCount = (team: Team): number => team.tree?.length ?? 0;
