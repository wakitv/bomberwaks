import { IcosahedronGeometry } from 'three';
import { block, solid } from '../kit';
import { both, eyes, CREAM, GOLD, type Builder, type CharacterRig } from './rig';

const FUR = 0x4d5068;
const FUR_LIGHT = 0x6a6e8a;
const SKIN = 0xa58d88;
const SKIN_DARK = 0x86706e;

/** The champion: long arms, a knitted cap, and a gold belt from the last fight. */
export function gorilla(b: Builder): CharacterRig {
  const { main, deep, bright } = b.team;
  const legs = b.legs(0.125, () => [
    block({ size: [0.19, 0.18, 0.2], color: deep, at: [0, -0.06, 0], bevel: 0.04 }),
    block({ size: [0.17, 0.09, 0.18], color: FUR, at: [0, -0.15, 0], bevel: 0.035 }),
    block({ size: [0.2, 0.09, 0.27], color: SKIN, at: [0, -0.222, 0.035], bevel: 0.038 }),
  ]);
  const torso = b.torso([
    block({ size: [0.54, 0.27, 0.36], color: FUR, at: [0, 0.225, 0], bevel: 0.09 }),
    block({ size: [0.46, 0.2, 0.33], color: main, at: [0, 0.1, 0], bevel: 0.05, shade: 0.15 }),
    // The straps of the singlet, and the chest between them.
    ...both((side) => [block({ size: [0.09, 0.26, 0.385], color: main, at: [side * 0.13, 0.25, 0], bevel: 0.03 })]),
    block({ size: [0.17, 0.12, 0.03], color: SKIN, at: [0, 0.27, 0.172], bevel: 0.014 }),
    block({ size: [0.5, 0.09, 0.37], color: 0x2a2234, at: [0, 0.03, 0], bevel: 0.03 }),
    block({ size: [0.2, 0.14, 0.04], color: GOLD, at: [0, 0.035, 0.19], bevel: 0.03 }),
    block({ size: [0.09, 0.07, 0.03], color: 0xffe9a8, at: [0, 0.035, 0.212], bevel: 0.022 }),
    ...both((side) => [block({ size: [0.07, 0.08, 0.03], color: GOLD, at: [side * 0.165, 0.032, 0.183], bevel: 0.02 })]),
  ]);
  const arms = b.arms(torso, [0.31, 0.3, 0], (side) => [
    block({ size: [0.21, 0.2, 0.23], color: FUR, at: [side * 0.02, -0.04, 0], bevel: 0.075 }),
    block({ size: [0.185, 0.2, 0.2], color: FUR_LIGHT, at: [side * 0.035, -0.18, 0.01], bevel: 0.055 }),
    block({ size: [0.2, 0.075, 0.215], color: main, at: [side * 0.035, -0.255, 0.01], bevel: 0.025 }),
    block({ size: [0.205, 0.02, 0.22], color: CREAM, at: [side * 0.035, -0.255, 0.01], bevel: 0.007 }),
    block({ size: [0.2, 0.14, 0.2], color: SKIN_DARK, at: [side * 0.035, -0.35, 0.015], bevel: 0.055 }),
  ]);
  const head = b.part(torso, [0, 0.34, 0.03], [
    block({ size: [0.52, 0.42, 0.46], color: FUR, at: [0, 0.225, -0.01], bevel: 0.1 }),
    block({ size: [0.4, 0.2, 0.06], color: SKIN, at: [0, 0.255, 0.215], bevel: 0.028 }),
    // A heavy brow over deep eyes.
    block({ size: [0.44, 0.075, 0.1], color: SKIN_DARK, at: [0, 0.335, 0.225], bevel: 0.034 }),
    block({ size: [0.36, 0.17, 0.15], color: SKIN, at: [0, 0.11, 0.245], bevel: 0.06 }),
    block({ size: [0.17, 0.075, 0.06], color: SKIN_DARK, at: [0, 0.195, 0.295], bevel: 0.028 }),
    block({ size: [0.2, 0.022, 0.02], color: 0x3a2b30, at: [0, 0.085, 0.318], bevel: 0.007 }),
    ...both((side) => [
      block({ size: [0.045, 0.035, 0.02], color: 0x33262c, at: [side * 0.045, 0.19, 0.32], bevel: 0.012 }),
      block({ size: [0.07, 0.12, 0.1], color: SKIN, at: [side * 0.275, 0.23, 0.01], bevel: 0.032 }),
      block({ size: [0.022, 0.028, 0.02], color: 0x3a2b30, at: [side * 0.105, 0.096, 0.315], bevel: 0.007 }),
    ]),
    // Knitted cap.
    block({ size: [0.52, 0.22, 0.45], color: main, at: [0, 0.445, -0.02], bevel: 0.1 }),
    block({ size: [0.57, 0.09, 0.5], color: deep, at: [0, 0.385, -0.02], bevel: 0.032 }),
    ...both((side) => [0.07, 0.2].map((x) => block({ size: [0.03, 0.095, 0.508], color: main, at: [side * x, 0.385, -0.02], bevel: 0.01 }))),
    solid(new IcosahedronGeometry(0.095, 2), bright, { at: [0, 0.585, -0.02] }),
  ]);
  const look = b.part(head, [0, 0.262, 0.236], eyes(0.115, 0.08, 0.085));
  return b.finish({ torso, head, eyes: look, arms, legs });
}
