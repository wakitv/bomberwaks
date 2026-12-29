import { WET } from '../pelt';
import { arm, bands, belt, egg, garment, lapels, leg, limb, lines, mirrored, sleeve, stroke, strokes, trousers, trunk, type ArmLook, type LegLook, type TrunkLook } from './anatomy';
import { both, eyeballs, whiskers, CREAM, INK, type Builder, type CharacterRig } from './rig';

const FUR = 0xd9731a;
const DEEP = 0xb9540f;
const STRIPE = 0x1c1210;
const WHITE = 0xf4ead8;

/** The martial artist: a jacket with a black belt, and a headband that flies behind. */
export function tiger(b: Builder): CharacterRig {
  const { main, deep } = b.team;
  const limbs: LegLook & ArmLook = { color: FUR, foot: WHITE, claws: 0x2b2420, marks: [bands(STRIPE, 'y', 0.062, 0.3, (_x, _y, z) => z - 0.03)] };
  const body: TrunkLook = { color: FUR, belly: WHITE };
  const legs = b.legs(0.1, () => [...leg(limbs), trousers(limbs, main)]);
  const torso = b.torso(() => [
    trunk(body),
    garment(body, main, { to: 0.34, open: 0.12 }),
    lapels(CREAM),
    belt(body, INK, 0.065, 0.055),
    { detail: 0.014, hair: -2, lumps: [{ far: egg([0, 0.065, 0.19], [0.035, 0.03, 0.02]), color: INK }, ...both((side) => [{ far: limb([side * 0.01, 0.06, 0.195], [side * 0.05, -0.06, 0.2], 0.015), color: INK, melt: 0.02 }])] },
  ]);
  const arms = b.arms(torso, [0.225, 0.27, 0], (side) => [arm(side, limbs), sleeve(side, limbs, main), sleeve(side, limbs, deep, -0.205, -0.16, 0.024)]);
  const head = b.part(torso, [0, 0.36, 0], () => [
    {
      hair: 1,
      detail: 0.021,
      ragged: 0.012,
      lumps: [
        { far: egg([0, 0.25, -0.015], [0.228, 0.205, 0.215]), color: FUR },
        { far: mirrored(egg([0.15, 0.165, 0.045], [0.11, 0.115, 0.115])), color: FUR, hair: 1.9 },
        { far: mirrored(egg([0.17, 0.09, 0.03], [0.07, 0.08, 0.08])), color: WHITE, hair: 2.2 },
        { far: egg([0, 0.09, 0.09], [0.14, 0.075, 0.14]), color: WHITE },
        { far: limb([0, 0.28, 0.165], [0, 0.205, 0.262], 0.062, 0.046), color: FUR, hair: 0.45 },
        { far: mirrored(egg([0.047, 0.148, 0.245], [0.066, 0.054, 0.07])), color: WHITE, hair: 0.5, melt: 0.025 },
        { far: egg([0, 0.082, 0.225], [0.05, 0.036, 0.055]), color: WHITE, hair: 0.8, melt: 0.03 },
        { far: mirrored(egg([0.1, 0.322, 0.16], [0.066, 0.034, 0.05])), color: FUR, hair: 0.7 },
        { far: mirrored(egg([0.106, 0.254, 0.225], [0.043, 0.033, 0.05], [0, 0, 0.25])), color: STRIPE, isHollow: true },
        { far: mirrored(egg([0.165, 0.452, -0.015], [0.074, 0.08, 0.034], [0, 0, -0.3])), color: FUR, hair: 0.8, melt: 0.035 },
        { far: mirrored(egg([0.166, 0.456, 0.028], [0.046, 0.052, 0.026], [0, 0, -0.3])), color: 0xd9b8a4, isHollow: true },
      ],
      marks: [
        { far: mirrored(egg([0.105, 0.33, 0.2], [0.05, 0.03, 0.05])), color: WHITE, soft: 0.02 },
        { far: mirrored(egg([0.125, 0.205, 0.2], [0.06, 0.028, 0.06])), color: WHITE, soft: 0.02 },
        { far: mirrored(egg([0.17, 0.475, -0.055], [0.09, 0.075, 0.03])), color: STRIPE },
        { far: mirrored(egg([0.106, 0.252, 0.21], [0.058, 0.044, 0.05], [0, 0, 0.25])), color: STRIPE, hair: 0.15 },
        { far: egg([0, 0.125, 0.3], [0.1, 0.03, 0.05]), color: WHITE, hair: 0.12, soft: 0.02 },
        // The forehead, the cheeks, and the back of the head.
        strokes([0.02, 0.37, 0.2], [0.075, 0.415, 0.13], 0.011, STRIPE),
        strokes([0.018, 0.405, 0.16], [0.09, 0.445, 0.07], 0.012, STRIPE),
        stroke([0, 0.345, 0.215], [0, 0.43, 0.12], 0.01, STRIPE),
        strokes([0, 0.452, 0.04], [0.11, 0.44, 0.0], 0.013, STRIPE),
        strokes([0, 0.455, -0.03], [0.13, 0.42, -0.07], 0.014, STRIPE),
        strokes([0, 0.42, -0.12], [0.15, 0.36, -0.14], 0.016, STRIPE),
        strokes([0, 0.34, -0.2], [0.16, 0.28, -0.17], 0.016, STRIPE),
        strokes([0, 0.24, -0.23], [0.15, 0.18, -0.18], 0.015, STRIPE),
        strokes([0.235, 0.29, 0.06], [0.2, 0.25, 0.14], 0.013, STRIPE),
        strokes([0.255, 0.21, 0.03], [0.205, 0.175, 0.135], 0.014, STRIPE),
        strokes([0.25, 0.13, 0.02], [0.2, 0.105, 0.115], 0.013, STRIPE),
        strokes([0.23, 0.3, -0.06], [0.24, 0.17, -0.07], 0.012, STRIPE),
      ],
    },
    { hair: WET, detail: 0.01, lumps: [{ far: egg([0, 0.2, 0.302], [0.036, 0.02, 0.02]), color: 0xb5645c }, { far: egg([0, 0.186, 0.306], [0.018, 0.018, 0.016]), color: 0xa5544e, melt: 0.01 }, { far: mirrored(egg([0.017, 0.19, 0.322], [0.008, 0.006, 0.01])), color: 0x2a100e, isHollow: true, melt: 0.004 }] },
    lines(0x2a1512, 0.0055, [[0, 0.175, 0.312], [0, 0.138, 0.306]], [[0, 0.138, 0.306], [0.045, 0.108, 0.298], [0.085, 0.112, 0.268]], [[0, 0.138, 0.306], [-0.045, 0.108, 0.298], [-0.085, 0.112, 0.268]]),
    ...whiskers([0.08, 0.145, 0.275]),
    // Headband.
    { hair: -2, detail: 0.015, grow: 0.016, cut: (_x, y, z) => Math.abs(y - 0.39 + z * 0.1) - 0.024, lumps: [{ far: egg([0, 0.25, -0.015], [0.24, 0.217, 0.228]), color: main }] },
    { hair: -2, detail: 0.013, lumps: [{ far: egg([0, 0.385, -0.225], [0.04, 0.036, 0.03]), color: deep }] },
  ]);
  const look = b.part(head, [0, 0.254, 0.166], () => eyeballs([0.1, 0, 0], { size: 0.043, iris: 0xe0a02a, pupil: 0.4, wide: 0.92, sleepy: 0.08, lid: 0x8f4b14 }));
  b.addFlutterPair(head, [0.02, 0.385, -0.24], (side) => [
    { hair: -2, detail: 0.013, lumps: [{ far: limb([0, 0, 0], [side * 0.03, -0.28, 0], 0.03, 0.045), color: main }], cut: (_x, _y, z) => Math.abs(z) - 0.008, marks: [{ far: (_x, y) => Math.abs(y + 0.27) - 0.013, color: CREAM }] },
  ], { axis: 'z', rest: 0.05, amount: 0.16 }).forEach((node) => (node.rotation.x = 0.5));

  const ring = bands(STRIPE, 'z', 0.07, 0.36);
  b.addTail(torso, [0, 0.03, -0.14], () => [{ hair: 1, detail: 0.025, ragged: 0.01, marks: [ring], lumps: [{ far: limb([0, 0, 0.03], [0, 0, -0.17], 0.05, 0.043), color: FUR }] }]);
  b.addTail(torso, [0, 0, -0.17], () => [{ hair: 1, detail: 0.025, ragged: 0.01, marks: [ring], lumps: [{ far: limb([0, 0, 0], [0, 0, -0.17], 0.043, 0.04), color: DEEP }] }]);
  b.addTail(torso, [0, 0, -0.17], () => [{ hair: 1, detail: 0.025, lumps: [{ far: limb([0, 0, 0], [0, 0, -0.1], 0.04, 0.034), color: STRIPE }] }]);
  return b.finish({ torso, head, eyes: look, arms, legs }, 0.5);
}
