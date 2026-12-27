import type { CharacterId } from './characters';
import type { GameRules } from './rules';

/** 0 is Player 1 (blue, bottom-left). 1 is Player 2 (red, top-right). */
export type PlayerSlot = 0 | 1;
export type Pair<T> = [T, T];

export const Cell = { Floor: 0, Wall: 1, Crate: 2 } as const;
export type Cell = (typeof Cell)[keyof typeof Cell];

export const Dir = { None: 0, Up: 1, Down: 2, Left: 3, Right: 4 } as const;
export type Dir = (typeof Dir)[keyof typeof Dir];

export interface GridPos {
  col: number;
  row: number;
}

export type PowerUpKind = 'bomb' | 'fire' | 'speed' | 'shield' | 'special';
export const POWER_UP_KINDS: readonly PowerUpKind[] = ['bomb', 'fire', 'speed', 'shield', 'special'];

/** The arena as both clients receive it. `cells` is row-major. */
export interface MapData {
  id: string;
  name: string;
  cols: number;
  rows: number;
  cells: Cell[];
  spawns: Pair<GridPos>;
  /** Tiles where the server drops a power-up from time to time. */
  pads: GridPos[];
}

/*
 * Times inside a match (detonatesAt, shieldUntil and so on) are on the match
 * clock: milliseconds of simulated play. It stops while a match is paused, so
 * nothing has to be rewritten when a player reconnects.
 */

export interface BombState {
  id: number;
  owner: PlayerSlot;
  col: number;
  row: number;
  placedAt: number;
  detonatesAt: number;
  range: number;
  /** A Starburst bomb: burns through crates and also hits the four diagonals. */
  special: boolean;
  active: boolean;
}

/** Tiles reached in each direction: up, down, left, right. */
export type BlastArms = [up: number, down: number, left: number, right: number];
/** Whether each diagonal neighbour is hit: up-left, up-right, down-left, down-right. */
export type BlastCorners = [0 | 1, 0 | 1, 0 | 1, 0 | 1];

export interface BlastState {
  /** The ID of the bomb that caused it. */
  id: number;
  /** It came out of a dragon and not out of a bomb. That does not hurt the dragon itself. */
  isBreath: boolean;
  owner: PlayerSlot;
  col: number;
  row: number;
  arms: BlastArms;
  corners: BlastCorners;
  special: boolean;
  startedAt: number;
  endsAt: number;
}

export interface PowerUpState {
  id: number;
  kind: PowerUpKind;
  col: number;
  row: number;
}

export interface PlayerStats {
  alive: boolean;
  lives: number;
  maxBombs: number;
  activeBombs: number;
  range: number;
  speedLevel: number;
  specialCharges: number;
  /** Match-clock times. The effect is active while the clock is below them. */
  shieldUntil: number;
  protectedUntil: number;
  score: number;
  /** Times this player's blasts hurt the opponent. */
  hits: number;
  /** Times this player was hurt by their own blast. */
  selfHits: number;
  crates: number;
  pickups: number;
  bombsPlaced: number;
}

/** How a player appears to others. */
export interface Profile {
  name: string;
  character: CharacterId;
}

export interface MatchPlayerInfo extends Profile {
  playerId: string;
}

export type MatchEndReason = 'elimination' | 'time' | 'forfeit' | 'abandoned';

export interface ResultLine extends MatchPlayerInfo {
  stats: PlayerStats;
}

export interface MatchResult {
  matchId: string;
  /** null means a draw. */
  winner: PlayerSlot | null;
  reason: MatchEndReason;
  durationMs: number;
  players: Pair<ResultLine>;
}

/** Matches won in this room so far, by slot. */
export interface SeriesScore {
  wins: Pair<number>;
  draws: number;
}

/** Everything a client needs to draw a match from nothing: at the start, or after a reconnect. */
export interface MatchState {
  matchId: string;
  rules: GameRules;
  map: MapData;
  tick: number;
  players: Pair<MatchPlayerInfo>;
  motion: Pair<MotionWire>;
  stats: Pair<PlayerStats>;
  bombs: BombState[];
  blasts: BlastState[];
  powerUps: PowerUpState[];
}

/** Per-tick movement. Positions are in 1/POSITION_SCALE of a tile. */
export type MotionWire = [
  x: number,
  y: number,
  facing: Dir,
  moving: 0 | 1,
  /** The last input the server has applied for this player. */
  ackSeq: number,
  /** Ticks left on whatever matters for the next inputs, so that they can be replayed exactly. */
  bombBuffer: number,
  abilityBuffer: number,
  cooldown: number,
  busy: number,
  slowed: number,
];
