import { MAX_NAME_LENGTH, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from './constants';
import type { InputCommand } from './movement';
import {
  Dir,
  type BlastState,
  type BombState,
  type MatchResult,
  type MatchState,
  type MotionWire,
  type Pair,
  type PlayerSlot,
  type PlayerStats,
  type PowerUpState,
  type SeriesScore,
} from './types';

export type ErrorCode =
  | 'bad-request'
  | 'rate-limited'
  | 'server-full'
  | 'room-not-found'
  | 'room-full'
  | 'match-in-progress'
  | 'already-in-room'
  | 'not-in-room'
  | 'not-host'
  | 'not-everyone-ready'
  | 'wrong-phase'
  | 'internal';

export type Reply<T> = { ok: true; data: T } | { ok: false; error: ErrorCode };
export type Ack<T> = (reply: Reply<T>) => void;

/** Reasons the server refuses a connection outright. Sent as the error message. */
export type ConnectRefusal = 'protocol-mismatch' | 'too-many-connections' | 'server-full';

/** Sent with every connection attempt, including automatic reconnects. */
export interface HandshakeAuth {
  protocol: number;
  name: string;
  /** Proves this browser owns an earlier session. Never shown to other players. */
  token: string | null;
}

export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'paused' | 'results';

export interface MemberView {
  playerId: string;
  slot: PlayerSlot;
  name: string;
  isHost: boolean;
  ready: boolean;
  online: boolean;
  wantsRematch: boolean;
}

export interface PauseView {
  /** Players the match is waiting for. Empty once everyone is back. */
  waitingFor: PlayerSlot[];
  /** Server time at which the first missing player forfeits. */
  forfeitAt: number | null;
  /** Server time at which play continues, once everyone is back. */
  resumesAt: number | null;
}

/** The whole room, sent whenever anything in it changes. */
export interface RoomView {
  code: string;
  kind: 'private' | 'quick';
  phase: RoomPhase;
  members: Pair<MemberView | null>;
  series: SeriesScore;
  /** Server time at which play starts. Set during the countdown. */
  countdownEndsAt: number | null;
  pause: PauseView | null;
}

export type RoomClosedReason = 'expired' | 'server-shutdown' | 'server-full';

export type GameEvent =
  | { type: 'bomb-placed'; bomb: BombState }
  /** Every bomb that went off this tick, including chain reactions. */
  | { type: 'explosion'; blasts: BlastState[]; crates: number[] }
  | { type: 'power-up-spawned'; powerUp: PowerUpState; fromPad: boolean }
  | { type: 'power-up-collected'; id: number; slot: PlayerSlot }
  | { type: 'power-up-burned'; id: number }
  | { type: 'player-hurt'; slot: PlayerSlot; by: PlayerSlot }
  | { type: 'shield-broken'; slot: PlayerSlot }
  | { type: 'player-eliminated'; slot: PlayerSlot; by: PlayerSlot };

export interface Snapshot {
  tick: number;
  motion: Pair<MotionWire>;
  /** Only the players whose stats changed since the last snapshot. */
  stats?: Pair<PlayerStats | null>;
  events?: GameEvent[];
}

export interface SessionReady {
  playerId: string;
  name: string;
  /** Only sent when a new session is created. */
  token: string | null;
  serverTime: number;
  playersOnline: number;
  /** What this player was in the middle of, if they are reconnecting. */
  room: RoomView | null;
  match: MatchState | null;
  result: MatchResult | null;
}

/** seq, dir, alt, bomb */
export type InputWire = [number, Dir, Dir, 0 | 1];

export interface ClientToServerEvents {
  'profile:rename': (payload: { name: string }, ack: Ack<{ name: string }>) => void;
  'room:create': (ack: Ack<RoomView>) => void;
  'room:join': (payload: { code: string }, ack: Ack<RoomView>) => void;
  'room:leave': (ack: Ack<null>) => void;
  'room:ready': (payload: { ready: boolean }, ack: Ack<null>) => void;
  'room:start': (ack: Ack<null>) => void;
  /** Go from the result screen back to the lobby. */
  'room:return': (ack: Ack<null>) => void;
  'queue:join': (ack: Ack<null>) => void;
  'queue:leave': (ack: Ack<null>) => void;
  'match:input': (input: InputWire) => void;
  'match:rematch': (payload: { want: boolean }, ack: Ack<null>) => void;
  'net:ping': (ack: (reply: { serverTime: number; playersOnline: number }) => void) => void;
}

export interface ServerToClientEvents {
  'session:ready': (payload: SessionReady) => void;
  /** The same session was opened somewhere else, for example in a duplicated tab. */
  'session:replaced': () => void;
  'room:state': (room: RoomView) => void;
  'room:closed': (payload: { reason: RoomClosedReason }) => void;
  'match:start': (match: MatchState) => void;
  'match:snapshot': (snapshot: Snapshot) => void;
  'match:end': (result: MatchResult) => void;
}

/* ---------------------------------------------------------------- validation */

const isDir = (value: unknown): value is Dir =>
  typeof value === 'number' && Number.isInteger(value) && value >= Dir.None && value <= Dir.Right;

/** Returns null for anything that is not a well-formed input. */
export function parseInput(value: unknown): InputCommand | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  const [seq, dir, alt, bomb] = value as unknown[];
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) return null;
  if (!isDir(dir) || !isDir(alt)) return null;
  if (bomb !== 0 && bomb !== 1) return null;
  return { seq, dir, alt, bomb: bomb === 1 };
}

export function encodeInput(command: InputCommand): InputWire {
  return [command.seq, command.dir, command.alt, command.bomb ? 1 : 0];
}

/** Trims, removes control and invisible characters, and limits the length. */
export function cleanName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const visible = value
    .slice(0, 200)
    .normalize('NFC')
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return [...visible].slice(0, MAX_NAME_LENGTH).join('').trim();
}

const CODE_PATTERN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

/** Accepts lower case, spaces and dashes. Returns null if it cannot be a room code. */
export function parseRoomCode(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 32) return null;
  const code = value.toUpperCase().replace(/[\s-]/g, '');
  return CODE_PATTERN.test(code) ? code : null;
}
