import { DEFAULT_RULES, type CharacterId } from '@bomberwaks/shared';
import type { IconName } from './icons';

/** How a character is introduced to the players. */
export interface Role {
  name: string;
  /** Who they are, in a few words. */
  title: string;
  ability: { name: string; text: string; icon: IconName };
}

const { abilities, breathMs } = DEFAULT_RULES;
const seconds = (ms: number): string => `${ms / 1000} ${ms === 1000 ? 'second' : 'seconds'}`;
const role = (name: string, title: string, ability: string, icon: IconName, text: string): Role => ({ name, title, ability: { name: ability, text, icon } });

/** The numbers come from the rules, so that nobody is promised anything else than what they get. */
export const CAST: Readonly<Record<CharacterId, Role>> = {
  tiger: role('Tiger', 'The martial artist', 'Sprint', 'sprint', `Runs much faster for ${seconds(abilities.tiger.activeMs)}.`),
  lion: role('Lion', 'The king', 'Roar', 'roar', `Blows out every bomb within ${abilities.lion.reach} tiles.`),
  alien: role('Alien', 'The visitor', 'Beam', 'beam', `Jumps up to ${abilities.alien.reach} tiles ahead, through anything.`),
  dragon: role('Dragon', 'The firestarter', 'Fire breath', 'breath', `Sets the ${abilities.dragon.reach} tiles ahead on fire for ${seconds(breathMs)}.`),
  dog: role('Dog', 'The best friend', 'Dig', 'dig', 'Digs up a power-up.'),
  robot: role('Robot', 'The machine', 'Remote control', 'remote', 'Sets off all of its own bombs.'),
  rhino: role('Rhino', 'The heavyweight', 'Charge', 'charge', `Storms ${abilities.rhino.reach} tiles ahead, through crates and fire.`),
  cat: role('Cat', 'The masked hero', 'Nine lives', 'dodge', `Nothing can hurt it for ${seconds(abilities.cat.activeMs)}.`),
  panda: role('Panda', 'The DJ', 'Slow beat', 'beat', `Slows everyone else down for ${seconds(abilities.panda.activeMs)}, up to ${abilities.panda.reach} tiles away.`),
  gorilla: role('Gorilla', 'The champion', 'Bomb toss', 'toss', `Throws a bomb up to ${abilities.gorilla.reach} tiles ahead, over anything.`),
};

export const cooldownText = (id: CharacterId): string => `Ready again after ${seconds(abilities[id].cooldownMs)}.`;
