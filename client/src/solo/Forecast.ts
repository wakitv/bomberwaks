import {
  Cell,
  TICK_MS,
  blastCells,
  blastReach,
  breathOf,
  cellIndex,
  chainReaction,
  inBounds,
  type BlastWorld,
  type BombState,
  type Breath,
  type GridPos,
  type MatchState,
  type PlayerSlot,
} from '@bomberwaks/shared';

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
export function breathsIn({ players, motion, rules, tick }: MatchState, tileOf: (slot: PlayerSlot) => GridPos): ComingBreath[] {
  return ([0, 1] as const).flatMap((slot) => {
    const [, , facing, , , , , , busy] = motion[slot];
    if (players[slot].character !== 'dragon' || busy === 0) return [];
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
  private readonly cells: Cell[];

  /** Without `chains`, every bomb is expected to wait for its own fuse. */
  constructor({ map, blasts, rules }: Pick<MatchState, 'map' | 'blasts' | 'rules'>, bombs: readonly BombState[], chains = true, breaths: readonly ComingBreath[] = []) {
    this.cells = [...map.cells];
    this.blockedUntil = map.cells.map((cell) => (cell === Cell.Floor ? 0 : Infinity));
    this.world = {
      isWall: (col, row) => !inBounds(col, row) || this.cells[cellIndex(col, row)] === Cell.Wall,
      isCrate: (col, row) => inBounds(col, row) && this.cells[cellIndex(col, row)] === Cell.Crate,
    };
    for (const blast of blasts) {
      const heat: Heat = { from: blast.startedAt, to: blast.endsAt, ...(blast.isBreath && { spares: blast.owner }) };
      for (const { col, row } of blastCells(blast)) this.ignite(cellIndex(col, row), heat);
    }

    type Any = BombState | ComingBreath;
    const waiting = new Map<number, Any>(bombs.map((bomb) => [cellIndex(bomb.col, bomb.row), bomb]));
    let mouths = breaths;
    while (waiting.size > 0 || mouths.length > 0) {
      const all: Any[] = [...mouths, ...waiting.values()];
      const at = Math.min(...all.map(({ detonatesAt }) => detonatesAt));
      const due = all.filter(({ detonatesAt }) => detonatesAt <= at);
      mouths = mouths.filter((breath) => !due.includes(breath));
      const chain = chains
        ? chainReaction(due, (tile) => waiting.get(tile), this.world)
        : due.map((bomb) => ({ bomb, ...blastReach(bomb, this.world) }));
      const broken: number[] = [];
      for (const { bomb, arms, corners } of chain) {
        const heat: Heat = { from: at, to: at + ('dir' in bomb ? rules.breathMs : rules.blastMs) };
        if ('dir' in bomb) {
          heat.spares = bomb.owner;
        } else {
          const centre = cellIndex(bomb.col, bomb.row);
          waiting.delete(centre);
          this.blockedUntil[centre] = at;
        }
        for (const { col, row } of blastCells({ col: bomb.col, row: bomb.row, arms, corners })) {
          const tile = cellIndex(col, row);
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
