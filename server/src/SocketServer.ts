import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import {
  PROTOCOL_VERSION,
  parseInput,
  parseMode,
  parseProfile,
  parseRoomCode,
  type ClientToServerEvents,
  type ConnectRefusal,
  type GameMode,
  type Profile,
  type Reply,
  type ServerToClientEvents,
} from '@bomberwaks/shared';
import type { BotRoster } from './bot/BotRoster';
import type { ServerConfig } from './config';
import { Invitations } from './Invitations';
import { log } from './logger';
import type { Leaderboards } from './Leaderboards';
import { Matchmaking } from './Matchmaking';
import { KeyedRateLimiter, RateLimiter } from './RateLimiter';
import { RoomManager } from './RoomManager';
import { SessionStore, accountKey, type Session } from './SessionStore';
import { TickLoop } from './TickLoop';
import { fail, ok, type ClientEventName, type RoomChannel } from './types';

interface SocketData {
  session: Session;
  ip: string;
}

type NoEvents = Record<string, never>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, NoEvents, SocketData>;

const SWEEP_MS = 5000;
/** Input messages refused in a row before the connection is closed. */
const MAX_FLOOD = 300;

const modeIn = (payload: unknown): GameMode | null => parseMode((payload as { mode?: unknown } | null)?.mode);
const channelName = (code: string): string => `room:${code}`;

/** The network edge. Checks everything that comes in, and passes it to the right room. */
export class SocketServer {
  private readonly io: Server<ClientToServerEvents, ServerToClientEvents, NoEvents, SocketData>;
  private readonly sessions = new SessionStore();
  private readonly rooms: RoomManager;
  private readonly matchmaking: Matchmaking;
  private readonly invitations: Invitations;
  private readonly loop: TickLoop;
  private readonly sweeper: NodeJS.Timeout;
  private readonly connections = new Map<string, number>();
  private readonly connectLimit = new KeyedRateLimiter(30, 1);
  /** Guessing room codes is slow for one address, however many connections it opens. */
  private readonly joinLimit = new KeyedRateLimiter(15, 0.5);

  constructor(
    http: HttpServer,
    private readonly config: ServerConfig,
    private readonly leaderboards: Leaderboards,
    roster: BotRoster,
  ) {
    this.io = new Server(http, {
      cors: { origin: config.origins },
      // CORS headers do not cover WebSockets, so the origin is checked here as well.
      allowRequest: (request, done) => done(null, this.isAllowedOrigin(request)),
      serveClient: false,
      perMessageDeflate: false,
      maxHttpBufferSize: 4096,
      pingInterval: 5000,
      pingTimeout: 5000,
    });
    this.rooms = new RoomManager(config, {
      channel: (code) => this.openChannel(code),
      onLeft: (playerId, code) => this.socketOf(playerId)?.leave(channelName(code)),
      onClosed: (playerIds, code, reason) => {
        for (const playerId of playerIds) {
          const socket = this.socketOf(playerId);
          socket?.emit('room:closed', { reason });
          socket?.leave(channelName(code));
        }
      },
      onMatchEnd: (mode, result, accounts) => leaderboards.record(mode, result, accounts),
    }, roster);
    this.matchmaking = new Matchmaking({
      offerMs: config.botOfferMs,
      fillMs: config.botFillMs,
      aloneMs: config.botAloneMs,
      online: () => this.sessions.online,
      asked: (mode) => this.invitations.count(mode),
      onFound: (mode, playerIds, isAgreed) => this.bringTogether(mode, playerIds, isAgreed),
      onChange: (playerId, search) => this.socketOf(playerId)?.emit('queue:state', search),
    });
    this.invitations = new Invitations({
      lastMs: config.inviteMs,
      seekers: () => this.matchmaking.seekers,
      idle: () => this.sessions.playersOnline.filter((playerId) => !this.matchmaking.has(playerId) && (this.rooms.roomOf(playerId)?.isIdle ?? true)),
      onChange: (playerId, invitation) => {
        const name = invitation && this.sessions.find(invitation.from)?.name;
        this.socketOf(playerId)?.emit('queue:invite', name ? { mode: invitation.mode, name, endsAt: invitation.endsAt } : null);
      },
    });

    this.io.use((socket, next) => {
      const refusal = this.admit(socket);
      next(refusal ? new Error(refusal) : undefined);
    });
    this.io.on('connection', (socket) => this.welcome(socket));

    this.loop = new TickLoop(() => {
      this.matchmaking.tick(Date.now());
      this.invitations.tick(Date.now());
      this.rooms.tick();
    });
    this.loop.start();
    this.sweeper = setInterval(() => {
      this.sessions.sweep((playerId) => this.rooms.roomOf(playerId) !== undefined);
      this.connectLimit.sweep();
      this.joinLimit.sweep();
    }, SWEEP_MS);
  }

