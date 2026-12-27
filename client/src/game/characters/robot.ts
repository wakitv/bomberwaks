import { Color, CylinderGeometry, IcosahedronGeometry, TorusGeometry } from 'three';
import { block, solid } from '../kit';
import { both, GOLD, type Builder, type CharacterRig } from './rig';

const STEEL = 0xd3dbe8;
const JOINT = 0x3b4260;
const SCREEN = 0x141a33;

/** The machine: a screen for a face, plates in the colours of the team, and a key in the back. */
export function robot(b: Builder): CharacterRig {
  const { main, deep, bright } = b.team;
  // Brighter than any light in the scene can make a surface, so it seems to glow.
  const lamp = new Color(bright).multiplyScalar(2.4);
  const legs = b.legs(0.12, () => [
    solid(new CylinderGeometry(0.055, 0.055, 0.16, 8), JOINT, { at: [0, -0.06, 0] }),
    block({ size: [0.14, 0.05, 0.14], color: STEEL, at: [0, -0.09, 0], bevel: 0.015 }),
    block({ size: [0.2, 0.12, 0.27], color: main, at: [0, -0.2, 0.025], bevel: 0.035 }),
    block({ size: [0.21, 0.035, 0.28], color: JOINT, at: [0, -0.252, 0.025], bevel: 0.012 }),
  ]);
  const torso = b.torso([
    block({ size: [0.44, 0.31, 0.32], color: STEEL, at: [0, 0.19, 0], bevel: 0.045, shade: 0.15 }),
    block({ size: [0.36, 0.08, 0.27], color: JOINT, at: [0, 0.02, 0], bevel: 0.02 }),
    block({ size: [0.3, 0.2, 0.03], color: main, at: [0, 0.21, 0.158], bevel: 0.022 }),
    // A gauge and two lamps.
    solid(new CylinderGeometry(0.058, 0.058, 0.02, 14), 0xffffff, { at: [-0.06, 0.225, 0.176], rotate: [Math.PI / 2, 0, 0] }),
    block({ size: [0.014, 0.05, 0.01], color: 0xd9342b, at: [-0.047, 0.238, 0.19], rotate: [0, 0, -0.7], bevel: 0.003 }),
    block({ size: [0.045, 0.045, 0.02], color: lamp, at: [0.075, 0.25, 0.176], bevel: 0.012 }),
    block({ size: [0.045, 0.045, 0.02], color: GOLD, at: [0.075, 0.185, 0.176], bevel: 0.012 }),
    block({ size: [0.28, 0.06, 0.28], color: JOINT, at: [0, 0.355, 0], bevel: 0.02 }),
    ...both((side) => [0.07, 0.31].map((y) => block({ size: [0.03, 0.03, 0.02], color: JOINT, at: [side * 0.19, y, 0.158], bevel: 0.008 }))),
    // The wind-up key.
    solid(new CylinderGeometry(0.025, 0.025, 0.14, 8), GOLD, { at: [0, 0.2, -0.22], rotate: [Math.PI / 2, 0, 0] }),
    ...both((side) => [solid(new TorusGeometry(0.055, 0.02, 6, 12), GOLD, { at: [side * 0.065, 0.2, -0.29] })]),
  ]);
  const arms = b.arms(torso, [0.27, 0.28, 0], (side) => [
    block({ size: [0.15, 0.12, 0.19], color: main, at: [side * 0.015, 0, 0], bevel: 0.04 }),
    solid(new CylinderGeometry(0.042, 0.042, 0.14, 8), JOINT, { at: [side * 0.01, -0.09, 0] }),
    block({ size: [0.14, 0.1, 0.16], color: STEEL, at: [side * 0.01, -0.16, 0], bevel: 0.03 }),
    // Grippers.
    block({ size: [0.05, 0.09, 0.09], color: JOINT, at: [side * 0.055, -0.245, 0.02], bevel: 0.018 }),
    block({ size: [0.05, 0.09, 0.09], color: JOINT, at: [side * -0.035, -0.245, 0.02], bevel: 0.018 }),
  ]);
  const head = b.part(torso, [0, 0.38, 0], [
    block({ size: [0.62, 0.42, 0.48], color: STEEL, at: [0, 0.23, 0], bevel: 0.06 }),
    block({ size: [0.5, 0.3, 0.03], color: SCREEN, at: [0, 0.235, 0.232], bevel: 0.03 }),
    // A smile made of lights.
    ...[-2, -1, 0, 1, 2].map((i) => block({ size: [0.032, 0.026, 0.012], color: lamp, at: [i * 0.042, 0.142 + Math.abs(i) * 0.011, 0.25], bevel: 0.005 })),
    block({ size: [0.44, 0.045, 0.34], color: main, at: [0, 0.445, -0.01], bevel: 0.02 }),
    block({ size: [0.1, 0.06, 0.38], color: deep, at: [0, 0.45, -0.01], bevel: 0.02 }),
    block({ size: [0.36, 0.2, 0.03], color: main, at: [0, 0.23, -0.238], bevel: 0.02 }),
    ...both((side) => [
      solid(new CylinderGeometry(0.095, 0.095, 0.06, 12), main, { at: [side * 0.325, 0.23, 0], rotate: [0, 0, Math.PI / 2] }),
      solid(new CylinderGeometry(0.05, 0.05, 0.09, 10), GOLD, { at: [side * 0.33, 0.23, 0], rotate: [0, 0, Math.PI / 2] }),
    ]),
  ]);
  const look = b.part(head, [0, 0.265, 0.25], both((side) => [
    block({ size: [0.11, 0.13, 0.014], color: lamp, at: [side * 0.12, 0, 0], bevel: 0.006 }),
    block({ size: [0.035, 0.04, 0.012], color: 0xffffff, at: [side * 0.12 + 0.024, 0.032, 0.006], bevel: 0.004 }),
  ]));
  b.addFlutter(head, [0, 0.46, -0.02], [
    solid(new CylinderGeometry(0.04, 0.055, 0.05, 8), JOINT, { at: [0, 0.02, 0] }),
    solid(new CylinderGeometry(0.014, 0.014, 0.2, 6), JOINT, { at: [0, 0.12, 0] }),
    solid(new IcosahedronGeometry(0.06, 2), lamp, { at: [0, 0.23, 0] }),
  ], { side: 1, axis: 'z', rest: 0, amount: 0.16, droop: -0.4 });
  return b.finish({ torso, head, eyes: look, arms, legs });
}
