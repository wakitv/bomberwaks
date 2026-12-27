import { BufferAttribute, Color, ConeGeometry, CylinderGeometry, IcosahedronGeometry, SphereGeometry, type BufferGeometry } from 'three';
import { block, place, solid } from './kit';
import { WORLD } from './palette';
import type { Look } from './places';

/** The ground lies a little below the floor of the arena. */
const GROUND = -0.3;

type Spot = [x: number, y: number, z: number];

/** Paints a round shape in stripes that run from its top to its bottom. */
function striped(geometry: BufferGeometry, colors: readonly number[], stripes: number): BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = flat.getAttribute('position');
  const tones = colors.map((color) => new Color(color));
  const paint = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 3) {
    const [x, z] = [0, 1, 2].reduce(([sumX, sumZ], k) => [sumX! + position.getX(i + k), sumZ! + position.getZ(i + k)], [0, 0]);
    const stripe = Math.floor((Math.atan2(z!, x!) / (Math.PI * 2) + 1) * stripes + 1e-3) % stripes;
    const { r, g, b } = tones[stripe % tones.length]!;
    for (let k = 0; k < 3; k++) paint.set([r, g, b], (i + k) * 3);
  }
  flat.setAttribute('color', new BufferAttribute(paint, 3));
  return flat;
}

function leafyTree(x: number, z: number, s: number, tone: number, light: number): BufferGeometry[] {
  const leaf = (w: number, h: number, d: number, at: Spot, color: number, turn: number) =>
    block({ size: [w * s, h * s, d * s], color, bevel: 0.13 * s, shade: 0.28, at: [x + at[0] * s, at[1] * s + GROUND, z + at[2] * s], rotate: [0, turn, 0] });
  return [
    solid(new CylinderGeometry(0.11 * s, 0.17 * s, 1.1 * s, 6), 0x7d5445, { at: [x, 0.5 * s + GROUND, z], shade: 0.3 }),
    leaf(1.35, 0.72, 1.25, [0, 1.25, 0], tone, 0.3),
    leaf(0.95, 0.6, 0.9, [0.28, 1.78, -0.1], light, 0.9),
    leaf(0.7, 0.5, 0.7, [-0.48, 1.62, 0.28], tone, 0.1),
    leaf(0.52, 0.42, 0.52, [0.08, 2.2, 0], light, 0.5),
  ];
}

/** Leans towards the outside of the island. */
function palmTree(x: number, z: number, s: number, tone: number, light: number): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  const side = x < 0 ? -1 : 1;
  const bend = (t: number): number => side * 0.55 * t * t;
  for (let i = 0; i < 5; i++) {
    const width = 0.15 - i * 0.012;
    parts.push(solid(new CylinderGeometry(width * 0.85, width * 1.15, 0.5, 7), i % 2 ? 0xa8794e : 0x96683f, { at: [bend((i + 0.5) / 5), 0.22 + i * 0.44, 0], rotate: [0, 0, -side * 0.24 * (i / 4)] }));
  }
  const [topX, topY] = [bend(1), 2.3];
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + 0.2;
    const color = i % 2 ? tone : light;
    // Each leaf goes up a little first, and then hangs down.
    const pieces: [reach: number, height: number, tilt: number, length: number, width: number][] = [[0.34, 0.08, 0.2, 0.72, 0.3], [0.86, 0, -0.55, 0.62, 0.26], [1.18, -0.36, -1.05, 0.44, 0.16]];
    for (const [reach, height, tilt, length, width] of pieces) {
      const leaf = block({ size: [length, 0.05, width], color, bevel: 0.02, at: [reach, height, 0], rotate: [0, 0, tilt] });
      parts.push(place(leaf, { at: [topX, topY, 0], rotate: [0, angle, 0] }));
    }
  }
  for (const [dx, dz] of [[0.13, 0.08], [-0.12, 0.1], [0, -0.15]] as const) parts.push(solid(new IcosahedronGeometry(0.11, 1), 0x7a4e2c, { at: [topX + dx, topY - 0.12, dz] }));
  return parts.map((part) => place(part, { at: [x, GROUND, z], scale: s }));
}

