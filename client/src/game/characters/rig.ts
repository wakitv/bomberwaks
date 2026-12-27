import { Group, Mesh, type BufferGeometry, type Material } from 'three';
import type { PlayerSlot } from '@bomberwaks/shared';
import { block, merge } from '../kit';
import { TEAM, type TeamColors } from '../palette';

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
export const CREAM = 0xfbeccb;
export const GOLD = 0xf6b93b;
export const LEATHER = 0x5c3322;
export const INK = 0x17152b;

/** The same shapes on both sides. */
export const both = (shapes: (side: Side) => BufferGeometry[]): BufferGeometry[] => [...shapes(1), ...shapes(-1)];

/** Two eyes with a glint each, looking ahead. */
export const eyes = (x: number, w: number, h: number, color = 0x14142a): BufferGeometry[] =>
  both((side) => [
    block({ size: [w, h, 0.05], color, at: [side * x, 0, 0], bevel: 0.022 }),
    block({ size: [w * 0.42, h * 0.34, 0.02], color: 0xffffff, at: [side * x + w * 0.18, h * 0.24, 0.026], bevel: 0.006 }),
    block({ size: [w * 0.22, h * 0.16, 0.02], color: 0xbfd4ff, at: [side * x - w * 0.2, -h * 0.26, 0.026], bevel: 0.004 }),
  ]);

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

  constructor(
    private readonly material: Material,
    slot: PlayerSlot,
  ) {
    this.team = TEAM[slot];
    this.body.position.y = BODY_CENTER;
    this.origin.position.y = -BODY_CENTER;
    this.body.add(this.origin);
  }

  /** One moving part. It turns around `at`, and its shapes are placed from there. */
  part(parent: Group, at: Vec3, shapes: BufferGeometry[]): Group {
    const node = new Group();
    node.position.set(...at);
    const mesh = new Mesh(merge(shapes), this.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    node.add(mesh);
    parent.add(node);
    return node;
  }

  torso(shapes: BufferGeometry[]): Group {
    return this.part(this.origin, [0, 0.26, 0], shapes);
  }

  /** The ground is 0.27 below the hips. */
  legs(x: number, shapes: (side: Side) => BufferGeometry[]): CharacterRig['legs'] {
    return [this.part(this.origin, [x, 0.27, 0], shapes(1)), this.part(this.origin, [-x, 0.27, 0], shapes(-1))];
  }

  arms(torso: Group, [x, y, z]: Vec3, shapes: (side: Side) => BufferGeometry[]): CharacterRig['arms'] {
    return [this.part(torso, [x, y, z], shapes(1)), this.part(torso, [-x, y, z], shapes(-1))];
  }

  /** Adds the next piece at the end of the tail. */
  addTail(parent: Group, at: Vec3, shapes: BufferGeometry[]): void {
    this.tail.push(this.part(this.tail.at(-1) ?? parent, at, shapes));
  }

  addFlutter(parent: Group, at: Vec3, shapes: BufferGeometry[], motion: Omit<Flutter, 'node'>): Group {
    const node = this.part(parent, at, shapes);
    this.flutter.push({ node, ...motion });
    return node;
  }

  /** The same loose piece on both sides of a part. */
  addFlutterPair(parent: Group, [x, y, z]: Vec3, shapes: (side: Side) => BufferGeometry[], motion: Omit<Flutter, 'node' | 'side'>): Group[] {
    return ([1, -1] as const).map((side) => this.addFlutter(parent, [side * x, y, z], shapes(side), { ...motion, side }));
  }

  finish(parts: Pick<CharacterRig, 'torso' | 'head' | 'eyes' | 'arms' | 'legs'>, tailLift = 0.22): CharacterRig {
    return { ...parts, body: this.body, tail: this.tail, tailLift, flutter: this.flutter };
  }
}
