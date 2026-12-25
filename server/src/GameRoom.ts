import { randomInt, randomUUID } from 'node:crypto';
import type {
  InputCommand,
  MatchResult,
  MatchState,
  MemberView,
  Pair,
  PlayerSlot,
  Reply,
  RoomPhase,
  RoomView,
  SeriesScore,
} from '@bomberwaks/shared';
import { GameSimulation } from './GameSimulation';
import { generateArena } from './MapGenerator';
import { seededRandom } from './random';
import type { ServerConfig } from './config';
import { fail, ok, type RandomSource, type RoomChannel } from './types';

interface Member {
  readonly playerId: string;
  name: string;
  ready: boolean;
  wantsRematch: boolean;
  online: boolean;
  offlineSince: number;
  /** When to stop waiting for this player. Set while they are offline. */
  deadline: number | null;
  /** Waiting time this player may still use in the current match. */
  patience: number;
  lastHeardAt: number;
}

export interface RoomOptions {
  code: string;
  kind: RoomView['kind'];
  config: ServerConfig;
  channel: RoomChannel;
  now: number;
  onMatchEnd?: (result: MatchResult) => void;
  /** Called when a player is dropped for being away too long. */
  onDropped?: (playerId: string) => void;
  random?: RandomSource;
}

/**
 * One room with two places. It moves through these phases:
 *
 *   lobby -> countdown -> playing <-> paused -> results -> countdown or lobby
 *
 * The player in place 0 is the host, plays blue, and is the only one who can
 * start a match.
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
  private countdownEndsAt: number | null = null;
  private resumesAt: number | null = null;
  private lastMapId: string | undefined;

  constructor(options: RoomOptions) {
    this.options = options;
    this.code = options.code;
    this.kind = options.kind;
    this.config = options.config;
    this.channel = options.channel;
    this.lastActivityAt = options.now;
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
        isHost: index === 0,
        ready: member.ready,
        online: member.online,
        wantsRematch: member.wantsRematch,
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
              waitingFor: ([0, 1] as const).filter((slot) => this.members[slot]?.online === false),
              forfeitAt: deadlines.length ? Math.min(...deadlines) : null,
              resumesAt: this.resumesAt,
            }
          : null,
    };
  }

  /* ------------------------------------------------------------------ lobby */

  add(playerId: string, name: string, now: number): Reply<RoomView> {
    if (this.members[0] && this.members[1]) return fail('room-full');
    if (this.phase !== 'lobby') return fail('match-in-progress');
    const slot = this.members[0] ? 1 : 0;
    this.members[slot] = {
      playerId,
      name,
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

  rename(playerId: string, name: string): void {
    const member = this.member(playerId);
    if (!member || member.name === name) return;
    member.name = name;
    this.publish();
  }

  setReady(playerId: string, ready: boolean, now: number): Reply<null> {
    const member = this.member(playerId);
    if (!member) return fail('not-in-room');
    if (this.phase !== 'lobby') return fail('wrong-phase');
    member.ready = ready;
    this.touch(now);
    return ok(null);
  }

  start(playerId: string, now: number): Reply<null> {
    const slot = this.slotOf(playerId);
    if (slot === null) return fail('not-in-room');
    if (slot !== 0) return fail('not-host');
    if (this.phase !== 'lobby') return fail('wrong-phase');
    if (!this.members.every((member) => member?.ready && member.online)) return fail('not-everyone-ready');
    this.beginMatch(now);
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
    if (this.inMatch) {
      // The match stands still, exactly as it is, until the player is back.
      member.deadline = now + Math.min(this.config.reconnectGraceMs, member.patience);
      this.sim!.dropInputs(slot);
      this.phase = 'paused';
      this.countdownEndsAt = null;
      this.resumesAt = null;
    } else {
      member.deadline = now + this.config.lobbyGraceMs;
      member.ready = false;
      member.wantsRematch = false;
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
    member.online = true;
    member.deadline = null;
    member.patience = Math.max(0, member.patience - (now - member.offlineSince));
    if (this.phase === 'paused' && this.members.every((other) => other?.online)) {
      this.resumesAt = now + this.config.resumeMs;
    }
    this.publish();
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
    switch (this.phase) {
      case 'countdown':
        if (now >= this.countdownEndsAt!) this.play(now);
        break;
      case 'playing':
        this.checkForStalls(now);
        if (this.phase === 'playing') this.step(now);
        break;
      case 'paused': {
        const missing = this.overdue(now);
        if (missing.length > 0) this.dropForfeited(missing, now);
        else if (this.resumesAt !== null && now >= this.resumesAt) this.play(now);
        break;
      }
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
        { playerId: one.playerId, name: one.name },
        { playerId: two.playerId, name: two.name },
      ],
      rules: this.config.rules,
      arena,
      random: this.random,
    });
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
    for (const member of this.members) if (member) member.lastHeardAt = now;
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
    this.options.onMatchEnd?.(result);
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
