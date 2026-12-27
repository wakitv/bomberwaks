import type { GameMode, MatchResult, RankingView } from '@bomberwaks/shared';
import { Ranking, type RankingStore } from './Ranking';

/** One leaderboard for each mode, because more opponents bring more points. */
export class Leaderboards {
  private readonly rankings: Readonly<Record<GameMode, Ranking>>;

  constructor(storeFor: (mode: GameMode) => RankingStore | null = () => null) {
    this.rankings = { duel: new Ranking(storeFor('duel')), squad: new Ranking(storeFor('squad')) };
  }

  /** For whoever looks after the server. If they differ, the one that needs attention counts. */
  get state(): Ranking['state'] {
    const states = Object.values(this.rankings).map(({ state }) => state);
    return (['unreachable', 'loading'] as const).find((state) => states.includes(state)) ?? states[0]!;
  }

  record(mode: GameMode, result: MatchResult, accounts: readonly (string | null)[]): void {
    this.rankings[mode].record(result, accounts);
  }

  rename(account: string | null, name: string): void {
    for (const ranking of Object.values(this.rankings)) ranking.rename(account, name);
  }

  view(mode: GameMode, account: string | null): RankingView {
    return { mode, ...this.rankings[mode].view(account) };
  }

  /** Call before the server stops, so that the last matches are not lost. */
  async close(): Promise<void> {
    await Promise.all(Object.values(this.rankings).map((ranking) => ranking.close()));
  }
}
