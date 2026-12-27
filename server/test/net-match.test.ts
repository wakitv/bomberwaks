import { describe, expect, it } from 'vitest';
import { Dir, type RoomView } from '@bomberwaks/shared';
import { FAST, TestClient, openRoom, openSquad, sleep, startMatch, startServer, until } from './network';

describe('rooms over the network', () => {
  it('creates a room, and lets a second player in with the code', async () => {
    const { url } = await startServer();
    const [host, guest, code] = await openRoom(url);
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    await until('the same view', () => JSON.stringify(host.room) === JSON.stringify(guest.room));
    expect(host.room!.members.map((member) => [member?.name, member?.character])).toEqual([['Ana', 'tiger'], ['Ben', 'panda']]);
    expect([host.slot, guest.slot]).toEqual([0, 1]);
  });

  it('accepts a code typed in lower case with a dash', async () => {
    const { url } = await startServer();
    const host = await TestClient.connect(url);
    const guest = await TestClient.connect(url);
    const created = await host.ask<RoomView>('room:create', { mode: 'duel' });
    if (!created.ok) throw new Error(created.error);
    const { code } = created.data;
    expect((await guest.ask('room:join', { code: ` ${code.slice(0, 3).toLowerCase()}-${code.slice(3).toLowerCase()}` })).ok).toBe(true);
  });

  it('turns away a third player, unknown codes and nonsense', async () => {
    const { url } = await startServer();
    const [, , code] = await openRoom(url);
    const third = await TestClient.connect(url);
    expect(await third.ask('room:join', { code })).toEqual({ ok: false, error: 'room-full' });
    expect(await third.ask('room:join', { code: code === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA' })).toEqual({ ok: false, error: 'room-not-found' });
    for (const payload of [null, 5, 'x', {}, { code: null }, { code: ['A'] }, { code: '<script>' }]) {
      expect(await third.ask('room:join', payload)).toEqual({ ok: false, error: 'room-not-found' });
    }
    expect(await third.ask('room:ready', { ready: true })).toEqual({ ok: false, error: 'not-in-room' });
  });

  it('shows a new name or character to the opponent, and refuses nonsense', async () => {
    const { url } = await startServer();
    const [host, guest] = await openRoom(url);
    expect(await guest.ask('profile:update', { name: ' Benny ', character: 'dragon' })).toEqual({ ok: true, data: null });
    await until('the change', () => host.room!.members[1]!.character === 'dragon');
    expect(host.room!.members[1]).toMatchObject({ name: 'Benny', character: 'dragon' });
    for (const payload of [null, 5, {}, { name: 'Ben' }, { character: 'dog' }, { name: '  ', character: 'dog' }, { name: 'Ben', character: 'wolf' }]) {
      expect(await guest.ask('profile:update', payload)).toEqual({ ok: false, error: 'bad-request' });
    }
    await startMatch(host, guest);
    expect(host.match!.players.map(({ name, character }) => [name, character])).toEqual([['Ana', 'tiger'], ['Benny', 'dragon']]);
    expect(guest.match!.players).toEqual(host.match!.players);
  });

  it('keeps rooms apart', async () => {
    const { url } = await startServer();
    const [a, b] = await openRoom(url);
    const [c, d] = await openRoom(url);
    c.received.length = d.received.length = 0;
    await startMatch(a, b);
    await sleep(200);
    expect([...c.received, ...d.received]).toEqual([]);
  });
});

describe('matches over the network', () => {
  it('shows both players the same match and moves each one separately', async () => {
    const { url } = await startServer();
    const [host, guest] = await openRoom(url);
    await startMatch(host, guest);
    expect(guest.match).toEqual(host.match);
    const [[x0, y0], [x1, y1]] = host.match!.motion;

    host.dir = Dir.Up;
    guest.dir = Dir.Down;
    await sleep(500);
    host.dir = guest.dir = Dir.None;
    await sleep(200);
    const tick = Math.min(host.snapshots.at(-1)!.tick, guest.snapshots.at(-1)!.tick);
    const seen = [host, guest].map((client) => client.snapshots.find((snapshot) => snapshot.tick === tick)!);
    expect(seen[0]!.motion).toEqual(seen[1]!.motion);
    const [blue, red] = seen[0]!.motion;
    expect(blue[0]).toBe(x0);
    expect(blue[1]).toBeLessThan(y0 - 512);
    expect(red[0]).toBe(x1);
    expect(red[1]).toBeGreaterThan(y1 + 512);
  });

  it('synchronizes bombs and explosions, and declares the survivor the winner', async () => {
    const { url } = await startServer();
    const [host, guest] = await openRoom(url);
    await startMatch(host, guest);
    for (let lives = 3; lives > 0; lives--) {
      guest.bomb = true;
      await until('a hit', () => host.of('player-hurt').length + host.of('player-eliminated').length > 3 - lives);
      await sleep(400);
    }
    await until('the result', () => host.result && guest.result);
    expect(host.result).toEqual(guest.result);
    expect(host.result).toMatchObject({ winner: 0, reason: 'elimination' });
    expect(host.events).toEqual(guest.events);
    expect(host.of('bomb-placed').map(({ bomb }) => bomb.owner)).toEqual([1, 1, 1]);
    expect(host.of('explosion').flatMap(({ blasts }) => blasts.map((blast) => blast.id))).toEqual(host.of('bomb-placed').map(({ bomb }) => bomb.id));
  });

  it('calls a simultaneous elimination a draw', async () => {
    const { url } = await startServer({}, { ...FAST, startingLives: 1 });
    const [host, guest] = await openRoom(url);
    await startMatch(host, guest);
    host.bomb = guest.bomb = true;
    await until('the result', () => host.result && guest.result);
    expect(host.result).toMatchObject({ winner: null, reason: 'elimination' });
    expect(host.room!.series).toEqual({ wins: [0, 0], draws: 1 });
  });

  it('gives the win to the player who stays, and tells the one who left nothing more', async () => {
    const { url } = await startServer();
    const [host, guest] = await openRoom(url);
    await startMatch(host, guest);
    await guest.ask('room:leave');
    guest.received.length = 0;
    await until('the result', () => host.result);
    expect(host.result).toMatchObject({ winner: 0, reason: 'forfeit' });
    await sleep(150);
    expect(guest.result).toBeNull();
    expect(guest.received).toEqual([]);
  });

  it('plays a rematch once both want one', async () => {
    const { url } = await startServer({}, { ...FAST, startingLives: 1 });
    const [host, guest] = await openRoom(url);
    await startMatch(host, guest);
    host.bomb = true;
    await until('the result', () => host.result && guest.result);
    const first = host.match!.matchId;
    await host.ask('match:rematch', { want: true });
    await until('the vote', () => guest.room!.members[0]!.wantsRematch);
    await guest.ask('match:rematch', { want: true });
    await until('the next match', () => host.match!.matchId !== first && host.snapshots.length > 0);
    expect(host.match).toEqual(guest.match);
    expect(host.room!.series.wins).toEqual([0, 1]);
  });

  it('closes the room when a rematch is not accepted in time, or the opponent leaves instead', async () => {
    const { url } = await startServer({ rematchMs: 400 }, { ...FAST, startingLives: 1 });
    for (const leaves of [false, true]) {
      const [host, guest] = await openRoom(url);
      await startMatch(host, guest);
      host.bomb = true;
      await until('the result', () => host.result && guest.result);
      await sleep(600);
      expect(host.closed).toBeNull();
      await host.ask('match:rematch', { want: true });
      // Changing one's mind stops the clock.
      await host.ask('match:rematch', { want: false });
      expect(host.room!.rematchEndsAt).toBeNull();
      await sleep(500);
      expect(host.closed).toBeNull();
      await host.ask('match:rematch', { want: true });
      expect(host.room!.rematchEndsAt).toBeGreaterThan(Date.now());
      if (leaves) await guest.ask('room:leave');
      await until('the end of the room', () => host.closed);
      expect(host.closed).toBe('rematch-declined');
      expect(guest.closed).toBe(leaves ? null : 'rematch-declined');
      // Both are free to play somewhere else.
      expect(await host.ask('room:create', { mode: 'duel' })).toMatchObject({ ok: true });
    }
  });

  it('plays a squad to the end, although one of them leaves', async () => {
    const { url, leaderboards } = await startServer({}, { ...FAST, startingLives: 1 });
    const [ana, ben, cy, dee] = (await openSquad(url, ['ana', 'ben', 'cy', 'dee'].map((name) => `the-secret-of-${name}`))) as [TestClient, TestClient, TestClient, TestClient];
    await startMatch(ana, ben, cy, dee);
    expect(dee.match).toEqual(ana.match);
    expect(ana.match).toMatchObject({ map: { cols: 19, rows: 15 }, rules: { matchMs: 240_000 } });
    await dee.ask('room:leave');
    await until('the news', () => ana.of('player-left').length === 1);
    expect(ana.result).toBeNull();
    ben.bomb = true;
    await until('the first one to be out', () => ana.of('player-eliminated').length === 1);
    expect(ana.result).toBeNull();
    cy.bomb = true;
    await until('the result', () => ana.result && ben.result && cy.result);
    expect(ana.result).toMatchObject({ winner: 0, reason: 'elimination' });
    expect(ana.result!.players.map(({ name, place, hasLeft }) => [name, place, hasLeft])).toEqual([['Ana', 1, false], ['Ben', 3, false], ['Cy', 2, false], ['Dee', 4, true]]);
    expect(dee.result).toBeNull();
    // Leaving counts as well, and only for the leaderboard of squads.
    expect(leaderboards.view('squad', null)).toMatchObject({ mode: 'squad', total: 4, top: [{ name: 'Ana', wins: 1 }, {}, {}, {}] });
    expect(leaderboards.view('duel', null).total).toBe(0);
  });
});