  get stats(): { players: number; rooms: number; waiting: number } {
    return { players: this.sessions.online, rooms: this.rooms.count, waiting: this.matchmaking.size };
  }

  /** Tells everyone the server is going away, then closes all connections. */
  async close(): Promise<void> {
    this.loop.stop();
    clearInterval(this.sweeper);
    this.rooms.closeAll('server-shutdown');
    await new Promise((done) => setTimeout(done, 150));
    await this.io.close();
  }

  /* ------------------------------------------------------------- connecting */

  private isAllowedOrigin(request: IncomingMessage): boolean {
    const { origin } = request.headers;
    // Browsers always send an origin with these requests. Tools and tests may not.
    if (this.config.origins === '*' || origin === undefined) return true;
    return this.config.origins.includes(origin);
  }

  private addressOf(socket: GameSocket): string {
    if (this.config.trustProxy) {
      const { headers } = socket.handshake;
      // Visitors can write anything into X-Forwarded-For before it reaches the proxy. Cloudflare,
      // which stands in front of Render, replaces its own header, so that one is worth more.
      const forwarded = headers['cf-connecting-ip'] ?? headers['x-forwarded-for'];
      const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
      if (first) return first;
    }
    return socket.handshake.address;
  }

  private admit(socket: GameSocket): ConnectRefusal | null {
    const ip = this.addressOf(socket);
    const auth = socket.handshake.auth as Record<string, unknown>;
    if (auth.protocol !== PROTOCOL_VERSION) return 'protocol-mismatch';
    if (!this.connectLimit.take(ip)) return 'too-many-connections';
    if ((this.connections.get(ip) ?? 0) >= this.config.maxConnectionsPerIp) return 'too-many-connections';
    socket.data.ip = ip;
    return null;
  }

  private welcome(socket: GameSocket): void {
    const { ip } = socket.data;
    this.connections.set(ip, (this.connections.get(ip) ?? 0) + 1);

    const auth = socket.handshake.auth as Record<string, unknown>;
    const profile = parseProfile(auth);
    const known = this.sessions.resume(auth.token);
    const { session, token } = known ? { session: known, token: null } : this.sessions.create(profile);
    // The player may have changed something while there was no connection.
    this.identify(session, profile, auth.account);
    socket.data.session = session;
    const { playerId } = session;

    const previous = this.socketOf(playerId);
    session.socketId = socket.id;
    if (previous) {
      previous.emit('session:replaced');
      previous.disconnect(true);
    }

    // A page that searches says so itself.
    this.matchmaking.interrupt(playerId, Date.now());
    const room = this.rooms.roomOf(playerId);
    // Before this socket joins the channel, so its first message is the welcome.
    room?.setProfile(playerId, session);
    room?.connectionRestored(playerId, Date.now());
    socket.emit('session:ready', {
      playerId,
      token,
      serverTime: Date.now(),
      playersOnline: this.sessions.online,
      room: room?.view() ?? null,
      match: room?.matchState ?? null,
      result: room?.result ?? null,
    });
    if (room) void socket.join(channelName(room.code));

    socket.on('disconnect', () => this.goodbye(socket));
    this.listen(socket);
  }

