import { MODES, type GridSize, type PlayerSlot, type PowerUpKind } from '@bomberwaks/shared';
import type { FireKind } from './might';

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

/** Everything about a fire that has a colour. */
export interface FireColors {
  /** From its hottest to its coldest spot. */
  flames: readonly [hot: number, warm: number, mid: number, cool: number, ash: number];
  ember: [from: number, to: number];
  smoke: [from: number, to: number];
  /** The light it throws on the arena. */
  flash: number;
  /** The bomb it comes out of, and how that glows shortly before. */
  shell: number;
  alarm: number;
}

export const FIRE: Readonly<Record<FireKind, FireColors>> = {
  plain: { flames: [0xfff6cf, 0xffc02e, 0xff6a12, 0xb81f0c, 0x3a1a22], ember: [0xfff0b0, 0xff5a14], smoke: [0x8d6a68, 0x5d5268], flash: 0xff9a3c, shell: 0x23242c, alarm: 0xff3a14 },
  green: { flames: [0xdcff7a, 0x6cf02c, 0x14c23e, 0x067035, 0x0f2f22], ember: [0xb6ff5c, 0x18c93a], smoke: [0x6f8d70, 0x4c6158], flash: 0x3dff52, shell: 0x0a5a2a, alarm: 0x1ed41a },
  blue: { flames: [0xa8ecff, 0x2fb4ff, 0x1470ff, 0x1a35cc, 0x10174a], ember: [0x6fc8ff, 0x1262ff], smoke: [0x6d80a8, 0x4a5480], flash: 0x2f8cff, shell: 0x123fa6, alarm: 0x0a62ff },
  special: { flames: [0xffffff, 0xffb3f4, 0xb84dff, 0x4a22c8, 0x1f1450], ember: [0xffe0ff, 0xa040ff], smoke: [0x8a68bd, 0x5a4d8c], flash: 0xc07aff, shell: 0x40207e, alarm: 0xff3a14 },
};

/** What is the same everywhere. Each place has colours of its own, in `places.ts`. */
export const WORLD = {
  cream: 0xf6e2b8,
  brass: 0xe2a63c,
  wood: 0xc9803f,
  woodLight: 0xe9ab63,
  woodDark: 0x8a4f26,
} as const;
