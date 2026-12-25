import type { InputCommand, MotionBody } from '../movement';
import type { BombState, GridPos, MapData, PlayerSlot, PlayerStats, PowerUpKind } from '../types';

/** A generated arena. Only `map` is ever sent to clients. */
export interface Arena {
  map: MapData;
  /** What is hidden in which crate, by cell index. Secret until the crate breaks. */
  drops: Map<number, PowerUpKind>;
}

/** The server's full record of one player in a match. */
export interface PlayerEntity {
  readonly slot: PlayerSlot;
  readonly body: MotionBody;
  readonly stats: PlayerStats;
  /** Set whenever `stats` changes, so the next snapshot includes it. */
  statsChanged: boolean;

  /** Inputs received but not applied yet. */
  readonly queue: InputCommand[];
  lastQueuedSeq: number;
  lastAppliedSeq: number;
  /** Ticks of movement this player may still use. Stops a client from running fast. */
  credit: number;
  /** Shortest queue seen in the current window. Used to trim needless delay. */
  queueLow: number;
  queueWindow: number;

  /** Consecutive ticks spent standing in a blast without protection. */
  exposure: number;
}

export interface BombPlacer {
  canPlace(player: PlayerEntity, cell: GridPos): boolean;
  place(player: PlayerEntity, cell: GridPos, clock: number): BombState;
}

export type RandomSource = () => number;
