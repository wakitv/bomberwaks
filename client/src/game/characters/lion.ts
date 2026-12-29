import { WET, METAL } from '../pelt';
import { arm, belt, egg, garment, leg, limb, lines, mirrored, sleeve, trousers, trunk, type ArmLook, type LegLook, type TrunkLook } from './anatomy';
import { eyeballs, whiskers, CREAM, GOLD, type Builder, type CharacterRig } from './rig';
import type { Lump } from '../sculpt';

const FUR = 0xc48a45;
const PALE = 0xe9d3a8;
const MANE = 0x5a2f16;
const MANE_LIGHT = 0x9b5a26;
const DARK = 0x2a1710;

/** Thick tufts in a ring around the face, and more of them behind. */
function mane(): Lump[] {
  const count = 11;
  const back: Lump = { far: egg([0, 0.21, -0.13], [0.16, 0.17, 0.11]), color: MANE, hair: 3.6 };
  return Array.from({ length: count }, (_, i): Lump[] => {
    const angle = (i / count) * Math.PI * 2 + Math.PI / 2;
    const [x, y] = [Math.cos(angle), Math.sin(angle)];
    return [
      { far: egg([x * 0.2, 0.235 + y * 0.195, 0.015], [0.085, 0.085, 0.085]), color: i % 2 ? MANE_LIGHT : 0x86491f, hair: 3.4, melt: 0.05 },
      { far: egg([x * 0.17, 0.23 + y * 0.16 - 0.02, -0.12], [0.1, 0.1, 0.1]), color: MANE, hair: 3.6, melt: 0.06 },
    ];
  })
    .flat()
    .concat(back);
}

