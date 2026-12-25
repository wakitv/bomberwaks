import { Cell, DIR_DELTA, Dir, GRID_COLS, GRID_ROWS, cellAt, cellIndex, inBounds, type GridPos, type MapData } from '@bomberwaks/shared';
import { describe, expect, it } from 'vitest';
import { LAYOUTS, buildArena, generateArena } from '../src/MapGenerator';
import { seededRandom } from '../src/random';

const STEPS = [Dir.Up, Dir.Down, Dir.Left, Dir.Right].map((dir) => DIR_DELTA[dir]);

function reachable(map: MapData, from: GridPos, canEnter: (cell: Cell) => boolean): GridPos[] {
  const seen = new Set([cellIndex(from.col, from.row)]);
  const found = [from];
  for (const { col, row } of found) {
    for (const { dx, dy } of STEPS) {
      const next = { col: col + dx, row: row + dy };
      const index = cellIndex(next.col, next.row);
      if (!inBounds(next.col, next.row) || seen.has(index) || !canEnter(cellAt(map, next.col, next.row))) continue;
      seen.add(index);
      found.push(next);
    }
  }
  return found;
}

/** Tiles a first bomb would hit. */
function firstBlast(map: MapData, bomb: GridPos, range: number): { hit: Set<number>; crates: number } {
  const hit = new Set([cellIndex(bomb.col, bomb.row)]);
  let crates = 0;
  for (const { dx, dy } of STEPS) {
    for (let d = 1; d <= range; d++) {
      const cell = cellAt(map, bomb.col + dx * d, bomb.row + dy * d);
      if (cell === Cell.Wall) break;
      hit.add(cellIndex(bomb.col + dx * d, bomb.row + dy * d));
      if (cell === Cell.Crate) {
        crates++;
        break;
      }
    }
  }
  return { hit, crates };
}

describe.each(LAYOUTS)('$name', (layout) => {
  it('is 13 by 11 and looks the same from both sides', () => {
    expect(layout.rows).toHaveLength(GRID_ROWS);
    for (const row of layout.rows) expect(row).toHaveLength(GRID_COLS);
    const turned = layout.rows.map((row) => [...row].reverse().join('')).reverse().join('\n');
    const swapped = turned.replace(/[12]/g, (spawn) => (spawn === '1' ? '2' : '1'));
    expect(swapped).toBe(layout.rows.join('\n'));
  });

  it('is fair and playable for every seed', () => {
    for (let seed = 0; seed < 200; seed++) {
      const { map, drops } = buildArena(layout, seededRandom(seed));
      const last = map.cells.length - 1;
      expect(map.cells.every((cell, i) => cell === map.cells[last - i])).toBe(true);
      for (const [index, kind] of drops) {
        expect(map.cells[index]).toBe(Cell.Crate);
        expect(drops.get(last - index)).toBe(kind);
      }
      expect(map.spawns).toEqual([{ col: 0, row: 10 }, { col: 12, row: 0 }]);

      for (const spawn of map.spawns) {
        // Everything except walls can be reached once crates are out of the way.
        const open = map.cells.filter((cell) => cell !== Cell.Wall).length;
        expect(reachable(map, spawn, (cell) => cell !== Cell.Wall)).toHaveLength(open);

        // Somewhere near the spawn, a first bomb breaks a crate and can be escaped.
        const zone = reachable(map, spawn, (cell) => cell === Cell.Floor);
        expect(zone.length).toBeGreaterThanOrEqual(4);
        const usable = zone.some((bomb) => {
          const { hit, crates } = firstBlast(map, bomb, 2);
          return crates > 0 && zone.some(({ col, row }) => !hit.has(cellIndex(col, row)));
        });
        expect(usable).toBe(true);
      }
    }
  });
});

it('does not repeat the previous arena', () => {
  const random = seededRandom(3);
  let previous: string | undefined;
  for (let i = 0; i < 50; i++) {
    const { map } = generateArena(random, previous);
    expect(map.id).not.toBe(previous);
    previous = map.id;
  }
});
