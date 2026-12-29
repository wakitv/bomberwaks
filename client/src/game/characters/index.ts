import { MeshBasicMaterial, type Material } from 'three';
import type { CharacterId, PlayerSlot } from '@bomberwaks/shared';
import { alien } from './alien';
import { buildArmor } from './armor';
import { cat } from './cat';
import { dog } from './dog';
import { dragon } from './dragon';
import { gorilla } from './gorilla';
import { lion } from './lion';
import { panda } from './panda';
import { rhino } from './rhino';
import { Builder, prepare, type CharacterRig } from './rig';
import { robot } from './robot';
import { tiger } from './tiger';

export { BODY_CENTER, type CharacterRig } from './rig';

const BUILDERS: Record<CharacterId, (builder: Builder) => CharacterRig> = {
  tiger,
  lion,
  alien,
  dragon,
  dog,
  robot,
  rhino,
  cat,
  panda,
  gorilla,
};

/** Builds a character in the colours of the player's team. */
export function buildCharacter(id: CharacterId, slot: PlayerSlot, material: Material, fur: Material): CharacterRig {
  return BUILDERS[id](new Builder(id, slot, material, fur));
}

const blank = new MeshBasicMaterial();
const wanted = new Map<string, () => void>();

/** Has everything about a character modelled bit by bit before it is needed, or the game would stop for a moment. */
export function makeSoon(id: CharacterId, slot: PlayerSlot): void {
  wanted.set(`${id} ${slot}`, () => {
    const rig = buildCharacter(id, slot, blank, blank);
    for (const level of [1, 2] as const) buildArmor(id, slot, level, rig, blank);
  });
}

/** Whether all parts of a character are there. If not, makes some of them, for about so many milliseconds. */
export const isReady = (id: CharacterId, slot: PlayerSlot, forMs: number): boolean => prepare(() => buildCharacter(id, slot, blank, blank), forMs);

/** Goes on with whatever will be needed soon. Call once per frame. */
export function workAhead(forMs: number): void {
  const [next] = wanted;
  if (next && prepare(next[1], forMs)) wanted.delete(next[0]);
}
