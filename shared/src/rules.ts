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

  /** When the centre pad first offers a power-up, and how long it takes to refill. */
  padFirstSpawnMs: number;
  padRespawnMs: number;

  countdownMs: number;
  matchMs: number;
  /**
   * After the first elimination, blasts that are already burning may still catch
   * the other player for this long. If they do, the match is a draw.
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

  padFirstSpawnMs: 25_000,
  padRespawnMs: 20_000,

  countdownMs: 4000,
  matchMs: 180_000,
  drawWindowMs: 200,
};

export function speedForLevel(rules: GameRules, level: number): number {
  return rules.baseSpeed + rules.speedStep * level;
}
