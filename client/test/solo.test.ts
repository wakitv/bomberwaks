import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, Dir, POSITION_SCALE, TICK_RATE, seededRandom, type MatchResult, type Profile } from '@bomberwaks/shared';
import { MatchClient, type ControlSample } from '../src/multiplayer/MatchClient';
import { SoloGame } from '../src/solo/SoloGame';

const { countdownMs } = DEFAULT_RULES;
const IDLE = [Dir.None, Dir.None, 0, 0] as const;
const ANA: Profile = { name: 'Ana', character: 'cat' };

/** A solo match and the part of the page that shows it, frame by frame, as in App. */
class Solo {
  now = 5000;
  isPaused = false;
  readonly controls: ControlSample = { dir: Dir.None, alt: Dir.None, bomb: false, ability: false };
  readonly game = new SoloGame('easy', ANA, seededRandom(2));
  client = this.begin();

  constructor(private readonly fps = 60) {}

  begin(): MatchClient {
    return (this.client = new MatchClient(this.game.begin(this.now), 0, {
      sample: () => ({ ...this.controls }),
      send: (input) => this.game.send(input),
      onEvent: () => undefined,
      onPredictedBomb: () => undefined,
      onPredictedAbility: () => undefined,
      onPredictedSmash: () => undefined,
      onSmashRevoked: () => undefined,
    }));
  }

  /** Returns the result once the match is over. */
  frame(): MatchResult | null {
    this.now += 1000 / this.fps;
    this.game.update(this.now, this.isPaused);
    this.client.setRunning(this.game.isPlaying, this.now);
    this.client.update(this.now);
    for (const snapshot of this.game.play()) this.client.receive(snapshot, this.now);
    return this.game.takeResult();
  }

  run(ms: number, onFrame?: () => void): void {
    for (const end = this.now + ms; this.now < end; onFrame?.()) this.frame();
  }

  /** Where the simulation has the player, in rows. */
  get realRow(): number {
    return this.client.state().motion[0][1] / POSITION_SCALE;
  }

  get shownRow(): number {
    return this.client.pose(0, this.now).y;
  }
}

describe('a solo match', () => {
  it('begins after the countdown, with the player in the first corner', () => {
    const game = new SoloGame('hard', ANA);
    const match = game.begin(1000);
    expect(match.players.map(({ name }) => name)).toEqual(['Ana', 'Hard bot']);
    expect(match.motion[0].slice(0, 2)).toEqual([0, 10 * POSITION_SCALE]);
    expect(game.goesOnAt).toBe(1000 + countdownMs);

    expect(game.update(1000 + countdownMs - 1, false)).toBe(false);
    game.send([1, ...IDLE]);
    expect(game.play()).toEqual([]);
    expect(game.update(1000 + countdownMs, false)).toBe(true);
    expect(game.update(1000 + countdownMs + 16, false)).toBe(false);
    expect(game.isPlaying).toBe(true);
  });

  it('plays one tick for every input, at the pace of an online match', () => {
    const solo = new Solo();
    solo.run(countdownMs + 100);
    const before = solo.client.state().tick;
    solo.run(10_000);
    expect(Math.abs(solo.client.state().tick - before - 10 * TICK_RATE)).toBeLessThanOrEqual(1);
  });

  it('stands still while it is paused, and gives time to get ready again', () => {
    const solo = new Solo();
    solo.controls.dir = Dir.Up;
    solo.run(countdownMs + 300);
    solo.isPaused = true;
    solo.frame();
    const { tick, motion } = solo.client.state();
    solo.run(60_000);
    expect(solo.client.state()).toMatchObject({ tick, motion });
    expect(solo.game.goesOnAt).toBeNull();

    solo.isPaused = false;
    solo.frame();
    expect(solo.game.goesOnAt! - solo.now).toBe(2000);
    solo.run(1900);
    expect(solo.client.state().tick).toBe(tick);
    solo.run(300);
    expect(solo.client.state().tick).toBeGreaterThan(tick);
  });

  it('can be paused during the countdown', () => {
    const solo = new Solo();
    solo.run(1000);
    solo.isPaused = true;
    solo.run(countdownMs * 2);
    expect(solo.game.isPlaying).toBe(false);
    solo.isPaused = false;
    solo.run(2100);
    expect(solo.game.isPlaying).toBe(true);
  });

  it('reports each result once, counts the series, and changes the arena', () => {
    const solo = new Solo();
    const arenas = [solo.client.match.map.id];
    for (let match = 1; match <= 3; match++) {
      // The quickest way to lose is to stand on one's own bombs.
      solo.controls.bomb = true;
      let result: MatchResult | null = null;
      while (!result) result = solo.frame();
      expect(result).toMatchObject({ winner: 1, reason: 'elimination' });
      expect(solo.game.series).toEqual({ wins: [0, match], draws: 0 });
      expect(solo.frame()).toBeNull();
      expect(solo.game.isPlaying).toBe(false);
      solo.begin();
      const { id } = solo.client.match.map;
      expect(id).not.toBe(arenas.at(-1));
      arenas.push(id);
    }
  });

  it.each([30, 60, 144])('shows the own player evenly and without delay at %i frames a second', (fps) => {
    const solo = new Solo(fps);
    solo.run(countdownMs + 200);
    solo.controls.dir = Dir.Up;
    solo.run(120);
    const steps: number[] = [];
    let before = solo.shownRow;
    solo.run(330, () => {
      steps.push(before - solo.shownRow);
      before = solo.shownRow;
      // Never further behind than what a player walks in one tick.
      expect(Math.abs(solo.shownRow - solo.realRow)).toBeLessThan((DEFAULT_RULES.baseSpeed / TICK_RATE) * 1.05);
    });
    const even = DEFAULT_RULES.baseSpeed / fps;
    for (const step of steps) expect(Math.abs(step - even)).toBeLessThan(even * 0.1);
  });
});
