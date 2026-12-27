import { describe, expect, it } from 'vitest';
import {
  CHARACTERS,
  Cell,
  DEFAULT_RULES,
  Dir,
  TICK_MS,
  generateArena,
  seededRandom,
  type CharacterId,
  type GameEvent,
  type GameRules,
  type GridPos,
  type MatchState,
  type PlayerSlot,
} from '@bomberwaks/shared';
import { GRID_ROWS, arenaFrom } from '../../shared/test/helpers';
import { Bot } from '../src/bot/Bot';
import { SKILLS } from '../src/bot/skills';
import { bodyOf, tricksOf, type Trick } from '../src/bot/tricks';
import { NOTHING, press, simulate } from './bot-matches';

const FEW_TICKS = 3 * TICK_MS;
const tileOf = (view: MatchState, slot: PlayerSlot): [number, number] => {
  const { x, y } = bodyOf(view, slot);
  return [Math.round(x), Math.round(y)];
};

/** Compares what a bot expected from its ability with what really came of it. */
const OUTCOME: Record<CharacterId, (trick: Trick, view: MatchState, slot: PlayerSlot, events: GameEvent[], before: MatchState) => void> = {
  tiger: ({ me }, view, slot) => {
    expect(bodyOf(view, slot).busy).toBeGreaterThan(0);
    expect(me.pace).toBeLessThan(1000 / DEFAULT_RULES.baseSpeed);
  },
  lion: ({ bombs }, view) => expect(view.bombs.map(({ id }) => id)).toEqual(bombs.map(({ id }) => id)),
  alien: ({ me }, view, slot) => expect(tileOf(view, slot)).toEqual([me.x, me.y]),
  dragon: ({ breath }, _view, slot, events) => {
    const fires = events.flatMap((event) => (event.type === 'explosion' ? event.blasts : []));
    expect(fires).toContainEqual(expect.objectContaining({ isBreath: true, owner: slot, col: breath!.col, row: breath!.row }));
  },
  dog: (_trick, _view, slot, events) => expect(events).toContainEqual(expect.objectContaining({ type: 'power-up-collected', slot })),
  robot: ({ bombs }, view) => {
    for (const { id, detonatesAt } of bombs) expect(Math.abs(view.bombs.find((bomb) => bomb.id === id)!.detonatesAt - detonatesAt)).toBeLessThan(FEW_TICKS);
  },
  rhino: ({ me, broken }, view, slot, _events, before) => {
    // A bomb that appears or goes off during a charge can change where it ends.
    const ids = ({ bombs }: MatchState): string => bombs.map(({ id }) => id).join();
    if (ids(view) !== ids(before)) return;
    const { x, y } = bodyOf(view, slot);
    expect(Math.abs(x - me.x!) + Math.abs(y - me.y!)).toBeLessThan(0.01);
    for (const tile of broken) expect(view.map.cells[tile]).toBe(Cell.Floor);
  },
  cat: ({ me }, view, slot) => expect(Math.abs(view.stats[slot].protectedUntil - me.immuneUntil!)).toBeLessThan(FEW_TICKS),
  panda: (_trick, view, slot) => expect(bodyOf(view, slot === 0 ? 1 : 0).slowed).toBeGreaterThan(0),
  gorilla: ({ bombs }, view, slot) => {
    const { col, row, detonatesAt } = bombs.at(-1)!;
    const landed = view.bombs.find((bomb) => bomb.col === col && bomb.row === row);
    expect(landed).toMatchObject({ owner: slot });
    expect(Math.abs(landed!.detonatesAt - detonatesAt)).toBeLessThan(FEW_TICKS);
  },
};

describe('bots and their abilities', () => {
  // Ready much more often than in the game, so that a short match is enough.
  const abilities = Object.fromEntries(CHARACTERS.map((id) => [id, { ...DEFAULT_RULES.abilities[id], cooldownMs: 2500 }])) as GameRules['abilities'];

  it.each(CHARACTERS)('%s: uses it, and knows what comes of it', (character) => {
    let uses = 0;
    for (let seed = 1; seed <= 20 && uses < 6; seed++) {
      const random = seededRandom(seed);
      const sim = simulate(generateArena('duel', random), random, { firstAbilityMs: 0, startingLives: 9, startingBombs: 2, abilities }, [character, character]);
      const bots = ([0, 1] as const).map((slot) => new Bot(slot, SKILLS.hard, seededRandom(seed * 7 + slot)));
      let open: { trick: Trick; slot: PlayerSlot; before: MatchState }[] = [];
      while (!sim.result && sim.clock < 40_000) {
        const view = sim.state();
        const now = view.tick * TICK_MS;
        const [one, two] = bots.map((bot) => bot.act(view));
        // If both do something at the same moment, neither can know what comes of it.
        if (!one!.ability || !two!.ability) ([one!, two!] as const).forEach((pressed, i) => {
          const slot = i as PlayerSlot;
          if (!pressed.ability) return;
          const trick = tricksOf(view, slot, slot === 0 ? 1 : 0, view.bombs, now).find(({ dir }) => dir === Dir.None || dir === pressed.dir);
          open.push({ trick: trick!, slot, before: view });
        });
        const { events = [] } = press(sim, view, [one!, two!]);
        const after = sim.state();
        open = open.filter(({ trick, slot, before }) => {
          if (trick.delay > 0 && bodyOf(after, slot).busy > 0) return true;
          OUTCOME[character](trick, after, slot, events, before);
          uses++;
          return false;
        });
      }
    }
    expect(uses).toBeGreaterThanOrEqual(3);
  });

  /** A corridor along the bottom. The opponent places a bomb in it, and the bot has nowhere to go. */
  function lockedIn(character: CharacterId | null, [me, foe]: [GridPos, GridPos], crates: number[] = []): { lives: number; used: boolean } {
    const arena = arenaFrom(Array.from({ length: GRID_ROWS }, (_, row) => (row === GRID_ROWS - 1 ? '' : '#'.repeat(13))), { spawns: [me, foe] });
    for (const col of crates) arena.map.cells[10 * 13 + col] = Cell.Crate;
    const rules = { firstAbilityMs: character ? 0 : 60_000, startingRange: 3 };
    const sim = simulate(arena, seededRandom(1), rules, [character ?? 'cat', 'tiger']);
    const bot = new Bot(0, SKILLS.hard, seededRandom(3));
    let used = false;
    while (sim.clock < 4500) {
      const view = sim.state();
      const pressed = bot.act(view);
      const { events = [] } = press(sim, view, [{ ...pressed, bomb: false }, { ...NOTHING, bomb: view.tick === 0 }]);
      used ||= events.some((event) => event.type === 'ability-used' && event.slot === 0);
    }
    return { lives: sim.state().stats[0].lives, used };
  }

  const closed: [GridPos, GridPos] = [{ col: 0, row: 10 }, { col: 2, row: 10 }];

  it('are hurt in a trap without one', () => {
    expect(lockedIn(null, closed)).toEqual({ lives: 2, used: false });
  });

  it.each(['cat', 'lion', 'alien', 'gorilla'] as const)('%s: gets out of a trap with it', (character) => {
    expect(lockedIn(character, closed)).toEqual({ lives: 3, used: true });
  });

  it('rhino: breaks out of a trap through the crates', () => {
    expect(lockedIn('rhino', [{ col: 2, row: 10 }, { col: 0, row: 10 }], [3, 4])).toEqual({ lives: 3, used: true });
  });
});
