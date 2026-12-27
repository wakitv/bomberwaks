import { block } from '../kit';
import { both, eyes, CREAM, INK, type Builder, type CharacterRig } from './rig';

const FUR = 0xff9429;
const STRIPE = 0x40211a;
const WHITE = 0xfff4e4;

/** The martial artist: a jacket with a black belt, and a headband that flies behind. */
export function tiger(b: Builder): CharacterRig {
  const { main, deep } = b.team;
  const legs = b.legs(0.115, () => [
    block({ size: [0.175, 0.19, 0.19], color: main, at: [0, -0.07, 0], bevel: 0.035, shade: 0.2 }),
    block({ size: [0.17, 0.1, 0.25], color: FUR, at: [0, -0.215, 0.03], bevel: 0.04 }),
    block({ size: [0.15, 0.06, 0.05], color: WHITE, at: [0, -0.232, 0.145], bevel: 0.022 }),
  ]);
  const torso = b.torso([
    block({ size: [0.42, 0.33, 0.31], color: main, at: [0, 0.18, 0], bevel: 0.05, shade: 0.15 }),
    block({ size: [0.475, 0.1, 0.365], color: main, at: [0, -0.005, 0], bevel: 0.03, shade: 0.2 }),
    block({ size: [0.17, 0.18, 0.02], color: WHITE, at: [0, 0.28, 0.15], bevel: 0.008 }),
    ...both((side) => [
      block({ size: [0.065, 0.3, 0.03], color: CREAM, at: [side * 0.068, 0.22, 0.158], rotate: [0, 0, side * -0.42], bevel: 0.012 }),
      block({ size: [0.05, 0.16, 0.025], color: INK, at: [side * 0.05, -0.02, 0.195], rotate: [0, 0, side * 0.35], bevel: 0.01 }),
    ]),
    block({ size: [0.455, 0.08, 0.345], color: INK, at: [0, 0.06, 0], bevel: 0.025 }),
    block({ size: [0.1, 0.095, 0.05], color: INK, at: [0, 0.06, 0.18], bevel: 0.02 }),
  ]);
  const arms = b.arms(torso, [0.25, 0.29, 0], (side) => [
    block({ size: [0.165, 0.16, 0.185], color: main, at: [side * 0.01, -0.05, 0], bevel: 0.035, shade: 0.15 }),
    block({ size: [0.175, 0.035, 0.195], color: CREAM, at: [side * 0.01, -0.125, 0], bevel: 0.012 }),
    block({ size: [0.12, 0.12, 0.135], color: FUR, at: [side * 0.01, -0.175, 0], bevel: 0.03 }),
    block({ size: [0.126, 0.026, 0.141], color: STRIPE, at: [side * 0.01, -0.17, 0], bevel: 0.01 }),
    block({ size: [0.145, 0.11, 0.155], color: FUR, at: [side * 0.01, -0.25, 0], bevel: 0.045 }),
  ]);
  const head = b.part(torso, [0, 0.36, 0], [
    block({ size: [0.62, 0.44, 0.5], color: FUR, at: [0, 0.24, 0], bevel: 0.1 }),
    // White muzzle and cheeks.
    block({ size: [0.3, 0.15, 0.1], color: WHITE, at: [0, 0.115, 0.255], bevel: 0.045 }),
    block({ size: [0.46, 0.09, 0.44], color: WHITE, at: [0, 0.045, 0.02], bevel: 0.04 }),
    block({ size: [0.1, 0.06, 0.04], color: 0xe8606a, at: [0, 0.185, 0.3], bevel: 0.018 }),
    block({ size: [0.024, 0.05, 0.02], color: STRIPE, at: [0, 0.135, 0.303], bevel: 0.006 }),
    block({ size: [0.13, 0.022, 0.02], color: STRIPE, at: [0, 0.107, 0.303], bevel: 0.006 }),
    ...both((side) => [
      block({ size: [0.15, 0.17, 0.1], color: WHITE, at: [side * 0.265, 0.11, 0.1], rotate: [0, 0, side * 0.3], bevel: 0.045 }),
      // Round ears, dark behind.
      block({ size: [0.19, 0.17, 0.08], color: FUR, at: [side * 0.215, 0.49, 0.015], rotate: [0, 0, side * -0.2], bevel: 0.038 }),
      block({ size: [0.19, 0.17, 0.05], color: STRIPE, at: [side * 0.215, 0.492, -0.035], rotate: [0, 0, side * -0.2], bevel: 0.024 }),
      block({ size: [0.1, 0.09, 0.03], color: WHITE, at: [side * 0.21, 0.482, 0.05], rotate: [0, 0, side * -0.2], bevel: 0.014 }),
      block({ size: [0.03, 0.04, 0.2], color: STRIPE, at: [side * 0.302, 0.25, -0.06], rotate: [0.25, 0, 0], bevel: 0.012 }),
      block({ size: [0.03, 0.04, 0.17], color: STRIPE, at: [side * 0.302, 0.16, -0.09], rotate: [0.25, 0, 0], bevel: 0.012 }),
      block({ size: [0.12, 0.035, 0.05], color: STRIPE, at: [side * 0.24, 0.452, -0.13], rotate: [0, side * 0.3, side * -0.12], bevel: 0.012 }),
      ...[0.275, 0.2].map((y) => block({ size: [0.1, 0.032, 0.02], color: STRIPE, at: [side * 0.262, y, 0.202], rotate: [0, side * 0.785, side * -0.2], bevel: 0.009 })),
    ]),
    // Stripes across the top of the head, and down the back.
    ...[0.15, 0.04, -0.07].map((z, i) => block({ size: [0.2 - i * 0.02, 0.03, 0.055], color: STRIPE, at: [0, 0.459, z], bevel: 0.012 })),
    ...[0.4, 0.29, 0.18].map((y, i) => block({ size: [0.36 - i * 0.05, 0.045, 0.03], color: STRIPE, at: [0, y, -0.247], bevel: 0.012 })),
    // Headband.
    block({ size: [0.64, 0.085, 0.52], color: main, at: [0, 0.375, 0], bevel: 0.03 }),
    block({ size: [0.13, 0.05, 0.02], color: CREAM, at: [0, 0.375, 0.262], bevel: 0.015 }),
    block({ size: [0.11, 0.11, 0.06], color: deep, at: [0, 0.375, -0.28], bevel: 0.03 }),
  ]);
  const look = b.part(head, [0, 0.255, 0.244], eyes(0.165, 0.11, 0.13));
  b.addFlutterPair(head, [0.035, 0.37, -0.3], (side) => [
    block({ size: [0.085, 0.3, 0.022], color: main, at: [side * 0.035, -0.14, 0], rotate: [0, 0, side * 0.2], bevel: 0.01 }),
    block({ size: [0.089, 0.035, 0.026], color: CREAM, at: [side * 0.062, -0.255, 0], rotate: [0, 0, side * 0.2], bevel: 0.01 }),
  ], { axis: 'z', rest: 0.05, amount: 0.16 }).forEach((node) => (node.rotation.x = 0.5));

  b.addTail(torso, [0, 0.03, -0.17], [
    block({ size: [0.11, 0.11, 0.2], color: FUR, at: [0, 0, -0.08], bevel: 0.035 }),
    block({ size: [0.118, 0.118, 0.045], color: STRIPE, at: [0, 0, -0.11], bevel: 0.035 }),
  ]);
  b.addTail(torso, [0, 0, -0.17], [
    block({ size: [0.105, 0.105, 0.2], color: FUR, at: [0, 0, -0.08], bevel: 0.035 }),
    block({ size: [0.112, 0.112, 0.045], color: STRIPE, at: [0, 0, -0.08], bevel: 0.035 }),
  ]);
  b.addTail(torso, [0, 0, -0.17], [block({ size: [0.11, 0.11, 0.17], color: STRIPE, at: [0, 0, -0.06], bevel: 0.045 })]);
  return b.finish({ torso, head, eyes: look, arms, legs }, 0.5);
}
