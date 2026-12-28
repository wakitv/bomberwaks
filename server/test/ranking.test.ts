import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { MatchResult, PerPlayer, PlayerSlot, PlayerStats, ResultLine } from '@bomberwaks/shared';
import { accountOfBot } from '../src/bot/BotRoster';
import { Leaderboards } from '../src/Leaderboards';
import { Ranking, type RankingStore, type Standing } from '../src/Ranking';
import { rankingStore } from '../src/UpstashStore';
import { openDatabase, until } from './network';

type Side = [account: string | null, score: number];

const NAMES: Record<string, string> = { ana: 'Ana', ben: 'Ben', cy: 'Cy' };

function play(ranking: Ranking, winner: PlayerSlot | null, one: Side, two: Side, more: Partial<MatchResult> = {}): void {
  const player = ([account, score]: Side, slot: PlayerSlot): ResultLine => ({
    isBot: false,
    hasLeft: false,
    place: winner === null || winner === slot ? 1 : 2,
    playerId: `p${slot}`,
    name: NAMES[account ?? ''] ?? account ?? 'Nobody',
    character: 'cat',
    stats: { score } as PlayerStats,
  });
  const result: MatchResult = { matchId: 'm', winner, reason: 'elimination', durationMs: 60_000, players: [player(one, 0), player(two, 1)] as PerPlayer<ResultLine>, ...more };
  ranking.record(result, [one[0], two[0]]);
}

const names = (ranking: Ranking): string[] => ranking.view(null).top.map(({ name }) => name);

