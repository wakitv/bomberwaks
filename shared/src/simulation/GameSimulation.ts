import { TICK_RATE } from '../constants';
import type { InputCommand } from '../movement';
import type { GameEvent, Snapshot } from '../protocol';
import type { GameRules } from '../rules';
import type { MapData, MatchEndReason, MatchPlayerInfo, MatchResult, MatchState, Pair, PlayerSlot, PlayerStats } from '../types';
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
  players: Pair<MatchPlayerInfo>;
  rules: GameRules;
  arena: Arena;
  random: RandomSource;
}

/**
 * One match. This is the only place where the game's state changes.
 *
 * It knows nothing about sockets or real time: each step() plays exactly one
 * tick, so a match can be paused, tested, or replayed from its inputs. The
 * server runs it for online matches, and the page runs it for solo matches.
 */
export class GameSimulation {
  readonly rules: GameRules;
  private readonly matchId: string;
  private readonly info: Pair<MatchPlayerInfo>;
  private readonly map: MapData;
  private readonly entities: Pair<PlayerEntity>;
  private readonly collision: CollisionSystem;
  private readonly bombs: BombSystem;
  private readonly players: PlayerSystem;
  private readonly powerUps: PowerUpSystem;

  private tick = 0;
  private events: GameEvent[] = [];
  /** Match-clock time at which the result is decided, once someone is out. */
  private decidedAt: number | null = null;
  private finalResult: MatchResult | null = null;

  constructor({ matchId, players, rules, arena, random }: SimulationOptions) {
    this.matchId = matchId;
    this.info = players;
    this.rules = rules;
    this.map = arena.map;
    this.collision = new CollisionSystem(arena.map.cells);
    this.bombs = new BombSystem(rules, this.collision);
    this.entities = [
      createPlayer(0, players[0].character, arena.map.spawns[0], rules),
      createPlayer(1, players[1].character, arena.map.spawns[1], rules),
    ];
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

  /** Ends the match early because someone left. `winner` is null for a draw. */
  endEarly(winner: PlayerSlot | null, reason: 'forfeit' | 'abandoned'): void {
    if (!this.finalResult) this.finish(winner, reason);
  }

  state(): MatchState {
    return {
      matchId: this.matchId,
      rules: this.rules,
      map: { ...this.map, cells: [...this.collision.cells] },
      tick: this.tick,
      players: this.info,
      motion: [this.players.motion(0), this.players.motion(1)],
      stats: [{ ...this.entities[0].stats }, { ...this.entities[1].stats }],
      bombs: this.bombs.activeBombs.map((bomb) => ({ ...bomb })),
      blasts: this.bombs.activeBlasts,
      powerUps: this.powerUps.activePowerUps,
    };
  }

  private explode(clock: number): void {
    const detonation = this.bombs.detonateDue(clock, this.entities);
    if (!detonation) return;
    const { blasts, crates } = detonation;
    for (const [index, blast] of crates) this.breakCrate(index, this.entities[blast.owner]);
    this.events.push({ type: 'explosion', blasts, crates: [...crates.keys()] });
    this.powerUps.burn(blasts, clock, this.events);
  }

  private breakCrate(index: number, by: PlayerEntity): void {
    this.collision.removeCrate(index);
    this.powerUps.crateDestroyed(index, this.map.cols);
    by.stats.crates++;
    by.stats.score += CRATE_SCORE;
    by.statsChanged = true;
  }

  private checkForEnd(clock: number): void {
    const [one, two] = this.entities;
    if (this.decidedAt === null) {
      if (!one.stats.alive || !two.stats.alive) {
        // Play stops here. Only fire that is already burning can still count, so
        // two players caught by the same explosion always draw.
        this.decidedAt = clock + this.rules.drawWindowMs;
        for (const player of this.entities) player.body.moving = false;
      } else if (clock >= this.rules.matchMs) {
        const lead = one.stats.lives - two.stats.lives;
        this.finish(lead === 0 ? null : lead > 0 ? 0 : 1, 'time');
      }
      return;
    }
    const bothOut = !one.stats.alive && !two.stats.alive;
    if (bothOut) this.finish(null, 'elimination');
    else if (clock >= this.decidedAt) this.finish(one.stats.alive ? 0 : 1, 'elimination');
  }

  private finish(winner: PlayerSlot | null, reason: MatchEndReason): void {
    if (winner !== null) {
      const champion = this.entities[winner];
      champion.stats.score += WIN_SCORE + LIFE_SCORE * champion.stats.lives;
      champion.statsChanged = true;
    }
    this.finalResult = {
      matchId: this.matchId,
      winner,
      reason,
      durationMs: this.clock,
      players: [
        { ...this.info[0], stats: { ...this.entities[0].stats } },
        { ...this.info[1], stats: { ...this.entities[1].stats } },
      ],
    };
  }

  private takeSnapshot(): Snapshot {
    const snapshot: Snapshot = {
      tick: this.tick,
      motion: [this.players.motion(0), this.players.motion(1)],
    };
    if (this.entities.some((player) => player.statsChanged)) {
      snapshot.stats = this.entities.map((player): PlayerStats | null =>
        player.statsChanged ? { ...player.stats } : null,
      ) as Pair<PlayerStats | null>;
      for (const player of this.entities) player.statsChanged = false;
    }
    if (this.events.length > 0) {
      snapshot.events = this.events;
      this.events = [];
    }
    return snapshot;
  }
}