function pineTree(x: number, z: number, s: number, tone: number, snow: number): BufferGeometry[] {
  const parts = [solid(new CylinderGeometry(0.12, 0.16, 0.6, 6), 0x6b4a42, { at: [0, 0.25, 0], shade: 0.3 })];
  const tiers: [radius: number, height: number, y: number][] = [[0.85, 1, 0.85], [0.66, 0.9, 1.4], [0.45, 0.8, 1.95]];
  tiers.forEach(([radius, height, y], i) => {
    parts.push(
      solid(new ConeGeometry(radius, height, 8), tone, { at: [0, y, 0], rotate: [0, i * 0.4, 0], shade: 0.35 }),
      // Snow on the upper half of each tier.
      solid(new ConeGeometry(radius * 0.62, height * 0.58, 8), snow, { at: [0, y + height * 0.235, 0], rotate: [0, i * 0.4, 0], shade: 0.08 }),
    );
  });
  return parts.map((part) => place(part, { at: [x, GROUND, z], scale: s }));
}

export function tree({ tree: kind, trees }: Look, x: number, z: number, size: number, second: boolean): BufferGeometry[] {
  const [tone, light] = trees[second ? 1 : 0];
  return { leafy: leafyTree, palm: palmTree, pine: pineTree }[kind](x, z, size, tone, light);
}

function barrel(size: number): BufferGeometry[] {
  return [
    solid(new CylinderGeometry(0.3 * size, 0.3 * size, 0.72 * size, 10), 0xb9703a, { at: [0, 0.36 * size, 0], shade: 0.3 }),
    solid(new CylinderGeometry(0.33 * size, 0.33 * size, 0.1 * size, 10), WORLD.brass, { at: [0, 0.2 * size, 0] }),
    solid(new CylinderGeometry(0.33 * size, 0.33 * size, 0.1 * size, 10), WORLD.brass, { at: [0, 0.54 * size, 0] }),
  ];
}

function parasol(color: number, towel: number): BufferGeometry[] {
  return [
    solid(new CylinderGeometry(0.035, 0.035, 1.5, 6), WORLD.cream, { at: [0, 0.75, 0] }),
    place(striped(new ConeGeometry(0.95, 0.42, 16), [color, 0xffffff], 8), { at: [0, 1.5, 0], rotate: [0.12, 0, 0.1] }),
    block({ size: [0.6, 0.04, 1.15], color: towel, bevel: 0.015, at: [0.5, 0.03, 0.2], rotate: [0, 0.25, 0] }),
    block({ size: [0.6, 0.045, 0.16], color: 0xffffff, bevel: 0.015, at: [0.59, 0.033, 0.56], rotate: [0, 0.25, 0] }),
  ];
}

function surfboards(): BufferGeometry[] {
  return ([[-0.28, 0xff6f61, 0.1], [0.28, 0x2ab7ca, -0.12]] as const).flatMap(([x, color, lean]) => [
    solid(new SphereGeometry(0.5, 10, 8), color, { at: [x, 0.72, 0], rotate: [0.1, 0, lean], scale: [0.46, 1.7, 0.12] }),
    solid(new SphereGeometry(0.5, 10, 8), WORLD.cream, { at: [x, 0.72, 0.012], rotate: [0.1, 0, lean], scale: [0.12, 1.62, 0.115] }),
  ]);
}

const beachBall = (): BufferGeometry[] => [place(striped(new SphereGeometry(0.34, 12, 8), [0xff5f57, 0xffffff, 0xffc93c, 0xffffff, 0x2f9bff, 0xffffff], 6), { at: [0, 0.32, 0], rotate: [0.5, 0, 0.4] })];

