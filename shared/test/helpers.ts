import {
  Cell,
  DEFAULT_RULES,
  Dir,
  GameSimulation,
  Ground,
  MODES,
  POSITION_SCALE,
  TICK_RATE,
  cellAt,
  cellIndex,
  seededRandom,
  slotsOf,
  type Arena,
  type CharacterId,
  type GameEvent,
  type GameMode,
  type GameRules,
  type GridPos,
  type PlayerSlot,
  type PowerUpKind,
  type Snapshot,
} from '../src';

/** The size of an arena for two. */
export const { cols: GRID_COLS, rows: GRID_ROWS } = MODES.duel;

/** The corners, by slot. */
const cornersOf = (mode: GameMode): GridPos[] => {
  const { cols, rows, players } = MODES[mode];
  const [right, bottom] = [cols - 1, rows - 1];
  return [{ col: 0, row: bottom }, { col: right, row: 0 }, { col: 0, row: 0 }, { col: right, row: bottom }].slice(0, players);
};

/** Draws an arena from text: # wall, o crate, ~ water, = ice, anything else floor. Missing tiles are floor. */
export function arenaFrom(
  picture: string[] = [],
  options: { mode?: GameMode; spawns?: GridPos[]; drops?: [GridPos, PowerUpKind][]; pads?: GridPos[]; tunnels?: { rows?: number[]; cols?: number[] } } = {},
): Arena {
  const { mode = 'duel' } = options;
  const { cols, rows } = MODES[mode];
  const cells: Cell[] = new Array(cols * rows).fill(Cell.Floor);
  const ground: Ground[] = cells.map(() => Ground.Plain);
  picture.forEach((line, row) =>
    [...line].forEach((symbol, col) => {
      if (symbol === '#') cells[cellIndex(col, row, { cols })] = Cell.Wall;
      if (symbol === 'o') cells[cellIndex(col, row, { cols })] = Cell.Crate;
      if (symbol === '~') ground[cellIndex(col, row, { cols })] = Ground.Water;
      if (symbol === '=') ground[cellIndex(col, row, { cols })] = Ground.Ice;
    }),
  );
  return {
    map: {
      id: 'test',
      name: 'Test',
      place: 'lanterns',
      cols,
      rows,
      cells,
      ground,
      tunnels: { rows: [], cols: [], ...options.tunnels },
      spawns: options.spawns ?? cornersOf(mode),
      pads: options.pads ?? [],
    },
    drops: new Map((options.drops ?? []).map(([pos, kind]) => [cellIndex(pos.col, pos.row, { cols }), kind])),
  };
}

/** Drives a simulation the way connected clients would. */
export class TestMatch {
  readonly sim: GameSimulation;
  readonly events: GameEvent[] = [];
  last!: Snapshot;
  private readonly held: Dir[];
  private readonly pressed: boolean[];
  private readonly wanted: boolean[];
  private readonly seq: number[];

  constructor(arena: Arena, rules: Partial<GameRules> = {}, characters: CharacterId[] = ['tiger', 'panda'], bots: PlayerSlot[] = []) {
    this.held = characters.map(() => Dir.None);
    this.pressed = characters.map(() => false);
    this.wanted = characters.map(() => false);
    this.seq = characters.map(() => 0);
    this.sim = new GameSimulation({
      matchId: 'test',
      players: characters.map((character, i) => ({ playerId: `p${i + 1}`, name: ['One', 'Two', 'Three', 'Four'][i]!, character, isBot: bots.includes(i as PlayerSlot) })),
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
      for (const slot of slotsOf(this.held)) {
        this.sim.enqueueInput(slot, {
          seq: ++this.seq[slot]!,
          dir: this.held[slot]!,
          alt: Dir.None,
          bomb: this.pressed[slot]!,
          ability: this.wanted[slot]!,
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
    const [x, y] = this.sim.state().motion[slot];
    return { x: x / POSITION_SCALE, y: y / POSITION_SCALE };
  }

  stats(slot: PlayerSlot) {
    return this.sim.state().stats[slot];
  }

  of<T extends GameEvent['type']>(type: T): Extract<GameEvent, { type: T }>[] {
    return this.events.filter((event): event is Extract<GameEvent, { type: T }> => event.type === type);
  }

  crateAt(col: number, row: number): boolean {
    return cellAt(this.sim.state().map, col, row) === Cell.Crate;
  }
}
