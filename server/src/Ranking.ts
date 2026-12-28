import type { MatchResult, Profile, RankingLine, RankingView } from '@bomberwaks/shared';
import { isBotAccount } from './bot/BotRoster';
import { Keeper, type KeeperState, type Store } from './Keeper';

/** What someone did in all their matches. */
export interface Standing extends Profile {
  matches: number;
  wins: number;
  draws: number;
  /** The scores of all matches, added up. */
  score: number;
  /** The highest score in a single match. */
  best: number;
}

/** Remembers the standings while the server is not running. Every account has a key that says nothing about its owner. */
export type RankingStore = Store<Standing>;

/** How many players the leaderboard shows, and how many the server remembers. */
const SHOWN = 100;
const MAX_PLAYERS = 5000;
/** Someone who leaves sooner than this gives nobody a win. They have hardly played. */
const MIN_FORFEIT_MS = 15_000;

const add = (before: Standing, more: Standing): Standing => ({
  // Whatever they are called now.
  name: more.name,
  character: more.character,
  matches: before.matches + more.matches,
  wins: before.wins + more.wins,
  draws: before.draws + more.draws,
  score: before.score + more.score,
  best: Math.max(before.best, more.best),
});

/**
 * A leaderboard that all players share, bots included. The server knows every result itself,
 * so nobody can claim one.
 */
export class Ranking {
  private readonly standings: Keeper<Standing>;
  /** Everyone, the best first, until something changes. */
  private sorted: [account: string, standing: Standing][] | null = null;

  constructor(store: RankingStore | null = null) {
    this.standings = new Keeper({
      what: 'leaderboard',
      store,
      merge: add,
      onLoaded: () => {
        this.sorted = null;
        this.shorten();
      },
    });
  }

  /** For whoever looks after the server. */
  get state(): KeeperState {
    return this.standings.state;
  }

  /** Counts a finished match. `accounts` are those the players had when it began. */
  record({ winner, reason, durationMs, players }: MatchResult, accounts: readonly (string | null)[]): void {
    if (reason === 'abandoned' || (reason === 'forfeit' && durationMs < MIN_FORFEIT_MS)) return;
    // The same browser on more than one side.
    const known = accounts.filter((account) => account !== null);
    if (new Set(known).size < known.length) return;
    for (const [slot, { name, character, stats, place }] of players.entries()) {
      const account = accounts[slot] ?? null;
      if (account === null) continue;
      const match: Standing = { name, character, matches: 1, wins: winner === slot ? 1 : 0, draws: winner === null && place === 1 ? 1 : 0, score: stats.score, best: stats.score };
      const before = this.standings.entries.get(account);
      this.standings.set(account, before ? add(before, match) : match);
    }
    this.sorted = null;
    this.shorten();
  }

  /** Shows a player under their new name at once, and not only after their next match. */
  rename(account: string | null, name: string): void {
    const standing = account === null ? undefined : this.standings.entries.get(account);
    if (!standing || standing.name === name) return;
    this.standings.set(account!, { ...standing, name });
    this.sorted = null;
  }

  /** What a player gets to see. */
  view(account: string | null): Omit<RankingView, 'mode'> {
    const { order } = this;
    const line = (place: number): RankingLine => {
      const [owner, { name, character, score, best, wins, matches }] = order[place]!;
      return { rank: place + 1, isBot: isBotAccount(owner), name, character, score, best, wins, matches };
    };
    const mine = account === null ? -1 : order.findIndex(([each]) => each === account);
    return {
      top: order.slice(0, SHOWN).map((_, place) => line(place)),
      me: mine < 0 ? null : line(mine),
      total: order.length,
      isKept: this.state !== 'memory',
      isComplete: this.standings.isComplete,
    };
  }

  /** Call before the server stops, so that the last matches are not lost. */
  close(): Promise<void> {
    return this.standings.close();
  }

  private get order(): [string, Standing][] {
    this.sorted ??= [...this.standings.entries].sort(([, a], [, b]) => b.score - a.score || b.wins - a.wins || a.matches - b.matches || a.name.localeCompare(b.name));
    return this.sorted;
  }

  /** Forgets the last ones when there are too many. */
  private shorten(): void {
    if (this.standings.entries.size <= MAX_PLAYERS) return;
    for (const [account] of this.order.slice(MAX_PLAYERS)) this.standings.drop(account);
    this.sorted = null;
  }
}
