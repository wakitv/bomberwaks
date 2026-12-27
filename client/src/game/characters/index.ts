import type { Material } from 'three';
import type { CharacterId, PlayerSlot } from '@bomberwaks/shared';
import { alien } from './alien';
import { cat } from './cat';
import { dog } from './dog';
import { dragon } from './dragon';
import { gorilla } from './gorilla';
import { lion } from './lion';
import { panda } from './panda';
import { rhino } from './rhino';
import { Builder, type CharacterRig } from './rig';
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
export function buildCharacter(id: CharacterId, slot: PlayerSlot, material: Material): CharacterRig {
  return BUILDERS[id](new Builder(material, slot));
}
