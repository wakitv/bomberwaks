import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { arena } from './palette';

/** Pixels per tile. Few are enough for something this soft. */
const TILE = 14;
/** So many tiles around the arena, up to the middle of the parapet. */
const EDGE = 0.5;
/** Where the parapet begins, in tiles from the edge of the picture. */
const RAIL = 0.37;

/** The soft shade on the floor next to everything that stands on it, where little light gets to. */
export class Occlusion {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly canvas = document.createElement('canvas');
  private readonly pen = this.canvas.getContext('2d')!;
  private texture: CanvasTexture | null = null;

  constructor() {
    this.mesh = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    this.mesh.position.y = 0.006;
    this.mesh.renderOrder = 1;
  }

  /** `isTaken` says whether something stands on a tile. */
  draw(isTaken: (index: number) => boolean): void {
    const { cols, rows } = arena;
    const { canvas, pen } = this;
    const [width, height] = [(cols + 2 * EDGE) * TILE, (rows + 2 * EDGE) * TILE];
    if (!this.texture || canvas.width !== width || canvas.height !== height) {
      [canvas.width, canvas.height] = [width, height];
      this.texture?.dispose();
      // A texture cannot change its size.
      this.texture = new CanvasTexture(canvas);
      this.mesh.material.map = this.texture;
      this.mesh.material.needsUpdate = true;
      this.mesh.scale.set(cols + 2 * EDGE, 1, rows + 2 * EDGE);
    }
    pen.clearRect(0, 0, width, height);
    // Only the shadows of the tiles land on the picture. The tiles themselves are far off to the side.
    const away = 3 * width;
    pen.shadowOffsetX = away;
    pen.fillStyle = '#000';
    const box = (x: number, y: number, w: number, h: number): void => pen.fillRect(x - away, y, w, h);
    for (const [blur, strength] of [[TILE * 0.75, 0.5], [TILE * 0.2, 0.42]] as const) {
      pen.shadowBlur = blur;
      pen.shadowColor = `rgba(24, 14, 30, ${strength})`;
      pen.beginPath();
      for (let index = 0; index < cols * rows; index++) {
        if (isTaken(index)) pen.rect((index % cols + EDGE) * TILE - away, (Math.floor(index / cols) + EDGE) * TILE, TILE, TILE);
      }
      pen.fill();
      const [rail, thick] = [TILE * RAIL, TILE * 2];
      box(-thick, rail - thick, width + 2 * thick, thick);
      box(-thick, height - rail, width + 2 * thick, thick);
      box(rail - thick, rail, thick, height - 2 * rail);
      box(width - rail, rail, thick, height - 2 * rail);
    }
    this.texture.needsUpdate = true;
  }
}
