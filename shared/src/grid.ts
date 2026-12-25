import { GRID_COLS, GRID_ROWS } from './constants';
import { Cell, Dir, type BlastState, type GridPos, type MapData } from './types';

export const DIR_DELTA: Record<Dir, { dx: number; dy: number }> = {
  [Dir.None]: { dx: 0, dy: 0 },
  [Dir.Up]: { dx: 0, dy: -1 },
  [Dir.Down]: { dx: 0, dy: 1 },
  [Dir.Left]: { dx: -1, dy: 0 },
  [Dir.Right]: { dx: 1, dy: 0 },
};

/** In the order of BlastArms. */
export const ARM_DIRS = [Dir.Up, Dir.Down, Dir.Left, Dir.Right] as const;
/** In the order of BlastCorners. */
export const CORNER_DELTAS = [
  { dx: -1, dy: -1 },
  { dx: 1, dy: -1 },
  { dx: -1, dy: 1 },
  { dx: 1, dy: 1 },
] as const;

export function cellIndex(col: number, row: number, cols: number = GRID_COLS): number {
  return row * cols + col;
}

export function inBounds(col: number, row: number, cols: number = GRID_COLS, rows: number = GRID_ROWS): boolean {
  return col >= 0 && row >= 0 && col < cols && row < rows;
}

/** Tiles outside the arena read as walls. */
export function cellAt(map: Pick<MapData, 'cells' | 'cols' | 'rows'>, col: number, row: number): Cell {
  if (!inBounds(col, row, map.cols, map.rows)) return Cell.Wall;
  return map.cells[cellIndex(col, row, map.cols)]!;
}

export type BlastPart = 'core' | 'arm' | 'tip' | 'corner';

export interface BlastCell extends GridPos {
  part: BlastPart;
  dir: Dir;
  /** Tiles from the centre. */
  distance: number;
}

/** The exact tiles a blast covers. The server uses this for damage and the client for drawing. */
export function blastCells(blast: Pick<BlastState, 'col' | 'row' | 'arms' | 'corners'>): BlastCell[] {
  const cells: BlastCell[] = [{ col: blast.col, row: blast.row, part: 'core', dir: Dir.None, distance: 0 }];
  ARM_DIRS.forEach((dir, arm) => {
    const { dx, dy } = DIR_DELTA[dir];
    const length = blast.arms[arm]!;
    for (let distance = 1; distance <= length; distance++) {
      cells.push({
        col: blast.col + dx * distance,
        row: blast.row + dy * distance,
        part: distance === length ? 'tip' : 'arm',
        dir,
        distance,
      });
    }
  });
  CORNER_DELTAS.forEach(({ dx, dy }, corner) => {
    if (!blast.corners[corner]) return;
    cells.push({ col: blast.col + dx, row: blast.row + dy, part: 'corner', dir: Dir.None, distance: 1 });
  });
  return cells;
}
