import { BoxGeometry, CanvasTexture, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace, SphereGeometry, type BufferGeometry } from 'three';
import { Ground, cellIndex, inBounds, type MapData } from '@bomberwaks/shared';
import { block, merge, solid } from './kit';
import { LAYER, WORLD, tileX, tileZ } from './palette';

/** Pixels per tile. */
const TILE = 72;
/** One for each direction, so that everyone sees which two ends belong together. */
const ROW_COLOR = 0x19c8d8;
const COL_COLOR = 0xe65cf0;

/** Draws all tiles of one kind as connected shapes. `inset` is the distance to the edge of the outer tiles, in pixels. */
function shapes(ctx: CanvasRenderingContext2D, { cols, rows, ground }: MapData, inset: number): void {
  const has = (col: number, row: number): boolean => inBounds(col, row, { cols, rows }) && ground[cellIndex(col, row, { cols })] !== Ground.Plain;
  const size = TILE - 2 * inset;
  ctx.beginPath();
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (!has(col, row)) continue;
      const [x, y] = [col * TILE + inset, row * TILE + inset];
      ctx.roundRect(x, y, size, size, TILE * 0.28);
      if (has(col + 1, row)) ctx.rect(x + size / 2, y, TILE, size);
      if (has(col, row + 1)) ctx.rect(x, y + size / 2, size, TILE);
      if (has(col + 1, row) && has(col, row + 1) && has(col + 1, row + 1)) ctx.rect(x + size / 2, y + size / 2, TILE, TILE);
    }
  }
}

