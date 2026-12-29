import { WET, METAL } from '../pelt';
import { arm, collar, egg, garment, lapels, leg, limb, lines, mirrored, sleeve, trousers, trunk, type ArmLook, type LegLook, type TrunkLook } from './anatomy';
import { eyeballs, CREAM, GOLD, type Builder, type CharacterRig } from './rig';

const FUR = 0xa9672c;
const EAR = 0x4f2a14;
const SADDLE = 0x2c1d18;
const WHITE = 0xf4ebdc;

/** The best friend: a college jacket, a scarf, and ears that fly when running. */
export function dog(b: Builder): CharacterRig {
  const { main, deep, bright } = b.team;
  const limbs: LegLook & ArmLook = { color: FUR, foot: WHITE, hand: WHITE, claws: 0x2b2420 };
  const body: TrunkLook = { color: FUR, belly: WHITE };
  const legs = b.legs(0.1, () => [...leg(limbs), trousers(limbs, 0x2f3a52, -0.12)]);
  const torso = b.torso(() => [
    trunk(body),
    garment(body, main, { to: 0.32, open: 0.09 }),
    lapels(CREAM, 0.09, 0.014),
    garment(body, CREAM, { from: -0.055, to: -0.02, loose: 0.024 }),
    collar(deep, 0.325, 0.142, 0.032, 1.3),
    { hair: -2, detail: 0.016, lumps: [{ far: egg([0, 0.27, 0.15], [0.075, 0.075, 0.022], [-0.35, 0, 0]), color: deep }, { far: limb([0, 0.27, 0.16], [0, 0.18, 0.18], 0.04, 0.006), color: deep }] },
    { hair: METAL, detail: 0.012, lumps: [{ far: egg([0, 0.31, 0.165], [0.022, 0.024, 0.01]), color: GOLD }] },
  ]);
  const arms = b.arms(torso, [0.225, 0.27, 0], (side) => [arm(side, limbs), sleeve(side, limbs, CREAM, -0.175), sleeve(side, limbs, bright, -0.195, -0.165, 0.022)]);
  const head = b.part(torso, [0, 0.36, 0], () => [
    {
      hair: 0.8,
      detail: 0.021,
      ragged: 0.012,
      lumps: [
        { far: egg([0, 0.25, -0.02], [0.2, 0.185, 0.2]), color: FUR },
        { far: mirrored(egg([0.1, 0.17, 0.05], [0.09, 0.085, 0.1])), color: FUR },
        // A long muzzle that hangs down a little at the sides.
        { far: limb([0, 0.21, 0.14], [0, 0.155, 0.3], 0.085, 0.056), color: WHITE, hair: 0.4 },
        { far: mirrored(egg([0.045, 0.13, 0.27], [0.052, 0.056, 0.072])), color: WHITE, hair: 0.45, melt: 0.025 },
        { far: egg([0, 0.082, 0.235], [0.052, 0.03, 0.08]), color: WHITE, hair: 0.4, melt: 0.02 },
        { far: mirrored(egg([0.085, 0.325, 0.135], [0.055, 0.03, 0.045])), color: FUR, hair: 0.5 },
        { far: mirrored(egg([0.098, 0.26, 0.21], [0.04, 0.034, 0.05])), color: SADDLE, isHollow: true },
      ],
      marks: [
        { far: egg([0, 0.4, -0.12], [0.15, 0.12, 0.2]), color: SADDLE, soft: 0.04 },
        { far: limb([0, 0.42, 0.13], [0, 0.24, 0.2], 0.024, 0.045), color: WHITE, soft: 0.016 },
        { far: mirrored(egg([0.085, 0.335, 0.17], [0.022, 0.012, 0.03])), color: 0xd9a368, soft: 0.02 },
        { far: mirrored(egg([0.097, 0.26, 0.19], [0.048, 0.042, 0.05])), color: SADDLE, hair: 0.15 },
        { far: egg([0, 0.1, 0.33], [0.1, 0.03, 0.06]), color: WHITE, hair: 0.12, soft: 0.02 },
      ],
    },
    { hair: WET, detail: 0.012, lumps: [{ far: egg([0, 0.185, 0.35], [0.043, 0.032, 0.027]), color: 0x14100f }, { far: mirrored(egg([0.02, 0.18, 0.377], [0.01, 0.008, 0.01])), color: 0x000000, isHollow: true, melt: 0.005 }] },
    lines(0x2a1512, 0.0055, [[0, 0.155, 0.362], [0, 0.115, 0.342]], [[0, 0.115, 0.342], [0.05, 0.078, 0.31], [0.085, 0.09, 0.25]], [[0, 0.115, 0.342], [-0.05, 0.078, 0.31], [-0.085, 0.09, 0.25]]),
    { hair: WET, detail: 0.013, lumps: [{ far: egg([0.012, 0.06, 0.312], [0.027, 0.045, 0.011], [-0.35, 0, 0]), color: 0xd46a72 }] },
  ]);
  const look = b.part(head, [0, 0.26, 0.143], () => eyeballs([0.095, 0, 0], { size: 0.043, iris: 0x5a3214, pupil: 0.5, wide: 0.9, sleepy: 0.05, lid: 0x3a2214 }));
  b.addFlutterPair(head, [0.165, 0.375, -0.02], (side) => [
    { hair: 1.3, detail: 0.022, lumps: [{ far: limb([-side * 0.02, 0, 0], [side * 0.055, -0.05, 0.01], 0.04, 0.05), color: EAR }, { far: egg([side * 0.07, -0.15, 0.015], [0.034, 0.12, 0.075]), color: EAR }] },
  ], { axis: 'z', rest: 0.06, amount: 0.22, lift: 0.55, droop: 0.12 });

  b.addTail(torso, [0, 0.05, -0.13], () => [{ hair: 1.2, detail: 0.022, lumps: [{ far: limb([0, 0, 0.02], [0, 0, -0.13], 0.04, 0.038), color: FUR }] }]);
  b.addTail(torso, [0, 0, -0.13], () => [{ hair: 1.6, detail: 0.022, lumps: [{ far: limb([0, 0, 0], [0, 0, -0.13], 0.038, 0.04), color: SADDLE }] }]);
  b.addTail(torso, [0, 0, -0.13], () => [{ hair: 1.8, detail: 0.022, lumps: [{ far: limb([0, 0, 0], [0, 0, -0.09], 0.038, 0.018), color: WHITE }] }]);
  return b.finish({ torso, head, eyes: look, arms, legs }, 0.75);
}
