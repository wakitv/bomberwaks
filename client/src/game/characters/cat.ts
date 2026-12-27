import { ConeGeometry, IcosahedronGeometry } from 'three';
import { block, solid } from '../kit';
import { both, eyes, GOLD, type Builder, type CharacterRig } from './rig';

const FUR = 0xfff5e6;
const ORANGE = 0xf79a3e;
const DARK = 0x4a4156;
const PINK = 0xff9fb0;

/** The masked hero: a calico cat with a cape, and a bell that gives it away. */
export function cat(b: Builder): CharacterRig {
  const { main, deep, bright } = b.team;
  const legs = b.legs(0.11, (side) => [
    block({ size: [0.145, 0.18, 0.155], color: side > 0 ? FUR : ORANGE, at: [0, -0.07, 0], bevel: 0.035 }),
    block({ size: [0.175, 0.13, 0.24], color: main, at: [0, -0.2, 0.025], bevel: 0.04 }),
    block({ size: [0.185, 0.04, 0.19], color: bright, at: [0, -0.135, 0.002], bevel: 0.014 }),
  ]);
  const torso = b.torso([
    block({ size: [0.38, 0.33, 0.29], color: main, at: [0, 0.17, 0], bevel: 0.06, shade: 0.12 }),
    block({ size: [0.2, 0.14, 0.02], color: FUR, at: [0, 0.29, 0.14], bevel: 0.008 }),
    // A fish on the chest.
    block({ size: [0.13, 0.065, 0.02], color: GOLD, at: [-0.012, 0.165, 0.15], bevel: 0.025 }),
    block({ size: [0.055, 0.055, 0.018], color: GOLD, at: [0.075, 0.165, 0.15], rotate: [0, 0, Math.PI / 4], bevel: 0.008 }),
    block({ size: [0.016, 0.016, 0.012], color: 0x3a2a10, at: [-0.045, 0.175, 0.162], bevel: 0.004 }),
    block({ size: [0.41, 0.065, 0.32], color: GOLD, at: [0, 0.04, 0], bevel: 0.022 }),
    block({ size: [0.44, 0.07, 0.36], color: deep, at: [0, 0.345, 0], bevel: 0.03 }),
    solid(new IcosahedronGeometry(0.055, 2), GOLD, { at: [0, 0.315, 0.2] }),
    block({ size: [0.05, 0.012, 0.012], color: 0x6b4a12, at: [0, 0.305, 0.25], bevel: 0.004 }),
  ]);
  const arms = b.arms(torso, [0.235, 0.29, 0], (side) => [
    block({ size: [0.13, 0.18, 0.145], color: side > 0 ? DARK : FUR, at: [side * 0.01, -0.07, 0], bevel: 0.035 }),
    block({ size: [0.15, 0.1, 0.165], color: main, at: [side * 0.01, -0.18, 0], bevel: 0.03 }),
    block({ size: [0.16, 0.035, 0.175], color: bright, at: [side * 0.01, -0.14, 0], bevel: 0.012 }),
    block({ size: [0.13, 0.09, 0.145], color: FUR, at: [side * 0.01, -0.25, 0], bevel: 0.042 }),
  ]);
  const head = b.part(torso, [0, 0.36, 0], [
    block({ size: [0.62, 0.43, 0.5], color: FUR, at: [0, 0.235, 0], bevel: 0.11 }),
    // Patches: orange on one side, dark on the other.
    block({ size: [0.3, 0.2, 0.36], color: ORANGE, at: [0.17, 0.362, -0.06], bevel: 0.085 }),
    block({ size: [0.24, 0.16, 0.26], color: DARK, at: [-0.2, 0.382, -0.08], bevel: 0.075 }),
    block({ size: [0.2, 0.2, 0.06], color: ORANGE, at: [-0.1, 0.2, -0.228], bevel: 0.028 }),
    block({ size: [0.24, 0.12, 0.06], color: 0xffffff, at: [0, 0.115, 0.24], bevel: 0.028 }),
    block({ size: [0.06, 0.04, 0.03], color: 0xf0697f, at: [0, 0.17, 0.268], bevel: 0.014 }),
    ...both((side) => [
      block({ size: [0.055, 0.02, 0.015], color: 0x4a3340, at: [side * 0.026, 0.12, 0.271], rotate: [0, 0, side * 0.45], bevel: 0.005 }),
      block({ size: [0.09, 0.05, 0.02], color: PINK, at: [side * 0.235, 0.14, 0.243], bevel: 0.008 }),
      ...[0.1, -0.12].map((tilt, i) => block({ size: [0.2, 0.014, 0.014], color: 0x8d8296, at: [side * 0.37, 0.165 - i * 0.045, 0.2], rotate: [0, side * 0.35, side * tilt], bevel: 0.004 })),
      // Pointed ears.
      solid(new ConeGeometry(0.135, 0.25, 4, 1).rotateY(Math.PI / 4), side > 0 ? ORANGE : DARK, { at: [side * 0.2, 0.53, -0.01], rotate: [0, 0, side * -0.16], scale: [1, 1, 0.62] }),
      solid(new ConeGeometry(0.085, 0.17, 4, 1).rotateY(Math.PI / 4), PINK, { at: [side * 0.2, 0.505, 0.035], rotate: [0.08, 0, side * -0.16], scale: [1, 1, 0.5] }),
      // The mask runs around the head, with a knot at the back.
      block({ size: [0.25, 0.19, 0.03], color: main, at: [side * 0.15, 0.268, 0.243], rotate: [0, 0, side * 0.12], bevel: 0.014 }),
    ]),
    block({ size: [0.12, 0.13, 0.03], color: main, at: [0, 0.262, 0.243], bevel: 0.014 }),
    block({ size: [0.636, 0.09, 0.4], color: main, at: [0, 0.27, 0.0], bevel: 0.03 }),
    block({ size: [0.4, 0.09, 0.03], color: main, at: [0, 0.27, -0.25], bevel: 0.012 }),
    block({ size: [0.09, 0.1, 0.05], color: deep, at: [0, 0.27, -0.27], bevel: 0.022 }),
  ]);
  const look = b.part(head, [0, 0.262, 0.262], [
    ...both((side) => [block({ size: [0.118, 0.155, 0.02], color: 0xffffff, at: [side * 0.15, 0, -0.002], bevel: 0.009 })]),
    ...eyes(0.15, 0.085, 0.125, 0x1c2a1c),
  ]);
  b.addFlutter(torso, [0, 0.335, -0.17], [
    block({ size: [0.42, 0.2, 0.03], color: main, at: [0, -0.09, 0], bevel: 0.012 }),
    block({ size: [0.5, 0.2, 0.03], color: main, at: [0, -0.26, -0.004], bevel: 0.012, shade: 0.2 }),
    block({ size: [0.51, 0.03, 0.036], color: bright, at: [0, -0.355, -0.004], bevel: 0.01 }),
  ], { side: 1, axis: 'x', rest: 0.2, amount: 0.12, lift: 0.75 });

  b.addTail(torso, [0, 0.0, -0.15], [block({ size: [0.085, 0.085, 0.2], color: FUR, at: [0, 0, -0.08], bevel: 0.03 })]);
  b.addTail(torso, [0, 0, -0.17], [block({ size: [0.085, 0.085, 0.2], color: ORANGE, at: [0, 0, -0.08], bevel: 0.03 })]);
  b.addTail(torso, [0, 0, -0.17], [block({ size: [0.09, 0.09, 0.2], color: DARK, at: [0, 0, -0.08], bevel: 0.038 })]);
  return b.finish({ torso, head, eyes: look, arms, legs }, 0.45);
}
