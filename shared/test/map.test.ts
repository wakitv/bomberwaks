import { describe, expect, it } from 'vitest';
import {
  Cell,
  DIR_DELTA,
  Dir,
  LAYOUTS,
  PLACES,
  SPECIALS,
  Ground,
  MODES,
  buildArena,
  cellAt,
  cellIndex,
  generateArena,
  inBounds,
  seededRandom,
  tileOfIndex,
  type GridPos,
  type MapData,
} from '../src';

const STEPS = [Dir.Up, Dir.Down, Dir.Left, Dir.Right].map((dir) => DIR_DELTA[dir]);

function reachable(map: MapData, from: GridPos, canEnter: (cell: Cell) => boolean): GridPos[] {
  const seen = new Set([cellIndex(from.col, from.row, map)]);
  const found = [from];
  for (const { col, row } of found) {
    for (const { dx, dy } of STEPS) {
      const next = { col: col + dx, row: row + dy };
      const index = cellIndex(next.col, next.row, map);
      if (!inBounds(next.col, next.row, map) || seen.has(index) || !canEnter(cellAt(map, next.col, next.row))) continue;
      seen.add(index);
      found.push(next);
    }
  }
  return found;
}

/** Tiles a first bomb would hit. */
function firstBlast(map: MapData, bomb: GridPos, range: number): { hit: Set<number>; crates: number } {
  const hit = new Set([cellIndex(bomb.col, bomb.row, map)]);
  let crates = 0;
  for (const { dx, dy } of STEPS) {
    for (let d = 1; d <= range; d++) {
      const cell = cellAt(map, bomb.col + dx * d, bomb.row + dy * d);
      if (cell === Cell.Wall) break;
      hit.add(cellIndex(bomb.col + dx * d, bomb.row + dy * d, map));
      if (cell === Cell.Crate) {
        crates++;
        break;
      }
    }
  }
  return { hit, crates };
}

describe.each(LAYOUTS)('$name', (layout) => {
  const { cols, rows, players } = MODES[layout.mode];
  /** The same place from everyone's point of view. */
  const views = [
    ({ col, row }: GridPos): GridPos => ({ col, row }),
    ({ col, row }: GridPos): GridPos => ({ col: cols - 1 - col, row: rows - 1 - row }),
    ({ col, row }: GridPos): GridPos => ({ col, row: rows - 1 - row }),
    ({ col, row }: GridPos): GridPos => ({ col: cols - 1 - col, row }),
  ].slice(0, players);

  it('has the right size and looks the same to everyone', () => {
    expect(layout.rows).toHaveLength(rows);
    for (const row of layout.rows) expect(row).toHaveLength(cols);
    const plain = layout.rows.map((row) => row.replace(/[1-4]/g, 'S'));
    for (const view of views) {
      const seen = plain.map((line, row) => [...line].map((_, col) => view({ col, row })).map((pos) => plain[pos.row]![pos.col]).join(''));
      expect(seen).toEqual(plain);
    }
  });

  it('is fair and playable for every seed', () => {
    for (let seed = 0; seed < 200; seed++) {
      const { map, drops } = buildArena(layout, seededRandom(seed));
      map.cells.forEach((cell, i) => {
        for (const view of views) {
          const { col, row } = view(tileOfIndex(i, map));
          expect(cellAt(map, col, row)).toBe(cell);
          expect(drops.get(cellIndex(col, row, map))).toBe(drops.get(i));
        }
      });
      for (const index of drops.keys()) expect(map.cells[index]).toBe(Cell.Crate);
      // Everyone finds as much as the others.
      expect(drops.size).toBe(11 * players);
      expect(map.spawns).toEqual(views.map((view) => view({ col: 0, row: rows - 1 })));

      for (const spawn of map.spawns) {
        // Everything except walls can be reached once crates are out of the way.
        const open = map.cells.filter((cell) => cell !== Cell.Wall).length;
        expect(reachable(map, spawn, (cell) => cell !== Cell.Wall)).toHaveLength(open);

        // Somewhere near the spawn, a first bomb breaks a crate and can be escaped.
        const zone = reachable(map, spawn, (cell) => cell === Cell.Floor);
        expect(zone.length).toBeGreaterThanOrEqual(4);
        const usable = zone.some((bomb) => {
          const { hit, crates } = firstBlast(map, bomb, 2);
          return crates > 0 && zone.some(({ col, row }) => !hit.has(cellIndex(col, row, map)));
        });
        expect(usable).toBe(true);
      }
    }
  });
});

describe.each(PLACES)('the special of %s', (place) => {
  it.each(LAYOUTS)('is there for everyone in $name, and leaves the start alone', (layout) => {
    const { cols, rows, players } = MODES[layout.mode];
    for (let seed = 0; seed < 60; seed++) {
      const { map, drops } = buildArena(layout, seededRandom(seed), place);
      const { ground, tunnels, cells, spawns, pads } = map;
      expect(drops.size).toBe(11 * players);
      const special = ground.flatMap((kind, index) => (kind === Ground.Plain ? [] : [index]));
      for (const index of special) {
        const { col, row } = tileOfIndex(index, map);
        const [across, down] = [cols - 1 - col, rows - 1 - row];
        const others = players === 2 ? [[across, down]] : [[across, down], [across, row], [col, down]];
        for (const [x, y] of others) expect(ground[cellIndex(x!, y!, map)]).toBe(ground[index]);
        expect(ground[index]).toBe(SPECIALS[place].ground);
        expect(cells[index]).not.toBe(Cell.Wall);
        expect(pads).not.toContainEqual({ col, row });
        for (const spawn of spawns) expect(Math.abs(spawn.col - col) + Math.abs(spawn.row - row)).toBeGreaterThan(2);
      }
      const walkable = cells.filter((cell) => cell !== Cell.Wall).length;
      if (SPECIALS[place].ground === Ground.Plain) expect(special).toEqual([]);
      else expect(special.length / walkable).toSatisfy((share: number) => share > 0.1 && share < 0.22);

      // The middle is as far from everyone. There is always a tunnel, and nothing in front of it.
      if (!SPECIALS[place].hasTunnels) expect(tunnels).toEqual({ rows: [], cols: [] });
      else {
        expect(tunnels.rows.length + tunnels.cols.length).toBeGreaterThan(0);
        for (const row of tunnels.rows) expect([row, cellAt(map, 0, row), cellAt(map, cols - 1, row)]).toEqual([(rows - 1) / 2, Cell.Floor, Cell.Floor]);
        for (const col of tunnels.cols) expect([col, cellAt(map, col, 0), cellAt(map, col, rows - 1)]).toEqual([(cols - 1) / 2, Cell.Floor, Cell.Floor]);
      }
    }
  });
});

it.each(['duel', 'squad'] as const)('plays every %s with another layout at another place than the last one', (mode) => {
  const random = seededRandom(3);
  let previous: MapData | undefined;
  const places = new Map<string, number>();
  for (let i = 0; i < 50; i++) {
    const { map } = generateArena(mode, random, previous);
    expect(map).toMatchObject({ cols: MODES[mode].cols, rows: MODES[mode].rows });
    expect(map.id).not.toBe(previous?.id);
    expect(map.place).not.toBe(previous?.place);
    places.set(map.place, (places.get(map.place) ?? 0) + 1);
    previous = map;
  }
  expect([...places.keys()].sort()).toEqual([...PLACES].sort());
  expect(Math.min(...places.values())).toBeGreaterThan(8);
});
