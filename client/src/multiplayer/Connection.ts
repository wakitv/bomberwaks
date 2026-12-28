import { io, type Socket } from 'socket.io-client';
import {
  PROTOCOL_VERSION,
  withScheme,
  type ClientToServerEvents,
  type ConnectRefusal,
  type ErrorCode,
  type HandshakeAuth,
  type Identity,
  type InputWire,
  type Reply,
  type ServerToClientEvents,
  type SessionReady,
} from '@bomberwaks/shared';
import { tabStorage } from './storage';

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

/** Why there is no connection. Only the last reason is found out by the page itself. */
export type Refusal = ConnectRefusal | 'unknown-address';
export type RequestError = ErrorCode | 'offline';
export type Answer<T> = { ok: true; data: T } | { ok: false; error: RequestError };

type RequestName = Exclude<keyof ClientToServerEvents, 'match:input' | 'net:ping'>;
type AckOf<E extends RequestName> = Parameters<ClientToServerEvents[E]> extends [...unknown[], infer A] ? A : never;
type DataOf<E extends RequestName> = AckOf<E> extends (reply: Reply<infer T>) => void ? T : never;
type PayloadOf<E extends RequestName> = Parameters<ClientToServerEvents[E]> extends [infer P, unknown] ? [P] : [];

const WAKING_AFTER_MS = 4000;
/** How often the server is asked for a sign of life: while every moment counts, and otherwise. */
const ASK_EVERY_MS = { urgent: 1000, calm: 2000 };
/** A dead line looks just like a quiet one. Without an answer for this long, a new line is quicker than waiting. */
const GIVE_UP_MS = 3000;
const LONGEST_GIVE_UP_MS = 12_000;
const WATCH_EVERY_MS = 250;
/** Browsers put pages in the background to sleep. After a break this long, nothing is known about the line. */
const ASLEEP_MS = 2500;
/** The ping on the screen is the middle one of this many. One answer that had to wait for a slow frame says nothing about the line. */
const PINGS = 5;
/** How long one attempt to connect may take: the first time, when a sleeping server has to wake up, and later. */
const TIMEOUT_MS = { first: 10_000, again: 6000 };

/** The address comes from the build settings. During development it is this machine. */
export function serverAddress(): string | null {
  const configured = import.meta.env.VITE_SERVER_URL?.trim();
  if (!configured) return import.meta.env.DEV ? `${location.protocol}//${location.hostname}:3001` : null;
  try {
    const url = new URL(withScheme(configured).replace(/^ws/, 'http'));
    // A secure page may only talk to a secure server. This also turns ws:// into wss://.
    if (location.protocol === 'https:' && url.hostname !== 'localhost') url.protocol = 'https:';
    return url.origin;
  } catch {
    return null;
  }
}

export interface ConnectionHooks {
  /** Who is playing. Asked again for every connection. */
  identity(): Identity;
  /** Whether a match is on, so that a dead line has to be noticed quickly. */
  isUrgent(): boolean;
  onState(state: LinkState): void;
  onReady(session: SessionReady): void;
  events: Omit<{ [E in keyof ServerToClientEvents]: ServerToClientEvents[E] }, 'session:ready' | 'session:replaced'>;
}

