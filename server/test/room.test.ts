import { describe, expect, it } from 'vitest';
import {
  Dir,
  TICK_MS,
  type MatchResult,
  type MatchState,
  type PlayerSlot,
  type RoomView,
  type Snapshot,
} from '@bomberwaks/shared';
import { loadConfig, type ServerConfig } from '../src/config';
import { GameRoom } from '../src/GameRoom';
import { seededRandom } from '../src/random';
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
  bomb: PlayerSlot | null = null;
  private seq = 0;

  constructor(overrides: Partial<ServerConfig> = {}, rules: Partial<ServerConfig['rules']> = {}) {
    const config = { ...loadConfig({}), ...overrides };
    const record = (event: string, ...args: unknown[]): void => void this.sent.push({ event, payload: args[0] });
    this.room = new GameRoom({
      code: 'ABCDEF',
      kind: 'private',
      config: { ...config, rules: { ...config.rules, ...rules } },
      channel: { broadcast: record, broadcastVolatile: record } as RoomChannel,
      now: this.now,
      random: seededRandom(7),
      onMatchEnd: (result) => this.results.push(result),
      onDropped: (playerId) => this.dropped.push(playerId),
    });
  }

  static full(overrides?: Partial<ServerConfig>, rules?: Partial<ServerConfig['rules']>): TestRoom {
    const test = new TestRoom(overrides, rules);
    test.room.add('blue', 'Blue', test.now);
    test.room.add('red', 'Red', test.now);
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
    for (const player of PLAYERS) this.room.setReady(player, true, this.now);
    expect(this.room.start('blue', this.now)).toEqual({ ok: true, data: null });
  }

  advance(ms: number): this {
    const end = this.now + ms;
    while (this.now < end) {
      this.now += TICK_MS;
      this.seq++;
      this.view.members.forEach((member, slot) => {
        if (!member?.online || this.silent.has(member.playerId)) return;
        const bomb = this.bomb === slot;
        if (bomb) this.bomb = null;
        this.room.input(member.playerId, { seq: this.seq, dir: Dir.None, alt: Dir.None, bomb }, this.now);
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
    expect(room.add('third', 'Third', now)).toEqual({ ok: false, error: 'room-full' });
  });

  it('starts only when both are ready and the host asks', () => {
    const { room, now } = TestRoom.full();
    expect(room.start('blue', now)).toEqual({ ok: false, error: 'not-everyone-ready' });
    room.setReady('blue', true, now);
    expect(room.start('blue', now)).toEqual({ ok: false, error: 'not-everyone-ready' });
    room.setReady('red', true, now);
    expect(room.start('red', now)).toEqual({ ok: false, error: 'not-host' });
    expect(room.start('stranger', now)).toEqual({ ok: false, error: 'not-in-room' });
    expect(room.start('blue', now)).toEqual({ ok: true, data: null });
    expect(room.start('blue', now)).toEqual({ ok: false, error: 'wrong-phase' });
  });

  it('makes the remaining player the host when the host leaves', () => {
    const { room, now } = TestRoom.full();
    room.setReady('red', true, now);
    room.remove('blue', now);
    expect(room.view().members[0]).toMatchObject({ playerId: 'red', slot: 0, isHost: true, ready: false });
    expect(room.view().members[1]).toBeNull();
    expect(room.add('third', 'Third', now).ok).toBe(true);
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

  it('does not let anyone stall a match by disconnecting again and again', () => {
    const test = TestRoom.playing({ reconnectGraceMs: 4000, reconnectBudgetMs: 6000, resumeMs: 100 });
    test.room.connectionLost('red', test.now);
    test.advance(3000);
    test.room.connectionRestored('red', test.now);
    test.advance(500);
    test.room.connectionLost('red', test.now);
    test.advance(2000);
    test.room.connectionRestored('red', test.now);
    test.advance(500);
    test.room.connectionLost('red', test.now);
    test.advance(900);
    expect(test.results).toHaveLength(0);
    test.advance(300);
    expect(test.results[0]).toMatchObject({ winner: 0, reason: 'forfeit' });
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
    test.room.input('red', { seq: 10_000, dir: Dir.None, alt: Dir.None, bomb: false }, test.now);
    expect(test.view.pause).toMatchObject({ waitingFor: [], resumesAt: test.now + 3000 });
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
