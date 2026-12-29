import { Group, Mesh, type Material } from 'three';
import type { CharacterId, PlayerSlot } from '@bomberwaks/shared';
import type { ArmorLevel } from '../might';
import { TEAM } from '../palette';
import { METAL } from '../pelt';
import type { Lump } from '../sculpt';
import { egg, garment, limb, mirrored, ring, slab, sleeve, trousers, type ArmLook, type LegLook, type TrunkLook } from './anatomy';
import { shaped, type CharacterRig, type Piece, type Side } from './rig';

/** The body the armor has to go around, compared to the average one. */
interface Fit {
  chest: number;
  hips: number;
  arm: number;
  /** How much longer the arms are. */
  reach: number;
  leg: number;
}

const SLIM: Fit = { chest: 1, hips: 1, arm: 1, reach: 0, leg: 1 };
const FITS: Readonly<Record<CharacterId, Fit>> = {
  tiger: SLIM,
  lion: SLIM,
  alien: { ...SLIM, chest: 0.95, hips: 0.95 },
  dragon: SLIM,
  dog: SLIM,
  robot: { chest: 1.08, hips: 1.16, arm: 1.12, reach: 0, leg: 1.02 },
  rhino: { chest: 1.18, hips: 1.19, arm: 1.24, reach: 0, leg: 1.28 },
  cat: { chest: 0.92, hips: 0.94, arm: 0.92, reach: 0, leg: 0.9 },
  panda: { chest: 1.08, hips: 1.18, arm: 1.16, reach: 0, leg: 1.14 },
  gorilla: { chest: 1.27, hips: 1.08, arm: 1.3, reach: 0.06, leg: 1.2 },
};

const METALS = {
  1: { plate: 0xb4bcc8, dark: 0x5b6474, trim: 0xe4e9f0 },
  2: { plate: 0xe0a530, dark: 0x7d4a16, trim: 0xf7e2a4 },
} as const;

const metal = (lumps: Lump[], detail = 0.022): Piece => ({ hair: METAL, detail, lumps: lumps.map((lump) => ({ melt: 0.008, ...lump })) });

/** A round shield with the colours of the team, on the outside of the left arm. */
function shield(at: [number, number, number], slot: PlayerSlot): Piece[] {
  const { main, bright } = TEAM[slot];
  const { plate, trim } = METALS[2];
  // It is modelled lying on its back, with the front up, and turned as a whole.
  const turn: [number, number, number] = [-0.35, 0.75, 0];
  const on = (size: [number, number, number], color: number, melt = 0.006): Lump => ({ far: egg(at, size, turn), color, melt });
  return [
    metal([on([0.245, 0.245, 0.045], plate)], 0.024),
    metal([on([0.205, 0.205, 0.056], main), { far: slab(at, [0.05, 0.36, 0.118], 0.012, turn), color: bright }, { far: slab(at, [0.36, 0.05, 0.118], 0.012, turn), color: bright }, on([0.07, 0.07, 0.082], trim)], 0.02),
  ];
}

/**
 * Dresses a character. Every piece hangs on the part of the body it belongs to, so
 * it moves along. Returns the pieces, to be taken off again.
 */
export function buildArmor(id: CharacterId, slot: PlayerSlot, level: Exclude<ArmorLevel, 0>, rig: CharacterRig, material: Material): Group[] {
  const fit = FITS[id];
  const { plate, dark, trim } = METALS[level];
  const { main, bright } = TEAM[slot];
  const isBest = level === 2;
  const pieces: Group[] = [];
  const wear = (part: Group, shapes: () => Piece[]): void => {
    const node = new Group();
    const mesh = new Mesh(shaped(`${id} ${slot} armor ${level} ${pieces.length}`, shapes).skin, material);
    mesh.castShadow = mesh.receiveShadow = true;
    node.add(mesh);
    part.add(node);
    pieces.push(node);
  };

  const body: TrunkLook = { color: plate, chest: fit.chest, hips: fit.hips };
  const front = 0.152 * fit.chest + 0.042;
  wear(rig.torso, () => [
    // A breastplate with a ridge, and bands below it that slide over each other.
    { ...garment(body, plate, { from: 0.135, to: 0.325, loose: 0.036 }), hair: METAL, detail: 0.026 },
    { ...garment(body, dark, { from: 0.085, to: 0.15, loose: 0.03 }), hair: METAL, detail: 0.024 },
    { ...garment(body, plate, { from: 0.02, to: 0.095, loose: 0.037 }), hair: METAL, detail: 0.024 },
    metal([{ far: limb([0, 0.15, front - 0.004], [0, 0.31, front - 0.02], 0.014), color: trim }, { far: mirrored(limb([0, 0.15, front - 0.004], [0.11 * fit.chest, 0.185, front - 0.026], 0.011)), color: trim }], 0.016),
    metal([{ far: egg([0, 0.245, front + 0.008], [0.042, 0.042, 0.018]), color: trim }, { far: egg([0, 0.245, front + 0.017], [0.029, 0.029, 0.016]), color: isBest ? main : bright, melt: 0.002 }], 0.013),
  ]);
  rig.arms.forEach((arm, i) => {
    const side: Side = i === 0 ? 1 : -1;
    const look: ArmLook = { color: plate, thick: fit.arm, reach: fit.reach };
    const s = fit.arm;
    const wrist = -0.17 - fit.reach;
    wear(arm, () => [
      // Three plates on the shoulder, each one over the next.
      { hair: METAL, detail: 0.022, cut: (_x, y) => -0.055 - y, lumps: [{ far: egg([side * 0.03 * s, -0.03, 0], [0.112 * s, 0.1, 0.115 * s]), color: main }] },
      { hair: METAL, detail: 0.022, cut: (_x, y) => -0.022 - y, lumps: [{ far: egg([side * 0.032 * s, -0.012, 0], [0.12 * s, 0.1, 0.123 * s]), color: plate }] },
      { hair: METAL, detail: 0.022, cut: (_x, y) => 0.02 - y, lumps: [{ far: egg([side * 0.03 * s, 0.01, 0], [0.108 * s, 0.092, 0.11 * s]), color: isBest ? trim : plate }] },
      ...(isBest ? [metal([{ far: limb([side * 0.09 * s, 0.07, 0], [side * 0.16 * s, 0.17, 0], 0.03, 0.005), color: trim }], 0.018)] : []),
      { ...sleeve(side, look, plate, wrist - 0.035, wrist + 0.045, 0.026, METAL), detail: 0.022 },
      { ...sleeve(side, look, dark, wrist - 0.048, wrist - 0.03, 0.03, METAL), detail: 0.016 },
      ...(isBest && side === 1 ? shield([0.17 + 0.02 * s, wrist + 0.02, 0.085], slot) : []),
    ]);
  });
  const look: LegLook = { color: plate, thick: fit.leg };
  for (const leg of rig.legs) {
    wear(leg, () => [
      { ...trousers(look, plate, -0.175, 0.03, METAL), detail: 0.024, cut: (_x, y) => Math.max(-0.175 - y, y + 0.075) },
      metal([{ far: egg([0, -0.095, 0.075 * fit.leg + 0.02], [0.042, 0.042, 0.024]), color: trim }, { far: ring([0, -0.178, 0], 0.064 * fit.leg + 0.022, 0.011), color: dark }], 0.017),
    ]);
  }
  return pieces;
}
