import { BufferAttribute, CylinderGeometry, Group, Mesh, SphereGeometry, type BufferGeometry, type Material } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CharacterId, PlayerSlot } from '@bomberwaks/shared';
import { place, solid } from '../kit';
import { TEAM, type TeamColors } from '../palette';
import { CLOTH, WET, hairOn, layersOf } from '../pelt';
import { sculpt, type Clay } from '../sculpt';

export type Vec3 = [number, number, number];
export type Side = -1 | 1;

/** Ears, wings, capes: anything that moves by itself in the wind. */
export interface Flutter {
  node: Group;
  /** Mirrors the movement. A single piece in the middle uses 1. */
  side: Side;
  axis: 'x' | 'y' | 'z';
  rest: number;
  amount: number;
  /** Added while running. */
  lift?: number;
  /** Taken away when sad. */
  droop?: number;
}

/** The moving parts of a character. All models face +Z and stand on y = 0. */
export interface CharacterRig {
  /** Tumbles and squashes around the middle of the body. */
  body: Group;
  torso: Group;
  head: Group;
  eyes: Group;
  arms: [left: Group, right: Group];
  legs: [left: Group, right: Group];
  /** From the root to the tip. Some have none. */
  tail: Group[];
  /** How steeply the tail points up, in radians. */
  tailLift: number;
  flutter: Flutter[];
}

/** Height of the point the body tumbles around. */
export const BODY_CENTER = 0.5;

/** Colours that go with every outfit. */
export const CREAM = 0xf3e4c4;
export const GOLD = 0xd9a23a;
export const LEATHER = 0x5c3322;
export const INK = 0x17152b;

/** The same shapes on both sides. */
export const both = <T>(shapes: (side: Side) => T[]): T[] => [...shapes(1), ...shapes(-1)];

/** Says what a shape is made of, for shapes that are not of clay. */
export function covered(geometry: BufferGeometry, coat: number): BufferGeometry {
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('coat', new BufferAttribute(new Float32Array(count).fill(coat), 1));
  return geometry;
}

export interface EyeLook {
  /** Of the ball. */
  size: number;
  iris: number;
  /** How much of the ball the iris covers, from 0 to 1. */
  wide?: number;
  /** Cats of all kinds have small ones, and some have slits. */
  pupil?: number;
  isSlit?: boolean;
  white?: number;
  /** Colour of the lids, and how far they come down, from 0 to 1. */
  lid?: number;
  sleepy?: number;
}

const rgb = (hex: number): Vec3 => [((hex >> 16) / 255) ** 2.2, (((hex >> 8) & 255) / 255) ** 2.2, ((hex & 255) / 255) ** 2.2];

/** Two wet eyes with a pupil, looking ahead and a little outwards. */
export function eyeballs([x, y, z]: Vec3, { size, iris, wide = 0.62, pupil = 0.3, isSlit = false, white = 0xefe6da, lid = 0x1c1210, sleepy = 0.4 }: EyeLook, outwards = 0.3): BufferGeometry[] {
  return both((side) => {
    const ball = new SphereGeometry(size, 24, 20).rotateX(Math.PI / 2);
    const position = ball.getAttribute('position');
    const colors = new Float32Array(position.count * 3);
    const [ring, ball0, dark] = [rgb(iris), rgb(white), rgb(0x07060a)];
    for (let i = 0; i < position.count; i++) {
      const [px, py, pz] = [position.getX(i) / size, position.getY(i) / size, position.getZ(i) / size];
      const out = pz < 0 ? 1 : Math.hypot(px, py);
      const inPupil = isSlit ? Math.hypot(px / (pupil * 0.42), py / (pupil * 1.7)) < 1 : out < pupil;
      // A dark edge around the iris, and light that falls through it from above onto its lower half.
      const edge = Math.min(1, Math.max(0, (wide - out) / 0.1));
      const glow = 0.75 + 0.5 * Math.max(0, -py / wide) + 0.12 * Math.sin(Math.atan2(py, px) * 14);
      const color = pz < 0 ? dark : inPupil ? dark : out < wide ? ring.map((c) => c * glow * (0.12 + 0.88 * edge)) : ball0.map((c) => c * (1 - Math.max(0, out - 0.72) * 1.4));
      colors.set(color, i * 3);
    }
    ball.setAttribute('color', new BufferAttribute(colors, 3));
    // The light in the eye. It is there from every side, so they never look dead.
    const glint = (at: Vec3, radius: number): BufferGeometry => place(white0(radius), { at });
    // The upper lid comes down over the eye, the lower one only just holds it.
    const cover = (radius: number, reach: number, lean: number): BufferGeometry => covered(solid(new SphereGeometry(size * radius, 18, 8, 0, Math.PI * 2, 0, reach), lid, { rotate: [lean, 0, 0] }), 0);
    return [covered(ball, WET), cover(1.1, 1.1, 0.16 + sleepy * 0.75), cover(1.07, 1, Math.PI - 0.12), glint([size * 0.3, size * 0.38, size * 0.84], size * 0.15), glint([-size * 0.26, -size * 0.3, size * 0.9], size * 0.07)].map((shape) =>
      place(shape, { at: [side * x, y, z], rotate: [0, side * outwards, 0] }),
    );
  });
}

function white0(radius: number): BufferGeometry {
  const spot = new SphereGeometry(radius, 8, 6);
  spot.setAttribute('color', new BufferAttribute(new Float32Array(spot.getAttribute('position').count * 3).fill(1.6), 3));
  return covered(spot, WET);
}

