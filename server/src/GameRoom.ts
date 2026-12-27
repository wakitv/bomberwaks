import { randomInt, randomUUID } from 'node:crypto';
import {
  GameSimulation,
  generateArena,
  seededRandom,
  type InputCommand,
  type MatchResult,
  type MatchState,
  type MemberView,
  type Pair,
  type PlayerSlot,
  type Profile,
  type RandomSource,
  type Reply,
  type RoomPhase,
  type RoomView,
  type SeriesScore,
} from '@bomberwaks/shared';
import type { ServerConfig } from './config';
import { fail, ok, type Guest, type RoomChannel } from './types';

interface Member extends Profile {
  readonly playerId: string;
  account: string | null;
  ready: boolean;
  wantsRematch: boolean;
  online: boolean;
  offlineSince: number;
  /** When this player's place is given up. Set while they are offline. */
  deadline: number | null;
  /** How long the current match still stands still for this player. */
  patience: number;
  lastHeardAt: number;
}

/** Once a match has waited long enough for a player, it goes on, and they have this long to come back. */
const LAST_GRACE_MS = 5000;
/** A longer gap than this between two ticks means that this process itself was held up. */
const HICCUP_MS = 300;
/** Play goes on before the players have heard of it, and their answer needs its time as well. */
const FIRST_WORD_MS = 1000;

export interface RoomOptions {
  code: string;
  kind: RoomView['kind'];
  config: ServerConfig;
  channel: RoomChannel;
  now: number;
  /** `accounts` are those the players had when the match began. */
  onMatchEnd?: (result: MatchResult, accounts: Pair<string | null>) => void;
  /** Called when a player is dropped for being away too long. */
  onDropped?: (playerId: string) => void;
  random?: RandomSource;
}

/**
 * One room with two places. It moves through these phases:
 *
 *   lobby -> countdown -> playing <-> paused -> results -> countdown or lobby
 *
 * A match starts by itself once both players are ready. The player in place 0 is
 * the host, who opened the room, and plays blue.
 */
export class GameRoom {
  readonly code: string;
  readonly kind: RoomView['kind'];
  lastActivityAt: number;
  private readonly config: ServerConfig;
  private readonly channel: RoomChannel;
  private readonly options: RoomOptions;
  private readonly random: RandomSource;

  private phase: RoomPhase = 'lobby';
  private members: Pair<Member | null> = [null, null];
  private series: SeriesScore = { wins: [0, 0], draws: 0 };
  private sim: GameSimulation | null = null;
  /** Whose record the current match belongs to. */
  private accounts: Pair<string | null> = [null, null];
  private countdownEndsAt: number | null = null;
  private resumesAt: number | null = null;
  private lastMapId: string | undefined;
  private tickedAt: number;

  constructor(options: RoomOptions) {
    this.options = options;
    this.code = options.code;
    this.kind = options.kind;
    this.config = options.config;
    this.channel = options.channel;
    this.lastActivityAt = this.tickedAt = options.now;
    this.random = options.random ?? seededRandom(randomInt(2 ** 32));
  }

  /* -------------------------------------------------------------- questions */

  get isEmpty(): boolean {
    return !this.members[0] && !this.members[1];
  }

  get inMatch(): boolean {
    return this.phase === 'countdown' || this.phase === 'playing' || this.phase === 'paused';
  }

  get playerIds(): string[] {
    return this.members.flatMap((member) => (member ? [member.playerId] : []));
  }

  /** The match as it stands, for a player who has just reconnected. */
  get matchState(): MatchState | null {
    return this.inMatch || this.phase === 'results' ? (this.sim?.state() ?? null) : null;
  }

  get result(): MatchResult | null {
    return this.phase === 'results' ? (this.sim?.result ?? null) : null;
  }

  view(): RoomView {
    const members = this.members.map((member, index): MemberView | null =>
      member && {
        playerId: member.playerId,
        slot: index as PlayerSlot,
        name: member.name,
        character: member.character,
        isHost: index === 0,
        ready: member.ready,
        online: member.online,
        wantsRematch: member.wantsRematch,
        graceMs: this.graceOf(member),
      },
    ) as RoomView['members'];
    const deadlines = this.members.flatMap((member) => (member?.deadline != null ? [member.deadline] : []));
    return {
      code: this.code,
      kind: this.kind,
      phase: this.phase,
      members,
      series: this.series,
      countdownEndsAt: this.countdownEndsAt,
      pause:
        this.phase === 'paused'
          ? {
              waitingFor: ([0, 1] as const).filter((slot) => this.isAwaited(this.members[slot])),
              forfeitAt: deadlines.length ? Math.min(...deadlines) : null,
              resumesAt: this.resumesAt,
            }
          : null,
    };
  }

  /* ------------------------------------------------------------------ lobby */

  add(playerId: string, { name, character, account = null }: Guest, now: number): Reply<RoomView> {
    if (this.members[0] && this.members[1]) return fail('room-full');
    if (this.phase !== 'lobby') return fail('match-in-progress');
    const slot = this.members[0] ? 1 : 0;
    this.members[slot] = {
      playerId,
      account,
      name,
      character,
      ready: false,
      wantsRematch: false,
      online: true,
      offlineSince: 0,
      deadline: null,
      patience: 0,
      lastHeardAt: now,
    };
    this.touch(now);
    return ok(this.view());
  }

