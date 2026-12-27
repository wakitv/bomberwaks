import { randomInt, randomUUID } from 'node:crypto';
import {
  GameSimulation,
  MODES,
  generateArena,
  rulesFor,
  seededRandom,
  slotsOf,
  type GameMode,
  type InputCommand,
  type MapData,
  type MatchResult,
  type MatchState,
  type MemberView,
  type PerPlayer,
  type PlayerSlot,
  type Profile,
  type RandomSource,
  type Reply,
  type RoomPhase,
  type RoomView,
  type SeriesScore,
} from '@bomberwaks/shared';
import { Bot } from './bot/Bot';
import { accountOfBot } from './bot/BotRoster';
import { SKILLS } from './bot/skills';
import type { ServerConfig } from './config';
import { fail, ok, type Guest, type RoomChannel } from './types';

interface Member extends Profile {
  readonly playerId: string;
  /** The server plays for them. They are always there, and always ready. */
  readonly isBot: boolean;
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
  mode: GameMode;
  config: ServerConfig;
  channel: RoomChannel;
  now: number;
  /** `bots` are the names of those that play in it. */
  onMatchBegin?: (bots: readonly string[]) => void;
  /** `accounts` are those the players had when the match began. */
  onMatchEnd?: (result: MatchResult, accounts: readonly (string | null)[]) => void;
  /** Called when a player is dropped for being away too long. */
  onDropped?: (playerId: string) => void;
  /** Finds a bot for an open place. */
  inviteBot: (table: readonly Profile[], random: RandomSource) => Profile;
  random?: RandomSource;
}

/**
 * One room, with as many places as its mode needs. It moves through these phases:
 *
 *   lobby -> countdown -> playing <-> paused -> results -> countdown or lobby
 *
 * A match starts by itself once every place is taken and everyone is ready. The
 * first player is the host, who opened the room, and plays blue.
 */
export class GameRoom {
  readonly code: string;
  readonly kind: RoomView['kind'];
  readonly mode: GameMode;
  lastActivityAt: number;
  private readonly config: ServerConfig;
  private readonly channel: RoomChannel;
  private readonly options: RoomOptions;
  private readonly random: RandomSource;

  private phase: RoomPhase = 'lobby';
  /** During a match, everyone keeps their place, and those who have left leave a gap. */
  private members: PerPlayer<Member | null>;
  private series: SeriesScore;
  private sim: GameSimulation | null = null;
  private bots: { slot: PlayerSlot; bot: Bot }[] = [];
  /** Whose record the current match belongs to. */
  private accounts: (string | null)[] = [];
  private countdownEndsAt: number | null = null;
  private resumesAt: number | null = null;
  private rematchEndsAt: number | null = null;
  /** What the match before this one was played on. */
  private lastMap: MapData | undefined;
  private tickedAt: number;

  constructor(options: RoomOptions) {
    this.options = options;
    this.code = options.code;
    this.kind = options.kind;
    this.mode = options.mode;
    this.members = this.forEveryone(null);
    this.series = this.newSeries();
    this.config = options.config;
    this.channel = options.channel;
    this.lastActivityAt = this.tickedAt = options.now;
    this.random = options.random ?? seededRandom(randomInt(2 ** 32));
  }

  /* -------------------------------------------------------------- questions */

  /** Bots alone do not keep a room open. */
  get isEmpty(): boolean {
    return this.people.length === 0;
  }

  /** Someone sits alone with bots in a lobby that nobody was invited to. They may as well play with people. */
  get isIdle(): boolean {
    return this.kind === 'quick' && this.phase === 'lobby' && this.people.length === 1;
  }

  get inMatch(): boolean {
    return this.phase === 'countdown' || this.phase === 'playing' || this.phase === 'paused';
  }

  get playerIds(): string[] {
    return this.people.map(({ playerId }) => playerId);
  }

  /** The bots that play here. */
  get botNames(): string[] {
    return this.members.flatMap((member) => (member?.isBot ? [member.name] : []));
  }

