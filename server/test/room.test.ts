import { describe, expect, it } from 'vitest';
import {
  Dir,
  TICK_MS,
  seededRandom,
  type GameMode,
  type MatchResult,
  type MatchState,
  type PlayerSlot,
  type RoomView,
  type Snapshot,
} from '@bomberwaks/shared';
import { BotRoster } from '../src/bot/BotRoster';
import { loadConfig, type ServerConfig } from '../src/config';
import { GameRoom } from '../src/GameRoom';
import type { RoomChannel } from '../src/types';

const PLAYERS = ['blue', 'red'] as const;

/** A room with a hand-driven clock and two players who send input like real clients. */
class TestRoom {
  now = 1_000_000;
  readonly sent: { event: string; payload: unknown }[] = [];
  readonly dropped: string[] = [];
  readonly results: MatchResult[] = [];
  readonly room: GameRoom;
  readonly silent = new Set<string>();
  private readonly roster = new BotRoster();
  bomb: PlayerSlot | null = null;
  private seq = 0;

  constructor(overrides: Partial<ServerConfig> = {}, rules: Partial<ServerConfig['rules']> = {}, kind: RoomView['kind'] = 'private', mode: GameMode = 'duel') {
    const config = { ...loadConfig({}), ...overrides };
    const record = (event: string, ...args: unknown[]): void => void this.sent.push({ event, payload: args[0] });
    this.room = new GameRoom({
      code: 'ABCDEF',
      kind,
      mode,
      config: { ...config, rules: { ...config.rules, ...rules } },
      channel: { broadcast: record, broadcastVolatile: record } as RoomChannel,
      now: this.now,
      random: seededRandom(7),
      onMatchEnd: (result) => this.results.push(result),
      onDropped: (playerId) => this.dropped.push(playerId),
      inviteBot: (table, people, random) => this.roster.invite({ table, people, busy: new Set(this.room.botNames) }, random),
    });
  }

  add(playerId: string, name: string): boolean {
    return this.room.add(playerId, { name, character: 'tiger' }, this.now).ok;
  }

  static full(overrides?: Partial<ServerConfig>, rules?: Partial<ServerConfig['rules']>): TestRoom {
    const test = new TestRoom(overrides, rules);
    test.add('blue', 'Blue');
    test.add('red', 'Red');
    return test;
  }

  static playing(overrides?: Partial<ServerConfig>, rules?: Partial<ServerConfig['rules']>): TestRoom {
    const test = TestRoom.full(overrides, rules);
    test.begin();
    test.advance(test.countdown + 50);
    expect(test.view.phase).toBe('playing');
    return test;
  }

  get view(): RoomView {
    return this.room.view();
  }

  get countdown(): number {
    return this.view.countdownEndsAt! - this.now;
  }

  begin(): void {
    for (const player of PLAYERS) expect(this.room.setReady(player, true, this.now)).toEqual({ ok: true, data: null });
    expect(this.view.phase).toBe('countdown');
  }

  advance(ms: number): this {
    const end = this.now + ms;
    while (this.now < end) {
      this.now += TICK_MS;
      this.seq++;
      this.view.members.forEach((member, slot) => {
        if (!member?.online || member.isBot || this.silent.has(member.playerId)) return;
        const bomb = this.bomb === slot;
        if (bomb) this.bomb = null;
        this.room.input(member.playerId, { seq: this.seq, dir: Dir.None, alt: Dir.None, bomb, ability: false }, this.now);
      });
      this.room.tick(this.now);
    }
    return this;
  }

  of<T>(event: string): T[] {
    return this.sent.filter((message) => message.event === event).map((message) => message.payload as T);
  }
}

