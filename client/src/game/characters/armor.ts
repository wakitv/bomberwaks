import { ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, TorusGeometry, type BufferGeometry, type Material } from 'three';
import type { CharacterId, PlayerSlot } from '@bomberwaks/shared';
import type { ArmorLevel } from '../might';
import { block, merge, place, solid } from '../kit';
import { TEAM } from '../palette';
import type { CharacterRig, Side } from './rig';

/** What the armor has to go around. */
interface Fit {
  /** Width and depth of the chest. */
  chest: [width: number, depth: number];
  /** Size of the shoulder plates. */
  shoulder: number;
  /** Middle of the forearm, seen from the shoulder, and how thick it is. */
  wrist: [x: number, y: number, size: number];
}

const SLIM: Fit = { chest: [0.47, 0.36], shoulder: 1, wrist: [0.01, -0.17, 0.2] };
const FITS: Readonly<Record<CharacterId, Fit>> = {
  tiger: SLIM,
  lion: { ...SLIM, chest: [0.48, 0.37] },
  alien: { ...SLIM, chest: [0.43, 0.38] },
  dragon: { ...SLIM, chest: [0.49, 0.38] },
  dog: SLIM,
  robot: { ...SLIM, chest: [0.48, 0.38] },
  rhino: { chest: [0.53, 0.44], shoulder: 1.18, wrist: [0.02, -0.17, 0.225] },
  cat: { ...SLIM, chest: [0.43, 0.35] },
  panda: { chest: [0.51, 0.42], shoulder: 1.08, wrist: [0.01, -0.17, 0.215] },
  gorilla: { chest: [0.58, 0.42], shoulder: 1.22, wrist: [0.035, -0.2, 0.235] },
};

const METALS = {
  1: { plate: 0xc3cde0, dark: 0x6f7c9c, trim: 0xeef3ff },
  2: { plate: 0xf5bd3d, dark: 0xa8641c, trim: 0xfff0b8 },
} as const;

/** A round shield with the colours of the team. It faces +Z. */
function shield(slot: PlayerSlot): BufferGeometry[] {
  const { main, bright } = TEAM[slot];
  const { plate, dark, trim } = METALS[2];
  const flat = Math.PI / 2;
  return [
    solid(new CylinderGeometry(0.25, 0.25, 0.05, 20), main, { rotate: [flat, 0, 0] }),
    solid(new CylinderGeometry(0.23, 0.23, 0.02, 20), dark, { at: [0, 0, -0.03], rotate: [flat, 0, 0] }),
    solid(new TorusGeometry(0.245, 0.038, 6, 20), plate),
    block({ size: [0.055, 0.42, 0.03], color: bright, at: [0, 0, 0.028], bevel: 0.01 }),
    block({ size: [0.42, 0.055, 0.03], color: bright, at: [0, 0, 0.028], bevel: 0.01 }),
    solid(new IcosahedronGeometry(0.085, 2), trim, { at: [0, 0, 0.04], scale: [1, 1, 0.7] }),
  ];
}

/**
 * Dresses a character. Every piece hangs on the part of the body it belongs to, so
 * it moves along. Returns the pieces, to be taken off again.
 */
export function buildArmor(id: CharacterId, slot: PlayerSlot, level: Exclude<ArmorLevel, 0>, rig: CharacterRig, material: Material): Group[] {
  const { chest, shoulder, wrist } = FITS[id];
  const [width, depth] = chest;
  const { plate, dark, trim } = METALS[level];
  const { main, bright } = TEAM[slot];
  const isBest = level === 2;
  const pieces: Group[] = [];
  const wear = (part: Group, shapes: BufferGeometry[]): void => {
    const node = new Group();
    const mesh = new Mesh(merge(shapes), material);
    mesh.castShadow = mesh.receiveShadow = true;
    node.add(mesh);
    part.add(node);
    pieces.push(node);
  };

  wear(rig.torso, [
    block({ size: [width, 0.2, depth], color: plate, at: [0, 0.225, 0], bevel: 0.05, shade: 0.12 }),
    block({ size: [width - 0.03, 0.06, depth - 0.02], color: dark, at: [0, 0.115, 0], bevel: 0.02 }),
    block({ size: [width + 0.02, 0.06, depth + 0.02], color: plate, at: [0, 0.065, 0], bevel: 0.022 }),
    // A ridge down the chest and the back, and a gem in the colour of the team.
    block({ size: [0.05, 0.17, depth + 0.03], color: trim, at: [0, 0.225, 0], bevel: 0.015 }),
    block({ size: [0.115, 0.115, 0.04], color: main, at: [0, 0.235, depth / 2 + 0.02], rotate: [0, 0, Math.PI / 4], bevel: 0.018 }),
    block({ size: [0.05, 0.05, 0.03], color: bright, at: [0, 0.235, depth / 2 + 0.04], rotate: [0, 0, Math.PI / 4], bevel: 0.01 }),
  ]);
  rig.arms.forEach((arm, i) => {
    const side: Side = i === 0 ? 1 : -1;
    const tilt = side * -0.28;
    const pad = (size: [number, number, number], color: number, x: number, y: number): BufferGeometry =>
      block({ size: [size[0] * shoulder, size[1] * shoulder, size[2] * shoulder], color, at: [side * x * shoulder, y, 0], rotate: [0, 0, tilt], bevel: 0.045 });
    const [x, y, size] = wrist;
    wear(arm, [
      pad([0.24, 0.12, 0.29], plate, 0.055, 0.025),
      pad([0.25, 0.045, 0.3], main, 0.07, -0.035),
      ...(isBest
        ? [
            pad([0.17, 0.07, 0.21], trim, 0.045, 0.085),
            solid(new ConeGeometry(0.05, 0.15, 6), trim, { at: [side * 0.15 * shoulder, 0.115, 0], rotate: [0, 0, side * -0.7] }),
          ]
        : []),
      block({ size: [size - 0.01, 0.09, size + 0.01], color: plate, at: [side * x, y, 0], bevel: 0.025 }),
      block({ size: [size, 0.025, size + 0.02], color: dark, at: [side * x, y - 0.045, 0], bevel: 0.01 }),
      // On the outside of the arm, turned so that it can be seen from the front and from above.
      ...(isBest && side === 1 ? shield(slot).map((shape) => place(shape, { at: [x + 0.17, y + 0.02, 0.1], rotate: [-0.35, 0.75, 0] })) : []),
    ]);
  });
  for (const leg of rig.legs) {
    wear(leg, [
      block({ size: [0.2, 0.1, 0.215], color: plate, at: [0, -0.12, 0], bevel: 0.03, shade: 0.12 }),
      block({ size: [0.09, 0.08, 0.04], color: trim, at: [0, -0.1, 0.11], bevel: 0.018 }),
    ]);
  }
  return pieces;
}
