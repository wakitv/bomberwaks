import { Dir, TICK_RATE, type GridPos, type PowerUpKind } from '../src';
import { describe, expect, it } from 'vitest';
import { TestMatch, arenaFrom } from './helpers';

const near = (a: GridPos, b: GridPos): { spawns: [GridPos, GridPos] } => ({ spawns: [a, b] });
const at = (col: number, row: number): GridPos => ({ col, row });

describe('movement on the server', () => {
  it('moves both players independently', () => {
    const match = new TestMatch(arenaFrom()).hold(0, Dir.Up).hold(1, Dir.Left).tick(TICK_RATE);
    expect(match.position(0).x).toBe(0);
    expect(match.position(0).y).toBeCloseTo(10 - 3.6, 1);
    expect(match.position(1).x).toBeCloseTo(12 - 3.6, 1);
    expect(match.position(1).y).toBe(0);
  });

  it('does not let a client move faster by sending more inputs', () => {
    const match = new TestMatch(arenaFrom());
    let seq = 0;
    for (let tick = 0; tick < TICK_RATE; tick++) {
      for (let i = 0; i < 5; i++) {
        match.sim.enqueueInput(0, { seq: ++seq, dir: Dir.Right, alt: Dir.None, bomb: false, ability: false });
      }
      match.sim.step();
    }
    // At most the small catch-up allowance beyond one second of walking.
    expect(match.position(0).x).toBeLessThan(3.6 * 1.05 + 0.2);
  });

  it('catches up after a burst of delayed inputs, and ignores replayed ones', () => {
    const match = new TestMatch(arenaFrom());
    const command = (seq: number) => ({ seq, dir: Dir.Right, alt: Dir.None, bomb: false, ability: false });
    for (let i = 0; i < 8; i++) match.sim.step();
    for (let seq = 1; seq <= 8; seq++) match.sim.enqueueInput(0, command(seq));
    for (let seq = 1; seq <= 8; seq++) match.sim.enqueueInput(0, command(seq));
    for (let i = 0; i < 10; i++) match.sim.step();
    expect(match.position(0).x).toBeCloseTo((8 * 3.6) / TICK_RATE, 1);
    expect(match.sim.state().motion[0][4]).toBe(8);
  });
});

