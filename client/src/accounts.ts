import { CHARACTERS, cleanName, parseCharacter, type CharacterId, type GameMode, type Identity, type MatchResult, type PlayerSlot, type Profile, type RandomSource, type ResultLine } from '@bomberwaks/shared';
import { deviceStorage, tabStorage, type SafeStorage } from './multiplayer/storage';
import { suggestName } from './names';

/** What someone did in all the matches of one mode that were played in this browser. */
export interface Totals {
  matches: number;
  wins: number;
  draws: number;
  /** The scores of all matches, added up. */
  score: number;
  /** The highest score in a single match. */
  best: number;
}

type Records = Readonly<Record<GameMode, Readonly<Totals>>>;

/** A person who plays in this browser. */
export interface Account extends Profile {
  readonly records: Records;
  /** The game came up with the name, and this player has not chosen one yet. A name of their own stays for good. */
  readonly isNameSuggested: boolean;
  /** Whether they have picked their character, which also stays for good. Until then, it is one that the game came up with. */
  readonly isCharacterPicked: boolean;
  /**
   * Known to this browser and to the server only. Whoever has it can add matches to
   * this player's line on the shared leaderboard, so it is never shown to anyone.
   */
  readonly id: string;
}

/** Someone they played against. */
interface Rival extends Profile {
  readonly records: Records;
  readonly isBot: boolean;
}

/** A line of the leaderboard. */
export interface BoardLine extends Profile, Totals {
  /** Who is playing now, another account in this browser, someone met online, or a bot. */
  kind: 'me' | 'account' | 'rival' | 'bot';
  /** Only accounts have one. */
  id: string | null;
}

/** What the leaderboard needs to know about a match. */
export interface FinishedMatch extends Pick<MatchResult, 'matchId' | 'winner'> {
  /** The place is null if nobody here will ever know it, because the match goes on without us. */
  players: readonly (Pick<ResultLine, 'name' | 'character' | 'isBot'> & { stats: Pick<ResultLine['stats'], 'score'>; place: number | null })[];
}

interface Saved {
  /** The account a new tab starts with. */
  current: string | null;
  accounts: Account[];
  /** Whoever was met last comes last. */
  rivals: Rival[];
  /** The latest matches, so that none counts twice. */
  counted: { match: string; isBest: boolean }[];
}

/** So many people can have an account in one browser. Those who had more before this rule keep them. */
export const MAX_ACCOUNTS = 3;
const MAX_READ = 100;
const MAX_RIVALS = 40;
const MAX_COUNTED = 20;

/* ---------------------------------------------------------------- reading */

// Anything may be in the storage: an older version of the game wrote it, or someone's fingers.

const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {});
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(record) : []);
const count = (value: unknown): number => (Number.isSafeInteger(value) && (value as number) > 0 ? (value as number) : 0);

function parseJson(text: string | null): unknown {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
}

function parseTotals(value: Record<string, unknown>): Totals {
  const [wins, draws, best] = [count(value.wins), count(value.draws), count(value.best)];
  // Before scores were added up, only the best one was saved. That is what those players begin with.
  return { matches: Math.max(count(value.matches), wins + draws), wins, draws, best, score: Math.max(count(value.score), best) };
}

function parsePlayer(value: Record<string, unknown>): (Profile & { records: Records }) | null {
  const name = cleanName(value.name);
  if (!name) return null;
  const records = record(value.records);
  return {
    name,
    character: parseCharacter(value.character) ?? CHARACTERS[0],
    // Before there were squads, all matches were duels, and their numbers were not in a group of their own.
    records: { duel: parseTotals(value.records ? record(records.duel) : value), squad: parseTotals(record(records.squad)) },
  };
}

function parseAccount(value: Record<string, unknown>): Account | null {
  const player = parsePlayer(value);
  if (!player || typeof value.id !== 'string' || !value.id) return null;
  // Suggested names used to look like this.
  const isNameSuggested = value.isNameSuggested === true || /^Player \d{3}$/.test(player.name);
  return { id: value.id, ...player, isNameSuggested, isCharacterPicked: value.isCharacterPicked === true };
}

function parseSaved(text: string | null): Saved {
  const saved = record(parseJson(text));
  const accounts = new Map<string, Account>();
  for (const value of list(saved.accounts).slice(-MAX_READ)) {
    const account = parseAccount(value);
    if (account) accounts.set(account.id, account);
  }
  return {
    current: typeof saved.current === 'string' ? saved.current : null,
    accounts: [...accounts.values()],
    rivals: list(saved.rivals)
      .slice(-MAX_RIVALS)
      .flatMap((value) => {
        const player = parsePlayer(value);
        return player ? [{ ...player, isBot: value.isBot === true }] : [];
      }),
    counted: list(saved.counted)
      .slice(-MAX_COUNTED)
      .flatMap(({ match, isBest }) => (typeof match === 'string' ? [{ match, isBest: isBest === true }] : [])),
  };
}

/* ------------------------------------------------------------------- seats */

let leaveSeat: (() => void) | null = null;
let lastSeat = 0;

/**
 * Tells other tabs that this one plays with an account. Resolves to false if
 * another tab already does. With `insist` it takes the account in any case.
 */
