import { describe, expect, it } from 'vitest';
import { CHARACTERS, DEFAULT_RULES, Dir, POWER_UP_KINDS, TICK_RATE, ticksIn, type CharacterId, type GameRules, type GridPos } from '../src';
import { TestMatch, arenaFrom } from './helpers';

const { abilities } = DEFAULT_RULES;
const at = (col: number, row: number): GridPos => ({ col, row });

/** A match in which Player 1 has the given character, and can use the ability from the start. */
function matchOf(character: CharacterId, picture: string[] = [], [one, two]: [GridPos, GridPos] = [at(3, 5), at(12, 0)], rules: Partial<GameRules> = {}): TestMatch {
  return new TestMatch(arenaFrom(picture, { spawns: [one, two] }), { firstAbilityMs: 0, ...rules }, [character, 'cat']);
}

const cooldownOf = (match: TestMatch): number => match.sim.state().motion[0][7];

describe('every ability', () => {
  it('has to be waited for: at the start of a match, and after every use', () => {
    const match = new TestMatch(arenaFrom(), {}, ['cat', 'dog']);
    match.ability(0).ms(DEFAULT_RULES.firstAbilityMs - 300);
    expect(match.of('ability-used')).toHaveLength(0);
    match.ms(400).ability(0).tick();
    expect(match.of('ability-used')).toEqual([{ type: 'ability-used', slot: 0 }]);
    expect(cooldownOf(match)).toBe(ticksIn(abilities.cat.cooldownMs));
    match.ability(0).ms(abilities.cat.cooldownMs - 300);
    expect(match.of('ability-used')).toHaveLength(1);
    match.ms(400).ability(0).tick();
    expect(match.of('ability-used')).toHaveLength(2);
  });

  it('waits for a moment if the button is pressed a little too early', () => {
    const match = matchOf('cat', [], undefined, { firstAbilityMs: 1000 });
    match.tick(TICK_RATE - 4).ability(0).tick(5);
    expect(match.of('ability-used')).toHaveLength(1);
  });

  it('stays ready while it would do nothing', () => {
    const idle: [CharacterId, string[]][] = [
      ['lion', []],
      ['robot', []],
      ['panda', []],
      ['dragon', ['', '', '', '', '', '....#']],
      ['rhino', ['', '', '', '', '', '....#']],
      ['alien', ['', '', '', '', '', '....####']],
      ['gorilla', ['', '', '', '', '', '....####']],
    ];
    for (const [character, picture] of idle) {
      const match = matchOf(character, picture).ability(0).ms(1000);
      expect(match.of('ability-used')).toHaveLength(0);
      expect(cooldownOf(match)).toBe(0);
    }
  });

  it('cannot be used by someone who is out', () => {
    const match = matchOf('cat', [], [at(3, 5), at(12, 0)], { startingLives: 1 }).bomb(0).ms(3150).ability(0).tick(5);
    expect(match.stats(0).alive).toBe(false);
    expect(match.of('ability-used')).toHaveLength(0);
  });

  it('has its numbers in the rules', () => {
    expect(Object.keys(abilities).sort()).toEqual([...CHARACTERS].sort());
    // Nobody has their ability on for more than half of the time.
    for (const { cooldownMs, activeMs } of Object.values(abilities)) expect(cooldownMs).toBeGreaterThan(activeMs * 2);
  });
});

describe('the tiger', () => {
  it('sprints for a while, and can still place bombs', () => {
    const match = matchOf('tiger', [], [at(0, 5), at(12, 0)]).ability(0).tick().hold(0, Dir.Right).bomb(0).tick(TICK_RATE);
    expect(match.position(0).x).toBeCloseTo(DEFAULT_RULES.baseSpeed + DEFAULT_RULES.sprintBonus, 1);
    expect(match.of('bomb-placed')).toHaveLength(1);
    match.hold(0, Dir.None).ms(abilities.tiger.activeMs);
    const { x } = match.position(0);
    match.hold(0, Dir.Left).tick(TICK_RATE);
    expect(x - match.position(0).x).toBeCloseTo(DEFAULT_RULES.baseSpeed, 1);
  });
});

