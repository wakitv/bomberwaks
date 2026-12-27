import { describe, expect, it } from 'vitest';
import { CHARACTERS, cleanName, seededRandom, type Profile } from '@bomberwaks/shared';
import { BotRoster } from '../src/bot/BotRoster';
import { botStore } from '../src/UpstashStore';
import { TestClient, openDatabase, startServer, until } from './network';

const ANA: Profile = { name: 'Ana', character: 'tiger' };
const BEN: Profile = { name: 'Ben', character: 'dog' };

describe('the bots', () => {
  const invite = (roster: BotRoster, person: Profile, busy: string[] = [], seed = 1): Profile =>
    roster.invite({ table: [person], busy: new Set(busy) }, seededRandom(seed));

  it('are twenty from the beginning, two for each character', () => {
    const roster = new BotRoster();
    expect(roster.size).toBe(20);
    const all: Profile[] = [];
    while (all.length < 20) all.push(invite(roster, { name: 'Ana', character: 'tiger' }, all.map(({ name }) => name), all.length));
    expect(roster.size).toBe(20);
    expect(new Set(all.map(({ name }) => name)).size).toBe(20);
    for (const id of CHARACTERS) expect(all.filter(({ character }) => character === id)).toHaveLength(2);
  });

  it('have a name with four digits', () => {
    const roster = new BotRoster();
    const random = seededRandom(4);
    const busy = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const { name } = roster.invite({ table: [ANA], busy }, random);
      expect(name).toMatch(/^[A-Z][a-z]+\d{4}$/);
      expect(cleanName(name)).toBe(name);
      busy.add(name);
    }
    // With all twenty in a room, new ones are made up.
    expect([busy.size, roster.size]).toEqual([100, 100]);
  });

  it('take turns: whoever has played least is next', () => {
    const roster = new BotRoster();
    const played = new Map<string, number>();
    for (let match = 1; match <= 100; match++) {
      const { name } = invite(roster, match % 2 ? ANA : BEN, [], match);
      roster.countMatch([name]);
      played.set(name, (played.get(name) ?? 0) + 1);
      const counts = [...played.values()];
      // Nobody plays again before everyone has had their turn.
      expect(Math.max(...counts)).toBe(Math.ceil(match / 20));
    }
    expect([...played.values()]).toEqual(Array(20).fill(5));
  });

  it('have four different characters at a table, as long as they have played equally often', () => {
    for (let seed = 0; seed < 50; seed++) {
      const roster = new BotRoster();
      const random = seededRandom(seed);
      const table: Profile[] = [ANA];
      while (table.length < 4) table.push(roster.invite({ table, busy: new Set() }, random));
      expect(new Set(table.map(({ character }) => character)).size).toBe(4);
    }
  });

  it('never sit next to a person who has the same name', () => {
    for (let seed = 0; seed < 100; seed++) expect(invite(new BotRoster(), { ...BEN, name: 'KULAS0321' }, [], seed).name).not.toBe('Kulas0321');
  });

  it('still know after a restart whose turn it is', async () => {
    const { url, token, hashes } = await openDatabase();
    const first = new BotRoster(botStore({ url, token }));
    const { name } = invite(first, ANA);
    first.countMatch([name]);
    await first.close();
    const saved = hashes.get('bomberwaks:bots')!;
    expect(saved.size).toBe(20);
    expect(JSON.parse(saved.get(name)!)).toMatchObject({ name, matches: 1 });
    // One from before they took turns, and one that makes no sense.
    saved.set('Waffles0007', '{"name":"Waffles0007","character":"cat","met":["ana"]}');
    saved.set('Broken0001', '{"name":"Broken0001","character":"unicorn"}');
    const second = new BotRoster(botStore({ url, token }));
    // This match begins before the database has answered.
    second.countMatch([name]);
    await until('the bots', () => second.size > 20);
    expect(second.size).toBe(21);
    await second.close();
    expect(JSON.parse(saved.get(name)!)).toMatchObject({ matches: 2 });
    for (let seed = 0; seed < 50; seed++) expect(invite(second, ANA, [], seed).name).not.toBe(name);
  });

  it('are never in two rooms at once, and a new search brings another one', async () => {
    const { url, roster } = await startServer({ botOfferMs: 30, botFillMs: 60 });
    const people = await Promise.all(['One', 'Two'].map((name) => TestClient.connect(url, { name, account: `the-secret-of-${name}-1234567` })));
    // One after the other, so that they do not find each other.
    const names: string[] = [];
    const meet = async (person: TestClient): Promise<void> => {
      await person.find('duel');
      await until('an opponent', () => person.room?.members.every(Boolean));
      names.push(person.room!.members.find((member) => member!.isBot)!.name);
    };
    for (const person of people) await meet(person);
    for (let i = 0; i < 4; i++) {
      await people[0]!.ask('room:leave');
      people[0]!.room = null;
      await meet(people[0]!);
    }
    expect(new Set(names).size).toBe(6);
    expect(roster.size).toBe(20);
  });
});
