import { GRID_COLS, GRID_ROWS } from '../constants';
import { cellIndex } from '../grid';
import { Cell, type GridPos, type MapData, type Pair, type PowerUpKind } from '../types';
import { shuffle } from './random';
import type { Arena, RandomSource } from './types';

/*
 * Arena layouts. Every one looks the same when turned by 180 degrees, so both
 * players start from identical positions.
 *
 *   #  stone wall        o  may hold a wooden crate
 *   .  always open       *  power-up pad (always open)
 *   1  Player 1          2  Player 2
 */
interface Layout {
  id: string;
  name: string;
  rows: string[];
}

export const LAYOUTS: readonly Layout[] = [
  {
    id: 'pinwheel',
    name: 'Pinwheel Court',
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
];

/** Share of the possible crate positions that get a crate. */
const CRATE_DENSITY = 0.78;

/** Hidden power-ups per player's half of the arena. */
const DROPS_PER_SIDE: readonly PowerUpKind[] = [
  'bomb', 'bomb', 'bomb',
  'fire', 'fire', 'fire',
  'speed', 'speed',
  'shield',
  'special', 'special',
];

/** Builds an arena, avoiding the layout that was played last. */
export function generateArena(random: RandomSource, previousId?: string): Arena {
  const choices = LAYOUTS.filter((layout) => layout.id !== previousId);
  const layout = choices[Math.floor(random() * choices.length)]!;
  return buildArena(layout, random);
}

export function buildArena(layout: Layout, random: RandomSource): Arena {
  const cells: Cell[] = new Array(GRID_COLS * GRID_ROWS).fill(Cell.Floor);
  const pads: GridPos[] = [];
  const spawns: Pair<GridPos> = [{ col: 0, row: 0 }, { col: 0, row: 0 }];
  const crateSpots: number[] = [];

  layout.rows.forEach((line, row) => {
    [...line].forEach((symbol, col) => {
      const index = cellIndex(col, row);
      if (symbol === '#') cells[index] = Cell.Wall;
      else if (symbol === 'o') crateSpots.push(index);
      else if (symbol === '*') pads.push({ col, row });
      else if (symbol === '1') spawns[0] = { col, row };
      else if (symbol === '2') spawns[1] = { col, row };
    });
  });

  // Crates and what is in them are placed in mirrored pairs, so neither side
  // gets a better start.
  const last = cells.length - 1;
  const pairs = crateSpots.filter((index) => index < last - index && random() < CRATE_DENSITY);
  for (const index of pairs) {
    cells[index] = Cell.Crate;
    cells[last - index] = Cell.Crate;
  }
  const drops = new Map<number, PowerUpKind>();
  const lucky = shuffle([...pairs], random);
  DROPS_PER_SIDE.forEach((kind, i) => {
    const index = lucky[i];
    if (index === undefined) return;
    drops.set(index, kind);
    drops.set(last - index, kind);
  });

  const map: MapData = {
    id: layout.id,
    name: layout.name,
    cols: GRID_COLS,
    rows: GRID_ROWS,
    cells,
    spawns,
    pads,
  };
  return { map, drops };
}