  /** A new name or character. A match that is already on keeps the old ones until it is over. */
  setProfile(playerId: string, { name, character, account = null }: Guest): void {
    const member = this.member(playerId);
    if (!member) return;
    member.account = account;
    if (member.name === name && member.character === character) return;
    member.name = name;
    member.character = character;
    this.publish();
  }

  /** The second player to be ready starts the match. */
  setReady(playerId: string, ready: boolean, now: number): Reply<null> {
    const member = this.member(playerId);
    if (!member) return fail('not-in-room');
    if (this.phase !== 'lobby') return fail('wrong-phase');
    member.ready = ready;
    if (this.members.every((other) => other?.ready && other.online)) this.beginMatch(now);
    else this.touch(now);
    return ok(null);
  }

  /** Votes for (or takes back a vote for) another match. It starts once both agree. */
  rematch(playerId: string, want: boolean, now: number): Reply<null> {
    const member = this.member(playerId);
    if (!member) return fail('not-in-room');
    if (this.phase !== 'results') return fail('wrong-phase');
    member.wantsRematch = want;
    if (this.members.every((other) => other?.wantsRematch && other.online)) this.beginMatch(now);
    else this.touch(now);
    return ok(null);
  }

  returnToLobby(playerId: string, now: number): Reply<null> {
    if (!this.member(playerId)) return fail('not-in-room');
    if (this.inMatch) return fail('wrong-phase');
    if (this.phase === 'results') this.openLobby();
    this.touch(now);
    return ok(null);
  }

  /** Takes a player out of the room for good. During a match, this forfeits it. */
  remove(playerId: string, now: number): void {
    const slot = this.slotOf(playerId);
    if (slot === null) return;
    if (this.inMatch) this.forfeit([slot], now);
    this.members[slot] = null;
    // Whoever stays becomes the host. The score starts over with a new opponent.
    if (slot === 0 && this.members[1]) this.members = [this.members[1], null];
    this.series = { wins: [0, 0], draws: 0 };
    this.openLobby();
    this.touch(now);
  }

  /* ------------------------------------------------------------- connection */

  connectionLost(playerId: string, now: number): void {
    const slot = this.slotOf(playerId);
    const member = slot === null ? null : this.members[slot];
    if (slot === null || !member?.online) return;
    member.online = false;
    member.offlineSince = now;
    member.deadline = now + this.graceOf(member);
    if (!this.inMatch) {
      member.ready = false;
      member.wantsRematch = false;
    } else {
      this.sim!.dropInputs(slot);
      if (this.isAwaited(member)) {
        // The match stands still, exactly as it is, until the player is back.
        this.phase = 'paused';
        this.countdownEndsAt = null;
        this.resumesAt = null;
      }
    }
    this.publish();
  }

  connectionRestored(playerId: string, now: number): void {
    const slot = this.slotOf(playerId);
    const member = slot === null ? null : this.members[slot];
    if (slot === null || !member) return;
    member.lastHeardAt = now;
    // Input numbers continue from the last one applied, so forget what is queued.
    this.sim?.dropInputs(slot);
    if (member.online) return;
    const wasAwaited = this.phase === 'paused' && this.isAwaited(member);
    member.online = true;
    member.deadline = null;
    // The countdown until play goes on is waiting time, too. Otherwise, many short gaps could hold up a match for ever.
    if (wasAwaited) member.patience = Math.max(0, member.patience - (now - member.offlineSince) - this.config.resumeMs);
    if (wasAwaited && !this.members.some((other) => this.isAwaited(other))) this.resumesAt = now + this.config.resumeMs;
    this.publish();
  }

  /** How long a player may stay away, if they are lost now. */
  private graceOf({ patience }: Member): number {
    if (!this.inMatch) return this.config.lobbyGraceMs;
    return Math.min(this.config.reconnectGraceMs, Math.max(patience, LAST_GRACE_MS));
  }

  /** Whether a match stands still for a player. Nobody has to wait for the same one for ever. */
  private isAwaited(member: Member | null): boolean {
    return member !== null && !member.online && member.patience > 0;
  }

  /** Applies a player's input. Also proves that their connection is alive. */
  input(playerId: string, command: InputCommand, now: number): void {
    const slot = this.slotOf(playerId);
    const member = slot === null ? null : this.members[slot];
    if (slot === null || !member) return;
    member.lastHeardAt = now;
    if (!member.online) this.connectionRestored(playerId, now);
    // Nothing pressed during a pause or countdown may count once play goes on.
    if (this.phase === 'playing') this.sim!.enqueueInput(slot, command);
  }

  /* ------------------------------------------------------------------- time */

