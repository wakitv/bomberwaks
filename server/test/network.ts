import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, onTestFinished } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import {
  Dir,
  PROTOCOL_VERSION,
  type GameEvent,
  type MatchResult,
  type MatchState,
  type Reply,
  type RoomView,
  type CharacterId,
  type RankingView,
  type SessionReady,
  type Snapshot,
} from '@bomberwaks/shared';
import { loadConfig, type ServerConfig } from '../src/config';
import { Ranking, type RankingStore } from '../src/Ranking';
import { SocketServer } from '../src/SocketServer';

/** Short timers, so a whole match takes a few seconds. */
export const FAST = { countdownMs: 200, fuseMs: 400, blastMs: 300, hurtProtectionMs: 300 };

/** Starts a real server on a free port. It closes by itself when the test ends. */
export async function startServer(overrides: Partial<ServerConfig> = {}, rules: Partial<ServerConfig['rules']> = FAST, store: RankingStore | null = null) {
  const config = loadConfig({});
  const http: HttpServer = createServer();
  const ranking = new Ranking(store);
  const server = new SocketServer(http, { ...config, resumeMs: 200, ...overrides, rules: { ...config.rules, ...rules } }, ranking);
  await new Promise<void>((done) => http.listen(0, done));
  onTestFinished(() => server.close());
  return { server, ranking, url: `http://localhost:${(http.address() as AddressInfo).port}` };
}

export async function until(what: string, check: () => unknown, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((done) => setTimeout(done, 5));
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

interface ClientOptions {
  name?: string;
  character?: CharacterId;
  account?: unknown;
  token?: string | null;
  origin?: string;
  headers?: Record<string, string>;
  transports?: ('websocket' | 'polling')[];
  protocol?: number;
}

/** A real Socket.IO client that sends input 30 times a second while a match is on. */
export class TestClient {
  readonly socket: Socket;
  session: SessionReady | null = null;
  room: RoomView | null = null;
  match: MatchState | null = null;
  result: MatchResult | null = null;
  refused: string | null = null;
  replaced = false;
  closed: string | null = null;
  readonly snapshots: Snapshot[] = [];
  readonly events: GameEvent[] = [];
  readonly received: string[] = [];
  dir: Dir = Dir.None;
  bomb = false;
  ability = false;
  private seq = 0;

  constructor(url: string, options: ClientOptions = {}) {
    const { protocol = PROTOCOL_VERSION, name, character, account, token = null } = options;
    this.socket = io(url, {
      auth: { protocol, name, character, account, token },
      transports: options.transports ?? ['websocket'],
      reconnection: false,
      forceNew: true,
      extraHeaders: { ...(options.origin && { origin: options.origin }), ...options.headers },
    });
    this.socket.on('connect_error', (error) => (this.refused = error.message));
    this.socket.on('session:ready', (ready: SessionReady) => {
      this.session = ready;
      this.room = ready.room;
      this.match = ready.match;
      if (ready.match) this.seq = Math.max(...ready.match.motion.map((motion) => motion[4]));
    });
    this.socket.on('session:replaced', () => (this.replaced = true));
    this.socket.on('room:state', (room: RoomView) => (this.room = room));
    this.socket.on('room:closed', ({ reason }: { reason: string }) => (this.closed = reason));
    this.socket.on('match:start', (match: MatchState) => {
      this.match = match;
      this.result = null;
      this.seq = 0;
      this.snapshots.length = this.events.length = 0;
    });
    this.socket.on('match:snapshot', (snapshot: Snapshot) => {
      this.snapshots.push(snapshot);
      this.events.push(...(snapshot.events ?? []));
    });
    this.socket.on('match:end', (result: MatchResult) => (this.result = result));
    this.socket.onAny((event: string, payload: unknown) => this.received.push(`${event} ${JSON.stringify(payload)}`));
    const timer = setInterval(() => {
      if (this.room?.phase === 'playing') this.sendInput();
    }, 1000 / 30);
    onTestFinished(() => {
      clearInterval(timer);
      this.socket.disconnect();
    });
  }

  static async connect(url: string, options?: ClientOptions): Promise<TestClient> {
    const client = new TestClient(url, options);
    await until('a session', () => client.session);
    return client;
  }

  sendInput(): void {
    this.socket.emit('match:input', [++this.seq, this.dir, Dir.None, this.bomb ? 1 : 0, this.ability ? 1 : 0]);
    this.bomb = this.ability = false;
  }

  async ask<T = unknown>(event: string, ...args: unknown[]): Promise<Reply<T>> {
    const reply = (await this.socket.timeout(2000).emitWithAck(event, ...args)) as Reply<T>;
    // Creating or joining a room answers with the room itself.
    if (reply.ok && (event === 'room:create' || event === 'room:join')) this.room = reply.data as RoomView;
    return reply;
  }

  async ranking(): Promise<RankingView> {
    const reply = await this.ask<RankingView>('ranking:get');
    if (!reply.ok) throw new Error(reply.error);
    return reply.data;
  }

  get slot(): 0 | 1 {
    return this.room!.members[0]?.playerId === this.session!.playerId ? 0 : 1;
  }

  of<T extends GameEvent['type']>(type: T): Extract<GameEvent, { type: T }>[] {
    return this.events.filter((event): event is Extract<GameEvent, { type: T }> => event.type === type);
  }
}

export async function openRoom(url: string, accounts: [unknown?, unknown?] = []): Promise<[TestClient, TestClient, string]> {
  const host = await TestClient.connect(url, { name: 'Ana', character: 'tiger', account: accounts[0] });
  const guest = await TestClient.connect(url, { name: 'Ben', character: 'panda', account: accounts[1] });
  const created = await host.ask<RoomView>('room:create');
  if (!created.ok) throw new Error(created.error);
  const joined = await guest.ask<RoomView>('room:join', { code: created.data.code });
  if (!joined.ok) throw new Error(joined.error);
  await until('both players', () => host.room?.members[1]);
  return [host, guest, created.data.code];
}

export async function startMatch(host: TestClient, guest: TestClient): Promise<void> {
  for (const player of [host, guest]) expect(await player.ask('room:ready', { ready: true })).toEqual({ ok: true, data: null });
  await until('play to begin', () => host.snapshots.length > 0 && guest.snapshots.length > 0);
}
