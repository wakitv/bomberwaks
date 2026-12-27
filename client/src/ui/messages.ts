import type { GameMode, RoomClosedReason } from '@bomberwaks/shared';
import type { Refusal, RequestError } from '../multiplayer/Connection';

/** What the modes are called on every screen. */
export const MODE_NAMES: Readonly<Record<GameMode, string>> = { duel: '1 vs 1', squad: '1 vs 3' };

/** "Ana", "Ana and Ben", or "Ana, Ben and Cy". */
export const listed = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

export const REQUEST_ERRORS: Record<RequestError, string> = {
  'bad-request': 'That did not work. Please try again.',
  'rate-limited': 'Too many tries. Wait a few seconds, then try again.',
  'server-full': 'All rooms are taken right now. Try again in a minute.',
  'room-not-found': 'No open room has this code. Check it and try again.',
  'room-full': 'This room is full.',
  'match-in-progress': 'This room is in the middle of a match.',
  'already-in-room': 'You are already in a room.',
  'not-in-room': 'This room is no longer open.',
  'wrong-phase': 'That is not possible right now.',
  'invite-over': 'Someone else was faster, or the search has ended.',
  internal: 'Something went wrong on the server. Please try again.',
  offline: 'The server did not answer. Try again in a moment.',
};

export const ROOM_CLOSED: Record<RoomClosedReason, string> = {
  expired: 'The room was closed because nobody used it for a while.',
  'rematch-declined': 'Not everyone accepted the rematch, so you are back in the main menu.',
  'server-shutdown': 'The server is restarting. You can play again in a minute.',
  'server-full': 'All rooms are taken right now. Try again in a minute.',
};

/** What is left of the time to come back after a lost connection. */
export function timeToReturn(isInMatch: boolean, ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  if (seconds <= 0) return 'It may be too late by now, but we keep trying.';
  const time = `${seconds} more ${seconds === 1 ? 'second' : 'seconds'}`;
  return isInMatch ? `You have ${time} to come back.` : `Your place is kept for ${time}.`;
}

export const REFUSALS: Record<Refusal, string> = {
  'protocol-mismatch': 'There is a newer version of the game. Reload the page to get it.',
  'too-many-connections': 'Too many connections from your network. Trying again shortly.',
  'server-full': 'The server is full. Trying again shortly.',
  'unknown-address': 'The game server does not accept players from this address. See the README.',
};