  /** Remembers what a page says about who is playing. */
  private identify(session: Session, profile: Partial<Profile>, account: unknown): void {
    Object.assign(session, profile, { account: accountKey(account) });
    this.leaderboards.rename(session.account, session.name);
  }

  private goodbye(socket: GameSocket): void {
    const { ip, session } = socket.data;
    const open = (this.connections.get(ip) ?? 1) - 1;
    if (open > 0) this.connections.set(ip, open);
    else this.connections.delete(ip);
    // A newer connection has already taken over this session.
    if (session.socketId !== socket.id) return;
    session.socketId = null;
    session.lastSeenAt = Date.now();
    this.matchmaking.interrupt(session.playerId, Date.now());
    this.rooms.roomOf(session.playerId)?.connectionLost(session.playerId, Date.now());
  }

  /* ----------------------------------------------------------------- events */

  private listen(socket: GameSocket): void {
    const { session, ip } = socket.data;
    const { playerId } = session;
    const actions = new RateLimiter(16, 4);
    const pings = new RateLimiter(6, 2);
    const looks = new RateLimiter(6, 0.5);
    // 30 a second is normal. The rest allows for bursts after a slow moment.
    const inputs = new RateLimiter(90, 40);
    let flood = 0;

    this.handle(socket, 'profile:update', actions, (payload) => {
      const profile = parseProfile(payload);
      if (!profile.name || !profile.character) return fail('bad-request');
      this.identify(session, profile, (payload as { account?: unknown }).account);
      this.rooms.roomOf(playerId)?.setProfile(playerId, session);
      return ok(null);
    });
    this.handle(socket, 'room:create', actions, (payload) => {
      const mode = modeIn(payload);
      if (!mode) return fail('bad-request');
      const reply = this.rooms.create(playerId, session, 'private', mode);
      if (reply.ok) this.enter(socket, reply.data.code);
      return reply;
    });
    this.handle(socket, 'room:join', actions, (payload) => {
      if (!this.joinLimit.take(ip)) return fail('rate-limited');
      const code = parseRoomCode((payload as { code?: unknown } | null)?.code);
      // An impossible code gets the same answer as an unused one.
      if (!code) return fail('room-not-found');
      const reply = this.rooms.join(playerId, session, code);
      if (reply.ok) this.enter(socket, code);
      return reply;
    });
    this.handle(socket, 'room:leave', actions, () => {
      const room = this.rooms.roomOf(playerId);
      // Out of the channel first, so the consequences only reach those who stay.
      if (room) void socket.leave(channelName(room.code));
      return this.rooms.leave(playerId);
    });
    this.handle(socket, 'room:ready', actions, (payload) => {
      const ready = (payload as { ready?: unknown } | null)?.ready;
      if (typeof ready !== 'boolean') return fail('bad-request');
      return this.rooms.roomOf(playerId)?.setReady(playerId, ready, Date.now()) ?? fail('not-in-room');
    });
    this.handle(socket, 'room:return', actions, () => this.rooms.roomOf(playerId)?.returnToLobby(playerId, Date.now()) ?? fail('not-in-room'));
    this.handle(socket, 'match:rematch', actions, (payload) => {
      const want = (payload as { want?: unknown } | null)?.want;
      if (typeof want !== 'boolean') return fail('bad-request');
      return this.rooms.roomOf(playerId)?.rematch(playerId, want, Date.now()) ?? fail('not-in-room');
    });
    this.handle(socket, 'ranking:get', looks, (payload) => {
      const mode = modeIn(payload);
      return mode ? ok(this.leaderboards.view(mode, session.account)) : fail('bad-request');
    });
    this.handle(socket, 'queue:join', actions, (payload) => {
      const mode = modeIn(payload);
      if (!mode) return fail('bad-request');
      if (this.rooms.roomOf(playerId)) return fail('already-in-room');
      if (this.rooms.isFull) return fail('server-full');
      // Nobody is matched before this answer is on its way.
      return ok(this.matchmaking.join(playerId, mode, Date.now()));
    });
    this.handle(socket, 'queue:accept', actions, (payload) => {
      const mode = modeIn(payload);
      if (!mode) return fail('bad-request');
      const room = this.rooms.roomOf(playerId);
      if (room && !room.isIdle) return fail('already-in-room');
      if (this.rooms.isFull) return fail('server-full');
      if (!this.invitations.accept(playerId, mode, Date.now())) return fail('invite-over');
      const reply = this.matchmaking.accept(playerId, mode, Date.now());
      if (reply.ok && room) {
        void socket.leave(channelName(room.code));
        this.rooms.leave(playerId);
      }
      return reply;
    });
    this.handle(socket, 'queue:decline', actions, () => {
      this.invitations.decline(playerId, Date.now());
      return ok(null);
    });
    this.handle(socket, 'queue:bots', actions, () => this.matchmaking.takeBots(playerId, Date.now()));
    this.handle(socket, 'queue:leave', actions, () => {
      this.matchmaking.leave(playerId);
      return ok(null);
    });

    socket.on('match:input', (wire: unknown) => {
      if (!inputs.take()) {
        if (++flood > MAX_FLOOD) socket.disconnect(true);
        return;
      }
      flood = 0;
      const command = parseInput(wire);
      if (command) this.rooms.input(playerId, command);
    });
    socket.on('net:ping', (ack: unknown) => {
      if (typeof ack === 'function' && pings.take()) ack({ serverTime: Date.now(), playersOnline: this.sessions.online });
    });
  }