function takeSeat(id: string, insist = false): Promise<boolean> {
  leaveSeat?.();
  leaveSeat = null;
  const seat = ++lastSeat;
  // Browsers offer locks on secure pages only. Without them, two tabs may share an account.
  const locks = globalThis.navigator?.locks;
  if (!locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    if (insist) resolve(true);
    locks
      .request(`bomberwaks.account.${id}`, { ifAvailable: !insist }, (lock) => {
        resolve(lock !== null);
        if (!lock || seat !== lastSeat) return undefined;
        // Held until the tab closes or moves on to another account.
        return new Promise<void>((done) => (leaveSeat = done));
      })
      .catch(() => resolve(true));
  });
}

/* ---------------------------------------------------------------- accounts */

const sameName = (a: string, b: string): boolean => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** Too long to guess: 144 random bits. */
function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
}

const nothing = (): Records => ({ duel: { matches: 0, wins: 0, draws: 0, score: 0, best: 0 }, squad: { matches: 0, wins: 0, draws: 0, score: 0, best: 0 } });

const matchesIn = (records: Records): number => Object.values(records).reduce((sum, { matches }) => sum + matches, 0);

function withMatch<T extends { records: Records }>(player: T, mode: GameMode, outcome: 'win' | 'draw' | 'loss', points: number): T {
  const { matches, wins, draws, score, best } = player.records[mode];
  const totals: Totals = { matches: matches + 1, wins: wins + Number(outcome === 'win'), draws: draws + Number(outcome === 'draw'), score: score + points, best: Math.max(best, points) };
  return { ...player, records: { ...player.records, [mode]: totals } };
}

/**
 * The players of this browser, and everything they have played here, also against
 * bots. All of it stays in the browser's own storage. The server learns who is
 * playing, and keeps the leaderboards that everyone shares by itself.
 */
export class Accounts {
  /** Who is playing in this tab. */
  current!: Account;
  private readonly listeners: (() => void)[] = [];

  private constructor(
    private readonly device: SafeStorage,
    private readonly tab: SafeStorage,
    private readonly random: RandomSource,
    private readonly seat: typeof takeSeat,
  ) {}

  /** Finds out who is playing: the same as before in this tab, or else in this browser. */
  static async open(device = deviceStorage, tab = tabStorage, random: RandomSource = Math.random, seat = takeSeat): Promise<Accounts> {
    const store = new Accounts(device, tab, random, seat);
    const saved = store.load();
    const mine = parseAccount(record(parseJson(tab.get('account'))));
    if (mine) {
      store.current = saved.accounts.find(({ id }) => id === mine.id) ?? mine;
      void seat(store.current.id, true);
      return store;
    }
    // Two windows next to each other are two players, so each one needs an account of its own.
    const choices = saved.accounts.sort((a, b) => Number(b.id === saved.current) - Number(a.id === saved.current));
    for (const account of choices) {
      if (!(await seat(account.id))) continue;
      store.use(account);
      return store;
    }
    if (choices.length >= MAX_ACCOUNTS) {
      // Every account plays in another window already. This one joins the latest.
      store.use(choices[0]!);
      return store;
    }
    const isFirst = choices.length === 0;
    // Before there were accounts, the game only remembered a name.
    const oldName = isFirst ? cleanName(device.get('name')) : '';
    store.current = store.create(oldName || store.suggestName(), !oldName);
    void seat(store.current.id, true);
    // Further ones are only kept once they have been used, so that extra windows leave nothing behind.
    if (isFirst) store.keep({ asCurrent: true });
    else store.use(store.current);
    return store;
  }

  /** What the server gets to know about the current player. */
  get identity(): Identity {
    const { id, name, character } = this.current;
    return { name, character, account: id };
  }

  /** Calls the listener now, and whenever something about the accounts changes. */
  watch(listener: () => void): void {
    this.listeners.push(listener);
    listener();
  }

  /** Another tab has saved something. */
  refresh(): void {
    this.current = this.load().accounts.find(({ id }) => id === this.current.id) ?? this.current;
    this.announce();
  }

  /** Everyone with an account in this browser, and whoever plays in this tab. */
  get all(): readonly Account[] {
    const { accounts } = this.load();
    return accounts.some(({ id }) => id === this.current.id) ? accounts : [...accounts, this.current];
  }

  /** Whether someone new can have an account here. Whoever has not even chosen a name yet makes room. */
  get hasRoom(): boolean {
    return this.isUnused || this.all.length < MAX_ACCOUNTS;
  }

  private get isUnused(): boolean {
    return this.current.isNameSuggested && matchesIn(this.current.records) === 0;
  }

  find(name: string): Account | null {
    // There is nobody yet when the first name is suggested.
    return [this.current as Account | undefined, ...this.load().accounts].find((account) => account && sameName(account.name, name)) ?? null;
  }

  /** Gives a name to whoever only has a suggested one. A name that was chosen stays for good. Returns whether it worked. */
  rename(name: string, isNameSuggested = false): boolean {
    if (!this.current.isNameSuggested) return false;
    this.current = { ...this.current, name, isNameSuggested };
    this.keep({ asCurrent: true });
    return true;
  }

