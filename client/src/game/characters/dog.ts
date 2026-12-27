import { block } from '../kit';
import { both, eyes, CREAM, GOLD, type Builder, type CharacterRig } from './rig';

const FUR = 0xc9863f;
const EAR = 0x6e3b1c;
const WHITE = 0xfff3e0;

/** The best friend: a cap, a college jacket, and ears that fly when running. */
export function dog(b: Builder): CharacterRig {
  const { main, deep, bright } = b.team;
  const legs = b.legs(0.115, () => [
    block({ size: [0.16, 0.18, 0.17], color: 0x3a4468, at: [0, -0.07, 0], bevel: 0.03 }),
    block({ size: [0.18, 0.12, 0.25], color: 0xffffff, at: [0, -0.2, 0.025], bevel: 0.035 }),
    block({ size: [0.186, 0.05, 0.1], color: main, at: [0, -0.19, 0.02], bevel: 0.015 }),
    block({ size: [0.186, 0.03, 0.256], color: 0xd9d4e2, at: [0, -0.255, 0.025], bevel: 0.01 }),
  ]);
  const torso = b.torso([
    block({ size: [0.42, 0.34, 0.31], color: main, at: [0, 0.18, 0], bevel: 0.05, shade: 0.15 }),
    block({ size: [0.14, 0.24, 0.02], color: WHITE, at: [0, 0.25, 0.151], bevel: 0.008 }),
    ...both((side) => [
      block({ size: [0.03, 0.26, 0.03], color: CREAM, at: [side * 0.075, 0.22, 0.155], bevel: 0.01 }),
      block({ size: [0.09, 0.028, 0.02], color: deep, at: [side * 0.145, 0.1, 0.156], rotate: [0, 0, side * 0.5], bevel: 0.008 }),
    ]),
    block({ size: [0.44, 0.07, 0.33], color: deep, at: [0, 0.02, 0], bevel: 0.025 }),
    block({ size: [0.445, 0.018, 0.335], color: CREAM, at: [0, 0.02, 0], bevel: 0.006 }),
    block({ size: [0.4, 0.07, 0.33], color: deep, at: [0, 0.345, 0], bevel: 0.028 }),
    // A bone on the back.
    block({ size: [0.16, 0.05, 0.02], color: CREAM, at: [0, 0.2, -0.157], bevel: 0.008 }),
    ...both((side) => [0.03, -0.03].map((y) => block({ size: [0.06, 0.06, 0.02], color: CREAM, at: [side * 0.09, 0.2 + y, -0.157], bevel: 0.009 }))),
  ]);
  const arms = b.arms(torso, [0.25, 0.29, 0], (side) => [
    block({ size: [0.145, 0.2, 0.165], color: CREAM, at: [side * 0.01, -0.075, 0], bevel: 0.035 }),
    block({ size: [0.153, 0.03, 0.173], color: main, at: [side * 0.01, -0.08, 0], bevel: 0.01 }),
    block({ size: [0.155, 0.05, 0.175], color: deep, at: [side * 0.01, -0.18, 0], bevel: 0.018 }),
    block({ size: [0.135, 0.11, 0.15], color: WHITE, at: [side * 0.01, -0.245, 0], bevel: 0.045 }),
  ]);
  const head = b.part(torso, [0, 0.36, 0], [
    block({ size: [0.58, 0.42, 0.48], color: FUR, at: [0, 0.23, 0], bevel: 0.095 }),
    // A white blaze runs into the muzzle.
    block({ size: [0.13, 0.26, 0.03], color: WHITE, at: [0, 0.27, 0.232], bevel: 0.012 }),
    block({ size: [0.32, 0.17, 0.2], color: WHITE, at: [0, 0.125, 0.28], bevel: 0.06 }),
    block({ size: [0.44, 0.08, 0.42], color: WHITE, at: [0, 0.045, 0.02], bevel: 0.035 }),
    block({ size: [0.13, 0.085, 0.06], color: 0x241a26, at: [0, 0.2, 0.375], bevel: 0.026 }),
    block({ size: [0.04, 0.02, 0.015], color: 0xffffff, at: [0.025, 0.225, 0.403], bevel: 0.005 }),
    block({ size: [0.17, 0.022, 0.02], color: 0x4a2c22, at: [0, 0.112, 0.379], bevel: 0.006 }),
    block({ size: [0.095, 0.11, 0.04], color: 0xff7f92, at: [0.025, 0.065, 0.375], rotate: [-0.15, 0, 0], bevel: 0.018 }),
    // Cap.
    block({ size: [0.59, 0.17, 0.5], color: main, at: [0, 0.425, -0.01], bevel: 0.075 }),
    block({ size: [0.605, 0.045, 0.515], color: deep, at: [0, 0.36, -0.01], bevel: 0.018 }),
    block({ size: [0.42, 0.045, 0.24], color: deep, at: [0, 0.362, 0.32], rotate: [0.16, 0, 0], bevel: 0.02 }),
    block({ size: [0.15, 0.09, 0.03], color: CREAM, at: [0, 0.435, 0.235], bevel: 0.03 }),
    block({ size: [0.06, 0.045, 0.02], color: main, at: [0, 0.435, 0.252], bevel: 0.015 }),
    block({ size: [0.075, 0.04, 0.075], color: bright, at: [0, 0.515, -0.01], bevel: 0.015 }),
    ...both((side) => [block({ size: [0.018, 0.16, 0.42], color: deep, at: [side * 0.13, 0.436, -0.01], bevel: 0.006 })]),
  ]);
  const look = b.part(head, [0, 0.255, 0.238], eyes(0.165, 0.105, 0.125));
  b.addFlutterPair(head, [0.285, 0.345, -0.02], (side) => [
    block({ size: [0.09, 0.19, 0.2], color: EAR, at: [side * 0.035, -0.07, 0], rotate: [0, 0, side * 0.12], bevel: 0.035 }),
    block({ size: [0.085, 0.19, 0.22], color: EAR, at: [side * 0.055, -0.21, 0.005], bevel: 0.04 }),
  ], { axis: 'z', rest: 0.12, amount: 0.22, lift: 0.55, droop: 0.12 });

  b.addTail(torso, [0, 0.05, -0.16], [block({ size: [0.11, 0.11, 0.17], color: FUR, at: [0, 0, -0.065], bevel: 0.035 })]);
  b.addTail(torso, [0, 0, -0.13], [block({ size: [0.13, 0.13, 0.17], color: FUR, at: [0, 0, -0.06], bevel: 0.045 })]);
  b.addTail(torso, [0, 0, -0.13], [block({ size: [0.11, 0.11, 0.16], color: WHITE, at: [0, 0, -0.055], bevel: 0.045 })]);
  // The collar tag is gold, like the cup it wants to win.
  b.part(torso, [0, 0.3, 0.185], [block({ size: [0.075, 0.085, 0.025], color: GOLD, bevel: 0.03 })]);
  return b.finish({ torso, head, eyes: look, arms, legs }, 0.75);
}
