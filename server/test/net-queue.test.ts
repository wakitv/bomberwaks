import { describe, expect, it } from 'vitest';
import { FAST, TestClient, sleep, startServer, until } from './network';

const SOON = { botOfferMs: 300, botFillMs: 700 };

describe('quick match', () => {
  it('pairs two waiting players, and only those still waiting', async () => {
    const { url, server } = await startServer();
    const [gone, left, one, two] = await Promise.all(['Gone', 'Left', 'One', 'Two'].map((name) => TestClient.connect(url, { name })));
    await gone!.find();
    gone!.socket.disconnect();
    await until('the queue to empty', () => server.stats.waiting === 0);
    await left!.find();
    await left!.ask('queue:leave');
    await one!.find();
    await one!.find();
    await sleep(50);
    expect(one!.room).toBeNull();
    await two!.find();
    await until('a room', () => one!.room?.members[1] && two!.room?.members[1]);
    expect(one!.room).toMatchObject({ kind: 'quick', mode: 'duel', phase: 'lobby' });
    expect(one!.room!.members.map((member) => member!.name)).toEqual(['One', 'Two']);
    expect([gone!.room, left!.room]).toEqual([null, null]);
  });

  it('brings four together for a squad, and never mixes the modes', async () => {
    const { url } = await startServer();
    const players = await Promise.all(['One', 'Two', 'Three', 'Four'].map((name) => TestClient.connect(url, { name })));
    const loner = await TestClient.connect(url);
    await loner.find('duel');
    for (const player of players.slice(0, 3)) expect(await player.find('squad')).toMatchObject({ ok: true, data: { mode: 'squad', needed: 4 } });
    await until('the news', () => players[0]!.search!.waiting === 3);
    expect(players[0]!.room).toBeNull();
    await players[3]!.find('squad');
    await until('a room', () => players.every(({ room }) => room?.members.every(Boolean)));
    expect(players[0]!.room).toMatchObject({ kind: 'quick', mode: 'squad', phase: 'lobby' });
    expect(players[0]!.room!.members.every((member) => !member!.isBot)).toBe(true);
    expect(loner.room).toBeNull();
  });

  it('leaves the queue when the player opens a room instead', async () => {
    const { url, server } = await startServer();
    const client = await TestClient.connect(url);
    await client.find();
    expect(server.stats.waiting).toBe(1);
    await client.ask('room:create', { mode: 'duel' });
    expect(server.stats.waiting).toBe(0);
    expect(await client.find()).toEqual({ ok: false, error: 'already-in-room' });
  });

  it('refuses modes that do not exist', async () => {
    const { url } = await startServer();
    const client = await TestClient.connect(url);
    for (const payload of [null, 5, {}, { mode: 'solo' }, { mode: ['duel'] }, { mode: '__proto__' }]) {
      for (const event of ['queue:join', 'queue:accept', 'room:create', 'ranking:get']) expect(await client.ask(event, payload)).toEqual({ ok: false, error: 'bad-request' });
      await sleep(450);
    }
  });
});

describe('an invitation to a quick match', () => {
  it('reaches whoever is online and free, and the match begins as soon as one of them accepts', async () => {
    const { url } = await startServer();
    const [ana, ben, cy, dee, eve] = (await Promise.all(['Ana', 'Ben', 'Cy', 'Dee', 'Eve'].map((name) => TestClient.connect(url, { name })))) as [TestClient, TestClient, TestClient, TestClient, TestClient];
    // Dee waits for a friend, and is not disturbed.
    await dee.ask('room:create', { mode: 'duel' });
    expect(await ben.ask('queue:accept', { mode: 'duel' })).toEqual({ ok: false, error: 'invite-over' });
    await ana.find();
    await until('the invitations', () => ben.invite && cy.invite && eve.invite);
    expect(ben.invite).toEqual({ mode: 'duel', name: 'Ana', endsAt: expect.any(Number) });
    expect(ben.invite!.endsAt - Date.now()).toBeGreaterThan(9000);
    expect([ana.invite, dee.invite]).toEqual([null, null]);
    await until('the number of them', () => ana.search!.asked === 3);
    await eve.ask('queue:decline');
    await until('one less', () => ana.search!.asked === 2);
    expect(await ben.ask('queue:accept', { mode: 'squad' })).toEqual({ ok: false, error: 'invite-over' });

    // Two at the same moment, but there is only one place.
    const answers = await Promise.all([ben.ask('queue:accept', { mode: 'duel' }), cy.ask('queue:accept', { mode: 'duel' })]);
    expect(answers.map(({ ok }) => ok).sort()).toEqual([false, true]);
    const [faster, slower] = answers[0]!.ok ? [ben, cy] : [cy, ben];
    // Nobody has to say that they are ready.
    await until('play to begin', () => ana.snapshots.length > 0 && faster.snapshots.length > 0);
    expect(ana.match!.players.map(({ isBot }) => isBot)).toEqual([false, false]);
    expect(slower.room).toBeNull();
    expect(await ana.ask('queue:accept', { mode: 'duel' })).toEqual({ ok: false, error: 'already-in-room' });
  });

  it('goes away when the time is up or the search ends', async () => {
    const { url } = await startServer({ inviteMs: 300 });
    const [ana, ben] = (await Promise.all(['Ana', 'Ben'].map((name) => TestClient.connect(url, { name })))) as [TestClient, TestClient];
    await ana.find();
    await until('the invitation', () => ben.invite);
    await until('the end of it', () => !ben.invite);
    expect(await ben.ask('queue:accept', { mode: 'duel' })).toEqual({ ok: false, error: 'invite-over' });
    const cy = await TestClient.connect(url, { name: 'Cy' });
    await until('the invitation', () => cy.invite);
    await ana.ask('queue:leave');
    await until('the end of it', () => !cy.invite);
    expect(ben.invite).toBeNull();
  });

  it('gets someone out of a lobby with nobody but bots', async () => {
    const { url } = await startServer({ ...SOON, botAloneMs: 50 }, { ...FAST, startingLives: 1 });
    const ben = await TestClient.connect(url, { name: 'Ben' });
    await ben.find();
    await until('play to begin', () => ben.snapshots.length > 0);
    ben.bomb = true;
    await until('the result', () => ben.result, 8000);
    await ben.ask('room:return');
    await until('the lobby', () => ben.room!.phase === 'lobby');
    const { code } = ben.room!;
    const ana = await TestClient.connect(url, { name: 'Ana' });
    await ana.find();
    await until('the invitation', () => ben.invite);
    expect(await ben.ask('queue:accept', { mode: 'duel' })).toMatchObject({ ok: true });
    await until('play to begin', () => ana.snapshots.length > 0);
    expect(ben.room!.code).toBe(ana.room!.code);
    expect(ben.room!.code).not.toBe(code);
    expect(ana.match!.players.map(({ name }) => name)).toEqual(['Ana', 'Ben']);
  });

  it('to a squad fills one place, and bots still take the others', async () => {
    const { url } = await startServer({ botOfferMs: 400, botFillMs: 1200 });
    const [ana, ben] = (await Promise.all(['Ana', 'Ben'].map((name) => TestClient.connect(url, { name })))) as [TestClient, TestClient];
    await ana.find('squad');
    await until('the invitation', () => ben.invite);
    expect(ben.invite!.mode).toBe('squad');
    expect(await ben.ask('queue:accept', { mode: 'squad' })).toMatchObject({ ok: true, data: { waiting: 2, needed: 4 } });
    await until('play to begin', () => ana.snapshots.length > 0 && ben.snapshots.length > 0);
    expect(ana.match!.players.map(({ isBot }) => isBot)).toEqual([false, false, true, true]);
  });
});

