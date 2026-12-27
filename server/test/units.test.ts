import { describe, expect, it } from 'vitest';
import { CHARACTERS, cleanName, parseCharacter, parseInput, parseProfile, parseRoomCode, type GameMode } from '@bomberwaks/shared';
import { loadConfig } from '../src/config';
import { Invitations, type Seeker } from '../src/Invitations';
import { Matchmaking } from '../src/Matchmaking';
import { KeyedRateLimiter, RateLimiter } from '../src/RateLimiter';
import { SessionStore, accountKey } from '../src/SessionStore';

describe('configuration', () => {
  it('offers bots after 15 seconds, and lets them in after 30, or after 10 when nobody else is online', () => {
    expect(loadConfig({})).toMatchObject({ botOfferMs: 15_000, botFillMs: 30_000, botAloneMs: 10_000, inviteMs: 10_000, rematchMs: 15_000 });
    // They never come before they were offered.
    expect(loadConfig({ BOT_OFFER_SECONDS: '40' })).toMatchObject({ botOfferMs: 40_000, botFillMs: 40_000 });
  });

  it('refuses to start in production without an allowed origin', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/CLIENT_ORIGIN is missing/);
    expect(loadConfig({}).origins).toBe('*');
  });

  it('reduces page addresses to their origin', () => {
    const { origins } = loadConfig({ CLIENT_ORIGIN: 'https://someone.github.io/bomberwaks/, http://localhost:5173' });
    expect(origins).toEqual(['https://someone.github.io', 'http://localhost:5173']);
    // Vercel shows addresses without https://, so they get copied that way.
    expect(loadConfig({ CLIENT_ORIGIN: ' my-game.vercel.app/ ' }).origins).toEqual(['https://my-game.vercel.app']);
    for (const nonsense of ['my-game', 'my game.vercel.app', 'file:///index.html', 'https://a.example,']) {
      expect(() => loadConfig({ CLIENT_ORIGIN: nonsense })).toThrow(/not a web address/);
    }
  });

  it('needs both values of the database, or none of them', () => {
    const [url, token] = ['https://calm-cat-12345.upstash.io', 'AbCd123='];
    expect(loadConfig({}).database).toBeNull();
    // Some hosts insist on a value.
    for (const nothing of ['', ' ', 'none', 'None']) expect(loadConfig({ UPSTASH_REDIS_REST_URL: nothing, UPSTASH_REDIS_REST_TOKEN: nothing }).database).toBeNull();
    // However they were copied.
    for (const [address, password] of [[url, token], [` "${url}" `, `"${token}"`], [`${url}/`, `'${token}'`], ['calm-cat-12345.upstash.io', token]]) {
      expect(loadConfig({ UPSTASH_REDIS_REST_URL: address, UPSTASH_REDIS_REST_TOKEN: password }).database).toEqual({ url, token });
    }
    expect(() => loadConfig({ UPSTASH_REDIS_REST_URL: url })).toThrow(/UPSTASH_REDIS_REST_TOKEN is missing/);
    expect(() => loadConfig({ UPSTASH_REDIS_REST_TOKEN: token })).toThrow(/UPSTASH_REDIS_REST_URL is missing/);
    // The other address of a database has its password in it, so an error must not repeat it.
    for (const wrong of ['redis://default:pa55word@calm-cat-12345.upstash.io:6379', 'http://calm-cat-12345.upstash.io', 'pa55word']) {
      const load = (): unknown => loadConfig({ UPSTASH_REDIS_REST_URL: wrong, UPSTASH_REDIS_REST_TOKEN: token });
      expect(load).toThrow(/not the REST address/);
      expect(load).not.toThrow(/pa55word/);
    }
  });

  it('explains bad values', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT must be a number/);
    expect(() => loadConfig({ FORFEIT_RULE: 'maybe' })).toThrow(/FORFEIT_RULE/);
  });
});

describe('rate limiter', () => {
  it('allows a burst and then the steady rate', () => {
    const limiter = new RateLimiter(3, 2, 0);
    expect([1, 2, 3, 4].map(() => limiter.take(0))).toEqual([true, true, true, false]);
    expect(limiter.take(500)).toBe(true);
    expect(limiter.take(500)).toBe(false);
  });

  it('keeps keys apart and forgets idle ones', () => {
    const limiter = new KeyedRateLimiter(1, 1);
    expect(limiter.take('a', 0)).toBe(true);
    expect(limiter.take('a', 0)).toBe(false);
    expect(limiter.take('b', 0)).toBe(true);
    limiter.sweep(2000);
    expect(limiter.take('a', 2000)).toBe(true);
  });
});

