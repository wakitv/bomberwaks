import { io, type Socket } from 'socket.io-client';
import {
  PROTOCOL_VERSION,
  type ClientToServerEvents,
  type ConnectRefusal,
  type ErrorCode,
  type HandshakeAuth,
  type InputWire,
  type Reply,
  type ServerToClientEvents,
  type SessionReady,
} from '@bomberwaks/shared';
import { deviceStorage, tabStorage } from './storage';

export type LinkState =
  /** Trying to reach the server for the first time. */
  | 'connecting'
  /** Still trying. Free hosting puts an idle server to sleep, and it needs a moment to start. */
  | 'waking'
  | 'online'
  | 'reconnecting'
  /** The game was opened in another tab with the same session. */
  | 'replaced'
  | 'refused'
  /** This build does not know where its server is. */
  | 'unconfigured';

export type RequestError = ErrorCode | 'offline';
export type Answer<T> = { ok: true; data: T } | { ok: false; error: RequestError };

type RequestName = Exclude<keyof ClientToServerEvents, 'match:input' | 'net:ping'>;
type AckOf<E extends RequestName> = Parameters<ClientToServerEvents[E]> extends [...unknown[], infer A] ? A : never;
type DataOf<E extends RequestName> = AckOf<E> extends (reply: Reply<infer T>) => void ? T : never;
type PayloadOf<E extends RequestName> = Parameters<ClientToServerEvents[E]> extends [infer P, unknown] ? [P] : [];

const WAKING_AFTER_MS = 4000;
const PING_EVERY_MS = 2000;

/** The address comes from the build settings. During development it is this machine. */
export function serverAddress(): string | null {
  const configured = import.meta.env.VITE_SERVER_URL?.trim();
  if (!configured) return import.meta.env.DEV ? `${location.protocol}//${location.hostname}:3001` : null;
  try {
    const url = new URL(configured.replace(/^ws/, 'http'));
    // A secure page may only talk to a secure server. This also turns ws:// into wss://.
    if (location.protocol === 'https:' && url.hostname !== 'localhost') url.protocol = 'https:';
    return url.origin;
  } catch {
    return null;
  }
}

export interface ConnectionHooks {
  onState(state: LinkState): void;
  onReady(session: SessionReady): void;
  events: Omit<{ [E in keyof ServerToClientEvents]: ServerToClientEvents[E] }, 'session:ready' | 'session:replaced'>;
}

/** The line to the game server. Reconnects by itself, and proves who we are each time. */
export class Connection {
  state: LinkState = 'connecting';
  refusal: ConnectRefusal | null = null;
  /** Round-trip time in milliseconds. */
  ping: number | null = null;
  playersOnline = 0;
  playerId: string | null = null;
  name = deviceStorage.get('name') ?? '';
  private readonly socket: Socket<ServerToClientEvents, ClientToServerEvents> | null;
  /** Server time minus local time, from the quickest recent pings. */
  private clockOffset = 0;
  private clockSamples: { rtt: number; offset: number }[] = [];

  constructor(private readonly hooks: ConnectionHooks) {
    const address = serverAddress();
    if (!address) {
      this.socket = null;
      this.state = 'unconfigured';
      return;
    }
    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(address, {
      // Called again for every attempt, so a reconnect always carries the token.
      auth: (send) => {
        const auth: HandshakeAuth = { protocol: PROTOCOL_VERSION, name: this.name, token: tabStorage.get('token') };
        send(auth);
      },
      // Straight to WebSocket. Plain HTTP is the fallback for networks that block it.
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      autoConnect: false,
      reconnectionDelay: 400,
      reconnectionDelayMax: 3000,
      timeout: 10_000,
    });
    this.socket = socket;

    socket.on('session:ready', (session) => this.welcome(session));
    socket.on('session:replaced', () => this.setState('replaced'));
    for (const [event, listener] of Object.entries(hooks.events)) socket.on(event as 'room:state', listener as never);

    socket.on('connect_error', (error) => {
      if (socket.active) return; // Socket.IO tries again by itself.
      this.refusal = error.message as ConnectRefusal;
      this.setState('refused');
      if (this.refusal !== 'protocol-mismatch') setTimeout(() => this.retry(), 8000);
    });
    socket.on('disconnect', (reason) => {
      this.ping = null;
      if (this.state === 'replaced') return;
      this.setState('reconnecting');
      if (reason === 'io server disconnect') setTimeout(() => this.retry(), 1000);
    });
    setInterval(() => this.measure(), PING_EVERY_MS);
    setTimeout(() => {
      if (this.state === 'connecting') this.setState('waking');
    }, WAKING_AFTER_MS);
  }

  open(): void {
    this.hooks.onState(this.state);
    this.socket?.connect();
  }

  /** Try again after a refusal, or take the session back from another tab. */
  retry(): void {
    if (!this.socket || this.socket.connected) return;
    this.setState('connecting');
    this.socket.connect();
  }

  async request<E extends RequestName>(event: E, ...payload: PayloadOf<E>): Promise<Answer<DataOf<E>>> {
    if (!this.socket?.connected) return { ok: false, error: 'offline' };
    try {
      const emit = this.socket.timeout(6000).emitWithAck.bind(this.socket.timeout(6000)) as (...args: unknown[]) => Promise<unknown>;
      return (await emit(event, ...payload)) as Reply<DataOf<E>>;
    } catch {
      return { ok: false, error: 'offline' };
    }
  }

  sendInput(input: InputWire): void {
    // Never queued while offline: old input is worthless after a reconnect.
    if (this.socket?.connected) this.socket.emit('match:input', input);
  }

  async rename(name: string): Promise<void> {
    this.name = name;
    deviceStorage.set('name', name);
    const answer = await this.request('profile:rename', { name });
    if (answer.ok) this.name = answer.data.name;
  }

  /** The current time on the server's clock. */
  serverNow(): number {
    return Date.now() + this.clockOffset;
  }

  private welcome(session: SessionReady): void {
    if (session.token) tabStorage.set('token', session.token);
    this.playerId = session.playerId;
    this.name = session.name;
    this.playersOnline = session.playersOnline;
    if (this.clockSamples.length === 0) this.clockOffset = session.serverTime - Date.now();
    this.refusal = null;
    this.setState('online');
    this.hooks.onReady(session);
    this.measure();
  }

  private measure(): void {
    if (!this.socket?.connected) return;
    const sentAt = performance.now();
    this.socket.emit('net:ping', ({ serverTime, playersOnline }) => {
      const rtt = performance.now() - sentAt;
      this.playersOnline = playersOnline;
      this.ping = this.ping === null ? rtt : this.ping * 0.6 + rtt * 0.4;
      this.clockSamples.push({ rtt, offset: serverTime + rtt / 2 - Date.now() });
      if (this.clockSamples.length > 8) this.clockSamples.shift();
      // The quickest reply says the most about the clock.
      this.clockOffset = this.clockSamples.reduce((best, sample) => (sample.rtt < best.rtt ? sample : best)).offset;
    });
  }

  private setState(state: LinkState): void {
    if (this.state === state) return;
    this.state = state;
    this.hooks.onState(state);
  }
}
