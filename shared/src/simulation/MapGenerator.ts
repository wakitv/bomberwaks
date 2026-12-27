import { cellIndex } from '../grid';
import { MODES, type GameMode } from '../modes';
import { PLACES, SPECIALS, type PlaceId } from '../places';
import { Cell, Ground, type GridPos, type MapData, type PowerUpKind } from '../types';
import { shuffle } from './random';
import type { Arena, RandomSource } from './types';

/*
 * Arena layouts. Everyone starts from identical positions: an arena for two looks
 * the same when turned by 180 degrees, and one for four when seen in a mirror,
 * from the side as well as from above.
 *
 *   #  stone wall        o  may hold a wooden crate
 *   .  always open       *  power-up pad (always open)
 *   1  to 4: where each player starts
 */
export interface Layout {
  id: string;
  name: string;
  mode: GameMode;
  rows: string[];
}

/** Draws the whole arena from its top left quarter, which includes the row and the column in the middle. */
function unfold(quarter: readonly string[]): string[] {
  const mirror = (line: string, left: string, right: string): string =>
    (line + [...line].reverse().join('').slice(1)).replace(/^S/, left).replace(/S$/, right);
  return [...quarter.map((line) => mirror(line, '3', '2')), ...[...quarter].reverse().slice(1).map((line) => mirror(line, '1', '4'))];
}

export const LAYOUTS: readonly Layout[] = [
  {
    id: 'pinwheel',
    name: 'Pinwheel Court',
    mode: 'duel',
    rows: [
      'oooooooooo..2',
      'o#o##ooo#o#..',
      'o#oooo#o#o#o.',
      'ooo##o#oooooo',
      'o#oooooo##o#o',
      'ooo#o.*.o#ooo',
      'o#o##oooooo#o',
      'oooooo#o##ooo',
      '.o#o#o#oooo#o',
      '..#o#ooo##o#o',
      '1..oooooooooo',
    ],
  },
  {
    id: 'gates',
    name: 'Twin Gates',
    mode: 'duel',
    rows: [
      'oooo#oooo...2',
      'o##o#o#o#o##.',
      'oooooo#ooooo.',
      'o#o##oooo#o#o',
      'oooo#o#o#oooo',
      '##oo..*..oo##',
      'oooo#o#o#oooo',
      'o#o#oooo##o#o',
      '.ooooo#oooooo',
      '.##o#o#o#o##o',
      '1...oooo#oooo',
    ],
  },
  {
    id: 'ring',
    name: 'Broken Ring',
    mode: 'duel',
    rows: [
      'ooooooooo...2',
      'o#oo#o#oo#o#.',
      'oo##ooooo##o.',
      'oo#oo###oo#oo',
      'o#oo#ooo#oo#o',
      'ooooo.*.ooooo',
      'o#oo#ooo#oo#o',
      'oo#oo###oo#oo',
      '.o##ooooo##oo',
      '.#o#oo#o#oo#o',
      '1...ooooooooo',
    ],
  },
  {
    id: 'stones',
    name: 'Stepping Stones',
    mode: 'duel',
    rows: [
      'oooo#oooooo.2',
      'o#ooooo#oo#..',
      'ooo#oo#oooo#.',
      '#oooo#ooo#ooo',
      'oo#o#ooo#oo#o',
      'oooo#.*.#oooo',
      'o#oo#ooo#o#oo',
      'ooo#ooo#oooo#',
      '.#oooo#oo#ooo',
      '..#oo#ooooo#o',
      '1.oooooo#oooo',
    ],
  },
  {
    id: 'plaza',
    name: 'Grand Plaza',
    mode: 'squad',
    rows: unfold([
      'S..ooooooo',
      '.#o#o#o#o#',
      '.ooooooooo',
      'o#o##o#o#o',
      'oooo#oooo#',
      'o##ooo#ooo',
      'ooo#oo#...',
      '*.oo#oo..*',
    ]),
  },
  {
    id: 'canals',
    name: 'Four Canals',
    mode: 'squad',
    rows: unfold([
      'S..oo#oooo',
      '.#ooo#o##o',
      '.oo#ooooo.',
      'oo#oo##oo*',
      'oooooo#oo.',
      '##o#ooooo#',
      'ooo#o#oooo',
      'o#ooo#oo.*',
    ]),
  },
  {
    id: 'garden',
    name: 'Stone Garden',
    mode: 'squad',
    rows: unfold([
      'S..oooo#oo',
      '.##o#oooo#',
      '.oooo#o#oo',
      'oo#ooo#ooo',
      'o#oo#oooo#',
      'ooo#oo#o#o',
      '#oooooooo.',
      'oo#o*o#o.*',
    ]),
  },
  {
    id: 'market',
    name: 'Market Square',
    mode: 'squad',
    rows: unfold([
      'S..ooooooo',
      '.#o#oo#o#o',
      '.oo#oooooo',
      'o##ooo##o#',
      'oooo#ooooo',
      'oo#oo#o#o.',
      'o#ooooooo*',
      'ooo#oo#o.#',
    ]),
  },
];

/** Share of the possible crate positions that get a crate. */
const CRATE_DENSITY = 0.78;

