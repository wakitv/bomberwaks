import {
  Cell,
  DIR_DELTA,
  Dir,
  POSITION_SCALE,
  beginAbility,
  blastCells,
  blastReach,
  bombsInReach,
  bombsToSetOff,
  breathOf,
  cellIndex,
  inBounds,
  opponentsInReach,
  slotsOf,
  isOccupied,
  occupiedCell,
  planToss,
  speedOf,
  stepBody,
  terrainOf,
  type AbilityScene,
  type Actor,
  type BlastWorld,
  type BombState,
  type GridPos,
  type GridSize,
  type InputCommand,
  type MatchState,
  type MotionBody,
  type PlayerSlot,
} from '@bomberwaks/shared';
import type { ComingBreath } from './Forecast';
import type { Walker } from './routes';

/** What would come of using the ability right now. */
export interface Trick {
  /** Where to look when pressing the button, if that matters. */
  dir: Dir;
  /** How long it takes, without walking, in milliseconds. */
  delay: number;
  /** What it brings by itself, compared to breaking one crate. */
  gain: number;
  /** All bombs afterwards. */
  bombs: readonly BombState[];
  breath?: ComingBreath;
  /** Crates that are gone afterwards. */
  broken: readonly number[];
  /** What changes for the one who does it, and for the opponent. */
  me: Partial<Walker>;
  foe: Partial<Walker>;
}

/** How much a power-up from the ground is worth, compared to breaking one crate. */
const TREASURE = 4;

/** A player's body, as everyone can see it. */
export function bodyOf({ motion }: Pick<MatchState, 'motion'>, slot: PlayerSlot): MotionBody {
  const [x, y, facing, moving, , bombBuffer, abilityBuffer, cooldown, busy, slowed] = motion[slot];
  return { x: x / POSITION_SCALE, y: y / POSITION_SCALE, facing, moving: moving === 1, bombBuffer, abilityBuffer, cooldown, busy, slowed };
}

/** Nobody counts on a sprint that is nearly over, in ticks. */
const LAST_BREATH = 30;

/** Milliseconds per tile. `more` changes something about the player first. */
export function paceOf({ players, stats, rules, motion }: MatchState, slot: PlayerSlot, more: Partial<MotionBody> = {}): number {
  const { character } = players[slot];
  const body = { ...bodyOf({ motion }, slot), ...more };
  // Whatever does not leave time for walking will be over soon.
  if (isOccupied(body, character) || body.busy < LAST_BREATH) body.busy = 0;
  return 1000 / speedOf(body, { character, speedLevel: stats[slot].speedLevel, rules });
}

/** Runs a charge to its end, which depends on where exactly it starts. Returns the crates it breaks. */
function charge(body: MotionBody, dir: Dir, rhino: Omit<Actor, 'placeBomb' | 'endAbility'>, size: GridSize): number[] {
  const { world } = rhino;
  const broken: number[] = [];
  const actor: Actor = {
    ...rhino,
    world: { ...world, isSolid: (col, row) => world.isSolid(col, row) && !broken.includes(cellIndex(col, row, size)) },
    placeBomb: () => false,
    endAbility: () => undefined,
    smash: (col, row) => rhino.smash(col, row) && broken.push(cellIndex(col, row, size)) > 0,
  };
  const start: InputCommand = { seq: 0, dir, alt: Dir.None, bomb: false, ability: true };
  stepBody(body, start, actor);
  while (body.busy > 0) stepBody(body, { ...start, dir: Dir.None, ability: false }, actor);
  return broken;
}