describe('the shared leaderboard', () => {
  it('adds up the scores of all matches, and puts the most points first', () => {
    const ranking = new Ranking();
    play(ranking, 0, ['ana', 900], ['ben', 300]);
    play(ranking, 1, ['ana', 200], ['ben', 1200]);
    play(ranking, null, ['cy', 700], ['ana', 100]);
    expect(ranking.view('ana')).toEqual({
      top: [
        { rank: 1, isBot: false, name: 'Ben', character: 'cat', score: 1500, best: 1200, wins: 1, matches: 2 },
        { rank: 2, isBot: false, name: 'Ana', character: 'cat', score: 1200, best: 900, wins: 1, matches: 3 },
        { rank: 3, isBot: false, name: 'Cy', character: 'cat', score: 700, best: 700, wins: 0, matches: 1 },
      ],
      me: { rank: 2, isBot: false, name: 'Ana', character: 'cat', score: 1200, best: 900, wins: 1, matches: 3 },
      total: 3,
      isKept: false,
      isComplete: true,
    });
  });

  it('puts someone who keeps playing before someone with one great match', () => {
    const ranking = new Ranking();
    play(ranking, 0, ['ana', 1000], ['ben', 300]);
    expect(names(ranking)).toEqual(['Ana', 'Ben']);
    // Lost matches count as well.
    for (let i = 0; i < 3; i++) play(ranking, 0, ['cy', 10], ['ben', 300]);
    expect(names(ranking)).toEqual(['Ben', 'Ana', 'Cy']);
    expect(ranking.view('ben').me).toMatchObject({ score: 1200, best: 300, wins: 0, matches: 4 });
  });

  it('settles equal scores by wins, and then by fewer matches', () => {
    const ranking = new Ranking();
    play(ranking, 0, ['ana', 500], ['ben', 480]);
    play(ranking, 0, ['cy', 490], ['ben', 10]);
    play(ranking, 1, ['cy', 10], ['ben', 10]);
    // Everyone has 500 points and one win. Ana needed one match for that, Cy two and Ben three.
    expect(names(ranking)).toEqual(['Ana', 'Cy', 'Ben']);
  });

  it('shows the latest name and character', () => {
    const ranking = new Ranking();
    play(ranking, 0, ['ana', 900], ['ben', 300]);
    const players = ['Ana Maria', 'Ben'].map((name, slot): ResultLine => ({ playerId: `p${slot}`, name, character: 'dragon', isBot: false, hasLeft: false, place: 2 - slot, stats: { score: 5 } as PlayerStats }));
    play(ranking, 1, ['ana', 5], ['ben', 5], { players: players as PerPlayer<ResultLine> });
    expect(ranking.view('ana').me).toMatchObject({ name: 'Ana Maria', character: 'dragon', best: 900, matches: 2 });
  });

  it('knows a player by their account, and not by their name', () => {
    const ranking = new Ranking();
    play(ranking, 0, ['ana', 900], ['ben', 300]);
    ranking.rename('ana', 'Ben');
    ranking.rename('cy', 'Ana');
    ranking.rename(null, 'Ana');
    expect(names(ranking)).toEqual(['Ben', 'Ben']);
    expect(ranking.view('ana').me).toMatchObject({ rank: 1, best: 900, wins: 1, matches: 1 });
  });

  it('counts only matches that were really played', () => {
    const ranking = new Ranking();
    // Both gone, somebody left at once, the same browser on both sides, and two who did not say who they are.
    play(ranking, null, ['ana', 900], ['ben', 300], { reason: 'abandoned' });
    play(ranking, 0, ['ana', 900], ['ben', 300], { reason: 'forfeit', durationMs: 5000 });
    play(ranking, 0, ['ana', 900], ['ana', 300]);
    play(ranking, 0, [null, 900], [null, 300]);
    expect(ranking.view('ana')).toMatchObject({ top: [], me: null, total: 0 });
    // Leaving later is a defeat like any other.
    play(ranking, 0, ['ana', 900], ['ben', 300], { reason: 'forfeit', durationMs: 20_000 });
    play(ranking, 0, [null, 5000], ['cy', 100]);
    expect(names(ranking)).toEqual(['Ana', 'Ben', 'Cy']);
  });

  it('tells players further down where they stand, and never shows anybody an account', () => {
    const ranking = new Ranking();
    for (let i = 0; i < 120; i += 2) play(ranking, 0, [`account-${i}`, 1000 - i], [`account-${i + 1}`, 999 - i]);
    const view = ranking.view('account-107');
    expect(view.top).toHaveLength(100);
    expect(view.me).toMatchObject({ rank: 108, best: 893 });
    expect(view.total).toBe(120);
    expect(Object.keys(view.me!).sort()).toEqual(['best', 'character', 'isBot', 'matches', 'name', 'rank', 'score', 'wins']);
    expect(ranking.view('somebody else').me).toBeNull();
  });

  it('has a place for bots too, and says that they are bots', () => {
    const ranking = new Ranking();
    play(ranking, 1, ['ana', 200], [accountOfBot('Mochi'), 700]);
    expect(ranking.view('ana').top.map(({ name, isBot, best }) => [name, isBot, best])).toEqual([[accountOfBot('Mochi'), true, 700], ['Ana', false, 200]]);
    // Whatever someone calls themselves, that does not make them a bot.
    ranking.rename('ana', 'bot:Mochi');
    expect(ranking.view('ana').me).toMatchObject({ isBot: false });
  });

  it('counts a draw in a squad only for those who share the first place', () => {
    const store = new FakeStore();
    const ranking = new Ranking(store);
    const line = (name: string, place: number): ResultLine => ({ playerId: name, name, character: 'cat', isBot: false, hasLeft: false, place, stats: { score: 10 } as PlayerStats });
    ranking.record({ matchId: 'm', winner: null, reason: 'elimination', durationMs: 60_000, players: [line('A', 1), line('B', 4), line('C', 1), line('D', 3)] as PerPlayer<ResultLine> }, ['a', 'b', 'c', 'd']);
    return ranking.close().then(() => expect(['a', 'b', 'c', 'd'].map((account) => store.saved.get(account)!.draws)).toEqual([1, 0, 1, 0]));
  });

  it('keeps the best 5,000 players', async () => {
    const store = new FakeStore();
    const ranking = new Ranking(store);
    await ranking.close();
    for (let i = 0; i < 5000; i += 2) play(ranking, 0, [`a${i}`, 10 + i], [`a${i + 1}`, 11 + i]);
    play(ranking, 0, ['ana', 9000], ['ben', 8000]);
    expect(ranking.view('ana')).toMatchObject({ total: 5000, me: { rank: 1 } });
    expect(ranking.view('a0').me).toBeNull();
    await ranking.close();
    expect(store.saved.size).toBe(5000);
    expect([store.saved.has('a0'), store.saved.has('a1'), store.saved.has('a2'), store.saved.has('ana')]).toEqual([false, false, true, true]);
  });
});