/** The king: a mane, and a cape with a white border. */
export function lion(b: Builder): CharacterRig {
  const { main, deep } = b.team;
  const limbs: LegLook & ArmLook = { color: FUR, foot: PALE, claws: 0x2b2420 };
  const body: TrunkLook = { color: FUR, belly: PALE };
  const legs = b.legs(0.1, () => [...leg(limbs), trousers(limbs, deep)]);
  const torso = b.torso(() => [
    trunk(body),
    garment(body, main, { to: 0.32 }),
    belt(body, 0x4a2a18, 0.06, 0.05),
    { hair: METAL, detail: 0.014, lumps: [{ far: egg([0, 0.06, 0.183], [0.045, 0.036, 0.016]), color: GOLD }] },
    // The tuft on the chest falls over the collar.
    { hair: 3, detail: 0.026, lumps: [{ far: egg([0, 0.33, 0.07], [0.15, 0.06, 0.1]), color: MANE_LIGHT }, { far: egg([0, 0.27, 0.125], [0.075, 0.07, 0.045]), color: MANE_LIGHT }] },
  ]);
  const arms = b.arms(torso, [0.225, 0.27, 0], (side) => [arm(side, limbs), sleeve(side, limbs, main), sleeve(side, limbs, 0x4a2a18, -0.2, -0.15, 0.022)]);
  const head = b.part(torso, [0, 0.37, 0], () => [
    { detail: 0.03, lumps: mane() },
    {
      hair: 1,
      detail: 0.021,
      ragged: 0.012,
      lumps: [
        { far: egg([0, 0.245, 0.03], [0.2, 0.195, 0.19]), color: FUR },
        { far: mirrored(egg([0.125, 0.16, 0.085], [0.085, 0.095, 0.09])), color: FUR },
        { far: egg([0, 0.085, 0.11], [0.125, 0.07, 0.12]), color: PALE, hair: 1.6 },
        { far: limb([0, 0.285, 0.18], [0, 0.195, 0.29], 0.066, 0.05), color: FUR, hair: 0.4 },
        { far: mirrored(egg([0.05, 0.137, 0.27], [0.068, 0.055, 0.07])), color: PALE, hair: 0.45, melt: 0.025 },
        { far: egg([0, 0.066, 0.25], [0.056, 0.042, 0.058]), color: PALE, hair: 1.5, melt: 0.03 },
        { far: mirrored(egg([0.092, 0.315, 0.185], [0.062, 0.034, 0.045])), color: FUR, hair: 0.6 },
        { far: mirrored(egg([0.1, 0.25, 0.245], [0.042, 0.032, 0.05], [0, 0, 0.25])), color: DARK, isHollow: true },
        { far: mirrored(egg([0.17, 0.44, 0.06], [0.062, 0.062, 0.032], [0, 0, -0.45])), color: FUR, hair: 1, melt: 0.03 },
        { far: mirrored(egg([0.17, 0.442, 0.098], [0.038, 0.04, 0.024], [0, 0, -0.45])), color: 0xa87a58, isHollow: true },
      ],
      marks: [
        { far: mirrored(egg([0.115, 0.2, 0.225], [0.05, 0.02, 0.06])), color: PALE, soft: 0.03 },
        { far: mirrored(egg([0.1, 0.247, 0.23], [0.056, 0.042, 0.05], [0, 0, 0.25])), color: DARK, hair: 0.15 },
        { far: mirrored(limb([0.066, 0.225, 0.24], [0.052, 0.18, 0.28], 0.007, 0.004)), color: DARK },
        { far: egg([0, 0.112, 0.33], [0.1, 0.03, 0.05]), color: PALE, hair: 0.12, soft: 0.02 },
      ],
    },
    { hair: WET, detail: 0.011, lumps: [{ far: egg([0, 0.19, 0.332], [0.042, 0.022, 0.02]), color: 0x4a2620 }, { far: egg([0, 0.174, 0.336], [0.02, 0.02, 0.016]), color: 0x4a2620, melt: 0.01 }, { far: mirrored(egg([0.019, 0.179, 0.353], [0.009, 0.007, 0.01])), color: 0x140806, isHollow: true, melt: 0.004 }] },
    lines(DARK, 0.0055, [[0, 0.162, 0.34], [0, 0.125, 0.334]], [[0, 0.125, 0.334], [0.047, 0.094, 0.324], [0.09, 0.1, 0.29]], [[0, 0.125, 0.334], [-0.047, 0.094, 0.324], [-0.09, 0.1, 0.29]]),
    ...whiskers([0.082, 0.134, 0.3], 0xffffff, 0.15),
  ]);
  const look = b.part(head, [0, 0.25, 0.186], () => eyeballs([0.095, 0, 0], { size: 0.041, iris: 0xc8861e, pupil: 0.38, wide: 0.92, sleepy: 0.15, lid: 0x7d5426 }));
  b.addFlutter(torso, [0, 0.33, -0.15], () => [
    {
      hair: -2,
      detail: 0.024,
      cut: (x, y, z) => Math.max(Math.abs(z + Math.cos(x * 26) * 0.012) - 0.012, y - 0.02, -0.4 - y, Math.abs(x) - 0.17 + y * 0.16),
      lumps: [{ far: egg([0, -0.19, 0], [0.42, 0.36, 0.12]), color: main }],
      marks: [{ far: (_x, y) => y + 0.35, color: CREAM }, { far: (_x, y) => Math.abs(y + 0.335) - 0.008, color: GOLD }],
    },
  ], { side: 1, axis: 'x', rest: 0.16, amount: 0.09, lift: 0.5 });

  b.addTail(torso, [0, 0.0, -0.14], () => [{ hair: 0.8, detail: 0.022, lumps: [{ far: limb([0, 0, 0.02], [0, 0, -0.19], 0.036, 0.028), color: FUR }] }]);
  b.addTail(torso, [0, 0, -0.19], () => [{ hair: 0.8, detail: 0.022, lumps: [{ far: limb([0, 0, 0], [0, 0, -0.19], 0.028, 0.026), color: FUR }] }]);
  b.addTail(torso, [0, 0, -0.19], () => [{ hair: 3, detail: 0.022, lumps: [{ far: egg([0, 0, -0.05], [0.042, 0.042, 0.075]), color: MANE }] }]);
  return b.finish({ torso, head, eyes: look, arms, legs }, 0.3);
}
