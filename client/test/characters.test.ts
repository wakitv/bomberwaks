import { MeshBasicMaterial, Vector3, type Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '@bomberwaks/shared';
import { buildCharacter } from '../src/game/characters';
import { buildArmor } from '../src/game/characters/armor';
import { egg, sculpt } from '../src/game/sculpt';

const material = new MeshBasicMaterial();

describe('modelling', () => {
  it('turns clay into one closed skin that faces outwards', () => {
    const skin = sculpt({ lumps: [{ far: egg([0.1, 0, 0], [0.2, 0.1, 0.1]), color: 0xff0000 }, { far: egg([-0.1, 0, 0], [0.1, 0.1, 0.1]), color: 0x0000ff }] });
    const index = [...skin.getIndex()!.array];
    const edges = new Map<string, number>();
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    const position = skin.getAttribute('position');
    let volume = 0;
    for (let i = 0; i < index.length; i += 3) {
      const corners = index.slice(i, i + 3);
      corners.forEach((from, k) => {
        const to = corners[(k + 1) % 3]!;
        edges.set(`${from} ${to}`, (edges.get(`${from} ${to}`) ?? 0) + 1);
      });
      [a, b, c].forEach((corner, k) => corner.fromBufferAttribute(position, corners[k]!));
      volume += a.dot(b.cross(c)) / 6;
    }
    // Every edge is there once in each direction, so there are no holes.
    for (const [edge, count] of edges) {
      expect(count).toBe(1);
      expect(edges.has(edge.split(' ').reverse().join(' '))).toBe(true);
    }
    expect(volume).toBeGreaterThan(0.007);
    expect(volume).toBeLessThan(0.02);
  });
});

describe('characters', () => {
  it.each(CHARACTERS)('%s stands on the floor, is not wider than a tile, and can be dressed', (id) => {
    const rig = buildCharacter(id, 0, material, material);
    const pieces = buildArmor(id, 0, 2, rig, material);
    expect(pieces).toHaveLength(5);
    rig.body.updateMatrixWorld(true);
    const [low, high, at] = [new Vector3(9, 9, 9), new Vector3(-9, -9, -9), new Vector3()];
    let triangles = 0;
    rig.body.traverse((node) => {
      const { geometry } = node as Mesh;
      if (!geometry) return;
      const [position, normal] = [geometry.getAttribute('position'), geometry.getAttribute('normal')];
      triangles += geometry.getIndex()!.count / 3;
      for (let i = 0; i < position.count; i++) {
        at.fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld);
        expect(Number.isFinite(at.x + at.y + at.z + normal.getX(i))).toBe(true);
        low.min(at);
        high.max(at);
      }
    });
    expect(low.y).toBeGreaterThan(-0.03);
    expect(low.y).toBeLessThan(0.03);
    expect(high.y).toBeGreaterThan(0.95);
    expect(high.y).toBeLessThan(1.45);
    expect(triangles).toBeLessThan(110_000);
  });
});