/** Everything a bot could do with its ability at the moment, as far as it knows the bombs. `foe` is the opponent it cares about. */
export function tricksOf(view: MatchState, slot: PlayerSlot, foe: PlayerSlot, bombs: readonly BombState[], now: number): Trick[] {
  const { players, stats, rules, map } = view;
  const { character } = players[slot];
  const { activeMs, reach } = rules.abilities[character];
  const opponents = slotsOf(players).filter((other) => other !== slot && stats[other].alive).map((other) => bodyOf(view, other));
  const own = stats[slot];
  const world: BlastWorld & AbilityScene['world'] = {
    ...terrainOf(map),
    isWall: (col, row) => !inBounds(col, row, map) || map.cells[cellIndex(col, row, map)] === Cell.Wall,
    isCrate: (col, row) => inBounds(col, row, map) && map.cells[cellIndex(col, row, map)] === Cell.Crate,
    isSolid: (col, row) => !inBounds(col, row, map) || map.cells[cellIndex(col, row, map)] !== Cell.Floor,
    hasBomb: (col, row) => bombs.some((bomb) => bomb.col === col && bomb.row === row),
  };
  const cratesHit = (charge: Parameters<typeof blastReach>[0]): number =>
    blastCells({ col: charge.col, row: charge.row, ...blastReach(charge, world) }).filter(({ col, row }) => world.isCrate(col, row)).length;

  const actor: Actor = { character, speedLevel: own.speedLevel, rules, world, useAbility: () => false, smash: () => false, placeBomb: () => false, endAbility: () => undefined };

  const isAimed = character === 'alien' || character === 'dragon' || character === 'rhino' || character === 'gorilla';
  const ways: Dir[] = isAimed ? [Dir.Up, Dir.Down, Dir.Left, Dir.Right] : [Dir.None];
  return ways.flatMap((dir): Trick[] => {
    const body = bodyOf(view, slot);
    // Whoever aims also takes a step that way first, which can end on the next tile.
    if (dir !== Dir.None) stepBody(body, { seq: 0, dir, alt: Dir.None, bomb: false, ability: false }, actor);
    const scene: AbilityScene<BombState> = { slot, character, body, rules, clock: now, world, bombs, hasBombLeft: own.activeBombs < own.maxBombs, opponents };
    const here = occupiedCell(body);
    if (!beginAbility(scene)) return [];
    const trick: Trick = { dir, delay: 0, gain: 0, bombs, broken: [], me: {}, foe: {} };
    switch (character) {
      case 'tiger':
        return [{ ...trick, me: { pace: paceOf(view, slot, { busy: body.busy }) } }];
      case 'lion': {
        const gone = bombsInReach(bombs, here, reach);
        return [{ ...trick, bombs: bombs.filter((bomb) => !gone.includes(bomb)) }];
      }
      case 'alien':
        return [{ ...trick, me: { x: body.x, y: body.y } }];
      case 'dragon': {
        const breath = { ...breathOf(slot, here, dir, rules), detonatesAt: now + activeMs };
        return [{ ...trick, delay: activeMs, breath, gain: cratesHit(breath) }];
      }
      case 'dog':
        return [{ ...trick, delay: activeMs, gain: TREASURE }];
      case 'robot': {
        const due = bombsToSetOff(scene);
        const sooner = Math.min(...due.map(({ detonatesAt }) => detonatesAt)) - now - activeMs;
        // Waiting less for a bomb is worth something, because the next one can follow.
        const gain = (2 * due.reduce((sum, bomb) => sum + cratesHit(bomb), 0) * sooner) / rules.fuseMs;
        return [{ ...trick, gain, bombs: bombs.map((bomb) => (due.includes(bomb) ? { ...bomb, detonatesAt: now + activeMs } : bomb)) }];
      }
      case 'rhino': {
        const runner = bodyOf(view, slot);
        const broken = charge(runner, dir, {
          ...actor,
          useAbility: () => beginAbility({ ...scene, body: runner }),
          smash: (col, row) => world.isCrate(col, row),
        }, map);
        return [{ ...trick, delay: activeMs, broken, gain: broken.length, me: { x: runner.x, y: runner.y, immuneUntil: now + activeMs } }];
      }
      case 'cat':
        return [{ ...trick, me: { immuneUntil: now + activeMs } }];
      case 'panda':
        return [{ ...trick, foe: opponentsInReach([bodyOf(view, foe)], body, reach).length > 0 ? { pace: paceOf(view, foe, { slowed: 1 }) } : {} }];
      case 'gorilla': {
        const { target, bomb } = planToss(scene)!;
        const thrown: BombState = {
          ...(bomb ?? { id: -1 - slot, placedAt: now, range: own.range + (own.specialCharges > 0 ? rules.specialRangeBonus : 0), special: own.specialCharges > 0, active: true }),
          ...target,
          owner: slot,
          detonatesAt: now + rules.tossFuseMs,
        };
        return [{ ...trick, bombs: [...bombs.filter((each) => each !== bomb), thrown], gain: bomb ? 0 : cratesHit(thrown) }];
      }
    }
  });
}

/** Where someone will be after walking this far the same way, in tiles, if they are walking. */
export function tileSoon(view: MatchState, slot: PlayerSlot, distance = 0.5): GridPos {
  const body = bodyOf(view, slot);
  const { dx, dy } = DIR_DELTA[body.moving ? body.facing : Dir.None];
  const soon = occupiedCell({ x: body.x + dx * distance, y: body.y + dy * distance });
  if (inBounds(soon.col, soon.row, view.map)) return soon;
  return terrainOf(view.map).passage(soon.col, soon.row) ?? occupiedCell(body);
}
