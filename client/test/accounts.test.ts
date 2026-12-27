import { describe, expect, it } from 'vitest';
import { CHARACTERS, seededRandom, type PlayerSlot, type PlayerStats, type Profile } from '@bomberwaks/shared';
import { Accounts, type FinishedMatch } from '../src/accounts';
import type { SafeStorage } from '../src/multiplayer/storage';

class Memory implements SafeStorage {
  private readonly values = new Map<string, string>();

  get(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  set(key: string, value: string): void {
    this.values.set(key, value);
  }
}

/** A browser on one device. Each tab has a memory of its own, and all of them share another one. */
class Browser {
  readonly device = new Memory();
  private readonly seats = new Map<string, SafeStorage>();
  private readonly random = seededRandom(7);

  /** Opens the page in a new tab, or again in the same one. */
  open(tab: SafeStorage = new Memory()): Promise<Accounts> {
    return Accounts.open(this.device, tab, this.random, async (id, insist) => {
      if (this.seats.has(id) && !insist) return false;
      this.close(tab);
      this.seats.set(id, tab);
      return true;
    });
  }

  close(tab: SafeStorage): void {
    for (const [id, who] of this.seats) if (who === tab) this.seats.delete(id);
  }

  get saved(): { accounts: Profile[]; rivals: Profile[] } {
    return JSON.parse(this.device.get('accounts')!);
  }
}

let matches = 0;

/** What the server reports about a match. The numbers are the scores. */
function finished(winner: PlayerSlot | null, one: [string, number], two: [string, number]): FinishedMatch {
  const line = ([name, score]: [string, number], slot: PlayerSlot) => ({
    playerId: `p${slot}`,
    name,
    character: CHARACTERS[slot]!,
    stats: { score } as PlayerStats,
  });
  return { matchId: `m${++matches}`, winner, players: [line(one, 0), line(two, 1)] };
}

describe('the accounts of a browser', () => {
  it('begin with a made-up name, and are still there the next time', async () => {
    const browser = new Browser();
    const tab = new Memory();
    const first = await browser.open(tab);
    expect(first.current.name).toMatch(/^Player \d{3}$/);
    expect(CHARACTERS).toContain(first.current.character);
    first.rename('Ana');
    first.setCharacter('panda');
    browser.close(tab);
    expect((await browser.open()).current).toEqual({ ...first.current, name: 'Ana', character: 'panda' });
  });

  it('take over the name from before there were accounts', async () => {
    const browser = new Browser();
    browser.device.set('name', 'Ana');
    expect((await browser.open()).current.name).toBe('Ana');
  });

  it('are different in two windows at the same time, also after a reload', async () => {
    const browser = new Browser();
    const [left, right] = [new Memory(), new Memory()];
    const one = await browser.open(left);
    const two = await browser.open(right);
    expect(two.current.id).not.toBe(one.current.id);
    expect(two.current.name).not.toBe(one.current.name);
    // Whoever only looks around leaves nothing behind.
    expect(browser.saved.accounts).toHaveLength(1);
    two.settle();
    expect(browser.saved.accounts).toHaveLength(2);
    expect((await browser.open(right)).current).toEqual(two.current);
    expect((await browser.open(left)).current).toEqual(one.current);
  });

  it('keep their record under a new name, and someone new gets a new one', async () => {
    const browser = new Browser();
    const accounts = await browser.open();
    accounts.rename('Ana');
    expect(accounts.isEstablished).toBe(false);
    accounts.record(finished(0, ['Ana', 500], ['Ben', 100]), 0, false);
    expect(accounts.isEstablished).toBe(true);
    accounts.rename('Anna');
    expect(accounts.current).toMatchObject({ name: 'Anna', matches: 1, wins: 1, best: 500 });

    const { id } = accounts.current;
    accounts.add('Carla');
    expect(accounts.current).toMatchObject({ name: 'Carla', matches: 0, best: 0 });
    expect(accounts.find('ANNA')?.id).toBe(id);
    accounts.switchTo(id);
    expect(accounts.current).toMatchObject({ name: 'Anna', best: 500 });
  });

  it('survive whatever is in the storage', async () => {
    const strange = [
      'not even JSON',
      'null',
      '[]',
      '{"accounts":5,"rivals":{},"counted":"x"}',
      '{"accounts":[null,7,{"id":3,"name":"X"},{"id":"a"},{"id":"b","name":"  "}],"current":{}}',
    ];
    for (const text of strange) {
      const browser = new Browser();
      browser.device.set('accounts', text);
      const accounts = await browser.open();
      expect(accounts.current.name).toMatch(/^Player/);
      expect(accounts.board).toEqual([]);
      expect(accounts.record(finished(0, ['A', 5], ['B', 3]), 0, false)).toBe(false);
      expect(accounts.board).toHaveLength(2);
    }
    const browser = new Browser();
    browser.device.set('accounts', '{"accounts":[{"id":"a","name":"Ana","character":"dodo","matches":-4,"wins":2,"draws":"1","best":1e999}]}');
    expect((await browser.open()).current).toEqual({ id: 'a', name: 'Ana', character: CHARACTERS[0], matches: 2, wins: 2, draws: 0, best: 0 });
  });
});

describe('the leaderboard', () => {
  async function ana(browser = new Browser()): Promise<Accounts> {
    const accounts = await browser.open();
    accounts.rename('Ana');
    return accounts;
  }

  it('shows everyone who has played, the best score first', async () => {
    const accounts = await ana();
    expect(accounts.board).toEqual([]);
    accounts.record(finished(1, ['Ana', 340], ['Ben', 900]), 0, false);
    accounts.record(finished(null, ['Hard bot', 410], ['Ana', 220]), 1, true);
    expect(accounts.board).toMatchObject([
      { name: 'Ben', kind: 'rival', matches: 1, wins: 1, draws: 0, best: 900 },
      { name: 'Hard bot', kind: 'bot', matches: 1, wins: 0, draws: 1, best: 410 },
      { name: 'Ana', kind: 'me', matches: 2, wins: 0, draws: 1, best: 340 },
    ]);
  });

  it('counts no match twice, not even after a reload', async () => {
    const browser = new Browser();
    const tab = new Memory();
    const accounts = await browser.open(tab);
    const match = finished(0, ['Ana', 340], ['Ben', 100]);
    accounts.record(match, 0, false);
    accounts.record(match, 0, false);
    (await browser.open(tab)).record(match, 0, false);
    expect((await browser.open(tab)).board.map(({ matches }) => matches)).toEqual([1, 1]);
  });

  it('knows a new best score, but not in the first match', async () => {
    const accounts = await ana();
    const play = (score: number): boolean => accounts.record(finished(0, ['Ana', score], ['Ben', 0]), 0, false);
    expect([play(300), play(299), play(300), play(301)]).toEqual([false, false, false, true]);
    // The same answer when the result is shown again.
    const match = finished(0, ['Ana', 400], ['Ben', 0]);
    expect([accounts.record(match, 0, false), accounts.record(match, 0, false)]).toEqual([true, true]);
  });

  it('counts each of two windows once when they play against each other', async () => {
    const browser = new Browser();
    const [one, two] = [await browser.open(), await browser.open()];
    one.rename('Ana');
    two.rename('Ben');
    const match = finished(1, ['Ana', 100], ['Ben', 700]);
    one.record(match, 0, false);
    two.record(match, 1, false);
    one.refresh();
    expect(one.board).toMatchObject([
      { name: 'Ben', kind: 'account', matches: 1, wins: 1, best: 700 },
      { name: 'Ana', kind: 'me', matches: 1, wins: 0, best: 100 },
    ]);
    expect(two.board.map(({ kind }) => kind)).toEqual(['me', 'account']);
  });

  it('does not grow forever', async () => {
    const browser = new Browser();
    const accounts = await ana(browser);
    for (let i = 0; i < 90; i++) accounts.record(finished(0, ['Ana', i], [`Guest ${i}`, i]), 0, false);
    expect(accounts.current.matches).toBe(90);
    expect(browser.saved.rivals.length).toBeLessThanOrEqual(40);
    expect(browser.saved.rivals.at(-1)!.name).toBe('Guest 89');
    expect(browser.device.get('accounts')!.length).toBeLessThan(10_000);
  });
});
