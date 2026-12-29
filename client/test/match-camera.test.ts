import { describe, expect, it } from 'vitest';
import { Cell, DEFAULT_RULES, Dir, LAYOUTS, MODES, PLACES, buildArena, seededRandom } from '@bomberwaks/shared';
import { MatchCamera } from '../src/camera/MatchCamera';
import { yawOf } from '../src/controls/Steering';
import { arena } from '../src/game/palette';
import { openWay } from '../src/ui/Minimap';

const PAGES = [[1366, 680], [844, 390], [390, 760], [320, 568]] as const;
const NOTHING = { top: 60, bottom: 0, side: 0 };

function cameraFor(width: number, height: number): MatchCamera {
  Object.assign(arena, MODES.duel);
  const camera = new MatchCamera();
  camera.shakeEnabled = true;
  camera.setView(width, height, NOTHING, arena);
  return camera;
}

describe('the camera of a match', () => {
  it.each(PAGES)('sees what is ahead through the eyes of the player, on %i x %i', (width, height) => {
    const camera = cameraFor(width, height);
    for (const [dir, dx, dz] of [[Dir.Up, 0, -1], [Dir.Down, 0, 1], [Dir.Left, -1, 0], [Dir.Right, 1, 0]] as const) {
      camera.show('eyes', 0);
      camera.follow(2, 3);
      camera.lookTo(yawOf(dir));
      camera.snap();
      camera.update(0.016);
      const ahead = camera.locate(2 + dx * 3, 0.8, 3 + dz * 3);
      expect(ahead.x).toBeCloseTo(width / 2, 0);
      expect(ahead.y).toBeGreaterThan(0.2 * height);
      expect(ahead.y).toBeLessThan(0.7 * height);
      // Both sides of the way, three tiles ahead.
      for (const side of [-1, 1]) {
        const { x } = camera.locate(2 + dx * 3 + dz * side, 0.4, 3 + dz * 3 + dx * side);
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(width);
      }
      expect(camera.isInside(2, 3)).toBe(true);
      // Someone on the next tile is seen, and not cut away.
      expect(camera.isInside(2 + dx, 3 + dz)).toBe(false);
    }
  });

  it('points to the shorter side for whoever is behind', () => {
    const camera = cameraFor(1366, 680);
    camera.show('eyes', 0);
    camera.follow(0, 0);
    camera.lookTo(yawOf(Dir.Up));
    camera.snap();
    camera.update(0.016);
    expect(camera.locate(-2, 0.5, 5).x).toBeLessThan(0);
    expect(camera.locate(2, 0.5, 5).x).toBeGreaterThan(1366);
  });

  it('flies from above down to the player without a cut', () => {
    const camera = cameraFor(1366, 680);
    camera.follow(-6, 5);
    camera.snap();
    camera.update(0.016);
    expect(camera.isInside(-6, 5)).toBe(false);
    const start = camera.camera.position.clone();
    expect(start.y).toBeGreaterThan(8);
    camera.show('eyes', 1.7);
    let before = start;
    for (let i = 0; i < 102; i++) {
      camera.update(1 / 60);
      const { position } = camera.camera;
      expect(position.distanceTo(before)).toBeLessThan(1);
      before = position.clone();
    }
    expect(camera.isInside(-6, 5)).toBe(true);
  });

  it('shakes in an explosion, but only if that is wanted', () => {
    for (const wanted of [true, false]) {
      const camera = cameraFor(1366, 680);
      camera.shakeEnabled = wanted;
      camera.show('eyes', 0);
      camera.follow(0, 0);
      camera.shake(1);
      let moved = 0;
      for (let i = 0; i < 10; i++) {
        camera.update(1 / 60);
        moved += Math.abs(camera.camera.position.y - 1.5);
      }
      if (wanted) expect(moved).toBeGreaterThan(0.01);
      else expect(moved).toBeLessThan(1e-9);
    }
  });
});

describe('the first look', () => {
  it('goes along the open floor in every corner', () => {
    for (const layout of LAYOUTS) {
      for (const place of PLACES) {
        const { map } = buildArena(layout, seededRandom(4), place);
        for (const { col, row } of map.spawns) {
          for (const facing of [Dir.Up, Dir.Down, Dir.Left, Dir.Right] as const) {
            const way = openWay(map, col, row, facing);
            const [dx, dy] = { [Dir.Up]: [0, -1], [Dir.Down]: [0, 1], [Dir.Left]: [-1, 0], [Dir.Right]: [1, 0], [Dir.None]: [0, 0] }[way] as [number, number];
            expect(map.cells[(row + dy) * map.cols + col + dx]).toBe(Cell.Floor);
          }
        }
      }
    }
    expect(DEFAULT_RULES.countdownMs).toBeGreaterThan(2300);
  });
});
