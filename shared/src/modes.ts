import type { GameRules } from './rules';
import type { GridSize, PlayerSlot } from './types';

/** 'duel' is one against one. In a 'squad', four play, and everyone is on their own. */
export type GameMode = 'duel' | 'squad';

export interface ModeInfo extends GridSize {
  players: 2 | 4;
  /** How long a match lasts, compared to a duel. */
  duration: number;
}

/** In both modes there is the same amount of room for everyone. */
export const MODES: Readonly<Record<GameMode, ModeInfo>> = {
  duel: { players: 2, cols: 13, rows: 11, duration: 1 },
  squad: { players: 4, cols: 19, rows: 15, duration: 4 / 3 },
};

/** Every mode has its own number of players. */
export const modeOf = (players: readonly unknown[]): GameMode => (players.length === MODES.squad.players ? 'squad' : 'duel');

/** Returns null for anything that is not a mode. */
export function parseMode(value: unknown): GameMode | null {
  return value === 'duel' || value === 'squad' ? value : null;
}

/** The places in a match or in a room, given everyone or everything in them. */
export const slotsOf = (places: readonly unknown[]): PlayerSlot[] => places.map((_, slot) => slot as PlayerSlot);

export function rulesFor(mode: GameMode, rules: GameRules): GameRules {
  return { ...rules, matchMs: Math.round(rules.matchMs * MODES[mode].duration) };
}
