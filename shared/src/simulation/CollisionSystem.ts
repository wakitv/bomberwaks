import { blastCells, cellIndex, inBounds, terrainOf, type Terrain } from '../grid';
import type { MotionWorld } from '../movement';
import { Cell, type BlastState, type GridSize, type MapData } from '../types';
import type { BlastWorld } from './explosions';

/** Owns the arena grid and answers every "what is on this tile?" question. */
export class CollisionSystem implements MotionWorld, BlastWorld, Terrain {
  readonly cells: Cell[];
  readonly passage: Terrain['passage'];
  readonly groundAt: Terrain['groundAt'];
  readonly isWater: Terrain['isWater'];
  private readonly size: GridSize;
  private readonly bombCells = new Set<number>();
  /** Burning blasts by tile. */
  private readonly burning = new Map<number, BlastState[]>();

  constructor(map: MapData) {
    const { cells, cols, rows } = map;
    ({ passage: this.passage, groundAt: this.groundAt, isWater: this.isWater } = terrainOf(map));
    this.cells = [...cells];
    this.size = { cols, rows };
  }

  indexOf(col: number, row: number): number {
    return cellIndex(col, row, this.size);
  }

  isSolid(col: number, row: number): boolean {
    return !inBounds(col, row, this.size) || this.cells[this.indexOf(col, row)] !== Cell.Floor;
  }

  isWall(col: number, row: number): boolean {
    return !inBounds(col, row, this.size) || this.cells[this.indexOf(col, row)] === Cell.Wall;
  }

  isCrate(col: number, row: number): boolean {
    return inBounds(col, row, this.size) && this.cells[this.indexOf(col, row)] === Cell.Crate;
  }

  hasBomb(col: number, row: number): boolean {
    return this.bombCells.has(this.indexOf(col, row));
  }

  addBomb(col: number, row: number): void {
    this.bombCells.add(this.indexOf(col, row));
  }

  removeBomb(col: number, row: number): void {
    this.bombCells.delete(this.indexOf(col, row));
  }

  removeCrate(index: number): void {
    if (this.cells[index] === Cell.Crate) this.cells[index] = Cell.Floor;
  }

  addBlast(blast: BlastState): void {
    for (const { col, row } of blastCells(blast)) {
      const index = this.indexOf(col, row);
      const list = this.burning.get(index);
      if (list) list.push(blast);
      else this.burning.set(index, [blast]);
    }
  }

  removeBlast(blast: BlastState): void {
    for (const { col, row } of blastCells(blast)) {
      const index = this.indexOf(col, row);
      const rest = this.burning.get(index)?.filter((other) => other !== blast);
      if (rest?.length) this.burning.set(index, rest);
      else this.burning.delete(index);
    }
  }

  blastsAt(col: number, row: number): readonly BlastState[] {
    return this.burning.get(this.indexOf(col, row)) ?? [];
  }
}
