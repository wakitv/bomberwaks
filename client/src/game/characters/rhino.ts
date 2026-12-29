import { CLOTH, METAL } from '../pelt';
import { arm, belt, egg, garment, leg, limb, lines, mirrored, sleeve, trousers, trunk, type ArmLook, type LegLook, type TrunkLook } from './anatomy';
import { eyeballs, GOLD, type Builder, type CharacterRig } from './rig';

const HIDE = 0x7f7a76;
const FOLD = 0x55504e;
const PALE = 0x9d958e;
const HORN = 0xb8a98c;

/** The heavyweight: a horn to be careful with, and a hide like armour. */
export function rhino(b: Builder): CharacterRig {
  const { main, deep } = b.team;
  const bare = { hair: 0, footHair: 0, handHair: 0 };
  const creases = { far: (_x: number, y: number, z: number) => Math.min(Math.abs(y + 0.1 + z * 0.15), Math.abs(y + 0.17 - z * 0.1)) - 0.004, color: FOLD, soft: 0.02 };
  const legLook: LegLook = { ...bare, color: HIDE, thick: 1.28, claws: 0xb9aa94, marks: [creases] };
  const armLook: ArmLook = { ...bare, color: HIDE, thick: 1.24, marks: [creases] };
  const body: TrunkLook = { color: HIDE, belly: PALE, chest: 1.17, hips: 1.18, neck: 1.35, hair: 0 };
  const legs = b.legs(0.12, () => [...leg(legLook), trousers(legLook, 0x3a3f4e, -0.1)]);
  const torso = b.torso(() => [
    trunk(body),
    garment(body, main, { to: 0.3, loose: 0.02 }),
    belt(body, 0x3a2418, 0.05, 0.06, 0.034),
    { hair: METAL, detail: 0.015, lumps: [{ far: egg([0, 0.05, 0.215], [0.055, 0.044, 0.018]), color: GOLD }, ...[0.09, 0.15].map((x) => ({ far: mirrored(egg([x + 0.02, 0.05, 0.2 - x * 0.35], [0.014, 0.014, 0.014])), color: GOLD, melt: 0.002 }))] },
    // A thick fold of hide lies on the shoulders like a collar.
    { hair: 0, detail: 0.024, lumps: [{ far: mirrored(egg([0.11, 0.335, -0.01], [0.12, 0.05, 0.13], [0, 0, -0.25])), color: HIDE }, { far: egg([0, 0.33, 0.08], [0.13, 0.045, 0.09]), color: PALE }] },
  ]);
  const arms = b.arms(torso, [0.262, 0.265, 0], (side) => [
    arm(side, armLook),
    sleeve(side, armLook, deep, -0.05),
    // Shoulder plates with studs.
    { hair: CLOTH, detail: 0.024, cut: (_x, y) => -0.03 - y, lumps: [{ far: egg([side * 0.02, -0.02, 0], [0.128, 0.115, 0.13]), color: main }] },
    { hair: METAL, detail: 0.014, lumps: [[0.075, 0.06, 0.05], [0.075, 0.06, -0.05], [0.11, 0.015, 0]].map(([x, y, z]) => ({ far: egg([side * x!, y!, z!], [0.017, 0.017, 0.017]), color: GOLD, melt: 0.002 })) },
  ]);
  const head = b.part(torso, [0, 0.35, 0], () => [
    {
      hair: 0,
      detail: 0.021,
      lumps: [
        { far: egg([0, 0.27, -0.03], [0.175, 0.17, 0.2]), color: HIDE },
        { far: mirrored(egg([0.11, 0.17, 0.0], [0.09, 0.1, 0.13])), color: HIDE },
        // The head hangs low and ends in a square, soft mouth.
        { far: limb([0, 0.24, 0.1], [0, 0.155, 0.29], 0.115, 0.088), color: HIDE, melt: 0.06 },
        { far: mirrored(egg([0.05, 0.12, 0.31], [0.062, 0.062, 0.062])), color: PALE, melt: 0.04 },
        { far: egg([0, 0.07, 0.24], [0.085, 0.04, 0.1]), color: PALE, melt: 0.025 },
        { far: mirrored(limb([0.06, 0.33, 0.1], [0.14, 0.32, 0.04], 0.03)), color: HIDE, melt: 0.03 },
        { far: mirrored(egg([0.122, 0.272, 0.115], [0.034, 0.028, 0.045], [0, 0.7, 0])), color: FOLD, isHollow: true },
        { far: mirrored(egg([0.075, 0.165, 0.355], [0.017, 0.011, 0.02], [0, 0, 0.5])), color: 0x2a2422, isHollow: true, melt: 0.012 },
      ],
      marks: [
        // Wrinkles around the eyes, across the snout, and in the neck.
        { far: mirrored(egg([0.122, 0.27, 0.1], [0.05, 0.042, 0.05], [0, 0.7, 0])), color: FOLD, soft: 0.02 },
        { far: (_x, y, z) => Math.max(Math.abs((z - y * 0.5) / 0.045 - Math.round((z - y * 0.5) / 0.045)) * 0.045 - 0.003, 0.1 - z, z - 0.26, 0.17 - y), color: FOLD, soft: 0.014 },
        { far: (x, y, z) => Math.max(Math.abs(z + 0.1 + y * 0.1) - 0.005, 0.05 - Math.abs(x)), color: FOLD, soft: 0.02 },
      ],
    },
    // The big horn and the small one.
    {
      hair: 0,
      detail: 0.018,
      lumps: [
        { far: limb([0, 0.215, 0.31], [0, 0.32, 0.38], 0.054, 0.034), color: HORN },
        { far: limb([0, 0.32, 0.38], [0, 0.455, 0.385], 0.034, 0.006), color: HORN, melt: 0.03 },
        { far: limb([0, 0.29, 0.2], [0, 0.385, 0.225], 0.036, 0.006), color: HORN, melt: 0.002 },
      ],
      marks: [{ far: (_x, y) => y - 0.265, color: 0x6b5f4e, soft: 0.06 }],
    },
    lines(0x2c2624, 0.006, [[-0.118, 0.118, 0.25], [-0.105, 0.092, 0.32], [-0.05, 0.082, 0.372], [0, 0.088, 0.366], [0.05, 0.082, 0.372], [0.105, 0.092, 0.32], [0.118, 0.118, 0.25]]),
  ]);
  const look = b.part(head, [0, 0.272, 0.08], () => eyeballs([0.122, 0, 0], { size: 0.032, iris: 0x4a2f1a, pupil: 0.5, wide: 0.92, sleepy: 0.25, lid: 0x5f5956 }, 0.75));
  b.addFlutterPair(head, [0.12, 0.4, -0.1], (side) => [
    { hair: 0, detail: 0.018, lumps: [{ far: limb([0, -0.01, 0], [side * 0.02, 0.05, 0], 0.028, 0.045), color: HIDE }, { far: limb([side * 0.02, 0.05, 0], [side * 0.035, 0.135, 0], 0.045, 0.008), color: HIDE }, { far: limb([side * 0.02, 0.04, 0.035], [side * 0.034, 0.11, 0.018], 0.028, 0.006), color: 0x8a6f68, isHollow: true }] },
  ], { axis: 'z', rest: -0.15, amount: 0.16, droop: 0.5 });
  b.addTail(torso, [0, 0.05, -0.17], () => [{ hair: 0, detail: 0.018, lumps: [{ far: limb([0, 0, 0.02], [0, 0, -0.11], 0.028, 0.02), color: HIDE }] }]);
  b.addTail(torso, [0, 0, -0.11], () => [{ hair: 0, detail: 0.018, lumps: [{ far: limb([0, 0, 0], [0, 0, -0.07], 0.02, 0.018), color: HIDE }, { far: egg([0, 0, -0.1], [0.022, 0.022, 0.045]), color: 0x2a2523, hair: 2.4 }] }]);
  return b.finish({ torso, head, eyes: look, arms, legs }, 0.3);
}
