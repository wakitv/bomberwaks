import { CHARACTERS, type CharacterId, type Profile, type RandomSource } from '@bomberwaks/shared';
import { Keeper, type Store } from '../Keeper';

/** These are there from the beginning, two for each character. */
const READY: readonly (readonly [name: string, character: CharacterId])[] = [
  ['Kulas0321', 'tiger'], ['Mochi4417', 'cat'], ['Bagwis7203', 'dragon'], ['Rocket1986', 'robot'], ['Tala5530', 'lion'],
  ['Ziggy8142', 'alien'], ['Dodong2675', 'dog'], ['Jumbo9038', 'rhino'], ['Ning3364', 'panda'], ['Banjo6751', 'gorilla'],
  ['Mayumi1209', 'cat'], ['Turbo7748', 'tiger'], ['Pixel0593', 'robot'], ['Kiko4826', 'dog'], ['Comet6117', 'alien'],
  ['Marikit3952', 'lion'], ['Biscuit8405', 'panda'], ['Tisoy2290', 'gorilla'], ['Sparky5674', 'dragon'], ['Domino9361', 'rhino'],
];
/** Together with four random digits, these are the names of the bots that come when all others are playing. */
const NAMES: readonly string[] = [
  'Kiko', 'Tala', 'Bagwis', 'Ning', 'Dodong', 'Mayumi', 'Banjo', 'Pepper',
  'Ziggy', 'Mochi', 'Rocket', 'Biscuit', 'Turbo', 'Pixel', 'Waffles', 'Domino',
  'Sparky', 'Noodle', 'Bandit', 'Kulas', 'Marikit', 'Tisoy', 'Jumbo', 'Comet',
];
const DIGITS = 4;

const ACCOUNT = 'bot:';
/** Accounts of people are hashes, which never contain a colon. */
export const accountOfBot = (name: string): string => ACCOUNT + name;
export const isBotAccount = (account: string): boolean => account.startsWith(ACCOUNT);

export interface SavedBot extends Profile {
  /** How many matches it has played. */
  matches: number;
}

export interface Invitation {
  /** Everyone who has a place already. */
  table: readonly Profile[];
  /** The names of all bots that are in a room at the moment. */
  busy: ReadonlySet<string>;
}

/**
 * All bots there are. Each one is somebody: it keeps its name, its character and its
 * record, and can be met again. They take turns, so that all of them play about as
 * often. A new one is only made up when all others are playing.
 */
export class BotRoster {
  private readonly bots: Keeper<SavedBot>;

  constructor(store: Store<SavedBot> | null = null) {
    // What is in the database is only known later. Until then, they count from zero.
    this.bots = new Keeper({ what: 'bots', store, merge: (stored, fresh) => ({ ...stored, matches: stored.matches + fresh.matches }) });
    for (const [name, character] of READY) this.bots.set(name, { name, character, matches: 0 });
  }

  get size(): number {
    return this.bots.entries.size;
  }

  /** Finds the bot with the fewest matches among those that have time. */
  invite({ table, busy }: Invitation, random: RandomSource): Profile {
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
    const isNamed = (name: string): boolean => table.some((other) => other.name.toLowerCase() === name.toLowerCase());
    const isNew = ({ character }: { character: CharacterId }): boolean => !table.some((other) => other.character === character);

    const free = [...this.bots.entries.values()].filter(({ name }) => !busy.has(name) && !isNamed(name));
    if (free.length > 0) {
      const fewest = Math.min(...free.map(({ matches }) => matches));
      const next = free.filter(({ matches }) => matches === fewest);
      // Among equals, someone whose character nobody else has.
      const others = next.filter(isNew);
      const { name, character } = pick(others.length > 0 ? others : next);
      return { name, character };
    }
    let name: string;
    do name = pick(NAMES) + String(Math.floor(random() * 10 ** DIGITS)).padStart(DIGITS, '0');
    while (this.bots.entries.has(name) || isNamed(name));
    const character = pick(CHARACTERS.filter((id) => isNew({ character: id })));
    this.bots.set(name, { name, character, matches: 0 });
    return { name, character };
  }

  /** These bots begin a match. */
  countMatch(names: readonly string[]): void {
    for (const name of names) {
      const bot = this.bots.entries.get(name);
      if (bot) this.bots.set(name, { ...bot, matches: bot.matches + 1 });
    }
  }

  /** Call before the server stops, so that the latest bots are not lost. */
  close(): Promise<void> {
    return this.bots.close();
  }
}
