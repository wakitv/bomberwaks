import {
  Cell,
  blastCells,
  blastReach,
  cellIndex,
  chainReaction,
  inBounds,
  type BlastWorld,
  type BombState,
  type MatchState,
} from '@bomberwaks/shared';

/** A stretch of time on the match clock. */
export interface Span {
  from: number;
  to: number;
}

/** What will happen on every tile if nobody places another bomb. */
export class Forecast {
  /** When each tile is on fire, earliest first. Tiles that never burn have no list. */
  readonly fires: (Span[] | undefined)[] = [];
  /** Until when a wall, a crate or a bomb is in the way on each tile. */
  readonly blockedUntil: number[];
  /** The arena once every bomb has gone off. */
  readonly world: BlastWorld;
  private readonly cells: Cell[];

  /** Without `chains`, every bomb is expected to wait for its own fuse. */
  constructor({ map, blasts, rules }: MatchState, bombs: readonly BombState[], chains = true) {
    this.cells = [...map.cells];
    this.blockedUntil = map.cells.map((cell) => (cell === Cell.Floor ? 0 : Infinity));
    this.world = {
      isWall: (col, row) => !inBounds(col, row) || this.cells[cellIndex(col, row)] === Cell.Wall,
      isCrate: (col, row) => inBounds(col, row) && this.cells[cellIndex(col, row)] === Cell.Crate,
    };
    for (const blast of blasts) {
      for (const { col, row } of blastCells(blast)) this.ignite(cellIndex(col, row), { from: blast.startedAt, to: blast.endsAt });
    }

    const waiting = new Map(bombs.map((bomb) => [cellIndex(bomb.col, bomb.row), bomb]));
    while (waiting.size > 0) {
      const at = Math.min(...Array.from(waiting.values(), ({ detonatesAt }) => detonatesAt));
      const due = [...waiting.values()].filter(({ detonatesAt }) => detonatesAt <= at);
      const chain = chains
        ? chainReaction(due, (tile) => waiting.get(tile), this.world)
        : due.map((bomb) => ({ bomb, ...blastReach(bomb, this.world) }));
      const fire = { from: at, to: at + rules.blastMs };
      const broken: number[] = [];
      for (const { bomb, arms, corners } of chain) {
        const centre = cellIndex(bomb.col, bomb.row);
        waiting.delete(centre);
        this.blockedUntil[centre] = at;
        for (const { col, row } of blastCells({ col: bomb.col, row: bomb.row, arms, corners })) {
          const tile = cellIndex(col, row);
          this.ignite(tile, fire);
          if (this.cells[tile] === Cell.Crate) broken.push(tile);
        }
      }
      for (const tile of broken) {
        this.cells[tile] = Cell.Floor;
        this.blockedUntil[tile] = at;
      }
    }
  }

  private ignite(tile: number, fire: Span): void {
    const known = this.fires[tile];
    if (known) known.push(fire);
    else this.fires[tile] = [fire];
  }
}
