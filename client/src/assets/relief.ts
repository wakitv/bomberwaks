import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, type Texture } from 'three';

/*
 * Close-up detail of the surfaces in the game, worked out when it is first needed.
 * Each picture repeats without a seam. Red and green hold how the surface tilts,
 * blue its height, and alpha is dark in cracks and holes.
 */

export type Relief = 'stone' | 'grass' | 'sand' | 'snow' | 'fur' | 'hide';

type Field = Float32Array;

function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

const smooth = (t: number): number => t * t * (3 - 2 * t);
const ramp = (from: number, to: number, value: number): number => smooth(Math.min(1, Math.max(0, (value - from) / (to - from))));

/** Soft random hills, `across` by `down` of them. */
function hills(size: number, across: number, down: number, seed: number): Field {
  const random = randomFrom(seed);
  const knots = Float32Array.from({ length: across * down }, random);
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * down;
    const [y0, fy] = [Math.floor(v), smooth(v % 1)];
    const [upper, lower] = [y0 * across, ((y0 + 1) % down) * across];
    for (let x = 0; x < size; x++) {
      const u = (x / size) * across;
      const [x0, fx] = [Math.floor(u), smooth(u % 1)];
      const x1 = (x0 + 1) % across;
      const top = knots[upper + x0]! * (1 - fx) + knots[upper + x1]! * fx;
      const bottom = knots[lower + x0]! * (1 - fx) + knots[lower + x1]! * fx;
      field[y * size + x] = top * (1 - fy) + bottom * fy;
    }
  }
  return field;
}

/** Hills on hills on hills, from 0 to 1. */
function rough(size: number, cells: number, layers: number, seed: number, stretch = 1): Field {
  const sum = new Float32Array(size * size);
  let total = 0;
  for (let layer = 0; layer < layers; layer++) {
    const weight = 0.5 ** layer;
    const across = cells * 2 ** layer;
    hills(size, across, Math.max(1, Math.round(across / stretch)), seed + layer * 97).forEach((height, i) => (sum[i]! += height * weight));
    total += weight;
  }
  return sum.map((height) => height / total);
}

/** The height of each point, and how open to the light it is. */
const PAINT: Record<Relief, (size: number) => { height: Field; open: Field; depth: number }> = {
  stone(size) {
    const [body, veins, bends, pits] = [rough(size, 4, 5, 11), rough(size, 3, 3, 71), hills(size, 5, 5, 5), rough(size, 40, 2, 31)];
    // Cracks run where the hills of a second landscape are half way up, but only here and there.
    const crack = veins.map((height, i) => 1 - (1 - ramp(0, 0.022, Math.abs(height - 0.5))) * ramp(0.45, 0.62, bends[i]!));
    const hole = pits.map((height) => ramp(0.2, 0.36, height));
    return { height: body.map((height, i) => height * 0.6 + pits[i]! * 0.14 + crack[i]! * 0.14 + hole[i]! * 0.12), open: crack.map((each, i) => each * (0.5 + 0.5 * hole[i]!)), depth: 5.5 };
  },
  grass(size) {
    const [clumps, blades, across] = [rough(size, 6, 3, 13), rough(size, 64, 2, 7, 5), rough(size, 48, 2, 29, 0.25)];
    const height = clumps.map((clump, i) => clump * 0.35 + Math.max(blades[i]!, across[i]!) * 0.65);
    return { height, open: height.map((each) => ramp(0.34, 0.62, each)), depth: 4.5 };
  },
  sand(size) {
    const [bend, grain] = [rough(size, 3, 3, 17), rough(size, 90, 1, 3)];
    const height = bend.map((each, i) => (0.5 + 0.5 * Math.sin((Math.floor(i / size) / size) * Math.PI * 2 * 9 + each * 9)) * 0.55 + grain[i]! * 0.3 + each * 0.15);
    return { height, open: height.map((each) => ramp(0, 0.4, each)), depth: 2.6 };
  },
  snow(size) {
    const [drifts, grain] = [rough(size, 4, 3, 19), rough(size, 80, 1, 23)];
    return { height: drifts.map((each, i) => each * 0.85 + grain[i]! * 0.15), open: drifts.map((each) => 0.6 + 0.4 * ramp(0.25, 0.5, each)), depth: 2.6 };
  },
  fur(size) {
    const [hair, tufts] = [rough(size, 60, 2, 37, 7), rough(size, 10, 2, 41, 2)];
    const height = hair.map((each, i) => each * 0.7 + tufts[i]! * 0.3);
    return { height, open: height.map((each) => ramp(0.2, 0.55, each)), depth: 3.4 };
  },
  hide(size) {
    // Small plates that grow next to each other, on folds that are much larger.
    const [across, random] = [22, randomFrom(43)];
    const spots = Float32Array.from({ length: across * across * 2 }, random);
    const folds = rough(size, 5, 3, 47);
    const [height, open] = [new Float32Array(size * size), new Float32Array(size * size)];
    for (let i = 0; i < size * size; i++) {
      const [u, v] = [((i % size) / size) * across, (Math.floor(i / size) / size) * across];
      let [first, second] = [9, 9];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [cx, cy] = [Math.floor(u) + dx, Math.floor(v) + dy];
          const at = (((cy + across) % across) * across + ((cx + across) % across)) * 2;
          const far = Math.hypot(cx + 0.15 + spots[at]! * 0.7 - u, cy + 0.15 + spots[at + 1]! * 0.7 - v);
          if (far < first) [first, second] = [far, first];
          else second = Math.min(second, far);
        }
      const plate = ramp(0, 0.4, second - first);
      height[i] = plate * 0.55 + folds[i]! * 0.45;
      open[i] = 0.35 + 0.65 * plate;
    }
    return { height, open, depth: 2.6 };
  },
};

const SIZE = 256;
const made = new Map<Relief, Texture>();

export function reliefTexture(kind: Relief): Texture {
  const known = made.get(kind);
  if (known) return known;
  const { height, open, depth } = PAINT[kind](SIZE);
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  const at = (x: number, y: number): number => height[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]!;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      const [dx, dy] = [(at(x - 1, y) - at(x + 1, y)) * depth, (at(x, y - 1) - at(x, y + 1)) * depth];
      const length = Math.hypot(dx, dy, 1);
      pixels[i] = (dx / length / 2 + 0.5) * 255;
      pixels[i + 1] = (dy / length / 2 + 0.5) * 255;
      pixels[i + 2] = height[i / 4]! * 255;
      pixels[i + 3] = open[i / 4]! * 255;
    }
  }
  const texture = new DataTexture(pixels, SIZE, SIZE);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  made.set(kind, texture);
  return texture;
}

let clouds: Texture | null = null;

/** Two soft, cloudy patterns that repeat without a seam, in red and green. Fire and smoke are made of them. */
export function cloudTexture(): Texture {
  if (clouds) return clouds;
  const size = 128;
  const pixels = new Uint8Array(size * size * 4).fill(255);
  [rough(size, 4, 5, 53), rough(size, 6, 4, 59)].forEach((field, channel) => {
    const [low, high] = [field.reduce((a, b) => Math.min(a, b)), field.reduce((a, b) => Math.max(a, b))];
    field.forEach((each, i) => (pixels[i * 4 + channel] = ((each - low) / (high - low)) * 255));
  });
  clouds = new DataTexture(pixels, size, size);
  clouds.wrapS = clouds.wrapT = RepeatWrapping;
  clouds.magFilter = LinearFilter;
  clouds.minFilter = LinearMipmapLinearFilter;
  clouds.generateMipmaps = true;
  clouds.needsUpdate = true;
  return clouds;
}
