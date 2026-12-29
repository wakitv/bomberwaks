import { METAL } from '../pelt';
import { arm, belt, egg, garment, leg, limb, lines, mirrored, sleeve, trousers, trunk, type ArmLook, type LegLook, type TrunkLook } from './anatomy';
import { eyeballs, GOLD, type Builder, type CharacterRig } from './rig';

const FUR = 0x26242a;
const SILVER = 0x6d6c74;
const SKIN = 0x4a4144;
const SKIN_DARK = 0x352e31;

/** The champion: long arms, a silver back, and a gold belt from the last fight. */
export function gorilla(b: Builder): CharacterRig {
  const { main, deep } = b.team;
  const legLook: LegLook = { color: FUR, foot: SKIN, thick: 1.2, footHair: 0, hair: 1.3, toes: 4 };
  const armLook: ArmLook = { color: FUR, hand: SKIN, thick: 1.3, reach: 0.075, handHair: 0, hair: 1.7 };
  const body: TrunkLook = { color: FUR, chest: 1.27, hips: 1.06, neck: 1.3, hair: 1.4 };
  const legs = b.legs(0.112, () => [...leg(legLook), trousers(legLook, deep, -0.11)]);
  const torso = b.torso(() => [
    trunk({ ...body, marks: [{ far: egg([0, 0.2, -0.2], [0.22, 0.2, 0.12]), color: SILVER, soft: 0.05 }, { far: mirrored(egg([0.075, 0.26, 0.19], [0.09, 0.07, 0.07])), color: SKIN, hair: 0, soft: 0.03 }] }),
    garment(body, main, { from: -0.02, to: 0.2, loose: 0.026 }),
    // The straps of the singlet.
    { ...garment(body, main, { from: 0.1, to: 0.36, loose: 0.028 }), cut: (x, y) => Math.max(0.1 - y, y - 0.36, Math.abs(Math.abs(x) - 0.13) - 0.034) },
    belt(body, 0x2a1a12, 0.045, 0.075, 0.038),
    { hair: METAL, detail: 0.016, lumps: [{ far: egg([0, 0.05, 0.205], [0.085, 0.062, 0.022]), color: GOLD }, { far: egg([0, 0.05, 0.222], [0.055, 0.038, 0.012]), color: 0xf0c96a, melt: 0.004 }, { far: mirrored(egg([0.135, 0.048, 0.18], [0.032, 0.034, 0.018], [0, 0.5, 0])), color: GOLD, melt: 0.006 }] },
  ]);
  const arms = b.arms(torso, [0.29, 0.275, 0], (side) => [arm(side, armLook), sleeve(side, armLook, main, -0.255, -0.205, 0.03)]);
  const head = b.part(torso, [0, 0.35, 0.03], () => [
    {
      hair: 1.2,
      detail: 0.021,
      lumps: [
        { far: egg([0, 0.23, -0.02], [0.195, 0.18, 0.19]), color: FUR },
        // The crest on top of the skull.
        { far: egg([0, 0.375, -0.05], [0.1, 0.105, 0.13]), color: FUR, hair: 1.4 },
        { far: mirrored(egg([0.135, 0.13, 0.0], [0.09, 0.1, 0.11])), color: FUR, hair: 1.8 },
        // A bare face: a heavy brow over deep eyes, a flat nose, a broad mouth.
        { far: egg([0, 0.215, 0.09], [0.15, 0.13, 0.1]), color: SKIN, hair: 0 },
        { far: limb([-0.1, 0.292, 0.158], [0.1, 0.292, 0.158], 0.036), color: SKIN_DARK, hair: 0, melt: 0.03 },
        { far: egg([0, 0.105, 0.155], [0.125, 0.082, 0.098]), color: SKIN, hair: 0, melt: 0.04 },
        { far: limb([0, 0.26, 0.17], [0, 0.18, 0.218], 0.032, 0.045), color: SKIN, hair: 0, melt: 0.03 },
        { far: mirrored(egg([0.038, 0.168, 0.232], [0.037, 0.028, 0.028])), color: SKIN_DARK, hair: 0, melt: 0.015 },
        { far: mirrored(egg([0.034, 0.162, 0.258], [0.017, 0.013, 0.016])), color: 0x0c0809, isHollow: true, melt: 0.008 },
        { far: mirrored(egg([0.077, 0.24, 0.212], [0.034, 0.024, 0.05])), color: 0x171214, isHollow: true },
        { far: mirrored(egg([0.205, 0.24, 0.0], [0.024, 0.042, 0.034])), color: SKIN, hair: 0, melt: 0.02 },
        { far: mirrored(egg([0.226, 0.24, 0.01], [0.012, 0.024, 0.02])), color: SKIN_DARK, isHollow: true, melt: 0.008 },
      ],
      marks: [{ far: egg([0, 0.02, 0.2], [0.14, 0.04, 0.1]), color: FUR, hair: 0.8, soft: 0.03 }],
    },
    lines(0x120b0d, 0.006, [[-0.095, 0.092, 0.215], [-0.05, 0.083, 0.243], [0, 0.082, 0.252], [0.05, 0.083, 0.243], [0.095, 0.092, 0.215]]),
  ]);
  const look = b.part(head, [0, 0.24, 0.168], () => eyeballs([0.075, 0, 0], { size: 0.031, iris: 0x7a4316, pupil: 0.42, wide: 0.86, white: 0x8a6a50, sleepy: 0.2, lid: 0x2b2427 }, 0.15));
  return b.finish({ torso, head, eyes: look, arms, legs });
}
