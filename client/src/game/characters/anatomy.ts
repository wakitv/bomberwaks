import { CLOTH, WET } from '../pelt';
import { egg, limb, mirrored, ring, slab, type Clay, type Lump, type Mark, type Point } from '../sculpt';
import type { Side } from './rig';

/*
 * What the bodies have in common: a trunk, arms, legs and paws of the same size, so that
 * all of them move and wear armor the same way.
 */

/** The middle of a head. Strokes are drawn as seen from here. */
const MIDDLE: Point = [0, 0.23, 0];

/** A stroke of paint over the skin of a head, from thick to thin. It does not matter how deep the points are. */
export function stroke(a: Point, b: Point, thick: number, color: number, end = thick * 0.4, soft = 0.012): Mark {
  const [mx, my, mz] = MIDDLE;
  const out = ([x, y, z]: Point): Point => {
    const far = Math.sqrt((x - mx) ** 2 + (y - my) ** 2 + (z - mz) ** 2) / 0.22;
    return [(x - mx) / far, (y - my) / far, (z - mz) / far];
  };
  const [from, to] = [out(a), out(b)];
  const way = to.map((each, i) => each - from[i]!) as Point;
  const length = way[0] ** 2 + way[1] ** 2 + way[2] ** 2;
  return {
    color,
    soft,
    far: (x, y, z) => {
      const p = out([x, y, z]);
      const t = Math.min(1, Math.max(0, ((p[0] - from[0]) * way[0] + (p[1] - from[1]) * way[1] + (p[2] - from[2]) * way[2]) / length));
      const q = [from[0] + way[0] * t, from[1] + way[1] * t, from[2] + way[2] * t] as const;
      const round = 0.22 / Math.sqrt(q[0] ** 2 + q[1] ** 2 + q[2] ** 2);
      return Math.sqrt((p[0] - q[0] * round) ** 2 + (p[1] - q[1] * round) ** 2 + (p[2] - q[2] * round) ** 2) - thick - (end - thick) * t;
    },
  };
}

export function strokes(...given: Parameters<typeof stroke>): Mark {
  const one = stroke(...given);
  return { ...one, far: mirrored(one.far) };
}

/** Bands around a limb or a tail, a little uneven. */
export function bands(color: number, axis: 'y' | 'z', every: number, width: number, keep: Mark['far'] = () => -1): Mark {
  return {
    color,
    soft: 0.014,
    far: (x, y, z) => {
      const along = (axis === 'y' ? y : z) / every + Math.sin(x * 23 + z * 9) * 0.12;
      return Math.max((Math.abs(along - Math.round(along)) - width / 2) * every, keep(x, y, z));
    },
  };
}

/** Thin dark lines, like a mouth. */
export const lines = (color: number, thick: number, ...paths: Point[][]): Clay => ({
  hair: 0,
  detail: 0.011,
  lumps: paths.flatMap((path) => path.slice(1).map((point, i) => ({ far: limb(path[i]!, point, thick), color, melt: 0.004 }))),
});

export interface TrunkLook {
  color: number;
  belly?: number;
  /** Size of the chest and of the hips, 1 being average. */
  chest?: number;
  hips?: number;
  neck?: number;
  marks?: Mark[];
  hair?: number;
}

const trunkLumps = ({ color, chest = 1, hips = 1, neck = 1 }: TrunkLook): Lump[] => [
  { far: egg([0, 0.04, -0.005], [0.178 * hips, 0.115, 0.155 * hips]), color },
  { far: egg([0, 0.14, 0.012], [0.17 * hips, 0.14, 0.15 * hips]), color, melt: 0.08 },
  { far: egg([0, 0.235, 0], [0.198 * chest, 0.13, 0.152 * chest]), color, melt: 0.08 },
  { far: limb([0, 0.28, -0.005], [0, 0.4, 0], 0.125 * neck, 0.12 * neck), color, melt: 0.08 },
];

export const trunk = (look: TrunkLook): Clay => ({
  lumps: trunkLumps(look),
  hair: look.hair ?? 1,
  detail: 0.028,
  ragged: 0.012,
  marks: [...(look.belly === undefined ? [] : [{ far: egg([0, 0.16, 0.17], [0.115, 0.22, 0.09]), color: look.belly, soft: 0.05 }]), ...(look.marks ?? [])],
});

/** Something worn on the trunk, from one height to another. `open` leaves out the front, so wide at the top. */
export function garment(look: TrunkLook, color: number, { from = -0.055, to = 0.33, open = 0, loose = 0.018, marks = [] }: { from?: number; to?: number; open?: number; loose?: number; marks?: Mark[] } = {}): Clay {
  return {
    lumps: trunkLumps(look).map((lump) => ({ ...lump, color })),
    hair: CLOTH,
    grow: loose,
    detail: 0.025,
    marks,
    cut: (x, y, z) => {
      const ends = Math.max(from - y, y - to);
      if (open === 0 || z < 0) return ends;
      return Math.max(ends, Math.min(z, open * Math.max(0, (y - from) / (to - from)) - Math.abs(x)));
    },
  };
}

/** A band around the trunk, such as a belt. */
export const belt = (look: TrunkLook, color: number, y: number, height: number, loose = 0.03, coat = CLOTH): Clay => ({ ...garment(look, color, { from: y - height / 2, to: y + height / 2, loose }), hair: coat, detail: 0.022 });

const SOLE = -0.264;

export interface LegLook {
  color: number;
  foot?: number;
  thick?: number;
  claws?: number;
  toes?: number;
  marks?: Mark[];
  hair?: number;
  footHair?: number;
}

