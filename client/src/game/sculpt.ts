import { BufferGeometry, Color, Euler, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three';

/*
 * Models bodies like clay. Round lumps melt into each other, others are pressed in,
 * and paint is laid on afterwards. What comes out is one smooth skin.
 */

export type Point = [x: number, y: number, z: number];

/** A lump of clay. Its colour runs softly into that of its neighbours. */
export interface Lump {
  /** How far a point is from the surface. Negative inside. */
  far: Far;
  color: number;
  /** Length of the hair on it, 1 being short fur. Zero is bare skin. */
  hair?: number;
  /** How softly it melts into the rest. */
  melt?: number;
  /** Presses a hollow into the rest instead. The colour is that of the hollow. */
  isHollow?: boolean;
}

/** Colour on top of the clay, wherever it is inside of a shape. */
export interface Mark {
  far: Far;
  color: number;
  /** Width of the soft edge. */
  soft?: number;
  hair?: number;
}

export interface Clay {
  lumps: Lump[];
  marks?: Mark[];
  /** Hair on lumps that do not say otherwise. */
  hair?: number;
  /** Width of the triangles. */
  detail?: number;
  /** Makes everything thicker, for clothes over a body. */
  grow?: number;
  /** Cuts away everything where this is positive. */
  cut?: (x: number, y: number, z: number) => number;
  /** How uneven the borders between colours are. */
  ragged?: number;
}

type Turn = Point | undefined;

/** A shape says how far a point is from it, and roughly where it is: middle and radius of a ball around it. */
export interface Far {
  (x: number, y: number, z: number): number;
  ball?: [x: number, y: number, z: number, radius: number];
}

/** The rows of the rotation that brings a point into the space of a turned shape. */
function rows(turn: Turn): number[] {
  const e = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromEuler(new Euler(...(turn ?? [0, 0, 0])))).elements;
  return [e[0]!, e[1]!, e[2]!, e[4]!, e[5]!, e[6]!, e[8]!, e[9]!, e[10]!];
}

const { abs, max, min, sqrt } = Math;
const within = (far: Far, ball: Far['ball']): Far => Object.assign(far, { ball });

// These run millions of times, so they are written for speed. Math.hypot is slow.

/** Something round, given by its three radii. */
export function egg([cx, cy, cz]: Point, [a, b, c]: Point, turn?: Turn): Far {
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = rows(turn) as [number, number, number, number, number, number, number, number, number];
  const least = min(a, b, c);
  return within(
    (x, y, z) => {
      const px = x - cx;
      const py = y - cy;
      const pz = z - cz;
      const u = (xx * px + xy * py + xz * pz) / a;
      const v = (yx * px + yy * py + yz * pz) / b;
      const w = (zx * px + zy * py + zz * pz) / c;
      const near = sqrt(u * u + v * v + w * w);
      const slope = sqrt((u * u) / (a * a) + (v * v) / (b * b) + (w * w) / (c * c));
      return slope < 1e-6 ? -least : (near * (near - 1)) / slope;
    },
    [cx, cy, cz, max(a, b, c)],
  );
}

/** A limb from one point to another, thicker or thinner at the end. */
export function limb([ax, ay, az]: Point, [bx, by, bz]: Point, thick: number, end = thick): Far {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const length = max(1e-9, dx * dx + dy * dy + dz * dz);
  return within(
    (x, y, z) => {
      const px = x - ax;
      const py = y - ay;
      const pz = z - az;
      const t = min(1, max(0, (px * dx + py * dy + pz * dz) / length));
      const u = px - dx * t;
      const v = py - dy * t;
      const w = pz - dz * t;
      return sqrt(u * u + v * v + w * w) - thick - (end - thick) * t;
    },
    [ax + dx / 2, ay + dy / 2, az + dz / 2, sqrt(length) / 2 + max(thick, end)],
  );
}

/** A box with round edges, given by its full size. */
export function slab([cx, cy, cz]: Point, [w, h, d]: Point, round: number, turn?: Turn): Far {
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = rows(turn) as [number, number, number, number, number, number, number, number, number];
  return within(
    (x, y, z) => {
      const px = x - cx;
      const py = y - cy;
      const pz = z - cz;
      const u = abs(xx * px + xy * py + xz * pz) - w / 2 + round;
      const v = abs(yx * px + yy * py + yz * pz) - h / 2 + round;
      const t = abs(zx * px + zy * py + zz * pz) - d / 2 + round;
      const [a, b, c] = [max(u, 0), max(v, 0), max(t, 0)];
      return sqrt(a * a + b * b + c * c) + min(max(u, v, t), 0) - round;
    },
    [cx, cy, cz, sqrt(w * w + h * h + d * d) / 2],
  );
}

