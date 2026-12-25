import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  Vector3,
  type ColorRepresentation,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/*
 * Small modelling kit. Everything in the game is built from bevelled boxes and
 * simple solids with colours stored per vertex, so a whole model can be merged
 * into one mesh and drawn with one shared material.
 */

export interface Placement {
  at?: [number, number, number];
  rotate?: [number, number, number];
  scale?: number | [number, number, number];
}

const scratch = new Matrix4();

export function place(geometry: BufferGeometry, { at, rotate, scale }: Placement): BufferGeometry {
  scratch.compose(
    new Vector3(...(at ?? [0, 0, 0])),
    new Quaternion().setFromEuler(new Euler(...(rotate ?? [0, 0, 0]))),
    typeof scale === 'number' ? new Vector3(scale, scale, scale) : new Vector3(...(scale ?? [1, 1, 1])),
  );
  return geometry.applyMatrix4(scratch);
}

/**
 * Paints a geometry in one colour. `shade` darkens it towards the bottom, a
 * cheap stand-in for the soft shadow where an object meets the ground.
 */
export function paint(geometry: BufferGeometry, color: ColorRepresentation, shade = 0): BufferGeometry {
  const base = new Color(color);
  const position = geometry.getAttribute('position');
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const height = Math.max(1e-4, max.y - min.y);
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const light = 1 - shade * (1 - (position.getY(i) - min.y) / height);
    colors[i * 3] = base.r * light;
    colors[i * 3 + 1] = base.g * light;
    colors[i * 3 + 2] = base.b * light;
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

/**
 * A box with bevelled edges in 44 triangles. Normals are blended across the
 * bevels, so it shades like a rounded box at a fraction of the cost.
 */
export function chamferBox(width: number, height: number, depth: number, bevel = 0.04): BufferGeometry {
  const half = [width / 2, height / 2, depth / 2] as const;
  const c = Math.min(bevel, half[0] * 0.95, half[1] * 0.95, half[2] * 0.95);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];

  // Each corner has three vertices, one on each of the faces that meet there.
  for (let corner = 0; corner < 8; corner++) {
    const sign = [corner & 1 ? 1 : -1, corner & 2 ? 1 : -1, corner & 4 ? 1 : -1] as const;
    for (let axis = 0; axis < 3; axis++) {
      const p = [0, 1, 2].map((k) => sign[k]! * (half[k]! - (k === axis ? 0 : c))) as [number, number, number];
      positions.push(...p);
      normals.push(...[0, 1, 2].map((k) => (k === axis ? sign[k]! : 0)));
      const u = [p[0] / width, p[1] / height, p[2] / depth] as const;
      if (axis === 0) uvs.push(0.5 - sign[0] * u[2], 0.5 + u[1]);
      else if (axis === 1) uvs.push(0.5 + u[0], 0.5 - sign[1] * u[2]);
      else uvs.push(0.5 + sign[2] * u[0], 0.5 + u[1]);
    }
  }

  const a = new Vector3();
  const b = new Vector3();
  const d = new Vector3();
  const triangle = (i: number, j: number, k: number) => {
    a.fromArray(positions, i * 3);
    b.fromArray(positions, j * 3);
    d.fromArray(positions, k * 3);
    // The box surrounds the origin, so an outward triangle faces away from it.
    const outward = b.clone().sub(a).cross(d.clone().sub(a)).dot(a.clone().add(b).add(d)) > 0;
    index.push(...(outward ? [i, j, k] : [i, k, j]));
  };
  const quad = (i: number, j: number, k: number, l: number) => {
    triangle(i, j, k);
    triangle(j, l, k);
  };
  const bits = [1, 2, 4] as const;
  for (let axis = 0; axis < 3; axis++) {
    const [p, q] = [bits[(axis + 1) % 3]!, bits[(axis + 2) % 3]!];
    for (const side of [0, bits[axis]!]) {
      const v = (corner: number) => corner * 3 + axis;
      quad(v(side), v(side | p), v(side | q), v(side | p | q));
    }
    // The four bevels that run along this axis join the two other faces.
    const [f, g] = [(axis + 1) % 3, (axis + 2) % 3];
    for (const edge of [0, p, q, p | q]) {
      const near = edge * 3;
      const far = (edge | bits[axis]!) * 3;
      quad(near + f, near + g, far + f, far + g);
    }
  }
  for (let corner = 0; corner < 8; corner++) triangle(corner * 3, corner * 3 + 1, corner * 3 + 2);

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return geometry;
}

export interface BlockOptions extends Placement {
  size: [number, number, number];
  color: ColorRepresentation;
  bevel?: number;
  shade?: number;
}

/** A painted, positioned box. */
export function block({ size, color, bevel = 0.04, shade = 0, ...placement }: BlockOptions): BufferGeometry {
  return place(paint(chamferBox(...size, bevel), color, shade), placement);
}

/** Paints and positions any other geometry. */
export function solid(
  geometry: BufferGeometry,
  color: ColorRepresentation,
  { shade = 0, ...placement }: Placement & { shade?: number } = {},
): BufferGeometry {
  return place(paint(geometry, color, shade), placement);
}

/** Squeezes a geometry's texture coordinates into one part of a texture atlas. */
export function atlas(geometry: BufferGeometry, u0: number, v0: number, u1: number, v1: number): BufferGeometry {
  const uv = geometry.getAttribute('uv') as BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
  return geometry;
}

export function merge(parts: BufferGeometry[]): BufferGeometry {
  const uniform = parts.map((part) => (part.index ? part.toNonIndexed() : part));
  const merged = mergeGeometries(uniform, false);
  if (!merged) throw new Error('Geometries with different attributes cannot be merged');
  for (const part of parts) part.dispose();
  return merged;
}
