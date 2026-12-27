import type { RandomSource } from '@bomberwaks/shared';

/** Together with four digits, these are the names the game suggests, such as james2027. The names of bots begin with a capital letter. */
const FIRST_NAMES: readonly string[] = [
  'james', 'maria', 'marco', 'bella', 'carlo', 'sofia', 'miguel', 'andrea', 'paolo', 'nicole',
  'daniel', 'bianca', 'joshua', 'trisha', 'kevin', 'angela', 'ryan', 'camille', 'leo', 'jasmine',
  'adrian', 'hannah', 'gabriel', 'chloe', 'nathan', 'ella', 'lucas', 'katrina', 'ethan', 'mika',
];

/** A name for someone who has not thought of one. */
export function suggestName(isTaken: (name: string) => boolean, random: RandomSource = Math.random): string {
  for (;;) {
    const name = FIRST_NAMES[Math.floor(random() * FIRST_NAMES.length)]! + String(1000 + Math.floor(random() * 9000));
    if (!isTaken(name)) return name;
  }
}
