import { Ground } from './types';

/** Where a match can take place. Each place has a look of its own, and something that only exists there. */
export const PLACES = ['lanterns', 'beach', 'snow'] as const;
export type PlaceId = (typeof PLACES)[number];

/** What only exists at one place. */
export interface Special {
  /** The row and the column in the middle go all the way round, where no wall is in the way. */
  hasTunnels: boolean;
  /** What covers a part of the floor. */
  ground: Ground;
}

export const SPECIALS: Readonly<Record<PlaceId, Special>> = {
  lanterns: { hasTunnels: true, ground: Ground.Plain },
  beach: { hasTunnels: false, ground: Ground.Water },
  snow: { hasTunnels: false, ground: Ground.Ice },
};