/** Thin, stiff hairs beside the nose. */
export const whiskers = ([x, y, z]: Vec3, color = 0xffffff, long = 0.17): BufferGeometry[] =>
  both((side) =>
    [0.02, 0, -0.02].map((dy) => {
      const hair = new CylinderGeometry(0.0007, 0.0026, long, 3, 1, true).translate(0, long / 2, 0);
      return covered(solid(hair, color, { at: [side * x, y + dy * 0.6, z], rotate: [0, side * 0.2, side * (-1.62 + dy * 9)] }), 0);
    }),
  );

/** Clay, or a ready shape. What is not said to be something else is cloth. */
export type Piece = Clay | BufferGeometry;

const isClay = (piece: Piece): piece is Clay => 'lumps' in piece;

function join(pieces: Piece[]): BufferGeometry {
  const shapes = pieces.map((piece) => {
    const shape = isClay(piece) ? sculpt(piece) : piece;
    shape.deleteAttribute('uv');
    if (!shape.getAttribute('coat')) covered(shape, CLOTH);
    const count = shape.getAttribute('position').count;
    if (!shape.getIndex()) shape.setIndex(Array.from({ length: count }, (_, i) => i));
    return shape;
  });
  return mergeGeometries(shapes, false)!;
}

interface Shaped {
  skin: BufferGeometry;
  hair: BufferGeometry | null;
}

/** Modelling takes a moment, so each part is only made once. */
const shelf = new Map<string, Shaped>();
/** Until when parts that are missing may be made. After that, it has to wait for another frame. */
let deadline = Infinity;
class OutOfTime extends Error {}

export function shaped(key: string, shapes: () => Piece[]): Shaped {
  const known = shelf.get(key);
  if (known) return known;
  if (performance.now() > deadline) throw new OutOfTime();
  const skin = join(shapes());
  const made = { skin, hair: layersOf(skin) };
  shelf.set(key, made);
  return made;
}

/** Makes what `build` needs, but stops after so many milliseconds. Returns whether nothing is missing any more. */
export function prepare(build: () => void, forMs: number): boolean {
  deadline = performance.now() + forMs;
  try {
    build();
    return true;
  } catch (error) {
    if (error instanceof OutOfTime) return false;
    throw error;
  } finally {
    deadline = Infinity;
  }
}

/**
 * Puts a character together. Skin and fur always look the same. Clothes come in
 * the colours of the team, because both players may choose the same character.
 */
export class Builder {
  readonly body = new Group();
  readonly team: TeamColors;
  readonly tail: Group[] = [];
  readonly flutter: Flutter[] = [];
  private readonly origin = new Group();
  private parts = 0;

  constructor(
    private readonly id: CharacterId,
    private readonly slot: PlayerSlot,
    private readonly material: Material,
    private readonly fur: Material,
  ) {
    this.team = TEAM[slot];
    this.body.position.y = BODY_CENTER;
    this.origin.position.y = -BODY_CENTER;
    this.body.add(this.origin);
  }

  /** One moving part. It turns around `at`, and its shapes are placed from there. */
  part(parent: Group, at: Vec3, shapes: () => Piece[]): Group {
    const { skin, hair } = shaped(`${this.id} ${this.slot} ${this.parts++}`, shapes);
    const node = new Group();
    node.position.set(...at);
    const mesh = new Mesh(skin, this.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    node.add(mesh);
    if (hair) node.add(hairOn(hair, this.fur));
    parent.add(node);
    return node;
  }

  torso(shapes: () => Piece[]): Group {
    return this.part(this.origin, [0, 0.26, 0], shapes);
  }

  /** The ground is 0.27 below the hips. */
  legs(x: number, shapes: (side: Side) => Piece[]): CharacterRig['legs'] {
    return [this.part(this.origin, [x, 0.27, 0], () => shapes(1)), this.part(this.origin, [-x, 0.27, 0], () => shapes(-1))];
  }

  arms(torso: Group, [x, y, z]: Vec3, shapes: (side: Side) => Piece[]): CharacterRig['arms'] {
    return [this.part(torso, [x, y, z], () => shapes(1)), this.part(torso, [-x, y, z], () => shapes(-1))];
  }

  /** Adds the next piece at the end of the tail. */
  addTail(parent: Group, at: Vec3, shapes: () => Piece[]): void {
    this.tail.push(this.part(this.tail.at(-1) ?? parent, at, shapes));
  }

  addFlutter(parent: Group, at: Vec3, shapes: () => Piece[], motion: Omit<Flutter, 'node'>): Group {
    const node = this.part(parent, at, shapes);
    this.flutter.push({ node, ...motion });
    return node;
  }

  /** The same loose piece on both sides of a part. */
  addFlutterPair(parent: Group, [x, y, z]: Vec3, shapes: (side: Side) => Piece[], motion: Omit<Flutter, 'node' | 'side'>): Group[] {
    return ([1, -1] as const).map((side) => this.addFlutter(parent, [side * x, y, z], () => shapes(side), { ...motion, side }));
  }

  finish(parts: Pick<CharacterRig, 'torso' | 'head' | 'eyes' | 'arms' | 'legs'>, tailLift = 0.22): CharacterRig {
    return { ...parts, body: this.body, tail: this.tail, tailLift, flutter: this.flutter };
  }
}