describe('lobby', () => {
  it('gives the first player the host role and holds exactly two', () => {
    const { room, now, view } = TestRoom.full();
    expect(view.members.map((member) => [member!.name, member!.slot, member!.isHost])).toEqual([
      ['Blue', 0, true],
      ['Red', 1, false],
    ]);
    expect(room.add('third', { name: 'Third', character: 'cat' }, now)).toEqual({ ok: false, error: 'room-full' });
  });

  it.each([[['blue', 'red']], [['red', 'blue']]])('starts by itself as soon as both are ready: %s', ([first, second]) => {
    const { room, now } = TestRoom.full();
    expect(room.setReady('stranger', true, now)).toEqual({ ok: false, error: 'not-in-room' });
    room.setReady(first!, true, now);
    room.setReady(first!, true, now);
    expect(room.view().phase).toBe('lobby');
    // Whoever changes their mind in time is not dragged into a match.
    room.setReady(first!, false, now);
    room.setReady(second!, true, now);
    expect(room.view().phase).toBe('lobby');
    room.setReady(first!, true, now);
    expect(room.view()).toMatchObject({ phase: 'countdown', countdownEndsAt: now + 4000 });
    expect(room.setReady(first!, false, now)).toEqual({ ok: false, error: 'wrong-phase' });
  });

  it('does not start alone, nor with someone whose connection is lost', () => {
    const alone = new TestRoom();
    alone.add('blue', 'Blue');
    alone.room.setReady('blue', true, alone.now);
    expect(alone.view.phase).toBe('lobby');

    const { room, now } = TestRoom.full();
    room.setReady('red', true, now);
    room.connectionLost('red', now);
    room.setReady('blue', true, now);
    expect(room.view().phase).toBe('lobby');
    // Coming back is not the same as being ready.
    room.connectionRestored('red', now);
    expect(room.view()).toMatchObject({ phase: 'lobby', members: [{ ready: true }, { ready: false }] });
    room.setReady('red', true, now);
    expect(room.view().phase).toBe('countdown');
  });

  it('shows a new name or character at once, but not in the middle of a match', () => {
    const test = TestRoom.full();
    test.room.setProfile('red', { name: 'Rex', character: 'dragon' });
    expect(test.of<RoomView>('room:state').at(-1)!.members[1]).toMatchObject({ name: 'Rex', character: 'dragon' });
    test.begin();
    test.room.setProfile('red', { name: 'Max', character: 'robot' });
    expect(test.room.matchState!.players.map(({ name, character }) => [name, character])).toEqual([
      ['Blue', 'tiger'],
      ['Rex', 'dragon'],
    ]);
  });

  it('makes the remaining player the host when the host leaves', () => {
    const { room, now } = TestRoom.full();
    room.setReady('red', true, now);
    room.remove('blue', now);
    expect(room.view().members[0]).toMatchObject({ playerId: 'red', slot: 0, isHost: true, ready: false });
    expect(room.view().members[1]).toBeNull();
    expect(room.add('third', { name: 'Third', character: 'cat' }, now).ok).toBe(true);
  });

  it('keeps a place for a while after a lost connection, then frees it', () => {
    const test = TestRoom.full({ lobbyGraceMs: 5000 });
    test.room.connectionLost('red', test.now);
    test.advance(4000);
    expect(test.view.members[1]).toMatchObject({ online: false });
    test.advance(1500);
    expect(test.view.members[1]).toBeNull();
    expect(test.dropped).toEqual(['red']);
  });

  it('expires when nobody does anything', () => {
    const test = TestRoom.full({ roomIdleMs: 60_000 });
    expect(test.room.isExpired(test.now + 59_000)).toBe(false);
    expect(test.room.isExpired(test.now + 61_000)).toBe(true);
  });
});

describe('match', () => {
  it('counts down once for everybody and then plays 30 ticks a second', () => {
    const test = TestRoom.full();
    test.begin();
    expect(test.of<MatchState>('match:start')).toHaveLength(1);
    expect(test.view).toMatchObject({ phase: 'countdown', countdownEndsAt: test.now + 4000 });
    test.advance(3900);
    expect(test.of('match:snapshot')).toHaveLength(0);
    test.advance(200);
    test.sent.length = 0;
    test.advance(1000);
    expect(test.of('match:snapshot').length).toBeGreaterThanOrEqual(29);
    expect(test.of('match:snapshot').length).toBeLessThanOrEqual(31);
  });

  it('ends with the same result for both and offers a rematch', () => {
    const test = TestRoom.playing({}, { startingLives: 1, fuseMs: 300 });
    const first = test.of<MatchState>('match:start')[0]!;
    test.bomb = 1;
    test.advance(1500);
    expect(test.results).toHaveLength(1);
    expect(test.results[0]).toMatchObject({ winner: 0, reason: 'elimination' });
    expect(test.of('match:end')).toEqual(test.results);
    expect(test.view).toMatchObject({ phase: 'results', series: { wins: [1, 0], draws: 0 } });

    expect(test.room.rematch('blue', true, test.now).ok).toBe(true);
    expect(test.view.phase).toBe('results');
    expect(test.room.rematch('red', true, test.now).ok).toBe(true);
    expect(test.view).toMatchObject({ phase: 'countdown', series: { wins: [1, 0], draws: 0 } });
    const second = test.of<MatchState>('match:start')[1]!;
    expect(second.matchId).not.toBe(first.matchId);
    expect(second.map.id).not.toBe(first.map.id);
    expect(second.stats.map((stats) => [stats.lives, stats.score])).toEqual([[1, 0], [1, 0]]);
  });

  it('can go back to the lobby after a match, with nobody ready', () => {
    const test = TestRoom.playing({}, { startingLives: 1, fuseMs: 300 });
    test.bomb = 0;
    test.advance(1500);
    expect(test.room.returnToLobby('red', test.now).ok).toBe(true);
    expect(test.view.phase).toBe('lobby');
    expect(test.view.members.every((member) => member && !member.ready)).toBe(true);
  });
});

