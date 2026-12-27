import { TICK_RATE } from '../constants';
import type { InputCommand } from '../movement';
import type { GameEvent, Snapshot } from '../protocol';
import type { GameRules } from '../rules';
import type { MapData, MatchEndReason, MatchPlayerInfo, MatchResult, MatchState, MotionWire, PerPlayer, PlayerSlot, PlayerStats, ResultLine } from '../types';
import { AbilitySystem } from './AbilitySystem';
import { BombSystem } from './BombSystem';
import { CollisionSystem } from './CollisionSystem';
import { PlayerSystem, createPlayer } from './PlayerSystem';
import { PowerUpSystem } from './PowerUpSystem';
import type { Arena, PlayerEntity, RandomSource } from './types';

const CRATE_SCORE = 10;
const WIN_SCORE = 500;
const LIFE_SCORE = 100;

export interface SimulationOptions {
  matchId: string;
  /** Everyone who plays, by slot. The arena needs a starting place for each of them. */
  players: readonly MatchPlayerInfo[];
  rules: GameRules;
  arena: Arena;
  random: RandomSource;
}

/**
 * One match. This is the only place where the game's state changes.
 *
 * It knows nothing about sockets or real time: each step() plays exactly one
 * tick, so a match can be paused, tested, or replayed from its inputs.
 *
 * Everyone plays for themselves, and whoever is left at the end has won.
 */
export class GameSimulation {
  readonly rules: GameRules;
  private readonly matchId: string;
  private readonly info: PerPlayer<MatchPlayerInfo>;
  private readonly map: MapData;
  private readonly entities: readonly PlayerEntity[];
  private readonly collision: CollisionSystem;
  private readonly bombs: BombSystem;
  private readonly players: PlayerSystem;
  private readonly powerUps: PowerUpSystem;

  private tick = 0;
  private events: GameEvent[] = [];
  /** Match-clock time at which the result is decided, once nobody is left to fight. */
  private decidedAt: number | null = null;
  private finalResult: MatchResult | null = null;

  constructor({ matchId, players, rules, arena, random }: SimulationOptions) {
    this.matchId = matchId;
    this.info = [...players] as PerPlayer<MatchPlayerInfo>;
    this.rules = rules;
    this.map = arena.map;
    this.collision = new CollisionSystem(arena.map);
    this.bombs = new BombSystem(rules, this.collision);
    this.entities = players.map(({ character }, slot) => createPlayer(slot as PlayerSlot, character, arena.map.spawns[slot]!, rules));
    this.powerUps = new PowerUpSystem(rules, this.collision, new Map(arena.drops), arena.map.pads, random);
    const abilities = new AbilitySystem(this.entities, rules, this.collision, this.bombs, this.powerUps, (index, by) => this.breakCrate(index, by));
    this.players = new PlayerSystem(this.entities, rules, this.collision, this.bombs, abilities);
  }

  /** Milliseconds played. Stands still while the match is paused. */
  get clock(): number {
    return Math.round((this.tick * 1000) / TICK_RATE);
  }

  get result(): MatchResult | null {
    return this.finalResult;
  }

  enqueueInput(slot: PlayerSlot, command: InputCommand): void {
    if (this.finalResult || this.decidedAt !== null) return;
    this.players.enqueue(slot, command);
  }

  /** Call when a player's connection drops, so their old inputs are not played later. */
  dropInputs(slot: PlayerSlot): void {
    this.players.clearQueue(slot);
  }

  /** Plays one tick and returns what changed. */
  step(): Snapshot {
    if (this.finalResult) return this.takeSnapshot();
    this.tick++;
    const { clock, events } = this;

    this.bombs.expireBlasts(clock);
    if (this.decidedAt === null) {
      this.players.move(clock, events);
      this.powerUps.collect(this.entities, clock, events);
      this.explode(clock);
      this.powerUps.spawn(this.entities, clock, events);
    }
    this.players.burn(clock, events);
    this.checkForEnd(clock);
    return this.takeSnapshot();
  }

  /** Whether a player still takes part. */
  isIn(slot: PlayerSlot): boolean {
    return !this.finalResult && this.entities[slot]!.stats.alive;
  }

  /**
   * Takes players out who are gone for good. The others play on, unless only one
   * is left, who then wins, or draws with those who left if `isDraw` is set.
   */
  withdraw(slots: readonly PlayerSlot[], isDraw = false): void {
    if (this.finalResult) return;
    // It is decided already, whoever leaves now.
    const wasDecided = this.decidedAt !== null;
    const gone = slots.map((slot) => this.entities[slot]!);
    for (const player of gone) {
      player.hasLeft = true;
      if (!player.stats.alive || wasDecided) continue;
      this.players.takeOut(player, this.clock);
      this.events.push({ type: 'player-left', slot: player.slot });
    }
    const { standing } = this;
    if (wasDecided && standing.length === 1) this.finish(standing, 'elimination');
    else if (standing.length === 0) this.abandon();
    else if (standing.length === 1) this.finish(isDraw ? [...standing, ...gone] : standing, 'forfeit');
    else this.stopIfOnlyBots();
  }