/** A ring that lies flat, wider or higher than round if `flat` says so. */
export function ring([cx, cy, cz]: Point, radius: number, thick: number, flat = 1, slope = 0): Far {
  return within(
    (x, y, z) => {
      const px = x - cx;
      const pz = z - cz;
      const u = sqrt(px * px + pz * pz * 1.21) - radius;
      const v = (y - cy + pz * slope) / flat;
      return sqrt(u * u + v * v) - thick;
    },
    [cx, cy, cz, radius + thick * max(1, flat)],
  );
}

/** The same shape on the other side as well. */
export const mirrored = (far: Far): Far => within((x, y, z) => far(abs(x), y, z), far.ball && [0, far.ball[1], far.ball[2], abs(far.ball[0]) + far.ball[3]]);

/** Makes all triangles larger, for devices that are slow. Holds for whatever is modelled from now on. */
export const coarseness = { value: 1 };

const FAR = 1e3;
const HEM = 0.02;

interface Melted {
  body: Lump[];
  hollows: Lump[];
  far(x: number, y: number, z: number): number;
}

function melt({ lumps, grow = 0, cut }: Clay): Melted {
  const body = lumps.filter((lump) => !lump.isHollow);
  const hollows = lumps.filter((lump) => lump.isHollow);
  const [bodyFar, bodyMelt] = [body.map(({ far }) => far), body.map(({ melt: k = 0.05 }) => k)];
  const [hollowFar, hollowMelt] = [hollows.map(({ far }) => far), hollows.map(({ melt: k = 0.02 }) => k)];
  const far = (x: number, y: number, z: number): number => {
    let d = FAR;
    for (let i = 0; i < bodyFar.length; i++) {
      const e = bodyFar[i]!(x, y, z);
      const k = bodyMelt[i]!;
      const h = max(k - abs(d - e), 0) / k;
      d = min(d, e) - h * h * k * 0.25;
    }
    for (let i = 0; i < hollowFar.length; i++) {
      const e = -hollowFar[i]!(x, y, z);
      const k = hollowMelt[i]!;
      const h = max(k - abs(d - e), 0) / k;
      d = max(d, e) + h * h * k * 0.25;
    }
    d -= grow;
    if (!cut) return d;
    // The edge is rounded off a little, like a hem.
    const c = cut(x, y, z);
    const h = max(HEM - abs(d - c), 0) / HEM;
    return max(d, c) + h * h * HEM * 0.25;
  };
  return { body, hollows, far };
}

/** A little unevenness that is the same every time. */
const wobble = (x: number, y: number, z: number): number =>
  Math.sin(x * 61 + Math.sin(y * 47) * 2) * Math.sin(y * 53 + Math.sin(z * 59) * 2) * Math.sin(z * 67 + Math.sin(x * 43) * 2);

/** The box that all lumps are in. */
function bounds(lumps: Lump[], room: number): [Vector3, Vector3] {
  const [low, high] = [new Vector3(FAR, FAR, FAR), new Vector3(-FAR, -FAR, -FAR)];
  for (const { far } of lumps) {
    const [x, y, z, radius] = far.ball!;
    low.min(new Vector3(x - radius, y - radius, z - radius));
    high.max(new Vector3(x + radius, y + radius, z + radius));
  }
  return [low.subScalar(room), high.addScalar(room)];
}

/**
 * Turns clay into a mesh: one vertex in each cell the surface runs through, pulled onto it.
 * Attribute `coat` holds the length of the hair.
 */
