import { blastCells, tileOfIndex } from '../grid';
import { occupiedCell } from '../movement';
import type { GameEvent } from '../protocol';
import type { GameRules } from '../rules';
import type { BlastState, GridPos, GridSize, PowerUpKind, PowerUpState } from '../types';
import type { CollisionSystem } from './CollisionSystem';
import { pickWeighted } from './random';
import type { PlayerEntity, RandomSource } from './types';

const PICKUP_SCORE = 25;

/** The centre pad favours the rarer power-ups, so it is worth fighting over. */
const PAD_WEIGHTS: readonly (readonly [PowerUpKind, number])[] = [
  ['shield', 3],
  ['special', 3],
  ['fire', 2],
  ['bomb', 2],
  ['speed', 1],
];

/** What a dog digs up. Rather something that lasts. */
const DIG_WEIGHTS: readonly (readonly [PowerUpKind, number])[] = [
  ['bomb', 3],
  ['fire', 3],
  ['speed', 2],
  ['special', 2],
  ['shield', 1],
];

interface Pad extends GridPos {
  refillAt: number;
  powerUpId: number | null;
}

/** Drops, pads, collection, and what each power-up does. */
export class PowerUpSystem {
  private readonly active = new Map<number, PowerUpState>();
  /** Drops waiting for the fire on their tile to go out. */
  private pending: { col: number; row: number; kind: PowerUpKind }[] = [];
  private readonly pads: Pad[];
  private nextId = 1;

  constructor(
    private readonly rules: GameRules,
    private readonly collision: CollisionSystem,
    private readonly drops: Map<number, PowerUpKind>,
    pads: readonly GridPos[],
    private readonly random: RandomSource,
  ) {
    this.pads = pads.map((pad) => ({ ...pad, refillAt: rules.padFirstSpawnMs, powerUpId: null }));
  }

  get activePowerUps(): PowerUpState[] {
    return [...this.active.values()];
  }

  /** Queues whatever was hidden in a crate that just broke. */
  crateDestroyed(index: number, size: Pick<GridSize, 'cols'>): void {
    const kind = this.drops.get(index);
    if (!kind) return;
    this.drops.delete(index);
    this.pending.push({ ...tileOfIndex(index, size), kind });
  }

  digUp(cell: GridPos, events: GameEvent[]): void {
    this.add(cell, pickWeighted(DIG_WEIGHTS, this.random), false, events);
  }

  /** Destroys power-ups lying in the path of a new blast. */
  burn(blasts: readonly BlastState[], clock: number, events: GameEvent[]): void {
    if (this.active.size === 0) return;
    const hit = new Set(blasts.flatMap(blastCells).map(({ col, row }) => this.collision.indexOf(col, row)));
    for (const powerUp of this.activePowerUps) {
      if (!hit.has(this.collision.indexOf(powerUp.col, powerUp.row))) continue;
      this.remove(powerUp, clock);
      events.push({ type: 'power-up-burned', id: powerUp.id });
    }
  }

  collect(players: readonly PlayerEntity[], clock: number, events: GameEvent[]): void {
    for (const powerUp of this.activePowerUps) {
      const reaching = players.filter((player) => {
        const cell = occupiedCell(player.body);
        return player.stats.alive && cell.col === powerUp.col && cell.row === powerUp.row;
      });
      if (reaching.length === 0) continue;
      const taker = reaching.length === 1 ? reaching[0]! : this.closest(reaching, powerUp);
      this.remove(powerUp, clock);
      this.apply(powerUp.kind, taker, clock);
      events.push({ type: 'power-up-collected', id: powerUp.id, kind: powerUp.kind, slot: taker.slot });
    }
  }

  /** Reveals drops once their tile stops burning, and refills the pads. */
  spawn(players: readonly PlayerEntity[], clock: number, events: GameEvent[]): void {
    this.pending = this.pending.filter((drop) => {
      if (this.collision.blastsAt(drop.col, drop.row).length > 0) return true;
      this.add(drop, drop.kind, false, events);
      return false;
    });
    for (const pad of this.pads) {
      if (pad.powerUpId !== null || clock < pad.refillAt || !this.isClear(pad, players)) continue;
      pad.powerUpId = this.add(pad, pickWeighted(PAD_WEIGHTS, this.random), true, events).id;
    }
  }

  private closest(players: PlayerEntity[], { col, row }: GridPos): PlayerEntity {
    const distance = ({ body }: PlayerEntity) => Math.abs(body.x - col) + Math.abs(body.y - row);
    const nearest = Math.min(...players.map(distance));
    const first = players.filter((player) => distance(player) === nearest);
    return first.length === 1 ? first[0]! : first[Math.floor(this.random() * first.length)]!;
  }

  private isClear({ col, row }: GridPos, players: readonly PlayerEntity[]): boolean {
    if (this.collision.hasBomb(col, row) || this.collision.blastsAt(col, row).length > 0) return false;
    return players.every((player) => {
      const cell = occupiedCell(player.body);
      return cell.col !== col || cell.row !== row;
    });
  }

  private add({ col, row }: GridPos, kind: PowerUpKind, fromPad: boolean, events: GameEvent[]): PowerUpState {
    const powerUp: PowerUpState = { id: this.nextId++, kind, col, row };
    this.active.set(powerUp.id, powerUp);
    events.push({ type: 'power-up-spawned', powerUp, fromPad });
    return powerUp;
  }

  private remove(powerUp: PowerUpState, clock: number): void {
    this.active.delete(powerUp.id);
    const pad = this.pads.find(({ powerUpId }) => powerUpId === powerUp.id);
    if (!pad) return;
    pad.powerUpId = null;
    pad.refillAt = clock + this.rules.padRespawnMs;
  }

  private apply(kind: PowerUpKind, player: PlayerEntity, clock: number): void {
    const { stats } = player;
    const { rules } = this;
    switch (kind) {
      case 'bomb':
        stats.maxBombs = Math.min(rules.maxBombs, stats.maxBombs + 1);
        break;
      case 'fire':
        stats.range = Math.min(rules.maxRange, stats.range + 1);
        break;
      case 'speed':
        stats.speedLevel = Math.min(rules.maxSpeedLevel, stats.speedLevel + 1);
        break;
      case 'shield':
        stats.shieldUntil = clock + rules.shieldMs;
        break;
      case 'special':
        stats.specialCharges = Math.min(rules.maxSpecialCharges, stats.specialCharges + 1);
        break;
    }
    stats.pickups++;
    stats.score += PICKUP_SCORE;
    player.statsChanged = true;
  }
}