  /** Called 30 times a second. */
  tick(now: number): void {
    // While this process was held up, nobody could be heard. That is not the players' fault.
    if (now - this.tickedAt > HICCUP_MS) for (const member of this.members) if (member) member.lastHeardAt = now;
    this.tickedAt = now;

    if (this.inMatch) {
      const missing = this.overdue(now);
      if (missing.length > 0) return this.dropForfeited(missing, now);
    }
    switch (this.phase) {
      case 'countdown':
        if (now >= this.countdownEndsAt!) this.play(now);
        break;
      case 'playing':
        this.checkForStalls(now);
        if (this.phase === 'playing') this.step(now);
        break;
      case 'paused':
        if (this.resumesAt !== null && now >= this.resumesAt) this.play(now);
        break;
      case 'lobby':
      case 'results':
        for (const slot of this.overdue(now)) {
          const { playerId } = this.members[slot]!;
          this.remove(playerId, now);
          this.options.onDropped?.(playerId);
          break; // Places may have moved. The other one is checked next tick.
        }
        break;
    }
  }

  isExpired(now: number): boolean {
    return !this.inMatch && now - this.lastActivityAt > this.config.roomIdleMs;
  }

  private step(now: number): void {
    const snapshot = this.sim!.step();
    // Positions are replaced by the next snapshot, so a congested connection may
    // skip them. Events and stats are sent once and must arrive.
    if (snapshot.events || snapshot.stats) this.channel.broadcast('match:snapshot', snapshot);
    else this.channel.broadcastVolatile('match:snapshot', snapshot);
    if (this.sim!.result) this.finish(now);
  }

  /** Clients send input 30 times a second, so silence means the connection is broken. */
  private checkForStalls(now: number): void {
    for (const member of this.members) {
      if (member?.online && now - member.lastHeardAt > this.config.stallMs) this.connectionLost(member.playerId, now);
    }
  }

  private overdue(now: number): PlayerSlot[] {
    return ([0, 1] as const).filter((slot) => {
      const deadline = this.members[slot]?.deadline;
      return deadline != null && now >= deadline;
    });
  }

  /* ------------------------------------------------------------------ match */

  private beginMatch(now: number): void {
    const arena = generateArena(this.random, this.lastMapId);
    this.lastMapId = arena.map.id;
    const [one, two] = this.members as Pair<Member>;
    this.sim = new GameSimulation({
      matchId: randomUUID(),
      players: [
        { playerId: one.playerId, name: one.name, character: one.character },
        { playerId: two.playerId, name: two.name, character: two.character },
      ],
      rules: this.config.rules,
      arena,
      random: this.random,
    });
    this.accounts = [one.account, two.account];
    for (const member of [one, two]) {
      member.wantsRematch = false;
      member.patience = this.config.reconnectBudgetMs;
    }
    this.phase = 'countdown';
    this.countdownEndsAt = now + this.config.rules.countdownMs;
    this.channel.broadcast('match:start', this.sim.state());
    this.touch(now);
  }

  private play(now: number): void {
    this.phase = 'playing';
    this.countdownEndsAt = null;
    this.resumesAt = null;
    for (const member of this.members) if (member) member.lastHeardAt = now + FIRST_WORD_MS;
    this.publish();
  }

  /** Ends the match because players are gone. The configured rule decides who wins. */
  private forfeit(gone: PlayerSlot[], now: number): void {
    const stayed = ([0, 1] as const).find((slot) => !gone.includes(slot) && this.members[slot]?.online);
    if (stayed === undefined) this.sim!.endEarly(null, 'abandoned');
    else this.sim!.endEarly(this.config.forfeitRule === 'opponent-wins' ? stayed : null, 'forfeit');
    this.finish(now);
  }

  private dropForfeited(missing: PlayerSlot[], now: number): void {
    this.forfeit(missing, now);
    const gone = missing.map((slot) => this.members[slot]!.playerId);
    for (const playerId of gone) {
      this.remove(playerId, now);
      this.options.onDropped?.(playerId);
    }
  }

  private finish(now: number): void {
    const result = this.sim!.result!;
    if (result.winner === null) this.series.draws++;
    else this.series.wins[result.winner]++;
    this.phase = 'results';
    this.countdownEndsAt = null;
    this.resumesAt = null;
    for (const member of this.members) {
      if (!member) continue;
      member.ready = false;
      // A player who is away when the match ends still gets a while to come back.
      if (!member.online) member.deadline = now + this.config.lobbyGraceMs;
    }
    this.channel.broadcast('match:end', result);
    this.options.onMatchEnd?.(result, this.accounts);
    this.touch(now);
  }

  private openLobby(): void {
    this.phase = 'lobby';
    this.sim = null;
    for (const member of this.members) if (member) member.ready = member.wantsRematch = false;
  }

  /* ---------------------------------------------------------------- helpers */

  private slotOf(playerId: string): PlayerSlot | null {
    const index = this.members.findIndex((member) => member?.playerId === playerId);
    return index === -1 ? null : (index as PlayerSlot);
  }

  private member(playerId: string): Member | null {
    const slot = this.slotOf(playerId);
    return slot === null ? null : this.members[slot];
  }

  /** Records activity and tells everyone what the room looks like now. */
  private touch(now: number): void {
    this.lastActivityAt = now;
    this.publish();
  }

  private publish(): void {
    this.channel.broadcast('room:state', this.view());
  }
}