/** The line to the game server. Reconnects by itself, and proves who we are each time. */
export class Connection {
  state: LinkState = 'connecting';
  refusal: Refusal | null = null;
  /** Round-trip time in milliseconds. */
  ping: number | null = null;
  playersOnline = 0;
  playerId: string | null = null;
  /** When the server was heard for the last time, on the clock of performance.now(). */
  heardAt = 0;
  private readonly socket: Socket<ServerToClientEvents, ClientToServerEvents> | null;
  /** Server time minus local time, from the quickest recent pings. */
  private clockOffset = 0;
  private pings: number[] = [];
  private clockSamples: { rtt: number; offset: number }[] = [];
  /** The first question the server has not answered yet, and the last one it was asked. */
  private askedAt: number | null = null;
  private lastAskedAt = 0;
  private watchedAt = 0;
  private giveUpMs = GIVE_UP_MS;
  /** Attempts in a row that failed although the server was awake. */
  private unexplained = 0;
  private isDiagnosing = false;
  /** Whether the server is being told about a new player, name or character, and whether that is outdated already. */
  private isUpdating = false;
  private isOutdated = false;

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
        const auth: HandshakeAuth = { protocol: PROTOCOL_VERSION, ...hooks.identity(), token: tabStorage.get('token') };
        send(auth);
      },
      // Straight to WebSocket. Plain HTTP is the fallback for networks that block it.
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      autoConnect: false,
      reconnectionDelay: 400,
      reconnectionDelayMax: 2000,
      timeout: TIMEOUT_MS.first,
    });
    this.socket = socket;
    const heard = (): void => void (this.heardAt = performance.now());
    socket.io.on('packet', heard);
    socket.io.on('ping', heard);

    socket.on('session:ready', (session) => this.welcome(session));
    socket.on('session:replaced', () => this.setState('replaced'));
    for (const [event, listener] of Object.entries(hooks.events)) socket.on(event as 'room:state', listener as never);

    socket.on('connect_error', (error) => {
      if (socket.active) {
        // Socket.IO tries again by itself. Meanwhile we find out what is wrong.
        void this.diagnose(address);
        return;
      }
      this.refusal = error.message as ConnectRefusal;
      this.setState('refused');
      if (this.refusal !== 'protocol-mismatch') setTimeout(() => this.retry(), 8000);
    });
    socket.on('disconnect', (reason) => {
      this.ping = this.askedAt = null;
      this.pings = [];
      socket.io.timeout(TIMEOUT_MS.again);
      if (this.state === 'replaced') return;
      this.setState('reconnecting');
      if (reason === 'io server disconnect') setTimeout(() => this.retry(), 1000);
    });
    setInterval(() => this.watch(), WATCH_EVERY_MS);
    setTimeout(() => {
      if (this.state === 'connecting') this.setState('waking');
    }, WAKING_AFTER_MS);
    // The device has found a network again, or someone looks at the page again.
    window.addEventListener('online', () => this.hurry());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.hurry();
    });
  }

  /** Whether there is no line at the moment, but there may be one soon. */
  get isTrying(): boolean {
    return this.state === 'connecting' || this.state === 'waking' || this.state === 'reconnecting';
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

  /** Call after a change of the player, the name or the character. While offline, the next connection brings it along. */
  async updateProfile(): Promise<void> {
    this.isOutdated = true;
    if (this.isUpdating) return;
    this.isUpdating = true;
    while (this.isOutdated) {
      this.isOutdated = false;
      const answer = await this.request('profile:update', this.hooks.identity());
      if (answer.ok || answer.error !== 'rate-limited') continue;
      // Someone is trying on everything. In the end, only the last choice counts.
      await new Promise((done) => setTimeout(done, 1000));
      this.isOutdated = true;
    }
    this.isUpdating = false;
  }

  /** The current time on the server's clock. */
  serverNow(): number {
    return Date.now() + this.clockOffset;
  }

  private welcome(session: SessionReady): void {
    if (session.token) tabStorage.set('token', session.token);
    this.playerId = session.playerId;
    this.playersOnline = session.playersOnline;
    if (this.clockSamples.length === 0) this.clockOffset = session.serverTime - Date.now();
    this.refusal = null;
    this.setState('online');
    this.hooks.onReady(session);
    this.ask();
  }

  /** Finds out whether anyone is still there at the other end, as nobody tells us when a signal is lost. */
  private watch(): void {
    const now = performance.now();
    const wasAsleep = now - this.watchedAt > ASLEEP_MS;
    this.watchedAt = now;
    if (!this.socket?.connected) return;
    if (wasAsleep) this.askedAt = null;
    if (this.askedAt !== null && now - Math.max(this.askedAt, this.heardAt) > this.giveUpMs) {
      // If this does not help, the way may just be very long. So be more patient the next time.
      this.giveUpMs = Math.min(LONGEST_GIVE_UP_MS, this.giveUpMs * 2);
      this.startOver();
    } else if (wasAsleep || now - this.lastAskedAt >= (this.hooks.isUrgent() ? ASK_EVERY_MS.urgent : ASK_EVERY_MS.calm)) {
      this.ask();
    }
  }

  /** Something has changed for the better, so do not wait for the next attempt. */
  private hurry(): void {
    if (this.isTrying) this.startOver();
    else if (this.state === 'online') this.ask();
  }

  /** Drops the line, or the attempt to get one, and begins a new attempt at once. */
  private startOver(): void {
    this.socket?.disconnect();
    this.socket?.connect();
  }

  /**
   * A browser never says why a connection failed. But a server that answers its health
   * check and still lets nobody in has not been told the address of this page.
   */
  private async diagnose(address: string): Promise<void> {
    if (this.playerId || this.isDiagnosing) return;
    this.isDiagnosing = true;
    const isAwake = await fetch(`${address}/health`, { signal: AbortSignal.timeout(5000) }).then(
      ({ ok }) => ok,
      () => false,
    );
    this.isDiagnosing = false;
    // Once proves nothing: the server may have woken up a moment after the attempt.
    this.unexplained = isAwake ? this.unexplained + 1 : 0;
    if (this.unexplained < 3 || this.playerId) return;
    this.refusal = 'unknown-address';
    this.setState('refused');
  }

  /** Asks the server for the time. The answer shows how long the way is, and that there is one. */
  private ask(): void {
    if (!this.socket?.connected) return;
    const sentAt = performance.now();
    this.lastAskedAt = sentAt;
    this.askedAt ??= sentAt;
    this.socket.emit('net:ping', ({ serverTime, playersOnline }) => {
      const rtt = performance.now() - sentAt;
      this.askedAt = null;
      if (rtt < GIVE_UP_MS / 2) this.giveUpMs = GIVE_UP_MS;
      this.playersOnline = playersOnline;
      this.pings = [...this.pings, rtt].slice(-PINGS);
      this.ping = [...this.pings].sort((a, b) => a - b)[(this.pings.length - 1) >> 1]!;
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