function groundTexture(map: MapData, isIce: boolean): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = map.cols * TILE;
  canvas.height = map.rows * TILE;
  const ctx = canvas.getContext('2d')!;
  const layers: [number, string][] = isIce ? [[3, '#ffffff'], [8, '#58cdf5'], [13, '#86e2ff']] : [[2, '#f4fffb'], [7, '#7fe9e4'], [13, '#2fb9dc']];
  for (const [inset, color] of layers) {
    shapes(ctx, map, inset);
    ctx.fillStyle = color;
    ctx.fill();
  }
  // Everything else stays within the edge.
  shapes(ctx, map, 14);
  ctx.clip();
  ctx.lineCap = 'round';
  map.ground.forEach((ground, index) => {
    if (ground === Ground.Plain) return;
    const [x, y] = [(index % map.cols) * TILE, Math.floor(index / map.cols) * TILE];
    ctx.strokeStyle = '#ffffff';
    if (isIce) {
      // Light on a polished surface.
      for (const [from, width, alpha] of [[0.12, 9, 0.75], [0.4, 4, 0.6], [0.78, 6, 0.45]] as const) {
        ctx.globalAlpha = alpha;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(x + TILE * from, y + TILE * 0.82);
        ctx.lineTo(x + TILE * (from + 0.5), y + TILE * 0.18);
        ctx.stroke();
      }
    } else {
      for (const [dx, dy, length, alpha] of [[0.24, 0.34, 0.34, 0.85], [0.46, 0.66, 0.3, 0.6]] as const) {
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 4;
        ctx.beginPath();
        const [left, top] = [x + TILE * dx, y + TILE * dy];
        ctx.moveTo(left, top);
        ctx.quadraticCurveTo(left + TILE * length * 0.25, top - 9, left + TILE * length * 0.5, top);
        ctx.quadraticCurveTo(left + TILE * length * 0.75, top + 9, left + TILE * length, top);
        ctx.stroke();
      }
    }
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Three arrows on the last tile, pointing into the tunnel. */
function arrowTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [width, color] of [[21, '#2b2550'], [12, '#ffffff']] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (const y of [38, 70, 102]) {
      ctx.beginPath();
      ctx.moveTo(38, y);
      ctx.lineTo(64, y - 22);
      ctx.lineTo(90, y);
      ctx.stroke();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** A gate in the parapet. It leads away from the viewer, and stands on the origin. */
function gateGeometry(color: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    parts.push(
      block({ size: [0.24, 0.92, 0.6], color: 0x5a4a86, at: [side * 0.52, 0.46, 0], shade: 0.35 }),
      block({ size: [0.32, 0.12, 0.68], color: WORLD.brass, at: [side * 0.52, 0.06, 0] }),
      solid(new CylinderGeometry(0.1, 0.13, 0.1, 8), WORLD.brass, { at: [side * 0.52, 1.17, 0] }),
      solid(new SphereGeometry(0.13, 10, 8), color, { at: [side * 0.52, 1.31, 0] }),
    );
  }
  parts.push(
    block({ size: [1.36, 0.2, 0.66], color: 0x7461a8, at: [0, 1.0, 0], bevel: 0.05 }),
    block({ size: [0.5, 0.12, 0.7], color, at: [0, 1.0, 0], bevel: 0.03 }),
  );
  return merge(parts);
}

/** What only exists at one place: tunnels, water or ice. */
export class Specials {
  readonly group = new Group();
  private readonly ground = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshLambertMaterial({ transparent: true, polygonOffset: true, polygonOffsetFactor: -1 }));
  private readonly gates = new Group();
  private readonly stone = new MeshLambertMaterial({ vertexColors: true });
  /** The way in is dark, with a light of its own colour that comes and goes. */
  private readonly dark = new MeshBasicMaterial({ color: 0x120c2c });
  private readonly lights = [ROW_COLOR, COL_COLOR].map((color) => ({
    color: new Color(color),
    gate: gateGeometry(color),
    glow: new MeshBasicMaterial({ color, transparent: true, depthWrite: false }),
    arrows: new MeshBasicMaterial({ map: arrowTexture(), color, transparent: true, polygonOffset: true, polygonOffsetFactor: -3 }),
  }));
  private readonly hole = new BoxGeometry(0.82, 0.92, 0.58).translate(0, 0.46, 0);
  private readonly shine = new PlaneGeometry(0.62, 0.7).translate(0, 0.4, 0.3);
  private readonly tile = new PlaneGeometry(0.8, 0.8).rotateX(-Math.PI / 2);

  constructor() {
    this.ground.receiveShadow = true;
    this.ground.position.y = 0.006;
    this.group.add(this.ground, this.gates);
  }

  load(map: MapData): void {
    const { cols, rows, ground, tunnels } = map;
    const kind = ground.find((each) => each !== Ground.Plain);
    this.ground.visible = kind !== undefined;
    if (kind !== undefined) {
      this.ground.material.map?.dispose();
      this.ground.material.map = groundTexture(map, kind === Ground.Ice);
      this.ground.material.needsUpdate = true;
      this.ground.scale.set(cols, 1, rows);
    }
    this.gates.clear();
    for (const row of tunnels.rows) for (const col of [0, cols - 1]) this.addGate(col, row, col === 0 ? Math.PI / 2 : -Math.PI / 2, 0);
    for (const col of tunnels.cols) for (const row of [0, rows - 1]) this.addGate(col, row, row === 0 ? 0 : Math.PI, 1);
  }

  update(time: number): void {
    const swell = 0.5 + 0.5 * Math.sin(time * 3.2);
    for (const { glow, arrows, color } of this.lights) {
      glow.opacity = 0.3 + 0.3 * swell;
      arrows.color.copy(color).lerp(WHITE, 0.25 + 0.35 * swell);
    }
    this.ground.material.color.setScalar(0.96 + 0.07 * Math.sin(time * 1.7));
  }

  private addGate(col: number, row: number, turn: number, light: number): void {
    const { gate, glow, arrows } = this.lights[light]!;
    const end = new Group();
    end.position.set(tileX(col), 0, tileZ(row));
    end.rotation.y = turn;
    const body = new Mesh(gate, this.stone);
    body.castShadow = body.receiveShadow = true;
    body.renderOrder = LAYER.blocks;
    const arch = new Group();
    arch.position.z = -0.84;
    // From behind, a high one would hide whoever stands in front of it.
    if (turn === Math.PI) arch.scale.y = 0.55;
    arch.add(body, new Mesh(this.hole, this.dark), new Mesh(this.shine, glow));
    const floor = new Mesh(this.tile, arrows);
    floor.position.y = 0.007;
    end.add(arch, floor);
    this.gates.add(end);
  }
}

const WHITE = new Color(0xffffff);
