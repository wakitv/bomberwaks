import { randomInt } from 'node:crypto';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type GameMode,
  type InputCommand,
  type MatchResult,
  type Reply,
  type RoomClosedReason,
  type RoomView,
} from '@bomberwaks/shared';
import { GameRoom } from './GameRoom';
import type { BotRoster } from './bot/BotRoster';
import type { ServerConfig } from './config';
import { log } from './logger';
import { fail, type Guest, type RoomChannel } from './types';

export interface RoomManagerHooks {
  /** Opens a private line to everyone in a room. */
  channel(code: string): RoomChannel;
  /** A player is no longer in a room, whatever the reason. */
  onLeft(playerId: string, code: string): void;
  onClosed(playerIds: string[], code: string, reason: RoomClosedReason): void;
  onMatchEnd(mode: GameMode, result: MatchResult, accounts: readonly (string | null)[]): void;
}

/** Creates and closes rooms, and knows which player is in which room. */
export class RoomManager {
  private readonly rooms = new Map<string, GameRoom>();
  private readonly roomByPlayer = new Map<string, GameRoom>();

  constructor(
    private readonly config: ServerConfig,
    private readonly hooks: RoomManagerHooks,
    private readonly roster: BotRoster,
  ) {}

  get count(): number {
    return this.rooms.size;
  }

  get isFull(): boolean {
    return this.rooms.size >= this.config.maxRooms;
  }

  /** Nobody can play in two rooms at once, and that goes for bots as well. */
  private get busyBots(): Set<string> {
    return new Set([...this.rooms.values()].flatMap(({ botNames }) => botNames));
  }

  roomOf(playerId: string): GameRoom | undefined {
    return this.roomByPlayer.get(playerId);
  }

  create(playerId: string, guest: Guest, kind: RoomView['kind'], mode: GameMode, now = Date.now()): Reply<RoomView> {
    if (this.roomByPlayer.has(playerId)) return fail('already-in-room');
    if (this.isFull) return fail('server-full');
    const code = this.newCode();
    const room = new GameRoom({
      code,
      kind,
      mode,
      config: this.config,
      channel: this.hooks.channel(code),
      now,
      onMatchEnd: (result, accounts) => {
        log.info('match ended', { room: code, mode, reason: result.reason, winner: result.winner, seconds: Math.round(result.durationMs / 1000) });
        this.hooks.onMatchEnd(mode, result, accounts);
      },
      onDropped: (id) => this.forget(id, room),
      onMatchBegin: (bots) => this.roster.countMatch(bots),
      inviteBot: (table, random) => this.roster.invite({ table, busy: this.busyBots }, random),
    });
    this.rooms.set(code, room);
    this.roomByPlayer.set(playerId, room);
    log.info('room opened', { room: code, kind, mode });
    return room.add(playerId, guest, now);
  }

  join(playerId: string, guest: Guest, code: string, now = Date.now()): Reply<RoomView> {
    if (this.roomByPlayer.has(playerId)) return fail('already-in-room');
    const room = this.rooms.get(code);
    if (!room) return fail('room-not-found');
    const reply = room.add(playerId, guest, now);
    if (reply.ok) this.roomByPlayer.set(playerId, room);
    return reply;
  }

  leave(playerId: string, now = Date.now()): Reply<null> {
    const room = this.roomByPlayer.get(playerId);
    if (!room) return fail('not-in-room');
    room.remove(playerId, now);
    this.forget(playerId, room);
    return { ok: true, data: null };
  }

  input(playerId: string, command: InputCommand, now = Date.now()): void {
    this.roomByPlayer.get(playerId)?.input(playerId, command, now);
  }

  /** Advances every room by one tick. A problem in one room never reaches the others. */
  tick(now = Date.now()): void {
    for (const room of this.rooms.values()) {
      try {
        room.tick(now);
        if (room.isDeclined(now)) this.close(room, 'rematch-declined');
        else if (room.isExpired(now)) this.close(room, 'expired');
      } catch (error) {
        log.error('room crashed and was closed', error, { room: room.code });
        this.close(room, 'expired');
      }
    }
  }

  closeAll(reason: RoomClosedReason): void {
    for (const room of [...this.rooms.values()]) this.close(room, reason);
  }

  private close(room: GameRoom, reason: RoomClosedReason): void {
    const { playerIds } = room;
    this.rooms.delete(room.code);
    for (const playerId of playerIds) this.roomByPlayer.delete(playerId);
    this.hooks.onClosed(playerIds, room.code, reason);
    log.info('room closed', { room: room.code, reason });
  }

  private forget(playerId: string, room: GameRoom): void {
    this.roomByPlayer.delete(playerId);
    this.hooks.onLeft(playerId, room.code);
    if (!room.isEmpty) return;
    this.rooms.delete(room.code);
    log.info('room closed', { room: room.code, reason: 'empty' });
  }

  private newCode(): string {
    for (;;) {
      const code = Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]).join('');
      if (!this.rooms.has(code)) return code;
    }
  }
}