/** A database in memory that can be out of order. */
class FakeStore implements RankingStore {
  readonly saved = new Map<string, Standing>();
  isDown = false;
  calls = 0;
  /** Set to make every request wait. */
  gate: Promise<void> | null = null;

  constructor(saved: Record<string, Standing> = {}) {
    for (const [account, standing] of Object.entries(saved)) this.saved.set(account, standing);
  }

  async load(): Promise<Map<string, Standing>> {
    await this.enter();
    return new Map(this.saved);
  }

  async save(standings: ReadonlyMap<string, Standing>): Promise<void> {
    const copy = [...standings];
    await this.enter();
    for (const [account, standing] of copy) this.saved.set(account, standing);
  }

  async remove(accounts: string[]): Promise<void> {
    await this.enter();
    for (const account of accounts) this.saved.delete(account);
  }

  private async enter(): Promise<void> {
    this.calls++;
    await this.gate;
    if (this.isDown) throw new Error('out of order');
  }
}

const standing = (name: string, best: number, matches = 1, wins = 0): Standing => ({ name, character: 'lion', matches, wins, draws: 0, score: best * matches, best });

describe('a leaderboard with a database', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockReturnValue();
    vi.spyOn(console, 'info').mockReturnValue();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('continues where the last server stopped', async () => {
    const store = new FakeStore({ ana: standing('Ana', 800, 4, 3) });
    const first = new Ranking(store);
    expect(first.state).toBe('loading');
    expect(first.view('ana')).toMatchObject({ top: [], isKept: true, isComplete: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(first.state).toBe('kept');
    expect(first.view('ana')).toMatchObject({ me: { rank: 1, score: 3200, best: 800, wins: 3, matches: 4 }, isKept: true, isComplete: true });
    play(first, 0, ['ana', 500], ['ben', 950]);
    await first.close();

    const second = new Ranking(store);
    await vi.advanceTimersByTimeAsync(0);
    expect(second.view('ana')).toEqual(first.view('ana'));
    expect(second.view('ben').me).toMatchObject({ rank: 2, score: 950, best: 950, matches: 1 });
    expect(second.view('ana').me).toMatchObject({ rank: 1, score: 3700, best: 800, wins: 4, matches: 5 });
  });

  it('counts matches while the database is out of order, and brings everything together afterwards', async () => {
    const store = new FakeStore({ ana: standing('Ana', 800, 4, 3), cy: standing('Cy', 10) });
    store.isDown = true;
    const ranking = new Ranking(store);
    await vi.advanceTimersByTimeAsync(0);
    expect(ranking.state).toBe('unreachable');
    play(ranking, 0, ['ana', 500], ['ben', 950]);
    expect(ranking.view('ana')).toMatchObject({ me: { rank: 2, best: 500, matches: 1 }, isComplete: false });
    // It waits longer after each failure, instead of asking all the time.
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(store.calls).toBeLessThan(20);
    store.isDown = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ranking.state).toBe('kept');
    expect(ranking.view('ana')).toMatchObject({ me: { rank: 1, score: 3700, best: 800, wins: 4, matches: 5 }, total: 3, isComplete: true });
    expect(store.saved.get('ana')).toMatchObject({ score: 3700, best: 800, wins: 4, matches: 5 });
    expect(store.saved.get('ben')).toMatchObject({ best: 950, matches: 1 });
  });

  it('saves a new name', async () => {
    const store = new FakeStore({ ana: standing('Ana', 800, 4, 3) });
    const ranking = new Ranking(store);
    await vi.advanceTimersByTimeAsync(0);
    ranking.rename('ana', 'Anita');
    await ranking.close();
    expect(store.saved.get('ana')).toEqual(standing('Anita', 800, 4, 3));
    // Nothing new, so nobody has to know.
    const { calls } = store;
    ranking.rename('ana', 'Anita');
    await ranking.close();
    expect(store.calls).toBe(calls);
  });

  it('collects what changes, instead of writing all the time', async () => {
    const store = new FakeStore();
    const ranking = new Ranking(store);
    await vi.advanceTimersByTimeAsync(0);
    play(ranking, 0, ['ana', 500], ['ben', 950]);
    await vi.advanceTimersByTimeAsync(0);
    expect([store.calls, store.saved.size]).toEqual([2, 2]);
    // Someone who changes their name four times a second for a minute.
    for (let i = 0; i < 240; i++) {
      ranking.rename('ana', `Ana ${i}`);
      await vi.advanceTimersByTimeAsync(250);
    }
    await vi.advanceTimersByTimeAsync(20_000);
    expect(store.calls).toBeLessThanOrEqual(2 + 4);
    expect(store.saved.get('ana')).toMatchObject({ name: 'Ana 239', best: 500 });
    // Afterwards, there is nothing left to do.
    const { calls } = store;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.calls).toBe(calls);
  });

  it('saves a match again if that failed', async () => {
    const store = new FakeStore();
    const ranking = new Ranking(store);
    await vi.advanceTimersByTimeAsync(0);
    store.isDown = true;
    play(ranking, 0, ['ana', 500], ['ben', 950]);
    await vi.advanceTimersByTimeAsync(0);
    expect([ranking.state, store.saved.size]).toEqual(['unreachable', 0]);
    // Whoever plays meanwhile notices nothing.
    expect(ranking.view('ana')).toMatchObject({ total: 2, isComplete: true });
    store.isDown = false;
    await vi.advanceTimersByTimeAsync(2000);
    expect([ranking.state, store.saved.size]).toEqual(['kept', 2]);
  });

  it('forgets no match that ends while another one is being saved', async () => {
    const store = new FakeStore();
    const ranking = new Ranking(store);
    await vi.advanceTimersByTimeAsync(0);
    let open = (): void => undefined;
    store.gate = new Promise((done) => (open = done));
    play(ranking, 0, ['ana', 500], ['ben', 950]);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.calls).toBe(2);
    play(ranking, 0, ['ana', 700], ['cy', 100]);
    open();
    await ranking.close();
    expect(store.saved.get('ana')).toMatchObject({ score: 1200, best: 700, wins: 2, matches: 2 });
    expect([...store.saved.keys()].sort()).toEqual(['ana', 'ben', 'cy']);
  });
});

