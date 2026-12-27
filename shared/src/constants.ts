/** Bump whenever client and server can no longer understand each other. */
export const PROTOCOL_VERSION = 2;

/** Server simulation rate. Clients sample input at the same rate. */
export const TICK_RATE = 30;
export const TICK_MS = 1000 / TICK_RATE;
export const ticksIn = (ms: number): number => Math.round(ms / TICK_MS);

export const GRID_COLS = 13;
export const GRID_ROWS = 11;

export const ROOM_CODE_LENGTH = 6;
/** No I, L, O, 0 or 1, so a code can be read out loud without mistakes. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const MAX_NAME_LENGTH = 14;

/**
 * Positions are rounded to 1/1024 of a tile after every step. That fraction is
 * exact in binary, so the client's prediction and the server's simulation stay
 * bit-for-bit identical, and positions travel as small integers.
 */
export const POSITION_SCALE = 1024;
