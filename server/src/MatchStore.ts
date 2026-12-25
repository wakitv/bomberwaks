import type { MatchResult } from '@bomberwaks/shared';

/**
 * Where finished matches go. This is the place to add accounts and leaderboards:
 * write a version backed by a database and pass it in from index.ts. Nothing else
 * in the server needs to change.
 */
export interface MatchStore {
  record(result: MatchResult): void | Promise<void>;
}

/** Keeps the latest matches until the server restarts. */
export class MemoryMatchStore implements MatchStore {
  readonly recent: MatchResult[] = [];

  constructor(private readonly limit = 100) {}

  record(result: MatchResult): void {
    this.recent.push(result);
    if (this.recent.length > this.limit) this.recent.shift();
  }
}
