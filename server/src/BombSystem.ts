import {
  ARM_DIRS,
  CORNER_DELTAS,
  DIR_DELTA,
  blastCells,
  cellIndex,
  type BlastArms,
  type BlastCorners,
  type BlastState,
  type BombState,
  type GameRules,
  type GridPos,
} from '@bomberwaks/shared';
import type { CollisionSystem } from './CollisionSystem';
import type { BombPlacer, PlayerEntity } from './types';

export interface Detonation {
  /** One blast per bomb, in the order the chain reaction reached them. */
  blasts: BlastState[];
  /** Crates destroyed, by cell index, with the blast that reached each one first. */
  crates: Map<number, BlastState>;
}

/** Places bombs, runs their fuses, and works out explosions. */
export class BombSystem implements BombPlacer {
  private readonly bombs = new Map<number, BombState>();
  private readonly byCell = new Map<number, BombState>();
  private burning: BlastState[] = [];
  private nextId = 1;

  constructor(
    private readonly rules: GameRules,
    private readonly collision: CollisionSystem,
  ) {}

  get activeBombs(): BombState[] {
    return [...this.bombs.values()];
  }

  get activeBlasts(): BlastState[] {
    return [...this.burning];
  }

  canPlace(player: PlayerEntity, cell: GridPos): boolean {
    return (
      player.stats.alive &&
      player.stats.activeBombs < player.stats.maxBombs &&
      !this.collision.isSolid(cell.col, cell.row) &&
      !this.collision.hasBomb(cell.col, cell.row)
    );
  }

  place(player: PlayerEntity, cell: GridPos, clock: number): BombState {
    const { stats } = player;
    const special = stats.specialCharges > 0;
    if (special) stats.specialCharges--;
    const bomb: BombState = {
      id: this.nextId++,
      owner: player.slot,
      col: cell.col,
      row: cell.row,
      placedAt: clock,
      detonatesAt: clock + this.rules.fuseMs,
      range: stats.range + (special ? this.rules.specialRangeBonus : 0),
      special,
      active: true,
    };
    stats.activeBombs++;
    stats.bombsPlaced++;
    player.statsChanged = true;
    this.bombs.set(bomb.id, bomb);
    this.byCell.set(cellIndex(bomb.col, bomb.row), bomb);
    this.collision.addBomb(bomb.col, bomb.row);
    return bomb;
  }

  /** Puts out blasts that have burned down. */
  expireBlasts(clock: number): void {
    const [done, left] = [[] as BlastState[], [] as BlastState[]];
    for (const blast of this.burning) (clock >= blast.endsAt ? done : left).push(blast);
    for (const blast of done) this.collision.removeBlast(blast);
    this.burning = left;
  }

  /** Sets off every bomb whose fuse has run out, plus any bombs those reach. */
  detonateDue(clock: number, players: readonly PlayerEntity[]): Detonation | null {
    const queue = [...this.bombs.values()].filter((bomb) => clock >= bomb.detonatesAt);
    if (queue.length === 0) return null;

    const blasts: BlastState[] = [];
    const crates = new Map<number, BlastState>();
    const triggered = new Set(queue.map((bomb) => bomb.id));

    // Every blast is traced against the arena as it was before this tick's
    // explosions. Two bombs that reach the same crate therefore both stop at it,
    // whichever is handled first, and each bomb goes off exactly once.
    for (let bomb = queue.shift(); bomb; bomb = queue.shift()) {
      const blast = this.trace(bomb, clock);
      blasts.push(blast);
      for (const { col, row } of blastCells(blast)) {
        const index = cellIndex(col, row);
        if (this.collision.isCrate(col, row) && !crates.has(index)) crates.set(index, blast);
        const other = this.byCell.get(index);
        if (other && !triggered.has(other.id)) {
          triggered.add(other.id);
          queue.push(other);
        }
      }
    }

    for (const id of triggered) {
      const bomb = this.bombs.get(id)!;
      bomb.active = false;
      this.bombs.delete(id);
      this.byCell.delete(cellIndex(bomb.col, bomb.row));
      this.collision.removeBomb(bomb.col, bomb.row);
      const owner = players[bomb.owner]!;
      owner.stats.activeBombs--;
      owner.statsChanged = true;
    }
    for (const index of crates.keys()) this.collision.removeCrate(index);
    for (const blast of blasts) this.collision.addBlast(blast);
    this.burning.push(...blasts);
    return { blasts, crates };
  }

  private trace(bomb: BombState, clock: number): BlastState {
    const arms = ARM_DIRS.map((dir) => {
      const { dx, dy } = DIR_DELTA[dir];
      for (let distance = 1; distance <= bomb.range; distance++) {
        const col = bomb.col + dx * distance;
        const row = bomb.row + dy * distance;
        if (this.collision.isWall(col, row)) return distance - 1;
        if (this.collision.isCrate(col, row) && !bomb.special) return distance;
      }
      return bomb.range;
    }) as BlastArms;
    const corners = CORNER_DELTAS.map(({ dx, dy }) =>
      bomb.special && !this.collision.isWall(bomb.col + dx, bomb.row + dy) ? 1 : 0,
    ) as BlastCorners;
    return {
      id: bomb.id,
      owner: bomb.owner,
      col: bomb.col,
      row: bomb.row,
      arms,
      corners,
      special: bomb.special,
      startedAt: clock,
      endsAt: clock + this.rules.blastMs,
    };
  }
}
