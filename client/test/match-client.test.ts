import { describe, expect, it } from 'vitest';
import {
  CHARACTERS,
  Cell,
  DEFAULT_RULES,
  Dir,
  GameSimulation,
  LAYOUTS,
  PLACES,
  POSITION_SCALE,
  TICK_MS,
  blastCells,
  buildArena,
  modeOf,
  parseInput,
  seededRandom,
  slotsOf,
  type CharacterId,
  type GameEvent,
  type GameRules,
  type InputWire,
  type MatchPlayerInfo,
  type PerPlayer,
  type PlaceId,
  type PlayerSlot,
  type Snapshot,
} from '@bomberwaks/shared';
import { Directions } from '../src/controls/Directions';
import { MatchClient, type ControlSample, type ShownBomb } from '../src/multiplayer/MatchClient';

const FRAME_MS = 1000 / 60;

/** The real server simulation and a real client for everyone, joined by a slow and uneven network. */
class Network {
  now = 0;
  readonly sim: GameSimulation;
  readonly slots: readonly PlayerSlot[];
  readonly clients: PerPlayer<MatchClient>;
  readonly controls: PerPlayer<ControlSample>;
  readonly events: PerPlayer<GameEvent[]>;
  readonly early: PerPlayer<ShownBomb[]>;
  readonly earlyAbilities: PerPlayer<number>;
  /** Crates that are shown as broken before the server has said so. */
  readonly brokenEarly: PerPlayer<Set<number>>;
  private readonly toServer: { at: number; slot: PlayerSlot; input: InputWire }[] = [];
  private readonly toClient: PerPlayer<{ at: number; snapshot: Snapshot }[]>;
  /** Until when nothing gets through on the line of each player, in either direction. */
  private readonly deadUntil: PerPlayer<number>;
  private nextTick = 0;
  private readonly random = seededRandom(3);

  constructor(
    private readonly latency: number,
    private readonly jitter: number,
    rules: Partial<GameRules> = {},
    characters: readonly CharacterId[] = ['tiger', 'panda'],
    place: PlaceId = 'snow',
    change: (cells: Cell[], cols: number) => Cell[] = (cells) => cells,
  ) {
    this.slots = slotsOf(characters);
    const each = <T>(make: () => T): PerPlayer<T> => characters.map(make) as unknown as PerPlayer<T>;
    this.controls = each(() => ({ dir: Dir.None, alt: Dir.None, bomb: false, ability: false }));
    [this.events, this.early, this.brokenEarly, this.toClient] = [each(() => []), each(() => []), each(() => new Set<number>()), each(() => [])];
    [this.earlyAbilities, this.deadUntil] = [each(() => 0), each(() => 0)];
    const layout = LAYOUTS.find(({ mode }) => mode === modeOf(characters))!;
    const arena = buildArena(layout, seededRandom(5), place);
    this.sim = new GameSimulation({
      matchId: 'm',
      players: characters.map((character, slot) => ({ playerId: 'abcd'[slot]!, name: 'ABCD'[slot]!, character, isBot: false })) as unknown as PerPlayer<MatchPlayerInfo>,
      rules: { ...DEFAULT_RULES, ...rules },
      arena: { ...arena, map: { ...arena.map, cells: change([...arena.map.cells], arena.map.cols) } },
      random: seededRandom(5),
    });
    const client = (slot: PlayerSlot): MatchClient =>
      new MatchClient(this.sim.state(), slot, {
        sample: () => {
          const sample = { ...this.controls[slot] };
          this.controls[slot].bomb = this.controls[slot].ability = false;
          return sample;
        },
        send: (input) => {
          const last = this.toServer.findLast((message) => message.slot === slot);
          this.toServer.push({ at: Math.max(last?.at ?? 0, this.arrival(slot)), slot, input: JSON.parse(JSON.stringify(input)) as InputWire });
        },
        onEvent: (event) => this.events[slot].push(event),
        onPredictedBomb: (bomb) => this.early[slot].push(bomb),
        onPredictedAbility: () => this.earlyAbilities[slot]++,
        onPredictedSmash: (index) => this.brokenEarly[slot].add(index),
        onSmashRevoked: (index) => this.brokenEarly[slot].delete(index),
      });
    this.clients = this.slots.map(client) as unknown as PerPlayer<MatchClient>;
    for (const one of this.clients) one.setRunning(true, 0);
  }