  /** Calls the match off. Nobody wins. */
  abandon(): void {
    if (!this.finalResult) this.finish(this.entities, 'abandoned');
  }

  state(): MatchState {
    return {
      matchId: this.matchId,
      rules: this.rules,
      map: { ...this.map, cells: [...this.collision.cells] },
      tick: this.tick,
      players: this.info,
      motion: this.motion,
      stats: this.entities.map(({ stats }) => ({ ...stats })) as PerPlayer<PlayerStats>,
      bombs: this.bombs.activeBombs.map((bomb) => ({ ...bomb })),
      blasts: this.bombs.activeBlasts,
      powerUps: this.powerUps.activePowerUps,
    };
  }

  private explode(clock: number): void {
    const detonation = this.bombs.detonateDue(clock, this.entities);
    if (!detonation) return;
    const { blasts, crates } = detonation;
    for (const [index, blast] of crates) this.breakCrate(index, this.entities[blast.owner]!);
    this.events.push({ type: 'explosion', blasts, crates: [...crates.keys()] });
    this.powerUps.burn(blasts, clock, this.events);
  }

  private breakCrate(index: number, by: PlayerEntity): void {
    this.collision.removeCrate(index);
    this.powerUps.crateDestroyed(index, this.map);
    by.stats.crates++;
    by.stats.score += CRATE_SCORE;
    by.statsChanged = true;
  }

  /** Everyone who has a life left. */
  private get standing(): PlayerEntity[] {
    return this.entities.filter(({ stats }) => stats.alive);
  }

  private get motion(): PerPlayer<MotionWire> {
    return this.entities.map((player) => this.players.motion(player)) as PerPlayer<MotionWire>;
  }

  private checkForEnd(clock: number): void {
    const { entities, standing } = this;
    if (this.decidedAt === null) {
      if (standing.length <= 1) {
        // Play stops here. Only fire that is already burning can still count, so
        // the last players draw if the same explosion has caught them.
        this.decidedAt = clock + this.rules.drawWindowMs;
        for (const player of entities) player.body.moving = false;
      } else if (this.stopIfOnlyBots()) {
        return;
      } else if (clock >= this.rules.matchMs) {
        const most = Math.max(...standing.map(({ stats }) => stats.lives));
        this.finish(standing.filter(({ stats }) => stats.lives === most), 'time');
      }
      return;
    }
    const since = this.decidedAt - this.rules.drawWindowMs;
    if (standing.length === 0) this.finish(entities.filter(({ outAt }) => outAt! >= since), 'elimination');
    else if (clock >= this.decidedAt) this.finish(standing, 'elimination');
  }

  /** Nobody wants to wait until the bots are done with each other, so the best one of them wins. */
  private stopIfOnlyBots(): boolean {
    const { info, standing } = this;
    if (standing.some(({ slot }) => !info[slot].isBot) || info.every(({ isBot }) => isBot)) return false;
    const [best] = standing.sort((a, b) => b.stats.lives - a.stats.lives || b.stats.score - a.stats.score);
    this.finish([best!], 'only-bots');
    return true;
  }

  /** Whoever is `first` wins alone, or shares the first place with others. */
  private finish(first: readonly PlayerEntity[], reason: MatchEndReason): void {
    const winner = first.length === 1 ? first[0]! : null;
    if (winner) {
      winner.stats.score += WIN_SCORE + LIFE_SCORE * winner.stats.lives;
      winner.statsChanged = true;
    }
    /** The later someone is out, the better. With the same number of lives, those who are still in share a place. */
    const merit = (player: PlayerEntity): number => (first.includes(player) ? Infinity : player.outAt ?? this.clock + player.stats.lives);
    this.finalResult = {
      matchId: this.matchId,
      winner: winner?.slot ?? null,
      reason,
      durationMs: this.clock,
      players: this.entities.map(
        (player): ResultLine => ({
          ...this.info[player.slot],
          stats: { ...player.stats },
          place: 1 + this.entities.filter((other) => merit(other) > merit(player)).length,
          hasLeft: player.hasLeft,
        }),
      ) as PerPlayer<ResultLine>,
    };
  }

  private takeSnapshot(): Snapshot {
    const { entities } = this;
    const snapshot: Snapshot = { tick: this.tick, motion: this.motion };
    if (entities.some((player) => player.statsChanged)) {
      snapshot.stats = entities.map((player) => (player.statsChanged ? { ...player.stats } : null)) as PerPlayer<PlayerStats | null>;
      for (const player of entities) player.statsChanged = false;
    }
    if (this.events.length > 0) {
      snapshot.events = this.events;
      this.events = [];
    }
    return snapshot;
  }
}
