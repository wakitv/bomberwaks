import { ConeGeometry } from 'three';
import { solid } from '../kit';
import { METAL } from '../pelt';
import { arm, bands, belt, collar, egg, garment, leg, limb, lines, mirrored, slab, trunk, type ArmLook, type LegLook, type TrunkLook } from './anatomy';
import { both, covered, eyeballs, GOLD, type Builder, type CharacterRig } from './rig';

const SCALE = 0x2f7d55;
const DEEP = 0x174534;
const BELLY = 0xd8bf83;
const HORN = 0xd9c7a2;
const HORN_ROOT = 0x5a4430;

/** The firestarter: horns, wings, scales, and a flame at the end of the tail. */
export function dragon(b: Builder): CharacterRig {
  const { main, deep } = b.team;
  const limbs: LegLook & ArmLook = { color: SCALE, claws: 0x2a221c, hair: 0, footHair: 0, handHair: 0, marks: [{ far: (_x, _y, z) => z + 0.03, color: DEEP, soft: 0.05 }] };
  const body: TrunkLook = { color: SCALE, hair: 0 };
  const plates = { far: (x: number, _y: number, z: number) => Math.max(0.05 - z, Math.abs(x) - 0.115), color: BELLY, soft: 0.02 };
  const seams = { far: (x: number, y: number, z: number) => Math.max(0.05 - z, Math.abs(x) - 0.11, Math.abs(y / 0.055 - Math.round(y / 0.055)) * 0.055 - 0.004), color: 0x9a7d46, soft: 0.01 };
  const legs = b.legs(0.105, () => leg(limbs));
  const torso = b.torso(() => [
    trunk({ ...body, marks: [plates, seams] }),
    garment(body, main, { to: 0.32, open: 0.13 }),
    belt(body, 0x3a2418, 0.03, 0.045),
    { hair: METAL, detail: 0.014, lumps: [{ far: egg([0, 0.03, 0.188], [0.04, 0.032, 0.014]), color: GOLD }] },
    collar(deep, 0.335, 0.14, 0.034, 1.2),
  ]);
  const arms = b.arms(torso, [0.225, 0.27, 0], (side) => [
    arm(side, limbs),
    { hair: 0, detail: 0.01, lumps: [-1, 0, 1].map((i) => ({ far: limb([side * 0.006, -0.3, 0.036 + i * 0.032], [side * 0.002, -0.325, 0.05 + i * 0.032], 0.01, 0.003), color: 0x2a221c, melt: 0.004 })) },
  ]);
  const head = b.part(torso, [0, 0.38, 0], () => [
    {
      hair: 0,
      detail: 0.021,
      lumps: [
        { far: egg([0, 0.23, -0.03], [0.18, 0.165, 0.2]), color: SCALE },
        { far: mirrored(egg([0.12, 0.15, 0.01], [0.08, 0.085, 0.12])), color: SCALE },
        // A long snout, flat on top, with a strong jaw below.
        { far: limb([0, 0.21, 0.12], [0, 0.17, 0.33], 0.1, 0.066), color: SCALE, melt: 0.06 },
        { far: mirrored(egg([0.05, 0.19, 0.335], [0.04, 0.034, 0.048])), color: SCALE, melt: 0.025 },
        { far: limb([0, 0.105, 0.1], [0, 0.092, 0.3], 0.08, 0.048), color: BELLY, melt: 0.02 },
        { far: mirrored(limb([0.05, 0.318, 0.165], [0.145, 0.335, 0.05], 0.022, 0.028)), color: DEEP, melt: 0.03 },
        { far: mirrored(egg([0.112, 0.278, 0.155], [0.042, 0.034, 0.048], [0, 0.5, 0.35])), color: 0x0c1a14, isHollow: true },
        { far: mirrored(egg([0.046, 0.212, 0.378], [0.012, 0.009, 0.016], [0, 0, 0.5])), color: 0x07130e, isHollow: true, melt: 0.008 },
        // Spines at the back of the jaw.
        ...[0.21, 0.15, 0.09].map((y, i) => ({ far: mirrored(limb([0.15, y, -0.06], [0.265 - i * 0.02, y + 0.03 - i * 0.03, -0.17], 0.03, 0.006)), color: DEEP, melt: 0.03 })),
      ],
      marks: [
        { far: egg([0, 0.4, -0.08], [0.09, 0.13, 0.25]), color: DEEP, soft: 0.06 },
        { far: egg([0, 0.29, 0.25], [0.035, 0.07, 0.12]), color: DEEP, soft: 0.05 },
        { far: mirrored(egg([0.11, 0.275, 0.14], [0.054, 0.045, 0.05], [0, 0.5, 0.35])), color: DEEP, soft: 0.02 },
      ],
    },
    // Horns, swept back over the head.
    { hair: 0, detail: 0.017, lumps: [mirrored(limb([0.095, 0.35, -0.06], [0.145, 0.45, -0.16], 0.046, 0.034)), mirrored(limb([0.145, 0.45, -0.16], [0.18, 0.51, -0.28], 0.034, 0.02)), mirrored(limb([0.18, 0.51, -0.28], [0.18, 0.58, -0.36], 0.02, 0.005))].map((far) => ({ far, color: HORN, melt: 0.02 })), marks: [{ far: (_x, y, z) => (y - 0.4 - (z + 0.1) * 0.8) * 0.6, color: HORN_ROOT, soft: 0.05 }] },
    // Spines along the middle.
    { hair: 0, detail: 0.017, lumps: [[0.385, 0.06], [0.4, -0.03], [0.375, -0.13], [0.31, -0.215]].map(([y, z], i) => ({ far: limb([0, y! - 0.02, z!], [0, y! + 0.065 - i * 0.008, z! - 0.06], 0.024, 0.005), color: 0xb08a3c, melt: 0.006 })) },
    { hair: 0, detail: 0.012, lumps: [mirrored(limb([0.058, 0.13, 0.345], [0.06, 0.098, 0.352], 0.012, 0.003)), mirrored(limb([0.074, 0.13, 0.29], [0.077, 0.106, 0.292], 0.01, 0.003))].map((far) => ({ far, color: 0xf6efdc, melt: 0.002 })) },
    lines(0x0b1511, 0.006, [[-0.105, 0.155, 0.12], [-0.088, 0.13, 0.26], [-0.055, 0.132, 0.365], [0, 0.138, 0.392], [0.055, 0.132, 0.365], [0.088, 0.13, 0.26], [0.105, 0.155, 0.12]]),
  ]);
  const look = b.part(head, [0, 0.278, 0.115], () => eyeballs([0.108, 0, 0], { size: 0.042, iris: 0xe8a818, pupil: 0.42, wide: 0.98, isSlit: true, sleepy: 0.25, lid: DEEP }, 0.6));

  // Wings: a skin between long fingers.
  b.addFlutterPair(torso, [0.09, 0.27, -0.15], (side) => {
    const [root, wrist] = [[0, 0, 0], [side * 0.27, 0.23, -0.02]] as const;
    const tips: [number, number, number][] = [[side * 0.5, 0.08, 0], [side * 0.4, -0.12, 0], [side * 0.22, -0.2, 0], [side * 0.04, -0.17, 0]];
    return [
      {
        hair: 0,
        detail: 0.024,
        lumps: [{ far: slab([side * 0.25, 0.02, -0.01], [0.56, 0.52, 0.024], 0.01), color: main }],
        cut: (x, y) => {
          const s = x * side;
          // Straight along the arm and the last finger, and hollow between the tips.
          const edge = Math.max(y - s * 0.86 - 0.005, y - 0.23 + (s - 0.27) * 0.66, -s - 0.01);
          let below = -1;
          const ends = [[0.5, 0.08], [0.4, -0.12], [0.22, -0.2], [0.04, -0.17]] as const;
          for (let i = 0; i < 3; i++) {
            const [[ax, ay], [bx, by]] = [ends[i]!, ends[i + 1]!];
            const length = Math.hypot(bx - ax, by - ay);
            const [nx, ny] = [-(by - ay) / length, (bx - ax) / length];
            const t = Math.min(1, Math.max(0, ((s - ax) * (bx - ax) + (y - ay) * (by - ay)) / length ** 2));
            below = Math.max(below, (s - ax) * nx * -1 + (y - ay) * ny * -1 < 0 ? -1 : -1, (s - ax) * nx + (y - ay) * ny + Math.sin(t * Math.PI) * 0.035);
          }
          return Math.max(edge, below);
        },
      },
      { hair: 0, detail: 0.018, lumps: [{ far: limb([...root], [...wrist], 0.026, 0.018), color: DEEP }, ...tips.map((tip) => ({ far: limb([...wrist], tip, 0.014, 0.006), color: DEEP, melt: 0.012 })), { far: limb([...wrist], [side * 0.28, 0.29, 0], 0.014, 0.003), color: HORN, melt: 0.008 }] },
    ];
  }, { axis: 'y', rest: 0.42, amount: 0.35, droop: 0.35 });

  const scutes = bands(BELLY, 'z', 0.05, 0.75, (_x, y) => y + 0.03);
  const ridge = (at: number, high: number) => ({ far: limb([0, 0.02, at], [0, high, at - 0.05], 0.022, 0.004), color: 0xb08a3c, melt: 0.008 });
  b.addTail(torso, [0, 0.05, -0.12], () => [{ hair: 0, detail: 0.024, marks: [scutes], lumps: [{ far: limb([0, 0, 0.03], [0, 0, -0.17], 0.088, 0.064), color: SCALE }, ridge(-0.08, 0.13)] }]);
  b.addTail(torso, [0, 0, -0.17], () => [{ hair: 0, detail: 0.022, marks: [scutes], lumps: [{ far: limb([0, 0, 0], [0, 0, -0.17], 0.064, 0.044), color: SCALE }, ridge(-0.08, 0.105)] }]);
  b.addTail(torso, [0, 0, -0.17], () => [
    { hair: 0, detail: 0.022, lumps: [{ far: limb([0, 0, 0], [0, 0, -0.14], 0.044, 0.018), color: DEEP }] },
    ...both((side) => [covered(solid(new ConeGeometry(0.05 + side * 0.012, 0.2 + side * 0.04, 9), side > 0 ? 0xff8a1c : 0xffd23f, { at: [side * 0.012, 0.09, -0.17], rotate: [-0.5, 0, side * 0.12] }), -1)]),
  ]);
  return b.finish({ torso, head, eyes: look, arms, legs });
}
