import { parseCharacter } from './characters';
import { MAX_NAME_LENGTH, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from './constants';
import type { GameMode } from './modes';
import type { InputCommand } from './movement';
import {
  Dir,
  type BlastState,
  type BombState,
  type GridPos,
  type MatchResult,
  type MatchState,
  type MotionWire,
  type PerPlayer,
  type PlayerSlot,
  type PlayerStats,
  type PowerUpKind,
  type PowerUpState,
  type Profile,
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
  | 'wrong-phase'
  | 'invite-over'
  | 'internal';

export type Reply<T> = { ok: true; data: T } | { ok: false; error: ErrorCode };
export type Ack<T> = (reply: Reply<T>) => void;

/** Reasons the server refuses a connection outright. Sent as the error message. */
export type ConnectRefusal = 'protocol-mismatch' | 'too-many-connections' | 'server-full';

/** What a browser says about who is playing. */
export interface Identity extends Profile {
  /** A secret of this browser. It tells the server whose record a match belongs to, and nobody else ever sees it. */
  account: string;
}

/** Sent with every connection attempt, including automatic reconnects. */
export interface HandshakeAuth extends Identity {
  protocol: number;
  /** Proves this browser owns an earlier session. Never shown to other players. */
  token: string | null;
}

export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'paused' | 'results';

export interface MemberView extends Profile {
  playerId: string;
  slot: PlayerSlot;
  /** The server plays for them. */
  isBot: boolean;
  isHost: boolean;
  ready: boolean;
  online: boolean;
  wantsRematch: boolean;
  /** How long this player may stay away, if the connection is lost now. */
  graceMs: number;
}

export interface PauseView {
  /** Players the match is waiting for. Empty once nobody is awaited any more. */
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
  mode: GameMode;
  phase: RoomPhase;
  /** As many places as the mode has. null is a place that nobody has taken. */
  members: PerPlayer<MemberView | null>;
  series: SeriesScore;
  /** Server time at which play starts. Set during the countdown. */
  countdownEndsAt: number | null;
  pause: PauseView | null;
  /** Server time until which everyone has to accept a rematch. Set as soon as someone wants one. */
  rematchEndsAt: number | null;
}

export type RoomClosedReason = 'expired' | 'rematch-declined' | 'server-shutdown' | 'server-full';

export type GameEvent =
  | { type: 'bomb-placed'; bomb: BombState }
  /** Someone starts to use their ability. */
  | { type: 'ability-used'; slot: PlayerSlot }
  /** The lion has roared. These bombs will never go off. */
  | { type: 'bombs-blown-out'; ids: number[] }
  /** The robot has pressed the button. All of these go off together. */
  | { type: 'bombs-set-off'; ids: number[]; detonatesAt: number }
  /** The gorilla has thrown a bomb, maybe one that was there before. */
  | { type: 'bomb-thrown'; bomb: BombState; from: GridPos }
  /** The rhino came through. */
  | { type: 'crate-smashed'; slot: PlayerSlot; index: number }
  /** Every bomb that went off this tick, including chain reactions. */
  | { type: 'explosion'; blasts: BlastState[]; crates: number[] }
  | { type: 'power-up-spawned'; powerUp: PowerUpState; fromPad: boolean }
  | { type: 'power-up-collected'; id: number; kind: PowerUpKind; slot: PlayerSlot }
  | { type: 'power-up-burned'; id: number }
  | { type: 'player-hurt'; slot: PlayerSlot; by: PlayerSlot }
  | { type: 'shield-broken'; slot: PlayerSlot }
  | { type: 'player-eliminated'; slot: PlayerSlot; by: PlayerSlot }
  /** Gone for good, while the others play on. */
  | { type: 'player-left'; slot: PlayerSlot };

export interface Snapshot {
  tick: number;
  motion: PerPlayer<MotionWire>;
  /** Only the players whose stats changed since the last snapshot. */
  stats?: PerPlayer<PlayerStats | null>;
  events?: GameEvent[];
}

export interface SessionReady {
  playerId: string;
  /** Only sent when a new session is created. */
  token: string | null;
  serverTime: number;
  playersOnline: number;
  /** What this player was in the middle of, if they are reconnecting. */
  room: RoomView | null;
  match: MatchState | null;
  result: MatchResult | null;
}

/** A line of the leaderboard that all players share. There is one for each mode. */
export interface RankingLine extends Profile {
  rank: number;
  isBot: boolean;
  /** The scores of all their matches, added up. The list is in this order. */
  score: number;
  /** The highest score in a single match. */
  best: number;
  wins: number;
  matches: number;
}

export interface RankingView {
  mode: GameMode;
  /** The best players, the very best first. */
  top: RankingLine[];
  /** Where the player who asks stands. null until they have finished a match in this mode. */
  me: RankingLine | null;
  /** How many players have finished a match, including bots. */
  total: number;
  /** Without a database, the server forgets everything when it stops. */
  isKept: boolean;
  /** Not yet, for as long as the server could not read what its database remembers. */
  isComplete: boolean;
}

/** How a search for opponents is going. */
export interface SearchView {
  mode: GameMode;
  /** Everyone who is waiting for the same match, and how many it takes. */
  waiting: number;
  needed: number;
  /** Server time at which the search began. */
  since: number;
  /**
   * Server time from which on a player may ask for bots, and at which they come anyway.
   * They come before they are offered if nobody else is online.
   */
  offerAt: number;
  fillAt: number;
  /** How many people who are online are being asked right now whether they want to join. */
  asked: number;
}

/** Someone looks for a quick match, and asks whoever is online and not playing. */
export interface InviteView {
  mode: GameMode;
  /** Who asks. */
  name: string;
  /** Server time until which it can be accepted. */
  endsAt: number;
}

/** seq, dir, alt, bomb, ability */
export type InputWire = [number, Dir, Dir, 0 | 1, 0 | 1];

export interface ClientToServerEvents {
  'profile:update': (payload: Identity, ack: Ack<null>) => void;
  'room:create': (payload: { mode: GameMode }, ack: Ack<RoomView>) => void;
  'room:join': (payload: { code: string }, ack: Ack<RoomView>) => void;
  'room:leave': (ack: Ack<null>) => void;
  /** The match starts as soon as every place is taken and everyone is ready. */
  'room:ready': (payload: { ready: boolean }, ack: Ack<null>) => void;
  /** Go from the result screen back to the lobby. */
  'room:return': (ack: Ack<null>) => void;
  'queue:join': (payload: { mode: GameMode }, ack: Ack<SearchView>) => void;
  /** Take bots for the places that are still open, and start. Only possible once they have been offered. */
  'queue:bots': (ack: Ack<null>) => void;
  'queue:leave': (ack: Ack<null>) => void;
  /** Only possible while there is an invitation to this mode. The match starts as soon as there are enough players. */
  'queue:accept': (payload: { mode: GameMode }, ack: Ack<SearchView>) => void;
  'queue:decline': (ack: Ack<null>) => void;
  'match:input': (input: InputWire) => void;
  'match:rematch': (payload: { want: boolean }, ack: Ack<null>) => void;
  'ranking:get': (payload: { mode: GameMode }, ack: Ack<RankingView>) => void;
  'net:ping': (ack: (reply: { serverTime: number; playersOnline: number }) => void) => void;
}

export interface ServerToClientEvents {
  'session:ready': (payload: SessionReady) => void;
  /** The same session was opened somewhere else, for example in a duplicated tab. */
  'session:replaced': () => void;
  'queue:state': (search: SearchView) => void;
  /** `null` takes the last one back. */
  'queue:invite': (invite: InviteView | null) => void;
  'room:state': (room: RoomView) => void;
  'room:closed': (payload: { reason: RoomClosedReason }) => void;
  'match:start': (match: MatchState) => void;
  'match:snapshot': (snapshot: Snapshot) => void;
  'match:end': (result: MatchResult) => void;
}

/* ---------------------------------------------------------------- validation */

const isDir = (value: unknown): value is Dir =>
  typeof value === 'number' && Number.isInteger(value) && value >= Dir.None && value <= Dir.Right;

const isBit = (value: unknown): value is 0 | 1 => value === 0 || value === 1;

/** Returns null for anything that is not a well-formed input. */
export function parseInput(value: unknown): InputCommand | null {
  if (!Array.isArray(value) || value.length !== 5) return null;
  const [seq, dir, alt, bomb, ability] = value as unknown[];
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) return null;
  if (!isDir(dir) || !isDir(alt)) return null;
  if (!isBit(bomb) || !isBit(ability)) return null;
  return { seq, dir, alt, bomb: bomb === 1, ability: ability === 1 };
}

export function encodeInput(command: InputCommand): InputWire {
  return [command.seq, command.dir, command.alt, command.bomb ? 1 : 0, command.ability ? 1 : 0];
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

/** Reads what a client says about its player. Whatever makes no sense is left out. */
export function parseProfile(value: unknown): Partial<Profile> {
  const { name, character } = (value ?? {}) as Record<keyof Profile, unknown>;
  const [clean, known] = [cleanName(name), parseCharacter(character)];
  return { ...(clean && { name: clean }), ...(known && { character: known }) };
}

/** Returns null for anything that cannot be the secret of an account. */
export function parseAccount(value: unknown): string | null {
  return typeof value === 'string' && /^[\w-]{12,64}$/.test(value) ? value : null;
}

const CODE_PATTERN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

/** Accepts lower case, spaces and dashes. Returns null if it cannot be a room code. */
export function parseRoomCode(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 32) return null;
  const code = value.toUpperCase().replace(/[\s-]/g, '');
  return CODE_PATTERN.test(code) ? code : null;
}
