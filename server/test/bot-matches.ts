import {
  DEFAULT_RULES,
  Dir,
  GameSimulation,
  generateArena,
  seededRandom,
  type Arena,
  type CharacterId,
  type GameRules,
  type MatchResult,
  type MatchState,
  type PlayerSlot,
  type RandomSource,
  type Snapshot,
} from '@bomberwaks/shared';
import { Bot, type Press } from '../src/bot/Bot';
import { SKILLS, type Level } from '../src/bot/skills';

export const NOTHING: Press = { dir: Dir.None, alt: Dir.None, bomb: false, ability: false };
/** The same for everyone, so that only the bots differ. */
const TIGERS: CharacterId[] = ['tiger', 'tiger', 'tiger', 'tiger'];

export function simulate(arena: Arena, random: RandomSource, rules: Partial<GameRules> = {}, characters: readonly CharacterId[] = TIGERS): GameSimulation {
  return new GameSimulation({
    matchId: 'm',
    // Not marked as bots, because a match among bots alone would end at once.
    players: arena.map.spawns.map((_, i) => ({ playerId: 'abcd'[i]!, name: 'ABCD'[i]!, character: characters[i]!, isBot: false })),
    rules: { ...DEFAULT_RULES, ...rules },
    arena,
    random,
  });
}

/** Plays one tick with what everyone presses. */
export function press(sim: GameSimulation, view: MatchState, presses: readonly Press[]): Snapshot {
  presses.forEach((each, slot) => sim.enqueueInput(slot as PlayerSlot, { seq: view.tick + 1, ...each }));
  return sim.step();
}

/** A whole match, for as many as there are levels. Whoever has none just stands there. */
export function play(levels: readonly (Level | null)[], seed: number, characters: readonly CharacterId[] = TIGERS, rules: Partial<GameRules> = {}): MatchResult {
  const random = seededRandom(seed);
  const sim = simulate(generateArena(levels.length > 2 ? 'squad' : 'duel', random), random, rules, characters);
  const bots = levels.map((level, slot) => (level ? new Bot(slot as PlayerSlot, SKILLS[level], seededRandom(seed * 7 + slot)) : null));
  while (!sim.result) {
    const view = sim.state();
    press(sim, view, bots.map((bot) => bot?.act(view) ?? NOTHING));
  }
  return sim.result;
}

/** Several matches, half of them from each corner. Counts from the view of the first one. */
export function compare(a: Level, b: Level | null, matches: number): { won: number; lost: number; ownHits: number } {
  const total = { won: 0, lost: 0, ownHits: 0 };
  for (let seed = 1; seed <= matches; seed++) {
    const slot: PlayerSlot = seed % 2 === 0 ? 1 : 0;
    const { winner, players } = play(slot === 0 ? [a, b] : [b, a], seed);
    if (winner === slot) total.won++;
    else if (winner !== null) total.lost++;
    total.ownHits += players[slot].stats.selfHits;
  }
  return total;
}
