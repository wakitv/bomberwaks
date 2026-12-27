import type { CharacterId } from './characters';
import { POSITION_SCALE, TICK_RATE, ticksIn } from './constants';
import type { Terrain } from './grid';
import { speedForLevel, type GameRules } from './rules';
import { Dir, Ground, type GridPos } from './types';

/*
 * Movement shared by the server, which is always right, and the client, which
 * predicts its own player while waiting to hear from the server.
 *
 * A player always stands on the line between two neighbouring tile centres, so
 * at least one coordinate is a whole number at any time. That keeps everyone
 * aligned to the grid and makes collisions exact: nothing can be clipped into.
 * In a tunnel, that line goes on past the edge of the arena, almost half a tile
 * on each side. There a player gets from one end to the other.
 *
 * Everything that changes the way a player moves is counted in inputs, one per
 * tick, and not in time. So both sides agree on it to the tick, whatever the
 * connection does.
 */

export interface MotionWorld extends Pick<Terrain, 'passage' | 'groundAt'> {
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
  /** Ticks for which an early press is still remembered. */
  bombBuffer: number;
  abilityBuffer: number;
  /** Ticks until the ability is ready again. */
  cooldown: number;
  /** Ticks for which the ability goes on: a sprint, a charge, a deep breath, or digging. */
  busy: number;
  /** Ticks for which the opponent has slowed this player down. */
  slowed: number;
}

/** One tick of player input. */
export interface InputCommand {
  seq: number;
  /** The direction pressed most recently. */
  dir: Dir;
  /** Another direction still held. Used while `dir` is blocked, so turns can be pressed early. */
  alt: Dir;
  bomb: boolean;
  ability: boolean;
}

/** The player behind a body, and what they can do to the world around them. */
export interface Actor {
  character: CharacterId;
  speedLevel: number;
  rules: GameRules;
  world: MotionWorld;
  /** Returns false if no bomb can be placed there now. */
  placeBomb(cell: GridPos): boolean;
  /** Returns false if it would do nothing right now. */
  useAbility(): boolean;
  /** Called when `busy` has run out. */
  endAbility(): void;
  /** Breaks a crate in the way of a charge. Returns false for anything else. */
  smash(col: number, row: number): boolean;
}

/** How long a press waits until it is possible: for a free tile, a free bomb, or an ability that is ready. */
const BUFFER_TICKS = 5;
/**
 * How far a player walks sideways to get around a corner, in tiles. Almost a whole one, so that
 * whoever turns too early or too late still turns. Next to the middle of a tile, they only look that way.
 */
const CORNER_ASSIST = 0.9;
/** How far into a tunnel a player walks before they come out of the other end, in tiles. Up to here, they still stand on the last tile. */
const MOUTH = 0.45;
const EPSILON = 1e-6;

const quantize = (value: number): number => Math.round(value * POSITION_SCALE) / POSITION_SCALE + 0;

export function createBody({ col, row }: GridPos, facing: Dir, rules: GameRules): MotionBody {
  return { x: col, y: row, facing, moving: false, bombBuffer: 0, abilityBuffer: 0, cooldown: ticksIn(rules.firstAbilityMs), busy: 0, slowed: 0 };
}

/** The tile a player counts as standing on. */
export function occupiedCell(body: Pick<MotionBody, 'x' | 'y'>): GridPos {
  // Adding nothing turns -0 into 0.
  return { col: Math.round(body.x) + 0, row: Math.round(body.y) + 0 };
}

/** Whether the ability leaves no time for anything else. A sprint does. */
export const isOccupied = ({ busy }: Pick<MotionBody, 'busy'>, character: CharacterId): boolean => busy > 0 && character !== 'tiger';

/** How the floor changes the speed of everyone who walks on it. */
export function groundFactor(ground: Ground, rules: GameRules): number {
  if (ground === Ground.Ice) return rules.iceFactor;
  return ground === Ground.Water ? rules.waterFactor : 1;
}

