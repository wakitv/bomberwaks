import { describe, expect, it } from 'vitest';
import {
  Cell,
  DEFAULT_RULES,
  Dir,
  LAYOUTS,
  POSITION_SCALE,
  TICK_MS,
  blastCells,
  buildArena,
  cellIndex,
  generateArena,
  seededRandom,
  type Arena,
  type BombState,
  type GameSimulation,
  type GridPos,
  type MatchState,
} from '@bomberwaks/shared';
import { GRID_COLS, GRID_ROWS, arenaFrom } from '../../shared/test/helpers';
import { Bot, type Press } from '../src/bot/Bot';
import { Forecast } from '../src/bot/Forecast';
import { explore, isRefuge, routeTo, type Stop, type Walker } from '../src/bot/routes';
import { SKILLS } from '../src/bot/skills';
import { NOTHING, play, press, simulate } from './bot-matches';

/** An arena in the middle of a match, with bombs from both players all over the place. */
function busyArena(seed: number): GameSimulation {
  const random = seededRandom(seed);
  const sim = simulate(generateArena('duel', random), random, { startingLives: 1000, startingBombs: 6, startingRange: 3 });
  const held: [Press, Press] = [{ ...NOTHING }, { ...NOTHING }];
  for (let tick = 0; tick < 330; tick++) {
    for (const each of held) {
      if (random() < 0.12) each.dir = Math.floor(random() * 5) as Dir;
      each.bomb = random() < 0.06;
    }
    press(sim, sim.state(), held);
  }
  return sim;
}

const burningTiles = ({ blasts, map }: MatchState): number[] =>
  [...new Set(blasts.flatMap((blast) => blastCells(blast).map(({ col, row }) => cellIndex(col, row, map))))].sort((a, b) => a - b);

describe('the forecast of all fires', () => {
  it('is exactly what happens in the simulation', () => {
    let fires = 0;
    let chains = 0;
    for (let seed = 1; seed <= 15; seed++) {
      const sim = busyArena(seed);
      const view = sim.state();
      const forecast = new Forecast(view, view.bombs);
      // Nobody places another bomb. All that is left is waiting for the fuses.
      for (let tick = 0; tick < 110; tick++) {
        const { events = [] } = sim.step();
        for (const event of events) if (event.type === 'explosion' && event.blasts.length > 1) chains++;
        const expected: number[] = [];
        forecast.fires.forEach((spans, tile) => {
          if (spans?.some(({ from, to }) => from <= sim.clock && sim.clock < to)) expected.push(tile);
        });
        expect(expected).toEqual(burningTiles(sim.state()));
        fires += expected.length;
      }
      const { cells } = sim.state().map;
      cells.forEach((cell, tile) => {
        expect(forecast.world.isCrate(tile % GRID_COLS, Math.floor(tile / GRID_COLS))).toBe(cell === Cell.Crate);
      });
    }
    // Otherwise this would have tested nothing.
    expect(fires).toBeGreaterThan(1000);
    expect(chains).toBeGreaterThan(5);
  });
});

