import { MODES, type GameMode, type Reply, type SearchView } from '@bomberwaks/shared';
import { fail, ok } from './types';

/** Someone whose connection was lost, and who searches again this soon, has not lost their place in the line. */
const REMEMBER_MS = 20_000;

interface Search {
  mode: GameMode;
  /** They have already said yes to this very match. */
  accepted?: boolean;
  since: number;
}

export interface MatchmakingOptions {
  /** How long to look for people before bots are offered, and before they come anyway. */
  offerMs: number;
  fillMs: number;
  /** When they come if nobody else is online who could still join. */
  aloneMs: number;
  /** How many people have the game open, including those who are searching. */
  online(): number;
  /** How many people are being asked right now whether they want to join. */
  asked(mode: GameMode): number;
  /**
   * These players belong together. If there are fewer than the mode needs, bots take the other places.
   * `isAgreed` says that someone has accepted an invitation, so that nobody has to be asked again.
   */
  onFound(mode: GameMode, playerIds: string[], isAgreed: boolean): void;
  /** Something has changed for someone who is still searching. */
  onChange(playerId: string, search: SearchView): void;
}

/**
 * The quick-match queues, one for each mode. First come, first served. A player
 * can only be in one of them, and only once, so nobody is ever matched with
 * themselves.
 */
export class Matchmaking {
  /** Whoever has waited longest comes first. */
  private queue: (Search & { playerId: string })[] = [];
  private readonly interrupted = new Map<string, Search & { until: number }>();
  /** What those who wait were told last: whether nobody else is online. */
  private readonly toldAlone = new Map<GameMode, boolean>();
  private readonly toldAsked = new Map<GameMode, number>();

  constructor(private readonly options: MatchmakingOptions) {}

  get size(): number {
    return this.queue.length;
  }

  /** Everyone who is waiting, the longest first. */
  get seekers(): readonly { playerId: string; mode: GameMode; since: number }[] {
    return this.queue;
  }

  has(playerId: string): boolean {
    return this.queue.some((search) => search.playerId === playerId);
  }

  /** Nobody is matched before the next call of `tick`. */
  join(playerId: string, mode: GameMode, now: number): SearchView {
    const before = this.queue.find((search) => search.playerId === playerId) ?? this.interrupted.get(playerId);
    this.leave(playerId);
    this.queue.push({ playerId, mode, since: before?.mode === mode ? before.since : now });
    this.queue.sort((a, b) => a.since - b.since);
    this.tellOthers(mode, playerId);
    return this.view(playerId)!;
  }

  /** Like `join`, but only if there is still a place next to those who wait. */
  accept(playerId: string, mode: GameMode, now: number): Reply<SearchView> {
    const waiting = this.waitingFor(mode).length;
    if (this.has(playerId) || waiting === 0 || waiting >= MODES[mode].players) return fail('invite-over');
    this.join(playerId, mode, now);
    this.queue.find((search) => search.playerId === playerId)!.accepted = true;
    return ok(this.view(playerId)!);
  }

  leave(playerId: string): void {
    this.interrupted.delete(playerId);
    const search = this.queue.find((each) => each.playerId === playerId);
    if (!search) return;
    this.queue = this.queue.filter((each) => each !== search);
    this.tellOthers(search.mode);
  }

  /** The connection is gone, but maybe not for long. */
  interrupt(playerId: string, now: number): void {
    const search = this.queue.find((each) => each.playerId === playerId);
    if (!search) return;
    this.leave(playerId);
    this.interrupted.set(playerId, { mode: search.mode, since: search.since, until: now + REMEMBER_MS });
  }

  /** Does not wait for more people. Everyone else who waits for the same comes along. */
  takeBots(playerId: string, now: number): Reply<null> {
    const search = this.queue.find((each) => each.playerId === playerId);
    if (!search || now < search.since + this.options.offerMs) return fail('wrong-phase');
    this.start(search.mode, playerId);
    return ok(null);
  }

  tick(now: number): void {
    for (const [playerId, { until }] of this.interrupted) if (now >= until) this.interrupted.delete(playerId);
    for (const mode of Object.keys(MODES) as GameMode[]) {
      while (this.waitingFor(mode).length >= MODES[mode].players) this.start(mode);
      const [first] = this.waitingFor(mode);
      if (!first) continue;
      if (now >= first.since + this.fillMs(mode)) this.start(mode);
      else if (this.toldAlone.get(mode) !== this.isAlone(mode) || this.toldAsked.get(mode) !== this.options.asked(mode)) this.tellOthers(mode);
    }
  }

  private waitingFor(mode: GameMode) {
    return this.queue.filter((search) => search.mode === mode);
  }

  /** Everyone who is online waits here already, so nobody else can come. */
  private isAlone(mode: GameMode): boolean {
    return this.options.online() <= this.waitingFor(mode).length;
  }

  private fillMs(mode: GameMode): number {
    const { aloneMs, fillMs } = this.options;
    return this.isAlone(mode) ? Math.min(aloneMs, fillMs) : fillMs;
  }

  private view(playerId: string): SearchView | null {
    const search = this.queue.find((each) => each.playerId === playerId);
    if (!search) return null;
    const { mode, since } = search;
    const needed = MODES[mode].players;
    return { mode, waiting: Math.min(needed, this.waitingFor(mode).length), needed, since, offerAt: since + this.options.offerMs, fillAt: since + this.fillMs(mode), asked: this.options.asked(mode) };
  }

  private tellOthers(mode: GameMode, except?: string): void {
    this.toldAlone.set(mode, this.isAlone(mode));
    this.toldAsked.set(mode, this.options.asked(mode));
    for (const { playerId } of this.waitingFor(mode)) if (playerId !== except) this.options.onChange(playerId, this.view(playerId)!);
  }

  /** `always` is part of the match, even if others have waited longer. */
  private start(mode: GameMode, always?: string): void {
    const waiting = this.waitingFor(mode).sort((a, b) => Number(b.playerId === always) - Number(a.playerId === always));
    const found = waiting.slice(0, MODES[mode].players);
    this.queue = this.queue.filter((search) => !found.includes(search));
    this.tellOthers(mode);
    this.options.onFound(mode, found.map(({ playerId }) => playerId), found.some(({ accepted }) => accepted));
  }
}
