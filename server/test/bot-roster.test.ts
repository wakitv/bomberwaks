import { describe, expect, it } from 'vitest';
import { cleanName, seededRandom, type Profile } from '@bomberwaks/shared';
import { BotRoster } from '../src/bot/BotRoster';
import { botStore } from '../src/UpstashStore';
import { TestClient, openDatabase, startServer, until } from './network';

const ANA: Profile = { name: 'Ana', character: 'tiger' };
const BEN: Profile = { name: 'Ben', character: 'dog' };

describe('the bots', () => {
  const invite = (roster: BotRoster, person: Profile, account: string | null, busy: string[] = [], seed = 1): Profile =>
    roster.invite({ table: [person], people: account ? [account] : [], busy: new Set(busy) }, seededRandom(seed));

  it('have a name with four digits, and a character of their own', () => {
    const roster = new BotRoster();
    const random = seededRandom(4);
    const busy = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const table: Profile[] = [ANA];
      while (table.length < 4) table.push(roster.invite({ table, people: ['ana'], busy }, random));
      for (const { name } of table.slice(1)) {
        expect(name).toMatch(/^[A-Z][a-z]+\d{4}$/);
        expect(cleanName(name)).toBe(name);
        busy.add(name);
      }
      expect(new Set(table.map(({ character }) => character)).size).toBe(4);
    }
    expect(busy.size).toBe(300);
    expect(roster.size).toBe(300);
  });

  it('come back to those who know them', () => {
    const roster = new BotRoster();
    const first = invite(roster, ANA, 'ana');
    const second = invite(roster, BEN, 'ben', [first.name], 2);
    expect(second.name).not.toBe(first.name);
    for (let seed = 0; seed < 20; seed++) {
      expect(invite(roster, ANA, 'ana', [], seed)).toEqual(first);
      expect(invite(roster, BEN, 'ben', [], seed)).toEqual(second);
    }
    expect(roster.size).toBe(2);
  });

  it('are replaced by another free one, and by a new one only when all are playing', () => {
    const roster = new BotRoster();
    const first = invite(roster, ANA, 'ana');
    const second = invite(roster, BEN, 'ben', [first.name], 2);
    // Somebody else plays against the one that Ana knows.
    expect(invite(roster, ANA, 'ana', [first.name])).toEqual(second);
    expect(roster.size).toBe(2);
    const third = invite(roster, ANA, 'ana', [first.name, second.name], 3);
    expect([first.name, second.name]).not.toContain(third.name);
    expect(roster.size).toBe(3);
  });

  it('never sit next to a person who has the same name', () => {
    const roster = new BotRoster();
    const { name } = invite(roster, ANA, 'ana');
    expect(invite(roster, { ...BEN, name: name.toUpperCase() }, 'ana', [], 2).name).not.toBe(name);
  });

  it('are still there after the server was restarted', async () => {
    const { url, token, hashes } = await openDatabase();
    const first = new BotRoster(botStore({ url, token }));
    const bot = invite(first, ANA, 'ana');
    await first.close();
    const saved = hashes.get('bomberwaks:bots')!;
    expect([...saved]).toEqual([[bot.name, JSON.stringify({ ...bot, met: ['ana'] })]]);
    saved.set('Broken0001', '{"name":"Broken0001","character":"unicorn"}');
    const second = new BotRoster(botStore({ url, token }));
    await until('the bots', () => second.size > 0);
    expect(second.size).toBe(1);
    expect(invite(second, ANA, 'ana', [], 9)).toEqual(bot);
    await second.close();
  });

  it('are never in two rooms at once', async () => {
    const { url, roster } = await startServer({ botOfferMs: 30, botFillMs: 60 });
    const people = await Promise.all(['One', 'Two'].map((name) => TestClient.connect(url, { name, account: `the-secret-of-${name}-1234567` })));
    // One after the other, so that they do not find each other.
    const names: string[] = [];
    for (const person of people) {
      await person.find('duel');
      await until('an opponent', () => person.room?.members.every(Boolean));
      names.push(person.room!.members.find((member) => member!.isBot)!.name);
    }
    expect(new Set(names).size).toBe(2);
    expect(roster.size).toBe(2);
    // Whoever leaves can meet the same one again.
    await people[0]!.ask('room:leave');
    people[0]!.room = null;
    await people[0]!.find('duel');
    await until('the same opponent', () => people[0]!.room?.members.every(Boolean));
    expect(people[0]!.room!.members.find((member) => member!.isBot)!.name).toBe(names[0]);
    expect(roster.size).toBe(2);
  });
});
