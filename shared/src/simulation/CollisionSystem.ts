import { blastCells, cellIndex, inBounds } from '../grid';
import type { MotionWorld } from '../movement';
import { Cell, type BlastState } from '../types';
import type { BlastWorld } from './explosions';

/** Owns the arena grid and answers every "what is on this tile?" question. */
export class CollisionSystem implements MotionWorld, BlastWorld {
  readonly cells: Cell[];
  private readonly bombCells = new Set<number>();
  /** Burning blasts by tile. */
  private readonly burning = new Map<number, BlastState[]>();

  constructor(cells: readonly Cell[]) {
    this.cells = [...cells];
  }

  isSolid(col: number, row: number): boolean {
    return !inBounds(col, row) || this.cells[cellIndex(col, row)] !== Cell.Floor;
  }

  isWall(col: number, row: number): boolean {
    return !inBounds(col, row) || this.cells[cellIndex(col, row)] === Cell.Wall;
  }

  isCrate(col: number, row: number): boolean {
    return inBounds(col, row) && this.cells[cellIndex(col, row)] === Cell.Crate;
  }

  hasBomb(col: number, row: number): boolean {
    return this.bombCells.has(cellIndex(col, row));
  }

  addBomb(col: number, row: number): void {
    this.bombCells.add(cellIndex(col, row));
  }

  removeBomb(col: number, row: number): void {
    this.bombCells.delete(cellIndex(col, row));
  }

  removeCrate(index: number): void {
    if (this.cells[index] === Cell.Crate) this.cells[index] = Cell.Floor;
  }

  addBlast(blast: BlastState): void {
    for (const { col, row } of blastCells(blast)) {
      const index = cellIndex(col, row);
      const list = this.burning.get(index);
      if (list) list.push(blast);
      else this.burning.set(index, [blast]);
    }
  }

  removeBlast(blast: BlastState): void {
    for (const { col, row } of blastCells(blast)) {
      const index = cellIndex(col, row);
      const rest = this.burning.get(index)?.filter((other) => other !== blast);
      if (rest?.length) this.burning.set(index, rest);
      else this.burning.delete(index);
    }
  }

  blastsAt(col: number, row: number): readonly BlastState[] {
    return this.burning.get(cellIndex(col, row)) ?? [];
  }
}
