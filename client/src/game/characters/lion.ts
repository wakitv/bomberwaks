import { ConeGeometry, CylinderGeometry, type BufferGeometry } from 'three';
import { block, solid } from '../kit';
import { both, eyes, CREAM, GOLD, type Builder, type CharacterRig } from './rig';

const FUR = 0xffc456;
const MANE = 0x9c4517;
const MANE_LIGHT = 0xc8661f;
const PALE = 0xfff1d0;

/** Tufts in a ring around the face. */
function mane(): BufferGeometry[] {
  const tufts: BufferGeometry[] = [];
  const count = 11;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + Math.PI / 2;
    const [x, y] = [Math.cos(angle), Math.sin(angle)];
    tufts.push(
      block({ size: [0.2, 0.2, 0.26], color: i % 2 ? MANE : MANE_LIGHT, at: [x * 0.3, 0.245 + y * 0.265, 0], rotate: [0, 0, angle], bevel: 0.06 }),
      block({ size: [0.2, 0.22, 0.22], color: i % 2 ? MANE_LIGHT : MANE, at: [x * 0.24, 0.25 + y * 0.22, -0.17], rotate: [0, 0, angle + 0.3], bevel: 0.06 }),
    );
  }
  tufts.push(block({ size: [0.46, 0.46, 0.4], color: MANE, at: [0, 0.25, -0.1], bevel: 0.1 }));
  return tufts;
}

/** The king: a mane, a crown, and a cape with a white border. */
export function lion(b: Builder): CharacterRig {
  const { main, deep } = b.team;
  const legs = b.legs(0.115, () => [
    block({ size: [0.155, 0.18, 0.165], color: CREAM, at: [0, -0.07, 0], bevel: 0.03 }),
    block({ size: [0.185, 0.13, 0.25], color: deep, at: [0, -0.2, 0.025], bevel: 0.035 }),
    block({ size: [0.195, 0.035, 0.2], color: GOLD, at: [0, -0.135, 0.005], bevel: 0.012 }),
  ]);
  const torso = b.torso([
    block({ size: [0.42, 0.32, 0.31], color: main, at: [0, 0.18, 0], bevel: 0.05, shade: 0.2 }),
    block({ size: [0.49, 0.11, 0.38], color: main, at: [0, 0.03, 0], bevel: 0.03, shade: 0.2 }),
    block({ size: [0.5, 0.035, 0.39], color: GOLD, at: [0, -0.02, 0], bevel: 0.01 }),
    block({ size: [0.45, 0.06, 0.34], color: deep, at: [0, 0.1, 0], bevel: 0.02 }),
    block({ size: [0.11, 0.085, 0.03], color: GOLD, at: [0, 0.1, 0.175], bevel: 0.015 }),
    block({ size: [0.09, 0.2, 0.02], color: CREAM, at: [0, 0.23, 0.155], bevel: 0.008 }),
    ...[0.17, 0.24, 0.31].map((y) => block({ size: [0.045, 0.04, 0.03], color: GOLD, at: [0, y, 0.166], bevel: 0.014 })),
  ]);
  const arms = b.arms(torso, [0.25, 0.29, 0], (side) => [
    block({ size: [0.15, 0.2, 0.17], color: main, at: [side * 0.01, -0.07, 0], bevel: 0.035, shade: 0.15 }),
    block({ size: [0.17, 0.05, 0.19], color: GOLD, at: [side * 0.01, 0.01, 0], bevel: 0.02 }),
    block({ size: [0.165, 0.055, 0.185], color: CREAM, at: [side * 0.01, -0.175, 0], bevel: 0.02 }),
    block({ size: [0.14, 0.11, 0.155], color: FUR, at: [side * 0.01, -0.245, 0], bevel: 0.045 }),
  ]);
  const head = b.part(torso, [0, 0.37, 0], [
    ...mane(),
    block({ size: [0.5, 0.41, 0.4], color: FUR, at: [0, 0.235, 0.09], bevel: 0.09 }),
    block({ size: [0.26, 0.15, 0.1], color: PALE, at: [0, 0.12, 0.3], bevel: 0.045 }),
    block({ size: [0.2, 0.07, 0.08], color: PALE, at: [0, 0.04, 0.265], bevel: 0.03 }),
    block({ size: [0.09, 0.14, 0.03], color: 0xffd98a, at: [0, 0.25, 0.288], bevel: 0.012 }),
    block({ size: [0.11, 0.065, 0.045], color: 0x6b2f20, at: [0, 0.19, 0.342], bevel: 0.02 }),
    block({ size: [0.022, 0.05, 0.02], color: 0x6b2f20, at: [0, 0.14, 0.349], bevel: 0.006 }),
    block({ size: [0.12, 0.022, 0.02], color: 0x6b2f20, at: [0, 0.112, 0.348], bevel: 0.006 }),
    ...both((side) => [
      block({ size: [0.15, 0.13, 0.07], color: FUR, at: [side * 0.235, 0.475, 0.12], rotate: [0, 0, side * -0.5], bevel: 0.032 }),
      block({ size: [0.08, 0.07, 0.03], color: 0xd98a4a, at: [side * 0.232, 0.47, 0.15], rotate: [0, 0, side * -0.5], bevel: 0.013 }),
      block({ size: [0.13, 0.035, 0.03], color: MANE, at: [side * 0.14, 0.375, 0.282], rotate: [0, 0, side * 0.16], bevel: 0.012 }),
    ]),
    // The crown, with a cushion in the colours of the team.
    solid(new CylinderGeometry(0.165, 0.145, 0.075, 10), GOLD, { at: [0, 0.575, -0.03], shade: 0.15 }),
    ...[0, 1, 2, 3, 4].map((i) => {
      const angle = (i / 5) * Math.PI * 2 + Math.PI / 2;
      return solid(new ConeGeometry(0.05, 0.12, 4), GOLD, { at: [Math.cos(angle) * 0.13, 0.65, -0.03 + Math.sin(angle) * 0.13] });
    }),
    block({ size: [0.23, 0.12, 0.23], color: main, at: [0, 0.625, -0.03], bevel: 0.055 }),
    block({ size: [0.055, 0.055, 0.055], color: 0xffe9a8, at: [0, 0.7, -0.03], bevel: 0.02 }),
  ]);
  const look = b.part(head, [0, 0.265, 0.284], eyes(0.135, 0.095, 0.12));
  b.addFlutter(torso, [0, 0.33, -0.17], [
    block({ size: [0.46, 0.4, 0.035], color: main, at: [0, -0.2, 0], bevel: 0.014, shade: 0.2 }),
    block({ size: [0.48, 0.07, 0.055], color: CREAM, at: [0, -0.385, 0], bevel: 0.024 }),
    ...[-0.16, -0.05, 0.06, 0.17].map((x) => block({ size: [0.025, 0.035, 0.06], color: 0x2b2030, at: [x, -0.385, 0], bevel: 0.008 })),
  ], { side: 1, axis: 'x', rest: 0.16, amount: 0.09, lift: 0.5 });

  b.addTail(torso, [0, 0.0, -0.17], [block({ size: [0.075, 0.075, 0.22], color: FUR, at: [0, 0, -0.1], bevel: 0.028 })]);
  b.addTail(torso, [0, 0, -0.19], [block({ size: [0.07, 0.07, 0.22], color: FUR, at: [0, 0, -0.1], bevel: 0.028 })]);
  b.addTail(torso, [0, 0, -0.19], [block({ size: [0.14, 0.14, 0.17], color: MANE, at: [0, 0, -0.06], bevel: 0.055 })]);
  return b.finish({ torso, head, eyes: look, arms, legs }, 0.3);
}