function snowman(scarf: number): BufferGeometry[] {
  const ball = (radius: number, y: number) => solid(new IcosahedronGeometry(radius, 2), 0xf8fbff, { at: [0, y, 0], shade: 0.18 });
  const coal = (x: number, y: number, z: number, size = 0.04) => solid(new IcosahedronGeometry(size, 0), 0x2a2036, { at: [x, y, z] });
  return [
    ball(0.42, 0.34),
    ball(0.31, 0.86),
    ball(0.23, 1.27),
    solid(new CylinderGeometry(0.25, 0.27, 0.11, 10), scarf, { at: [0, 1.08, 0] }),
    block({ size: [0.12, 0.34, 0.06], color: scarf, bevel: 0.02, at: [0.13, 0.93, 0.27], rotate: [-0.2, 0, 0.1] }),
    solid(new ConeGeometry(0.045, 0.26, 6), 0xff8a3c, { at: [0, 1.27, 0.32], rotate: [Math.PI / 2, 0, 0] }),
    coal(-0.08, 1.35, 0.2), coal(0.08, 1.35, 0.2), coal(0, 0.95, 0.3), coal(0, 0.8, 0.31),
    solid(new CylinderGeometry(0.24, 0.24, 0.04, 10), 0x2a2036, { at: [0, 1.46, 0] }),
    solid(new CylinderGeometry(0.16, 0.17, 0.26, 10), 0x2a2036, { at: [0, 1.6, 0] }),
    solid(new CylinderGeometry(0.175, 0.175, 0.06, 10), scarf, { at: [0, 1.52, 0] }),
    ...[-1, 1].map((side) => solid(new CylinderGeometry(0.02, 0.028, 0.5, 5), 0x6b4a42, { at: [side * 0.48, 1, 0], rotate: [0, 0, -side * 1.05] })),
  ];
}

const crystals = (): BufferGeometry[] =>
  ([[0, 0, 1.25, 0.2, 0], [0.26, 0.1, 0.8, 0.14, -0.35], [-0.24, 0.06, 0.9, 0.15, 0.3], [0.05, 0.28, 0.6, 0.12, 0.1]] as const).map(([x, z, height, width, lean]) =>
    solid(new CylinderGeometry(0.02, width, height, 6), 0x8fe0fa, { at: [x, height * 0.42, z], rotate: [lean * 0.5, 0, lean], shade: 0.35 }),
  );

/** What stands at four spots next to the arena: near right, in front of it, far left, and near left. */
export function furniture({ tree: kind }: Look): BufferGeometry[][] {
  if (kind === 'palm') return [parasol(0xff5f57, 0x2ab7ca), beachBall(), surfboards(), parasol(0x2f8fff, 0xffc93c)];
  if (kind === 'pine') return [snowman(0xe8392a), crystals(), crystals(), snowman(0x2a62f4)];
  return [barrel(1.1), barrel(0.9), barrel(1.05), barrel(0.95)];
}

/** Something that rises or falls all around the island. */
export interface Floaters {
  parts: BufferGeometry[];
  tones: readonly number[];
  count: number;
  /** How far away they are. */
  from: number;
  to: number;
  /** Where they appear, and how far they get. */
  bottom: number;
  range: number;
  /** Below zero for those that fall. */
  speed: readonly [number, number];
  size: readonly [number, number];
}

export function floaters({ floaters: kind }: Look): Floaters {
  if (kind === 'snowflakes') {
    return { parts: [solid(new IcosahedronGeometry(0.1, 0), 0xffffff)], tones: [0xffffff, 0xe4f2ff], count: 260, from: 19, to: 44, bottom: -10, range: 34, speed: [-1.5, -0.7], size: [0.6, 1.3] };
  }
  if (kind === 'balloons') {
    const parts = [
      place(striped(new SphereGeometry(1, 12, 9), [0xffffff, 0xff6f61, 0xffffff, 0xffc93c], 8), { scale: [1, 1.12, 1] }),
      solid(new CylinderGeometry(0.42, 0.16, 0.42, 8), 0xf2e2c0, { at: [0, -1.18, 0] }),
      block({ size: [0.34, 0.28, 0.34], color: 0x9a6238, at: [0, -1.75, 0] }),
      ...[-1, 1].map((side) => solid(new CylinderGeometry(0.015, 0.015, 0.4, 4), 0x6b4a42, { at: [side * 0.15, -1.45, 0] })),
    ];
    return { parts, tones: [0xffffff, 0xffe0d8, 0xd8f0ff], count: 12, from: 26, to: 58, bottom: 3, range: 30, speed: [0.12, 0.3], size: [1.2, 2] };
  }
  const parts = [solid(new CylinderGeometry(0.42, 0.3, 0.8, 8), 0xffb65c), solid(new CylinderGeometry(0.31, 0.29, 0.1, 8), 0xfff3c4, { at: [0, -0.42, 0] })];
  return { parts, tones: [0xffffff, 0xffd2b0, 0xffb39a], count: 46, from: 17, to: 51, bottom: -14, range: 44, speed: [0.25, 0.6], size: [0.6, 1.2] };
}
