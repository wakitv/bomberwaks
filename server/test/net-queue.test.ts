import { describe, expect, it } from 'vitest';
import { TestClient, sleep, startServer, until } from './network';

describe('quick match', () => {
  it('pairs two waiting players, and only those still waiting', async () => {
    const { url, server } = await startServer();
    const [gone, left, one, two] = await Promise.all(['Gone', 'Left', 'One', 'Two'].map((name) => TestClient.connect(url, { name })));
    await gone!.ask('queue:join');
    gone!.socket.disconnect();
    await until('the queue to empty', () => server.stats.waiting === 0);
    await left!.ask('queue:join');
    await left!.ask('queue:leave');
    await one!.ask('queue:join');
    await one!.ask('queue:join');
    await sleep(50);
    expect(one!.room).toBeNull();
    await two!.ask('queue:join');
    await until('a room', () => one!.room?.members[1] && two!.room?.members[1]);
    expect(one!.room).toMatchObject({ kind: 'quick', phase: 'lobby' });
    expect(one!.room!.members.map((member) => member!.name)).toEqual(['One', 'Two']);
    expect([gone!.room, left!.room]).toEqual([null, null]);
  });

  it('leaves the queue when the player opens a room instead', async () => {
    const { url, server } = await startServer();
    const client = await TestClient.connect(url);
    await client.ask('queue:join');
    await until('the queue', () => server.stats.waiting === 1);
    await client.ask('room:create');
    expect(server.stats.waiting).toBe(0);
    expect(await client.ask('queue:join')).toEqual({ ok: false, error: 'already-in-room' });
  });
});
