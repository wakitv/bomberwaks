import { DEFAULT_RULES, withScheme, type GameRules } from '@bomberwaks/shared';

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
  /** How long a match waits for one player in total. After that, it goes on without waiting. */
  reconnectBudgetMs: number;
  /** How long a place in the lobby is kept for a player who lost connection. */
  lobbyGraceMs: number;
  /** Silence after which a connected player counts as gone. Until then, their player stands still and can be hurt. */
  stallMs: number;
  /** Countdown before play continues after a pause. */
  resumeMs: number;
  /** A lobby nobody touches for this long is closed. */
  roomIdleMs: number;
  /** How long everyone has to accept a rematch. After that, the room is closed. */
  rematchMs: number;
  /** How long a quick match looks for people before it offers bots, and before they come anyway. */
  botOfferMs: number;
  botFillMs: number;
  /** When they come if nobody else is online. */
  botAloneMs: number;
  /** How long people who are online have to accept an invitation to a quick match. */
  inviteMs: number;
  forfeitRule: ForfeitRule;
  /** The database of the leaderboards. Without one, the server forgets them when it stops. */
  database: { url: string; token: string } | null;
  /** Of a duel. A squad plays longer. */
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
      throw new Error('CLIENT_ORIGIN is missing. Set it to the address of the game page, for example https://your-game.vercel.app');
    }
    return '*';
  }
  return raw.split(',').map((entry) => {
    const text = entry.trim();
    try {
      // Only the origin counts, so a full page address works too.
      const { origin } = new URL(withScheme(text));
      if (origin !== 'null') return origin;
    } catch {
      // Reported below.
    }
    throw new Error(`CLIENT_ORIGIN contains "${text}", which is not a web address such as https://your-game.vercel.app`);
  });
}

/** Upstash shows its values in quotes, which are easily copied along. "none" is for hosts that insist on a value. */
const plain = (raw = ''): string => raw.trim().replace(/^(["'])(.*)\1$/, '$2').trim().replace(/^none$/i, '');

function parseDatabase(env: Env): ServerConfig['database'] {
  const [url, token] = [plain(env.UPSTASH_REDIS_REST_URL), plain(env.UPSTASH_REDIS_REST_TOKEN)];
  if (!url && !token) return null;
  if (!url || !token) throw new Error(`${url ? 'UPSTASH_REDIS_REST_TOKEN' : 'UPSTASH_REDIS_REST_URL'} is missing. The leaderboard needs both values of its database, or none of them`);
  try {
    const { protocol, hostname, origin } = new URL(withScheme(url));
    if (protocol === 'https:' || (protocol === 'http:' && hostname === 'localhost')) return { url: origin, token };
  } catch {
    // Reported below.
  }
  // The value itself is not repeated, because other addresses of a database contain its password.
  throw new Error('UPSTASH_REDIS_REST_URL is not the REST address of a database. That one looks like https://your-database.upstash.io');
}

export function loadConfig(env: Env): ServerConfig {
  const forfeitRule = env.FORFEIT_RULE?.trim() || 'opponent-wins';
  if (forfeitRule !== 'opponent-wins' && forfeitRule !== 'draw') {
    throw new Error(`FORFEIT_RULE must be "opponent-wins" or "draw", but it is "${forfeitRule}"`);
  }
  const offerSeconds = number(env, 'BOT_OFFER_SECONDS', 15, 1, 600);
  const graceMs = number(env, 'RECONNECT_GRACE_SECONDS', 20, 1, 120) * 1000;
  return {
    port: number(env, 'PORT', 3001, 0, 65535),
    origins: parseOrigins(env),
    trustProxy: env.TRUST_PROXY === 'true',
    maxRooms: number(env, 'MAX_ROOMS', 500, 1, 100_000),
    maxConnectionsPerIp: number(env, 'MAX_CONNECTIONS_PER_IP', 24, 1, 10_000),
    reconnectGraceMs: graceMs,
    // A few long interruptions, or many short ones.
    reconnectBudgetMs: graceMs * 2 + 20_000,
    lobbyGraceMs: 20_000,
    stallMs: 1200,
    resumeMs: 3000,
    roomIdleMs: number(env, 'ROOM_IDLE_MINUTES', 10, 1, 1440) * 60_000,
    rematchMs: number(env, 'REMATCH_SECONDS', 15, 3, 600) * 1000,
    botOfferMs: offerSeconds * 1000,
    botFillMs: Math.max(offerSeconds, number(env, 'BOT_FILL_SECONDS', 30, 1, 600)) * 1000,
    inviteMs: number(env, 'INVITE_SECONDS', 10, 3, 60) * 1000,
    botAloneMs: number(env, 'BOT_ALONE_SECONDS', 10, 1, 600) * 1000,
    forfeitRule,
    database: parseDatabase(env),
    rules: {
      ...DEFAULT_RULES,
      matchMs: number(env, 'MATCH_SECONDS', DEFAULT_RULES.matchMs / 1000, 10, 3600) * 1000,
      startingLives: number(env, 'STARTING_LIVES', DEFAULT_RULES.startingLives, 1, 9),
    },
  };
}
