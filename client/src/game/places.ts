import type { PlaceId } from '@bomberwaks/shared';
import type { IconName } from '../ui/icons';
import { WORLD } from './palette';

/** Everything that makes one place look different from the others. */
export interface Look {
  name: string;
  /** What only exists there, in a few words. */
  special: { icon: IconName; text: string };
  sky: { zenith: number; high: number; low: number; horizon: number; below: number; sunlight: number };
  /** From 0 to 1. */
  stars: number;
  aurora: number;
  fog: { color: number; near: number; far: number };
  light: { above: number; below: number; ambient: number; sun: number; sunStrength: number; rim: number; rimStrength: number; exposure: number };
  /** The layers of the island, from the top down. */
  /** What covers the island. */
  cover: 'grass' | 'sand' | 'snow';
  ground: { top: number; edge: number; soil: number; rock: number; layer: number; layerLow: number; deep: number };
  /** Two kinds of trees, each with a main and a lighter colour. */
  tree: 'leafy' | 'palm' | 'pine';
  trees: readonly [readonly [number, number], readonly [number, number]];
  bushes: { dark: number; other: number; tip: number };
  stones: number;
  specks: readonly [number, number];
  clouds: { color: number; glow: number };
  /** The island stands in water instead of floating in the sky. */
  sea: { shallow: number; deep: number; sand: number } | null;
  floaters: 'lanterns' | 'balloons' | 'snowflakes';
  /** The strings of lights around the arena. */
  bulbs: readonly number[];
  halo: number;
  posts: number;
  arena: { wall: number; wallDark: number; wallLight: number; top: number; stud: number; snowy: boolean; tileLight: number; tileDark: number; slab: number };
}

export const LOOKS: Readonly<Record<PlaceId, Look>> = {
  lanterns: {
    name: 'Lantern Island',
    special: { icon: 'tunnel', text: 'Tunnels: walk in on one side and come out on the other.' },
    sky: { zenith: 0x18235c, high: 0x3f4aa6, low: 0xc96f8c, horizon: 0xffb67a, below: 0xf7a98a, sunlight: 0xffe3b4 },
    stars: 1,
    aurora: 0,
    fog: { color: 0xeda08c, near: 34, far: 125 },
    light: { above: 0xb9c8ff, below: 0xffbe98, ambient: 1.75, sun: 0xffe2bd, sunStrength: 3.1, rim: 0xff9a66, rimStrength: 1.25, exposure: 1.12 },
    cover: 'grass',
    ground: { top: 0x5fae72, edge: 0x3c8562, soil: 0x9c7b78, rock: 0x7a6a8c, layer: 0x94809e, layerLow: 0x8b7898, deep: 0x4a3f63 },
    tree: 'leafy',
    trees: [[0xff9d9a, 0xffcdb4], [0x3f9c86, 0x68c39c]],
    bushes: { dark: 0x3c8562, other: 0x3f9c86, tip: 0x68c39c },
    stones: 0x8f86a8,
    specks: [0xffd45e, 0xffffff],
    clouds: { color: 0xffd9cc, glow: 0xb0627e },
    sea: null,
    floaters: 'lanterns',
    bulbs: [0xffc46b, 0xff8f5a, 0xffe2a0],
    halo: 0xffa04d,
    posts: 0x59324a,
    arena: { wall: 0x7787b4, wallDark: 0x4c5a86, wallLight: 0xa4b2d8, top: 0x2aa39a, stud: WORLD.brass, snowy: false, tileLight: 0xfff1d2, tileDark: 0xf2d5a0, slab: 0x6d5a56 },
  },
  beach: {
    name: 'Sunny Beach',
    special: { icon: 'water', text: 'Water slows you down, but no fire gets past it.' },
    sky: { zenith: 0x1c74d8, high: 0x4fa9f0, low: 0x9ad9fa, horizon: 0xe6f7ff, below: 0x7fd4e6, sunlight: 0xffffff },
    stars: 0,
    aurora: 0,
    fog: { color: 0xcdeffa, near: 50, far: 170 },
    light: { above: 0xcdeaff, below: 0xffdfae, ambient: 1.35, sun: 0xffedc8, sunStrength: 3, rim: 0xffe3b8, rimStrength: 0.7, exposure: 0.98 },
    cover: 'sand',
    ground: { top: 0xf0c06c, edge: 0xd9a458, soil: 0xc79a62, rock: 0xa88a72, layer: 0xb89a80, layerLow: 0x9c8070, deep: 0x7a6a68 },
    tree: 'palm',
    trees: [[0x2f9e58, 0x5cc46a], [0x23905e, 0x7bd06a]],
    bushes: { dark: 0x3c9c58, other: 0x2f8f6a, tip: 0x86d070 },
    stones: 0xff8a78,
    specks: [0xff9fb0, 0xffffff],
    clouds: { color: 0xffffff, glow: 0x9fc4dc },
    sea: { shallow: 0x55dccb, deep: 0x1583c9, sand: 0xe2bd7c },
    floaters: 'balloons',
    bulbs: [0xffe066, 0xff7f7a, 0x7fe3ff],
    halo: 0xffd27a,
    posts: 0xf6ead2,
    arena: { wall: 0x3f9fa8, wallDark: 0x27707e, wallLight: 0xa4e0d4, top: 0xff5f48, stud: 0xffe9b8, snowy: false, tileLight: 0xffe8b4, tileDark: 0xf0c87c, slab: 0xb08a5c },
  },
  snow: {
    name: 'Frosty Peak',
    special: { icon: 'ice', text: 'Ice makes everyone on it much faster.' },
    sky: { zenith: 0x0a1238, high: 0x1c3a7c, low: 0x4a7cb8, horizon: 0xb4d2ee, below: 0x9dbbe0, sunlight: 0xd8f0ff },
    stars: 1,
    aurora: 1,
    fog: { color: 0x9db9dc, near: 34, far: 125 },
    light: { above: 0xc9d8ff, below: 0xcfdcff, ambient: 1.7, sun: 0xeaf0ff, sunStrength: 2.5, rim: 0x7fe8d0, rimStrength: 1.2, exposure: 1.06 },
    cover: 'snow',
    ground: { top: 0xe9f2ff, edge: 0xbcd2ee, soil: 0x8398bf, rock: 0x64799f, layer: 0x7f95bb, layerLow: 0x6e84ab, deep: 0x3b4a72 },
    tree: 'pine',
    trees: [[0x2c7a6c, 0xf4f9ff], [0x2f6a86, 0xf4f9ff]],
    bushes: { dark: 0xdbe8fb, other: 0xcfe0f7, tip: 0xffffff },
    stones: 0x8fdcf5,
    specks: [0xffffff, 0xbfe8ff],
    clouds: { color: 0xdbe7ff, glow: 0x5d7fb8 },
    sea: null,
    floaters: 'snowflakes',
    bulbs: [0xff7a6b, 0x7dffa8, 0xffe07a, 0x8fc4ff],
    halo: 0xbfd4ff,
    posts: 0x4a3a5c,
    arena: { wall: 0x6796d2, wallDark: 0x3c5c9c, wallLight: 0xb8d6f6, top: 0xffffff, stud: 0x9fe6ff, snowy: true, tileLight: 0xc9dbf2, tileDark: 0xa3bfe4, slab: 0x56678f },
  },
};
