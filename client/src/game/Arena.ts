import {
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type Material,
} from 'three';
import { Cell, GRID_COLS, GRID_ROWS, type MapData } from '@bomberwaks/shared';
import { crateTexture, floorTexture, padTexture, spawnTexture, stoneTexture } from '../assets/textures';
import { atlas, block, chamferBox, merge, paint, place, solid } from './kit';
import { LAYER, TEAM, WORLD, tileX, tileZ } from './palette';

const HIDDEN = new Matrix4().makeScale(0, 0, 0);
const UP = new Vector3(0, 1, 0);

/** A steady pseudo-random value per tile, so the arena does not flicker between loads. */
const jitter = (index: number, salt: number): number => {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

function wallGeometry(): BufferGeometry {
  return merge([
    block({ size: [0.98, 0.18, 0.98], color: WORLD.stoneDark, at: [0, 0.09, 0], shade: 0.35 }),
    block({ size: [0.86, 0.44, 0.86], color: WORLD.stone, at: [0, 0.38, 0], shade: 0.35 }),
    block({ size: [0.99, 0.17, 0.99], color: WORLD.stoneLight, at: [0, 0.67, 0], bevel: 0.05 }),
    block({ size: [0.68, 0.05, 0.68], color: WORLD.glaze, at: [0, 0.765, 0], bevel: 0.02 }),
    solid(new ConeGeometry(0.25, 0.15, 4), WORLD.brass, { at: [0, 0.86, 0], rotate: [0, Math.PI / 4, 0] }),
  ]);
}

function crateGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];

  const body = paint(chamferBox(0.8, 0.68, 0.8, 0.02), 0xffffff, 0.35);
  const normal = body.getAttribute('normal');
  const uv = body.getAttribute('uv') as BufferAttribute;
  // The lid shows the stencilled half of the atlas and the sides show planks.
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * 0.5, uv.getY(i) * 0.5 + (normal.getY(i) > 0.5 ? 0.5 : 0));
  }
  parts.push(place(body, { at: [0, 0.36, 0] }));

  const beam = (size: [number, number, number], at: [number, number, number]) =>
    parts.push(place(atlas(paint(chamferBox(...size, 0.02), 0xfff1dd, 0.25), 0.52, 0.1, 0.98, 0.35), { at }));
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) beam([0.13, 0.7, 0.13], [side * 0.375, 0.37, end * 0.375]);
    beam([0.88, 0.11, 0.13], [0, 0.69, side * 0.375]);
    beam([0.13, 0.11, 0.64], [side * 0.375, 0.69, 0]);
  }
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const bracket = paint(chamferBox(0.17, 0.05, 0.17, 0.015), WORLD.brass);
      parts.push(place(atlas(bracket, 0.6, 0.15, 0.62, 0.17), { at: [x * 0.37, 0.745, z * 0.37] }));
    }
  }
  return merge(parts);
}

function decal(size: number, material: Material): Mesh {
  const mesh = new Mesh(new PlaneGeometry(size, size).rotateX(-Math.PI / 2), material);
  mesh.receiveShadow = true;
  return mesh;
}

/** The playing field: floor, stone walls, crates, and the parapet around them. */
export class Arena {
  readonly group = new Group();
  private readonly walls: InstancedMesh;
  private readonly crates: InstancedMesh;
  private readonly crateSlots = new Map<number, number>();
  /** Crates that are gone, and where they stood. */
  private readonly broken = new Map<number, { slot: number; matrix: Matrix4 }>();
  private readonly pads: Mesh[] = [];
  private readonly padMaterial: MeshBasicMaterial;

