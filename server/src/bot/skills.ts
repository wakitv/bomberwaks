/** Everyone in the game meets the easy one. The others are there to try out the rules. */
export type Level = 'easy' | 'normal' | 'hard';

/**
 * How well a bot plays. Every bot follows the rules of the game, walks as fast as
 * a player and sees only what is on the screen. What differs is its head.
 */
export interface Skill {
  /** Time between two decisions, in milliseconds. */
  thinkMs: number;
  /** How long it takes to notice a bomb of someone else, in milliseconds. */
  reactionMs: number;
  /** The longest rest after placing a bomb and getting to safety, in milliseconds. */
  restMs: number;
  /** How close to a fire it dares to pass, in milliseconds. */
  care: number;
  /** Knows that one bomb sets off another. */
  seesChains: boolean;
  /** How much going after the opponent is worth to it. */
  aggression: number;
  /** Works out where the opponent can still run to, and takes that away. */
  setsTraps: boolean;
  /** Stays out of places where the opponent could lock it in. */
  avoidsTraps: boolean;
  /** How far off its judgement can be, from 0 to 1. */
  error: number;
  /** How often it takes the fire of a bomb for shorter than it will be, from 0 to 1. */
  careless: number;
  /** How often it leaves out a bomb that could hit a person, from 0 to 1. */
  mercy: number;
  /** How much it wants power-ups, compared to someone who wants to win. */
  greed: number;
  /** How often it thinks of its ability when that would be a good idea, from 0 to 1. */
  wit: number;
}

export const SKILLS: Readonly<Record<Level, Skill>> = {
  easy: {
    thinkMs: 550,
    reactionMs: 1000,
    restMs: 3200,
    care: 90,
    seesChains: false,
    aggression: 0.5,
    setsTraps: false,
    avoidsTraps: false,
    error: 0.8,
    careless: 0.4,
    mercy: 0.9,
    greed: 0.4,
    wit: 0.1,
  },
  normal: {
    thinkMs: 230,
    reactionMs: 380,
    restMs: 500,
    care: 80,
    seesChains: true,
    aggression: 0.8,
    setsTraps: true,
    avoidsTraps: false,
    error: 0.25,
    careless: 0.01,
    mercy: 0,
    greed: 1,
    wit: 0.5,
  },
  hard: {
    thinkMs: 100,
    reactionMs: 180,
    restMs: 0,
    care: 60,
    seesChains: true,
    aggression: 1.2,
    setsTraps: true,
    avoidsTraps: true,
    error: 0.06,
    careless: 0,
    mercy: 0,
    greed: 1,
    wit: 1,
  },
};