  private arrival(slot: PlayerSlot): number {
    return Math.max(this.deadUntil[slot], this.now + this.latency + this.random() * this.jitter);
  }

  /** The signal is gone for a while. Afterwards, everything arrives at once. */
  silence(slot: PlayerSlot, ms: number): void {
    this.deadUntil[slot] = Math.max(this.deadUntil[slot], this.now + ms);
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
        for (const slot of this.slots) {
          const queue = this.toClient[slot];
          queue.push({ at: Math.max(queue.at(-1)?.at ?? 0, this.arrival(slot)), snapshot });
        }
      }
      for (const slot of this.slots) {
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

describe('turning', () => {
  /** No crates, and a pillar on every second tile of every second row. */
  const pillars = (cells: Cell[], cols: number): Cell[] => cells.map((_, i) => (i % cols % 2 === 1 && Math.floor(i / cols) % 2 === 1 ? Cell.Wall : Cell.Floor));

  /** Runs along a row, lets go, and presses the turn a moment later. Returns how far that led into the next column. */
  function turn(runMs: number, gapMs: number): number {
    const net = new Network(60, 30, {}, ['tiger', 'panda'], 'lanterns', pillars);
    const me = net.controls[0];
    const start = net.shown(0, 0).y;
    me.dir = Dir.Right;
    net.run(runMs);
    me.dir = Dir.None;
    if (gapMs > 0) net.run(gapMs);
    me.dir = Dir.Up;
    net.run(1000);
    const shown = net.shown(0, 0).y;
    me.dir = Dir.None;
    net.run(400);
    expect(net.clients[0].pose(0, net.now)).toMatchObject(net.real(0));
    return start - shown;
  }

  it('works wherever it is pressed, also when the old direction was let go of too early', () => {
    const missed: string[] = [];
    for (const gap of [0, 50]) for (let run = 300; run < 1500; run += 33) if (turn(run, gap) < 1) missed.push(`${run} ms, then ${gap} ms`);
    expect(missed).toEqual([]);
  });

  it('never leads on along a wall where there is no turn', () => {
    const net = new Network(60, 30, {}, ['tiger', 'panda'], 'lanterns', (cells, cols) => cells.map((_, i) => (Math.floor(i / cols) % 2 === 1 ? Cell.Wall : Cell.Floor)));
    const me = net.controls[0];
    me.dir = Dir.Right;
    net.run(700);
    me.dir = Dir.Up;
    net.run(100);
    const { x } = net.shown(0, 0);
    net.run(300);
    expect(net.shown(0, 0).x).toBeCloseTo(x, 5);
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

describe('the marks on the floor', () => {
  it('show exactly the tiles that burn, and when', () => {
    const net = new Network(0, 0);
    net.run(400);
    net.controls[0].bomb = true;
    net.run(400);
    const [client] = net.clients;
    const threats = client.threats;
    const [bomb] = client.shownBombs;
    expect(new Set(threats.map(({ at }) => at))).toEqual(new Set([bomb!.detonatesAt]));
    net.run(3500);
    const blast = net.events[0].find((event) => event.type === 'explosion')!.blasts[0]!;
    const names = (tiles: readonly { col: number; row: number }[]): string[] => tiles.map(({ col, row }) => `${col} ${row}`).sort();
    expect(names(threats)).toEqual(names(blastCells(blast)));
    expect(client.threats).toEqual([]);
  });

  it('count a bomb in the fire of another one as part of it', () => {
    const net = new Network(0, 0, { startingBombs: 2 });
    net.run(400);
    net.controls[0].bomb = true;
    net.run(200);
    net.controls[0].dir = Dir.Up;
    net.run(400);
    net.controls[0].bomb = true;
    net.run(200);
    const { shownBombs, threats } = net.clients[0];
    expect(shownBombs).toHaveLength(2);
    const [first, second] = shownBombs.map(({ detonatesAt }) => detonatesAt);
    expect(first).not.toBe(second);
    expect(new Set(threats.map(({ at }) => at))).toEqual(new Set([Math.min(first!, second!)]));
  });
});

describe('abilities', () => {
  /** Ready every other second, so that they get into each other's way as often as possible. */
  const HASTY: Partial<GameRules> = {
    startingLives: 1000,
    startingBombs: 2,
    firstAbilityMs: 0,
    abilities: Object.fromEntries(
      CHARACTERS.map((id) => [id, { ...DEFAULT_RULES.abilities[id], cooldownMs: 1500, ...(id === 'panda' && { reach: 20 }) }]),
    ) as unknown as GameRules['abilities'],
  };

  const LINES: [string, latency: number, jitter: number, gap: number][] = [
    ['a slow line', 90, 40, 0],
    ['a line that keeps breaking off', 150, 100, 1500],
  ];
  it.each(LINES.flatMap((line) => CHARACTERS.map((character) => [...line, character] as const)))('leave no difference between the page and the server over %s (%i ms, jitter %i ms, gaps up to %i ms, %s)', (_, latency, jitter, gap, character) => {
    const other = CHARACTERS[(CHARACTERS.indexOf(character) + 3) % CHARACTERS.length]!;
    const net = new Network(latency, jitter, HASTY, [character, other]);
    const random = seededRandom(character.length * 31);
    for (let i = 0; i < 90; i++) {
      for (const slot of [0, 1] as const) {
        net.controls[slot].dir = Math.floor(random() * 5) as Dir;
        net.controls[slot].alt = Math.floor(random() * 5) as Dir;
        net.controls[slot].bomb = random() < 0.3;
        net.controls[slot].ability = random() < 0.5;
        if (gap > 0 && random() < 0.12) net.silence(slot, random() * gap);
      }
      net.run(80 + random() * 300);
    }
    // Until the last bomb has gone off, and everyone has heard of it.
    for (const slot of [0, 1] as const) net.controls[slot].dir = net.controls[slot].alt = Dir.None;
    net.run(4000);
    expect(net.events[0].filter((event) => event.type === 'ability-used' && event.slot === 0).length).toBeGreaterThan(3);
    const real = net.sim.state();
    for (const viewer of [0, 1] as const) {
      const shown = net.clients[viewer].state();
      for (const slot of [0, 1] as const) expect(distance(net.shown(viewer, slot), net.real(slot))).toBeLessThan(0.002);
      expect(shown.map.cells).toEqual(real.map.cells);
      expect(shown.stats).toEqual(real.stats);
      for (const index of net.brokenEarly[viewer]) expect(real.map.cells[index]).toBe(Cell.Floor);
    }
  });

  it('start when the button is pressed, whatever the delay', () => {
    const net = new Network(200, 0, HASTY, ['alien', 'panda']);
    net.run(600);
    net.controls[0].dir = Dir.Up;
    net.run(40);
    net.controls[0].ability = true;
    net.controls[0].dir = Dir.None;
    net.run(70);
    expect(net.earlyAbilities[0]).toBe(1);
    expect(distance(net.shown(0, 0), net.real(0))).toBeGreaterThan(1.5);
    expect(net.clients[0].ability(0)).toMatchObject({ usable: false, cooldown: 1500 });
    // The answer changes nothing on the screen.
    const { x, y } = net.shown(0, 0);
    net.run(1000, () => expect(net.shown(0, 0)).toMatchObject({ x, y }));
    expect(net.real(0)).toEqual({ x, y });
    expect(net.earlyAbilities[0]).toBe(1);
  });

  it('take an alien from one place to the other without showing it in between', () => {
    const net = new Network(60, 20, HASTY, ['alien', 'panda']);
    net.run(600);
    const start = net.real(0);
    net.controls[0].dir = Dir.Up;
    net.run(40);
    net.controls[0].dir = Dir.None;
    net.controls[0].ability = true;
    const seen: number[] = [];
    net.run(800, () => {
      for (const viewer of [0, 1] as const) seen.push(distance(net.shown(viewer, 0), start));
    });
    const jump = distance(net.real(0), start);
    expect(jump).toBeGreaterThan(1.5);
    for (const way of seen) expect(Math.min(way, jump - way)).toBeLessThan(0.25);
  });

  it.each([0, 150])('speed a tiger up and slow it down again without a jerk (%i ms)', (latency) => {
    const net = new Network(latency, 0, { ...HASTY, startingBombs: 0 }, ['tiger', 'panda']);
    net.run(700);
    net.controls[0].ability = true;
    const steps: number[] = [];
    let before = net.shown(0, 0);
    for (let i = 0; i < 24; i++) {
      net.controls[0].dir = i % 2 === 0 ? Dir.Up : Dir.Down;
      net.run(170, () => {
        steps.push(distance(net.shown(0, 0), before));
        before = net.shown(0, 0);
      });
    }
    const fastest = (DEFAULT_RULES.baseSpeed + DEFAULT_RULES.sprintBonus) / 60;
    expect(Math.max(...steps)).toBeGreaterThan(fastest * 0.98);
    expect(Math.max(...steps)).toBeLessThan(fastest * 1.05);
  });

  /** Up from the corner, where there are a few free tiles and then crates. */
  function charge(net: Network): void {
    net.run(900);
    net.controls[0].dir = Dir.Up;
    net.run(40);
    net.controls[0].dir = Dir.None;
    net.controls[0].ability = true;
  }

  it('let a rhino through the crates it breaks, before the server has answered', () => {
    const net = new Network(200, 0, HASTY, ['rhino', 'panda']);
    charge(net);
    const before = net.sim.state().map.cells;
    net.run(350);
    const [first] = net.brokenEarly[0];
    expect([before[first!], net.sim.state().map.cells[first!]]).toEqual([Cell.Crate, Cell.Crate]);
    net.run(800);
    expect(net.brokenEarly[0].size).toBeGreaterThan(1);
    for (const index of net.brokenEarly[0]) expect([before[index], net.sim.state().map.cells[index]]).toEqual([Cell.Crate, Cell.Floor]);
  });

  it('put a crate back that was broken by mistake', () => {
    const net = new Network(300, 0, HASTY, ['rhino', 'panda']);
    charge(net);
    // There is a bomb in the way that the page has not heard of yet.
    net.sim['collision'].addBomb(0, 9);
    net.run(450);
    expect(net.brokenEarly[0].size).toBeGreaterThan(0);
    net.run(800);
    expect(net.brokenEarly[0].size).toBe(0);
    expect(net.clients[0].state().map.cells).toEqual(net.sim.state().map.cells);
    expect(distance(net.shown(0, 0), net.real(0))).toBeLessThan(0.002);
  });
});

describe('the specials of the places', () => {
  it.each(PLACES)('are the same for the page and the server: %s', (place) => {
    const net = new Network(90, 30, { startingLives: 1000 }, ['tiger', 'rhino'], place);
    // Without crates, so that everyone gets everywhere.
    for (const cells of [net.sim['collision'].cells, ...net.clients.map((client) => client['cells'])]) {
      cells.forEach((cell, index) => {
        if (cell === Cell.Crate) cells[index] = Cell.Floor;
      });
    }
    const { ground, cols } = net.sim.state().map;
    const random = seededRandom(8);
    let [special, jumps] = [0, 0];
    let before = net.shown(0, 0);
    for (let i = 0; i < 140; i++) {
      for (const slot of net.slots) {
        net.controls[slot].dir = Math.floor(random() * 5) as Dir;
        net.controls[slot].alt = Math.floor(random() * 5) as Dir;
      }
      net.run(100 + random() * 900, () => {
        const shown = net.shown(0, 0);
        const step = distance(shown, before);
        // Either a normal step, or all the way to the other side. Never through the middle.
        if (step > 8) jumps++;
        else expect(step).toBeLessThan(0.35);
        if (ground[Math.round(shown.y) * cols + Math.round(shown.x)]) special++;
        before = shown;
      });
    }
    for (const slot of net.slots) net.controls[slot].dir = net.controls[slot].alt = Dir.None;
    net.run(1500);
    for (const viewer of net.slots) for (const slot of net.slots) expect(distance(net.shown(viewer, slot), net.real(slot))).toBeLessThan(0.002);
    if (place === 'lanterns') expect([special, jumps > 0]).toEqual([0, true]);
    else expect([special > 100, jumps]).toEqual([true, 0]);
  });
});

describe('a bad line', () => {
  it.each([0, 60, 150, 300])('never makes a bomb go off sooner than it looks (%i ms)', (latency) => {
    /** Walks away from an own bomb and steps out of its reach at some time before the fuse has burned down. */
    const livesAfter = (margin: number): number => {
      const net = new Network(latency, 0, { startingLives: 3, startingRange: 1 });
      const [client] = net.clients;
      net.run(1500);
      net.controls[0].bomb = true;
      net.run(50);
      // Up by one tile, still in its reach. The next tile is safe.
      net.controls[0].dir = Dir.Up;
      while (net.shown(0, 0).y > 9.02) net.run(FRAME_MS);
      net.controls[0].dir = Dir.None;
      const { detonatesAt } = client.shownBombs[0]!;
      // Half a tile, until it counts as being on the next one.
      const way = (0.52 / DEFAULT_RULES.baseSpeed) * 1000;
      while (client.ownClock < detonatesAt - margin - way) net.run(FRAME_MS);
      net.controls[0].dir = Dir.Up;
      net.run(3000);
      expect(net.events[0].filter(({ type }) => type === 'explosion')).toHaveLength(1);
      return net.sim.state().stats[0].lives;
    };
    expect(livesAfter(40)).toBe(3);
    // Somebody may stand in the fire for a tenth of a second, but not for longer.
    expect(livesAfter(-DEFAULT_RULES.hitGraceMs - 80)).toBe(2);
  });

  it('shows the fuse of an own bomb without a jump when the server confirms it', () => {
    const net = new Network(200, 0);
    const [client] = net.clients;
    net.run(1500);
    net.controls[0].bomb = true;
    net.run(2 * FRAME_MS + TICK_MS);
    let before = client.shownBombs[0]!.detonatesAt - client.ownClock;
    expect(before).toBeGreaterThan(DEFAULT_RULES.fuseMs - 90);
    net.run(1500, () => {
      const left = client.shownBombs[0]!.detonatesAt - client.ownClock;
      expect(Math.abs(before - left - FRAME_MS)).toBeLessThan(15);
      before = left;
    });
    expect(client.shownBombs[0]!.id).toBe(1);
  });

  it('makes our player stand still while nothing arrives, close to where the server has them', () => {
    const net = new Network(60, 10, { startingBombs: 0 });
    const [client, other] = net.clients;
    net.run(1000);
    expect(client.signalAt(net.now, 120)).toBe('good');
    net.silence(0, 2500);
    net.controls[0].dir = Dir.Up;
    net.run(800);
    expect(client.signalAt(net.now, 120)).toBe('lost');
    expect(client.pose(0, net.now).speed).toBe(0);
    const stopped = net.shown(0, 0);
    // Pressed in vain, and forgotten when the signal is back.
    net.controls[0] = { dir: Dir.Down, alt: Dir.None, bomb: false, ability: true };
    net.run(300);
    net.controls[0].dir = Dir.None;
    net.run(1300, () => expect(net.shown(0, 0)).toEqual(stopped));
    expect(other.isSilent(0, net.now)).toBe(true);
    expect(client.isSilent(1, net.now)).toBe(false);

    let furthest = 0;
    net.run(1500, () => (furthest = Math.max(furthest, distance(net.shown(0, 0), stopped))));
    expect(client.signalAt(net.now, 120)).toBe('weak');
    expect(other.isSilent(0, net.now)).toBe(false);
    expect(net.earlyAbilities[0]).toBe(0);
    // The server only makes up for the last half second, so the first steps do not count.
    expect(furthest).toBeLessThan(1.4);
    expect(distance(net.shown(0, 0), net.real(0))).toBeLessThan(0.002);
    // And everything works as before.
    net.controls[0].dir = net.real(0).y > 9 ? Dir.Up : Dir.Down;
    net.run(100);
    expect(client.pose(0, net.now).speed).toBeGreaterThan(3);
  });

  it('does not matter when the page itself was held up', () => {
    const net = new Network(0, 0);
    const [client] = net.clients;
    net.run(1000);
    client.update(net.now + 2000);
    expect(client.signalAt(net.now + 2000, 40)).toBe('good');
  });

  it('keeps what burns until it is out, also for someone who looks again later', () => {
    const net = new Network(60, 0, { firstAbilityMs: 0 }, ['dragon', 'panda']);
    const [client] = net.clients;
    net.run(1000);
    net.controls[0].dir = Dir.Up;
    net.run(40);
    net.controls[0] = { dir: Dir.None, alt: Dir.None, bomb: false, ability: true };
    net.run(DEFAULT_RULES.abilities.dragon.activeMs + 250);
    expect(client.fires).toMatchObject([{ isBreath: true, owner: 0 }]);
    expect(client.state().blasts).toEqual(client.fires);
    net.run(DEFAULT_RULES.breathMs);
    expect(client.fires).toEqual([]);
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

  it.each([150, 300, 450])('hurries after the line was dead for %i ms, instead of jumping', (ms) => {
    const net = new Network(80, 50, { startingLives: 1000, padFirstSpawnMs: 100_000 });
    net.run(1000);
    let largest = 0;
    let before = net.shown(0, 1);
    for (let i = 0; i < 24; i++) {
      net.controls[1].dir = i % 2 === 0 ? Dir.Up : Dir.Down;
      if (i % 6 === 2) net.silence(0, ms);
      net.run(250, () => {
        const shown = net.shown(0, 1);
        largest = Math.max(largest, distance(shown, before));
        before = shown;
      });
    }
    // Twice as fast as walking, and some more on ice.
    expect(largest).toBeGreaterThan(0.05);
    expect(largest).toBeLessThan(0.2);
    net.controls[1].dir = Dir.None;
    net.run(1500);
    expect(distance(net.shown(0, 1), net.real(1))).toBeLessThan(0.001);
  });
});

describe('an opponent during a gap', () => {
  const open = (cells: Cell[]): Cell[] => cells.map((cell) => (cell === Cell.Crate ? Cell.Floor : cell));
  /** Player 2 walks up from the corner at the bottom right. */
  const walking = (): Network => {
    const net = new Network(40, 10, {}, ['lion', 'panda'], 'lanterns', open);
    net.run(1000);
    net.controls[1].dir = Dir.Down;
    net.run(700);
    return net;
  };

  it('goes on walking, and does not have to rush afterwards', () => {
    const net = walking();
    let before = net.shown(0, 1);
    const speeds: number[] = [];
    net.silence(0, 280);
    net.run(700, () => {
      const shown = net.shown(0, 1);
      speeds.push((distance(shown, before) / FRAME_MS) * 1000);
      before = shown;
    });
    expect(Math.min(...speeds)).toBeGreaterThan(DEFAULT_RULES.baseSpeed * 0.8);
    expect(Math.max(...speeds)).toBeLessThan(DEFAULT_RULES.baseSpeed * 1.3);
  });

  it('comes back without a jump if they did something else', () => {
    const net = walking();
    let before = net.shown(0, 1);
    let biggest = 0;
    net.silence(0, 300);
    net.controls[1].dir = Dir.None;
    net.run(1500, () => {
      const shown = net.shown(0, 1);
      biggest = Math.max(biggest, distance(shown, before));
      before = shown;
    });
    expect(biggest).toBeLessThan(0.25);
    expect(distance(net.shown(0, 1), net.real(1))).toBeLessThan(0.01);
  });

  it('never walks into a wall, and stops when nothing comes for long', () => {
    const net = walking();
    const from = net.shown(0, 1);
    net.silence(0, 2000);
    net.run(1900, () => {
      const { x, y } = net.shown(0, 1);
      expect(x).toBeCloseTo(12, 5);
      expect(y).toBeLessThanOrEqual(10.001);
    });
    expect(distance(net.shown(0, 1), from)).toBeLessThan(2.5);
  });
});

describe('a squad', () => {
  it('sees the same everywhere after random play over uneven lines', () => {
    const net = new Network(70, 40, { startingLives: 1000 }, ['rhino', 'gorilla', 'alien', 'lion']);
    const random = seededRandom(21);
    for (let i = 0; i < 60; i++) {
      for (const slot of net.slots) {
        net.controls[slot].dir = Math.floor(random() * 5) as Dir;
        net.controls[slot].alt = Math.floor(random() * 5) as Dir;
        net.controls[slot].bomb = random() < 0.3;
        net.controls[slot].ability = random() < 0.4;
      }
      net.run(80 + random() * 300);
    }
    for (const slot of net.slots) net.controls[slot].dir = net.controls[slot].alt = Dir.None;
    net.run(4500);
    const real = net.sim.state();
    for (const viewer of net.slots) {
      for (const slot of net.slots) expect(distance(net.shown(viewer, slot), net.real(slot))).toBeLessThan(0.002);
      expect(net.clients[viewer].state().map.cells).toEqual(real.map.cells);
      expect(net.clients[viewer].state().stats).toEqual(real.stats);
      expect(net.events[viewer]).toEqual(net.events[0]);
    }
  });

  it('goes on after someone has left, and only the others count as opponents', () => {
    const net = new Network(60, 0, {}, ['tiger', 'panda', 'cat', 'dog']);
    net.run(500);
    const [client] = net.clients;
    expect(client.opponents).toEqual([1, 2, 3]);
    expect(client.isSilent(2, net.now)).toBe(false);
    net.silence(2, 1500);
    net.run(1200);
    expect([1, 2, 3].map((slot) => client.isSilent(slot as PlayerSlot, net.now))).toEqual([false, true, false]);
    net.sim.withdraw([2]);
    net.run(400);
    expect(client.opponents).toEqual([1, 3]);
    expect([...client.left]).toEqual([2]);
    expect(client.isSilent(2, net.now)).toBe(false);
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