/** Share of the floor that is covered with ice or water, at a place that has some. */
const GROUND_SHARE = 0.17;
/** How many tiles of it lie together, at least in one player's part of the arena. */
const PATCH = 3;
/** There is none this close to where someone starts, in tiles. */
const GROUND_DISTANCE = 3;

/** Hidden power-ups in every player's part of the arena. */
const DROPS_PER_PLAYER: readonly PowerUpKind[] = [
  'bomb', 'bomb', 'bomb',
  'fire', 'fire', 'fire',
  'speed', 'speed',
  'shield',
  'special', 'special',
];

/** Builds an arena with another layout and at another place than the one before. */
export function generateArena(mode: GameMode, random: RandomSource, previous?: Pick<MapData, 'id' | 'place'>): Arena {
  const pick = <T>(choices: readonly T[]): T => choices[Math.floor(random() * choices.length)]!;
  const layout = pick(LAYOUTS.filter(({ id, mode: its }) => its === mode && id !== previous?.id));
  return buildArena(layout, random, pick(PLACES.filter((place) => place !== previous?.place)));
}

export function buildArena({ id, name, mode, rows: lines }: Layout, random: RandomSource, place: PlaceId = PLACES[0]): Arena {
  const { cols, rows, players } = MODES[mode];
  const cells: Cell[] = new Array(cols * rows).fill(Cell.Floor);
  const pads: GridPos[] = [];
  const spawns: GridPos[] = [];
  let crateSpots: number[] = [];

  lines.forEach((line, row) => {
    [...line].forEach((symbol, col) => {
      const index = cellIndex(col, row, { cols });
      if (symbol === '#') cells[index] = Cell.Wall;
      else if (symbol === 'o') crateSpots.push(index);
      else if (symbol === '*') pads.push({ col, row });
      else if (symbol !== '.') spawns[Number(symbol) - 1] = { col, row };
    });
  });

  /** The same tile from everyone's point of view. */
  const counterparts = (index: number): number[] => {
    const [col, row] = [index % cols, Math.floor(index / cols)];
    const [across, down] = [cols - 1 - col, rows - 1 - row];
    const seen = players === 2 ? [[col, row], [across, down]] : [[col, row], [across, row], [col, down], [across, down]];
    return [...new Set(seen.map(([x, y]) => cellIndex(x!, y!, { cols })))];
  };

  const special = SPECIALS[place];
  const tunnels: MapData['tunnels'] = { rows: [], cols: [] };
  if (special.hasTunnels) {
    const [col, row] = [(cols - 1) / 2, (rows - 1) / 2];
    const ends = { rows: [cellIndex(0, row, { cols }), cellIndex(cols - 1, row, { cols })], cols: [cellIndex(col, 0, { cols }), cellIndex(col, rows - 1, { cols })] };
    if (ends.rows.every((index) => cells[index] !== Cell.Wall)) tunnels.rows.push(row);
    if (ends.cols.every((index) => cells[index] !== Cell.Wall)) tunnels.cols.push(col);
    // Nothing stands in front of a tunnel.
    crateSpots = crateSpots.filter((index) => !ends.rows.includes(index) && !ends.cols.includes(index));
  }

  // Crates and what is in them are placed for everyone at once, so nobody gets a
  // better start.
  const groups = crateSpots
    .map(counterparts)
    .filter((group, i) => Math.min(...group) === crateSpots[i])
    .filter(() => random() < CRATE_DENSITY);
  for (const index of groups.flat()) cells[index] = Cell.Crate;
  const drops = new Map<number, PowerUpKind>();
  // What lies in the middle belongs to more than one player, so nothing is hidden there.
  const lucky = shuffle(groups.filter(({ length }) => length === players), random);
  DROPS_PER_PLAYER.forEach((kind, i) => lucky[i]?.forEach((index) => drops.set(index, kind)));

  const ground: Ground[] = new Array(cells.length).fill(Ground.Plain);
  if (special.ground !== Ground.Plain) {
    const isFar = (index: number): boolean =>
      spawns.every((spawn) => Math.abs((index % cols) - spawn.col) + Math.abs(Math.floor(index / cols) - spawn.row) >= GROUND_DISTANCE);
    const taken = new Set(pads.map(({ col, row }) => cellIndex(col, row, { cols })));
    const free = shuffle(cells.flatMap((cell, index) => (cell !== Cell.Wall && !taken.has(index) && isFar(index) ? [index] : [])), random);
    let left = Math.round(free.length * GROUND_SHARE);
    for (const seed of free) {
      if (left <= 0) break;
      // A patch grows from one tile to the next, for everyone at once.
      const patch = [seed];
      for (const index of patch) {
        const beside = free.filter((other) => !patch.includes(other) && Math.abs((other % cols) - (index % cols)) + Math.abs(Math.floor(other / cols) - Math.floor(index / cols)) === 1);
        patch.push(...beside.slice(0, PATCH - patch.length));
      }
      for (const index of patch.flatMap(counterparts)) {
        if (ground[index] !== Ground.Plain) continue;
        ground[index] = special.ground;
        left--;
      }
    }
  }

  return { map: { id, name, place, cols, rows, cells, ground, tunnels, spawns, pads } satisfies MapData, drops };
}