describe('the lion', () => {
  it('blows out the bombs nearby, whoever placed them, and gives them back', () => {
    const match = matchOf('lion', [], [at(3, 5), at(5, 5)], { startingBombs: 2 });
    match.bomb(0).bomb(1).tick().walkTo(1, Dir.Right, 8).bomb(1).tick().ability(0).tick();
    expect(match.of('bombs-blown-out')).toEqual([{ type: 'bombs-blown-out', ids: [1, 2] }]);
    expect(match.sim.state().bombs).toMatchObject([{ id: 3, col: 8 }]);
    expect([match.stats(0).activeBombs, match.stats(1).activeBombs]).toEqual([0, 1]);
    match.hold(1, Dir.Up).ms(3500);
    expect(match.of('explosion').flatMap(({ blasts }) => blasts.map(({ id }) => id))).toEqual([3]);
    expect(match.stats(0).lives).toBe(3);
  });
});

describe('the alien', () => {
  it('lands on the furthest free tile ahead, whatever is in between', () => {
    expect(matchOf('alien', ['', '', '', '', '', '....#o#']).ability(0).tick().position(0)).toEqual({ x: 7, y: 5 });
    expect(matchOf('alien', ['', '', '', '', '', '.....#oo']).ability(0).tick().position(0)).toEqual({ x: 4, y: 5 });
    // Never outside the arena, and never on a bomb.
    expect(matchOf('alien', [], [at(10, 5), at(12, 0)]).ability(0).tick().position(0)).toEqual({ x: 12, y: 5 });
    const match = matchOf('alien', [], [at(3, 5), at(7, 5)]).bomb(1).tick().ability(0).tick();
    expect(match.position(0)).toEqual({ x: 6, y: 5 });
  });

  it('goes where the player is looking', () => {
    const match = matchOf('alien').hold(0, Dir.Up).tick(3).hold(0, Dir.None).ability(0).tick();
    expect(match.position(0)).toEqual({ x: 3, y: 1 });
  });
});

describe('the dragon', () => {
  const ahead = ['', '', '', '', '', '....o.o.o....'];

  it('takes a deep breath first, and cannot walk meanwhile', () => {
    const match = matchOf('dragon', ahead).ability(0).tick().hold(0, Dir.Left).tick(ticksIn(abilities.dragon.activeMs) - 1);
    expect(match.of('explosion')).toHaveLength(0);
    expect(match.position(0)).toEqual({ x: 3, y: 5 });
    match.tick();
    const [fire] = match.of('explosion');
    // Straight ahead and through all crates in the way. Nothing burns behind the dragon or beside it.
    expect(fire!.blasts).toMatchObject([{ owner: 0, isBreath: true, col: 4, row: 5, arms: [0, 0, 0, abilities.dragon.reach - 1], corners: [0, 0, 0, 0] }]);
    expect([match.crateAt(4, 5), match.crateAt(6, 5), match.crateAt(8, 5)]).toEqual([false, false, true]);
    expect(match.stats(0)).toMatchObject({ crates: 2, score: 20 });
    match.tick(5);
    expect(match.position(0).x).toBeLessThan(3);
  });

  it('burns nothing behind a wall', () => {
    const match = matchOf('dragon', ['', '', '', '', '', '.....#o']).ability(0).ms(700);
    expect(match.of('explosion')[0]!.blasts[0]!.arms).toEqual([0, 0, 0, 0]);
    expect(match.crateAt(6, 5)).toBe(true);
  });

  it('hurts whoever stays in the way, but never itself', () => {
    const match = matchOf('dragon', [], [at(3, 5), at(5, 5)]).ability(0).ms(700).hold(0, Dir.Right).ms(400);
    expect(match.position(0).x).toBeGreaterThan(4);
    expect(match.of('player-hurt')).toEqual([{ type: 'player-hurt', slot: 1, by: 0 }]);
    // However long they stay, one breath takes one life.
    expect(match.ms(DEFAULT_RULES.breathMs).of('player-hurt')).toHaveLength(1);
    // The breath is a warning. Whoever leaves in time is safe.
    const dodged = matchOf('dragon', [], [at(3, 5), at(5, 5)]).ability(0).tick(6).hold(1, Dir.Down).ms(1000);
    expect(dodged.stats(1).lives).toBe(3);
  });

  it('sets off bombs', () => {
    const match = matchOf('dragon', [], [at(3, 5), at(5, 5)]).bomb(1).tick().hold(1, Dir.Down).ability(0).ms(700);
    const [fire] = match.of('explosion');
    expect(fire!.blasts.map(({ owner, isBreath }) => [owner, isBreath])).toEqual([[0, true], [1, false]]);
    expect(match.sim.state().bombs).toHaveLength(0);
    expect(match.stats(1).activeBombs).toBe(0);
  });
});

