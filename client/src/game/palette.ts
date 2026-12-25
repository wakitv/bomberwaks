import { GRID_COLS, GRID_ROWS, type PlayerSlot, type PowerUpKind } from '@bomberwaks/shared';

/** World coordinates of a tile. The arena is centred on the origin, one unit per tile. */
export const tileX = (col: number): number => col - (GRID_COLS - 1) / 2;
export const tileZ = (row: number): number => row - (GRID_ROWS - 1) / 2;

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
};

export const POWER_UP_COLOR: Record<PowerUpKind, number> = {
  bomb: 0x4f7dff,
  fire: 0xff6a1f,
  speed: 0x1fc79a,
  shield: 0xffc637,
  special: 0xb45cff,
};

export const WORLD = {
  cream: 0xf6e2b8,
  tileLight: 0xfff1d2,
  tileDark: 0xf2d5a0,
  stone: 0x7787b4,
  stoneLight: 0xa4b2d8,
  stoneDark: 0x4c5a86,
  glaze: 0x2aa39a,
  brass: 0xe2a63c,
  wood: 0xc9803f,
  woodLight: 0xe9ab63,
  woodDark: 0x8a4f26,
  iron: 0x262a44,
  grass: 0x5fae72,
  grassDark: 0x3c8562,
  rock: 0x7a6a8c,
  rockDark: 0x4a3f63,
  blossom: 0xff9d9a,
  blossomLight: 0xffcdb4,
  lantern: 0xffb65c,
} as const;
