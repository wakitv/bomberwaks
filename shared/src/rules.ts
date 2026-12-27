import type { CharacterId } from './characters';

/** The numbers behind the ability of a character. */
export interface AbilityRules {
  /** From one use to the next. */
  cooldownMs: number;
  /** How long it goes on, or how long the warning lasts. 0 if it is over at once. */
  activeMs: number;
  /** How far it reaches, in tiles. 0 if that does not matter. */
  reach: number;
}

/** Everything about a match that can be tuned. Durations are in milliseconds. */
export interface GameRules {
  startingLives: number;
  startingBombs: number;
  /** Tiles a blast reaches in each direction, not counting the centre. */
  startingRange: number;
  maxBombs: number;
  maxRange: number;

  /** Tiles per second. */
  baseSpeed: number;
  speedStep: number;
  maxSpeedLevel: number;

  fuseMs: number;
  blastMs: number;
  /** How long a player must stand in a blast before it hurts. Absorbs network delay. */
  hitGraceMs: number;
  /** Protection after losing a life. */
  hurtProtectionMs: number;

  shieldMs: number;
  /** Protection after a shield absorbs a hit. */
  shieldBreakProtectionMs: number;

  maxSpecialCharges: number;
  /** Extra reach of a Starburst bomb. */
  specialRangeBonus: number;

  abilities: Readonly<Record<CharacterId, AbilityRules>>;
  /** When everybody can use their ability for the first time. */
  firstAbilityMs: number;
  /** What a sprint adds, in tiles per second. */
  sprintBonus: number;
  /** The share of their speed that is left to a player who has been slowed down. */
  slowFactor: number;
  /** What ice and water make of the speed of everyone on them. */
  iceFactor: number;
  waterFactor: number;
  /** How much of its fuse a bomb has left after it was thrown. */
  tossFuseMs: number;
  /** How long the fire of a dragon burns. For that of a bomb, it is `blastMs`. */
  breathMs: number;

  /** When the centre pad first offers a power-up, and how long it takes to refill. */
  padFirstSpawnMs: number;
  padRespawnMs: number;

  countdownMs: number;
  matchMs: number;
  /**
   * Once only one player is left, blasts that are already burning may still catch
   * them for this long. If they do, the match is a draw.
   */
  drawWindowMs: number;
}

export const DEFAULT_RULES: Readonly<GameRules> = {
  startingLives: 3,
  startingBombs: 1,
  startingRange: 2,
  maxBombs: 6,
  maxRange: 7,

  baseSpeed: 3.6,
  speedStep: 0.45,
  maxSpeedLevel: 5,

  fuseMs: 3000,
  blastMs: 500,
  hitGraceMs: 100,
  hurtProtectionMs: 2500,

  shieldMs: 10_000,
  shieldBreakProtectionMs: 1000,

  maxSpecialCharges: 3,
  specialRangeBonus: 1,

  abilities: {
    /** Runs faster. */
    tiger: { cooldownMs: 7_000, activeMs: 3000, reach: 0 },
    /** Blows out all bombs nearby. */
    lion: { cooldownMs: 20_000, activeMs: 0, reach: 2 },
    /** Jumps ahead, through anything. */
    alien: { cooldownMs: 9_000, activeMs: 0, reach: 4 },
    /** Takes a deep breath, and then sets the tiles ahead on fire. */
    dragon: { cooldownMs: 5_000, activeMs: 600, reach: 4 },
    /** Digs up a power-up. */
    dog: { cooldownMs: 12_000, activeMs: 800, reach: 0 },
    /** Its bombs go off after this short time. */
    robot: { cooldownMs: 9_000, activeMs: 500, reach: 0 },
    /** Storms ahead, breaks the crates in the way, and does not mind the fire. */
    rhino: { cooldownMs: 6_000, activeMs: 400, reach: 4 },
    /** Nothing can hurt it. */
    cat: { cooldownMs: 35_000, activeMs: 1000, reach: 0 },
    /** Every opponent nearby walks slowly. */
    panda: { cooldownMs: 14_000, activeMs: 3500, reach: 6 },
    /** Throws a bomb ahead, over anything. */
    gorilla: { cooldownMs: 18_000, activeMs: 0, reach: 4 },
  },
  firstAbilityMs: 5000,
  sprintBonus: 2.2,
  slowFactor: 0.45,
  iceFactor: 1.5,
  waterFactor: 0.7,
  tossFuseMs: 1800,
  breathMs: 2500,

  padFirstSpawnMs: 25_000,
  padRespawnMs: 20_000,

  countdownMs: 4000,
  matchMs: 180_000,
  drawWindowMs: 200,
};

export function speedForLevel(rules: GameRules, level: number): number {
  return rules.baseSpeed + rules.speedStep * level;
}
