import type { CharacterId } from './characters';
import type { GameRules } from './rules';
import type { PlaceId } from './places';

/**
 * A place in a match: 0 is blue and starts bottom-left, 1 is red and starts
 * top-right. In a squad, 2 is green and starts top-left, 3 is violet and starts
 * bottom-right.
 */
export type PlayerSlot = 0 | 1 | 2 | 3;
/** One thing for every place, in order. How many there are depends on the mode. */
export type PerPlayer<T> = T[] & Record<PlayerSlot, T>;

export const Cell = { Floor: 0, Wall: 1, Crate: 2 } as const;
export type Cell = (typeof Cell)[keyof typeof Cell];

/** What a floor is like. Ice makes everyone faster. Water makes them slower, and no fire gets past it. */
export const Ground = { Plain: 0, Ice: 1, Water: 2 } as const;
export type Ground = (typeof Ground)[keyof typeof Ground];

export const Dir = { None: 0, Up: 1, Down: 2, Left: 3, Right: 4 } as const;
export type Dir = (typeof Dir)[keyof typeof Dir];

export interface GridPos {
  col: number;
  row: number;
}

export interface GridSize {
  cols: number;
  rows: number;
}

export type PowerUpKind = 'bomb' | 'fire' | 'speed' | 'shield' | 'special';
export const POWER_UP_KINDS: readonly PowerUpKind[] = ['bomb', 'fire', 'speed', 'shield', 'special'];

/** The arena as every client receives it. `cells` is row-major. */
export interface MapData extends GridSize {
  /** The layout. */
  id: string;
  name: string;
  place: PlaceId;
  cells: Cell[];
  /** The floor, also below the crates. */
  ground: Ground[];
  /** Whoever walks out of the arena along one of these comes in again on the other side. */
  tunnels: { rows: number[]; cols: number[] };
  /** Where everyone starts, by slot. */
  spawns: GridPos[];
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
  /** Times this player's blasts hurt someone else. */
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
  /** The server plays for them. */
  isBot: boolean;
}

/** 'only-bots' means that every person was out, so the bots did not play on. */
export type MatchEndReason = 'elimination' | 'time' | 'forfeit' | 'abandoned' | 'only-bots';

export interface ResultLine extends MatchPlayerInfo {
  stats: PlayerStats;
  /** 1 for the winner. After a draw, several players share the first place. */
  place: number;
  /** They were gone before the match was over. */
  hasLeft: boolean;
}

export interface MatchResult {
  matchId: string;
  /** null means a draw. */
  winner: PlayerSlot | null;
  reason: MatchEndReason;
  durationMs: number;
  players: PerPlayer<ResultLine>;
}

/** Matches won in this room so far, by slot. */
export interface SeriesScore {
  wins: PerPlayer<number>;
  draws: number;
}

/** Everything a client needs to draw a match from nothing: at the start, or after a reconnect. */
export interface MatchState {
  matchId: string;
  rules: GameRules;
  map: MapData;
  tick: number;
  players: PerPlayer<MatchPlayerInfo>;
  motion: PerPlayer<MotionWire>;
  stats: PerPlayer<PlayerStats>;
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
