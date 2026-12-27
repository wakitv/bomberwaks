import { beginAbility, bombsInReach, bombsToSetOff, opponentsInReach, planToss, type AbilityScene } from '../abilities';
import { ticksIn } from '../constants';
import { occupiedCell } from '../movement';
import type { GameEvent } from '../protocol';
import type { GameRules } from '../rules';
import type { BombState } from '../types';
import type { BombSystem } from './BombSystem';
import type { CollisionSystem } from './CollisionSystem';
import type { PowerUpSystem } from './PowerUpSystem';
import type { PlayerEntity } from './types';

/** What the abilities do to the arena, the bombs and the opponents. The players' own movement is in abilities.ts. */
export class AbilitySystem {
  constructor(
    private readonly players: readonly PlayerEntity[],
    private readonly rules: GameRules,
    private readonly collision: CollisionSystem,
    private readonly bombs: BombSystem,
    private readonly powerUps: PowerUpSystem,
    private readonly breakCrate: (index: number, by: PlayerEntity) => void,
  ) {}

  /** Returns false if the ability would do nothing right now. */
  begin(player: PlayerEntity, clock: number, events: GameEvent[]): boolean {
    const { rules, bombs, players } = this;
    const { slot, character, body, stats } = player;
    const opponents = players.filter((other) => other !== player && other.stats.alive).map((other) => other.body);
    const scene: AbilityScene<BombState> = {
      slot,
      character,
      body,
      rules,
      clock,
      world: this.collision,
      bombs: bombs.activeBombs,
      hasBombLeft: bombs.hasOneLeft(player),
      opponents,
    };
    const from = occupiedCell(body);
    if (!beginAbility(scene)) return false;
    events.push({ type: 'ability-used', slot });

    const { activeMs, reach } = rules.abilities[character];
    switch (character) {
      case 'lion': {
        const near = bombsInReach(scene.bombs, from, reach);
        for (const bomb of near) bombs.pickUp(bomb, players[bomb.owner]!);
        events.push({ type: 'bombs-blown-out', ids: near.map(({ id }) => id) });
        break;
      }
      case 'robot': {
        const own = bombsToSetOff(scene);
        const detonatesAt = clock + activeMs;
        for (const bomb of own) bomb.detonatesAt = detonatesAt;
        events.push({ type: 'bombs-set-off', ids: own.map(({ id }) => id), detonatesAt });
        break;
      }
      case 'gorilla': {
        const { target, bomb } = planToss(scene)!;
        const thrown = bomb ? bombs.toss(bomb, target, player, players[bomb.owner]!, clock) : bombs.place(player, target, clock, rules.tossFuseMs);
        events.push({ type: 'bomb-thrown', bomb: { ...thrown }, from: bomb ? { col: bomb.col, row: bomb.row } : from });
        break;
      }
      case 'cat':
      case 'rhino':
        stats.protectedUntil = Math.max(stats.protectedUntil, clock + activeMs);
        player.statsChanged = true;
        break;
      case 'panda':
        for (const opponent of opponentsInReach(opponents, body, reach)) opponent.slowed = ticksIn(activeMs);
        break;
    }
    return true;
  }

  /** The dragon has taken a deep breath, or the dog has dug deep enough. */
  end(player: PlayerEntity, events: GameEvent[]): void {
    if (player.character === 'dragon') this.bombs.breathe(player);
    if (player.character === 'dog') this.powerUps.digUp(occupiedCell(player.body), events);
  }

  /** Breaks a crate that a rhino runs into. */
  smash(player: PlayerEntity, col: number, row: number, events: GameEvent[]): boolean {
    if (!this.collision.isCrate(col, row)) return false;
    const index = this.collision.indexOf(col, row);
    this.breakCrate(index, player);
    events.push({ type: 'crate-smashed', slot: player.slot, index });
    return true;
  }
}