/** Tiles per second, with everything that makes a player faster or slower at the moment. Nothing stops a charge. */
export function speedOf(
  { busy, slowed }: Pick<MotionBody, 'busy' | 'slowed'>,
  { character, speedLevel, rules }: Pick<Actor, 'character' | 'speedLevel' | 'rules'>,
  ground: Ground = Ground.Plain,
): number {
  if (busy > 0 && character === 'rhino') {
    const { reach, activeMs } = rules.abilities.rhino;
    return (reach * 1000) / activeMs;
  }
  const speed = (speedForLevel(rules, speedLevel) + (busy > 0 && character === 'tiger' ? rules.sprintBonus : 0)) * groundFactor(ground, rules);
  return slowed > 0 ? speed * rules.slowFactor : speed;
}

/** Applies one input: a bomb if one is wanted and allowed, then movement, then the ability. */
export function stepBody(body: MotionBody, command: InputCommand, actor: Actor): void {
  const { character, world } = actor;
  const { col, row } = occupiedCell(body);
  const distance = speedOf(body, actor, world.groundAt(col, row)) / TICK_RATE;
  if (command.bomb) body.bombBuffer = BUFFER_TICKS;
  if (command.ability) body.abilityBuffer = BUFFER_TICKS;
  if (body.cooldown > 0) body.cooldown--;
  if (body.slowed > 0) body.slowed--;

  const occupied = isOccupied(body, character);
  if (body.busy > 0) body.busy--;
  if (occupied) {
    body.moving = false;
    if (character === 'rhino') {
      body.moving = advance(body, body.facing, distance, {
        hasBomb: (col, row) => world.hasBomb(col, row),
        isSolid: (col, row) => world.isSolid(col, row) && !actor.smash(col, row),
        passage: (col, row) => world.passage(col, row),
        groundAt: (col, row) => world.groundAt(col, row),
      });
      // Whatever does not give way ends the charge.
      if (!body.moving) body.busy = 0;
    }
    if (body.busy === 0) actor.endAbility();
    return;
  }

  if (body.bombBuffer > 0) {
    if (actor.placeBomb(occupiedCell(body))) body.bombBuffer = 0;
    else body.bombBuffer--;
  }

  body.moving = false;
  if (command.dir !== Dir.None) {
    body.facing = command.dir;
    body.moving = advance(body, command.dir, distance, world);
    if (!body.moving && command.alt !== Dir.None && command.alt !== command.dir) {
      body.moving = advance(body, command.alt, distance, world);
      if (body.moving) body.facing = command.alt;
    }
  }

  if (body.abilityBuffer === 0) return;
  if (body.cooldown === 0 && actor.useAbility()) {
    body.abilityBuffer = 0;
    body.cooldown = ticksIn(actor.rules.abilities[character].cooldownMs);
  } else {
    body.abilityBuffer--;
  }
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

  const tile = (a: number, c: number): GridPos => (horizontal ? { col: a, row: c } : { col: c, row: a });
  /** Where a tunnel leads from here, along the way. */
  const exit = (a: number, c: number): number | null => {
    const { col, row } = tile(a, c);
    const end = world.passage(col, row);
    return end && (horizontal ? end.col : end.row);
  };
  const blocked = (a: number, c: number): boolean => {
    const { col, row } = tile(exit(a, c) ?? a, c);
    return world.hasBomb(col, row) || world.isSolid(col, row);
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
    const other = exit(target, across);
    const end = other === null ? target : target - sign * (1 - MOUTH);
    const gap = Math.abs(end - along);
    if (gap > left + EPSILON) {
      along += sign * left;
      left = 0;
    } else {
      along = other === null ? target : other - sign * MOUTH;
      left -= gap;
    }
  }

  body.x = quantize(horizontal ? along : across);
  body.y = quantize(horizontal ? across : along);
  return Math.abs(body.x - startX) + Math.abs(body.y - startY) > EPSILON;
}
