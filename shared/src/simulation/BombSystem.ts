import { blastCells, cellIndex } from '../grid';
import type { GameRules } from '../rules';
import type { BlastState, BombState, GridPos } from '../types';
import type { CollisionSystem } from './CollisionSystem';
import { chainReaction } from './explosions';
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
    const due = this.activeBombs.filter((bomb) => clock >= bomb.detonatesAt);
    if (due.length === 0) return null;

    const chain = chainReaction(due, (index) => this.byCell.get(index), this.collision);
    const blasts = chain.map(
      ({ bomb: { id, owner, col, row, special }, arms, corners }): BlastState => ({
        id,
        owner,
        col,
        row,
        arms,
        corners,
        special,
        startedAt: clock,
        endsAt: clock + this.rules.blastMs,
      }),
    );
    const crates = new Map<number, BlastState>();
    for (const blast of blasts) {
      for (const { col, row } of blastCells(blast)) {
        const index = cellIndex(col, row);
        if (this.collision.isCrate(col, row) && !crates.has(index)) crates.set(index, blast);
      }
    }

    for (const { bomb } of chain) {
      bomb.active = false;
      this.bombs.delete(bomb.id);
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
}