export function sculpt(clay: Clay): BufferGeometry {
  const { marks = [], hair = 0, ragged = 0 } = clay;
  const detail = (clay.detail ?? 0.022) * coarseness.value;
  const { body, hollows, far } = melt(clay);
  const [low, high] = bounds(body, detail * 1.6 + (clay.grow ?? 0) + 0.012);
  const [nx, ny, nz] = [high.x - low.x, high.y - low.y, high.z - low.z].map((size) => Math.max(2, Math.ceil(size / detail) + 1)) as Point;
  const values = new Float32Array(nx * ny * nz).fill(FAR);
  // Most of the box is far from the surface, so blocks of cells are left out at once.
  const leap = 4;
  for (let k = 0; k < nz; k += leap)
    for (let j = 0; j < ny; j += leap)
      for (let i = 0; i < nx; i += leap) {
        const middle = far(low.x + (i + 1.5) * detail, low.y + (j + 1.5) * detail, low.z + (k + 1.5) * detail);
        if (abs(middle) > detail * leap * 1.7) {
          if (middle < 0) for (let c = k; c < Math.min(nz, k + leap); c++) for (let b = j; b < Math.min(ny, j + leap); b++) values.fill(-FAR, i + nx * (b + ny * c), Math.min(nx, i + leap) + nx * (b + ny * c));
          continue;
        }
        for (let c = k; c < Math.min(nz, k + leap); c++)
          for (let b = j; b < Math.min(ny, j + leap); b++)
            for (let a = i; a < Math.min(nx, i + leap); a++) values[a + nx * (b + ny * c)] = far(low.x + a * detail, low.y + b * detail, low.z + c * detail);
      }

  const positions: number[] = [];
  const cells = new Int32Array(nx * ny * nz).fill(-1);
  const steps = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const at = i + nx * (j + ny * k);
        let inside = 0;
        for (const step of steps) if (values[at + step]! < 0) inside++;
        if (inside === 0 || inside === 8) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let count = 0;
        for (let from = 0; from < 8; from++)
          for (const bit of [1, 2, 4]) {
            if (from & bit) continue;
            const [a, b] = [values[at + steps[from]!]!, values[at + steps[from | bit]!]!];
            if (a < 0 === b < 0) continue;
            const t = Math.abs(a) >= FAR || Math.abs(b) >= FAR ? 0.5 : a / (a - b);
            sx += (from & 1) + (bit === 1 ? t : 0);
            sy += ((from >> 1) & 1) + (bit === 2 ? t : 0);
            sz += ((from >> 2) & 1) + (bit === 4 ? t : 0);
            count++;
          }
        cells[at] = positions.length / 3;
        positions.push(low.x + (i + sx / count) * detail, low.y + (j + sy / count) * detail, low.z + (k + sz / count) * detail);
      }

  const index: number[] = [];
  const axes = [1, nx, nx * ny] as const;
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const at = i + nx * (j + ny * k);
        for (let axis = 0; axis < 3; axis++) {
          const [here, there] = [values[at]! < 0, values[at + axes[axis]!]! < 0];
          if (here === there) continue;
          const [u, v] = [axes[(axis + 1) % 3]!, axes[(axis + 2) % 3]!];
          const [a, b, c, d] = [cells[at - u - v]!, cells[at - v]!, cells[at]!, cells[at - u]!];
          if (a < 0 || b < 0 || c < 0 || d < 0) continue;
          if (here) index.push(a, b, c, a, c, d);
          else index.push(a, c, b, a, d, c);
        }
      }

  const count = positions.length / 3;
  const [normals, colors, coats] = [new Float32Array(count * 3), new Float32Array(count * 3), new Float32Array(count)];
  const palette = new Map<number, Color>();
  const colorOf = (hex: number): Color => palette.get(hex) ?? palette.set(hex, new Color(hex)).get(hex)!;
  const e = 0.004;
  const shade = new Color();
  const n = new Vector3();
  for (let i = 0; i < count; i++) {
    let [x, y, z] = [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!];
    for (let round = 0; round < 3; round++) {
      const [a, b, c, d] = [far(x + e, y - e, z - e), far(x - e, y - e, z + e), far(x - e, y + e, z - e), far(x + e, y + e, z + e)];
      n.set(a - b - c + d, -a - b + c + d, -a + b - c + d);
      const slope = n.length() / (4 * e) || 1;
      n.normalize();
      if (round === 2) break;
      const push = Math.max(-detail, Math.min(detail, (a + b + c + d) / 4 / Math.max(0.5, slope)));
      [x, y, z] = [x - n.x * push, y - n.y * push, z - n.z * push];
    }
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    n.toArray(normals, i * 3);

    const uneven = ragged ? wobble(x, y, z) * ragged : 0;
    let [total, coat] = [0, 0];
    shade.setRGB(0, 0, 0);
    let nearest = FAR;
    const fars = body.map(({ far: each }) => {
      const d = each(x, y, z);
      nearest = Math.min(nearest, d);
      return d;
    });
    body.forEach((lump, at) => {
      const weight = Math.exp((nearest - fars[at]! + (at % 2 ? uneven : -uneven)) / 0.009);
      const color = colorOf(lump.color);
      shade.r += color.r * weight;
      shade.g += color.g * weight;
      shade.b += color.b * weight;
      coat += (lump.hair ?? hair) * weight;
      total += weight;
    });
    shade.multiplyScalar(1 / total);
    coat /= total;
    for (const { far: each, color } of hollows) {
      const amount = Math.min(1, Math.max(0, 1 - each(x, y, z) / 0.012));
      if (amount === 0) continue;
      shade.lerp(colorOf(color), amount);
      coat *= 1 - amount;
    }
    for (const { far: each, color, soft = 0.012, hair: long } of marks) {
      const amount = Math.min(1, Math.max(0, 0.5 - (each(x, y, z) + uneven) / soft));
      if (amount === 0) continue;
      shade.lerp(colorOf(color), amount);
      if (long !== undefined) coat += (long - coat) * amount;
    }
    shade.toArray(colors, i * 3);
    coats[i] = coat;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setAttribute('coat', new Float32BufferAttribute(coats, 1));
  geometry.setIndex(index);
  return geometry;
}