describe('sessions', () => {
  it('opens only with the exact secret token', () => {
    const store = new SessionStore();
    const { session, token } = store.create({ name: 'Ana' });
    expect(store.resume(token)).toBe(session);
    expect(store.resume(session.playerId)).toBeNull();
    expect(store.resume(token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A'))).toBeNull();
    for (const junk of [null, undefined, 42, {}, '', 'x'.repeat(5000)]) expect(store.resume(junk)).toBeNull();
    expect(JSON.stringify(store.find(session.playerId))).not.toContain(token);
  });

  it('gives a name and a character to whoever brings none', () => {
    const { session } = new SessionStore().create({});
    expect(session.name).toMatch(/^Player \d{3}$/);
    expect(CHARACTERS).toContain(session.character);
    expect(new SessionStore().create({ name: 'Ana', character: 'rhino' }).session).toMatchObject({ name: 'Ana', character: 'rhino' });
  });

  it('turns the secret of an account into a key that does not reveal it', () => {
    const secret = 'abcDEF_123-xyz';
    const key = accountKey(secret);
    expect(key).toMatch(/^[\w-]{43}$/);
    expect(accountKey(secret)).toBe(key);
    expect(accountKey(`${secret}0`)).not.toBe(key);
    for (const junk of [null, undefined, 42, {}, [], '', 'too short', 'x'.repeat(65), 'with a space in it', '<script>alert(1)</script>']) expect(accountKey(junk)).toBeNull();
  });

  it('forgets players who are long gone, unless they are in a room', () => {
    const store = new SessionStore();
    const { token } = store.create({ name: 'Ana' }, 0);
    const later = 60 * 60_000;
    store.sweep(() => true, later);
    expect(store.resume(token)).not.toBeNull();
    store.sweep(() => false, later);
    expect(store.resume(token)).toBeNull();
  });
});

describe('matchmaking', () => {
  const line = (online = () => 99) => {
    const found: [GameMode, string[]][] = [];
    const told: string[] = [];
    const fillAt: number[] = [];
    const queue = new Matchmaking({
      offerMs: 30_000,
      fillMs: 55_000,
      aloneMs: 10_000,
      online,
      asked: () => 0,
      onFound: (mode, playerIds) => found.push([mode, playerIds]),
      onChange: (playerId, search) => {
        told.push(`${playerId}: ${search.waiting}`);
        fillAt.push(search.fillAt);
      },
    });
    return { queue, found, told, fillAt };
  };

  it('pairs in order and never matches a player with themselves', () => {
    const { queue, found } = line();
    queue.join('a', 'duel', 0);
    queue.join('a', 'duel', 1);
    queue.tick(1);
    expect(found).toEqual([]);
    queue.join('b', 'duel', 2);
    queue.join('c', 'duel', 3);
    queue.leave('c');
    queue.join('d', 'duel', 4);
    queue.join('e', 'duel', 5);
    queue.tick(5);
    expect(found).toEqual([['duel', ['a', 'b']], ['duel', ['d', 'e']]]);
    expect(queue.size).toBe(0);
  });

  it('keeps everyone in the line of their own mode', () => {
    const { queue, found, told } = line();
    for (const id of ['a', 'b', 'c']) queue.join(id, 'squad', 0);
    queue.join('x', 'duel', 0);
    // Changing over means starting again at the end of the other line.
    expect(queue.join('c', 'duel', 1000)).toEqual({ mode: 'duel', waiting: 2, needed: 2, since: 1000, offerAt: 31_000, fillAt: 56_000, asked: 0 });
    queue.tick(1000);
    expect(found).toEqual([['duel', ['x', 'c']]]);
    expect(told).toEqual(['a: 2', 'a: 3', 'b: 3', 'a: 2', 'b: 2', 'x: 2']);
  });

  it('offers bots after a while, and brings them after another', () => {
    const { queue, found } = line();
    queue.join('a', 'duel', 0);
    expect(queue.takeBots('a', 29_999)).toEqual({ ok: false, error: 'wrong-phase' });
    expect(queue.takeBots('b', 40_000)).toEqual({ ok: false, error: 'wrong-phase' });
    queue.tick(54_999);
    expect(found).toEqual([]);
    queue.tick(55_000);
    expect(found).toEqual([['duel', ['a']]]);
    // Everyone who waits for a squad comes along with the one who does not want to wait.
    for (const [i, id] of ['one', 'two', 'three'].entries()) queue.join(id, 'squad', 60_000 + i * 20_000);
    expect(queue.takeBots('two', 111_000)).toEqual({ ok: true, data: null });
    expect(found.at(-1)).toEqual(['squad', ['two', 'one', 'three']]);
    expect(queue.size).toBe(0);
  });

  it('brings bots sooner when nobody else is online, and says so whenever that changes', () => {
    let online = 1;
    const { queue, found, fillAt } = line(() => online);
    expect(queue.join('a', 'duel', 0)).toMatchObject({ fillAt: 10_000 });
    // Someone opens the game, and may still join.
    online = 2;
    queue.tick(5000);
    queue.tick(12_000);
    expect(fillAt).toEqual([55_000]);
    expect(found).toEqual([]);
    // They leave again, and there is no reason to wait any longer.
    online = 1;
    queue.tick(13_000);
    expect(found).toEqual([['duel', ['a']]]);
    // Two who wait together for a squad are not two who could still join.
    online = 2;
    queue.join('a', 'squad', 20_000);
    queue.join('b', 'squad', 21_000);
    queue.tick(29_999);
    expect(found).toHaveLength(1);
    queue.tick(30_000);
    expect(found.at(-1)).toEqual(['squad', ['a', 'b']]);
  });

  it('remembers how long someone has waited whose connection was lost for a moment', () => {
    const { queue } = line();
    queue.join('a', 'duel', 0);
    queue.interrupt('a', 20_000);
    expect(queue.has('a')).toBe(false);
    expect(queue.join('a', 'duel', 25_000)).toMatchObject({ offerAt: 30_000 });
    // Not after a long time, and not after they have stopped the search themselves.
    queue.interrupt('a', 26_000);
    queue.tick(50_000);
    expect(queue.join('a', 'duel', 50_000)).toMatchObject({ offerAt: 80_000 });
    queue.leave('a');
    expect(queue.join('a', 'duel', 51_000)).toMatchObject({ offerAt: 81_000 });
  });
});

describe('invitations', () => {
  const hall = () => {
    const seekers: Seeker[] = [];
    const idle = new Set<string>();
    const told: string[] = [];
    const invitations = new Invitations({
      lastMs: 10_000,
      seekers: () => seekers,
      idle: () => [...idle],
      onChange: (playerId, invitation) => told.push(`${playerId}: ${invitation ? `${invitation.from}, ${invitation.mode}, ${invitation.endsAt}` : 'over'}`),
    });
    return { invitations, seekers, idle, told };
  };

  it('ask everyone who has nothing to do, once for each search', () => {
    const { invitations, seekers, idle, told } = hall();
    idle.add('b').add('c');
    seekers.push({ playerId: 'a', mode: 'duel', since: 0 });
    invitations.tick(0);
    expect(told.splice(0)).toEqual(['b: a, duel, 10000', 'c: a, duel, 10000']);
    expect([invitations.count('duel'), invitations.count('squad')]).toEqual([2, 0]);
    // Someone comes later, and someone else begins to play.
    idle.add('d').delete('c');
    invitations.tick(4000);
    expect(told.splice(0)).toEqual(['c: over', 'd: a, duel, 14000']);
    // An answer may take its time, but not for ever.
    invitations.tick(10_500);
    expect(told).toEqual([]);
    for (let now = 11_000; now < 60_000; now += 250) invitations.tick(now);
    expect(told).toEqual(['b: over', 'd: over']);
    expect(invitations.count('duel')).toBe(0);
  });

  it('are over when the search is, and come again with the next one, but not all the time', () => {
    const { invitations, seekers, idle, told } = hall();
    idle.add('b');
    for (let now = 0; now < 30_000; now += 250) {
      // Somebody searches for a second, stops, and starts again.
      seekers.length = 0;
      if (now % 2000 < 1000) seekers.push({ playerId: 'a', mode: 'duel', since: now - (now % 2000) });
      invitations.tick(now);
    }
    // Every other search, because three seconds have to pass.
    expect(told).toEqual([0, 4000, 8000, 12_000, 16_000, 20_000, 24_000, 28_000].flatMap((at) => [`b: a, duel, ${at + 10_000}`, 'b: over']));
  });

  it('leave whoever says no alone for a minute, except for other people', () => {
    const { invitations, seekers, idle, told } = hall();
    idle.add('b');
    seekers.push({ playerId: 'a', mode: 'duel', since: 0 });
    invitations.tick(0);
    invitations.decline('b', 2000);
    expect(invitations.accept('b', 'duel', 2100)).toBe(false);
    seekers[0] = { playerId: 'a', mode: 'duel', since: 20_000 };
    for (let now = 20_000; now < 61_000; now += 250) invitations.tick(now);
    expect(told).toHaveLength(1);
    seekers.push({ playerId: 'x', mode: 'squad', since: 61_000 });
    invitations.tick(61_000);
    expect(told.at(-1)).toBe('b: x, squad, 71000');
  });

  it('can be accepted once, in time, for the right mode, and while someone is there', () => {
    const { invitations, seekers, idle } = hall();
    for (const id of ['b', 'c', 'd']) idle.add(id);
    expect(invitations.accept('b', 'duel', 0)).toBe(false);
    seekers.push({ playerId: 'a', mode: 'duel', since: 0 });
    invitations.tick(0);
    expect(invitations.accept('b', 'squad', 100)).toBe(false);
    expect(invitations.accept('b', 'duel', 10_900)).toBe(true);
    expect(invitations.accept('b', 'duel', 10_900)).toBe(false);
    expect(invitations.accept('c', 'duel', 11_000)).toBe(false);
    seekers.length = 0;
    expect(invitations.accept('d', 'duel', 5000)).toBe(false);
  });
});

describe('validation', () => {
  it('accepts only well-formed input', () => {
    expect(parseInput([5, 1, 0, 1, 0])).toEqual({ seq: 5, dir: 1, alt: 0, bomb: true, ability: false });
    expect(parseInput([6, 0, 0, 0, 1])).toEqual({ seq: 6, dir: 0, alt: 0, bomb: false, ability: true });
    const bad = [null, {}, [], 'x', [1, 2, 3], [1, 1, 0, 0], [1, 1, 0, 0, 0, 0], [0, 1, 0, 0, 0], [1.5, 1, 0, 0, 0], [1, 9, 0, 0, 0], [1, 1, -1, 0, 0], [1, 1, 0, 2, 0], [1, 1, 0, true, 0], [1, 1, 0, 0, 2], [1, 1, 0, 0, true], ['1', 1, 0, 0, 0], [Infinity, 1, 0, 0, 0]];
    for (const value of bad) expect(parseInput(value)).toBeNull();
  });

  it('cleans names and codes', () => {
    expect(cleanName('  Ana \u200b\n  Maria\u202e  ')).toBe('Ana Maria');
    expect([...cleanName('🎆'.repeat(40))]).toHaveLength(14);
    expect(cleanName({ toString: () => 'x' })).toBe('');
    expect(parseRoomCode(' abc-d2f ')).toBe('ABCD2F');
    for (const value of ['ABCDE', 'ABCDEFG', 'ABCDE0', 'ABCDEI', 123456, null]) expect(parseRoomCode(value)).toBeNull();
  });

  it('accepts only the ten characters', () => {
    expect(CHARACTERS).toHaveLength(10);
    for (const id of CHARACTERS) expect(parseCharacter(id)).toBe(id);
    for (const value of ['Tiger', 'unicorn', '', 0, null, undefined, ['tiger'], { toString: () => 'tiger' }, '__proto__', 'length']) {
      expect(parseCharacter(value)).toBeNull();
    }
  });

  it('leaves out whatever makes no sense in a profile', () => {
    expect(parseProfile({ name: ' Ana ', character: 'lion', wins: 99 })).toEqual({ name: 'Ana', character: 'lion' });
    expect(parseProfile({ name: 7, character: 'lion' })).toEqual({ character: 'lion' });
    expect(parseProfile({ name: 'Ana', character: 'wolf' })).toEqual({ name: 'Ana' });
    for (const value of [null, undefined, 5, 'x', [], {}]) expect(parseProfile(value)).toEqual({});
  });
});
