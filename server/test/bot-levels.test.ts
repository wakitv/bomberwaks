import { expect, it } from 'vitest';
import { compare, play } from './bot-matches';

/** These are whole matches, which take a while on a slow computer. */
const TIMEOUT = 90_000;

it.each([
  ['hard', 'normal'],
  ['normal', 'easy'],
] as const)('the %s bot is stronger than the %s one', { timeout: TIMEOUT }, (better, worse) => {
  const { won, lost } = compare(better, worse, 12);
  expect(won).toBeGreaterThan(lost * 1.5);
});

it('four easy bots fight it out, whatever corner they start in', { timeout: TIMEOUT }, () => {
  const wins = [0, 0, 0, 0];
  let drawn = 0;
  let hits = 0;
  for (let seed = 1; seed <= 16; seed++) {
    const { winner, players } = play(['easy', 'easy', 'easy', 'easy'], seed);
    if (winner === null) drawn++;
    else wins[winner]!++;
    hits += players.reduce((sum, { stats }) => sum + stats.hits, 0);
  }
  expect(drawn).toBeLessThanOrEqual(8);
  expect(Math.max(...wins)).toBeLessThanOrEqual(9);
  // They really go after each other, and do not only burn themselves.
  expect(hits).toBeGreaterThan(16 * 3);
});
