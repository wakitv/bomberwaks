import { DEFAULT_RULES, type PlayerStats } from '@bomberwaks/shared';

/*
 * How strong bombs and players look. All of this is only for the eye: the rules
 * know nothing about it, and armor protects nobody.
 */

/** The colours of a blast. A Starburst always has its own. */
export type FireKind = 'plain' | 'green' | 'blue' | 'special';

/** The reach at which fire changes its colour, in tiles. */
export const GREEN_FROM = 4;
export const BLUE_FROM = 6;

export const fireKind = ({ range, special }: { range: number; special: boolean }): FireKind =>
  special ? 'special' : range >= BLUE_FROM ? 'blue' : range >= GREEN_FROM ? 'green' : 'plain';

/** 0: none, 1: steel, 2: gold and a shield. */
export type ArmorLevel = 0 | 1 | 2;

/** This many lasting power-ups make someone put on armor, and take up a shield. */
export const ARMOR_FROM = 4;
export const SHIELD_FROM = 8;

type Upgrades = Pick<PlayerStats, 'maxBombs' | 'range' | 'speedLevel'>;

export function armorOf({ maxBombs, range, speedLevel }: Upgrades, { startingBombs, startingRange } = DEFAULT_RULES): ArmorLevel {
  const upgrades = maxBombs - startingBombs + (range - startingRange) + speedLevel;
  return upgrades >= SHIELD_FROM ? 2 : upgrades >= ARMOR_FROM ? 1 : 0;
}
