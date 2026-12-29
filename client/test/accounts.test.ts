import { describe, expect, it } from 'vitest';
import { CHARACTERS, cleanName, seededRandom, type PlayerSlot, type Profile } from '@bomberwaks/shared';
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

const NOTHING = { matches: 0, wins: 0, draws: 0, score: 0, best: 0 };

let matches = 0;

/** What the server reports about a match. The numbers are the scores. */
function finished(winner: PlayerSlot | null, ...lines: [name: string, score: number, more?: Partial<FinishedMatch['players'][number]>][]): FinishedMatch {
  const players = lines.map(([name, score, more], slot) => ({
    name,
    character: CHARACTERS[slot]!,
    isBot: false,
    stats: { score },
    // Without a winner, all of them are first.
    place: winner === null || slot === winner ? 1 : 2,
    ...more,
  }));
  return { matchId: `m${++matches}`, winner, players };
}

describe('the accounts of a browser', () => {
  it('begin with a made-up name, and are still there the next time', async () => {
    const browser = new Browser();
    const tab = new Memory();
    const first = await browser.open(tab);
    expect(first.current.name).toMatch(/^[a-z]+\d{4}$/);
    expect(CHARACTERS).toContain(first.current.character);
    first.rename('Ana');
    first.pickCharacter('panda');
    browser.close(tab);
    expect((await browser.open()).current).toEqual({ ...first.current, name: 'Ana', character: 'panda' });
  });

  it('may change a name that the game has suggested, but never one of their own', async () => {
    const browser = new Browser();
    const tab = new Memory();
    const accounts = await browser.open(tab);
    const names = Array.from({ length: 200 }, () => accounts.suggestName());
    for (const name of names) expect(cleanName(name)).toBe(name);
    accounts.rename(names[0]!, true);
    accounts.record('duel', finished(0, [names[0]!, 500], ['Ben', 100]), 0);
    // Also after a match and a reload.
    const again = await browser.open(tab);
    expect(again.rename('Ana')).toBe(true);
    expect([again.rename('Anna'), again.rename('james2027', true)]).toEqual([false, false]);
    expect(again.current).toMatchObject({ name: 'Ana', records: { duel: { matches: 1, score: 500 } } });
    expect((await browser.open(tab)).rename('Anna')).toBe(false);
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

  it('are three at most, each with a record of its own', async () => {
    const browser = new Browser();
    const accounts = await browser.open();
    // Whoever has only a suggested name and no match makes room for the first one.
    expect(accounts.add('Ana')).toBe(true);
    expect(browser.saved.accounts).toHaveLength(1);
    accounts.record('duel', finished(0, ['Ana', 500], ['Ben', 100]), 0);
    const { id } = accounts.current;
    expect([accounts.add('Carla'), accounts.hasRoom, accounts.add('Dan'), accounts.hasRoom, accounts.add('Eva')]).toEqual([true, true, true, false, false]);
    expect(accounts.current).toMatchObject({ name: 'Dan', records: { duel: { matches: 0, best: 0 } } });
    expect(accounts.all.map(({ name }) => name)).toEqual(['Ana', 'Carla', 'Dan']);
    expect(accounts.find('ANA')?.id).toBe(id);
    accounts.switchTo(id);
    expect(accounts.current).toMatchObject({ name: 'Ana', records: { duel: { best: 500 } } });
  });

  it('pick their character once', async () => {
    const browser = new Browser();
    const tab = new Memory();
    const accounts = await browser.open(tab);
    expect([accounts.pickCharacter('panda'), accounts.pickCharacter('cat')]).toEqual([true, false]);
    const again = await browser.open(tab);
    expect(again.pickCharacter('cat')).toBe(false);
    expect(again.identity.character).toBe('panda');
    // Someone new picks their own.
    again.rename('Ana');
    again.add('Ben');
    expect(again.pickCharacter('cat')).toBe(true);
    again.switchTo(again.find('Ana')!.id);
    expect(again.identity.character).toBe('panda');
  });

  it('are not more because of more windows', async () => {
    const browser = new Browser();
    const windows = [await browser.open(), await browser.open(), await browser.open(), await browser.open()];
    expect(new Set(windows.map(({ current }) => current.id)).size).toBe(4);
    for (const each of windows) each.settle();
    expect(browser.saved.accounts).toHaveLength(3);
    // The next one joins one of them.
    const { id } = (await browser.open()).current;
    expect(windows.slice(0, 3).map(({ current }) => current.id)).toContain(id);
    expect(browser.saved.accounts).toHaveLength(3);
  });

  it('stay if there were more of them before', async () => {
    const browser = new Browser();
    browser.device.set('accounts', JSON.stringify({ current: 'c', accounts: [...'abcde'].map((id) => ({ id, name: `Name ${id}`, character: 'cat', matches: 1, best: 10 })) }));
    const accounts = await browser.open();
    expect(accounts.current.name).toBe('Name c');
    accounts.record('duel', finished(0, ['Name c', 5], ['Ben', 1]), 0);
    expect(browser.saved.accounts).toHaveLength(5);
    expect(accounts.add('One more')).toBe(false);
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
      expect(accounts.current.name).toMatch(/^[a-z]+\d{4}$/);
      expect(accounts.board('duel')).toEqual([]);
      expect(accounts.record('duel', finished(0, ['A', 5], ['B', 3]), 0)).toBe(false);
      expect(accounts.board('duel')).toHaveLength(2);
    }
    const browser = new Browser();
    browser.device.set('accounts', '{"accounts":[{"id":"a","name":"Ana","character":"dodo","matches":-4,"wins":2,"draws":"1","best":1e999}]}');
    expect((await browser.open()).current).toEqual({ id: 'a', name: 'Ana', character: CHARACTERS[0], isNameSuggested: false, isCharacterPicked: false, records: { duel: { matches: 2, wins: 2, draws: 0, score: 0, best: 0 }, squad: NOTHING } });
  });

  it('keep what they had before there were squads', async () => {
    const browser = new Browser();
    browser.device.set(
      'accounts',
      JSON.stringify({
        accounts: [{ id: 'a', name: 'Ana', character: 'cat', matches: 3, wins: 2, draws: 0, best: 900 }],
        rivals: [{ name: 'Ben', character: 'dog', matches: 3, wins: 1, draws: 0, best: 700, isBot: false }],
      }),
    );
    const accounts = await browser.open();
    expect(accounts.board('duel')).toMatchObject([{ name: 'Ana', matches: 3, wins: 2, score: 900, best: 900 }, { name: 'Ben', matches: 3, wins: 1, score: 700, best: 700 }]);
    expect(accounts.board('squad')).toEqual([]);
    accounts.record('duel', finished(0, ['Ana', 100], ['Ben', 50]), 0);
    expect((await browser.open()).board('duel')).toMatchObject([{ name: 'Ana', matches: 4, wins: 3, score: 1000, best: 900 }, { matches: 4 }]);
  });
});

describe('the leaderboard', () => {
  async function ana(browser = new Browser()): Promise<Accounts> {
    const accounts = await browser.open();
    accounts.rename('Ana');
    return accounts;
  }

  it('shows everyone who has played, the most points first', async () => {
    const accounts = await ana();
    expect(accounts.board('duel')).toEqual([]);
    accounts.record('duel', finished(1, ['Ana', 340], ['Ben', 900]), 0);
    accounts.record('duel', finished(null, ['Kiko', 410, { isBot: true }], ['Ana', 220]), 1);
    expect(accounts.board('duel')).toMatchObject([
      { name: 'Ben', kind: 'rival', matches: 1, wins: 1, draws: 0, best: 900 },
      { name: 'Ana', kind: 'me', matches: 2, wins: 0, draws: 1, score: 560, best: 340 },
      { name: 'Kiko', kind: 'bot', matches: 1, wins: 0, draws: 1, score: 410, best: 410 },
    ]);
  });

  it('has a list for each mode', async () => {
    const accounts = await ana();
    accounts.record('duel', finished(0, ['Ana', 300], ['Ben', 100]), 0);
    const bot = { isBot: true };
    // In a squad, those who were still in when the time ran out share the first place.
    accounts.record('squad', finished(null, ['Kiko', 500, bot], ['Ana', 450], ['Ben', 90, { place: 3 }], ['Luna', 20, { ...bot, place: 4 }]), 1);
    expect(accounts.board('duel').map(({ name, wins }) => [name, wins])).toEqual([['Ana', 1], ['Ben', 0]]);
    expect(accounts.board('squad')).toMatchObject([
      { name: 'Kiko', kind: 'bot', matches: 1, draws: 1, best: 500 },
      { name: 'Ana', kind: 'me', matches: 1, draws: 1, best: 450 },
      { name: 'Ben', kind: 'rival', matches: 1, draws: 0, best: 90 },
      { name: 'Luna', kind: 'bot', matches: 1, draws: 0, best: 20 },
    ]);
    expect(accounts.best).toBe(450);
  });

  it('says nothing about people whose match goes on without us', async () => {
    const accounts = await ana();
    const unknown = { place: null };
    accounts.record('squad', finished(null, ['Ben', 10, unknown], ['Ana', 30, { place: 4 }], ['Cy', 5, unknown], ['Luna', 9, { ...unknown, isBot: true }]), 1);
    expect(accounts.board('squad')).toMatchObject([{ name: 'Ana', matches: 1, wins: 0, draws: 0 }]);
  });

  it('counts no match twice, not even after a reload', async () => {
    const browser = new Browser();
    const tab = new Memory();
    const accounts = await browser.open(tab);
    const match = finished(0, ['Ana', 340], ['Ben', 100]);
    accounts.record('duel', match, 0);
    accounts.record('duel', match, 0);
    (await browser.open(tab)).record('duel', match, 0);
    expect((await browser.open(tab)).board('duel').map(({ matches }) => matches)).toEqual([1, 1]);
  });

  it('knows a new best score, but not in the first match', async () => {
    const accounts = await ana();
    const play = (score: number): boolean => accounts.record('duel', finished(0, ['Ana', score], ['Ben', 0]), 0);
    expect([play(300), play(299), play(300), play(301)]).toEqual([false, false, false, true]);
    // The same answer when the result is shown again.
    const match = finished(0, ['Ana', 400], ['Ben', 0]);
    expect([accounts.record('duel', match, 0), accounts.record('duel', match, 0)]).toEqual([true, true]);
  });

  it('counts each of two windows once when they play against each other', async () => {
    const browser = new Browser();
    const [one, two] = [await browser.open(), await browser.open()];
    one.rename('Ana');
    two.rename('Ben');
    const match = finished(1, ['Ana', 100], ['Ben', 700]);
    one.record('duel', match, 0);
    two.record('duel', match, 1);
    one.refresh();
    expect(one.board('duel')).toMatchObject([
      { name: 'Ben', kind: 'account', matches: 1, wins: 1, best: 700 },
      { name: 'Ana', kind: 'me', matches: 1, wins: 0, best: 100 },
    ]);
    expect(two.board('duel').map(({ kind }) => kind)).toEqual(['me', 'account']);
  });

  it('does not grow forever', async () => {
    const browser = new Browser();
    const accounts = await ana(browser);
    for (let i = 0; i < 90; i++) accounts.record('duel', finished(0, ['Ana', i], [`Guest ${i}`, i]), 0);
    expect(accounts.current.records.duel.matches).toBe(90);
    expect(browser.saved.rivals.length).toBeLessThanOrEqual(40);
    expect(browser.saved.rivals.at(-1)!.name).toBe('Guest 89');
    expect(browser.device.get('accounts')!.length).toBeLessThan(15_000);
  });
});
