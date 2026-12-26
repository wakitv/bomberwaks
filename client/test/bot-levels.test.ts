import { expect, it } from 'vitest';
import { compare } from './bot-matches';

/** These are whole matches, which take a while on a slow computer. */
const TIMEOUT = 90_000;

it('the normal bot is much stronger than the easy one', { timeout: TIMEOUT }, () => {
  expect(compare('normal', 'easy', 10).won).toBeGreaterThanOrEqual(8);
});

it('the hard bot is stronger than the normal one', { timeout: TIMEOUT }, () => {
  const { won, lost } = compare('hard', 'normal', 12);
  expect(won).toBeGreaterThan(lost * 1.5);
});
