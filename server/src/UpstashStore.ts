import { cleanName, parseCharacter, type GameMode } from '@bomberwaks/shared';
import type { SavedBot } from './bot/BotRoster';
import type { Store } from './Keeper';
import type { RankingStore, Standing } from './Ranking';

/** The one for two players was there first. */
const RANKINGS: Readonly<Record<GameMode, string>> = { duel: 'bomberwaks:ranking', squad: 'bomberwaks:ranking:squad' };
const BOTS = 'bomberwaks:bots';
const TIMEOUT_MS = 8000;

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

function parseStanding(value: Partial<Record<keyof Standing, unknown>>): Standing | null {
  // Before scores were added up, only the best one was saved. That is what those players begin with.
  const { matches, wins, draws, best, score = best } = value;
  const [name, character] = [cleanName(value.name), parseCharacter(value.character)];
  if (!name || !character || !isCount(matches) || !isCount(wins) || !isCount(draws) || !isCount(best) || !isCount(score)) return null;
  return { name, character, matches, wins, draws, score, best };
}

function parseBot(value: Partial<Record<keyof SavedBot, unknown>>): SavedBot | null {
  const [name, character] = [cleanName(value.name), parseCharacter(value.character)];
  if (!name || !character) return null;
  // Bots that were saved before they took turns have no number.
  return { name, character, matches: isCount(value.matches) ? value.matches : 0 };
}

export interface Database {
  url: string;
  token: string;
}

/** The leaderboard of one mode, with a field for each account. */
export const rankingStore = (database: Database, mode: GameMode): RankingStore => new UpstashStore(database, RANKINGS[mode], parseStanding);

/** All bots there are, with a field for each name. */
export const botStore = (database: Database): Store<SavedBot> => new UpstashStore(database, BOTS, parseBot);

/**
 * Keeps a list in a Redis database at Upstash, as a hash. It is reached through ordinary
 * HTTPS requests, so it needs no driver.
 * https://upstash.com/docs/redis/features/restapi
 */
class UpstashStore<T> implements Store<T> {
  constructor(
    private readonly database: Database,
    private readonly key: string,
    /** Returns null for an entry that makes no sense. */
    private readonly parse: (value: object) => T | null,
  ) {}

  async load(): Promise<Map<string, T>> {
    // Names and values take turns.
    const list = await this.send('HGETALL', this.key);
    if (!Array.isArray(list)) throw new Error('the answer to HGETALL is not a list');
    const entries = new Map<string, T>();
    for (let i = 0; i + 1 < list.length; i += 2) {
      const entry = this.read(list[i + 1]);
      if (entry) entries.set(String(list[i]), entry);
    }
    return entries;
  }

  async save(entries: ReadonlyMap<string, T>): Promise<void> {
    await this.send('HSET', this.key, ...[...entries].flatMap(([key, entry]) => [key, JSON.stringify(entry)]));
  }

  async remove(keys: string[]): Promise<void> {
    await this.send('HDEL', this.key, ...keys);
  }

  /** One entry that makes no sense never takes the others along. */
  private read(text: unknown): T | null {
    try {
      return this.parse((JSON.parse(String(text)) ?? {}) as object);
    } catch {
      return null;
    }
  }

  private async send(...command: string[]): Promise<unknown> {
    const response = await fetch(this.database.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.database.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const { result, error } = (await response.json().catch(() => ({}))) as { result?: unknown; error?: unknown };
    if (!response.ok || error !== undefined || result === undefined) throw new Error(`${command[0]} failed: ${error ?? `status ${response.status}`}`);
    return result;
  }
}
