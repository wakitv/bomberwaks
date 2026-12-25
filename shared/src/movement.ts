import { POSITION_SCALE } from './constants';
import { Dir, type GridPos } from './types';

/*
 * Movement shared by the server, which is always right, and the client, which
 * predicts its own player while waiting to hear from the server.
 *
 * A player always stands on the line between two neighbouring tile centres, so
 * at least one coordinate is a whole number at any time. That keeps everyone
 * aligned to the grid and makes collisions exact: nothing can be clipped into.
 */

export interface MotionWorld {
  /** Walls, crates, and everything outside the arena. */
  isSolid(col: number, row: number): boolean;
  hasBomb(col: number, row: number): boolean;
}

export interface MotionBody {
  /** Column and row, in tiles. Whole numbers are tile centres. */
  x: number;
  y: number;
  facing: Dir;
  moving: boolean;
  /** Ticks for which an early bomb press is still remembered. */
  bombBuffer: number;
}

/** One tick of player input. */
export interface InputCommand {
  seq: number;
  /** The direction pressed most recently. */
  dir: Dir;
  /** Another direction still held. Used while `dir` is blocked, so turns can be pressed early. */
  alt: Dir;
  bomb: boolean;
}

/** How long a bomb press waits for a free tile or a free bomb slot. */
const BOMB_BUFFER_TICKS = 5;
/** How far a player is nudged sideways to get around a corner, in tiles. */
const CORNER_ASSIST = 0.7;
const EPSILON = 1e-6;

const quantize = (value: number): number => Math.round(value * POSITION_SCALE) / POSITION_SCALE;

/** The tile a player counts as standing on. */
export function occupiedCell(body: Pick<MotionBody, 'x' | 'y'>): GridPos {
  return { col: Math.round(body.x), row: Math.round(body.y) };
}

/**
 * Applies one input: a bomb if one is wanted and allowed, then movement.
 * Returns the tile where a bomb was placed, or null.
 */
export function stepBody(
  body: MotionBody,
  command: InputCommand,
  speed: number,
  tickSeconds: number,
  world: MotionWorld,
  tryPlaceBomb: (cell: GridPos) => boolean,
): GridPos | null {
  let placed: GridPos | null = null;
  if (command.bomb) body.bombBuffer = BOMB_BUFFER_TICKS;
  if (body.bombBuffer > 0) {
    const cell = occupiedCell(body);
    if (tryPlaceBomb(cell)) {
      placed = cell;
      body.bombBuffer = 0;
    } else {
      body.bombBuffer--;
    }
  }

  const distance = speed * tickSeconds;
  if (command.dir === Dir.None) {
    body.moving = false;
    return placed;
  }
  body.facing = command.dir;
  body.moving = advance(body, command.dir, distance, world);
  if (!body.moving && command.alt !== Dir.None && command.alt !== command.dir) {
    body.moving = advance(body, command.alt, distance, world);
    if (body.moving) body.facing = command.alt;
  }
  return placed;
}

/** Moves up to `budget` tiles in a direction. Returns whether the body moved at all. */
function advance(body: MotionBody, dir: Dir, budget: number, world: MotionWorld): boolean {
  const horizontal = dir === Dir.Left || dir === Dir.Right;
  const sign = dir === Dir.Right || dir === Dir.Down ? 1 : -1;
  const startX = body.x;
  const startY = body.y;

  // `along` runs in the direction of travel and `across` is perpendicular to it.
  let along = horizontal ? body.x : body.y;
  let across = horizontal ? body.y : body.x;
  let left = budget;

  const blocked = (a: number, c: number): boolean => {
    const col = horizontal ? a : c;
    const row = horizontal ? c : a;
    return world.isSolid(col, row) || world.hasBomb(col, row);
  };

  if (!Number.isInteger(across)) {
    // Between two lanes, so `along` is a whole number. Slide onto a lane first.
    const near = Math.round(across);
    const far = near > across ? near - 1 : near + 1;
    let lane: number;
    if (!blocked(along + sign, near)) {
      lane = near;
    } else if (
      Math.abs(far - across) <= CORNER_ASSIST &&
      !blocked(along, far) &&
      !blocked(along + sign, far)
    ) {
      lane = far;
    } else {
      return false;
    }
    const gap = Math.abs(lane - across);
    if (gap > left + EPSILON) {
      across += Math.sign(lane - across) * left;
      left = 0;
    } else {
      across = lane;
      left -= gap;
    }
  }

  while (left > EPSILON) {
    const target = Number.isInteger(along) ? along + sign : sign > 0 ? Math.ceil(along) : Math.floor(along);
    // A bomb blocks the way in but never the way out: a tile can always be
    // crossed by someone who is already standing on it.
    const standingOnTarget = Math.round(along) === target;
    if (!standingOnTarget && blocked(target, across)) break;
    const gap = Math.abs(target - along);
    if (gap > left + EPSILON) {
      along += sign * left;
      left = 0;
    } else {
      along = target;
      left -= gap;
    }
  }

  body.x = quantize(horizontal ? along : across);
  body.y = quantize(horizontal ? across : along);
  return Math.abs(body.x - startX) + Math.abs(body.y - startY) > EPSILON;
}
