import { MODES, type GridSize, type PlayerSlot, type PowerUpKind } from '@bomberwaks/shared';

/** The size of the arena in the world. There is only ever one, and `MatchView` puts it there. */
export const arena: GridSize = { cols: MODES.duel.cols, rows: MODES.duel.rows };

/** World coordinates of a tile. The arena is centred on the origin, one unit per tile. */
export const tileX = (col: number): number => col - (arena.cols - 1) / 2;
export const tileZ = (row: number): number => row - (arena.rows - 1) / 2;

/**
 * Draw order for solid scenery, nearest first. What is hidden behind something
 * already drawn is skipped by the graphics card, which saves a lot of work.
 * Characters and bombs use the default, 0.
 */
export const LAYER = { blocks: 1, floor: 2, ground: 3, island: 4, distant: 5, sky: 6 } as const;

export interface TeamColors {
  main: number;
  deep: number;
  bright: number;
  css: string;
}

export const TEAM: Record<PlayerSlot, TeamColors> = {
  0: { main: 0x2a62f4, deep: 0x15328f, bright: 0x7fc4ff, css: '#2a5fe8' },
  1: { main: 0xe8392a, deep: 0x861410, bright: 0xffa05c, css: '#df3623' },
  2: { main: 0x1c9c48, deep: 0x0b5528, bright: 0x7ee08e, css: '#178a3e' },
  3: { main: 0xb032c8, deep: 0x5f1470, bright: 0xf08cff, css: '#a42abb' },
};

export const POWER_UP_COLOR: Record<PowerUpKind, number> = {
  bomb: 0x4f7dff,
  fire: 0xff6a1f,
  speed: 0x1fc79a,
  shield: 0xffc637,
  special: 0xb45cff,
};

/** What is the same everywhere. Each place has colours of its own, in `places.ts`. */
export const WORLD = {
  cream: 0xf6e2b8,
  brass: 0xe2a63c,
  wood: 0xc9803f,
  woodLight: 0xe9ab63,
  woodDark: 0x8a4f26,
  iron: 0x262a44,
} as const;
