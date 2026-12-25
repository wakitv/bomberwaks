import type { ConnectRefusal, RoomClosedReason } from '@bomberwaks/shared';
import type { RequestError } from '../multiplayer/Connection';

export const REQUEST_ERRORS: Record<RequestError, string> = {
  'bad-request': 'That did not work. Please try again.',
  'rate-limited': 'Too many tries. Wait a few seconds, then try again.',
  'server-full': 'All rooms are taken right now. Try again in a minute.',
  'room-not-found': 'No open room has this code. Check it and try again.',
  'room-full': 'This room already has two players.',
  'match-in-progress': 'This room is in the middle of a match.',
  'already-in-room': 'You are already in a room.',
  'not-in-room': 'This room is no longer open.',
  'not-host': 'Only the host can start the match.',
  'not-everyone-ready': 'Both players need to be ready first.',
  'wrong-phase': 'That is not possible right now.',
  internal: 'Something went wrong on the server. Please try again.',
  offline: 'The server did not answer. Try again in a moment.',
};

export const ROOM_CLOSED: Record<RoomClosedReason, string> = {
  expired: 'The room was closed because nobody used it for a while.',
  'server-shutdown': 'The server is restarting. You can play again in a minute.',
  'server-full': 'All rooms are taken right now. Try again in a minute.',
};

export const REFUSALS: Record<ConnectRefusal, string> = {
  'protocol-mismatch': 'There is a newer version of the game. Reload the page to get it.',
  'too-many-connections': 'Too many connections from your network. Trying again shortly.',
  'server-full': 'The server is full. Trying again shortly.',
};
