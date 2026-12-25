import type {
  BombState,
  ClientToServerEvents,
  ErrorCode,
  GridPos,
  InputCommand,
  MapData,
  MotionBody,
  PlayerSlot,
  PlayerStats,
  PowerUpKind,
  Reply,
  ServerToClientEvents,
} from '@bomberwaks/shared';

/** A generated arena. Only `map` is ever sent to clients. */
export interface Arena {
  map: MapData;
  /** What is hidden in which crate, by cell index. Secret until the crate breaks. */
  drops: Map<number, PowerUpKind>;
}

/** The server's full record of one player in a match. */
export interface PlayerEntity {
  readonly slot: PlayerSlot;
  readonly body: MotionBody;
  readonly stats: PlayerStats;
  /** Set whenever `stats` changes, so the next snapshot includes it. */
  statsChanged: boolean;

  /** Inputs received but not applied yet. */
  readonly queue: InputCommand[];
  lastQueuedSeq: number;
  lastAppliedSeq: number;
  /** Ticks of movement this player may still use. Stops a client from running fast. */
  credit: number;
  /** Shortest queue seen in the current window. Used to trim needless delay. */
  queueLow: number;
  queueWindow: number;

  /** Consecutive ticks spent standing in a blast without protection. */
  exposure: number;
}

export interface BombPlacer {
  canPlace(player: PlayerEntity, cell: GridPos): boolean;
  place(player: PlayerEntity, cell: GridPos, clock: number): BombState;
}

export type RandomSource = () => number;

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

export type ClientEventName = EventName<ClientToServerEvents>;

export const ok = <T>(data: T): Reply<T> => ({ ok: true, data });
export const fail = (error: ErrorCode): Reply<never> => ({ ok: false, error });