  /** Picks a character. That works once for every account. Returns whether it did. */
  pickCharacter(character: CharacterId): boolean {
    if (this.current.isCharacterPicked) return false;
    this.current = { ...this.current, character, isCharacterPicked: true };
    this.keep({});
    return true;
  }

  /** A name that nobody in this browser has. */
  suggestName(): string {
    return suggestName((name) => this.find(name) !== null, this.random);
  }

  /** Someone new sits down in front of this browser. Returns false if there is no room for them. */
  add(name: string): boolean {
    if (this.isUnused) return this.rename(name);
    if (!this.hasRoom) return false;
    this.current = this.create(name, false);
    void this.seat(this.current.id, true);
    this.keep({ asCurrent: true });
    return true;
  }

  switchTo(id: string): void {
    const account = this.load().accounts.find((each) => each.id === id);
    if (!account) return;
    this.current = account;
    void this.seat(id, true);
    this.keep({ asCurrent: true });
  }

  /** Call when a match begins, so that other windows know this player before it ends. */
  settle(): void {
    if (!this.load().accounts.some(({ id }) => id === this.current.id)) this.keep({});
  }

  /**
   * Adds a match to the records of everyone in it. Returns whether whoever plays
   * here has beaten their best score, also when asked again about the same match.
   */
  record(mode: GameMode, { matchId, winner, players }: FinishedMatch, slot: PlayerSlot): boolean {
    const saved = this.load();
    const match = `${matchId}/${slot}`;
    const counted = saved.counted.find((each) => each.match === match);
    if (counted) return counted.isBest;

    const outcome = (who: number): 'win' | 'draw' | 'loss' => (winner === who ? 'win' : winner === null && players[who]!.place === 1 ? 'draw' : 'loss');
    const { score } = players[slot]!.stats;
    // Another tab may have added something since.
    const before = saved.accounts.find(({ id }) => id === this.current.id) ?? this.current;
    const { best } = before.records[mode];
    const isBest = best > 0 && score > best;
    this.current = withMatch(before, mode, outcome(slot), score);

    players.forEach(({ name, character, isBot, stats, place }, who) => {
      if (who === slot || place === null) return;
      // Two windows of this browser against each other: the other window keeps its own record.
      if (!isBot && [this.current, ...saved.accounts].some((account) => sameName(account.name, name))) return;
      const known = saved.rivals.find((each) => each.isBot === isBot && sameName(each.name, name));
      const rival: Rival = { records: known?.records ?? nothing(), name, character, isBot };
      saved.rivals = [...saved.rivals.filter((each) => each !== known), withMatch(rival, mode, outcome(who), stats.score)].slice(-MAX_RIVALS);
    });
    saved.counted = [...saved.counted, { match, isBest }].slice(-MAX_COUNTED);
    this.save(saved, {});
    return isBest;
  }

  /** The highest score of whoever is playing, in any mode. */
  get best(): number {
    return Math.max(...Object.values(this.current.records).map(({ best }) => best));
  }

  /** Everyone who has finished a match in this mode, the most points first. */
  board(mode: GameMode): BoardLine[] {
    const { accounts, rivals } = this.load();
    const lines: BoardLine[] = [
      ...accounts.map(({ id, name, character, records }): BoardLine => ({ id, name, character, ...records[mode], kind: id === this.current.id ? 'me' : 'account' })),
      ...rivals.map(({ isBot, records, ...rival }): BoardLine => ({ ...rival, ...records[mode], id: null, kind: isBot ? 'bot' : 'rival' })),
    ];
    return lines
      .filter(({ matches }) => matches > 0)
      .sort((a, b) => b.score - a.score || b.wins - a.wins || a.matches - b.matches || a.name.localeCompare(b.name));
  }

  private load(): Saved {
    return parseSaved(this.device.get('accounts'));
  }

  private create(name: string, isNameSuggested: boolean): Account {
    const pick = <T>(from: readonly T[]): T => from[Math.floor(this.random() * from.length)]!;
    return { id: newId(), name, character: pick(CHARACTERS), records: nothing(), isNameSuggested, isCharacterPicked: false };
  }

  /** Remembers in this tab who is playing. */
  private use(account: Account): void {
    this.current = account;
    this.tab.set('account', JSON.stringify(account));
  }

  private keep(options: { asCurrent?: boolean }): void {
    this.save(this.load(), options);
  }

  /** Writes the current account into what is saved. */
  private save(saved: Saved, { asCurrent = false }: { asCurrent?: boolean }): void {
    const { current } = this;
    const index = saved.accounts.findIndex(({ id }) => id === current.id);
    if (index >= 0) saved.accounts[index] = current;
    else if (saved.accounts.length < MAX_ACCOUNTS) saved.accounts.push(current);
    // One window too many. Its player only exists there.
    else asCurrent = false;
    if (asCurrent) saved.current = current.id;
    this.device.set('accounts', JSON.stringify(saved));
    this.use(current);
    this.announce();
  }

  private announce(): void {
    for (const listener of this.listeners) listener();
  }
}