  /** Registers a request that expects an answer, with the checks they all share. */
  private handle<T>(socket: GameSocket, event: ClientEventName, limit: RateLimiter, run: (payload: unknown) => Reply<T>): void {
    const listener = (...args: unknown[]): void => {
      const ack = args.at(-1);
      if (typeof ack !== 'function') return;
      if (!limit.take()) {
        ack(fail('rate-limited'));
        return;
      }
      try {
        ack(run(args.length > 1 ? args[0] : null));
      } catch (error) {
        log.error('request failed', error, { event });
        ack(fail('internal'));
      }
    };
    (socket as unknown as { on(event: string, listener: (...args: unknown[]) => void): void }).on(event, listener);
  }

  /* ------------------------------------------------------------------ rooms */

  private enter(socket: GameSocket, code: string): void {
    this.matchmaking.leave(socket.data.session.playerId);
    void socket.join(channelName(code));
  }

  /** A quick match has been found. Bots take the places for which there is nobody. */
  private bringTogether(mode: GameMode, playerIds: string[], isAgreed: boolean): void {
    const players = playerIds.flatMap((playerId) => {
      const [session, socket] = [this.sessions.find(playerId), this.socketOf(playerId)];
      return session && socket ? [{ session, socket }] : [];
    });
    const [host, ...others] = players;
    if (!host) return;
    const created = this.rooms.create(host.session.playerId, host.session, 'quick', mode);
    if (!created.ok) {
      for (const { socket } of players) socket.emit('room:closed', { reason: 'server-full' });
      return;
    }
    const { code } = created.data;
    for (const { socket } of players) this.enter(socket, code);
    for (const { session } of others) this.rooms.join(session.playerId, session, code);
    this.rooms.roomOf(host.session.playerId)!.fillWithBots(Date.now(), isAgreed);
  }

  private socketOf(playerId: string): GameSocket | undefined {
    const socketId = this.sessions.find(playerId)?.socketId;
    return socketId ? this.io.sockets.sockets.get(socketId) : undefined;
  }

  /** Messages for one room reach only the sockets that joined it. */
  private openChannel(code: string): RoomChannel {
    const to = this.io.to(channelName(code));
    return {
      broadcast: (event, ...args) => void to.emit(event, ...(args as never)),
      broadcastVolatile: (event, ...args) => void to.volatile.emit(event, ...(args as never)),
    };
  }
}
