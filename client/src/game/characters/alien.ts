import { SphereGeometry } from 'three';
import { place, solid } from '../kit';
import { CLOTH, METAL, WET } from '../pelt';
import { arm, belt, collar, egg, garment, leg, limb, lines, mirrored, sleeve, slab, trousers, trunk, type ArmLook, type LegLook, type TrunkLook } from './anatomy';
import { both, covered, type Builder, type CharacterRig } from './rig';

const SKIN = 0x7fae5a;
const SPOT = 0x4f7a35;
const PALE = 0xb8cf96;
const SUIT = 0xb9c1cc;
const STEEL = 0x7d8796;

/** The visitor: a space suit, a jet pack, and two glowing antennae. */
export function alien(b: Builder): CharacterRig {
  const { main, bright } = b.team;
  const bare = { hair: 0, footHair: 0, handHair: 0 };
  const legLook: LegLook = { ...bare, color: SKIN, foot: 0x2e3440, footHair: CLOTH, thick: 0.98, toes: 0 };
  const armLook: ArmLook = { ...bare, color: SKIN, thick: 0.9 };
  const body: TrunkLook = { color: SKIN, chest: 0.93, hips: 0.92, neck: 0.72, hair: 0 };
  const legs = b.legs(0.095, () => [...leg(legLook), trousers(legLook, SUIT, -0.17), { hair: CLOTH, detail: 0.022, cut: (_x, y) => -0.264 - y, lumps: [{ far: egg([0, -0.225, 0.04], [0.086, 0.055, 0.125]), color: 0x2e3440 }, { far: limb([0, -0.18, 0], [0, -0.2, 0], 0.075), color: main }] }]);
  const torso = b.torso(() => [
    trunk(body),
    garment(body, SUIT, { to: 0.31 }),
    garment(body, main, { from: 0.17, to: 0.315, loose: 0.026 }),
    belt(body, 0x2e3440, 0.05, 0.05, 0.028),
    collar(STEEL, 0.325, 0.112, 0.026, 1, METAL),
    { hair: METAL, detail: 0.014, lumps: [{ far: slab([0, 0.05, 0.175], [0.07, 0.05, 0.022], 0.008), color: STEEL }, { far: egg([0, 0.24, 0.175], [0.036, 0.036, 0.014]), color: STEEL, melt: 0.002 }] },
    { hair: WET, detail: 0.012, lumps: [{ far: egg([0, 0.24, 0.186], [0.024, 0.024, 0.01]), color: bright }] },
    // Jet pack.
    { hair: METAL, detail: 0.02, lumps: [{ far: mirrored(limb([0.075, 0.09, -0.21], [0.075, 0.28, -0.21], 0.056)), color: SUIT, melt: 0.01 }, { far: slab([0, 0.19, -0.19], [0.12, 0.13, 0.06], 0.02), color: STEEL }, { far: mirrored(limb([0.075, 0.05, -0.21], [0.075, 0.0, -0.21], 0.024, 0.044)), color: 0x3a4150, melt: 0.01 }], marks: [{ far: (_x, y) => Math.abs(y - 0.24) - 0.014, color: main }] },
  ]);
  const arms = b.arms(torso, [0.208, 0.265, 0], (side) => [arm(side, armLook), sleeve(side, armLook, SUIT, -0.18), sleeve(side, armLook, main, -0.2, -0.16, 0.02)]);
  const head = b.part(torso, [0, 0.38, 0], () => [
    {
      hair: 0,
      detail: 0.022,
      lumps: [
        // A high skull that narrows down to a small chin.
        { far: egg([0, 0.29, -0.03], [0.235, 0.205, 0.235]), color: SKIN },
        { far: egg([0, 0.17, 0.05], [0.155, 0.13, 0.15]), color: SKIN, melt: 0.1 },
        { far: egg([0, 0.07, 0.1], [0.07, 0.05, 0.075]), color: PALE, melt: 0.07 },
        { far: mirrored(egg([0.12, 0.16, 0.12], [0.05, 0.03, 0.05])), color: SKIN, melt: 0.05 },
        { far: mirrored(egg([0.105, 0.25, 0.19], [0.085, 0.058, 0.055], [0, 0.45, 0.45])), color: 0x1a2a14, isHollow: true, melt: 0.03 },
        { far: mirrored(egg([0.014, 0.155, 0.208], [0.005, 0.01, 0.012])), color: 0x24361a, isHollow: true, melt: 0.008 },
      ],
      marks: [
        ...([[0.1, 0.46, 0.0, 0.035], [0.05, 0.49, -0.08, 0.022], [0.17, 0.4, -0.06, 0.028], [0.2, 0.33, -0.12, 0.034], [0.06, 0.45, 0.08, 0.016], [0.12, 0.42, -0.17, 0.036]] as const).map(([x, y, z, r]) => ({ far: mirrored(egg([x, y, z], [r, r, r])), color: SPOT, soft: 0.02 })),
      ],
    },
    lines(0x24361a, 0.005, [[-0.05, 0.102, 0.194], [0, 0.093, 0.205], [0.05, 0.102, 0.194]]),
  ]);
  // Large dark eyes that slant upwards.
  const look = b.part(head, [0, 0.255, 0.165], () =>
    both((side) => {
      const turn = { at: [side * 0.103, 0, 0] as [number, number, number], rotate: [0, side * 0.45, side * 0.45] as [number, number, number] };
      return [covered(solid(new SphereGeometry(1, 22, 16), 0x07080c, { scale: [0.083, 0.056, 0.04] }), WET), covered(solid(new SphereGeometry(0.012, 8, 6), 0xffffff, { at: [side * 0.012 + 0.012, 0.022, 0.036] }), WET), covered(solid(new SphereGeometry(0.006, 8, 6), 0xbfe0ff, { at: [-0.03, -0.018, 0.035] }), WET)].map((shape) => place(shape, turn));
    }),
  );
  b.addFlutterPair(head, [0.095, 0.46, -0.02], (side) => [
    { hair: 0, detail: 0.016, lumps: [{ far: limb([0, -0.02, 0], [side * 0.045, 0.1, 0.01], 0.018, 0.012), color: SKIN }, { far: limb([side * 0.045, 0.1, 0.01], [side * 0.05, 0.17, 0.04], 0.012, 0.011), color: SKIN, melt: 0.01 }] },
    { hair: WET, detail: 0.016, lumps: [{ far: egg([side * 0.05, 0.195, 0.05], [0.034, 0.034, 0.034]), color: bright }] },
  ], { axis: 'z', rest: -0.3, amount: 0.2, droop: -0.7 });
  return b.finish({ torso, head, eyes: look, arms, legs });
}
