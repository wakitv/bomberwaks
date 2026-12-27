import { log } from './logger';

/** A list in a database: an entry for each key. */
export interface Store<T> {
  load(): Promise<Map<string, T>>;
  save(entries: ReadonlyMap<string, T>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

export type KeeperState = 'memory' | 'loading' | 'kept' | 'unreachable';

/** How many are written with one request at most. */
const BATCH = 500;
/** Changes are collected for this long, so that nobody can use up what the database allows in a month. */
const WRITE_EVERY_MS = 20_000;
/** How long to wait before the database is asked again after a failure. The time doubles with each one. */
const RETRY_MS = { first: 2000, longest: 60_000 };

const inBatches = (keys: ReadonlySet<string>): string[][] =>
  Array.from({ length: Math.ceil(keys.size / BATCH) }, (_, i) => [...keys].slice(i * BATCH, (i + 1) * BATCH));

export interface KeeperOptions<T> {
  /** What this is, for the log. */
  what: string;
  store: Store<T> | null;
  /** Joins an entry from the database with one that is newer. */
  merge(stored: T, fresh: T): T;
  onLoaded?(): void;
}

/**
 * Entries in memory, with a copy in a database. The database is only asked when the
 * server starts, and told what changes: this process is the only one there is. While
 * the database is out of order, everything goes on, and is written later.
 */
export class Keeper<T> {
  private readonly all = new Map<string, T>();
  private readonly unsaved = new Set<string>();
  private readonly dropped = new Set<string>();
  private isLoaded = false;
  private isFailing = false;
  private syncing: Promise<void> | null = null;
  private timer: NodeJS.Timeout | undefined;
  /** From when on the database may be asked again. */
  private nextAt = 0;
  private retryMs = RETRY_MS.first;

  constructor(private readonly options: KeeperOptions<T>) {
    void this.sync();
  }

  get entries(): ReadonlyMap<string, T> {
    return this.all;
  }

  get state(): KeeperState {
    if (!this.options.store) return 'memory';
    return this.isFailing ? 'unreachable' : this.isLoaded ? 'kept' : 'loading';
  }

  /** Whether everything from before is there. */
  get isComplete(): boolean {
    return this.options.store === null || this.isLoaded;
  }

  set(key: string, value: T): void {
    this.all.set(key, value);
    this.dropped.delete(key);
    this.unsaved.add(key);
    this.soon();
  }

  drop(key: string): void {
    this.all.delete(key);
    this.unsaved.delete(key);
    this.dropped.add(key);
    this.soon();
  }

  /** Call before the server stops, so that the last changes are not lost. */
  async close(): Promise<void> {
    // One that is going on may have begun before the last change.
    await this.syncing;
    await this.sync();
    clearTimeout(this.timer);
  }

  /** Brings the database up to date: right away, or as soon as it may be asked again. */
  private soon(): void {
    // One that is going on looks for more to do when it ends.
    if (!this.options.store || this.timer || this.syncing) return;
    this.timer = setTimeout(() => void this.sync(), Math.max(0, this.nextAt - Date.now()));
    this.timer.unref();
  }

  private sync(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.syncing ??= this.exchange().finally(() => {
      this.syncing = null;
      if (!this.isLoaded || this.unsaved.size > 0 || this.dropped.size > 0) this.soon();
    });
    return this.syncing;
  }

  private async exchange(): Promise<void> {
    const { all, unsaved, dropped } = this;
    const { what, store, merge, onLoaded } = this.options;
    if (!store) return;
    try {
      if (!this.isLoaded) {
        // What happened in the meantime comes on top.
        for (const [key, stored] of await store.load()) {
          const fresh = all.get(key);
          all.set(key, fresh === undefined ? stored : merge(stored, fresh));
        }
        this.isLoaded = true;
        onLoaded?.();
        log.info(`${what} loaded`, { entries: all.size });
      }
      // The game goes on while this is happening. What changes now waits for the next time.
      for (const batch of inBatches(unsaved)) {
        const saved = new Map(batch.flatMap((key) => (all.has(key) ? [[key, all.get(key)!] as const] : [])));
        this.nextAt = Date.now() + WRITE_EVERY_MS;
        if (saved.size > 0) await store.save(saved);
        for (const [key, value] of saved) if (all.get(key) === value) unsaved.delete(key);
      }
      for (const batch of inBatches(dropped)) {
        await store.remove(batch);
        for (const key of batch) dropped.delete(key);
      }
      this.isFailing = false;
      this.retryMs = RETRY_MS.first;
    } catch (error) {
      this.isFailing = true;
      const { message, cause } = error as Error;
      log.warn(`the database cannot be used for the ${what}`, { problem: message, cause: (cause as Error | undefined)?.message, retryInSeconds: this.retryMs / 1000 });
      this.nextAt = Date.now() + this.retryMs;
      this.retryMs = Math.min(RETRY_MS.longest, this.retryMs * 2);
    }
  }
}
