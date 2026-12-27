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
import { SKILLS, type Level, type Skill } from '../src/bot/skills';

export const NOTHING: Press = { dir: Dir.None, alt: Dir.None, bomb: false, ability: false };
/**
 * Someone who plays now and then: slower than a good player, and with more mistakes. Only
 * a rough stand-in for people, but it shows whether the bots became easier or harder.
 */
export const CASUAL: Skill = { ...SKILLS.normal, thinkMs: 450, reactionMs: 800, restMs: 1500, seesChains: false, aggression: 0.65, setsTraps: false, error: 0.6, careless: 0.05, wit: 0.2 };

/** The same for everyone, so that only the bots differ. */
const TIGERS: CharacterId[] = ['tiger', 'tiger', 'tiger', 'tiger'];

export function simulate(arena: Arena, random: RandomSource, rules: Partial<GameRules> = {}, characters: readonly CharacterId[] = TIGERS, isBot: (slot: number) => boolean = () => false): GameSimulation {
  return new GameSimulation({
    matchId: 'm',
    players: arena.map.spawns.map((_, i) => ({ playerId: 'abcd'[i]!, name: 'ABCD'[i]!, character: characters[i]!, isBot: isBot(i) })),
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

/** A whole match, for as many as there are players. Whoever has no skill just stands there. */
export function play(levels: readonly (Level | Skill | null)[], seed: number, characters: readonly CharacterId[] = TIGERS, rules: Partial<GameRules> = {}): MatchResult {
  const random = seededRandom(seed);
  // As in the game, only the easy ones are bots, and everyone else counts as a person. A match among bots alone would end at once.
  const hasPeople = levels.some((level) => level !== 'easy');
  const sim = simulate(generateArena(levels.length > 2 ? 'squad' : 'duel', random), random, rules, characters, (slot) => hasPeople && levels[slot] === 'easy');
  const bots = levels.map((level, slot) => (level ? new Bot(slot as PlayerSlot, typeof level === 'string' ? SKILLS[level] : level, seededRandom(seed * 7 + slot)) : null));
  while (!sim.result) {
    const view = sim.state();
    press(sim, view, bots.map((bot) => bot?.act(view) ?? NOTHING));
  }
  return sim.result;
}

/** Several matches, half of them from each corner. Counts from the view of the first one. */
export function compare(a: Level | Skill, b: Level | null, matches: number): { won: number; lost: number; ownHits: number } {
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
