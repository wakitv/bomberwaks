import { CHARACTERS, type Profile, type RandomSource } from '@bomberwaks/shared';
import { Keeper, type Store } from '../Keeper';

/** Together with four digits, these are the names of the bots. */
const NAMES: readonly string[] = [
  'Kiko', 'Tala', 'Bagwis', 'Ning', 'Dodong', 'Mayumi', 'Banjo', 'Pepper',
  'Ziggy', 'Mochi', 'Rocket', 'Biscuit', 'Turbo', 'Pixel', 'Waffles', 'Domino',
  'Sparky', 'Noodle', 'Bandit', 'Kulas', 'Marikit', 'Tisoy', 'Jumbo', 'Comet',
];
const DIGITS = 4;
/** How many people a bot remembers. */
const MAX_MET = 20;

const ACCOUNT = 'bot:';
/** Accounts of people are hashes, which never contain a colon. */
export const accountOfBot = (name: string): string => ACCOUNT + name;
export const isBotAccount = (account: string): boolean => account.startsWith(ACCOUNT);

export interface SavedBot extends Profile {
  /** The accounts of those who had it as an opponent, the latest last. */
  met: string[];
}

export interface Invitation {
  /** Everyone who has a place already. */
  table: readonly Profile[];
  /** The accounts of the people among them. */
  people: readonly string[];
  /** The names of all bots that are in a room at the moment. */
  busy: ReadonlySet<string>;
}

/**
 * All bots there are. Each one is somebody: it keeps its name, its character and its
 * record, and can be met again. A new one is only made up when all others are playing.
 */
export class BotRoster {
  private readonly bots: Keeper<SavedBot>;

  constructor(store: Store<SavedBot> | null = null) {
    this.bots = new Keeper({ what: 'bots', store, merge: (stored, fresh) => ({ ...stored, met: join(stored.met, fresh.met) }) });
  }

  get size(): number {
    return this.bots.entries.size;
  }

  /** Finds a bot that has time, preferably one that these people know. */
  invite({ table, people, busy }: Invitation, random: RandomSource): Profile {
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
    /** Someone whose character nobody else has, if there is one. */
    const pickFrom = (from: readonly SavedBot[]): SavedBot => {
      const others = from.filter((bot) => !table.some(({ character }) => character === bot.character));
      return pick(others.length > 0 ? others : from);
    };
    const isNamed = (name: string): boolean => table.some((other) => other.name.toLowerCase() === name.toLowerCase());

    const free = [...this.bots.entries.values()].filter(({ name }) => !busy.has(name) && !isNamed(name));
    const known = free.filter(({ met }) => people.some((account) => met.includes(account)));
    let bot = known.length > 0 ? pickFrom(known) : free.length > 0 ? pickFrom(free) : null;
    if (!bot) {
      let name: string;
      do name = pick(NAMES) + String(Math.floor(random() * 10 ** DIGITS)).padStart(DIGITS, '0');
      while (this.bots.entries.has(name) || isNamed(name));
      const characters = CHARACTERS.filter((id) => !table.some(({ character }) => character === id));
      bot = { name, character: pick(characters), met: [] };
      this.bots.set(name, bot);
    }
    const { name, character, met } = bot;
    if (people.some((account) => !met.includes(account))) this.bots.set(name, { name, character, met: join(met, people) });
    return { name, character };
  }

  /** Call before the server stops, so that the latest bots are not lost. */
  close(): Promise<void> {
    return this.bots.close();
  }
}

/** The later ones last, and everyone only once. */
const join = (before: readonly string[], more: readonly string[]): string[] => [...before.filter((account) => !more.includes(account)), ...more].slice(-MAX_MET);
