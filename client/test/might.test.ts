import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '@bomberwaks/shared';
import { armorOf, fireKind } from '../src/game/might';

const { startingBombs: maxBombs, startingRange: range } = DEFAULT_RULES;

describe('how strong someone looks', () => {
  it('turns fire green and then blue as it reaches further, unless it is a Starburst', () => {
    expect([2, 3, 4, 5, 6, 7].map((range) => fireKind({ range, special: false }))).toEqual(['plain', 'plain', 'green', 'green', 'blue', 'blue']);
    expect(fireKind({ range: 7, special: true })).toBe('special');
  });

  it('counts every power-up that lasts, whichever kind it is', () => {
    expect(armorOf({ maxBombs, range, speedLevel: 0 })).toBe(0);
    expect(armorOf({ maxBombs: maxBombs + 1, range: range + 1, speedLevel: 1 })).toBe(0);
    expect(armorOf({ maxBombs: maxBombs + 1, range: range + 1, speedLevel: 2 })).toBe(1);
    expect(armorOf({ maxBombs, range, speedLevel: 5 })).toBe(1);
    expect(armorOf({ maxBombs: maxBombs + 3, range: range + 3, speedLevel: 2 })).toBe(2);
  });
});
