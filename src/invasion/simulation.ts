/**
 * Type-only remnant of ChiArena's Castle Invasion. The move studio's finisher
 * preview still speaks these shapes; nothing in Chi League creates them.
 */
import type { ElementId } from '@/data/elements';
import type { WorldState } from '@/sim/types';
import type { ExecutionVariant } from './arsenal';

export type ExecutionKind = 'rear' | 'aerial' | 'combat' | 'boss';
interface Point { x: number; y: number; z: number }
export interface Execution {
  target: number; kind: ExecutionKind; variant: ExecutionVariant; anchor: Point; drift: Point;
  start: number; contact: number; end: number; captured: boolean; struck: boolean;
  from: Point; to: Point; victimYaw: number; facing: number;
}
export interface InvasionState {
  setup: { player: ElementId };
  world: WorldState;
  execution: Execution | null;
}
