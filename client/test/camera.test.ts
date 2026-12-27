import { afterEach, describe, expect, it } from 'vitest';
import { MODES, type GameMode } from '@bomberwaks/shared';
import { FollowCamera, SMALLEST_TILE, type Covered } from '../src/camera/FollowCamera';
import { arena, tileX, tileZ } from '../src/game/palette';

/** The size of the page, and what covers it: the strip at the top and the touch controls. */
const PAGES: [name: string, width: number, height: number, covered: Covered][] = [
  ['a monitor', 1920, 970, { top: 66, bottom: 0, side: 0 }],
  ['a laptop', 1366, 650, { top: 66, bottom: 0, side: 0 }],
  ['a tablet', 768, 1024, { top: 80, bottom: 230, side: 0 }],
  ['an upright phone', 390, 760, { top: 128, bottom: 190, side: 0 }],
  ['a small upright phone', 320, 568, { top: 128, bottom: 150, side: 0 }],
  ['a sideways phone', 844, 390, { top: 46, bottom: 0, side: 131 }],
  ['a small sideways phone', 568, 320, { top: 44, bottom: 0, side: 88 }],
];
const EVERYWHERE = (['duel', 'squad'] as const).flatMap((mode) => PAGES.map((page) => [mode, ...page] as const));
const ROOMY = EVERYWHERE.filter(([, , width]) => width > 1200);
/** The upper edge of a name tag, in tiles above the ground. */
const TAG_TOP = 1.8;

function cameraFor(width: number, height: number, covered: Covered, mode: GameMode = 'duel'): FollowCamera {
  const { cols, rows } = MODES[mode];
  Object.assign(arena, { cols, rows });
  const camera = new FollowCamera();
  camera.setView(width, height, covered, arena);
  return camera;
}

function lookAt(camera: FollowCamera, col: number, row: number): void {
  camera.follow(tileX(col), tileZ(row));
  camera.snap();
  camera.update(0);
}

afterEach(() => void Object.assign(arena, { cols: MODES.duel.cols, rows: MODES.duel.rows }));

describe('the camera', () => {
  it.each(EVERYWHERE)('always shows the own player and their name, in a %s on %s', (mode, _, width, height, covered) => {
    const camera = cameraFor(width, height, covered, mode);
    for (let col = 0; col < arena.cols; col++) {
      for (let row = 0; row < arena.rows; row++) {
        lookAt(camera, col, row);
        const [x, z] = [tileX(col), tileZ(row)];
        for (const point of [camera.locate(x - 0.45, 0, z + 0.45), camera.locate(x + 0.45, 0, z + 0.45), camera.locate(x - 0.45, TAG_TOP, z), camera.locate(x + 0.45, TAG_TOP, z)]) {
          expect(point.x).toBeGreaterThan(covered.side);
          expect(point.x).toBeLessThan(width - covered.side);
          expect(point.y).toBeGreaterThan(covered.top);
          expect(point.y).toBeLessThan(height - covered.bottom);
        }
      }
    }
  });

  it.each(ROOMY)('shows the whole arena of a %s on %s, wherever the player is', (mode, _, width, height, covered) => {
    const camera = cameraFor(width, height, covered, mode);
    const [right, front] = [arena.cols / 2, arena.rows / 2];
    for (const [col, row] of [[0, 0], [arena.cols - 1, 0], [0, arena.rows - 1], [arena.cols - 1, arena.rows - 1]] as const) {
      lookAt(camera, col, row);
      for (const [x, z] of [[-right, -front], [right, -front], [-right, front], [right, front]] as const) {
        const point = camera.locate(x, 0, z);
        expect(point.x).toBeGreaterThan(0);
        expect(point.x).toBeLessThan(width);
        expect(point.y).toBeGreaterThan(covered.top);
        expect(point.y).toBeLessThan(height);
      }
    }
  });

  it.each(EVERYWHERE)('keeps tiles large enough to play, in a %s on %s', (mode, _, width, height, covered) => {
    const camera = cameraFor(width, height, covered, mode);
    lookAt(camera, (arena.cols - 1) / 2, (arena.rows - 1) / 2);
    expect(camera.locate(0.5, 0, 0).x - camera.locate(-0.5, 0, 0).x).toBeGreaterThan(SMALLEST_TILE - 1);
  });

  it('glides after the player instead of jumping', () => {
    const camera = cameraFor(360, 640, { top: 128, bottom: 160, side: 0 });
    lookAt(camera, 0, 5);
    const start = camera.camera.position.x;
    lookAt(camera, 12, 5);
    const goal = camera.camera.position.x;
    expect(goal - start).toBeGreaterThan(3);

    lookAt(camera, 0, 5);
    camera.follow(tileX(12), tileZ(5));
    let before = start;
    for (let frame = 0; frame < 120; frame++) {
      camera.update(1 / 60);
      const { x } = camera.camera.position;
      expect(x).toBeGreaterThan(before - 1e-9);
      expect(x - before).toBeLessThan((goal - start) * 0.1);
      before = x;
    }
    expect(goal - before).toBeLessThan(0.01);
  });

  it('only shakes if the player wants it to', () => {
    const camera = cameraFor(1366, 650, { top: 66, bottom: 0, side: 0 });
    lookAt(camera, 0, 10);
    const still = camera.camera.position.clone();
    camera.shakeEnabled = false;
    camera.shake(1);
    camera.update(1 / 60);
    expect(camera.camera.position.distanceTo(still)).toBeLessThan(1e-6);
    camera.shakeEnabled = true;
    camera.shake(1);
    camera.update(1 / 60);
    expect(camera.camera.position.distanceTo(still)).toBeGreaterThan(0);
  });
});
