import { WET, METAL } from '../pelt';
import { arm, collar, egg, garment, leg, limb, lines, mirrored, sleeve, stroke, strokes, trunk, type ArmLook, type LegLook, type TrunkLook } from './anatomy';
import { eyeballs, whiskers, CREAM, GOLD, type Builder, type CharacterRig } from './rig';

const FUR = 0xf3ebdf;
const ORANGE = 0xc9772c;
const STRIPE = 0x8f4a16;
const DARK = 0x2a2422;
const PINK = 0xd99a95;

/** The hero: a calico cat with a cape, and a bell that gives it away. */
export function cat(b: Builder): CharacterRig {
  const { main, deep } = b.team;
  const slim = { thick: 0.88, foot: FUR, claws: 0xcbb8a8 };
  const body: TrunkLook = { color: FUR, chest: 0.9, hips: 0.92, neck: 0.92 };
  const legs = b.legs(0.092, (side): ReturnType<typeof leg> => {
    const look: LegLook = { ...slim, color: side > 0 ? FUR : ORANGE };
    return [...leg(look)];
  });
  const torso = b.torso(() => [
    trunk({ ...body, marks: [{ far: egg([-0.14, 0.02, 0.02], [0.13, 0.12, 0.2]), color: ORANGE, soft: 0.02 }, { far: egg([0.12, 0.2, -0.14], [0.14, 0.14, 0.12]), color: DARK, soft: 0.02 }] }),
    garment(body, main, { from: 0.0, to: 0.33 }),
    garment(body, deep, { from: 0.0, to: 0.025, loose: 0.024 }),
    collar(deep, 0.335, 0.138, 0.024, 1.2),
    { hair: METAL, detail: 0.013, lumps: [{ far: egg([0, 0.29, 0.172], [0.034, 0.034, 0.034]), color: GOLD }, { far: limb([-0.03, 0.278, 0.2], [0.03, 0.278, 0.2], 0.006), color: 0x3a2508, isHollow: true, melt: 0.004 }] },
  ]);
  const arms = b.arms(torso, [0.205, 0.27, 0], (side) => {
    const look: ArmLook = { ...slim, color: side > 0 ? DARK : FUR, hand: FUR };
    return [arm(side, look), sleeve(side, look, main, -0.075)];
  });
  const head = b.part(torso, [0, 0.36, 0], () => [
    {
      hair: 1,
      detail: 0.02,
      ragged: 0.02,
      lumps: [
        { far: egg([0, 0.235, -0.01], [0.215, 0.185, 0.2]), color: FUR },
        { far: mirrored(egg([0.125, 0.155, 0.055], [0.1, 0.09, 0.105])), color: FUR, hair: 1.6 },
        { far: egg([0, 0.1, 0.09], [0.12, 0.07, 0.12]), color: FUR },
        { far: limb([0, 0.25, 0.165], [0, 0.185, 0.225], 0.048, 0.034), color: FUR, hair: 0.4 },
        { far: mirrored(egg([0.034, 0.143, 0.215], [0.048, 0.038, 0.048])), color: FUR, hair: 0.5, melt: 0.022 },
        { far: egg([0, 0.097, 0.2], [0.036, 0.026, 0.04]), color: FUR, hair: 0.6, melt: 0.025 },
        { far: mirrored(egg([0.106, 0.235, 0.215], [0.048, 0.04, 0.045], [0, 0, 0.35])), color: DARK, isHollow: true },
        // Pointed ears.
        { far: mirrored(limb([0.125, 0.385, -0.01], [0.17, 0.515, -0.015], 0.062, 0.012)), color: FUR, hair: 0.7, melt: 0.035 },
        { far: mirrored(limb([0.13, 0.4, 0.045], [0.165, 0.485, 0.02], 0.036, 0.008)), color: PINK, isHollow: true },
      ],
      marks: [
        // Patches: orange on one side, dark on the other.
        { far: egg([-0.15, 0.37, 0.05], [0.13, 0.17, 0.2]), color: ORANGE, soft: 0.016 },
        { far: egg([0.17, 0.36, -0.02], [0.13, 0.16, 0.2]), color: DARK, soft: 0.016 },
        { far: egg([-0.05, 0.25, -0.2], [0.13, 0.1, 0.1]), color: ORANGE, soft: 0.016 },
        stroke([-0.05, 0.4, 0.15], [-0.07, 0.43, 0.02], 0.01, STRIPE),
        stroke([-0.09, 0.38, 0.15], [-0.13, 0.42, 0.04], 0.01, STRIPE),
        stroke([-0.21, 0.27, 0.05], [-0.17, 0.24, 0.13], 0.01, STRIPE),
        strokes([0.12, 0.235, 0.18], [0.17, 0.265, 0.11], 0.008, DARK),
        { far: mirrored(egg([0.104, 0.235, 0.2], [0.056, 0.044, 0.05], [0, 0, 0.35])), color: DARK, hair: 0.15 },
        { far: egg([0, 0.125, 0.25], [0.08, 0.026, 0.05]), color: FUR, hair: 0.12, soft: 0.02 },
      ],
    },
    { hair: WET, detail: 0.009, lumps: [{ far: egg([0, 0.178, 0.25], [0.022, 0.013, 0.013]), color: PINK }, { far: egg([0, 0.168, 0.253], [0.01, 0.011, 0.01]), color: PINK, melt: 0.008 }] },
    lines(0x4a2a26, 0.0045, [[0, 0.16, 0.258], [0, 0.138, 0.258]], [[0, 0.138, 0.258], [0.032, 0.118, 0.254], [0.062, 0.124, 0.234]], [[0, 0.138, 0.258], [-0.032, 0.118, 0.254], [-0.062, 0.124, 0.234]]),
    ...whiskers([0.06, 0.14, 0.235], 0xffffff, 0.18),
  ]);
  const look = b.part(head, [0, 0.235, 0.146], () => eyeballs([0.1, 0, 0], { size: 0.045, iris: 0x7fb23a, pupil: 0.5, wide: 0.96, isSlit: true, sleepy: 0, lid: 0xa89484 }));
  b.addFlutter(torso, [0, 0.335, -0.14], () => [
    { hair: -2, detail: 0.024, cut: (x, y, z) => Math.max(Math.abs(z + Math.cos(x * 28) * 0.012) - 0.011, y - 0.02, -0.33 - y, Math.abs(x) - 0.13 + y * 0.2), lumps: [{ far: egg([0, -0.16, 0], [0.36, 0.32, 0.12]), color: main }], marks: [{ far: (_x, y) => y + 0.3, color: CREAM }] },
  ], { side: 1, axis: 'x', rest: 0.2, amount: 0.12, lift: 0.75 });

  b.addTail(torso, [0, 0.0, -0.13], () => [{ hair: 1.2, detail: 0.022, lumps: [{ far: limb([0, 0, 0.02], [0, 0, -0.17], 0.036, 0.034), color: FUR }] }]);
  b.addTail(torso, [0, 0, -0.17], () => [{ hair: 1.2, detail: 0.022, lumps: [{ far: limb([0, 0, 0], [0, 0, -0.17], 0.034), color: ORANGE }] }]);
  b.addTail(torso, [0, 0, -0.17], () => [{ hair: 1.2, detail: 0.022, lumps: [{ far: limb([0, 0, 0], [0, 0, -0.13], 0.034, 0.026), color: DARK }] }]);
  return b.finish({ torso, head, eyes: look, arms, legs }, 0.45);
}
