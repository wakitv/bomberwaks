import type { GameMode } from '@bomberwaks/shared';

/** Each search asks everyone once. Whoever starts one search after the other does not ask more often than this. */
const ASK_AGAIN_MS = 3000;
/** Whoever says no is left alone by the same people for this long. */
const PEACE_MS = 60_000;
/** An answer that was given in time may still be on its way. */
const LATE_MS = 1000;
/** Often enough to feel like at once. */
const LOOK_EVERY_MS = 200;

/** Someone who waits for a quick match. */
export interface Seeker {
  playerId: string;
  mode: GameMode;
  /** When the search began. */
  since: number;
}

export interface Invitation {
  mode: GameMode;
  /** Who asks. If they stop, the invitation is over, unless others wait for the same match. */
  from: string;
  endsAt: number;
}

export interface InvitationOptions {
  /** How long someone has to accept. */
  lastMs: number;
  /** Everyone who waits for a match, those who have waited longest first. */
  seekers(): readonly Seeker[];
  /** Everyone who is online and has nothing better to do. */
  idle(): readonly string[];
  /** `null` takes the invitation back. */
  onChange(playerId: string, invitation: Invitation | null): void;
}

/** Asks people who are online whether they want to play with those who look for a quick match. */
export class Invitations {
  private readonly open = new Map<string, Invitation>();
  /** For each player: who has asked them, in which search, and from when on they may do so again. */
  private readonly asked = new Map<string, Map<string, { since: number; againAt: number }>>();
  private nextLookAt = 0;

  constructor(private readonly options: InvitationOptions) {}

  /** How many people still think about whether to join such a match. */
  count(mode: GameMode): number {
    let count = 0;
    for (const invitation of this.open.values()) if (invitation.mode === mode) count++;
    return count;
  }

  /** Uses up an invitation. Says whether there was one. */
  accept(playerId: string, mode: GameMode, now: number): boolean {
    const invitation = this.open.get(playerId);
    if (invitation?.mode !== mode || now >= invitation.endsAt + LATE_MS) return false;
    this.open.delete(playerId);
    return this.options.seekers().some((seeker) => seeker.mode === mode);
  }

  decline(playerId: string, now: number): void {
    const invitation = this.open.get(playerId);
    if (!invitation) return;
    this.open.delete(playerId);
    this.remember(playerId, invitation.mode, now + PEACE_MS);
  }

  /** One question stands for everyone who waits for the same match. */
  private remember(playerId: string, mode: GameMode, againAt: number): void {
    const before = this.asked.get(playerId) ?? new Map<string, { since: number; againAt: number }>();
    for (const seeker of this.options.seekers()) if (seeker.mode === mode) before.set(seeker.playerId, { since: seeker.since, againAt });
    this.asked.set(playerId, before);
  }

  private mayAsk({ playerId, since }: Seeker, whom: string, now: number): boolean {
    const before = this.asked.get(whom)?.get(playerId);
    return !before || (before.since !== since && now >= before.againAt);
  }

  tick(now: number): void {
    if (now < this.nextLookAt) return;
    this.nextLookAt = now + LOOK_EVERY_MS;
    const seekers = this.options.seekers();
    if (seekers.length === 0 && this.open.size === 0) {
      this.forget(now);
      return;
    }
    const idle = new Set(this.options.idle());
    for (const [playerId, { mode, endsAt }] of this.open) {
      if (now < endsAt + LATE_MS && idle.has(playerId) && seekers.some((seeker) => seeker.mode === mode)) continue;
      this.open.delete(playerId);
      this.options.onChange(playerId, null);
    }
    for (const playerId of idle) {
      if (this.open.has(playerId)) continue;
      const seeker = seekers.find((each) => this.mayAsk(each, playerId, now));
      if (!seeker) continue;
      this.remember(playerId, seeker.mode, now + ASK_AGAIN_MS);
      const invitation = { mode: seeker.mode, from: seeker.playerId, endsAt: now + this.options.lastMs };
      this.open.set(playerId, invitation);
      this.options.onChange(playerId, invitation);
    }
  }

  private forget(now: number): void {
    for (const [playerId, before] of this.asked) {
      for (const [from, { againAt }] of before) if (now >= againAt) before.delete(from);
      if (before.size === 0) this.asked.delete(playerId);
    }
  }
}
