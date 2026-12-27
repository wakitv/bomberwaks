import { cleanName, parseCharacter } from '@bomberwaks/shared';
import type { RankingStore, Standing } from './Ranking';

const KEY = 'bomberwaks:ranking';
const TIMEOUT_MS = 8000;

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** Returns null for an entry that makes no sense, so that one of them never takes the others along. */
function parseStanding(text: unknown): Standing | null {
  try {
    const value = (JSON.parse(String(text)) ?? {}) as Partial<Record<keyof Standing, unknown>>;
    const { matches, wins, draws, best } = value;
    const [name, character] = [cleanName(value.name), parseCharacter(value.character)];
    if (!name || !character || !isCount(matches) || !isCount(wins) || !isCount(draws) || !isCount(best)) return null;
    return { name, character, matches, wins, draws, best };
  } catch {
    return null;
  }
}

/**
 * Keeps the leaderboard in a Redis database at Upstash: one hash, with a field for
 * each account. It is reached through ordinary HTTPS requests, so it needs no driver.
 * https://upstash.com/docs/redis/features/restapi
 */
export class UpstashStore implements RankingStore {
  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}

  async load(): Promise<Map<string, Standing>> {
    // Names and values take turns.
    const list = await this.send('HGETALL', KEY);
    if (!Array.isArray(list)) throw new Error('the answer to HGETALL is not a list');
    const standings = new Map<string, Standing>();
    for (let i = 0; i + 1 < list.length; i += 2) {
      const standing = parseStanding(list[i + 1]);
      if (standing) standings.set(String(list[i]), standing);
    }
    return standings;
  }

  async save(standings: ReadonlyMap<string, Standing>): Promise<void> {
    await this.send('HSET', KEY, ...[...standings].flatMap(([account, standing]) => [account, JSON.stringify(standing)]));
  }

  async remove(accounts: string[]): Promise<void> {
    await this.send('HDEL', KEY, ...accounts);
  }

  private async send(...command: string[]): Promise<unknown> {
    const response = await fetch(this.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const { result, error } = (await response.json().catch(() => ({}))) as { result?: unknown; error?: unknown };
    if (!response.ok || error !== undefined || result === undefined) throw new Error(`${command[0]} failed: ${error ?? `status ${response.status}`}`);
    return result;
  }
}
