import { InstancedMesh, Matrix4, Quaternion, Texture, Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { MODES, PLACES } from '@bomberwaks/shared';
import { FollowCamera } from '../src/camera/FollowCamera';
import { Backdrop } from '../src/game/Backdrop';
import { arena, tileX, tileZ } from '../src/game/palette';
import { LOOKS } from '../src/game/places';

/** The page, and what covers it at the top, at the bottom and at the sides. */
const PAGES = [[1920, 970, 66, 0, 0], [768, 1024, 80, 230, 0], [390, 760, 128, 190, 0], [844, 390, 46, 0, 131]] as const;
const HALF_AN_HOUR = 1800;

/** Lines from the camera to what must stay visible: tiles of the arena, up to the heads of the players. */
function sightLines(): { from: Vector3; to: Vector3 }[] {
  return Object.values(MODES).flatMap(({ cols, rows }) =>
    PAGES.flatMap(([width, height, top, bottom, side]) => {
      Object.assign(arena, { cols, rows });
      const camera = new FollowCamera();
      camera.setView(width, height, { top, bottom, side }, arena);
      const tiles = [0, 0.5, 1].flatMap((x) => [0, 0.5, 1].map((y) => [Math.round(x * (cols - 1)), Math.round(y * (rows - 1))] as const));
      return tiles.map(([col, row]) => {
        camera.follow(tileX(col), tileZ(row));
        camera.snap();
        camera.update(0);
        return { from: camera.camera.position.clone(), to: new Vector3(tileX(col), 1, tileZ(row)) };
      });
    }),
  );
}

afterEach(() => void Object.assign(arena, { cols: MODES.duel.cols, rows: MODES.duel.rows }));

describe('what drifts through the air', () => {
  it.each(PLACES)('never comes between the camera and the arena, in the place "%s"', (place) => {
    const lines = sightLines();
    const backdrop = new Backdrop(new Texture(), LOOKS[place]);
    const drifting = backdrop.group.children.filter((child): child is InstancedMesh => child instanceof InstancedMesh);
    expect(drifting.length).toBeGreaterThanOrEqual(2);
    const [matrix, center, size, closest, along] = [new Matrix4(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    const inTheWay = new Map<string, number>();
    for (let time = 0; time < HALF_AN_HOUR; time += 4) {
      backdrop.update(time);
      drifting.forEach((mesh, which) => {
        mesh.geometry.computeBoundingSphere();
        const { radius, center: middle } = mesh.geometry.boundingSphere!;
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, matrix);
          matrix.decompose(center, new Quaternion(), size);
          center.copy(middle).applyMatrix4(matrix);
          const reach = radius * Math.max(size.x, size.y, size.z);
          // Nothing below the ground, or higher than any camera, can be in the way.
          if (reach === 0 || center.y + reach < 0) continue;
          for (const { from, to } of lines) {
            const part = along.subVectors(to, from);
            const share = Math.min(1, Math.max(0, closest.subVectors(center, from).dot(part) / part.lengthSq()));
            if (closest.copy(from).addScaledVector(part, share).distanceTo(center) < reach) inTheWay.set(`${which}/${i}`, inTheWay.get(`${which}/${i}`) ?? time);
          }
        }
      });
    }
    expect([...inTheWay].map(([what, since]) => `${what} after ${since} s`)).toEqual([]);
  });
});