describe('the dog', () => {
  it('digs up a power-up and gets it, after a while in which it cannot walk', () => {
    const match = matchOf('dog').ability(0).tick().hold(0, Dir.Up).tick(ticksIn(abilities.dog.activeMs) - 1);
    expect(match.position(0)).toEqual({ x: 3, y: 5 });
    expect(match.of('power-up-spawned')).toHaveLength(0);
    match.tick();
    expect(match.of('power-up-spawned')).toMatchObject([{ powerUp: at(3, 5) }]);
    const [collected] = match.of('power-up-collected');
    expect(collected).toMatchObject({ slot: 0 });
    expect(POWER_UP_KINDS).toContain(collected!.kind);
    expect(match.stats(0)).toMatchObject({ pickups: 1, score: 25 });
    expect(match.sim.state().powerUps).toHaveLength(0);
  });
});

describe('the robot', () => {
  it('sets off all of its bombs together, after a short warning, and no others', () => {
    const match = matchOf('robot', [], [at(3, 5), at(9, 9)], { startingBombs: 2 });
    match.bomb(0).bomb(1).tick().hold(0, Dir.Up).ms(800).bomb(0).tick(12).ability(0).tick();
    expect(match.of('bombs-set-off')).toMatchObject([{ ids: [1, 3], detonatesAt: match.sim.clock + abilities.robot.activeMs }]);
    match.ms(abilities.robot.activeMs - 40);
    expect(match.of('explosion')).toHaveLength(0);
    match.tick(2);
    expect(match.of('explosion')).toHaveLength(1);
    expect(match.of('explosion')[0]!.blasts.map(({ id }) => id).sort()).toEqual([1, 3]);
    expect(match.sim.state().bombs).toMatchObject([{ id: 2, owner: 1 }]);
  });

  it('never makes a bomb wait longer', () => {
    const match = matchOf('robot').bomb(0).tick().hold(0, Dir.Up).ms(2700).ability(0).ms(400);
    expect(match.of('ability-used')).toHaveLength(0);
    expect(match.of('explosion')).toHaveLength(1);
  });
});

describe('the rhino', () => {
  it('storms through crates, and finds what is in them', () => {
    const arena = arenaFrom(['', '', '', '', '', '....ooooo'], { spawns: [at(3, 5), at(12, 0)], drops: [[at(5, 5), 'fire']] });
    const match = new TestMatch(arena, { firstAbilityMs: 0 }, ['rhino', 'cat']).hold(0, Dir.Left).tick().hold(0, Dir.Right).tick();
    match.ability(0).ms(700).hold(0, Dir.None).tick(5);
    expect(match.of('crate-smashed').map(({ index }) => index % 13)).toEqual([4, 5, 6, 7]);
    expect(match.position(0).x).toBeCloseTo(7, 0);
    expect([match.crateAt(7, 5), match.crateAt(8, 5)]).toEqual([false, true]);
    expect(match.stats(0)).toMatchObject({ crates: 4, range: 3, score: 65 });
    expect(match.of('explosion')).toHaveLength(0);
  });

  it('is stopped by walls and by bombs', () => {
    const wall = matchOf('rhino', ['', '', '', '', '', '.....#']).ability(0).ms(300);
    expect(wall.position(0)).toEqual({ x: 4, y: 5 });
    // And can walk on right away.
    wall.hold(0, Dir.Up).tick(5);
    expect(wall.position(0).y).toBeLessThan(5);
    const bomb = matchOf('rhino', [], [at(3, 5), at(6, 5)]).bomb(1).tick().ability(0).ms(300);
    expect(bomb.position(0)).toEqual({ x: 5, y: 5 });
  });

  it('runs through fire without being hurt', () => {
    const match = matchOf('rhino', [], [at(5, 5), at(2, 5)]).bomb(1).tick().hold(1, Dir.Up).ms(2900);
    match.hold(0, Dir.Left).tick().hold(0, Dir.None).ms(100);
    // Four tiles, and all of them are burning.
    expect(match.sim.state().blasts).toMatchObject([{ col: 2, row: 5, arms: [2, 2, 2, 2] }]);
    match.ability(0).ms(700);
    expect(match.position(0).x).toBeLessThan(1);
    expect(match.stats(0).lives).toBe(3);
  });

  it('turns a corner onto its way without breaking anything beside it', () => {
    const picture = ['', '', '', '...oo', '...oo', '.......'];
    const match = matchOf('rhino', picture).hold(0, Dir.Right).tick(3).hold(0, Dir.Up).ability(0).ms(500);
    expect([match.crateAt(3, 4), match.crateAt(3, 3)]).toEqual([false, false]);
    expect([match.crateAt(4, 4), match.crateAt(4, 3)]).toEqual([true, true]);
    expect(match.position(0).x).toBe(3);
  });
});

