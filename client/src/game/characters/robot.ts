import { CylinderGeometry, SphereGeometry } from 'three';
import { solid } from '../kit';
import { METAL, WET } from '../pelt';
import { egg, limb, mirrored, ring, slab } from './anatomy';
import { both, covered, GOLD, type Builder, type CharacterRig, type Piece } from './rig';

const STEEL = 0xaeb6c2;
const DARK = 0x4a505c;
const JOINT = 0x23262e;
const SCREEN = 0x0a0d16;

/** The machine: a screen for a face, plates in the colours of the team, and a key in the back. */
export function robot(b: Builder): CharacterRig {
  const { main, bright } = b.team;
  const bolt = (x: number, y: number, z: number): Piece => covered(solid(new SphereGeometry(0.011, 8, 6), GOLD, { at: [x, y, z] }), METAL);
  const metal = (detail: number, lumps: { far: ReturnType<typeof slab>; color: number; melt?: number; isHollow?: boolean }[]): Piece => ({ hair: METAL, detail, lumps: lumps.map((lump) => ({ melt: 0.006, ...lump })) });
  const legs = b.legs(0.115, () => [
    metal(0.02, [{ far: limb([0, 0, 0], [0, -0.18, 0], 0.042), color: JOINT }, ...[-0.05, -0.085, -0.12].map((y) => ({ far: ring([0, y, 0], 0.044, 0.014), color: DARK, melt: 0.004 }))]),
    metal(0.022, [{ far: slab([0, -0.155, 0.005], [0.135, 0.075, 0.14], 0.03), color: main }]),
    metal(0.02, [{ far: slab([0, -0.226, 0.03], [0.17, 0.08, 0.235], 0.034), color: STEEL }, { far: slab([0, -0.25, 0.03], [0.18, 0.03, 0.245], 0.012), color: JOINT }]),
    bolt(0.05, -0.155, 0.072),
    bolt(-0.05, -0.155, 0.072),
  ]);
  const torso = b.torso(() => [
    metal(0.024, [{ far: slab([0, 0.18, 0], [0.4, 0.31, 0.3], 0.075), color: STEEL }, { far: slab([0, 0.0, 0], [0.3, 0.09, 0.24], 0.04), color: JOINT }]),
    // The chest plate, with a window.
    metal(0.019, [{ far: slab([0, 0.205, 0.135], [0.32, 0.2, 0.06], 0.028), color: main }, { far: slab([0, 0.205, 0.17], [0.2, 0.105, 0.03], 0.012), color: JOINT, isHollow: true }]),
    { hair: WET, detail: 0.016, lumps: [{ far: slab([0, 0.205, 0.15], [0.19, 0.095, 0.014], 0.006), color: SCREEN }] },
    // A row of lights behind the window.
    ...[-0.055, 0, 0.055].map((x, i) => covered(solid(new SphereGeometry(0.017, 12, 8), [0x5dff9a, 0xffc94a, bright][i]!, { at: [x, 0.205, 0.158] }), WET)),
    ...both((side) => [0.125, 0.285].map((y) => bolt(side * 0.14, y, 0.166))),
    metal(0.018, [{ far: ring([0, 0.345, 0], 0.082, 0.022), color: DARK }, { far: limb([0, 0.33, 0], [0, 0.4, 0], 0.06), color: JOINT }]),
    // The wind-up key.
    metal(0.017, [{ far: limb([0, 0.2, -0.14], [0, 0.2, -0.235], 0.018), color: GOLD }, { far: mirrored(egg([0.05, 0.2, -0.25], [0.046, 0.04, 0.012])), color: GOLD, melt: 0.01 }, { far: mirrored(egg([0.052, 0.2, -0.25], [0.02, 0.017, 0.03])), color: GOLD, isHollow: true, melt: 0.004 }]),
  ]);
  const arms = b.arms(torso, [0.235, 0.265, 0], (side) => [
    metal(0.022, [{ far: egg([side * 0.01, 0, 0], [0.085, 0.082, 0.088]), color: main }]),
    metal(0.02, [{ far: limb([side * 0.015, -0.04, 0], [side * 0.018, -0.2, 0.01], 0.034), color: JOINT }, ...[-0.085, -0.112].map((y) => ({ far: ring([side * 0.016, y, 0.003], 0.036, 0.013), color: DARK, melt: 0.004 }))]),
    metal(0.02, [{ far: slab([side * 0.018, -0.175, 0.01], [0.115, 0.095, 0.12], 0.034), color: STEEL }, { far: slab([side * 0.018, -0.215, 0.01], [0.122, 0.022, 0.127], 0.01), color: main }]),
    // Three grippers.
    metal(0.014, [-1, 0, 1].flatMap((i) => [{ far: limb([side * 0.018 + i * 0.034, -0.22, 0.012 + (i ? -0.02 : 0.045)], [side * 0.018 + i * 0.05, -0.262, 0.012 + (i ? -0.032 : 0.062)], 0.016), color: DARK }, { far: limb([side * 0.018 + i * 0.05, -0.262, 0.012 + (i ? -0.032 : 0.062)], [side * 0.018 + i * 0.028, -0.305, 0.012 + (i ? -0.016 : 0.036)], 0.015, 0.009), color: STEEL }])),
  ]);
  const head = b.part(torso, [0, 0.38, 0], () => [
    metal(0.022, [{ far: slab([0, 0.235, 0], [0.5, 0.36, 0.4], 0.1), color: STEEL }, { far: slab([0, 0.24, 0.215], [0.39, 0.25, 0.09], 0.05), color: JOINT, isHollow: true, melt: 0.02 }]),
    { hair: WET, detail: 0.022, lumps: [{ far: slab([0, 0.24, 0.155], [0.39, 0.25, 0.05], 0.04), color: SCREEN }] },
    // A cap of painted metal, and what looks like ears.
    { hair: METAL, detail: 0.018, grow: 0.01, cut: (_x, y) => 0.375 - y, lumps: [{ far: slab([0, 0.235, 0], [0.5, 0.36, 0.4], 0.1), color: main }] },
    ...both((side) => [metal(0.02, [{ far: limb([side * 0.25, 0.235, 0], [side * 0.275, 0.235, 0], 0.062), color: DARK }, { far: limb([side * 0.285, 0.235, 0], [side * 0.292, 0.235, 0], 0.036), color: main }])]),
    // A smile made of lights.
    ...[-2, -1, 0, 1, 2].map((i) => covered(solid(new SphereGeometry(0.0125, 10, 8), 0x7fe9ff, { at: [i * 0.033, 0.158 + Math.abs(i) ** 2 * 0.005, 0.179], scale: [1.15, 0.8, 0.5] }), WET)),
    ...both((side) => [0.09, 0.4].map((y) => bolt(side * 0.19, y, 0.165 + (y > 0.2 ? 0.01 : 0)))),
  ]);
  const look = b.part(head, [0, 0.268, 0.176], () => both((side) => [covered(solid(new CylinderGeometry(0.043, 0.043, 0.012, 24), 0x7fe9ff, { at: [side * 0.092, 0, 0.002], rotate: [Math.PI / 2, 0, 0], scale: [1, 1, 1.15] }), WET), covered(solid(new CylinderGeometry(0.018, 0.018, 0.014, 16), 0xffffff, { at: [side * 0.092 + 0.012, 0.014, 0.003], rotate: [Math.PI / 2, 0, 0] }), WET)]));
  b.addFlutter(head, [0, 0.42, -0.02], () => [
    metal(0.014, [{ far: limb([0, 0, 0], [0, 0.12, 0], 0.009), color: DARK }, { far: ring([0, 0.012, 0], 0.024, 0.014), color: DARK }]),
    { hair: WET, detail: 0.015, lumps: [{ far: egg([0, 0.145, 0], [0.032, 0.032, 0.032]), color: 0xff5a3c }] },
  ], { side: 1, axis: 'z', rest: 0, amount: 0.16, droop: -0.4 });
  return b.finish({ torso, head, eyes: look, arms, legs });
}