  /** The match as it stands, for a player who has just reconnected. */
  get matchState(): MatchState | null {
    return this.inMatch || this.phase === 'results' ? (this.sim?.state() ?? null) : null;
  }

  get result(): MatchResult | null {
    return this.phase === 'results' ? (this.sim?.result ?? null) : null;
  }

  view(): RoomView {
    const host = this.people[0];
    const members = this.members.map((member, index): MemberView | null =>
      member && {
        playerId: member.playerId,
        slot: index as PlayerSlot,
        isBot: member.isBot,
        name: member.name,
        character: member.character,
        isHost: member === host,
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
      mode: this.mode,
      phase: this.phase,
      members,
      series: this.series,
      countdownEndsAt: this.countdownEndsAt,
      pause:
        this.phase === 'paused'
          ? {
              waitingFor: slotsOf(this.members).filter((slot) => this.isAwaited(slot)),
              forfeitAt: deadlines.length ? Math.min(...deadlines) : null,
              resumesAt: this.resumesAt,
            }
          : null,
      rematchEndsAt: this.rematchEndsAt,
    };
  }

  /* ------------------------------------------------------------------ lobby */

  add(playerId: string, { name, character, account = null }: Guest, now: number): Reply<RoomView> {
    if (this.isFull) return fail('room-full');
    if (this.phase !== 'lobby') return fail('match-in-progress');
    this.seat({ playerId, isBot: false, account, name, character }, now);
    this.touch(now);
    return ok(this.view());
  }

  /**
   * Bots take every place that is still open. Whoever is alone with them does not
   * have to say that they are ready, and the match starts at once. The same goes for
   * people who have agreed to play.
   */
  fillWithBots(now: number, isAgreed = false): void {
    this.takeOpenPlaces(now);
    // Pages have to know the room before a match begins in it.
    this.publish();
    const { people } = this;
    if (isAgreed || people.length === 1) for (const person of people) person.ready = true;
    this.beginIfAll('ready', now);
  }

  private takeOpenPlaces(now: number): void {
    while (!this.isFull) {
      const bot = this.options.inviteBot(this.members.filter((member) => member !== null), this.random);
      this.seat({ playerId: randomUUID(), isBot: true, account: accountOfBot(bot.name), ...bot }, now);
    }
  }

  private seat(who: Pick<Member, 'playerId' | 'isBot' | 'account' | 'name' | 'character'>, now: number): void {
    this.members[this.members.indexOf(null)] = {
      ...who,
      ready: who.isBot,
      wantsRematch: who.isBot,
      online: true,
      offlineSince: 0,
      deadline: null,
      patience: 0,
      lastHeardAt: now,
    };
  }

  /** Starts a match if every place is taken, and everyone wants one. */
  private beginIfAll(want: 'ready' | 'wantsRematch', now: number): void {
    if (this.members.every((member) => member?.[want] && member.online)) this.beginMatch(now);
    else this.touch(now);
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

  /** The last player to be ready starts the match. */
  setReady(playerId: string, ready: boolean, now: number): Reply<null> {
    const member = this.member(playerId);
    if (!member) return fail('not-in-room');
    if (this.phase !== 'lobby') return fail('wrong-phase');
    member.ready = ready;
    this.beginIfAll('ready', now);
    return ok(null);
  }

  /** Votes for (or takes back a vote for) another match. It starts once everyone agrees. */
  rematch(playerId: string, want: boolean, now: number): Reply<null> {
    const member = this.member(playerId);
    if (!member) return fail('not-in-room');
    if (this.phase !== 'results') return fail('wrong-phase');
    member.wantsRematch = want;
    this.timeRematch(now);
    this.beginIfAll('wantsRematch', now);
    return ok(null);
  }

  /** The time to accept begins with the first vote, and ends when nobody wants a rematch any more. */
  private timeRematch(now: number): void {
    const isWanted = this.phase === 'results' && this.people.some(({ wantsRematch }) => wantsRematch);
    this.rematchEndsAt = isWanted ? (this.rematchEndsAt ?? now + this.config.rematchMs) : null;
  }

  /** Somebody wanted a rematch, and somebody else did not. */
  isDeclined(now: number): boolean {
    return this.rematchEndsAt !== null && now >= this.rematchEndsAt;
  }

  returnToLobby(playerId: string, now: number): Reply<null> {
    if (!this.member(playerId)) return fail('not-in-room');
    if (this.inMatch) return fail('wrong-phase');
    if (this.phase === 'results') this.openLobby(now);
    this.touch(now);
    return ok(null);
  }

  /**
   * Takes a player out of the room for good. During a match, this forfeits it. If
   * enough others are left, they play on.
   */
  remove(playerId: string, now: number): void {
    const slot = this.slotOf(playerId);
    if (slot === null) return;
    // Everyone else may move to another place as soon as the match is over.
    this.members[slot] = null;
    if (this.inMatch) this.withdraw([slot], now);
    this.series = this.newSeries();
    this.timeRematch(now);
    if (this.inMatch) this.goOnIfPossible(now);
    else if (this.phase === 'results' && this.keepsGoing) this.closeRanks(now);
    // Whoever still waits for an answer has it now.
    else if (this.mode === 'duel' && this.rematchEndsAt !== null) this.rematchEndsAt = now;
    else this.openLobby(now);
    this.touch(now);
  }

  /** Strangers who look for a squad do not have to look again because one of them leaves. */
  private get keepsGoing(): boolean {
    return this.kind === 'quick' && this.mode === 'squad' && !this.isEmpty;
  }

  /** Moves everyone up, so that there are no gaps, and people come before bots. */
  private closeRanks(now: number): void {
    if (this.isFull) return;
    this.series = this.newSeries();
    const { people } = this;
    const bots = this.members.filter((member) => member?.isBot);
    this.members = this.forEveryone(null);
    [...people, ...bots].forEach((member, slot) => (this.members[slot as PlayerSlot] = member));
    if (this.keepsGoing) this.takeOpenPlaces(now);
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
      this.timeRematch(now);
    } else {
      this.sim!.dropInputs(slot);
      if (this.isAwaited(slot)) {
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
    const wasAwaited = this.phase === 'paused' && this.isAwaited(slot);
    member.online = true;
    member.deadline = null;
    // The countdown until play goes on is waiting time, too. Otherwise, many short gaps could hold up a match for ever.
    if (wasAwaited) member.patience = Math.max(0, member.patience - (now - member.offlineSince) - this.config.resumeMs);
    if (wasAwaited) this.goOnIfPossible(now);
    this.publish();
  }

  /** How long a player may stay away, if they are lost now. */
  private graceOf({ patience }: Member): number {
    if (!this.inMatch) return this.config.lobbyGraceMs;
    return Math.min(this.config.reconnectGraceMs, Math.max(patience, LAST_GRACE_MS));
  }

  /** Whether a match stands still for a player. Nobody has to wait for the same one for ever, nor for someone who is out. */
  private isAwaited(slot: PlayerSlot): boolean {
    const member = this.members[slot];
    return member !== null && !member.online && member.patience > 0 && this.sim!.isIn(slot);
  }

  /** Once nobody is awaited any more, a match that stands still goes on after a countdown. */
  private goOnIfPossible(now: number): void {
    if (this.phase !== 'paused' || this.resumesAt !== null || slotsOf(this.members).some((slot) => this.isAwaited(slot))) return;
    this.resumesAt = now + this.config.resumeMs;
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
        // Someone who had not accepted has left, and a bot has taken the place.
        if (this.rematchEndsAt !== null && this.members.every((member) => member?.wantsRematch && member.online)) this.beginMatch(now);
        break;
    }
  }

  isExpired(now: number): boolean {
    return !this.inMatch && now - this.lastActivityAt > this.config.roomIdleMs;
  }

  private step(now: number): void {
    const sim = this.sim!;
    if (this.bots.length > 0) {
      // They see what everyone sees, and press the same buttons.
      const view = sim.state();
      for (const { slot, bot } of this.bots) sim.enqueueInput(slot, { seq: view.tick + 1, ...bot.act(view) });
    }
    const snapshot = sim.step();
    // Positions are replaced by the next snapshot, so a congested connection may
    // skip them. Events and stats are sent once and must arrive.
    if (snapshot.events || snapshot.stats) this.channel.broadcast('match:snapshot', snapshot);
    else this.channel.broadcastVolatile('match:snapshot', snapshot);
    if (sim.result) this.finish(now);
  }

  /** Clients send input 30 times a second, so silence means the connection is broken. */
  private checkForStalls(now: number): void {
    for (const member of this.people) {
      if (member.online && now - member.lastHeardAt > this.config.stallMs) this.connectionLost(member.playerId, now);
    }
  }

  private overdue(now: number): PlayerSlot[] {
    return slotsOf(this.members).filter((slot) => {
      const deadline = this.members[slot]?.deadline;
      return deadline != null && now >= deadline;
    });
  }

  /* ------------------------------------------------------------------ match */

  private beginMatch(now: number): void {
    const { config, mode, random } = this;
    const members = this.members as Member[];
    const rules = rulesFor(mode, config.rules);
    const arena = generateArena(mode, random, this.lastMap);
    this.lastMap = arena.map;
    this.sim = new GameSimulation({
      matchId: randomUUID(),
      players: members.map(({ playerId, name, character, isBot }) => ({ playerId, name, character, isBot })),
      rules,
      arena,
      random,
    });
    this.accounts = members.map(({ account }) => account);
    this.bots = slotsOf(members).filter((slot) => members[slot]!.isBot).map((slot) => ({ slot, bot: new Bot(slot, SKILLS.easy, random) }));
    for (const member of members) {
      member.wantsRematch = member.isBot;
      // However many play, a match never stands still for longer than a duel.
      member.patience = (config.reconnectBudgetMs * 2) / MODES[mode].players;
    }
    this.phase = 'countdown';
    this.rematchEndsAt = null;
    this.countdownEndsAt = now + rules.countdownMs;
    this.options.onMatchBegin?.(this.botNames);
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

  /** Takes players out of the match. If that decides it, the configured rule says who wins. */
  private withdraw(gone: PlayerSlot[], now: number): void {
    const sim = this.sim!;
    const others = slotsOf(this.members).filter((slot) => !gone.includes(slot) && sim.isIn(slot));
    if (gone.some((slot) => sim.isIn(slot)) && !others.some((slot) => this.members[slot]?.online)) sim.abandon();
    else sim.withdraw(gone, this.config.forfeitRule === 'draw');
    if (sim.result) this.finish(now);
  }

  private dropForfeited(missing: PlayerSlot[], now: number): void {
    const gone = missing.map((slot) => this.members[slot]!.playerId);
    this.withdraw(missing, now);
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
    for (const member of this.people) {
      member.ready = false;
      // A player who is away when the match ends still gets a while to come back.
      if (!member.online) member.deadline = now + this.config.lobbyGraceMs;
    }
    this.channel.broadcast('match:end', result);
    this.options.onMatchEnd?.(result, this.accounts);
    if (this.keepsGoing) this.closeRanks(now);
    this.touch(now);
  }

  private openLobby(now: number): void {
    this.phase = 'lobby';
    this.rematchEndsAt = null;
    this.sim = null;
    this.closeRanks(now);
    for (const member of this.people) member.ready = member.wantsRematch = false;
  }

  /* ---------------------------------------------------------------- helpers */

  private forEveryone<T>(value: T): PerPlayer<T> {
    return new Array<T>(MODES[this.mode].players).fill(value) as PerPlayer<T>;
  }

  /** The score starts over with new opponents. */
  private newSeries(): SeriesScore {
    return { wins: this.forEveryone(0), draws: 0 };
  }

  /** Everyone who is not a bot, in the order of their places. */
  private get people(): Member[] {
    return this.members.filter((member) => member !== null && !member.isBot) as Member[];
  }

  private get isFull(): boolean {
    return this.members.every((member) => member !== null);
  }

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
