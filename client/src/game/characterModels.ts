import { ConeGeometry, CylinderGeometry, Group, Mesh, type BufferGeometry, type Material } from 'three';
import type { PlayerSlot } from '@bomberwaks/shared';
import { block, merge, solid } from './kit';

/** The moving parts of a character. All models face +Z and stand on y = 0. */
export interface CharacterRig {
  /** Tumbles and squashes around the middle of the body. */
  body: Group;
  torso: Group;
  head: Group;
  eyes: Group;
  arms: [left: Group, right: Group];
  legs: [left: Group, right: Group];
  tail: Group[];
  /** Gills, ears, wings: anything that flutters. `side` is -1 or 1. */
  flutter: { node: Group; side: number; rest: number; axis: 'y' | 'z'; amount: number }[];
}

export interface CharacterInfo {
  name: string;
  species: string;
}

export const CHARACTERS: Record<PlayerSlot, CharacterInfo> = {
  0: { name: 'Brine', species: 'Axolotl' },
  1: { name: 'Cinder', species: 'Dragonling' },
};

/** Height of the point the body tumbles around. */
export const BODY_CENTER = 0.5;

type Vec3 = [number, number, number];

function part(parent: Group, at: Vec3, material: Material, geometry: BufferGeometry[]): Group {
  const node = new Group();
  node.position.set(...at);
  const mesh = new Mesh(merge(geometry), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  node.add(mesh);
  parent.add(node);
  return node;
}

function skeleton(): { body: Group; origin: Group } {
  const body = new Group();
  body.position.y = BODY_CENTER;
  const origin = new Group();
  origin.position.y = -BODY_CENTER;
  body.add(origin);
  return { body, origin };
}

const eye = (x: number, w: number, h: number): BufferGeometry[] => [
  block({ size: [w, h, 0.05], color: 0x14142a, at: [x, 0, 0], bevel: 0.022 }),
  block({ size: [w * 0.42, h * 0.34, 0.02], color: 0xffffff, at: [x + w * 0.18, h * 0.24, 0.026], bevel: 0.006 }),
  block({ size: [w * 0.22, h * 0.16, 0.02], color: 0xbfd4ff, at: [x - w * 0.2, -h * 0.26, 0.026], bevel: 0.004 }),
];

/** Brine: a blue axolotl in a cobalt festival coat, with feathery gills and brass goggles. */
function buildBrine(material: Material): CharacterRig {
  const skin = 0x74bdff;
  const pale = 0xd4ecff;
  const coat = 0x2352e0;
  const navy = 0x16307e;
  const cream = 0xfbeccb;
  const brass = 0xf0b440;
  const frill = 0x3fe0f5;
  const { body, origin } = skeleton();

  const leg = (x: number) =>
    part(origin, [x, 0.27, 0], material, [
      block({ size: [0.15, 0.18, 0.16], color: navy, at: [0, -0.07, 0], bevel: 0.03 }),
      block({ size: [0.18, 0.12, 0.24], color: 0x0f2059, at: [0, -0.2, 0.025], bevel: 0.035 }),
      block({ size: [0.185, 0.035, 0.245], color: cream, at: [0, -0.252, 0.025], bevel: 0.01 }),
    ]);
  const legs: CharacterRig['legs'] = [leg(0.115), leg(-0.115)];

  const torso = part(origin, [0, 0.26, 0], material, [
    block({ size: [0.42, 0.32, 0.31], color: coat, at: [0, 0.18, 0], bevel: 0.05, shade: 0.2 }),
    block({ size: [0.49, 0.1, 0.38], color: coat, at: [0, 0.04, 0], bevel: 0.03, shade: 0.2 }),
    block({ size: [0.5, 0.035, 0.39], color: cream, at: [0, -0.005, 0], bevel: 0.01 }),
    block({ size: [0.45, 0.06, 0.34], color: cream, at: [0, 0.1, 0], bevel: 0.02 }),
    block({ size: [0.1, 0.24, 0.02], color: cream, at: [0, 0.22, 0.155], bevel: 0.008 }),
    ...[0.16, 0.23, 0.3].map((y) => block({ size: [0.04, 0.04, 0.03], color: brass, at: [0, y, 0.168], bevel: 0.012 })),
    // A copper water flask on the back.
    solid(new CylinderGeometry(0.1, 0.1, 0.26, 10), 0xd9824a, { at: [0, 0.2, -0.22], shade: 0.25 }),
    solid(new CylinderGeometry(0.11, 0.11, 0.035, 10), brass, { at: [0, 0.29, -0.22] }),
    solid(new CylinderGeometry(0.11, 0.11, 0.035, 10), brass, { at: [0, 0.12, -0.22] }),
    solid(new CylinderGeometry(0.045, 0.045, 0.07, 8), brass, { at: [0, 0.36, -0.22] }),
  ]);

  const arm = (side: number) =>
    part(torso, [side * 0.25, 0.29, 0], material, [
      block({ size: [0.14, 0.2, 0.16], color: coat, at: [side * 0.01, -0.08, 0], bevel: 0.035, shade: 0.15 }),
      block({ size: [0.155, 0.05, 0.175], color: cream, at: [side * 0.01, -0.18, 0], bevel: 0.015 }),
      block({ size: [0.125, 0.1, 0.14], color: skin, at: [side * 0.01, -0.245, 0], bevel: 0.035 }),
    ]);

  const head = part(torso, [0, 0.35, 0], material, [
    block({ size: [0.66, 0.44, 0.54], color: skin, at: [0, 0.25, 0], bevel: 0.1 }),
    block({ size: [0.58, 0.17, 0.53], color: pale, at: [0, 0.1, 0.025], bevel: 0.06 }),
    block({ size: [0.1, 0.055, 0.02], color: 0xff9ec4, at: [0.235, 0.17, 0.275], bevel: 0.008 }),
    block({ size: [0.1, 0.055, 0.02], color: 0xff9ec4, at: [-0.235, 0.17, 0.275], bevel: 0.008 }),
    block({ size: [0.17, 0.028, 0.02], color: 0x23356e, at: [0, 0.135, 0.288], bevel: 0.006 }),
    block({ size: [0.03, 0.04, 0.02], color: 0x23356e, at: [0.092, 0.148, 0.286], bevel: 0.006 }),
    block({ size: [0.03, 0.04, 0.02], color: 0x23356e, at: [-0.092, 0.148, 0.286], bevel: 0.006 }),
    block({ size: [0.06, 0.12, 0.34], color: frill, at: [0, 0.5, -0.06], bevel: 0.025 }),
    // Goggles, pushed up onto the forehead.
    block({ size: [0.685, 0.065, 0.565], color: 0x5b3524, at: [0, 0.405, 0], bevel: 0.02 }),
    ...[-1, 1].flatMap((side) => [
      solid(new CylinderGeometry(0.088, 0.088, 0.07, 14), brass, { at: [side * 0.115, 0.435, 0.275], rotate: [Math.PI / 2 - 0.4, 0, 0] }),
      solid(new CylinderGeometry(0.063, 0.063, 0.076, 14), 0x9df4ff, { at: [side * 0.115, 0.4365, 0.2785], rotate: [Math.PI / 2 - 0.4, 0, 0] }),
    ]),
    block({ size: [0.06, 0.03, 0.03], color: brass, at: [0, 0.415, 0.3], bevel: 0.008 }),
  ]);
  const eyes = part(head, [0, 0.265, 0.262], material, [...eye(0.17, 0.105, 0.15), ...eye(-0.17, 0.105, 0.15)]);

  const flutter: CharacterRig['flutter'] = [];
  for (const side of [-1, 1]) {
    for (const [y, rest, length] of [[0.41, 0.62, 0.27], [0.28, 0.12, 0.31], [0.15, -0.35, 0.25]] as const) {
      const pieces = [block({ size: [length, 0.075, 0.075], color: coat, at: [side * length * 0.5, 0, 0], bevel: 0.025 })];
      for (let i = 0; i < 4; i++) {
        const x = side * length * (0.28 + i * 0.24);
        const height = 0.15 - i * 0.018;
        pieces.push(block({ size: [0.045, height, 0.05], color: frill, at: [x, 0.055, 0], rotate: [0, 0, side * -0.25], bevel: 0.015 }));
      }
      const node = part(head, [side * 0.3, y, -0.06], material, pieces);
      flutter.push({ node, side, rest, axis: 'z', amount: 0.14 });
    }
  }

  const tail = [part(torso, [0, 0.06, -0.15], material, [block({ size: [0.17, 0.17, 0.2], color: skin, at: [0, 0, -0.08], bevel: 0.05 })])];
  tail.push(
    part(tail[0]!, [0, 0, -0.17], material, [
      block({ size: [0.12, 0.13, 0.22], color: skin, at: [0, 0, -0.09], bevel: 0.04 }),
      block({ size: [0.04, 0.3, 0.24], color: frill, at: [0, 0.03, -0.12], bevel: 0.018 }),
    ]),
  );
  tail.push(
    part(tail[1]!, [0, 0, -0.2], material, [
      block({ size: [0.045, 0.24, 0.16], color: frill, at: [0, 0.03, -0.06], bevel: 0.02 }),
      block({ size: [0.07, 0.07, 0.12], color: skin, at: [0, 0, -0.04], bevel: 0.03 }),
    ]),
  );
  return { body, torso, head, eyes, arms: [arm(1), arm(-1)], legs, tail, flutter };
}

/** Cinder: a red dragonling with curved horns, a marigold scarf and an ember on the tail. */
function buildCinder(material: Material): CharacterRig {
  const scale = 0xf04a34;
  const deep = 0x9c1c18;
  const belly = 0xffb476;
  const gold = 0xffb928;
  const horn = 0xfbe6c0;
  const leather = 0x5c2c1c;
  const { body, origin } = skeleton();

  const leg = (x: number) =>
    part(origin, [x, 0.27, 0], material, [
      block({ size: [0.16, 0.18, 0.17], color: scale, at: [0, -0.07, 0], bevel: 0.035 }),
      block({ size: [0.185, 0.12, 0.24], color: leather, at: [0, -0.2, 0.025], bevel: 0.035 }),
      block({ size: [0.19, 0.05, 0.07], color: gold, at: [0, -0.215, 0.12], bevel: 0.02 }),
    ]);
  const legs: CharacterRig['legs'] = [leg(0.115), leg(-0.115)];

  const torso = part(origin, [0, 0.26, 0], material, [
    block({ size: [0.4, 0.34, 0.3], color: scale, at: [0, 0.17, 0], bevel: 0.05, shade: 0.2 }),
    ...[0.1, 0.18, 0.26].map((y) => block({ size: [0.2, 0.07, 0.03], color: belly, at: [0, y, 0.15], bevel: 0.012 })),
    // Vest, open at the front.
    block({ size: [0.12, 0.28, 0.35], color: deep, at: [0.165, 0.18, 0], bevel: 0.03, shade: 0.2 }),
    block({ size: [0.12, 0.28, 0.35], color: deep, at: [-0.165, 0.18, 0], bevel: 0.03, shade: 0.2 }),
    block({ size: [0.4, 0.28, 0.06], color: deep, at: [0, 0.18, -0.155], bevel: 0.02, shade: 0.2 }),
    block({ size: [0.02, 0.28, 0.03], color: gold, at: [0.107, 0.18, 0.17], bevel: 0.006 }),
    block({ size: [0.02, 0.28, 0.03], color: gold, at: [-0.107, 0.18, 0.17], bevel: 0.006 }),
    block({ size: [0.455, 0.07, 0.36], color: leather, at: [0, 0.035, 0], bevel: 0.02 }),
    block({ size: [0.1, 0.09, 0.03], color: gold, at: [0, 0.035, 0.182], bevel: 0.015 }),
    // Scarf.
    block({ size: [0.46, 0.11, 0.39], color: gold, at: [0, 0.345, 0.005], bevel: 0.045 }),
    block({ size: [0.12, 0.12, 0.08], color: 0xf59a14, at: [0.12, 0.33, 0.19], bevel: 0.03 }),
    block({ size: [0.1, 0.17, 0.04], color: gold, at: [0.15, 0.22, 0.2], rotate: [0, 0, 0.18], bevel: 0.018 }),
  ]);

  const arm = (side: number) =>
    part(torso, [side * 0.25, 0.28, 0], material, [
      block({ size: [0.14, 0.18, 0.16], color: scale, at: [side * 0.01, -0.07, 0], bevel: 0.04 }),
      block({ size: [0.16, 0.06, 0.18], color: leather, at: [side * 0.01, -0.165, 0], bevel: 0.02 }),
      block({ size: [0.14, 0.12, 0.155], color: 0x7d3e26, at: [side * 0.01, -0.24, 0], bevel: 0.04 }),
    ]);

  const head = part(torso, [0, 0.38, 0], material, [
    block({ size: [0.56, 0.42, 0.48], color: scale, at: [0, 0.22, -0.01], bevel: 0.085 }),
    // A long muzzle in the colour of the scales, with a pale jaw and two fangs.
    block({ size: [0.34, 0.15, 0.3], color: 0xf65b40, at: [0, 0.155, 0.3], rotate: [0.1, 0, 0], bevel: 0.05 }),
    block({ size: [0.3, 0.07, 0.24], color: belly, at: [0, 0.055, 0.29], bevel: 0.03 }),
    block({ size: [0.5, 0.1, 0.42], color: belly, at: [0, 0.035, 0.01], bevel: 0.04 }),
    ...[-1, 1].flatMap((side) => [
      block({ size: [0.075, 0.05, 0.07], color: scale, at: [side * 0.09, 0.225, 0.41], bevel: 0.022 }),
      block({ size: [0.03, 0.022, 0.03], color: 0x4a0d0c, at: [side * 0.09, 0.225, 0.438], bevel: 0.006 }),
      block({ size: [0.04, 0.065, 0.03], color: 0xffffff, at: [side * 0.12, 0.07, 0.435], bevel: 0.012 }),
      // Horns swept back over the head, dark at the root and bright at the tip.
      block({ size: [0.13, 0.13, 0.15], color: 0x6e2a1e, at: [side * 0.18, 0.43, -0.08], rotate: [-0.7, 0, side * -0.25], bevel: 0.035 }),
      block({ size: [0.1, 0.19, 0.1], color: horn, at: [side * 0.21, 0.52, -0.19], rotate: [-0.95, 0, side * -0.3], bevel: 0.03 }),
      block({ size: [0.07, 0.16, 0.07], color: 0xffffff, at: [side * 0.255, 0.585, -0.325], rotate: [-0.7, 0, side * -0.35], bevel: 0.025 }),
      block({ size: [0.17, 0.05, 0.06], color: deep, at: [side * 0.155, 0.375, 0.232], rotate: [0, 0, side * 0.32], bevel: 0.015 }),
    ]),
    ...[0.15, 0.03, -0.09, -0.2].map((z, i) =>
      block({ size: [0.07, 0.2 - i * 0.022, 0.11], color: gold, at: [0, 0.465 - i * i * 0.014, z], rotate: [-0.45 - i * 0.18, 0, 0], bevel: 0.03 }),
    ),
  ]);
  const eyes = part(head, [0, 0.29, 0.232], material, [...eye(0.16, 0.115, 0.12), ...eye(-0.16, 0.115, 0.12)]);

  const flutter: CharacterRig['flutter'] = [];
  for (const side of [-1, 1]) {
    // A three-spined frill on the cheek, with a gold web between the spines.
    const frill = part(head, [side * 0.26, 0.2, -0.12], material, [
      block({ size: [0.17, 0.2, 0.025], color: gold, at: [side * 0.07, 0.02, 0], bevel: 0.01 }),
      ...[0.62, 0.05, -0.5].map((tilt, i) =>
        block({ size: [0.25 - Math.abs(i - 1) * 0.03, 0.05, 0.05], color: deep, at: [side * 0.1, 0.02 + (1 - i) * 0.085, 0], rotate: [0, 0, side * tilt], bevel: 0.018 }),
      ),
    ]);
    frill.rotation.y = side * 0.6;
    flutter.push({ node: frill, side, rest: 0.05, axis: 'z', amount: 0.12 });
    const wing = part(torso, [side * 0.09, 0.27, -0.19], material, [
      block({ size: [0.42, 0.065, 0.055], color: deep, at: [side * 0.2, 0.13, 0], rotate: [0, 0, side * 0.5], bevel: 0.022 }),
      block({ size: [0.3, 0.26, 0.025], color: gold, at: [side * 0.2, 0.02, 0], rotate: [0, 0, side * 0.38], bevel: 0.01 }),
      block({ size: [0.05, 0.32, 0.045], color: deep, at: [side * 0.385, 0.1, 0], rotate: [0, 0, side * -0.3], bevel: 0.018 }),
      block({ size: [0.045, 0.28, 0.04], color: deep, at: [side * 0.24, 0, 0], rotate: [0, 0, side * -0.12], bevel: 0.015 }),
      block({ size: [0.04, 0.2, 0.035], color: deep, at: [side * 0.1, -0.03, 0], rotate: [0, 0, side * 0.05], bevel: 0.015 }),
      block({ size: [0.05, 0.1, 0.05], color: horn, at: [side * 0.39, 0.29, 0], rotate: [0, 0, side * -0.2], bevel: 0.018 }),
    ]);
    flutter.push({ node: wing, side, rest: 0.42, axis: 'y', amount: 0.35 });
  }

  const tail = [part(torso, [0, 0.05, -0.16], material, [block({ size: [0.17, 0.16, 0.2], color: scale, at: [0, 0, -0.08], bevel: 0.05 })])];
  tail.push(
    part(tail[0]!, [0, 0, -0.17], material, [
      block({ size: [0.13, 0.12, 0.2], color: scale, at: [0, 0, -0.08], bevel: 0.04 }),
      block({ size: [0.04, 0.08, 0.08], color: gold, at: [0, 0.08, -0.06], bevel: 0.015 }),
    ]),
  );
  tail.push(
    part(tail[1]!, [0, 0, -0.17], material, [
      block({ size: [0.09, 0.09, 0.16], color: deep, at: [0, 0, -0.06], bevel: 0.03 }),
      solid(new ConeGeometry(0.095, 0.24, 6), 0xffd23f, { at: [0, 0.08, -0.17], rotate: [-0.5, 0, 0] }),
      solid(new ConeGeometry(0.07, 0.16, 6), 0xff7a1c, { at: [0.045, 0.03, -0.16], rotate: [-0.9, 0, -0.5] }),
    ]),
  );
  return { body, torso, head, eyes, arms: [arm(1), arm(-1)], legs, tail, flutter };
}

export function buildCharacter(slot: PlayerSlot, material: Material): CharacterRig {
  return slot === 0 ? buildBrine(material) : buildCinder(material);
}
