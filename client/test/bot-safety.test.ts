import { expect, it } from 'vitest';
import { compare } from './bot-matches';

it.each([
  ['easy', 14],
  ['normal', 5],
  ['hard', 5],
] as const)('the %s bot beats someone who stands still, and hardly ever burns itself', { timeout: 90_000 }, (level, ownHits) => {
  const total = compare(level, null, 10);
  expect(total.won).toBe(10);
  expect(total.ownHits).toBeLessThanOrEqual(ownHits);
});
