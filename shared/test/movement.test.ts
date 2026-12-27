import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RULES,
  Dir,
  Ground,
  TICK_RATE,
  cleanName,
  createBody,
  occupiedCell,
  parseInput,
  parseRoomCode,
  stepBody,
  type Actor,
  type MotionBody,
  type MotionWorld,
} from '../src';

const SPEED = DEFAULT_RULES.baseSpeed;

/** # is solid, b is a bomb, ~ is water, = is ice. Everything outside the picture is solid. */
function world(picture: string[]): MotionWorld {
  const at = (col: number, row: number) => picture[row]?.[col] ?? '#';
  return {
    isSolid: (c, r) => at(c, r) === '#',
    hasBomb: (c, r) => at(c, r) === 'b',
    passage: () => null,
    groundAt: (c, r) => (at(c, r) === '~' ? Ground.Water : at(c, r) === '=' ? Ground.Ice : Ground.Plain),
  };
}

const body = (x: number, y: number): MotionBody => ({ ...createBody({ col: 0, row: 0 }, Dir.Down, DEFAULT_RULES), x, y });

const actor = (w: MotionWorld, more: Partial<Actor> = {}): Actor => ({
  character: 'cat',
  speedLevel: 0,
  rules: DEFAULT_RULES,
  world: w,
  placeBomb: () => false,
  useAbility: () => false,
  endAbility: () => undefined,
  smash: () => false,
  ...more,
});

function walk(b: MotionBody, w: MotionWorld, dir: Dir, ticks: number, alt: Dir = Dir.None): MotionBody {
  for (let i = 0; i < ticks; i++) stepBody(b, { seq: i + 1, dir, alt, bomb: false, ability: false }, actor(w));
  return b;
}

describe('movement', () => {
  it('moves at the configured speed', () => {
    const b = walk(body(0, 0), world(['..........']), Dir.Right, TICK_RATE);
    expect(b.x).toBeCloseTo(SPEED, 1);
    expect(b.y).toBe(0);
  });

  it('stops exactly at the last open tile', () => {
    const b = walk(body(0, 0), world(['...#....']), Dir.Right, 60);
    expect(b).toMatchObject({ x: 2, y: 0, moving: false, facing: Dir.Right });
  });

  it('never leaves the arena', () => {
    for (const dir of [Dir.Up, Dir.Down, Dir.Left, Dir.Right]) {
      expect(walk(body(0, 0), world(['.']), dir, 30)).toMatchObject({ x: 0, y: 0 });
    }
  });

  it('rounds corners when the turn is pressed slightly early or late', () => {
    const w = world(['.....', '#.###', '.....']);
    // Just past the gap at column 1, and just before it: both end up going down through it.
    expect(occupiedCell(walk(body(1.3, 0), w, Dir.Down, 20))).toEqual({ col: 1, row: 2 });
    expect(occupiedCell(walk(body(0.5, 0), w, Dir.Down, 25))).toEqual({ col: 1, row: 2 });
  });

  it('keeps going the old way until a buffered turn becomes possible', () => {
    const w = world(['......', '####.#', '######']);
    const b = walk(body(0, 0), w, Dir.Down, 60, Dir.Right);
    expect(b).toMatchObject({ x: 4, y: 1 });
  });

  it('is blocked by a bomb, but lets a player step off the bomb they stand on', () => {
    const w = world(['..b..']);
    expect(walk(body(0, 0), w, Dir.Right, 60).x).toBe(1);
    const leaving = walk(body(2, 0), w, Dir.Right, 60);
    expect(leaving.x).toBe(4);
    expect(walk(leaving, w, Dir.Left, 60).x).toBe(3);
  });

  it('always stays on a grid line and out of solid tiles, whatever is pressed', () => {
    const w = world(['...#...', '.#...#.', '...#...', '.#.b.#.', '.......']);
    const b = body(0, 0);
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 20_000; i++) {
      const command = { seq: i, dir: next(5) as Dir, alt: next(5) as Dir, bomb: false, ability: false };
      const repeat = 1 + next(6);
      for (let j = 0; j < repeat; j++) stepBody(b, command, actor(w, { speedLevel: 4 }));
      expect(Number.isInteger(b.x) || Number.isInteger(b.y)).toBe(true);
      for (const col of [Math.floor(b.x), Math.ceil(b.x)]) {
        for (const row of [Math.floor(b.y), Math.ceil(b.y)]) expect(w.isSolid(col, row)).toBe(false);
      }
    }
  });

  it.each(['bomb', 'ability'] as const)('remembers an early press for a moment, then forgets it (%s)', (button) => {
    const press = (allowAfter: number) => {
      const b = { ...body(0, 0), cooldown: 0 };
      let tries = 0;
      let done = false;
      const attempt = () => (done ||= ++tries > allowAfter);
      const who = actor(world(['....']), button === 'bomb' ? { placeBomb: attempt } : { useAbility: attempt });
      for (let i = 0; i < 12; i++) stepBody(b, { seq: i, dir: Dir.None, alt: Dir.None, bomb: false, ability: false, [button]: i === 0 }, who);
      return done;
    };
    expect(press(3)).toBe(true);
    expect(press(8)).toBe(false);
  });
});

describe('validation', () => {
  it('accepts well-formed inputs only', () => {
    expect(parseInput([1, Dir.Up, Dir.None, 1, 0])).toEqual({ seq: 1, dir: Dir.Up, alt: Dir.None, bomb: true, ability: false });
    const bad: unknown[] = [null, {}, [], [1, 1, 1, 1], [0, 1, 0, 0, 0], [1.5, 1, 0, 0, 0], [1, 9, 0, 0, 0], [1, 1, 0, true, 0], [1, 1, 0, 0, 2], ['1', 1, 0, 0, 0], [1, 1, 0, 0, 0, 5]];
    for (const value of bad) expect(parseInput(value)).toBeNull();
  });

  it('normalises room codes and rejects impossible ones', () => {
    expect(parseRoomCode(' abc-def ')).toBe('ABCDEF');
    for (const value of ['ABCDE', 'ABCDEFG', 'ABCDE0', 'ABCDEI', 42, null, 'A'.repeat(500)]) {
      expect(parseRoomCode(value)).toBeNull();
    }
  });

  it('cleans names', () => {
    expect(cleanName('  Mark\u0000\u200b   C ')).toBe('Mark C');
    expect(cleanName('x'.repeat(50))).toHaveLength(14);
    expect(cleanName({})).toBe('');
  });
});