describe('the cat', () => {
  it('cannot be hurt for a while', () => {
    const match = matchOf('cat').bomb(0).ms(2500).ability(0).ms(1200);
    expect(match.of('explosion')).toHaveLength(1);
    expect(match.stats(0).lives).toBe(3);
    const late = matchOf('cat').ability(0).bomb(0).ms(3400);
    expect(late.stats(0).lives).toBe(2);
  });
});

describe('the panda', () => {
  it('slows the opponent down for a while, if they are near enough', () => {
    const speed = (from: number): number => {
      const match = matchOf('panda', [], [at(0, 5), at(from, 5)]).ability(0).tick().hold(1, Dir.Up).tick(TICK_RATE);
      return 5 - match.position(1).y;
    };
    expect(speed(4)).toBeCloseTo(DEFAULT_RULES.baseSpeed * DEFAULT_RULES.slowFactor, 1);
    expect(speed(7)).toBeCloseTo(DEFAULT_RULES.baseSpeed, 1);
    const match = matchOf('panda', [], [at(0, 5), at(4, 5)]).ability(0).tick().ms(abilities.panda.activeMs).hold(1, Dir.Up).tick(TICK_RATE);
    expect(5 - match.position(1).y).toBeCloseTo(DEFAULT_RULES.baseSpeed, 1);
  });
});

describe('the gorilla', () => {
  it('throws a new bomb over anything', () => {
    const match = matchOf('gorilla', ['', '', '', '', '', '....#oo.']).ability(0).tick();
    const [thrown] = match.of('bomb-thrown');
    expect(thrown).toMatchObject({ from: at(3, 5), bomb: { owner: 0, col: 7, row: 5, detonatesAt: match.sim.clock + DEFAULT_RULES.tossFuseMs } });
    expect(match.stats(0)).toMatchObject({ activeBombs: 1, bombsPlaced: 1 });
    // That was the only one.
    match.bomb(0).tick(10);
    expect(match.of('bomb-placed')).toHaveLength(0);
    match.ms(DEFAULT_RULES.tossFuseMs);
    expect(match.of('explosion')).toHaveLength(1);
    expect(match.stats(0).activeBombs).toBe(0);
  });

  it('throws back a bomb that lies in front of it, which is its own from then on', () => {
    const match = matchOf('gorilla', [], [at(3, 5), at(4, 5)]).bomb(1).tick().hold(1, Dir.Right).ms(2500).hold(1, Dir.None).ability(0).tick();
    expect(match.of('bomb-thrown')).toMatchObject([{ from: at(4, 5), bomb: { id: 1, owner: 0, col: 7, row: 5, active: true } }]);
    expect(match.sim.state().bombs).toHaveLength(1);
    expect([match.stats(0).activeBombs, match.stats(1).activeBombs]).toEqual([1, 0]);
    // The way is free again.
    match.hold(0, Dir.Right).tick(20);
    expect(match.position(0).x).toBeGreaterThan(4);
    match.ms(1600);
    expect([match.stats(0).activeBombs, match.stats(1).activeBombs]).toEqual([0, 0]);
  });

  it('keeps its bomb if there is no room to throw it to', () => {
    const match = matchOf('gorilla', ['', '', '', '', '', '....o###']).bomb(0).tick().ability(0).tick(8);
    expect(match.of('ability-used')).toHaveLength(0);
    expect(match.sim.state().bombs).toMatchObject([at(3, 5)]);
  });
});
