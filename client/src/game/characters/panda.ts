import { CylinderGeometry } from 'three';
import { block, solid } from '../kit';
import { both, eyes, CREAM, type Builder, type CharacterRig } from './rig';

const WHITE = 0xfffaf0;
const BLACK = 0x2f2c3c;
const BAMBOO = 0x7fbf3f;

/** The DJ: big headphones, a hoodie, and a snack for later on the back. */
export function panda(b: Builder): CharacterRig {
  const { main, deep, bright } = b.team;
  const legs = b.legs(0.125, () => [
    block({ size: [0.19, 0.19, 0.2], color: BLACK, at: [0, -0.07, 0], bevel: 0.05 }),
    block({ size: [0.2, 0.11, 0.26], color: BLACK, at: [0, -0.21, 0.03], bevel: 0.045 }),
    block({ size: [0.12, 0.05, 0.03], color: 0x6b6478, at: [0, -0.215, 0.155], bevel: 0.02 }),
  ]);
  const torso = b.torso([
    block({ size: [0.46, 0.36, 0.36], color: main, at: [0, 0.17, 0], bevel: 0.09, shade: 0.15 }),
    block({ size: [0.45, 0.06, 0.35], color: deep, at: [0, 0.005, 0], bevel: 0.025 }),
    block({ size: [0.24, 0.11, 0.03], color: deep, at: [0, 0.1, 0.178], bevel: 0.025 }),
    // The hood lies on the shoulders.
    block({ size: [0.5, 0.1, 0.42], color: main, at: [0, 0.345, 0], bevel: 0.045 }),
    block({ size: [0.34, 0.14, 0.12], color: deep, at: [0, 0.31, -0.2], bevel: 0.05 }),
    ...both((side) => [
      block({ size: [0.022, 0.13, 0.02], color: CREAM, at: [side * 0.055, 0.255, 0.2], bevel: 0.007 }),
      block({ size: [0.03, 0.035, 0.028], color: CREAM, at: [side * 0.055, 0.185, 0.2], bevel: 0.01 }),
    ]),
    // Bamboo.
    ...[0, 1, 2].map((i) => solid(new CylinderGeometry(0.042, 0.042, 0.19, 8), i % 2 ? 0x94d04c : BAMBOO, { at: [0.2 - i * 0.14, 0.05 + i * 0.14, -0.235], rotate: [0, 0, Math.PI / 4] })),
    block({ size: [0.05, 0.16, 0.02], color: 0x4f9a3a, at: [-0.2, 0.42, -0.235], rotate: [0, 0, 1.1], bevel: 0.009 }),
    block({ size: [0.05, 0.16, 0.02], color: 0x5fae44, at: [-0.12, 0.47, -0.235], rotate: [0, 0, 0.2], bevel: 0.009 }),
  ]);
  const arms = b.arms(torso, [0.265, 0.27, 0], (side) => [
    block({ size: [0.18, 0.15, 0.2], color: main, at: [side * 0.01, -0.04, 0], bevel: 0.05, shade: 0.1 }),
    block({ size: [0.185, 0.035, 0.205], color: deep, at: [side * 0.01, -0.105, 0], bevel: 0.014 }),
    block({ size: [0.155, 0.14, 0.17], color: BLACK, at: [side * 0.01, -0.165, 0], bevel: 0.045 }),
    block({ size: [0.16, 0.11, 0.175], color: BLACK, at: [side * 0.01, -0.245, 0], bevel: 0.05 }),
  ]);
  const head = b.part(torso, [0, 0.35, 0], [
    block({ size: [0.66, 0.46, 0.53], color: WHITE, at: [0, 0.25, 0], bevel: 0.13 }),
    block({ size: [0.24, 0.14, 0.08], color: 0xffffff, at: [0, 0.135, 0.255], bevel: 0.036 }),
    block({ size: [0.09, 0.055, 0.035], color: BLACK, at: [0, 0.19, 0.295], bevel: 0.016 }),
    block({ size: [0.1, 0.02, 0.015], color: BLACK, at: [0, 0.122, 0.296], bevel: 0.005 }),
    ...both((side) => [
      block({ size: [0.018, 0.026, 0.015], color: BLACK, at: [side * 0.054, 0.132, 0.295], bevel: 0.005 }),
      block({ size: [0.17, 0.22, 0.03], color: BLACK, at: [side * 0.165, 0.25, 0.257], rotate: [0, 0, side * -0.5], bevel: 0.014 }),
      block({ size: [0.09, 0.045, 0.02], color: 0xffb3bd, at: [side * 0.245, 0.13, 0.25], bevel: 0.009 }),
      // Round ears in front of the band.
      block({ size: [0.18, 0.17, 0.1], color: BLACK, at: [side * 0.225, 0.505, 0.06], rotate: [0, 0, side * -0.35], bevel: 0.048 }),
      // Headphones.
      solid(new CylinderGeometry(0.135, 0.135, 0.07, 14), main, { at: [side * 0.36, 0.235, -0.02], rotate: [0, 0, Math.PI / 2] }),
      solid(new CylinderGeometry(0.115, 0.115, 0.05, 14), 0x272438, { at: [side * 0.325, 0.235, -0.02], rotate: [0, 0, Math.PI / 2] }),
      solid(new CylinderGeometry(0.07, 0.07, 0.03, 12), bright, { at: [side * 0.392, 0.235, -0.02], rotate: [0, 0, Math.PI / 2] }),
      block({ size: [0.045, 0.24, 0.1], color: deep, at: [side * 0.352, 0.39, -0.04], rotate: [0, 0, side * 0.14], bevel: 0.018 }),
    ]),
    block({ size: [0.62, 0.06, 0.13], color: main, at: [0, 0.505, -0.05], bevel: 0.026 }),
    block({ size: [0.36, 0.045, 0.15], color: deep, at: [0, 0.53, -0.05], bevel: 0.02 }),
  ]);
  const look = b.part(head, [0, 0.26, 0.278], eyes(0.155, 0.075, 0.1, 0x0e0d18));
  b.addTail(torso, [0, 0.04, -0.17], [block({ size: [0.13, 0.13, 0.11], color: WHITE, at: [0, 0, -0.03], bevel: 0.05 })]);
  return b.finish({ torso, head, eyes: look, arms, legs });
}
