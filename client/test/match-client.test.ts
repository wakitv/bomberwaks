import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RULES,
  Dir,
  POSITION_SCALE,
  TICK_MS,
  parseInput,
  type GameEvent,
  type GameRules,
  type InputWire,
  type PlayerSlot,
  type Snapshot,
} from '@bomberwaks/shared';
import { GameSimulation } from '../../server/src/GameSimulation';
import { LAYOUTS, buildArena } from '../../server/src/MapGenerator';
import { seededRandom } from '../../server/src/random';
import { Directions } from '../src/controls/Directions';
import { MatchClient, type ControlSample, type ShownBomb } from '../src/multiplayer/MatchClient';

const FRAME_MS = 1000 / 60;

/** The real server simulation and two real clients, joined by a slow and uneven network. */
class Network {
  now = 0;
  readonly sim: GameSimulation;
  readonly clients: [MatchClient, MatchClient];
  readonly controls: [ControlSample, ControlSample] = [
    { dir: Dir.None, alt: Dir.None, bomb: false },
    { dir: Dir.None, alt: Dir.None, bomb: false },
  ];
  readonly events: [GameEvent[], GameEvent[]] = [[], []];
  readonly early: [ShownBomb[], ShownBomb[]] = [[], []];
  private readonly toServer: { at: number; slot: PlayerSlot; input: InputWire }[] = [];
  private readonly toClient: [{ at: number; snapshot: Snapshot }[], { at: number; snapshot: Snapshot }[]] = [[], []];
  private nextTick = 0;
  private readonly random = seededRandom(3);

  constructor(
    private readonly latency: number,
    private readonly jitter: number,
    rules: Partial<GameRules> = {},
  ) {
    this.sim = new GameSimulation({
      matchId: 'm',
      players: [{ playerId: 'a', name: 'A' }, { playerId: 'b', name: 'B' }],
      rules: { ...DEFAULT_RULES, ...rules },
      arena: buildArena(LAYOUTS[0]!, seededRandom(5)),
      random: seededRandom(5),
    });
    const client = (slot: PlayerSlot): MatchClient =>
      new MatchClient(this.sim.state(), slot, {
        sample: () => {
          const sample = { ...this.controls[slot] };
          this.controls[slot].bomb = false;
          return sample;
        },
        send: (input) => {
          const last = this.toServer.findLast((message) => message.slot === slot);
          this.toServer.push({ at: Math.max(last?.at ?? 0, this.arrival()), slot, input: JSON.parse(JSON.stringify(input)) as InputWire });
        },
        onEvent: (event) => this.events[slot].push(event),
        onPredictedBomb: (bomb) => this.early[slot].push(bomb),
      });
    this.clients = [client(0), client(1)];
    for (const each of this.clients) each.setRunning(true, 0);
  }

  private arrival(): number {
    return this.now + this.latency + this.random() * this.jitter;
  }

  /** Runs for some time. `onFrame` is called after both clients have drawn. */
  run(ms: number, onFrame?: () => void): void {
    const end = this.now + ms;
    while (this.now < end) {
      this.now += FRAME_MS;
      while (this.nextTick <= this.now) {
        this.nextTick += TICK_MS;
        for (let i = 0; i < this.toServer.length; i++) {
          const message = this.toServer[i]!;
          if (message.at > this.now) continue;
          this.sim.enqueueInput(message.slot, parseInput(message.input)!);
          this.toServer.splice(i--, 1);
        }
        const snapshot = JSON.parse(JSON.stringify(this.sim.step())) as Snapshot;
        for (const slot of [0, 1] as const) {
          const queue = this.toClient[slot];
          queue.push({ at: Math.max(queue.at(-1)?.at ?? 0, this.arrival()), snapshot });
        }
      }
      for (const slot of [0, 1] as const) {
        const queue = this.toClient[slot];
        while (queue[0] && queue[0].at <= this.now) this.clients[slot].receive(structuredClone(queue.shift()!.snapshot), this.now);
        this.clients[slot].update(this.now);
      }
      onFrame?.();
    }
  }

  shown(viewer: PlayerSlot, slot: PlayerSlot): { x: number; y: number } {
    return this.clients[viewer].pose(slot, this.now);
  }

