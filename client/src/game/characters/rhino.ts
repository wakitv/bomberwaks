import { ConeGeometry, CylinderGeometry } from 'three';
import { block, solid } from '../kit';
import { both, eyes, CREAM, GOLD, LEATHER, type Builder, type CharacterRig } from './rig';

const HIDE = 0x98a1b8;
const FOLD = 0x747d98;
const PALE = 0xbfc6d6;
const HORN = 0xfff0cf;

/** The heavyweight: a horn to be careful with, and armour with gold studs. */
export function rhino(b: Builder): CharacterRig {
  const { main, deep } = b.team;
  const legs = b.legs(0.13, () => [
    block({ size: [0.2, 0.2, 0.21], color: HIDE, at: [0, -0.07, 0], bevel: 0.045 }),
    block({ size: [0.21, 0.04, 0.22], color: main, at: [0, -0.1, 0], bevel: 0.015 }),
    block({ size: [0.22, 0.1, 0.26], color: FOLD, at: [0, -0.215, 0.02], bevel: 0.04 }),
    ...[-0.065, 0, 0.065].map((x) => block({ size: [0.05, 0.05, 0.04], color: HORN, at: [x, -0.235, 0.145], bevel: 0.016 })),
  ]);
  const torso = b.torso([
    block({ size: [0.48, 0.37, 0.37], color: HIDE, at: [0, 0.17, 0], bevel: 0.08, shade: 0.2 }),
    block({ size: [0.34, 0.25, 0.04], color: main, at: [0, 0.21, 0.175], bevel: 0.03 }),
    block({ size: [0.36, 0.27, 0.05], color: main, at: [0, 0.21, -0.18], bevel: 0.03 }),
    block({ size: [0.06, 0.25, 0.02], color: deep, at: [0, 0.21, 0.2], bevel: 0.008 }),
    ...both((side) => [
      block({ size: [0.045, 0.045, 0.03], color: GOLD, at: [side * 0.12, 0.29, 0.2], bevel: 0.015 }),
      block({ size: [0.045, 0.045, 0.03], color: GOLD, at: [side * 0.12, 0.14, 0.2], bevel: 0.015 }),
      block({ size: [0.09, 0.05, 0.4], color: LEATHER, at: [side * 0.16, 0.345, 0], bevel: 0.018 }),
    ]),
    block({ size: [0.52, 0.09, 0.41], color: LEATHER, at: [0, 0.03, 0], bevel: 0.03 }),
    block({ size: [0.14, 0.11, 0.04], color: GOLD, at: [0, 0.03, 0.205], bevel: 0.025 }),
  ]);
  const arms = b.arms(torso, [0.29, 0.28, 0], (side) => [
    // Shoulder plates with studs.
    block({ size: [0.21, 0.12, 0.26], color: main, at: [side * 0.03, 0.03, 0], rotate: [0, 0, side * -0.25], bevel: 0.05 }),
    block({ size: [0.215, 0.035, 0.27], color: GOLD, at: [side * 0.045, -0.03, 0], rotate: [0, 0, side * -0.25], bevel: 0.012 }),
    solid(new ConeGeometry(0.035, 0.08, 6), HORN, { at: [side * 0.06, 0.1, 0], rotate: [0, 0, side * -0.3] }),
    block({ size: [0.165, 0.2, 0.185], color: HIDE, at: [side * 0.02, -0.11, 0], bevel: 0.045 }),
    block({ size: [0.18, 0.06, 0.2], color: LEATHER, at: [side * 0.02, -0.17, 0], bevel: 0.02 }),
    block({ size: [0.175, 0.12, 0.18], color: FOLD, at: [side * 0.02, -0.25, 0], bevel: 0.05 }),
  ]);
  const head = b.part(torso, [0, 0.35, 0], [
    block({ size: [0.54, 0.4, 0.46], color: HIDE, at: [0, 0.24, -0.02], bevel: 0.095 }),
    block({ size: [0.44, 0.26, 0.32], color: HIDE, at: [0, 0.16, 0.26], bevel: 0.085 }),
    block({ size: [0.36, 0.09, 0.26], color: PALE, at: [0, 0.055, 0.26], bevel: 0.04 }),
    block({ size: [0.2, 0.024, 0.02], color: 0x4d546c, at: [0, 0.1, 0.415], bevel: 0.007 }),
    ...both((side) => [
      block({ size: [0.05, 0.045, 0.03], color: 0x4d546c, at: [side * 0.13, 0.2, 0.412], bevel: 0.014 }),
      block({ size: [0.05, 0.1, 0.3], color: FOLD, at: [side * 0.26, 0.12, -0.04], bevel: 0.022 }),
    ]),
    // The big horn and the small one.
    solid(new CylinderGeometry(0.115, 0.125, 0.05, 10), FOLD, { at: [0, 0.285, 0.31], rotate: [0.35, 0, 0] }),
    solid(new ConeGeometry(0.1, 0.36, 10), HORN, { at: [0, 0.45, 0.375], rotate: [0.35, 0, 0], shade: 0.18 }),
    solid(new ConeGeometry(0.065, 0.15, 8), HORN, { at: [0, 0.38, 0.17], rotate: [0.1, 0, 0], shade: 0.18 }),
    // Helmet.
    block({ size: [0.4, 0.06, 0.34], color: main, at: [0, 0.44, -0.07], bevel: 0.025 }),
    block({ size: [0.42, 0.035, 0.36], color: GOLD, at: [0, 0.418, -0.07], bevel: 0.012 }),
    block({ size: [0.3, 0.26, 0.05], color: main, at: [0, 0.31, -0.24], bevel: 0.022 }),
    ...[-0.17, -0.07, 0.03].map((z) => block({ size: [0.05, 0.05, 0.05], color: GOLD, at: [0, 0.475, z], bevel: 0.018 })),
  ]);
  const look = b.part(head, [0, 0.3, 0.2], eyes(0.2, 0.09, 0.11));
  b.addFlutterPair(head, [0.225, 0.43, -0.1], (side) => [
    block({ size: [0.11, 0.17, 0.07], color: HIDE, at: [side * 0.02, 0.07, 0], rotate: [0, 0, side * -0.25], bevel: 0.035 }),
    block({ size: [0.055, 0.1, 0.03], color: 0xe7a8a4, at: [side * 0.018, 0.065, 0.03], rotate: [0, 0, side * -0.25], bevel: 0.014 }),
  ], { axis: 'z', rest: -0.15, amount: 0.16, droop: 0.5 });
  b.addTail(torso, [0, 0.05, -0.19], [block({ size: [0.06, 0.06, 0.13], color: HIDE, at: [0, 0, -0.05], bevel: 0.022 })]);
  b.addTail(torso, [0, 0, -0.11], [
    block({ size: [0.05, 0.05, 0.1], color: HIDE, at: [0, 0, -0.04], bevel: 0.02 }),
    block({ size: [0.09, 0.09, 0.09], color: CREAM, at: [0, 0, -0.1], bevel: 0.035 }),
  ]);
  return b.finish({ torso, head, eyes: look, arms, legs }, 0.3);
}