  constructor() {
    const stone = stoneTexture();
    const stoneMaterial = new MeshLambertMaterial({ map: stone, vertexColors: true });
    const tiles = GRID_COLS * GRID_ROWS;

    this.addFloor();
    this.addParapet(stoneMaterial);

    this.walls = new InstancedMesh(wallGeometry(), stoneMaterial, tiles);
    const crateMaterial = new MeshLambertMaterial({ map: crateTexture(), vertexColors: true });
    this.crates = new InstancedMesh(crateGeometry(), crateMaterial, tiles);
    for (const mesh of [this.walls, this.crates]) {
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.renderOrder = LAYER.blocks;
      this.group.add(mesh);
    }

    for (const slot of [0, 1] as const) {
      const team = TEAM[slot];
      const hex = (value: number) => `#${value.toString(16).padStart(6, '0')}`;
      const inlay = decal(
        0.86,
        new MeshLambertMaterial({
          map: spawnTexture(hex(team.main), hex(team.deep)),
          transparent: true,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        }),
      );
      inlay.position.set(tileX(slot === 0 ? 0 : GRID_COLS - 1), 0.004, tileZ(slot === 0 ? GRID_ROWS - 1 : 0));
      this.group.add(inlay);
    }

    this.padMaterial = new MeshBasicMaterial({
      map: padTexture(),
      transparent: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
  }

  load(map: MapData): void {
    const matrix = new Matrix4();
    const position = new Vector3();
    const rotation = new Quaternion();
    const scale = new Vector3(1, 1, 1);
    const tint = new Color();
    let walls = 0;
    let crates = 0;
    this.crateSlots.clear();
    this.broken.clear();

    map.cells.forEach((cell, index) => {
      if (cell === Cell.Floor) return;
      const col = index % map.cols;
      const row = Math.floor(index / map.cols);
      const quarter = Math.floor(jitter(index, 1) * 4) * (Math.PI / 2);
      position.set(tileX(col), 0, tileZ(row));
      if (cell === Cell.Wall) {
        rotation.setFromAxisAngle(UP, quarter);
        this.walls.setMatrixAt(walls, matrix.compose(position, rotation, scale));
        this.walls.setColorAt(walls++, tint.setScalar(0.92 + jitter(index, 2) * 0.14));
      } else {
        rotation.setFromAxisAngle(UP, quarter + (jitter(index, 3) - 0.5) * 0.07);
        this.crates.setMatrixAt(crates, matrix.compose(position, rotation, scale));
        const warm = jitter(index, 4) * 0.16;
        this.crates.setColorAt(crates, tint.setRGB(0.78 + warm, 0.66 + warm * 0.7, 0.6 + warm * 0.4));
        this.crateSlots.set(index, crates++);
      }
    });
    this.walls.count = walls;
    this.crates.count = crates;
    for (const mesh of [this.walls, this.crates]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    for (const pad of this.pads) this.group.remove(pad);
    this.pads.length = 0;
    for (const { col, row } of map.pads) {
      const pad = decal(0.96, this.padMaterial);
      pad.position.set(tileX(col), 0.005, tileZ(row));
      this.pads.push(pad);
      this.group.add(pad);
    }
  }

  /** Removes a crate. Returns false if there was none on that tile. */
  breakCrate(index: number): boolean {
    const slot = this.crateSlots.get(index);
    if (slot === undefined) return false;
    const matrix = new Matrix4();
    this.crates.getMatrixAt(slot, matrix);
    this.broken.set(index, { slot, matrix });
    this.crateSlots.delete(index);
    this.crates.setMatrixAt(slot, HIDDEN);
    this.crates.instanceMatrix.needsUpdate = true;
    return true;
  }

  /** Puts a crate back that was removed by mistake. */
  restoreCrate(index: number): void {
    const crate = this.broken.get(index);
    if (!crate) return;
    this.broken.delete(index);
    this.crateSlots.set(index, crate.slot);
    this.crates.setMatrixAt(crate.slot, crate.matrix);
    this.crates.instanceMatrix.needsUpdate = true;
  }

  update(time: number): void {
    this.padMaterial.color.setScalar(0.85 + Math.sin(time * 2.4) * 0.15);
    for (const pad of this.pads) pad.rotation.y = time * 0.25;
  }

  private addFloor(): void {
    const slab = new Mesh(
      chamferBox(GRID_COLS + 1.7, 0.7, GRID_ROWS + 1.7, 0.08),
      new MeshLambertMaterial({ color: 0x6d5a56 }),
    );
    slab.position.y = -0.42;
    slab.receiveShadow = true;
    slab.renderOrder = LAYER.ground;
    this.group.add(slab);

    const geometry = chamferBox(0.97, 0.2, 0.97, 0.03);
    const matrix = new Matrix4();
    const tint = new Color();
    const side = new Color();
    for (const ornate of [false, true]) {
      const material = new MeshLambertMaterial({ map: floorTexture(ornate) });
      const mesh = new InstancedMesh(geometry, material, GRID_COLS * GRID_ROWS);
      let count = 0;
      for (let row = 0; row < GRID_ROWS; row++) {
        for (let col = 0; col < GRID_COLS; col++) {
          const light = (col + row) % 2 === 0;
          if (light !== ornate) continue;
          mesh.setMatrixAt(count, matrix.makeTranslation(tileX(col), -0.1, tileZ(row)));
          tint.setHex(light ? WORLD.tileLight : WORLD.tileDark);
          // The floor turns slightly blue towards Player 1 and red towards Player 2.
          const lean = (tileX(col) / 6 - tileZ(row) / 5) / 2;
          side.setHex(lean < 0 ? 0xa9c2f2 : 0xffb596);
          tint.lerp(side, Math.pow(Math.abs(lean), 1.6) * 0.42);
          tint.multiplyScalar(0.95 + jitter(row * GRID_COLS + col, 5) * 0.08);
          mesh.setColorAt(count++, tint);
        }
      }
      mesh.count = count;
      mesh.receiveShadow = true;
      mesh.renderOrder = LAYER.floor;
      this.group.add(mesh);
    }
  }

  private addParapet(material: MeshLambertMaterial): void {
    const [halfX, halfZ] = [GRID_COLS / 2 + 0.34, GRID_ROWS / 2 + 0.34];
    const low: BufferGeometry[] = [];
    const rail = (length: number, x: number, z: number, turned: boolean) => {
      const rotate: [number, number, number] = [0, turned ? Math.PI / 2 : 0, 0];
      low.push(
        block({ size: [length, 0.3, 0.42], color: WORLD.stone, at: [x, 0.12, z], rotate, shade: 0.3 }),
        block({ size: [length + 0.02, 0.1, 0.52], color: WORLD.stoneLight, at: [x, 0.31, z], rotate }),
      );
    };
    for (let i = 0; i < GRID_COLS; i++) {
      rail(0.97, tileX(i), -halfZ, false);
      rail(0.97, tileX(i), halfZ, false);
    }
    for (let i = 0; i < GRID_ROWS; i++) {
      rail(0.97, -halfX, tileZ(i), true);
      rail(0.97, halfX, tileZ(i), true);
    }

    const posts: [number, number][] = [];
    for (const x of [-halfX, -2, 2, halfX]) posts.push([x, -halfZ], [x, halfZ]);
    for (const z of [-1.5, 1.5]) posts.push([-halfX, z], [halfX, z]);
    for (const [x, z] of posts) {
      low.push(
        block({ size: [0.62, 0.52, 0.62], color: WORLD.stone, at: [x, 0.22, z], shade: 0.35 }),
        block({ size: [0.72, 0.12, 0.72], color: WORLD.stoneLight, at: [x, 0.53, z] }),
        solid(new CylinderGeometry(0.13, 0.2, 0.12, 8), WORLD.brass, { at: [x, 0.64, z] }),
      );
    }
    const parapet = new Mesh(merge(low), material);
    parapet.castShadow = parapet.receiveShadow = true;
    parapet.renderOrder = LAYER.blocks;
    this.group.add(parapet);
  }
}
