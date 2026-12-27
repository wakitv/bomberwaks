import { ConeGeometry } from 'three';
import { block, solid } from '../kit';
import { both, eyes, GOLD, type Builder, type CharacterRig } from './rig';

const SCALE = 0x22b07c;
const SCALE_LIGHT = 0x35c88f;
const DEEP = 0x0c5f4d;
const BELLY = 0xffe6a8;
const HORN = 0xfbe6c0;

/** The firestarter: horns, wings, a thick scarf, and a flame at the end of the tail. */
export function dragon(b: Builder): CharacterRig {
  const { main, deep } = b.team;
  const legs = b.legs(0.115, () => [
    block({ size: [0.16, 0.18, 0.17], color: SCALE, at: [0, -0.07, 0], bevel: 0.035 }),
    block({ size: [0.185, 0.12, 0.24], color: deep, at: [0, -0.2, 0.025], bevel: 0.035 }),
    block({ size: [0.19, 0.05, 0.07], color: GOLD, at: [0, -0.215, 0.12], bevel: 0.02 }),
  ]);
  const torso = b.torso([
    block({ size: [0.4, 0.34, 0.3], color: SCALE, at: [0, 0.17, 0], bevel: 0.05, shade: 0.2 }),
    ...[0.1, 0.18, 0.26].map((y) => block({ size: [0.2, 0.07, 0.03], color: BELLY, at: [0, y, 0.15], bevel: 0.012 })),
    // Vest, open at the front.
    ...both((side) => [
      block({ size: [0.12, 0.28, 0.35], color: main, at: [side * 0.165, 0.18, 0], bevel: 0.03, shade: 0.2 }),
      block({ size: [0.02, 0.28, 0.03], color: GOLD, at: [side * 0.107, 0.18, 0.17], bevel: 0.006 }),
    ]),
    block({ size: [0.4, 0.28, 0.06], color: main, at: [0, 0.18, -0.155], bevel: 0.02, shade: 0.2 }),
    block({ size: [0.455, 0.07, 0.36], color: deep, at: [0, 0.035, 0], bevel: 0.02 }),
    block({ size: [0.1, 0.09, 0.03], color: GOLD, at: [0, 0.035, 0.182], bevel: 0.015 }),
    // Scarf.
    block({ size: [0.48, 0.12, 0.41], color: main, at: [0, 0.345, 0.005], bevel: 0.05 }),
    block({ size: [0.13, 0.13, 0.08], color: deep, at: [0.12, 0.33, 0.2], bevel: 0.03 }),
    block({ size: [0.11, 0.18, 0.04], color: main, at: [0.15, 0.21, 0.21], rotate: [0, 0, 0.18], bevel: 0.018 }),
  ]);
  const arms = b.arms(torso, [0.25, 0.28, 0], (side) => [
    block({ size: [0.14, 0.18, 0.16], color: SCALE, at: [side * 0.01, -0.07, 0], bevel: 0.04 }),
    block({ size: [0.16, 0.06, 0.18], color: main, at: [side * 0.01, -0.165, 0], bevel: 0.02 }),
    block({ size: [0.14, 0.12, 0.155], color: SCALE_LIGHT, at: [side * 0.01, -0.24, 0], bevel: 0.04 }),
  ]);
  const head = b.part(torso, [0, 0.38, 0], [
    block({ size: [0.56, 0.42, 0.48], color: SCALE, at: [0, 0.22, -0.01], bevel: 0.085 }),
    // A long muzzle, with a pale jaw and two fangs.
    block({ size: [0.34, 0.15, 0.3], color: SCALE_LIGHT, at: [0, 0.155, 0.3], rotate: [0.1, 0, 0], bevel: 0.05 }),
    block({ size: [0.3, 0.07, 0.24], color: BELLY, at: [0, 0.055, 0.29], bevel: 0.03 }),
    block({ size: [0.5, 0.1, 0.42], color: BELLY, at: [0, 0.035, 0.01], bevel: 0.04 }),
    ...both((side) => [
      block({ size: [0.075, 0.05, 0.07], color: SCALE, at: [side * 0.09, 0.225, 0.41], bevel: 0.022 }),
      block({ size: [0.03, 0.022, 0.03], color: 0x06382e, at: [side * 0.09, 0.225, 0.438], bevel: 0.006 }),
      block({ size: [0.04, 0.065, 0.03], color: 0xffffff, at: [side * 0.12, 0.07, 0.435], bevel: 0.012 }),
      // Horns swept back over the head, dark at the root and bright at the tip.
      block({ size: [0.13, 0.13, 0.15], color: 0x8a5a2c, at: [side * 0.18, 0.43, -0.08], rotate: [-0.7, 0, side * -0.25], bevel: 0.035 }),
      block({ size: [0.1, 0.19, 0.1], color: HORN, at: [side * 0.21, 0.52, -0.19], rotate: [-0.95, 0, side * -0.3], bevel: 0.03 }),
      block({ size: [0.07, 0.16, 0.07], color: 0xffffff, at: [side * 0.255, 0.585, -0.325], rotate: [-0.7, 0, side * -0.35], bevel: 0.025 }),
      block({ size: [0.17, 0.05, 0.06], color: DEEP, at: [side * 0.155, 0.375, 0.232], rotate: [0, 0, side * 0.32], bevel: 0.015 }),
    ]),
    ...[0.15, 0.03, -0.09, -0.2].map((z, i) =>
      block({ size: [0.07, 0.2 - i * 0.022, 0.11], color: GOLD, at: [0, 0.465 - i * i * 0.014, z], rotate: [-0.45 - i * 0.18, 0, 0], bevel: 0.03 }),
    ),
  ]);
  const look = b.part(head, [0, 0.29, 0.232], eyes(0.16, 0.115, 0.12));

  // A three-spined frill on the cheek, with a gold web between the spines.
  b.addFlutterPair(head, [0.26, 0.2, -0.12], (side) => [
    block({ size: [0.17, 0.2, 0.025], color: GOLD, at: [side * 0.07, 0.02, 0], bevel: 0.01 }),
    ...[0.62, 0.05, -0.5].map((tilt, i) =>
      block({ size: [0.25 - Math.abs(i - 1) * 0.03, 0.05, 0.05], color: DEEP, at: [side * 0.1, 0.02 + (1 - i) * 0.085, 0], rotate: [0, 0, side * tilt], bevel: 0.018 }),
    ),
  ], { axis: 'z', rest: 0.05, amount: 0.12 }).forEach((node, i) => (node.rotation.y = i === 0 ? 0.6 : -0.6));
  b.addFlutterPair(torso, [0.09, 0.27, -0.19], (side) => [
    block({ size: [0.42, 0.065, 0.055], color: DEEP, at: [side * 0.2, 0.13, 0], rotate: [0, 0, side * 0.5], bevel: 0.022 }),
    block({ size: [0.3, 0.26, 0.025], color: main, at: [side * 0.2, 0.02, 0], rotate: [0, 0, side * 0.38], bevel: 0.01 }),
    block({ size: [0.05, 0.32, 0.045], color: DEEP, at: [side * 0.385, 0.1, 0], rotate: [0, 0, side * -0.3], bevel: 0.018 }),
    block({ size: [0.045, 0.28, 0.04], color: DEEP, at: [side * 0.24, 0, 0], rotate: [0, 0, side * -0.12], bevel: 0.015 }),
    block({ size: [0.04, 0.2, 0.035], color: DEEP, at: [side * 0.1, -0.03, 0], rotate: [0, 0, side * 0.05], bevel: 0.015 }),
    block({ size: [0.05, 0.1, 0.05], color: HORN, at: [side * 0.39, 0.29, 0], rotate: [0, 0, side * -0.2], bevel: 0.018 }),
  ], { axis: 'y', rest: 0.42, amount: 0.35, droop: 0.35 });

  b.addTail(torso, [0, 0.05, -0.16], [block({ size: [0.17, 0.16, 0.2], color: SCALE, at: [0, 0, -0.08], bevel: 0.05 })]);
  b.addTail(torso, [0, 0, -0.17], [
    block({ size: [0.13, 0.12, 0.2], color: SCALE, at: [0, 0, -0.08], bevel: 0.04 }),
    block({ size: [0.04, 0.08, 0.08], color: GOLD, at: [0, 0.08, -0.06], bevel: 0.015 }),
  ]);
  b.addTail(torso, [0, 0, -0.17], [
    block({ size: [0.09, 0.09, 0.16], color: DEEP, at: [0, 0, -0.06], bevel: 0.03 }),
    solid(new ConeGeometry(0.095, 0.24, 6), 0xffd23f, { at: [0, 0.08, -0.17], rotate: [-0.5, 0, 0] }),
    solid(new ConeGeometry(0.07, 0.16, 6), 0xff7a1c, { at: [0.045, 0.03, -0.16], rotate: [-0.9, 0, -0.5] }),
  ]);
  return b.finish({ torso, head, eyes: look, arms, legs });
}