describe('bombs', () => {
  it('explode after exactly three seconds and carry every required field', () => {
    const match = new TestMatch(arenaFrom()).bomb(0).tick();
    const [placed] = match.of('bomb-placed');
    expect(placed!.bomb).toMatchObject({ owner: 0, col: 0, row: 10, range: 2, special: false, active: true });
    expect(placed!.bomb.id).toBeGreaterThan(0);
    expect(placed!.bomb.detonatesAt - placed!.bomb.placedAt).toBe(3000);
    match.ms(2966);
    expect(match.of('explosion')).toHaveLength(0);
    match.tick();
    expect(match.of('explosion')).toHaveLength(1);
    expect(match.sim.state().bombs).toHaveLength(0);
  });

  it('respect the inventory limit and one bomb per tile', () => {
    const match = new TestMatch(arenaFrom()).bomb(0).tick().hold(0, Dir.Right).ms(600).bomb(0).tick(8);
    expect(match.of('bomb-placed')).toHaveLength(1);
    expect(match.stats(0).activeBombs).toBe(1);
    match.hold(0, Dir.None).ms(3000);
    expect(match.stats(0).activeBombs).toBe(0);
    match.bomb(0).tick();
    expect(match.of('bomb-placed')).toHaveLength(2);
  });

  it('stop at walls, and break only the first crate in each direction', () => {
    const match = new TestMatch(
      arenaFrom(['.............', '......o......', '......o......', '.............', '....#...oo...', '.............', '......#......'], near(at(6, 4), at(12, 0))),
      { startingRange: 4 },
    ).bomb(0).tick().hold(0, Dir.Down).ms(3000);
    const [explosion] = match.of('explosion');
    // Up: crate at row 2 (2 tiles). Down: wall at row 6 (1 tile). Left: wall at column 4 (1 tile). Right: crate at column 8 (2 tiles).
    expect(explosion!.blasts[0]!.arms).toEqual([2, 1, 1, 2]);
    expect([match.crateAt(6, 2), match.crateAt(6, 1)]).toEqual([false, true]);
    expect([match.crateAt(8, 4), match.crateAt(9, 4)]).toEqual([false, true]);
    expect(match.stats(0)).toMatchObject({ crates: 2, score: 20 });
  });

  it('set each other off once each, in one tick, and share crates correctly', () => {
    const match = new TestMatch(
      arenaFrom(['', '', '', '', '', '....o........', '', '', '', '', ''], near(at(0, 5), at(3, 8))),
      { startingBombs: 3, startingRange: 3 },
    );
    match.bomb(0).tick().hold(0, Dir.Right).ms(560).bomb(0).tick().hold(0, Dir.Up).ms(1500).hold(0, Dir.None);
    const placed = match.of('bomb-placed').map(({ bomb }) => [bomb.col, bomb.row]);
    expect(placed).toEqual([[0, 5], [2, 5]]);
    match.ms(3000);
    const explosions = match.of('explosion');
    expect(explosions).toHaveLength(1);
    expect(explosions[0]!.blasts.map((blast) => blast.id).sort()).toEqual([1, 2]);
    expect(explosions[0]!.crates).toHaveLength(1);
    expect(match.crateAt(4, 5)).toBe(false);
    expect(match.stats(0)).toMatchObject({ crates: 1, activeBombs: 0 });
  });

  it('both stop at a crate they reach in the same tick', () => {
    // Two bombs on either side of one crate. Neither blast may pass through it.
    const match = new TestMatch(arenaFrom(['', '', '', '', '', '.....o.......'], near(at(4, 5), at(6, 5))), { startingRange: 4 });
    match.bomb(0).bomb(1).tick().hold(0, Dir.Up).hold(1, Dir.Up).ms(3100);
    const [explosion] = match.of('explosion');
    expect(explosion!.blasts).toHaveLength(2);
    expect(explosion!.blasts[0]!.arms[3]).toBe(1);
    expect(explosion!.blasts[1]!.arms[2]).toBe(1);
    expect(explosion!.crates).toHaveLength(1);
  });

  it('cannot be walked through', () => {
    const match = new TestMatch(arenaFrom([], near(at(3, 5), at(12, 0))));
    match.bomb(0).tick().hold(0, Dir.Right).ms(400).hold(0, Dir.Left).ms(1500);
    expect(match.position(0).x).toBeGreaterThan(3.5);
  });
});

