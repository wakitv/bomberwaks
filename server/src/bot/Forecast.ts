import {
  Cell,
  TICK_MS,
  blastCells,
  blastReach,
  breathOf,
  cellIndex,
  chainReaction,
  inBounds,
  slotsOf,
  terrainOf,
  type BlastWorld,
  type BombState,
  type Breath,
  type GridPos,
  type GridSize,
  type MatchState,
  type PlayerSlot,
} from '@bomberwaks/shared';
import { pathsOf, type Paths } from './routes';

/** A stretch of time on the match clock. */
export interface Span {
  from: number;
  to: number;
}

/** A tile on fire. */
export interface Heat extends Span {
  /** The dragon that it comes from. It is not hurt by its own fire. */
  spares?: PlayerSlot;
}

/** Fire that is about to come out of a dragon. */
export type ComingBreath = Breath & Pick<BombState, 'detonatesAt'>;

/** The dragons in a match that have taken a deep breath. */
export function breathsIn({ players, stats, motion, rules, tick }: MatchState, tileOf: (slot: PlayerSlot) => GridPos): ComingBreath[] {
  return slotsOf(players).flatMap((slot) => {
    const [, , facing, , , , , , busy] = motion[slot];
    if (players[slot].character !== 'dragon' || busy === 0 || !stats[slot].alive) return [];
    return [{ ...breathOf(slot, tileOf(slot), facing, rules), detonatesAt: (tick + busy) * TICK_MS }];
  });
}

/** What will happen on every tile if nobody places another bomb. */
export class Forecast {
  /** When each tile is on fire, earliest first. Tiles that never burn have no list. */
  readonly fires: (Heat[] | undefined)[] = [];
  /** Until when a wall, a crate or a bomb is in the way on each tile. */
  readonly blockedUntil: number[];
  /** The arena once every bomb has gone off. */
  readonly world: BlastWorld;
  readonly size: GridSize;
  readonly paths: Paths;
  private readonly cells: Cell[];

  /** Without `chains`, every bomb is expected to wait for its own fuse. */
  constructor({ map, blasts, rules }: Pick<MatchState, 'map' | 'blasts' | 'rules'>, bombs: readonly BombState[], chains = true, breaths: readonly ComingBreath[] = []) {
    this.cells = [...map.cells];
    this.size = { cols: map.cols, rows: map.rows };
    this.paths = pathsOf(map, rules);
    this.blockedUntil = map.cells.map((cell) => (cell === Cell.Floor ? 0 : Infinity));
    this.world = {
      isWall: (col, row) => !inBounds(col, row, map) || this.cells[cellIndex(col, row, map)] === Cell.Wall,
      isCrate: (col, row) => inBounds(col, row, map) && this.cells[cellIndex(col, row, map)] === Cell.Crate,
      isWater: terrainOf(map).isWater,
    };
    for (const blast of blasts) {
      const heat: Heat = { from: blast.startedAt, to: blast.endsAt, ...(blast.isBreath && { spares: blast.owner }) };
      for (const { col, row } of blastCells(blast)) this.ignite(cellIndex(col, row, map), heat);
    }

    type Any = BombState | ComingBreath;
    const waiting = new Map<number, Any>(bombs.map((bomb) => [cellIndex(bomb.col, bomb.row, map), bomb]));
    let mouths = breaths;
    while (waiting.size > 0 || mouths.length > 0) {
      const all: Any[] = [...mouths, ...waiting.values()];
      const at = Math.min(...all.map(({ detonatesAt }) => detonatesAt));
      const due = all.filter(({ detonatesAt }) => detonatesAt <= at);
      mouths = mouths.filter((breath) => !due.includes(breath));
      const chain = chains
        ? chainReaction(due, (col, row) => waiting.get(cellIndex(col, row, map)), this.world)
        : due.map((bomb) => ({ bomb, ...blastReach(bomb, this.world) }));
      const broken: number[] = [];
      for (const { bomb, arms, corners } of chain) {
        const heat: Heat = { from: at, to: at + ('dir' in bomb ? rules.breathMs : rules.blastMs) };
        if ('dir' in bomb) {
          heat.spares = bomb.owner;
        } else {
          const centre = cellIndex(bomb.col, bomb.row, map);
          waiting.delete(centre);
          this.blockedUntil[centre] = at;
        }
        for (const { col, row } of blastCells({ col: bomb.col, row: bomb.row, arms, corners })) {
          const tile = cellIndex(col, row, map);
          this.ignite(tile, heat);
          if (this.cells[tile] === Cell.Crate) broken.push(tile);
        }
      }
      for (const tile of broken) {
        this.cells[tile] = Cell.Floor;
        this.blockedUntil[tile] = at;
      }
    }
  }

  private ignite(tile: number, heat: Heat): void {
    const known = this.fires[tile];
    if (known) known.push(heat);
    else this.fires[tile] = [heat];
  }
}