describe('bots in a quick match', () => {
  it('come at once when the player wants one, but not before they are offered', async () => {
    const { url } = await startServer({ ...SOON, botFillMs: 60_000 });
    const client = await TestClient.connect(url, { name: 'Ana', account: 'the-secret-of-ana-1234567' });
    expect(await client.ask('queue:bots')).toEqual({ ok: false, error: 'wrong-phase' });
    // Someone who could still join.
    await TestClient.connect(url);
    await client.find();
    const { offerAt, fillAt } = client.search!;
    expect(fillAt - offerAt).toBe(59_700);
    expect(await client.ask('queue:bots')).toEqual({ ok: false, error: 'wrong-phase' });
    await sleep(400);
    expect(client.room).toBeNull();
    expect(await client.ask('queue:bots')).toEqual({ ok: true, data: null });
    // Nobody has to say that they are ready.
    await until('play to begin', () => client.snapshots.length > 30);
    const [me, bot] = client.match!.players;
    expect(me).toMatchObject({ name: 'Ana', isBot: false });
    expect(bot).toMatchObject({ isBot: true });
    expect(bot.name).not.toMatch(/bot/i);
    expect(client.room!.members[1]).toMatchObject({ isBot: true, online: true });
  });

  it('come by themselves after a while, and count on the leaderboard like everyone else', async () => {
    const { url } = await startServer(SOON, { ...FAST, startingLives: 1 });
    const client = await TestClient.connect(url, { name: 'Ana', account: 'the-secret-of-ana-1234567' });
    await client.find();
    await until('play to begin', () => client.snapshots.length > 0);
    client.bomb = true;
    await until('the result', () => client.result, 8000);
    const { players } = client.result!;
    const { top, me, total } = await client.ranking();
    expect(total).toBe(2);
    expect(me).toMatchObject({ name: 'Ana', isBot: false, matches: 1 });
    expect(top).toContainEqual(expect.objectContaining({ name: players[1].name, isBot: true, matches: 1 }));
    // A bot always wants to play again.
    const { matchId } = client.match!;
    await client.ask('match:rematch', { want: true });
    await until('the next match', () => client.match!.matchId !== matchId && client.snapshots.length > 0);
  });

  it('come even sooner when nobody else has the game open', async () => {
    const { url } = await startServer({ botAloneMs: 400, botOfferMs: 5000, botFillMs: 60_000 });
    const client = await TestClient.connect(url);
    await client.find();
    expect(client.search!.fillAt - client.search!.since).toBe(400);
    const other = await TestClient.connect(url);
    await until('the news', () => client.search!.fillAt - client.search!.since === 60_000);
    await sleep(500);
    expect(client.room).toBeNull();
    other.socket.disconnect();
    await until('a bot', () => client.room?.members[1]?.isBot);
  });

  it('take only the places in a squad for which there is nobody', async () => {
    const { url } = await startServer(SOON);
    const [one, two] = await Promise.all(['One', 'Two'].map((name) => TestClient.connect(url, { name })));
    await one!.find('squad');
    await two!.find('squad');
    await until('a room', () => two!.room?.members.every(Boolean));
    const members = two!.room!.members.map((member) => member!);
    expect(members.map(({ isBot }) => isBot)).toEqual([false, false, true, true]);
    expect(new Set(members.map(({ name }) => name)).size).toBe(4);
    // With another person at the table, both say when they are ready.
    expect(two!.room!.phase).toBe('lobby');
    await one!.ask('room:ready', { ready: true });
    expect(one!.room!.phase).toBe('lobby');
    await two!.ask('room:ready', { ready: true });
    await until('play to begin', () => one!.snapshots.length > 0 && two!.snapshots.length > 0);
  });
});
