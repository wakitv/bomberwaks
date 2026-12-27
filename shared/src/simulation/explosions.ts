import { ARM_DIRS, CORNER_DELTAS, DIR_DELTA, blastCells, cellIndex } from '../grid';
import type { BlastArms, BlastCorners, BlastState, BombState, Dir } from '../types';

/** What stands in the way of fire. */
export interface BlastWorld {
  isWall(col: number, row: number): boolean;
  isCrate(col: number, row: number): boolean;
}

/** What a fire comes from: a bomb, or a dragon, whose fire only goes one way, but through crates. */
export interface Charge extends Pick<BombState, 'col' | 'row' | 'range' | 'special'> {
  dir?: Dir;
}
type Reach = Pick<BlastState, 'arms' | 'corners'>;

/** How far the fire of one bomb gets. */
export function blastReach({ col, row, range, special, dir: only }: Charge, world: BlastWorld): Reach {
  const arms = ARM_DIRS.map((dir) => {
    const { dx, dy } = DIR_DELTA[dir];
    if (only !== undefined && dir !== only) return 0;
    const goesThroughCrates = special || only !== undefined;
    for (let distance = 1; distance <= range; distance++) {
      if (world.isWall(col + dx * distance, row + dy * distance)) return distance - 1;
      if (world.isCrate(col + dx * distance, row + dy * distance) && !goesThroughCrates) return distance;
    }
    return range;
  }) as BlastArms;
  const corners = CORNER_DELTAS.map(({ dx, dy }) => (special && !world.isWall(col + dx, row + dy) ? 1 : 0)) as BlastCorners;
  return { arms, corners };
}

/**
 * Everything that goes off at the same moment: the bombs that are due, and every
 * bomb their fire reaches, in the order in which it reaches them.
 *
 * All of them are traced against the arena as it was before. Two bombs that
 * reach the same crate therefore both stop at it, whichever comes first.
 */
export function chainReaction<Any extends Charge>(
  due: readonly Any[],
  bombAt: (index: number) => Any | undefined,
  world: BlastWorld,
): (Reach & { bomb: Any })[] {
  const queue = [...due];
  const lit = new Set(queue);
  const chain: (Reach & { bomb: Any })[] = [];
  for (const bomb of queue) {
    const reach = blastReach(bomb, world);
    chain.push({ bomb, ...reach });
    for (const { col, row } of blastCells({ col: bomb.col, row: bomb.row, ...reach })) {
      const other = bombAt(cellIndex(col, row));
      if (!other || lit.has(other)) continue;
      lit.add(other);
      queue.push(other);
    }
  }
  return chain;
}
