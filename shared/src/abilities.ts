import type { CharacterId } from './characters';
import { ticksIn } from './constants';
import { DIR_DELTA } from './grid';
import { occupiedCell, type MotionBody, type MotionWorld } from './movement';
import type { GameRules } from './rules';
import type { BombState, Dir, GridPos, PlayerSlot } from './types';

/*
 * Every character has one ability. They are meant to be equally useful: nothing
 * takes a life without a warning, and whatever helps more takes longer to be
 * ready again. The numbers are in rules.ts.
 *
 * Whether an ability can be used, and what it does to the player's own movement,
 * is decided here, for both sides. So the client can show it at once and comes to
 * the same answer as the server. What it does to everything else is up to the
 * AbilitySystem of the simulation.
 */

export interface AbilityWorld extends MotionWorld {
  isWall(col: number, row: number): boolean;
}

type Spot = Pick<MotionBody, 'x' | 'y'>;
type SeenBomb = Pick<BombState, 'owner' | 'col' | 'row' | 'detonatesAt'>;

/** Everything that matters at the moment a player wants to use an ability. */
export interface AbilityScene<Bomb extends SeenBomb = SeenBomb> {
  slot: PlayerSlot;
  character: CharacterId;
  body: MotionBody;
  rules: GameRules;
  clock: number;
  world: AbilityWorld;
  bombs: readonly Bomb[];
  /** Whether the player has another bomb to place. */
  hasBombLeft: boolean;
  /** Everyone else who is still in the match. */
  opponents: readonly Spot[];
}

export function tileAhead({ col, row }: GridPos, dir: Dir, distance = 1): GridPos {
  const { dx, dy } = DIR_DELTA[dir];
  return { col: col + dx * distance, row: row + dy * distance };
}

/** The furthest free tile ahead, whatever is in between. */
export function landingTile(world: MotionWorld, from: GridPos, dir: Dir, nearest: number, furthest: number): GridPos | null {
  for (let distance = furthest; distance >= nearest; distance--) {
    const tile = tileAhead(from, dir, distance);
    if (!world.isSolid(tile.col, tile.row) && !world.hasBomb(tile.col, tile.row)) return tile;
  }
  return null;
}

/** The lion: every bomb it can blow out. */
export function bombsInReach<Bomb extends GridPos>(bombs: readonly Bomb[], from: GridPos, reach: number): Bomb[] {
  return bombs.filter(({ col, row }) => Math.max(Math.abs(col - from.col), Math.abs(row - from.row)) <= reach);
}

/** The robot: its bombs that would not go off sooner by themselves. */
export function bombsToSetOff<Bomb extends SeenBomb>({ slot, clock, rules, bombs }: AbilityScene<Bomb>): Bomb[] {
  return bombs.filter(({ owner, detonatesAt }) => owner === slot && detonatesAt > clock + rules.abilities.robot.activeMs);
}

/** The gorilla: where a bomb would land, and which one. A bomb under it or in front of it goes first, whoever placed it. */
export function planToss<Bomb extends SeenBomb>({ body, rules, world, bombs, hasBombLeft }: AbilityScene<Bomb>): { target: GridPos; bomb: Bomb | null } | null {
  const here = occupiedCell(body);
  const target = landingTile(world, here, body.facing, 2, rules.abilities.gorilla.reach);
  const near = [here, tileAhead(here, body.facing)];
  const bomb = near.flatMap((tile) => bombs.find(({ col, row }) => col === tile.col && row === tile.row) ?? [])[0] ?? null;
  return target && (bomb || hasBombLeft) ? { target, bomb } : null;
}

/** The fire of a dragon. It starts on the tile in front of it and only goes one way. */
export interface Breath extends GridPos {
  owner: PlayerSlot;
  dir: Dir;
  range: number;
  special: false;
}

/** The dragon: what comes out after a deep breath, standing here and looking this way. */
export function breathOf(owner: PlayerSlot, here: GridPos, dir: Dir, { abilities }: GameRules): Breath {
  return { owner, ...tileAhead(here, dir), dir, range: abilities.dragon.reach - 1, special: false };
}

/** The panda: everyone it slows down. */
export function opponentsInReach<Body extends Spot>(opponents: readonly Body[], from: Spot, reach: number): Body[] {
  return opponents.filter(({ x, y }) => Math.hypot(x - from.x, y - from.y) <= reach);
}

/**
 * Starts an ability, as far as the player's own body is concerned. Returns false
 * if it would do nothing right now. Then it stays ready, so nobody wastes it.
 */
export function beginAbility(scene: AbilityScene): boolean {
  const { character, body, rules, world, bombs, opponents } = scene;
  const { activeMs, reach } = rules.abilities[character];
  const here = occupiedCell(body);
  const next = tileAhead(here, body.facing);
  switch (character) {
    case 'tiger':
    case 'dog':
      break;
    case 'dragon':
      if (world.isWall(next.col, next.row)) return false;
      break;
    case 'rhino':
      if (world.isWall(next.col, next.row) || world.hasBomb(next.col, next.row)) return false;
      break;
    case 'alien': {
      const target = landingTile(world, here, body.facing, 1, reach);
      if (!target) return false;
      [body.x, body.y] = [target.col, target.row];
      return true;
    }
    case 'lion':
      return bombsInReach(bombs, here, reach).length > 0;
    case 'robot':
      return bombsToSetOff(scene).length > 0;
    case 'cat':
      return true;
    case 'panda':
      return opponentsInReach(opponents, body, reach).length > 0;
    case 'gorilla':
      return planToss(scene) !== null;
  }
  body.busy = ticksIn(activeMs);
  return true;
}
