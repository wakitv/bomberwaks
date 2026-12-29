import {
  Color,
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
  type Object3D,
} from 'three';
import { Cell, MODES, PLACES, type MapData, type PlaceId, type PlayerSlot } from '@bomberwaks/shared';
import { crateTexture, floorTexture, padTexture, spawnTexture, stoneTexture } from '../assets/textures';
import { atlas, block, chamferBox, merge, paint, place, solid } from './kit';
import { LAYER, TEAM, WORLD, arena, tileX, tileZ } from './palette';
import { LOOKS, type Look } from './places';
import { Occlusion } from './Occlusion';
import { Specials } from './Specials';
import { surface } from './surfaces';

/** A light touch of each player's colour, for the floor. */
const GLOW: Readonly<Record<PlayerSlot, number>> = { 0: 0xa9c2f2, 1: 0xffb596, 2: 0xb4e2a8, 3: 0xeab4ee };
const HIDDEN = new Matrix4().makeScale(0, 0, 0);
const UP = new Vector3(0, 1, 0);

/** A steady pseudo-random value per tile, so the arena does not flicker between loads. */
const jitter = (index: number, salt: number): number => {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

function wallGeometry({ wall, wallDark, wallLight, top, snowy }: Look['arena']): BufferGeometry {
  const parts = [
    block({ size: [0.98, 0.18, 0.98], color: wallDark, at: [0, 0.09, 0], shade: 0.35 }),
    block({ size: [0.86, 0.44, 0.86], color: wall, at: [0, 0.38, 0], shade: 0.35 }),
    block({ size: [0.99, 0.17, 0.99], color: wallLight, at: [0, 0.67, 0], bevel: 0.05 }),
  ];
  // Nothing lies on top, or it would look like something to pick up.
  if (snowy) parts.push(block({ size: [0.92, 0.15, 0.92], color: top, at: [0, 0.8, 0], bevel: 0.07, shade: 0.1 }));
  else parts.push(block({ size: [0.8, 0.05, 0.8], color: wallLight, at: [0, 0.765, 0], bevel: 0.025 }));
  return merge(parts);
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

  let strip = 0;
  const beam = (size: [number, number, number], at: [number, number, number]) => {
    const wood = paint(chamferBox(...size, 0.02), 0xfff1dd, 0.25);
    const along = size.indexOf(Math.max(...size));
    const [spot, face, coords] = [wood.getAttribute('position'), wood.getAttribute('normal'), wood.getAttribute('uv') as BufferAttribute];
    // Its fibres run lengthwise, and every beam is cut from another part of the board.
    const v = 0.02 + (strip++ % 8) * 0.025;
    for (let i = 0; i < coords.count; i++) {
      const across = [0, 1, 2].find((axis) => axis !== along && Math.abs(face.getComponent(i, axis)) < 0.5)!;
      coords.setXY(i, 0.75 + (spot.getComponent(i, along) / size[along]!) * 0.46, v + (spot.getComponent(i, across) / size[across]! + 0.5) * 0.045);
    }
    parts.push(place(wood, { at }));
  };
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
  /** The walls of each place that has been shown. */
  private readonly blocks = new Map<PlaceId, BufferGeometry>();
  /** Floor, parapet and the coloured corners, for each place and size of arena that has been shown. */
  private readonly grounds = new Map<string, Object3D>();
  private readonly stoneMaterial = surface({
    map: stoneTexture(),
    vertexColors: true,
    roughness: 0.82,
    grain: { relief: 'stone', scale: 0.85, bump: 1.3, contrast: 0.5, dirt: 0.5 },
  });
  private readonly occlusion = new Occlusion();
  private map: MapData | null = null;
  private isShadeOld = false;
  private readonly padMaterial: MeshBasicMaterial;
  private readonly specials = new Specials();
  /** What lies on the starting tile of each player. */
  private readonly inlays = ([0, 1, 2, 3] as const).map(() => new MeshLambertMaterial({ transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }));

  constructor() {
    this.group.add(this.specials.group, this.occlusion.mesh);
    this.showFaces([]);
    const tiles = Math.max(...Object.values(MODES).map(({ cols, rows }) => cols * rows));
    this.walls = new InstancedMesh(this.blocksOf(PLACES[0]), this.stoneMaterial, tiles);
    const crateMaterial = surface({ map: crateTexture(), vertexColors: true, roughness: 0.78, carved: 5 });
    this.crates = new InstancedMesh(crateGeometry(), crateMaterial, tiles);
    for (const mesh of [this.walls, this.crates]) {
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.renderOrder = LAYER.blocks;
      this.group.add(mesh);
    }

    this.padMaterial = new MeshBasicMaterial({
      map: padTexture(),
      transparent: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
  }

  /** `arena` in the palette has to have the size of the map already. */
  load(map: MapData): void {
    this.map = map;
    this.isShadeOld = true;
    this.showGround(map);
    this.specials.load(map);
    this.walls.geometry = this.blocksOf(map.place);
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

  /** Puts the face of everyone's character on the tile where they start. Whoever has none gets the game's emblem. */
  showFaces(faces: readonly CanvasImageSource[]): void {
    const hex = (value: number) => `#${value.toString(16).padStart(6, '0')}`;
    this.inlays.forEach((material, slot) => {
      const team = TEAM[slot as PlayerSlot];
      material.map?.dispose();
      material.map = spawnTexture(hex(team.main), hex(team.deep), faces[slot] ?? null);
      material.needsUpdate = true;
    });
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
    this.isShadeOld = true;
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
    this.isShadeOld = true;
    this.crates.instanceMatrix.needsUpdate = true;
  }

  /** `clock` is the time since the match began. */
  update(time: number, clock = 0): void {
    // Once everyone is on their way, the faces on the floor would only be mistaken for something else.
    const seen = 1 - 0.72 * Math.min(1, Math.max(0, (clock - 4000) / 2000));
    for (const inlay of this.inlays) inlay.opacity = seen;
    if (this.isShadeOld && this.map) {
      const { cells } = this.map;
      this.occlusion.draw((index) => cells[index] === Cell.Wall || this.crateSlots.has(index));
      this.isShadeOld = false;
    }
    this.specials.update(time);
    this.padMaterial.color.setScalar(0.85 + Math.sin(time * 2.4) * 0.15);
    for (const pad of this.pads) pad.rotation.y = time * 0.25;
  }

  private blocksOf(place: PlaceId): BufferGeometry {
    const geometry = this.blocks.get(place) ?? wallGeometry(LOOKS[place].arena);
    this.blocks.set(place, geometry);
    return geometry;
  }

  private showGround({ cols, rows, spawns, place }: MapData): void {
    const wanted = `${place} ${cols}x${rows}`;
    if (!this.grounds.has(wanted)) {
      const look = LOOKS[place].arena;
      const ground = new Group();
      ground.add(...this.floor(spawns, look), this.parapet(look), ...spawns.map(({ col, row }, slot) => this.corner(col, row, slot as PlayerSlot)));
      this.grounds.set(wanted, ground);
      this.group.add(ground);
    }
    for (const [key, ground] of this.grounds) ground.visible = key === wanted;
  }

  /** The tile where someone starts. */
  private corner(col: number, row: number, slot: PlayerSlot): Mesh {
    const inlay = decal(0.94, this.inlays[slot]!);
    inlay.position.set(tileX(col), 0.004, tileZ(row));
    return inlay;
  }

  private floor(spawns: MapData['spawns'], { tileLight, tileDark, slab: base }: Look['arena']): Object3D[] {
    const { cols, rows } = arena;
    const slab = new Mesh(
      chamferBox(cols + 1.7, 0.7, rows + 1.7, 0.08),
      surface({ color: base, grain: { relief: 'stone', scale: 0.5, bump: 1.2, contrast: 0.5, dirt: 0.5 } }),
    );
    slab.position.y = -0.42;
    slab.receiveShadow = true;
    slab.renderOrder = LAYER.ground;
    const parts: Object3D[] = [slab];

    const geometry = chamferBox(0.97, 0.2, 0.97, 0.03);
    const matrix = new Matrix4();
    const tint = new Color();
    const side = new Color();
    for (const ornate of [false, true]) {
      const material = surface({ map: floorTexture(ornate), roughness: 0.7, carved: 3, grain: { relief: 'stone', scale: 0.6, bump: 0.6, contrast: 0.34, dirt: 0.4 } });
      const mesh = new InstancedMesh(geometry, material, cols * rows);
      let count = 0;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const light = (col + row) % 2 === 0;
          if (light !== ornate) continue;
          mesh.setMatrixAt(count, matrix.makeTranslation(tileX(col), -0.1, tileZ(row)));
          tint.setHex(light ? tileLight : tileDark);
          // The floor takes on a little of the colour of each corner.
          spawns.forEach((spawn, slot) => {
            const lean = ((tileX(col) * tileX(spawn.col)) / tileX(0) ** 2 + (tileZ(row) * tileZ(spawn.row)) / tileZ(0) ** 2) / 2;
            if (lean > 0) tint.lerp(side.setHex(GLOW[slot as PlayerSlot]), Math.pow(lean, 1.6) * 0.42);
          });
          tint.multiplyScalar(0.95 + jitter(row * cols + col, 5) * 0.08);
          mesh.setColorAt(count++, tint);
        }
      }
      mesh.count = count;
      mesh.receiveShadow = true;
      mesh.renderOrder = LAYER.floor;
      parts.push(mesh);
    }
    return parts;
  }

  private parapet({ wall, wallLight, top, stud, snowy }: Look['arena']): Mesh {
    const { cols, rows } = arena;
    const [halfX, halfZ] = [cols / 2 + 0.34, rows / 2 + 0.34];
    const low: BufferGeometry[] = [];
    const rail = (length: number, x: number, z: number, turned: boolean) => {
      const rotate: [number, number, number] = [0, turned ? Math.PI / 2 : 0, 0];
      low.push(
        block({ size: [length, 0.3, 0.42], color: wall, at: [x, 0.12, z], rotate, shade: 0.3 }),
        block({ size: [length + 0.02, 0.1, 0.52], color: snowy ? top : wallLight, at: [x, 0.31, z], rotate }),
      );
    };
    for (let i = 0; i < cols; i++) {
      rail(0.97, tileX(i), -halfZ, false);
      rail(0.97, tileX(i), halfZ, false);
    }
    for (let i = 0; i < rows; i++) {
      rail(0.97, -halfX, tileZ(i), true);
      rail(0.97, halfX, tileZ(i), true);
    }

    const posts: [number, number][] = [];
    const [thirdX, thirdZ] = [Math.round(cols / 6), Math.round(rows / 6) - 0.5];
    for (const x of [-halfX, -thirdX, thirdX, halfX]) posts.push([x, -halfZ], [x, halfZ]);
    for (const z of [-thirdZ, thirdZ]) posts.push([-halfX, z], [halfX, z]);
    for (const [x, z] of posts) {
      low.push(
        block({ size: [0.62, 0.52, 0.62], color: wall, at: [x, 0.22, z], shade: 0.35 }),
        block({ size: [0.72, 0.12, 0.72], color: snowy ? top : wallLight, at: [x, 0.53, z] }),
        solid(new CylinderGeometry(0.13, 0.2, 0.12, 8), stud, { at: [x, 0.64, z] }),
      );
    }
    const parapet = new Mesh(merge(low), this.stoneMaterial);
    parapet.castShadow = parapet.receiveShadow = true;
    parapet.renderOrder = LAYER.blocks;
    return parapet;
  }
}
