import {
  Cell,
  DEFAULT_RULES,
  Dir,
  GameSimulation,
  GRID_COLS,
  GRID_ROWS,
  POSITION_SCALE,
  TICK_RATE,
  cellIndex,
  seededRandom,
  type Arena,
  type CharacterId,
  type GameEvent,
  type GameRules,
  type GridPos,
  type MotionWire,
  type Pair,
  type PlayerSlot,
  type PowerUpKind,
  type Snapshot,
} from '../src';

/** Draws an arena from text: # wall, o crate, anything else floor. Missing tiles are floor. */
export function arenaFrom(
  picture: string[] = [],
  options: { spawns?: [GridPos, GridPos]; drops?: [GridPos, PowerUpKind][]; pads?: GridPos[] } = {},
): Arena {
  const cells: Cell[] = new Array(GRID_COLS * GRID_ROWS).fill(Cell.Floor);
  picture.forEach((line, row) =>
    [...line].forEach((symbol, col) => {
      if (symbol === '#') cells[cellIndex(col, row)] = Cell.Wall;
      if (symbol === 'o') cells[cellIndex(col, row)] = Cell.Crate;
    }),
  );
  return {
    map: {
      id: 'test',
      name: 'Test',
      cols: GRID_COLS,
      rows: GRID_ROWS,
      cells,
      spawns: options.spawns ?? [{ col: 0, row: 10 }, { col: 12, row: 0 }],
      pads: options.pads ?? [],
    },
    drops: new Map((options.drops ?? []).map(([pos, kind]) => [cellIndex(pos.col, pos.row), kind])),
  };
}

/** Drives a simulation the way two connected clients would. */
export class TestMatch {
  readonly sim: GameSimulation;
  readonly events: GameEvent[] = [];
  last!: Snapshot;
  private readonly held: [Dir, Dir] = [Dir.None, Dir.None];
  private readonly pressed: [boolean, boolean] = [false, false];
  private readonly wanted: [boolean, boolean] = [false, false];
  private readonly seq: [number, number] = [0, 0];

  constructor(arena: Arena, rules: Partial<GameRules> = {}, [one, two]: Pair<CharacterId> = ['tiger', 'panda']) {
    this.sim = new GameSimulation({
      matchId: 'test',
      players: [{ playerId: 'p1', name: 'One', character: one }, { playerId: 'p2', name: 'Two', character: two }],
      rules: { ...DEFAULT_RULES, ...rules },
      arena,
      random: seededRandom(1),
    });
  }

  hold(slot: PlayerSlot, dir: Dir): this {
    this.held[slot] = dir;
    return this;
  }

  bomb(slot: PlayerSlot): this {
    this.pressed[slot] = true;
    return this;
  }

  ability(slot: PlayerSlot): this {
    this.wanted[slot] = true;
    return this;
  }

  tick(count = 1): this {
    for (let i = 0; i < count; i++) {
      for (const slot of [0, 1] as const) {
        this.sim.enqueueInput(slot, {
          seq: ++this.seq[slot],
          dir: this.held[slot],
          alt: Dir.None,
          bomb: this.pressed[slot],
          ability: this.wanted[slot],
        });
        this.pressed[slot] = this.wanted[slot] = false;
      }
      this.last = this.sim.step();
      this.events.push(...(this.last.events ?? []));
    }
    return this;
  }

  /** Holds a direction until the player stands on the given column or row. */
  walkTo(slot: PlayerSlot, dir: Dir, tile: number): this {
    const vertical = dir === Dir.Up || dir === Dir.Down;
    this.hold(slot, dir);
    for (let i = 0; i < 300; i++) {
      const { x, y } = this.position(slot);
      if (Math.round(vertical ? y : x) === tile) return this.hold(slot, Dir.None);
      this.tick();
    }
    throw new Error(`Player ${slot} never reached ${tile}`);
  }

  ms(duration: number): this {
    return this.tick(Math.round((duration * TICK_RATE) / 1000));
  }

  position(slot: PlayerSlot): { x: number; y: number } {
    const [x, y] = this.sim.state().motion[slot] as MotionWire;
    return { x: x / POSITION_SCALE, y: y / POSITION_SCALE };
  }

  stats(slot: PlayerSlot) {
    return this.sim.state().stats[slot];
  }

  of<T extends GameEvent['type']>(type: T): Extract<GameEvent, { type: T }>[] {
    return this.events.filter((event): event is Extract<GameEvent, { type: T }> => event.type === type);
  }

  crateAt(col: number, row: number): boolean {
    return this.sim.state().map.cells[cellIndex(col, row)] === Cell.Crate;
  }
}
