import { describe, expect, it } from 'vitest';
import { cleanName, parseInput, parseRoomCode } from '@bomberwaks/shared';
import { loadConfig } from '../src/config';
import { Matchmaking } from '../src/Matchmaking';
import { KeyedRateLimiter, RateLimiter } from '../src/RateLimiter';
import { SessionStore } from '../src/SessionStore';

describe('configuration', () => {
  it('refuses to start in production without an allowed origin', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/CLIENT_ORIGIN is missing/);
    expect(loadConfig({}).origins).toBe('*');
  });

  it('reduces page addresses to their origin', () => {
    const { origins } = loadConfig({ CLIENT_ORIGIN: 'https://someone.github.io/bomberwaks/, http://localhost:5173' });
    expect(origins).toEqual(['https://someone.github.io', 'http://localhost:5173']);
    expect(() => loadConfig({ CLIENT_ORIGIN: 'someone.github.io' })).toThrow(/not a web address/);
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
    const { session, token } = store.create('Ana');
    expect(store.resume(token)).toBe(session);
    expect(store.resume(session.playerId)).toBeNull();
    expect(store.resume(token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A'))).toBeNull();
    for (const junk of [null, undefined, 42, {}, '', 'x'.repeat(5000)]) expect(store.resume(junk)).toBeNull();
    expect(JSON.stringify(store.find(session.playerId))).not.toContain(token);
  });

  it('forgets players who are long gone, unless they are in a room', () => {
    const store = new SessionStore();
    const { token } = store.create('Ana', 0);
    const later = 60 * 60_000;
    store.sweep(() => true, later);
    expect(store.resume(token)).not.toBeNull();
    store.sweep(() => false, later);
    expect(store.resume(token)).toBeNull();
  });
});

describe('matchmaking', () => {
  it('pairs in order and never matches a player with themselves', () => {
    const pairs: string[][] = [];
    const queue = new Matchmaking((first, second) => pairs.push([first, second]));
    queue.join('a');
    queue.join('a');
    expect(pairs).toEqual([]);
    queue.join('b');
    queue.join('c');
    queue.leave('c');
    queue.join('d');
    queue.join('e');
    expect(pairs).toEqual([['a', 'b'], ['d', 'e']]);
    expect(queue.size).toBe(0);
  });
});

describe('validation', () => {
  it('accepts only well-formed input', () => {
    expect(parseInput([5, 1, 0, 1])).toEqual({ seq: 5, dir: 1, alt: 0, bomb: true });
    const bad = [null, {}, [], [1, 2, 3], [0, 1, 0, 0], [1.5, 1, 0, 0], [1, 9, 0, 0], [1, 1, -1, 0], [1, 1, 0, 2], [1, 1, 0, true], ['1', 1, 0, 0], [Infinity, 1, 0, 0], [1, 1, 0, 0, 0]];
    for (const value of bad) expect(parseInput(value)).toBeNull();
  });

  it('cleans names and codes', () => {
    expect(cleanName('  Ana \u200b\n  Maria\u202e  ')).toBe('Ana Maria');
    expect([...cleanName('🎆'.repeat(40))]).toHaveLength(14);
    expect(cleanName({ toString: () => 'x' })).toBe('');
    expect(parseRoomCode(' abc-d2f ')).toBe('ABCD2F');
    for (const value of ['ABCDE', 'ABCDEFG', 'ABCDE0', 'ABCDEI', 123456, null]) expect(parseRoomCode(value)).toBeNull();
  });
});
