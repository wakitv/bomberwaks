import { WET, METAL } from '../pelt';
import { arm, collar, egg, garment, leg, limb, lines, mirrored, slab, trunk, type ArmLook, type LegLook, type TrunkLook } from './anatomy';
import { both, eyeballs, type Builder, type CharacterRig } from './rig';

const WHITE = 0xf1ece0;
const BLACK = 0x1c1a1c;
const BAMBOO = 0x6f9a3a;

/** The DJ: big headphones, a vest, and a snack for later on the back. */
export function panda(b: Builder): CharacterRig {
  const { main, deep, bright } = b.team;
  const limbs: LegLook & ArmLook = { color: BLACK, thick: 1.14, claws: 0x6a625c, hair: 1.2 };
  const body: TrunkLook = { color: WHITE, hips: 1.17, chest: 1.06, neck: 1.1, hair: 1.2 };
  const legs = b.legs(0.115, () => leg(limbs));
  const torso = b.torso(() => [
    trunk({ ...body, marks: [{ far: (_x, y) => 0.235 - y, color: BLACK, soft: 0.02 }] }),
    garment(body, main, { from: 0.03, to: 0.31, open: 0.13 }),
    garment(body, deep, { from: 0.03, to: 0.06, open: 0.0, loose: 0.024 }),
    collar(deep, 0.325, 0.15, 0.034, 1.1),
    // Bamboo.
    { hair: 0, detail: 0.017, lumps: [-0.06, 0.02].map((x, i) => ({ far: limb([x, 0.02, -0.215], [x + 0.13, 0.42 + i * 0.05, -0.215], 0.021), color: BAMBOO, melt: 0.004 })), marks: [{ far: (_x, y) => Math.abs(y / 0.1 - Math.round(y / 0.1)) * 0.1 - 0.006, color: 0x41601e }] },
  ]);
  const arms = b.arms(torso, [0.235, 0.265, 0], (side) => [arm(side, limbs)]);
  const head = b.part(torso, [0, 0.35, 0], () => [
    {
      hair: 1.2,
      detail: 0.022,
      ragged: 0.01,
      lumps: [
        { far: egg([0, 0.24, -0.01], [0.24, 0.2, 0.21]), color: WHITE },
        { far: mirrored(egg([0.15, 0.155, 0.04], [0.115, 0.1, 0.12])), color: WHITE, hair: 1.7 },
        { far: egg([0, 0.1, 0.08], [0.15, 0.075, 0.14]), color: WHITE },
        { far: limb([0, 0.235, 0.15], [0, 0.17, 0.225], 0.08, 0.055), color: WHITE, hair: 0.6 },
        { far: mirrored(egg([0.036, 0.135, 0.22], [0.052, 0.042, 0.055])), color: WHITE, hair: 0.6, melt: 0.025 },
        { far: egg([0, 0.085, 0.2], [0.046, 0.03, 0.05]), color: WHITE, hair: 0.7, melt: 0.03 },
        { far: mirrored(egg([0.102, 0.232, 0.21], [0.034, 0.03, 0.045])), color: 0x000000, isHollow: true },
        { far: mirrored(egg([0.175, 0.425, -0.02], [0.074, 0.07, 0.042], [0, 0, -0.5])), color: BLACK, hair: 1.3, melt: 0.03 },
      ],
      marks: [
        // The patches slant down towards the cheeks.
        { far: mirrored(egg([0.115, 0.215, 0.19], [0.055, 0.082, 0.09], [0, 0, 0.55])), color: BLACK, hair: 0.7, soft: 0.014 },
        { far: egg([0, 0.11, 0.27], [0.09, 0.03, 0.06]), color: WHITE, hair: 0.12, soft: 0.02 },
      ],
    },
    { hair: WET, detail: 0.011, lumps: [{ far: egg([0, 0.178, 0.272], [0.036, 0.023, 0.02]), color: 0x141114 }, { far: mirrored(egg([0.016, 0.172, 0.291], [0.008, 0.006, 0.01])), color: 0x000000, isHollow: true, melt: 0.004 }] },
    lines(0x1c1214, 0.0052, [[0, 0.156, 0.284], [0, 0.128, 0.278]], [[0, 0.128, 0.278], [0.036, 0.106, 0.268], [0.066, 0.112, 0.24]], [[0, 0.128, 0.278], [-0.036, 0.106, 0.268], [-0.066, 0.112, 0.24]]),
    // Headphones.
    { hair: METAL, detail: 0.018, cut: (_x, y) => 0.24 - y, lumps: [{ far: Object.assign((x: number, y: number, z: number) => Math.hypot(Math.hypot(x, (y - 0.24) * 1.12) - 0.268, z - 0.0) - 0.016, { ball: [0, 0.24, 0, 0.3] as [number, number, number, number] }), color: 0x3a4152 }] },
    { hair: -2, detail: 0.022, lumps: both((side) => [{ far: limb([side * 0.245, 0.225, 0], [side * 0.262, 0.225, 0], 0.075), color: BLACK, melt: 0.01 }]) },
    { hair: METAL, detail: 0.018, lumps: both((side) => [{ far: slab([side * 0.32, 0.225, 0], [0.045, 0.12, 0.12], 0.022), color: main, melt: 0.004 }, { far: slab([side * 0.338, 0.225, 0], [0.028, 0.06, 0.06], 0.014), color: bright, melt: 0.004 }]) },
  ]);
  const look = b.part(head, [0, 0.232, 0.162], () => eyeballs([0.098, 0, 0], { size: 0.034, iris: 0x4a2c14, pupil: 0.5, wide: 0.92, sleepy: 0.05, lid: 0x141214 }));
  b.addTail(torso, [0, 0.04, -0.17], () => [{ hair: 1.4, detail: 0.022, lumps: [{ far: egg([0, 0, -0.01], [0.055, 0.05, 0.05]), color: WHITE }] }]);
  return b.finish({ torso, head, eyes: look, arms, legs });
}