describe('the database at Upstash', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockReturnValue();
    vi.spyOn(console, 'info').mockReturnValue();
  });
  afterEach(() => void vi.restoreAllMocks());

  it('gives back what it was given', async () => {
    const { url, token, commands } = await openDatabase();
    const store = rankingStore({ url, token }, 'duel');
    expect(await store.load()).toEqual(new Map());
    const standings = new Map([['ana', standing('Ana "Bo" Ñ 🎆', 800, 4, 3)], ['ben', standing('Ben', 0)]]);
    await store.save(standings);
    expect(await store.load()).toEqual(standings);
    await store.remove(['ana']);
    expect([...(await store.load()).keys()]).toEqual(['ben']);
    expect(commands.map(([name]) => name)).toEqual(['HGETALL', 'HSET', 'HGETALL', 'HDEL', 'HGETALL']);
  });

  it('leaves out entries that make no sense', async () => {
    const { url, token, hash } = await openDatabase();
    const good = standing('Ana', 800, 4, 3);
    hash.set('good', JSON.stringify(good));
    for (const [i, bad] of ['', 'null', '5', '[]', '{', '{}', JSON.stringify({ ...good, name: ' ' }), JSON.stringify({ ...good, character: 'wolf' }), JSON.stringify({ ...good, best: '9' }), JSON.stringify({ ...good, score: -5 }), JSON.stringify({ ...good, wins: -1 }), JSON.stringify({ ...good, matches: 1.5 })].entries()) {
      hash.set(`bad-${i}`, bad);
    }
    expect(await rankingStore({ url, token }, 'duel').load()).toEqual(new Map([['good', good]]));
  });

  it('lets players from before scores were added up begin with their best one', async () => {
    const { url, token, hash } = await openDatabase();
    const { score: _, ...old } = standing('Ana', 800, 4, 3);
    hash.set('ana', JSON.stringify(old));
    const ranking = new Ranking(rankingStore({ url, token }, 'duel'));
    await until('the leaderboard', () => ranking.state === 'kept');
    expect(ranking.view('ana').me).toMatchObject({ score: 800, best: 800, matches: 4 });
    play(ranking, 1, ['ana', 150], ['ben', 100]);
    expect(ranking.view('ana').me).toMatchObject({ score: 950, best: 800, matches: 5 });
    await ranking.close();
    expect(JSON.parse(hash.get('ana')!)).toMatchObject({ score: 950, best: 800 });
  });

  it('says what is wrong, but not the password', async () => {
    const { url, token } = await openDatabase();
    const failure = await rankingStore({ url: url, token: 'the-wrong-token' }, 'duel').load().catch((error: Error) => error.message);
    expect(failure).toBe('HGETALL failed: WRONGPASS invalid or missing auth token');
    const nobody = createServer((_request, response) => void response.writeHead(502).end('<html>Bad gateway</html>'));
    await new Promise<void>((done) => nobody.listen(0, done));
    onTestFinished(() => void nobody.close());
    const other = rankingStore({ url: `http://localhost:${(nobody.address() as AddressInfo).port}`, token: token }, 'duel');
    await expect(other.save(new Map([['ana', standing('Ana', 1)]]))).rejects.toThrow('HSET failed: status 502');
  });

  it('keeps the two leaderboards apart', async () => {
    const { url, token, hashes } = await openDatabase();
    const boards = (): Leaderboards => new Leaderboards((mode) => rankingStore({ url, token }, mode));
    const first = boards();
    const line = (name: string, place: number): ResultLine => ({ playerId: name, name, character: 'cat', isBot: false, hasLeft: false, place, stats: { score: 10 } as PlayerStats });
    const result: MatchResult = { matchId: 'm', winner: 0, reason: 'elimination', durationMs: 60_000, players: [line('Ana', 1), line('Ben', 2)] as PerPlayer<ResultLine> };
    first.record('squad', result, ['ana', 'ben']);
    first.record('duel', result, ['cy', null]);
    await first.close();
    expect([...hashes].map(([key, hash]) => [key, [...hash.keys()]])).toEqual([['bomberwaks:ranking', ['cy']], ['bomberwaks:ranking:squad', ['ana', 'ben']], ['bomberwaks:bots', []]]);
    const second = boards();
    await until('both leaderboards', () => second.state === 'kept');
    expect([second.view('duel', 'ana').total, second.view('squad', 'ana').me?.rank]).toEqual([1, 1]);
    await second.close();
  });

  it('works together with the leaderboard', async () => {
    const { url, token, hash } = await openDatabase();
    const first = new Ranking(rankingStore({ url, token }, 'duel'));
    play(first, 0, ['ana', 500], ['ben', 950]);
    await first.close();
    expect(hash.size).toBe(2);
    const second = new Ranking(rankingStore({ url, token }, 'duel'));
    await until('the leaderboard', () => second.state === 'kept');
    expect(second.view('ana')).toEqual(first.view('ana'));
  });
});
