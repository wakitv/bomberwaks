import type { CharacterId } from '../characters';
import { POSITION_SCALE, ticksIn } from '../constants';
import { createBody, occupiedCell, stepBody, type InputCommand } from '../movement';
import type { GameEvent } from '../protocol';
import type { GameRules } from '../rules';
import { Dir, type GridPos, type MotionWire, type PlayerSlot } from '../types';
import type { AbilitySystem } from './AbilitySystem';
import type { BombSystem } from './BombSystem';
import type { CollisionSystem } from './CollisionSystem';
import type { PlayerEntity } from './types';

/** Inputs kept for a player whose connection delivers them in bursts: half a second. */
const MAX_QUEUE = 15;
/** Ticks of movement a player may catch up on after a network hiccup. */
const MAX_CREDIT = 10;
/** A longer queue than this is worked off at double speed. */
const CATCH_UP_QUEUE = 4;
/** How often to check whether the queue is longer than it needs to be. */
const QUEUE_WINDOW_TICKS = 45;

const HIT_SCORE = 200;

export function createPlayer(slot: PlayerSlot, character: CharacterId, spawn: GridPos, rules: GameRules): PlayerEntity {
  return {
    slot,
    character,
    body: createBody(spawn, slot % 2 === 0 ? Dir.Right : Dir.Left, rules),
    stats: {
      alive: true,
      lives: rules.startingLives,
      maxBombs: rules.startingBombs,
      activeBombs: 0,
      range: rules.startingRange,
      speedLevel: 0,
      specialCharges: 0,
      shieldUntil: 0,
      protectedUntil: 0,
      score: 0,
      hits: 0,
      selfHits: 0,
      crates: 0,
      pickups: 0,
      bombsPlaced: 0,
    },
    statsChanged: false,
    queue: [],
    lastQueuedSeq: 0,
    lastAppliedSeq: 0,
    credit: 1,
    queueLow: Infinity,
    queueWindow: 0,
    exposure: 0,
    outAt: null,
    hasLeft: false,
  };
}

/** Applies player input and decides who gets hurt. */
export class PlayerSystem {
  constructor(
    readonly players: readonly PlayerEntity[],
    private readonly rules: GameRules,
    private readonly collision: CollisionSystem,
    private readonly bombs: BombSystem,
    private readonly abilities: AbilitySystem,
  ) {}

  /** Accepts an input for later. Old and repeated sequence numbers are ignored. */
  enqueue(slot: PlayerSlot, command: InputCommand): void {
    const player = this.players[slot]!;
    if (command.seq <= player.lastQueuedSeq) return;
    player.lastQueuedSeq = command.seq;
    player.queue.push(command);
    if (player.queue.length > MAX_QUEUE) {
      // Too far behind to catch up fairly. The skipped input is reported as
      // handled, and the client corrects its position.
      player.lastAppliedSeq = player.queue.shift()!.seq;
    }
  }

  /** Forgets inputs from a connection that is gone. */
  clearQueue(slot: PlayerSlot): void {
    const player = this.players[slot]!;
    player.queue.length = 0;
    player.lastQueuedSeq = player.lastAppliedSeq;
    player.body.moving = false;
  }

  move(clock: number, events: GameEvent[]): void {
    for (const player of this.players) {
      const budget = this.inputsToApply(player);
      if (budget === 0) player.body.moving = false;
      for (let i = 0; i < budget; i++) this.apply(player, player.queue.shift()!, clock, events);
    }
  }

  /**
   * One input per tick is normal. When inputs pile up, two are applied until the
   * queue is short again. `credit` caps the total, so sending inputs faster than
   * real time never makes a player faster.
   */
  private inputsToApply(player: PlayerEntity): number {
    player.credit = Math.min(MAX_CREDIT, player.credit + 1);
    const waiting = player.queue.length;
    player.queueLow = Math.min(player.queueLow, waiting);
    let wanted = waiting > CATCH_UP_QUEUE ? 2 : 1;
    if (++player.queueWindow >= QUEUE_WINDOW_TICKS) {
      // The queue never ran low for a while, so it only adds delay. Trim it.
      if (player.queueLow > 1) wanted = 2;
      player.queueWindow = 0;
      player.queueLow = Infinity;
    }
    const count = Math.min(wanted, waiting, Math.floor(player.credit));
    player.credit -= count;
    return count;
  }

  private apply(player: PlayerEntity, command: InputCommand, clock: number, events: GameEvent[]): void {
    player.lastAppliedSeq = command.seq;
    if (!player.stats.alive) return;
    const { rules, collision, bombs, abilities } = this;
    stepBody(player.body, command, {
      character: player.character,
      speedLevel: player.stats.speedLevel,
      rules,
      world: collision,
      placeBomb: (cell) => {
        if (!bombs.canPlace(player, cell)) return false;
        events.push({ type: 'bomb-placed', bomb: { ...bombs.place(player, cell, clock) } });
        return true;
      },
      useAbility: () => abilities.begin(player, clock, events),
      endAbility: () => abilities.end(player, events),
      smash: (col, row) => abilities.smash(player, col, row, events),
    });
  }

  /** Hurts every unprotected player who has stood in a blast for long enough. */
  burn(clock: number, events: GameEvent[]): void {
    const graceTicks = Math.max(1, ticksIn(this.rules.hitGraceMs));
    for (const player of this.players) {
      const { stats } = player;
      if (!stats.alive) continue;
      const cell = occupiedCell(player.body);
      const blasts = this.collision.blastsAt(cell.col, cell.row).filter(({ isBreath, owner }) => !isBreath || owner !== player.slot);
      if (blasts.length === 0 || clock < stats.protectedUntil) {
        player.exposure = 0;
        continue;
      }
      if (++player.exposure < graceTicks) continue;
      player.exposure = 0;
      // If several fires meet here, the first one that somebody else has lit counts.
      const { owner } = blasts.find((blast) => blast.owner !== player.slot) ?? blasts[0]!;
      this.hurt(player, this.players[owner]!, clock, events);
    }
  }

  private hurt(player: PlayerEntity, by: PlayerEntity, clock: number, events: GameEvent[]): void {
    const { stats } = player;
    player.statsChanged = true;
    if (clock < stats.shieldUntil) {
      stats.shieldUntil = 0;
      stats.protectedUntil = clock + this.rules.shieldBreakProtectionMs;
      events.push({ type: 'shield-broken', slot: player.slot });
      return;
    }
    stats.lives--;
    stats.protectedUntil = clock + this.rules.hurtProtectionMs;
    if (by === player) {
      stats.selfHits++;
    } else {
      by.stats.hits++;
      by.stats.score += HIT_SCORE;
      by.statsChanged = true;
    }
    if (stats.lives > 0) {
      events.push({ type: 'player-hurt', slot: player.slot, by: by.slot });
      return;
    }
    this.takeOut(player, clock);
    events.push({ type: 'player-eliminated', slot: player.slot, by: by.slot });
  }

  /** From now on, this player only watches. */
  takeOut(player: PlayerEntity, clock: number): void {
    player.stats.alive = false;
    player.statsChanged = true;
    player.body.moving = false;
    player.outAt = clock;
  }

  motion({ body, lastAppliedSeq }: PlayerEntity): MotionWire {
    return [
      Math.round(body.x * POSITION_SCALE),
      Math.round(body.y * POSITION_SCALE),
      body.facing,
      body.moving ? 1 : 0,
      lastAppliedSeq,
      body.bombBuffer,
      body.abilityBuffer,
      body.cooldown,
      body.busy,
      body.slowed,
    ];
  }
}