const legLumps = ({ color, foot = color, thick = 1, hair = 1, footHair = 0.6, toes = 3 }: LegLook): Lump[] => [
  { far: limb([0, 0.02, 0], [0, -0.1, 0.01], 0.088 * thick, 0.072 * thick), color, hair },
  { far: limb([0, -0.1, 0.01], [0, -0.21, -0.005], 0.07 * thick, 0.055 * thick), color, hair, melt: 0.04 },
  { far: egg([0, -0.222, 0.035], [0.074 * thick, 0.05, 0.105]), color: foot, hair: footHair, melt: 0.05 },
  ...Array.from({ length: toes }, (_, i) => ({ far: egg([(i - (toes - 1) / 2) * 0.1 * thick * (2 / toes) * 0.74, -0.23, 0.115 - Math.abs(i - (toes - 1) / 2) * 0.012], [0.03 * thick, 0.032, 0.042]), color: foot, hair: footHair, melt: 0.016 })),
];

/** A leg that stands on its whole foot, with toes. */
export function leg(look: LegLook): Clay[] {
  const { claws, toes = 3, thick = 1 } = look;
  const pieces: Clay[] = [{ lumps: legLumps(look), marks: look.marks, detail: 0.025, ragged: 0.01, cut: (_x, y) => SOLE - y }];
  if (claws !== undefined)
    pieces.push({
      hair: WET,
      detail: 0.011,
      lumps: Array.from({ length: toes }, (_, i) => {
        const x = (i - (toes - 1) / 2) * 0.1 * thick * (2 / toes) * 0.74;
        return { far: limb([x, -0.235, 0.145], [x, -0.252, 0.168], 0.011, 0.004), color: claws, melt: 0.004 };
      }),
    });
  return pieces;
}

/** A trouser leg, down to so far below the hip. */
export const trousers = (look: LegLook, color: number, to = -0.14, loose = 0.02, coat = CLOTH): Clay => ({
  lumps: legLumps(look).slice(0, 2).map((lump) => ({ ...lump, color, hair: coat })),
  grow: loose,
  detail: 0.025,
  cut: (_x, y) => to - y,
});

export interface ArmLook {
  color: number;
  hand?: number;
  thick?: number;
  /** Beyond the usual length. */
  reach?: number;
  marks?: Mark[];
  hair?: number;
  handHair?: number;
  claws?: number;
}

const armLumps = (side: Side, { color, hand = color, thick = 1, reach = 0, hair = 1, handHair = 0.6 }: ArmLook): Lump[] => {
  const x = side * 0.018 * thick;
  return [
    { far: egg([0, -0.015, 0], [0.078 * thick, 0.082, 0.08 * thick]), color, hair },
    { far: limb([0, -0.02, 0], [x, -0.11 - reach * 0.5, 0], 0.066 * thick, 0.054 * thick), color, hair },
    { far: limb([x, -0.11 - reach * 0.5, 0], [x, -0.2 - reach, 0.015], 0.058 * thick, 0.046 * thick), color, hair },
    { far: egg([x, -0.24 - reach, 0.022], [0.052 * thick, 0.056, 0.06 * thick]), color: hand, hair: handHair, melt: 0.035 },
    // Fingers, and a thumb on the inside.
    ...[-1, 0, 1].map((i) => ({ far: limb([x, -0.262 - reach, 0.03 + i * 0.032 * thick], [x - side * 0.012, -0.292 - reach, 0.034 + i * 0.032 * thick], 0.02 * thick, 0.017 * thick), color: hand, hair: handHair, melt: 0.012 })),
    { far: limb([x - side * 0.03 * thick, -0.23 - reach, 0.055], [x - side * 0.045 * thick, -0.262 - reach, 0.078], 0.02 * thick, 0.016 * thick), color: hand, hair: handHair, melt: 0.014 },
  ];
};

export const arm = (side: Side, look: ArmLook): Clay => ({ lumps: armLumps(side, look), marks: look.marks, detail: 0.025, ragged: 0.01 });

/** A sleeve down to so far below the shoulder, or a cuff if it begins further down. */
export const sleeve = (side: Side, look: ArmLook, color: number, to = -0.09, from = 1, loose = 0.02, coat = CLOTH): Clay => ({
  lumps: armLumps(side, look).slice(0, 3).map((lump) => ({ ...lump, color, hair: coat })),
  grow: loose,
  detail: 0.025,
  cut: (_x, y) => Math.max(to - y, y - from),
});

/** A scarf or a collar around the neck. */
export const collar = (color: number, y: number, radius: number, thick: number, flat = 1, coat = CLOTH, z0 = 0.005): Clay => ({
  hair: coat,
  detail: 0.022,
  lumps: [{ far: ring([0, y, z0], radius, thick, flat, 0.18), color }],
});

export { egg, limb, mirrored, ring, slab };

/** Both edges of an open jacket, from the belt up to the shoulders. */
export const lapels = (color: number, wide = 0.12, thick = 0.017, z = 0.168): Clay => ({
  hair: CLOTH,
  detail: 0.017,
  lumps: [mirrored(limb([0.012, 0.01, z], [wide * 0.62, 0.2, z + 0.008], thick)), mirrored(limb([wide * 0.62, 0.2, z + 0.008], [wide * 0.95, 0.31, z - 0.045], thick)), mirrored(limb([wide * 0.95, 0.31, z - 0.045], [0.12, 0.345, 0], thick))].map((far) => ({ far, color, melt: 0.01 })),
});
