import type { MatchResult, Pair, Profile, RankingLine, RankingView } from '@bomberwaks/shared';
import { log } from './logger';

/** What someone did in all their matches against other people. */
export interface Standing extends Profile {
  matches: number;
  wins: number;
  draws: number;
  /** The highest score in a single match. */
  best: number;
}

/** Remembers the standings while the server is not running. Every account has a key that says nothing about its owner. */
export interface RankingStore {
  load(): Promise<Map<string, Standing>>;
  save(standings: ReadonlyMap<string, Standing>): Promise<void>;
  remove(accounts: string[]): Promise<void>;
}

/** How many players the leaderboard shows, and how many the server remembers. */
const SHOWN = 50;
const MAX_PLAYERS = 5000;
/** How many are written with one request at most. */
const BATCH = 500;
/** Changes are collected for this long, so that nobody can use up what the database allows in a month. */
const WRITE_EVERY_MS = 10_000;
/** Someone who leaves sooner than this gives nobody a win. They have hardly played. */
const MIN_FORFEIT_MS = 15_000;
/** How long to wait before the database is asked again after a failure. The time doubles with each one. */
const RETRY_MS = { first: 2000, longest: 60_000 };

const inBatches = (accounts: ReadonlySet<string>): string[][] =>
  Array.from({ length: Math.ceil(accounts.size / BATCH) }, (_, i) => [...accounts].slice(i * BATCH, (i + 1) * BATCH));

const add = (before: Standing, more: Standing): Standing => ({
  // Whatever they are called now.
  name: more.name,
  character: more.character,
  matches: before.matches + more.matches,
  wins: before.wins + more.wins,
  draws: before.draws + more.draws,
  best: Math.max(before.best, more.best),
});

/**
 * The leaderboard that all players share. The server knows every result itself,
 * so nobody can claim one. The database is only asked when the server starts, and
 * told what changes: this process is the only one there is.
 */
export class Ranking {
  private readonly standings = new Map<string, Standing>();
  /** Everyone, the best first, until something changes. */
  private sorted: [account: string, standing: Standing][] | null = null;
  private readonly unsaved = new Set<string>();
  private readonly dropped = new Set<string>();
  private isLoaded = false;
  private isFailing = false;
  private syncing: Promise<void> | null = null;
  private timer: NodeJS.Timeout | undefined;
  /** From when on the database may be asked again. */
  private nextAt = 0;
  private retryMs = RETRY_MS.first;

  constructor(private readonly store: RankingStore | null = null) {
    void this.sync();
  }

  /** For whoever looks after the server. */
  get state(): 'memory' | 'loading' | 'kept' | 'unreachable' {
    if (!this.store) return 'memory';
    return this.isFailing ? 'unreachable' : this.isLoaded ? 'kept' : 'loading';
  }

  /** Counts a finished match. `accounts` are those the players had when it began. */
  record({ winner, reason, durationMs, players }: MatchResult, accounts: Pair<string | null>): void {
    if (reason === 'abandoned' || (reason === 'forfeit' && durationMs < MIN_FORFEIT_MS)) return;
    // The same browser on both sides.
    if (accounts[0] !== null && accounts[0] === accounts[1]) return;
    for (const slot of [0, 1] as const) {
      const account = accounts[slot];
      if (account === null) continue;
      const { name, character, stats } = players[slot];
      const match: Standing = { name, character, matches: 1, wins: winner === slot ? 1 : 0, draws: winner === null ? 1 : 0, best: stats.score };
      const before = this.standings.get(account);
      this.standings.set(account, before ? add(before, match) : match);
      this.dropped.delete(account);
      this.unsaved.add(account);
    }
    this.sorted = null;
    this.shorten();
    this.soon();
  }

  /** Shows a player under their new name at once, and not only after their next match. */
  rename(account: string | null, name: string): void {
    const standing = account === null ? undefined : this.standings.get(account);
    if (!standing || standing.name === name) return;
    this.standings.set(account!, { ...standing, name });
    this.unsaved.add(account!);
    this.sorted = null;
    this.soon();
  }

  /** What a player gets to see. */
  view(account: string | null): RankingView {
    const { order } = this;
    const line = (place: number): RankingLine => {
      const { name, character, best, wins, matches } = order[place]![1];
      return { rank: place + 1, name, character, best, wins, matches };
    };
    const mine = account === null ? -1 : order.findIndex(([each]) => each === account);
    return {
      top: order.slice(0, SHOWN).map((_, place) => line(place)),
      me: mine < 0 ? null : line(mine),
      total: order.length,
      isKept: this.store !== null,
      isComplete: this.store === null || this.isLoaded,
    };
  }

  /** Call before the server stops, so that the last matches are not lost. */
  async close(): Promise<void> {
    // One that is going on may have begun before the last match ended.
    await this.syncing;
    await this.sync();
    clearTimeout(this.timer);
  }

  private get order(): [string, Standing][] {
    this.sorted ??= [...this.standings].sort(([, a], [, b]) => b.best - a.best || b.wins - a.wins || a.matches - b.matches || a.name.localeCompare(b.name));
    return this.sorted;
  }

  /** Forgets the last ones when there are too many. */
  private shorten(): void {
    if (this.standings.size <= MAX_PLAYERS) return;
    for (const [account] of this.order.slice(MAX_PLAYERS)) {
      this.standings.delete(account);
      this.unsaved.delete(account);
      this.dropped.add(account);
    }
    this.sorted = null;
  }

  /** Brings the database up to date: right away, or as soon as it may be asked again. */
  private soon(): void {
    // One that is going on looks for more to do when it ends.
    if (!this.store || this.timer || this.syncing) return;
    this.timer = setTimeout(() => void this.sync(), Math.max(0, this.nextAt - Date.now()));
    this.timer.unref();
  }

  private sync(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.syncing ??= this.exchange().finally(() => {
      this.syncing = null;
      if (!this.isLoaded || this.unsaved.size > 0 || this.dropped.size > 0) this.soon();
    });
    return this.syncing;
  }

  private async exchange(): Promise<void> {
    const { store, standings, unsaved, dropped } = this;
    if (!store) return;
    try {
      if (!this.isLoaded) {
        // Matches that ended in the meantime come on top.
        for (const [account, stored] of await store.load()) {
          const fresh = standings.get(account);
          standings.set(account, fresh ? add(stored, fresh) : stored);
        }
        this.isLoaded = true;
        this.sorted = null;
        this.shorten();
        log.info('leaderboard loaded', { players: standings.size });
      }
      // Matches go on while this is happening. What they change waits for the next time.
      for (const batch of inBatches(unsaved)) {
        const saved = new Map(batch.flatMap((account) => (standings.has(account) ? [[account, standings.get(account)!] as const] : [])));
        this.nextAt = Date.now() + WRITE_EVERY_MS;
        if (saved.size > 0) await store.save(saved);
        for (const [account, standing] of saved) if (standings.get(account) === standing) unsaved.delete(account);
      }
      for (const batch of inBatches(dropped)) {
        await store.remove(batch);
        for (const account of batch) dropped.delete(account);
      }
      this.isFailing = false;
      this.retryMs = RETRY_MS.first;
    } catch (error) {
      this.isFailing = true;
      const { message, cause } = error as Error;
      log.warn('the database of the leaderboard cannot be used', { problem: message, cause: (cause as Error | undefined)?.message, retryInSeconds: this.retryMs / 1000 });
      this.nextAt = Date.now() + this.retryMs;
      this.retryMs = Math.min(RETRY_MS.longest, this.retryMs * 2);
    }
  }
}