describe('lost connections during a match', () => {
  it('pauses, keeps everything as it was, and continues after the player returns', () => {
    const test = TestRoom.playing({}, { fuseMs: 3000 });
    test.bomb = 0;
    test.advance(1000);
    test.room.connectionLost('red', test.now);
    const before = test.room.matchState!;
    expect(before.bombs).toHaveLength(1);
    expect(test.view.pause).toEqual({ waitingFor: [1], forfeitAt: test.now + 20_000, resumesAt: null });

    test.sent.length = 0;
    test.advance(8000);
    expect(test.of('match:snapshot')).toHaveLength(0);
    expect(test.room.matchState).toEqual(before);

    test.room.connectionRestored('red', test.now);
    expect(test.view.pause).toEqual({ waitingFor: [], forfeitAt: null, resumesAt: test.now + 3000 });
    test.advance(2900);
    expect(test.view.phase).toBe('paused');
    test.advance(200);
    expect(test.view.phase).toBe('playing');
    expect(test.of<Snapshot>('match:snapshot')[0]!.tick).toBe(before.tick + 1);
  });

  it('gives the win to the player who stayed', () => {
    const test = TestRoom.playing({ reconnectGraceMs: 5000, reconnectBudgetMs: 10_000 });
    test.room.connectionLost('blue', test.now);
    test.advance(4900);
    expect(test.results).toHaveLength(0);
    test.advance(200);
    expect(test.results[0]).toMatchObject({ winner: 1, reason: 'forfeit' });
    expect(test.dropped).toEqual(['blue']);
    expect(test.view.members[0]).toMatchObject({ playerId: 'red', isHost: true });
  });

  it('can be configured to call it a draw instead', () => {
    const test = TestRoom.playing({ reconnectGraceMs: 1000, forfeitRule: 'draw' });
    test.room.connectionLost('blue', test.now);
    test.advance(1100);
    expect(test.results[0]).toMatchObject({ winner: null, reason: 'forfeit' });
  });

  it('does not stand still for the same player again and again', () => {
    const test = TestRoom.playing({ reconnectGraceMs: 4000, reconnectBudgetMs: 6000, resumeMs: 500 });
    const lose = (): void => test.room.connectionLost('red', test.now);
    const find = (): void => test.room.connectionRestored('red', test.now);
    for (let i = 0; i < 2; i++) {
      lose();
      test.advance(2500);
      expect(test.view.phase).toBe('paused');
      find();
      test.advance(600);
      expect(test.view.phase).toBe('playing');
    }
    // Including the countdowns, that was all the waiting there is. From now on the match goes on,
    // but a short gap is no reason to lose.
    lose();
    expect(test.view).toMatchObject({ phase: 'playing', pause: null, members: [{ online: true }, { online: false, graceMs: 4000 }] });
    test.advance(3000);
    find();
    expect(test.view).toMatchObject({ phase: 'playing', members: [{ online: true }, { online: true }] });
    lose();
    test.advance(3900);
    expect(test.results).toHaveLength(0);
    test.advance(200);
    expect(test.results[0]).toMatchObject({ winner: 0, reason: 'forfeit' });
    expect(test.dropped).toEqual(['red']);
  });

  it('waits for the one player and not for the other, who has used up all the patience', () => {
    const test = TestRoom.playing({ reconnectGraceMs: 4000, reconnectBudgetMs: 2000, resumeMs: 500 });
    test.room.connectionLost('red', test.now);
    test.advance(1800);
    test.room.connectionRestored('red', test.now);
    test.advance(600);
    test.room.connectionLost('blue', test.now);
    test.room.connectionLost('red', test.now);
    expect(test.view.pause).toMatchObject({ waitingFor: [0] });
    test.advance(1000);
    test.room.connectionRestored('blue', test.now);
    test.advance(600);
    expect(test.view.phase).toBe('playing');
    test.advance(2500);
    expect(test.results[0]).toMatchObject({ winner: 0, reason: 'forfeit' });
  });

  it('tells how long everyone may stay away', () => {
    const graces = (test: TestRoom): number[] => test.view.members.map((member) => member!.graceMs);
    expect(graces(TestRoom.full({ lobbyGraceMs: 7000 }))).toEqual([7000, 7000]);
    const test = TestRoom.playing({ reconnectGraceMs: 20_000, reconnectBudgetMs: 25_000, resumeMs: 1000 });
    expect(graces(test)).toEqual([20_000, 20_000]);
    test.room.connectionLost('red', test.now);
    test.advance(10_000);
    test.room.connectionRestored('red', test.now);
    expect(graces(test)[0]).toBe(20_000);
    expect(graces(test)[1]).toBeCloseTo(14_000, -2);
  });

  it('does not blame the players when the server itself was held up', () => {
    const test = TestRoom.playing();
    test.now += 5000;
    test.room.tick(test.now);
    test.advance(1000);
    expect(test.view.phase).toBe('playing');
  });

  it('forfeits at once when a player leaves on purpose', () => {
    const test = TestRoom.playing();
    test.room.remove('red', test.now);
    expect(test.results[0]).toMatchObject({ winner: 0, reason: 'forfeit' });
    expect(test.view).toMatchObject({ phase: 'lobby', series: { wins: [0, 0], draws: 0 } });
  });

  it('calls the match off when both are gone', () => {
    const test = TestRoom.playing({ reconnectGraceMs: 1000 });
    test.room.connectionLost('red', test.now);
    test.room.connectionLost('blue', test.now);
    test.advance(1100);
    expect(test.results[0]).toMatchObject({ winner: null, reason: 'abandoned' });
    expect(test.room.isEmpty).toBe(true);
  });

  it('notices a connection that is open but silent', () => {
    const test = TestRoom.playing({ stallMs: 2000 });
    test.silent.add('red');
    test.advance(1900);
    expect(test.view.phase).toBe('playing');
    test.advance(200);
    expect(test.view).toMatchObject({ phase: 'paused', pause: { waitingFor: [1] } });
    // The first input after the silence proves the player is back.
    test.room.input('red', { seq: 10_000, dir: Dir.None, alt: Dir.None, bomb: false, ability: false }, test.now);
    expect(test.view.pause).toMatchObject({ waitingFor: [], resumesAt: test.now + 3000 });
  });

  it('gives players time to hear that play goes on, before it expects a word from them', () => {
    const test = TestRoom.full({ stallMs: 1200 });
    for (const player of PLAYERS) test.silent.add(player);
    test.begin();
    test.advance(test.countdown + 1900);
    expect(test.view.phase).toBe('playing');
    test.silent.delete('blue');
    test.advance(400);
    expect(test.view).toMatchObject({ phase: 'paused', pause: { waitingFor: [1] } });
  });

  it('also covers the countdown before a match', () => {
    const test = TestRoom.full();
    test.begin();
    test.advance(1000);
    test.room.connectionLost('red', test.now);
    test.advance(5000);
    expect(test.view.phase).toBe('paused');
    test.room.connectionRestored('red', test.now);
    test.advance(3100);
    expect(test.view.phase).toBe('playing');
  });
});

