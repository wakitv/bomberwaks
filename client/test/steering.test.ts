import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, Dir, Ground, TICK_RATE, createBody, stepBody, type MotionBody, type MotionWorld } from '@bomberwaks/shared';
import { Steering, seenFrom, yawOf } from '../src/controls/Steering';

const { None, Up, Down, Left, Right } = Dir;
const press = (steering: Steering, dir: Dir, alt: Dir = None, now = 0): Dir[] => Object.values(steering.toMap({ dir, alt }, now));
/** The same angle, however often it goes around. */
const angle = (yaw: number): number => Math.round(Math.cos(yaw) * 100) / 100 + 10 * Math.round(Math.sin(yaw) * 100) / 100;

function facing(heading: Dir): Steering {
  const steering = new Steering();
  steering.reset(heading);
  return steering;
}

describe('steering from inside the arena', () => {
  it('goes where the player looks', () => {
    for (const heading of [Up, Down, Left, Right]) {
      const steering = facing(heading);
      expect(press(steering, Up)).toEqual([heading, None]);
      expect(press(steering, Down)).toEqual([seenFrom(heading, Down), None]);
    }
    expect([seenFrom(Right, Right), seenFrom(Down, Left), seenFrom(Left, Right), seenFrom(Up, None)]).toEqual([Down, Right, Up, None]);
  });

  it('turns once for each press, however long it is held', () => {
    const steering = facing(Up);
    expect(press(steering, Right)).toEqual([Right, None]);
    steering.follow(Right);
    // The view has turned, but the key still means what it meant.
    expect(press(steering, Right)).toEqual([Right, None]);
    press(steering, None);
    expect(press(steering, Right)).toEqual([Down, None]);
    steering.follow(Down);
    expect(steering.heading).toBe(Down);
  });

  it('takes the next corner while walking on, and goes on straight after it', () => {
    const steering = facing(Up);
    press(steering, Up);
    // There is no way to the right yet, so the player keeps facing up.
    expect(press(steering, Right, Up)).toEqual([Right, Up]);
    steering.follow(Up);
    expect(steering.heading).toBe(Up);
    // Around the corner, both keys mean the same way.
    steering.follow(Right);
    expect(press(steering, Right, Up)).toEqual([Right, None]);
    expect(press(steering, Up)).toEqual([Right, None]);
  });

  it('remembers a short press until the next corner, but not for long', () => {
    const steering = facing(Up);
    press(steering, Up, None, 1000);
    press(steering, Right, Up, 1100);
    // Let go before the corner. The player walks on, and still wants to turn.
    expect(press(steering, Up, None, 1160)).toEqual([Right, Up]);
    expect(press(steering, Up, None, 1560)).toEqual([Right, Up]);
    steering.follow(Right);
    expect(press(steering, Up, None, 1590)).toEqual([Right, None]);
    // This one passes no corner in time.
    press(steering, Left, Up, 2000);
    expect(press(steering, Up, None, 2050)).toEqual([Up, Right]);
    expect(press(steering, Up, None, 2600)).toEqual([Right, None]);
  });

  it('walks on to the corner instead of turning to a wall, also with one finger', () => {
    const steering = facing(Up);
    press(steering, Up, None, 1000);
    press(steering, None, None, 1100);
    expect(press(steering, Left, None, 1200)).toEqual([Left, Up]);
    steering.follow(Left);
    expect(press(steering, Left, None, 1300)).toEqual([Left, None]);
    // Whoever stands still just turns.
    press(steering, None, None, 1400);
    expect(press(steering, Left, None, 3000)).toEqual([Down, None]);
  });

  it('goes on around the corner for whoever walks backwards, not back to the bomb', () => {
    const steering = facing(Up);
    press(steering, Down, None, 1000);
    expect(press(steering, Right, Down, 1100)).toEqual([Right, Down]);
    steering.follow(Down);
    expect(steering.heading).toBe(Up);
    steering.follow(Right);
    expect(press(steering, Down, None, 1200)).toEqual([Right, None]);
    press(steering, None, None, 1300);
    expect(press(steering, Down, None, 1400)).toEqual([Left, None]);
  });

  it('keeps looking ahead during a step back', () => {
    const steering = facing(Up);
    expect(press(steering, Down)).toEqual([Down, None]);
    steering.follow(Down);
    press(steering, None);
    steering.follow(Down);
    expect(steering.heading).toBe(Up);
    expect(press(steering, Up)).toEqual([Up, None]);
  });

  it('turns the view smoothly, and the shorter way around', () => {
    const steering = facing(Left);
    press(steering, Left);
    steering.follow(Down);
    let before = steering.update(0);
    for (let i = 0; i < 60; i++) {
      const yaw = steering.update(1 / 60);
      expect(Math.abs(yaw - before)).toBeLessThan(0.3);
      before = yaw;
    }
    expect(angle(before)).toBe(angle(yawOf(Down)));
    expect(Math.abs(before - yawOf(Left))).toBeLessThan(1.6);
  });

  it('looks around by dragging, without a jump, and straightens up afterwards', () => {
    const steering = facing(Up);
    let before = steering.update(1);
    for (let i = 0; i < 40; i++) {
      steering.look(0.05);
      const yaw = steering.update(0);
      expect(yaw - before).toBeCloseTo(0.05, 5);
      before = yaw;
    }
    // 2 radians to the left is more than a quarter turn.
    expect(steering.heading).toBe(Left);
    // What the player faced before does not turn the view back.
    steering.stopLooking();
    steering.follow(Up);
    expect(steering.heading).toBe(Left);
    expect(angle(steering.update(3))).toBe(angle(yawOf(Left)));
  });

  it('takes the next way on the side to which the player looks', () => {
    const steering = facing(Up);
    steering.look(-0.5);
    expect(press(steering, Up)).toEqual([Up, Right]);
    steering.look(-0.6);
    expect(press(steering, Up)).toEqual([Right, Up]);
  });
});