describe('damage', () => {
  it('costs one life per blast, then protects the player for a moment', () => {
    const match = new TestMatch(arenaFrom()).bomb(0).ms(3300);
    expect(match.stats(0).lives).toBe(2);
    expect(match.of('player-hurt')).toEqual([{ type: 'player-hurt', slot: 0, by: 0 }]);
    match.ms(600);
    expect(match.stats(0)).toMatchObject({ lives: 2, selfHits: 1, hits: 0 });
    expect(match.stats(1).lives).toBe(3);
  });

  it('credits the opponent whose blast did it', () => {
    const match = new TestMatch(arenaFrom([], near(at(3, 5), at(5, 5))));
    match.bomb(0).tick().hold(0, Dir.Up).ms(3400);
    expect(match.stats(1).lives).toBe(2);
    expect(match.stats(0)).toMatchObject({ lives: 3, hits: 1, score: 200 });
    expect(match.of('player-hurt')).toEqual([{ type: 'player-hurt', slot: 1, by: 0 }]);
  });

  it('forgives a player who is just stepping out as the blast arrives, but not a late one', () => {
    const dodge = (ticksBefore: number) => {
      const match = new TestMatch(arenaFrom([], near(at(3, 5), at(5, 5))));
      match.bomb(0).tick().hold(0, Dir.Up).tick(90 - ticksBefore).hold(1, Dir.Right).ms(1000);
      expect(match.of('explosion')).toHaveLength(1);
      return match.stats(1).lives;
    };
    expect(dodge(3)).toBe(3);
    expect(dodge(0)).toBe(2);
  });

  it('ends the match when the last life is gone, with the survivor as winner', () => {
    const match = new TestMatch(arenaFrom(), { startingLives: 1 }).bomb(0).ms(3600);
    expect(match.of('player-eliminated')).toHaveLength(1);
    expect(match.sim.result).toMatchObject({ winner: 1, reason: 'elimination' });
    expect(match.sim.result!.players[1].stats.score).toBe(600);
    const before = match.position(1);
    match.hold(1, Dir.Down).bomb(1).ms(500);
    expect(match.position(1)).toEqual(before);
    expect(match.sim.state().bombs).toHaveLength(0);
  });

  it('is a draw when both players are eliminated together', () => {
    const shared = new TestMatch(arenaFrom([], near(at(3, 5), at(4, 5))), { startingLives: 1 }).bomb(0).ms(3600);
    expect(shared.sim.result).toMatchObject({ winner: null, reason: 'elimination' });
    // Also when they stand at opposite ends of the arena, each on their own bomb.
    const apart = new TestMatch(arenaFrom(), { startingLives: 1 }).bomb(0).bomb(1).ms(3600);
    expect(apart.sim.result).toMatchObject({ winner: null, reason: 'elimination' });
    // And when the same fire catches one of them a few ticks later.
    const late = new TestMatch(arenaFrom([], near(at(3, 5), at(3, 8))), { startingLives: 1, startingRange: 3 });
    late.bomb(0).ms(2800).hold(1, Dir.Up).ms(800);
    expect(late.sim.result).toMatchObject({ winner: null, reason: 'elimination' });
  });

  it('is not a draw when the second bomb was still ticking', () => {
    const match = new TestMatch(arenaFrom(), { startingLives: 1 }).bomb(0).ms(100).bomb(1).ms(3600);
    expect(match.sim.result).toMatchObject({ winner: 1, reason: 'elimination' });
  });
});

describe('time limit', () => {
  it('goes to the player with more lives, or is a draw', () => {
    expect(new TestMatch(arenaFrom(), { matchMs: 2000 }).ms(2100).sim.result).toMatchObject({ winner: null, reason: 'time' });
    const match = new TestMatch(arenaFrom(), { matchMs: 5000 }).bomb(1).ms(5100);
    expect(match.sim.result).toMatchObject({ winner: 0, reason: 'time', durationMs: 5000 });
  });
});

