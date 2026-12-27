import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { CHARACTERS, parseAccount, type Profile } from '@bomberwaks/shared';

/** How long a player without a connection is remembered. */
const FORGET_AFTER_MS = 15 * 60_000;

export interface Session extends Profile {
  /** Public. Other players can see it, and it gives no access to anything. */
  readonly playerId: string;
  /** Who this is on the leaderboard, or null if the browser does not say. */
  account: string | null;
  socketId: string | null;
  lastSeenAt: number;
}

const hash = (token: string): string => createHash('sha256').update(token).digest('base64url');

/** The key of an account. Whoever reads it, for example in the database, still cannot play in someone else's name. */
export function accountKey(secret: unknown): string | null {
  const account = parseAccount(secret);
  return account && hash(account);
}

/**
 * Remembers who is who. A player proves their identity with a random 256-bit
 * token that only their own browser knows. The server keeps nothing but its hash,
 * so knowing a room code or a player ID is never enough to take someone's place.
 */
export class SessionStore {
  private readonly byToken = new Map<string, Session>();
  private readonly byPlayer = new Map<string, Session>();

  create({ name, character }: Partial<Profile>, now = Date.now()): { session: Session; token: string } {
    const token = randomBytes(32).toString('base64url');
    const session: Session = {
      playerId: randomUUID(),
      account: null,
      name: name ?? `Player ${randomInt(100, 1000)}`,
      character: character ?? CHARACTERS[randomInt(CHARACTERS.length)]!,
      socketId: null,
      lastSeenAt: now,
    };
    this.byToken.set(hash(token), session);
    this.byPlayer.set(session.playerId, session);
    return { session, token };
  }

  /** Finds the session a token belongs to, or null if it is unknown or expired. */
  resume(token: unknown): Session | null {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    return this.byToken.get(hash(token)) ?? null;
  }

  find(playerId: string): Session | undefined {
    return this.byPlayer.get(playerId);
  }

  get online(): number {
    return this.playersOnline.length;
  }

  get playersOnline(): string[] {
    return [...this.byPlayer.values()].filter(({ socketId }) => socketId).map(({ playerId }) => playerId);
  }

  /** Forgets players who have been gone for a while and are not in a room. */
  sweep(isBusy: (playerId: string) => boolean, now = Date.now()): void {
    for (const [key, session] of this.byToken) {
      if (session.socketId || now - session.lastSeenAt < FORGET_AFTER_MS || isBusy(session.playerId)) continue;
      this.byToken.delete(key);
      this.byPlayer.delete(session.playerId);
    }
  }
}
