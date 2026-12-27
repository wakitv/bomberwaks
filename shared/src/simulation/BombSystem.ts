import { breathOf, type Breath } from '../abilities';
import { blastCells } from '../grid';
import { occupiedCell } from '../movement';
import type { GameRules } from '../rules';
import type { BlastState, BombState, GridPos } from '../types';
import type { CollisionSystem } from './CollisionSystem';
import { chainReaction } from './explosions';
import type { PlayerEntity } from './types';

export interface Detonation {
  /** One blast per bomb, in the order the chain reaction reached them. */
  blasts: BlastState[];
  /** Crates that are hit, by cell index, with the blast that reached each one first. */
  crates: Map<number, BlastState>;
}

/** Places bombs, runs their fuses, and works out explosions. */
export class BombSystem {
  private readonly bombs = new Map<number, BombState>();
  private readonly byCell = new Map<number, BombState>();
  private burning: BlastState[] = [];
  /** Fire that comes out of a dragon during this tick. */
  private breaths: (Breath & { id: number })[] = [];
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

  hasOneLeft({ stats }: PlayerEntity): boolean {
    return stats.alive && stats.activeBombs < stats.maxBombs;
  }

  canPlace(player: PlayerEntity, { col, row }: GridPos): boolean {
    return this.hasOneLeft(player) && !this.collision.isSolid(col, row) && !this.collision.hasBomb(col, row);
  }

  place(player: PlayerEntity, cell: GridPos, clock: number, fuseMs = this.rules.fuseMs): BombState {
    const { stats } = player;
    const special = stats.specialCharges > 0;
    if (special) stats.specialCharges--;
    const bomb: BombState = {
      id: this.nextId++,
      owner: player.slot,
      col: cell.col,
      row: cell.row,
      placedAt: clock,
      detonatesAt: clock + fuseMs,
      range: stats.range + (special ? this.rules.specialRangeBonus : 0),
      special,
      active: true,
    };
    stats.activeBombs++;
    stats.bombsPlaced++;
    player.statsChanged = true;
    this.putDown(bomb);
    return bomb;
  }

  /** A bomb lands somewhere else, and belongs to whoever has thrown it. */
  toss(bomb: BombState, { col, row }: GridPos, by: PlayerEntity, from: PlayerEntity, clock: number): BombState {
    this.pickUp(bomb, from);
    const { slot, stats } = by;
    stats.activeBombs++;
    by.statsChanged = true;
    const thrown: BombState = { ...bomb, col, row, owner: slot, detonatesAt: clock + this.rules.tossFuseMs, active: true };
    this.putDown(thrown);
    return thrown;
  }

  /** Takes a bomb out of the game. Its owner can place another one. */
  pickUp(bomb: BombState, owner: PlayerEntity): void {
    bomb.active = false;
    this.bombs.delete(bomb.id);
    this.byCell.delete(this.collision.indexOf(bomb.col, bomb.row));
    this.collision.removeBomb(bomb.col, bomb.row);
    owner.stats.activeBombs--;
    owner.statsChanged = true;
  }

  private putDown(bomb: BombState): void {
    this.bombs.set(bomb.id, bomb);
    this.byCell.set(this.collision.indexOf(bomb.col, bomb.row), bomb);
    this.collision.addBomb(bomb.col, bomb.row);
  }

  /** Fire comes out of a dragon, in the direction it looks. */
  breathe({ slot, body }: PlayerEntity): void {
    this.breaths.push({ id: this.nextId++, ...breathOf(slot, occupiedCell(body), body.facing, this.rules) });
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
    const { breaths } = this;
    const due: (BombState | (typeof breaths)[number])[] = [...breaths, ...this.activeBombs.filter((bomb) => clock >= bomb.detonatesAt)];
    if (due.length === 0) return null;
    this.breaths = [];

    const chain = chainReaction(due, (col, row) => this.byCell.get(this.collision.indexOf(col, row)), this.collision);
    const blasts = chain.map(
      ({ bomb: { id, owner, col, row, special, ...rest }, arms, corners }): BlastState => ({
        id,
        isBreath: 'dir' in rest,
        owner,
        col,
        row,
        arms,
        corners,
        special,
        startedAt: clock,
        endsAt: clock + ('dir' in rest ? this.rules.breathMs : this.rules.blastMs),
      }),
    );
    const crates = new Map<number, BlastState>();
    for (const blast of blasts) {
      for (const { col, row } of blastCells(blast)) {
        const index = this.collision.indexOf(col, row);
        if (this.collision.isCrate(col, row) && !crates.has(index)) crates.set(index, blast);
      }
    }

    for (const { bomb } of chain) if ('active' in bomb) this.pickUp(bomb, players[bomb.owner]!);
    for (const blast of blasts) this.collision.addBlast(blast);
    this.burning.push(...blasts);
    return { blasts, crates };
  }
}
