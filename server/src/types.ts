import type { ClientToServerEvents, ErrorCode, Profile, Reply, ServerToClientEvents } from '@bomberwaks/shared';

type EventName<Events> = Extract<keyof Events, string>;

/** How a room talks to its players. Keeps game code independent of Socket.IO. */
export interface RoomChannel {
  broadcast<E extends EventName<ServerToClientEvents>>(
    event: E,
    ...args: Parameters<ServerToClientEvents[E]>
  ): void;
  /** May be dropped if a connection is backed up. Only for data the next message replaces. */
  broadcastVolatile<E extends EventName<ServerToClientEvents>>(
    event: E,
    ...args: Parameters<ServerToClientEvents[E]>
  ): void;
}

/** Who sits down in a room. */
export interface Guest extends Profile {
  /** Whose record the matches belong to. Other players never get to see it. */
  account?: string | null;
}

export type ClientEventName = EventName<ClientToServerEvents>;

export const ok = <T>(data: T): Reply<T> => ({ ok: true, data });
export const fail = (error: ErrorCode): Reply<never> => ({ ok: false, error });