describe('power-ups', () => {
  /** Player 1 at column 3 with a loaded crate to the right. */
  const crateBeside = (kind: PowerUpKind) =>
    arenaFrom(['', '', '', '', '', '....o........'], { ...near(at(3, 5), at(12, 0)), drops: [[at(4, 5), kind]] });

  /** Breaks the crate, waits out the blast at a safe distance, and picks up what was inside. */
  const collect = (kind: PowerUpKind) => {
    const match = new TestMatch(crateBeside(kind));
    match.bomb(0).tick().walkTo(0, Dir.Up, 1).ms(3300);
    expect(match.of('power-up-spawned')).toMatchObject([{ powerUp: { kind, col: 4, row: 5 }, fromPad: false }]);
    match.walkTo(0, Dir.Down, 5).walkTo(0, Dir.Right, 4).tick();
    expect(match.of('power-up-collected')).toMatchObject([{ slot: 0 }]);
    expect(match.sim.state().powerUps).toHaveLength(0);
    return match;
  };

  it('change only the collecting player, in the right way', () => {
    expect(collect('bomb').stats(0)).toMatchObject({ maxBombs: 2, range: 2, speedLevel: 0, pickups: 1 });
    expect(collect('fire').stats(0)).toMatchObject({ maxBombs: 1, range: 3 });
    expect(collect('speed').stats(0)).toMatchObject({ speedLevel: 1 });
    expect(collect('special').stats(0)).toMatchObject({ specialCharges: 1 });
    const shielded = collect('shield');
    expect(shielded.stats(0).shieldUntil).toBeGreaterThan(shielded.sim.clock);
    expect(shielded.stats(1)).toMatchObject({ maxBombs: 1, range: 2, speedLevel: 0, specialCharges: 0, shieldUntil: 0 });
  });

  it('shield absorbs one hit', () => {
    const match = collect('shield').bomb(0).ms(3300);
    expect(match.of('shield-broken')).toHaveLength(1);
    expect(match.stats(0)).toMatchObject({ lives: 3, shieldUntil: 0 });
    match.ms(1000).bomb(0).ms(3300);
    expect(match.stats(0).lives).toBe(2);
  });

  it('speed really makes the player faster', () => {
    const match = collect('speed');
    const from = match.position(0).x;
    match.hold(0, Dir.Right).tick(TICK_RATE);
    expect(match.position(0).x - from).toBeCloseTo(4.05, 1);
  });

  it('Starburst burns through crates and hits the diagonals, once per charge', () => {
    const arena = arenaFrom(['', '', '', '', '......o......', '....o.oo.o...', '......o......'], {
      ...near(at(3, 5), at(12, 0)),
      drops: [[at(4, 5), 'special']],
    });
    const match = new TestMatch(arena);
    match.bomb(0).tick().walkTo(0, Dir.Up, 1).ms(3300).walkTo(0, Dir.Down, 5).walkTo(0, Dir.Right, 5).tick();
    expect(match.stats(0).specialCharges).toBe(1);
    match.bomb(0).tick();
    expect(match.of('bomb-placed').at(-1)!.bomb).toMatchObject({ col: 5, row: 5, special: true, range: 3 });
    expect(match.stats(0).specialCharges).toBe(0);
    match.ms(3100);
    const blast = match.of('explosion').at(-1)!.blasts[0]!;
    expect(blast).toMatchObject({ special: true, arms: [3, 3, 3, 3], corners: [1, 1, 1, 1] });
    // Both crates in a row are gone, and so are the two on the diagonals. The one out of reach stays.
    expect([match.crateAt(6, 5), match.crateAt(7, 5), match.crateAt(6, 4), match.crateAt(6, 6)]).toEqual([false, false, false, false]);
    expect(match.crateAt(9, 5)).toBe(true);
  });

  it('burn when a blast reaches them', () => {
    const match = new TestMatch(crateBeside('fire'));
    match.bomb(0).tick().walkTo(0, Dir.Up, 1).ms(3300);
    expect(match.sim.state().powerUps).toHaveLength(1);
    match.walkTo(0, Dir.Down, 5).bomb(0).tick().walkTo(0, Dir.Up, 1).ms(3300);
    expect(match.of('power-up-burned')).toHaveLength(1);
    expect(match.of('power-up-collected')).toHaveLength(0);
    expect(match.sim.state().powerUps).toHaveLength(0);
  });

  it('appear on the centre pad and return after being taken', () => {
    const match = new TestMatch(arenaFrom([], { ...near(at(3, 5), at(12, 0)), pads: [at(6, 5)] }), { padFirstSpawnMs: 1000, padRespawnMs: 2000 });
    match.ms(1100);
    expect(match.of('power-up-spawned')).toMatchObject([{ fromPad: true, powerUp: { col: 6, row: 5 } }]);
    match.hold(0, Dir.Right).ms(1500);
    expect(match.of('power-up-collected')).toHaveLength(1);
    match.ms(2500);
    expect(match.of('power-up-spawned')).toHaveLength(2);
  });
});

describe('hidden information', () => {
  it('is never part of the state sent to clients', () => {
    const match = new TestMatch(arenaFrom(['', '', '', '', '', '....o'], { drops: [[at(4, 5), 'shield']] }));
    expect(JSON.stringify(match.sim.state())).not.toContain('drops');
    expect(match.sim.state().powerUps).toHaveLength(0);
  });
});
