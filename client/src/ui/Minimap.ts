import { Cell, Dir, Ground, blastCells, slotsOf, type BlastState, type GridPos, type MapData, type PerPlayer, type PlayerSlot, type PowerUpState } from '@bomberwaks/shared';
import { TEAM, POWER_UP_COLOR } from '../game/palette';
import { LOOKS } from '../game/places';
import { h } from './dom';

export interface MapFrame {
  cells: readonly Cell[];
  bombs: readonly { col: number; row: number }[];
  powerUps: Iterable<PowerUpState>;
  fires: readonly BlastState[];
  danger: readonly GridPos[];
  /** In tiles. Those who are out are missing. */
  players: readonly { slot: PlayerSlot; x: number; y: number }[];
  /** Where we look, as an angle. Zero is up, and it grows to the left. */
  yaw: number;
}

/** Pixels of the picture for each tile. The page shows it smaller. */
const TILE = 24;
/** It is redrawn this often. Nobody sees more on something so small. */
const EVERY_MS = 60;

const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** The whole arena from above, for someone who only sees what is in front of them. */
export class Minimap {
  readonly element = h('canvas', { class: 'minimap', hidden: true, attrs: { role: 'img', 'aria-label': 'Map of the arena' } });
  private readonly pen = this.element.getContext('2d')!;
  private map: MapData | null = null;
  private faces: PerPlayer<CanvasImageSource> | null = null;
  private local: PlayerSlot = 0;
  private drawnAt = 0;

  begin(map: MapData, faces: PerPlayer<CanvasImageSource>, local: PlayerSlot): void {
    this.map = map;
    this.faces = faces;
    this.local = local;
    this.drawnAt = 0;
    this.element.width = map.cols * TILE;
    this.element.height = map.rows * TILE;
    this.element.style.setProperty('--cols', String(map.cols));
  }

  draw(frame: MapFrame, now: number): void {
    const { map, pen } = this;
    if (!map || now - this.drawnAt < EVERY_MS) return;
    this.drawnAt = now;
    const look = LOOKS[map.place].arena;
    const tile = (col: number, row: number, color: string, gap = 0): void => {
      pen.fillStyle = color;
      pen.fillRect(col * TILE + gap, row * TILE + gap, TILE - 2 * gap, TILE - 2 * gap);
    };
    const dot = (col: number, row: number, size: number, color: string): void => {
      pen.fillStyle = color;
      pen.beginPath();
      pen.arc((col + 0.5) * TILE, (row + 0.5) * TILE, size * TILE, 0, Math.PI * 2);
      pen.fill();
    };
    frame.cells.forEach((cell, i) => {
      const [col, row] = [i % map.cols, Math.floor(i / map.cols)];
      const isWet = map.ground[i] === Ground.Water;
      tile(col, row, isWet ? '#58cfe8' : map.ground[i] === Ground.Ice ? '#d9f4ff' : css((col + row) % 2 ? look.tileDark : look.tileLight));
      if (cell === Cell.Wall) tile(col, row, css(look.wallDark), 1);
      if (cell === Cell.Crate) tile(col, row, '#b06a2e', 2);
    });
    for (const { col, row } of frame.danger) tile(col, row, 'rgb(255 60 20 / 0.45)');
    for (const blast of frame.fires) for (const { col, row } of blastCells(blast)) tile(col, row, '#ff5a1c');
    for (const { col, row, kind } of frame.powerUps) {
      dot(col, row, 0.42, '#fff');
      dot(col, row, 0.32, css(POWER_UP_COLOR[kind]));
    }
    // They beat, or they would look like a part of the floor.
    const beat = 0.34 + Math.abs(Math.sin(now / 160)) * 0.1;
    for (const { col, row } of frame.bombs) dot(col, row, beat, '#17142b');
    // We are drawn last, on top of everyone else.
    for (const player of [...frame.players].sort((a, b) => Number(a.slot === this.local) - Number(b.slot === this.local))) this.drawPlayer(player, frame.yaw);
  }

  private drawPlayer({ slot, x, y }: MapFrame['players'][number], yaw: number): void {
    const { pen } = this;
    const face = slotsOf(this.faces!).includes(slot) ? this.faces![slot] : null;
    const radius = TILE * 0.72;
    pen.save();
    pen.translate((x + 0.5) * TILE, (y + 0.5) * TILE);
    if (slot === this.local) {
      // What we have in sight.
      pen.rotate(-yaw);
      pen.fillStyle = 'rgb(255 255 255 / 0.55)';
      pen.beginPath();
      pen.moveTo(0, 0);
      pen.lineTo(-TILE * 1.5, -TILE * 2.4);
      pen.lineTo(TILE * 1.5, -TILE * 2.4);
      pen.fill();
      pen.rotate(yaw);
    }
    pen.beginPath();
    pen.arc(0, 0, radius, 0, Math.PI * 2);
    pen.fillStyle = TEAM[slot].css;
    pen.fill();
    pen.lineWidth = 3;
    pen.strokeStyle = slot === this.local ? '#ffe45c' : '#17142b';
    pen.stroke();
    pen.clip();
    if (face) pen.drawImage(face, -radius, -radius, radius * 2, radius * 2);
    pen.restore();
  }
}

/** The direction in which there is most to see at the beginning: along the open floor. */
export function openWay(map: Pick<MapData, 'cells' | 'cols' | 'rows'>, col: number, row: number, facing: Dir): Dir {
  const steps: [Dir, number, number][] = [[Dir.Up, 0, -1], [Dir.Down, 0, 1], [Dir.Left, -1, 0], [Dir.Right, 1, 0]];
  const isFree = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < map.cols && y < map.rows && map.cells[y * map.cols + x] === Cell.Floor;
  const free = steps.filter(([, dx, dy]) => isFree(col + dx, row + dy)).map(([dir]) => dir);
  return free.length === 0 || free.includes(facing) ? facing : free[0]!;
}
