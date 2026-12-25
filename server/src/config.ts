import { DEFAULT_RULES, type GameRules } from '@bomberwaks/shared';

export type ForfeitRule = 'opponent-wins' | 'draw';

export interface ServerConfig {
  port: number;
  /** Web origins allowed to connect, or '*' during development. */
  origins: string[] | '*';
  /** Read the visitor's address from the headers a proxy adds. Without a proxy, visitors could invent it. */
  trustProxy: boolean;
  maxRooms: number;
  maxConnectionsPerIp: number;
  /** How long a match waits for a player who lost connection. */
  reconnectGraceMs: number;
  /** Total waiting time one player may use up in a match. */
  reconnectBudgetMs: number;
  /** How long a place in the lobby is kept for a player who lost connection. */
  lobbyGraceMs: number;
  /** Silence after which a connected player counts as gone. */
  stallMs: number;
  /** Countdown before play continues after a pause. */
  resumeMs: number;
  /** A lobby nobody touches for this long is closed. */
  roomIdleMs: number;
  forfeitRule: ForfeitRule;
  rules: GameRules;
}

type Env = Record<string, string | undefined>;

function number(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be a number from ${min} to ${max}, but it is "${raw}"`);
  }
  return value;
}

function parseOrigins(env: Env): string[] | '*' {
  const raw = env.CLIENT_ORIGIN?.trim();
  if (!raw) {
    if (env.NODE_ENV === 'production') {
      throw new Error('CLIENT_ORIGIN is missing. Set it to the address of the game page, for example https://your-name.github.io');
    }
    return '*';
  }
  return raw.split(',').map((entry) => {
    const text = entry.trim();
    try {
      // Only the origin counts, so a full page address works too.
      const { origin } = new URL(text);
      if (origin !== 'null') return origin;
    } catch {
      // Reported below.
    }
    throw new Error(`CLIENT_ORIGIN contains "${text}", which is not a web address such as https://your-name.github.io`);
  });
}

export function loadConfig(env: Env): ServerConfig {
  const forfeitRule = env.FORFEIT_RULE?.trim() || 'opponent-wins';
  if (forfeitRule !== 'opponent-wins' && forfeitRule !== 'draw') {
    throw new Error(`FORFEIT_RULE must be "opponent-wins" or "draw", but it is "${forfeitRule}"`);
  }
  const graceMs = number(env, 'RECONNECT_GRACE_SECONDS', 20, 1, 120) * 1000;
  return {
    port: number(env, 'PORT', 3001, 0, 65535),
    origins: parseOrigins(env),
    trustProxy: env.TRUST_PROXY === 'true',
    maxRooms: number(env, 'MAX_ROOMS', 500, 1, 100_000),
    maxConnectionsPerIp: number(env, 'MAX_CONNECTIONS_PER_IP', 24, 1, 10_000),
    reconnectGraceMs: graceMs,
    reconnectBudgetMs: graceMs * 2,
    lobbyGraceMs: 20_000,
    stallMs: 2500,
    resumeMs: 3000,
    roomIdleMs: number(env, 'ROOM_IDLE_MINUTES', 10, 1, 1440) * 60_000,
    forfeitRule,
    rules: {
      ...DEFAULT_RULES,
      matchMs: number(env, 'MATCH_SECONDS', DEFAULT_RULES.matchMs / 1000, 10, 3600) * 1000,
      startingLives: number(env, 'STARTING_LIVES', DEFAULT_RULES.startingLives, 1, 9),
    },
  };
}
