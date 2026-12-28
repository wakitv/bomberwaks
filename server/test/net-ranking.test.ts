import { describe, expect, it } from 'vitest';
import type { MatchResult } from '@bomberwaks/shared';
import type { Standing } from '../src/Ranking';
import { FAST, TestClient, openRoom, sleep, startMatch, startServer, until } from './network';

const ANA = 'the-secret-of-ana-1234567';
const BEN = 'the-secret-of-ben-1234567';
const ONE_LIFE = { ...FAST, startingLives: 1 };

/** Ben blows himself up. */
async function finish(host: TestClient, guest: TestClient): Promise<MatchResult> {
  await startMatch(host, guest);
  guest.bomb = true;
  await until('the result', () => host.result && guest.result);
  return host.result!;
}

describe('the leaderboard over the network', () => {
  it('shows everyone the same players, and each one where they stand', async () => {
    const { url } = await startServer({}, ONE_LIFE);
    const [host, guest] = await openRoom(url, [ANA, BEN]);
    const visitor = await TestClient.connect(url, { name: 'Cy' });
    expect(await visitor.ranking()).toEqual({ mode: 'duel', top: [], me: null, total: 0, isKept: false, isComplete: true });

    const { players, winner } = await finish(host, guest);
    expect(winner).toBe(0);
    const lines = [
      { rank: 1, isBot: false, name: 'Ana', character: 'tiger', score: players[0].stats.score, best: players[0].stats.score, wins: 1, matches: 1 },
      { rank: 2, isBot: false, name: 'Ben', character: 'panda', score: players[1].stats.score, best: players[1].stats.score, wins: 0, matches: 1 },
    ];
    const [one, two, three] = await Promise.all([host, guest, visitor].map((client) => client.ranking()));
    expect(one).toEqual({ mode: 'duel', top: lines, me: lines[0], total: 2, isKept: false, isComplete: true });
    expect(two).toEqual({ ...one, me: lines[1] });
    expect(three).toEqual({ ...one, me: null });
  });

  it('adds the score of a rematch to that of the first match', async () => {
    const { url } = await startServer({}, ONE_LIFE);
    const [host, guest] = await openRoom(url, [ANA, BEN]);
    const first = await finish(host, guest);
    await host.ask('match:rematch', { want: true });
    await guest.ask('match:rematch', { want: true });
    await until('the next match', () => host.result === null && host.snapshots.length > 0);
    guest.bomb = true;
    await until('the next result', () => host.result && guest.result);
    const second = (host as { result: MatchResult | null }).result!;
    const [ana, ben] = [0, 1].map((slot) => first.players[slot]!.stats.score + second.players[slot]!.stats.score);
    expect((await host.ranking()).me).toMatchObject({ score: ana, wins: 2, matches: 2 });
    expect((await guest.ranking()).me).toMatchObject({ score: ben, wins: 0, matches: 2 });
    expect(ana).toBeGreaterThan(first.players[0].stats.score);
  });

  it('knows a player again after a new visit, and nobody by their name alone', async () => {
    const { url } = await startServer({}, ONE_LIFE);
    await finish(...(await openRoom(url, [ANA, BEN])).slice(0, 2) as [TestClient, TestClient]);
    // Whoever has changed their name since then does not have to play again for that.
    const again = await TestClient.connect(url, { name: 'Ana Maria', character: 'dog', account: ANA });
    expect((await again.ranking()).me).toMatchObject({ rank: 1, name: 'Ana Maria', character: 'tiger', wins: 1 });
    await again.ask('profile:update', { name: 'Anita', character: 'dog', account: ANA });
    expect((await again.ranking()).top.map(({ name }) => name)).toEqual(['Anita', 'Ben']);
    for (const account of [undefined, null, 5, {}, 'short', ANA.slice(1), `${ANA} `, 'x'.repeat(65)]) {
      const stranger = await TestClient.connect(url, { name: 'Ana', account });
      expect((await stranger.ranking()).me).toBeNull();
      stranger.socket.disconnect();
    }
  });

  it('never tells anyone the account of somebody else', async () => {
    const saved = new Map<string, Standing>();
    const store = {
      load: async () => new Map<string, Standing>(),
      save: async (standings: ReadonlyMap<string, Standing>) => standings.forEach((standing, account) => saved.set(account, standing)),
      remove: async () => undefined,
    };
    const { url } = await startServer({}, ONE_LIFE, store);
    const [host, guest] = await openRoom(url, [ANA, BEN]);
    await finish(host, guest);
    await guest.ask('profile:update', { name: 'Benny', character: 'dog', account: BEN });
    await until('the new name', () => host.room!.members[1]!.name === 'Benny');
    const visitor = await TestClient.connect(url);
    const seen = [...host.received, ...guest.received, ...visitor.received, JSON.stringify(await visitor.ranking())].join();
    expect(saved.size).toBe(2);
    for (const secret of [ANA, BEN, ...saved.keys(), 'account']) expect(seen).not.toContain(secret);
    // The database does not get to know it either, only a key made from it.
    for (const secret of [ANA, BEN]) expect(JSON.stringify([...saved])).not.toContain(secret);
  });

  it('counts a match for those who began it', async () => {
    const { url } = await startServer({}, ONE_LIFE);
    const [host, guest] = await openRoom(url, [ANA, BEN]);
    await startMatch(host, guest);
    // Changing over to another player in the middle of a match does not help.
    const other = 'somebody-else-altogether';
    await guest.ask('profile:update', { name: 'Zoe', character: 'dog', account: other });
    guest.bomb = true;
    await until('the result', () => host.result && guest.result);
    expect(await guest.ranking()).toMatchObject({ me: null, total: 2, top: [{ name: 'Ana' }, { name: 'Ben' }] });
    // From the next match on, it is them.
    await host.ask('match:rematch', { want: true });
    await guest.ask('match:rematch', { want: true });
    await until('the next match', () => host.result === null && host.snapshots.length > 0);
    guest.bomb = true;
    await until('the next result', () => host.result && guest.result);
    expect((await guest.ranking()).me).toMatchObject({ name: 'Zoe', matches: 1 });
  });

  it('does not count matches of a browser against itself, or against someone who leaves at once', async () => {
    const { url, leaderboards } = await startServer({}, ONE_LIFE);
    const [host, guest] = await openRoom(url, [ANA, ANA]);
    await finish(host, guest);
    const [one, two] = await openRoom(url, [ANA, BEN]);
    await startMatch(one, two);
    await two.ask('room:leave');
    await until('the result', () => one.result);
    expect(one.result).toMatchObject({ winner: 0, reason: 'forfeit' });
    expect(leaderboards.view('duel', null).total).toBe(0);
  });

  it('answers a page that asks normally, and slows down one that does not', async () => {
    const { url } = await startServer();
    const client = await TestClient.connect(url);
    const replies = await Promise.all(Array.from({ length: 12 }, () => client.ask('ranking:get', { mode: 'duel' })));
    expect(replies.filter(({ ok }) => ok)).toHaveLength(6);
    expect(replies.at(-1)).toEqual({ ok: false, error: 'rate-limited' });
    await sleep(2200);
    expect((await client.ask('ranking:get', { mode: 'duel' })).ok).toBe(true);
  });
});