describe('the search for routes', () => {
  const pace = 1000 / DEFAULT_RULES.baseSpeed;
  const walker = ({ col, row }: GridPos): Walker => ({ slot: 0, x: col, y: row, pace, immuneUntil: 0, care: 0 });
  const bomb = (col: number, row: number, range: number): BombState => ({
    id: 1,
    owner: 1,
    col,
    row,
    placedAt: 0,
    detonatesAt: DEFAULT_RULES.fuseMs,
    range,
    special: false,
    active: true,
  });
  /** Row 10 is open, everything else is a wall except for the given tiles. */
  const corridor = (...open: GridPos[]): MatchState => {
    const arena = arenaFrom(Array.from({ length: GRID_ROWS }, (_, row) => (row === GRID_ROWS - 1 ? '' : '#'.repeat(GRID_COLS))));
    for (const { col, row } of open) arena.map.cells[cellIndex(col, row, arena.map)] = Cell.Floor;
    return simulate(arena, seededRandom(1)).state();
  };
  const stopAt = (stops: Stop[], col: number, row: number): Stop | undefined => stops.find(({ tile }) => tile === cellIndex(col, row, { cols: GRID_COLS }));

  it('waits for a fire to go out before it goes on', () => {
    const forecast = new Forecast(corridor(), [bomb(5, 10, 2)]);
    const stops = explore(forecast, walker({ col: 9, row: 10 }), 0);
    const goal = stopAt(stops, 0, 10)!;
    const fireIsOut = DEFAULT_RULES.fuseMs + DEFAULT_RULES.blastMs;
    // The fire covers columns 3 to 7, and the bomb is in the way before that.
    expect(goal.at).toBeGreaterThanOrEqual(fireIsOut + 7 * pace);
    expect(goal.at).toBeLessThan(fireIsOut + 9 * pace);
    expect(isRefuge(goal)).toBe(true);
  });

  it('knows how long it takes on ice, through water and through a tunnel', () => {
    const arena = arenaFrom([...Array.from({ length: GRID_ROWS - 1 }, () => '#'.repeat(GRID_COLS)), '..==.~~~.===.'], { tunnels: { rows: [GRID_ROWS - 1] } });
    const sim = simulate(arena, seededRandom(1));
    const stops = explore(new Forecast(sim.state(), []), walker({ col: 0, row: 10 }), 0);
    // To the right it is shorter up to the middle, and to the left, through the tunnel, for the rest.
    for (const [dir, last] of [[Dir.Right, 5], [Dir.Left, 7]] as const) {
      const walk = simulate(arena, seededRandom(1));
      const arrived = (): boolean => {
        const [x] = walk.state().motion[0];
        return dir === Dir.Right ? x >= last * POSITION_SCALE : x > 0 && x <= last * POSITION_SCALE;
      };
      while (!arrived()) press(walk, walk.state(), [{ ...NOTHING, dir }, NOTHING]);
      expect(Math.abs(walk.clock - stopAt(stops, last, 10)!.at)).toBeLessThan(4 * TICK_MS);
    }
  });

  it('knows when there is no way out', () => {
    const locked = explore(new Forecast(corridor(), [bomb(3, 10, 3)]), walker({ col: 1, row: 10 }), 0);
    expect(locked.some(isRefuge)).toBe(false);
    const view = corridor({ col: 0, row: 9 });
    const saved = explore(new Forecast(view, [bomb(3, 10, 3)]), walker({ col: 1, row: 10 }), 0).filter(isRefuge);
    const niche = cellIndex(0, 9, { cols: GRID_COLS });
    expect(saved[0]!.tile).toBe(niche);
    // Everywhere else is safe again after the fire, but only for someone who hid from it.
    for (const stop of saved) expect(routeTo(stop).map(({ tile }) => tile)).toContain(niche);
  });

  it('never leads through fire', () => {
    let checked = 0;
    for (let seed = 1; seed <= 15; seed++) {
      const sim = busyArena(seed);
      const view = sim.state();
      const forecast = new Forecast(view, view.bombs);
      const random = seededRandom(seed);
      const free = view.map.cells.flatMap((cell, tile) => (cell === Cell.Floor && !forecast.blockedUntil[tile] ? [tile] : []));
      for (let i = 0; i < 12; i++) {
        const from = free[Math.floor(random() * free.length)]!;
        const someone = walker({ col: from % GRID_COLS, row: Math.floor(from / GRID_COLS) });
        for (const stop of explore(forecast, someone, sim.clock)) {
          const route = routeTo(stop);
          route.forEach(({ tile, at, safe }, step) => {
            const next = route[step + 1];
            // On a tile from half way there until half way to the next.
            const half = (pace * forecast.paths.toll[tile]!) / 2;
            const [enters, leaves] = [at - half, next ? next.leaveAt + half : at];
            if (step > 0) {
              const burns = forecast.fires[tile]?.some(({ from: start, to }) => start < leaves - 1e-6 && to > enters + 1e-6) ?? false;
              expect(burns).toBe(false);
              expect(enters).toBeGreaterThanOrEqual(forecast.blockedUntil[tile]! - 1e-6);
              checked++;
            }
            expect(leaves).toBeLessThanOrEqual(safe.to + 1e-6);
          });
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});

describe('the bot', () => {
  it('gets out of a trap through a tunnel', () => {
    const walls = Array.from({ length: GRID_ROWS - 1 }, () => '#'.repeat(GRID_COLS));
    const livesLeft = (rows: number[]): number => {
      const arena = arenaFrom(walls, { spawns: [{ col: 0, row: 10 }, { col: 2, row: 10 }], tunnels: { rows } });
      const sim = simulate(arena, seededRandom(1), { firstAbilityMs: 60_000, startingRange: 3 });
      const bot = new Bot(0, SKILLS.hard, seededRandom(3));
      while (sim.clock < 4500) {
        const view = sim.state();
        // It only gets to play once the bomb is there.
        press(sim, view, [view.tick < 5 ? NOTHING : bot.act(view), { ...NOTHING, bomb: view.tick === 0 }]);
      }
      return sim.state().stats[0].lives;
    };
    expect([livesLeft([]), livesLeft([GRID_ROWS - 1])]).toEqual([2, 3]);
  });

  it('plays the same match again with the same luck', () => {
    expect(play(['hard', 'normal'], 4)).toEqual(play(['hard', 'normal'], 4));
  });

  it('does not know what is hidden in a crate', () => {
    // The same arena twice. Only the hidden power-ups differ.
    const arenas = [1, 2].map(() => buildArena(LAYOUTS[1]!, seededRandom(8)));
    const [first, second] = arenas as [Arena, Arena];
    const crates = [...first.map.cells.keys()].filter((tile) => first.map.cells[tile] === Cell.Crate);
    first.drops = new Map(crates.map((tile) => [tile, 'speed']));
    second.drops = new Map();
    const matches = [first, second].map((arena) => ({ sim: simulate(arena, seededRandom(1)), bot: new Bot(0, SKILLS.hard, seededRandom(5)) }));
    let bombs = 0;
    for (;;) {
      const [one, two] = matches.map(({ sim, bot }) => {
        const view = sim.state();
        const pressed = bot.act(view);
        return { pressed, events: press(sim, view, [pressed, NOTHING]).events ?? [] };
      });
      expect(two!.pressed).toEqual(one!.pressed);
      if (one!.pressed.bomb) bombs++;
      if (one!.events.some(({ type }) => type === 'power-up-spawned')) break;
    }
    expect(bombs).toBeGreaterThan(0);
  });
});
