import { describe, expect, it } from 'vitest';
import { Dir } from '@bomberwaks/shared';
import { FAST, TestClient, openRoom, sleep, startMatch, startServer, until } from './network';

describe('disconnecting and reconnecting', () => {
  it('pauses for a lost player and lets them continue with their token', async () => {
    const { url } = await startServer({}, { ...FAST, fuseMs: 3000 });
    const [host, guest] = await openRoom(url);
    await startMatch(host, guest);
    guest.bomb = true;
    await until('a bomb', () => host.of('bomb-placed').length === 1);
    const { token, playerId } = guest.session!;
    guest.socket.disconnect();
    await until('the pause', () => host.room!.phase === 'paused');
    expect(host.room!.pause!.waitingFor).toEqual([1]);
    const pausedAt = host.snapshots.at(-1)!.tick;
    await sleep(300);
    expect(host.snapshots.at(-1)!.tick).toBe(pausedAt);

    const back = await TestClient.connect(url, { token });
    expect(back.session).toMatchObject({ playerId, token: null });
    expect(back.room!.members[1]).toMatchObject({ name: 'Ben', character: 'panda' });
    expect(back.match!.tick).toBe(pausedAt);
    expect(back.match!.bombs).toEqual([host.of('bomb-placed')[0]!.bomb]);
    await until('play to go on', () => host.room!.phase === 'playing' && back.snapshots.length > 0);
    back.dir = Dir.Down;
    await sleep(300);
    expect(back.snapshots.at(-1)!.motion[1][1]).toBeGreaterThan(back.match!.motion[1][1]);
  });

  it('does not hand a place to someone who only knows the code or the player ID', async () => {
    const { url } = await startServer();
    const [host, guest, code] = await openRoom(url);
    await startMatch(host, guest);
    const secret = guest.session!.token!;
    expect([...host.received, ...guest.received.slice(1)].join()).not.toContain(secret);
    guest.socket.disconnect();
    await until('the pause', () => host.room!.phase === 'paused');
    const thief = await TestClient.connect(url, { token: guest.session!.playerId, name: 'Ben' });
    expect(thief.session!.room).toBeNull();
    expect(await thief.ask('room:join', { code })).toEqual({ ok: false, error: 'room-full' });
    expect(host.room!.phase).toBe('paused');
  });

  it('ends the match when a player does not come back', async () => {
    const { url } = await startServer({ reconnectGraceMs: 400 });
    const [host, guest] = await openRoom(url);
    await startMatch(host, guest);
    const { token } = host.session!;
    host.socket.disconnect();
    await until('the result', () => guest.result);
    expect(guest.result).toMatchObject({ winner: 1, reason: 'forfeit' });
    await until('the lobby', () => guest.room!.phase === 'lobby');
    expect(guest.room!.members[0]).toMatchObject({ name: 'Ben', isHost: true });
    const late = await TestClient.connect(url, { token });
    expect(late.session!.room).toBeNull();
  });

  it('takes over what a player changed while there was no connection', async () => {
    const { url } = await startServer();
    const [host, guest] = await openRoom(url);
    guest.socket.disconnect();
    await until('the lost connection', () => !host.room!.members[1]!.online);
    const { token } = guest.session!;
    const back = await TestClient.connect(url, { token, name: 'Benny', character: 'gorilla' });
    expect(back.room!.members[1]).toMatchObject({ name: 'Benny', character: 'gorilla', online: true });
    await until('the change', () => host.room!.members[1]!.online);
    expect(host.room!.members[1]).toMatchObject({ name: 'Benny', character: 'gorilla' });
  });

  it('moves a session to the newest connection', async () => {
    const { url } = await startServer();
    const [host, guest] = await openRoom(url);
    const second = await TestClient.connect(url, { token: guest.session!.token });
    await until('the old one to go', () => guest.replaced && !guest.socket.connected);
    expect(second.room!.members[1]).toMatchObject({ name: 'Ben', online: true });
    expect(host.room!.members[1]).toMatchObject({ online: true });
  });

  it('tells everyone when the server shuts down', async () => {
    const { url, server } = await startServer();
    const [host, guest] = await openRoom(url);
    const closing = server.close();
    await until('the notice', () => host.closed && guest.closed);
    expect(host.closed).toBe('server-shutdown');
    await closing;
  });
});