describe('turning at a corner from inside the arena', () => {
  /** Pillars on every second tile of every second row, as in the arenas. */
  const world: MotionWorld = {
    isSolid: (col, row) => col < 0 || row < 0 || col > 12 || row > 10 || (col % 2 === 1 && row % 2 === 1),
    hasBomb: () => false,
    passage: () => null,
    groundAt: () => Ground.Plain,
  };

  type Keys = [Dir, Dir?];

  /** Walks along a row to the right, as the keys say at each moment. */
  function drive(ms: number, keysAt: (now: number) => Keys): { body: MotionBody; headings: Dir[] } {
    const body = createBody({ col: 0, row: 4 }, Right, DEFAULT_RULES);
    const steering = facing(Right);
    const headings: Dir[] = [Right];
    for (let tick = 0; (tick * 1000) / TICK_RATE < ms; tick++) {
      const now = 1000 + (tick * 1000) / TICK_RATE;
      const [dir, alt = None] = keysAt(now - 1000);
      stepBody(body, { seq: tick + 1, ...steering.toMap({ dir, alt }, now), bomb: false, ability: false }, {
        character: 'cat', speedLevel: 0, rules: DEFAULT_RULES, world, placeBomb: () => false, useAbility: () => false, endAbility: () => undefined, smash: () => false,
      });
      steering.follow(body.facing);
      if (steering.heading !== headings.at(-1)) headings.push(steering.heading);
    }
    return { body, headings };
  }

  const moments = Array.from({ length: 40 }, (_, i) => 300 + i * 33);
  // Each of them turns left, which is up on the map, and goes on.
  const ways: [string, (at: number) => (now: number) => Keys][] = [
    ['with a short press while forward is held', (at) => (now) => (now >= at && now < at + 90 ? [Left, Up] : [Up])],
    ['by letting go of forward and pressing left', (at) => (now) => (now < at ? [Up] : [Left])],
    ['with a short gap between the two', (at) => (now) => (now < at ? [Up] : now < at + 100 ? [None] : [Left])],
  ];

  it.each(ways)('works at every moment %s', (_, keys) => {
    const missed = moments.filter((at) => {
      const { body, headings } = drive(at + 1300, keys(at));
      // One turn of the view, and none to a wall.
      return body.y > 2.5 || headings.join() !== [Right, Up].join();
    });
    expect(missed).toEqual([]);
  });
});
