import { CylinderGeometry, IcosahedronGeometry } from 'three';
import { block, solid } from '../kit';
import { both, GOLD, type Builder, type CharacterRig } from './rig';

const SKIN = 0xa4ea4e;
const SPOT = 0x74c232;
const SILVER = 0xdfe6f2;
const STEEL = 0x8e9abb;

/** The visitor: a silver space suit, a jet pack, and two glowing antennae. */
export function alien(b: Builder): CharacterRig {
  const { main, deep, bright } = b.team;
  const legs = b.legs(0.11, () => [
    block({ size: [0.14, 0.18, 0.15], color: SILVER, at: [0, -0.07, 0], bevel: 0.03 }),
    block({ size: [0.15, 0.03, 0.16], color: STEEL, at: [0, -0.06, 0], bevel: 0.01 }),
    block({ size: [0.185, 0.12, 0.25], color: main, at: [0, -0.2, 0.025], bevel: 0.04 }),
    block({ size: [0.19, 0.035, 0.255], color: SILVER, at: [0, -0.252, 0.025], bevel: 0.012 }),
  ]);
  const torso = b.torso([
    block({ size: [0.38, 0.33, 0.29], color: SILVER, at: [0, 0.17, 0], bevel: 0.06, shade: 0.12 }),
    block({ size: [0.24, 0.2, 0.03], color: main, at: [0, 0.2, 0.145], bevel: 0.02 }),
    // A little planet with a ring on the chest.
    solid(new CylinderGeometry(0.055, 0.055, 0.02, 14), GOLD, { at: [0, 0.205, 0.168], rotate: [Math.PI / 2, 0, 0] }),
    block({ size: [0.17, 0.022, 0.015], color: 0xffffff, at: [0, 0.205, 0.182], rotate: [0, 0, 0.35], bevel: 0.006 }),
    block({ size: [0.41, 0.06, 0.32], color: deep, at: [0, 0.03, 0], bevel: 0.02 }),
    block({ size: [0.08, 0.07, 0.03], color: GOLD, at: [0, 0.03, 0.165], bevel: 0.015 }),
    solid(new CylinderGeometry(0.2, 0.215, 0.07, 14), main, { at: [0, 0.35, 0] }),
    // Jet pack.
    block({ size: [0.16, 0.24, 0.08], color: STEEL, at: [0, 0.2, -0.18], bevel: 0.03 }),
    ...both((side) => [
      solid(new CylinderGeometry(0.07, 0.07, 0.24, 10), main, { at: [side * 0.1, 0.2, -0.22] }),
      solid(new CylinderGeometry(0.03, 0.07, 0.07, 10), SILVER, { at: [side * 0.1, 0.355, -0.22] }),
      solid(new CylinderGeometry(0.04, 0.065, 0.06, 10), GOLD, { at: [side * 0.1, 0.055, -0.22] }),
    ]),
  ]);
  const arms = b.arms(torso, [0.235, 0.28, 0], (side) => [
    block({ size: [0.175, 0.09, 0.19], color: main, at: [side * 0.015, 0, 0], bevel: 0.04 }),
    block({ size: [0.12, 0.18, 0.14], color: SILVER, at: [side * 0.01, -0.09, 0], bevel: 0.035 }),
    block({ size: [0.13, 0.025, 0.15], color: STEEL, at: [side * 0.01, -0.1, 0], bevel: 0.01 }),
    block({ size: [0.145, 0.045, 0.165], color: main, at: [side * 0.01, -0.175, 0], bevel: 0.018 }),
    block({ size: [0.13, 0.11, 0.145], color: SKIN, at: [side * 0.01, -0.24, 0], bevel: 0.045 }),
  ]);
  const head = b.part(torso, [0, 0.38, 0], [
    // A high skull that narrows down to a small chin.
    block({ size: [0.7, 0.32, 0.56], color: SKIN, at: [0, 0.355, 0], bevel: 0.135 }),
    solid(new CylinderGeometry(0.37, 0.2, 0.32, 8).rotateY(Math.PI / 8), SKIN, { at: [0, 0.18, 0.01], scale: [1, 1, 0.82] }),
    block({ size: [0.33, 0.1, 0.33], color: SKIN, at: [0, 0.045, 0.02], bevel: 0.045 }),
    block({ size: [0.11, 0.022, 0.03], color: 0x2f5a1c, at: [0, 0.08, 0.196], bevel: 0.006 }),
    ...both((side) => [
      block({ size: [0.024, 0.03, 0.03], color: 0x2f5a1c, at: [side * 0.062, 0.091, 0.196], bevel: 0.006 }),
      block({ size: [0.02, 0.03, 0.03], color: SPOT, at: [side * 0.022, 0.15, 0.235], bevel: 0.006 }),
      block({ size: [0.09, 0.03, 0.09], color: SPOT, at: [side * 0.2, 0.505, -0.06], bevel: 0.014 }),
      block({ size: [0.04, 0.09, 0.09], color: SPOT, at: [side * 0.34, 0.38, -0.08], bevel: 0.018 }),
    ]),
    block({ size: [0.13, 0.03, 0.12], color: SPOT, at: [0.02, 0.51, 0.1], bevel: 0.014 }),
    block({ size: [0.07, 0.03, 0.07], color: SPOT, at: [-0.04, 0.51, -0.16], bevel: 0.014 }),
  ]);
  // Large dark eyes that slant upwards.
  const look = b.part(head, [0, 0.285, 0.262], both((side) => [
    solid(new IcosahedronGeometry(1, 3), 0x16132e, { at: [side * 0.165, 0, 0], rotate: [0, side * 0.2, side * -0.55], scale: [0.105, 0.15, 0.055] }),
    block({ size: [0.055, 0.065, 0.02], color: 0xffffff, at: [side * 0.165 + 0.035, 0.05, 0.046], rotate: [-0.2, 0, side * -0.4], bevel: 0.009 }),
    block({ size: [0.03, 0.03, 0.02], color: 0xb9a6ff, at: [side * 0.165 - 0.035, -0.05, 0.044], bevel: 0.007 }),
  ]));
  b.addFlutterPair(head, [0.15, 0.48, 0], (side) => [
    solid(new CylinderGeometry(0.018, 0.024, 0.2, 6), SPOT, { at: [0, 0.09, 0] }),
    solid(new IcosahedronGeometry(0.075, 2), main, { at: [0, 0.22, 0] }),
    block({ size: [0.035, 0.035, 0.03], color: bright, at: [side * -0.025, 0.25, 0.05], bevel: 0.012 }),
  ], { axis: 'z', rest: -0.3, amount: 0.2, droop: -0.7 });
  return b.finish({ torso, head, eyes: look, arms, legs });
}