  real(slot: PlayerSlot): { x: number; y: number } {
    const [x, y] = this.sim.state().motion[slot];
    return { x: x / POSITION_SCALE, y: y / POSITION_SCALE };
  }
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

describe('our own player', () => {
  it('reacts at once, whatever the delay', () => {
    const net = new Network(200, 0);
    net.run(600);
    const start = net.shown(0, 0);
    net.controls[0].dir = Dir.Up;
    net.run(70);
    expect(distance(net.shown(0, 0), start)).toBeGreaterThan(0.05);
    expect(distance(net.real(0), start)).toBe(0);
  });

  it.each([
    [0, 0],
    [60, 25],
    [150, 60],
  ])('ends up exactly where the server says after random play (%i ms, jitter %i ms)', (latency, jitter) => {
    const net = new Network(latency, jitter, { startingLives: 1000, padFirstSpawnMs: 1000 });
    const random = seededRandom(latency + 1);
    let biggestStep = 0;
    let before = net.shown(0, 0);
    for (let i = 0; i < 60; i++) {
      for (const slot of [0, 1] as const) {
        net.controls[slot].dir = Math.floor(random() * 5) as Dir;
        net.controls[slot].alt = Math.floor(random() * 5) as Dir;
        net.controls[slot].bomb = random() < 0.3;
      }
      net.run(80 + random() * 400, () => {
        const shown = net.shown(0, 0);
        biggestStep = Math.max(biggestStep, distance(shown, before));
        before = shown;
      });
    }
    for (const slot of [0, 1] as const) net.controls[slot].dir = net.controls[slot].alt = Dir.None;
    net.run(1500);
    for (const viewer of [0, 1] as const) {
      expect(distance(net.shown(viewer, 0), net.real(0))).toBeLessThan(0.002);
      expect(distance(net.shown(viewer, 1), net.real(1))).toBeLessThan(0.002);
    }
    // At most 5.85 tiles a second is 0.1 a frame. Corrections may add a little.
    expect(biggestStep).toBeLessThan(0.3);
    expect(net.events[0]).toEqual(net.events[1]);
  });
});

describe('bombs', () => {
  it('appear when the button is pressed, and become the real bomb without a duplicate', () => {
    const net = new Network(150, 0);
    net.run(600);
    net.controls[0].bomb = true;
    net.run(60);
    expect(net.early[0]).toHaveLength(1);
    expect(net.clients[0].shownBombs).toMatchObject([{ id: null, owner: 0, col: 0, row: 10 }]);
    expect(net.clients[1].shownBombs).toEqual([]);
    net.run(500);
    for (const client of net.clients) expect(client.shownBombs).toMatchObject([{ id: 1, owner: 0, col: 0, row: 10 }]);
    expect(net.early[0]).toHaveLength(1);
    net.run(3000);
    for (const client of net.clients) expect(client.shownBombs).toEqual([]);
  });

  it('are not shown beyond the inventory limit', () => {
    const net = new Network(150, 0);
    net.run(400);
    net.controls[0].bomb = true;
    net.run(100);
    net.controls[0].dir = Dir.Up;
    net.run(500);
    net.controls[0].bomb = true;
    net.run(100);
    expect(net.early[0]).toHaveLength(1);
  });
});

describe('the opponent', () => {
  it('moves evenly although snapshots arrive unevenly', () => {
    const net = new Network(80, 50);
    net.controls[1].dir = Dir.Down;
    net.run(400);
    // Back and forth along the open lane, to have something to watch for a while.
    let steps: number[] = [];
    let before = net.shown(0, 1);
    const watch = (): void => {
      const shown = net.shown(0, 1);
      steps.push(distance(shown, before));
      before = shown;
    };
    for (let i = 0; i < 8; i++) {
      net.controls[1].dir = i % 2 === 0 ? Dir.Up : Dir.Down;
      net.run(250, i > 3 ? watch : undefined);
      if (i === 3) before = net.shown(0, 1);
    }
    steps = steps.filter((step) => step > 0.001);
    // 3.6 tiles a second is 0.06 per frame.
    expect(steps.length).toBeGreaterThan(20);
    expect(Math.max(...steps)).toBeLessThan(0.13);
  });
});

describe('the clock', () => {
  it('never runs backwards and stays close to the server', () => {
    const net = new Network(60, 40);
    let last = 0;
    net.run(4000, () => {
      expect(net.clients[0].clock).toBeGreaterThanOrEqual(last);
      last = net.clients[0].clock;
    });
    expect(net.sim.clock - last).toBeGreaterThan(30);
    expect(net.sim.clock - last).toBeLessThan(180);
  });
});

describe('directions', () => {
  it('prefers the newest key, remembers the older one, and keeps quick taps', () => {
    const keys = new Directions();
    keys.press(Dir.Up);
    keys.press(Dir.Right);
    expect(keys.sample()).toEqual({ dir: Dir.Right, alt: Dir.Up });
    keys.release(Dir.Right);
    expect(keys.sample()).toEqual({ dir: Dir.Up, alt: Dir.None });
    keys.release(Dir.Up);
    keys.press(Dir.Left);
    keys.release(Dir.Left);
    expect(keys.sample()).toEqual({ dir: Dir.Left, alt: Dir.None });
    expect(keys.sample()).toEqual({ dir: Dir.None, alt: Dir.None });
  });
});