describe('a squad', () => {
  const SQUAD = ['blue', 'red', 'green', 'violet'];
  const squad = (people: number, kind: RoomView['kind'] = 'quick', overrides?: Partial<ServerConfig>, rules?: Partial<ServerConfig['rules']>): TestRoom => {
    const test = new TestRoom(overrides, rules, kind, 'squad');
    for (const id of SQUAD.slice(0, people)) expect(test.add(id, id)).toBe(true);
    if (kind === 'quick') test.room.fillWithBots(test.now);
    return test;
  };
  const start = (test: TestRoom): TestRoom => {
    for (const id of test.room.playerIds) if (test.view.phase === 'lobby') test.room.setReady(id, true, test.now);
    return test.advance(test.countdown + 50);
  };
  const names = (test: TestRoom): (string | null)[] => test.view.members.map((member) => (member?.isBot ? 'bot' : (member?.playerId ?? null)));

  it('waits for all four', () => {
    const test = squad(3, 'private');
    for (const id of SQUAD.slice(0, 3)) test.room.setReady(id, true, test.now);
    expect(test.view).toMatchObject({ phase: 'lobby', mode: 'squad' });
    test.add('violet', 'violet');
    expect(test.add('fifth', 'fifth')).toBe(false);
    test.room.setReady('violet', true, test.now);
    expect(test.view.phase).toBe('countdown');
    expect(test.room.matchState).toMatchObject({ map: { cols: 19, rows: 15 } });
  });

  it('starts at once for someone who is alone with the bots', () => {
    const test = squad(1);
    expect(test.view.phase).toBe('countdown');
    expect(names(test)).toEqual(['blue', 'bot', 'bot', 'bot']);
    test.advance(test.countdown + 6000);
    // They play by themselves.
    const stats = test.room.matchState!.stats.map(({ bombsPlaced }) => bombsPlaced > 0);
    expect(stats).toEqual([false, true, true, true]);
    expect(test.view.pause).toBeNull();
  });

  it('plays on when someone leaves, and fills the gap afterwards', () => {
    const test = start(squad(3, 'quick', {}, { startingLives: 1, fuseMs: 300 }));
    test.room.remove('red', test.now);
    expect(test.view.phase).toBe('playing');
    expect(names(test)).toEqual(['blue', null, 'green', 'bot']);
    test.bomb = 0;
    test.advance(1500);
    test.room.remove('green', test.now);
    // Nobody is left who could play or watch, except for the one who is out.
    expect(test.view.phase).toBe('results');
    expect(test.results[0]).toMatchObject({ winner: 3, reason: expect.stringMatching(/only-bots|forfeit/) });
    expect(names(test)).toEqual(['blue', 'bot', 'bot', 'bot']);
    test.room.rematch('blue', true, test.now);
    expect(test.view.phase).toBe('countdown');
  });

  it('leaves a gap in a private room, for a friend who comes later', () => {
    const test = start(squad(4, 'private'));
    test.room.remove('blue', test.now);
    test.room.remove('red', test.now);
    test.room.remove('violet', test.now);
    expect(test.results[0]).toMatchObject({ winner: 2, reason: 'forfeit' });
    expect(test.view.phase).toBe('lobby');
    expect(names(test)).toEqual(['green', null, null, null]);
    expect(test.view.members[0]).toMatchObject({ isHost: true, slot: 0 });
    expect(test.add('fifth', 'fifth')).toBe(true);
  });

  it('stands still for a player who may come back, but not for one who is out', () => {
    const test = start(squad(4, 'private', {}, { startingLives: 1, fuseMs: 300 }));
    test.bomb = 1;
    test.advance(1500);
    expect(test.room.matchState!.stats[1].alive).toBe(false);
    test.room.connectionLost('red', test.now);
    expect(test.view.phase).toBe('playing');
    test.room.connectionLost('green', test.now);
    expect(test.view).toMatchObject({ phase: 'paused', pause: { waitingFor: [2] } });
    test.advance(20_100);
    // The others go on without them.
    expect(test.dropped.sort()).toEqual(['green', 'red']);
    expect(test.view).toMatchObject({ phase: 'paused', pause: { waitingFor: [] } });
    test.advance(3100);
    expect(test.view.phase).toBe('playing');
    expect(test.results).toHaveLength(0);
  });

  it('does not wait longer in total than a duel does', () => {
    const graces = (test: TestRoom): number => test.view.members[0]!.graceMs;
    expect(graces(start(squad(4, 'private', { reconnectGraceMs: 60_000, reconnectBudgetMs: 40_000 })))).toBe(20_000);
    expect(graces(TestRoom.playing({ reconnectGraceMs: 60_000, reconnectBudgetMs: 40_000 }))).toBe(40_000);
  });
});
