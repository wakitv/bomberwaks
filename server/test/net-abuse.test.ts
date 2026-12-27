import { describe, expect, it } from 'vitest';
import { Dir, PROTOCOL_VERSION, POSITION_SCALE, TICK_RATE } from '@bomberwaks/shared';
import { FAST, TestClient, openRoom, sleep, startMatch, startServer, until } from './network';

describe('cheating and abuse', () => {
  it('ignores made-up events and positions', async () => {
    const { url } = await startServer();
    const [host, guest] = await openRoom(url);
    await startMatch(host, guest);
    for (const event of ['match:end', 'match:snapshot', 'match:start', 'player-hurt', 'room:state', '__proto__']) {
      host.socket.emit(event, { winner: 0, slot: 1, x: 5, y: 5 });
    }
    for (const junk of [null, 'up', { x: 5, y: 5 }, [1, 1, 1, 1, 1], [9e99, 1, 0, 0], [1, 'x', 0, 0]]) host.socket.emit('match:input', junk);
    await sleep(300);
    expect(guest.result).toBeNull();
    expect(guest.snapshots.at(-1)!.motion.map((motion) => motion.slice(0, 2))).toEqual(host.match!.motion.map((motion) => motion.slice(0, 2)));
  });

  it('does not let extra input make a player faster', async () => {
    const { url } = await startServer({}, { ...FAST, fuseMs: 5000 });
    const [host, guest] = await openRoom(url);
    await startMatch(host, guest);
    // Walks back and forth while sending every input three times over.
    host.dir = Dir.Up;
    const flood = setInterval(() => {
      host.sendInput();
      host.sendInput();
    }, 1000 / 30);
    const swap = setInterval(() => (host.dir = host.dir === Dir.Up ? Dir.Down : Dir.Up), 250);
    guest.snapshots.length = 0;
    await sleep(2000);
    clearInterval(flood);
    clearInterval(swap);
    const path = guest.snapshots.map((snapshot) => snapshot.motion[0]);
    const tiles = path.slice(1).reduce((sum, [x, y], index) => sum + Math.abs(x - path[index]![0]) + Math.abs(y - path[index]![1]), 0) / POSITION_SCALE;
    const ticks = guest.snapshots.at(-1)!.tick - guest.snapshots[0]!.tick;
    // The ten extra ticks are what anyone may catch up on after a hiccup.
    const fastest = ((ticks + 10) * host.match!.rules.baseSpeed) / TICK_RATE;
    expect(tiles).toBeGreaterThan(3);
    expect(tiles).toBeLessThanOrEqual(fastest * 1.01);
  });

  it('limits how fast room codes can be guessed', async () => {
    const { url } = await startServer();
    const guesser = await TestClient.connect(url);
    const replies = [];
    for (let i = 0; i < 30; i++) replies.push(await guesser.ask('room:join', { code: 'ABCDEF' }));
    expect(replies.at(-1)).toEqual({ ok: false, error: 'rate-limited' });
  });

  it('refuses other websites, on every transport', async () => {
    const { url } = await startServer({ origins: ['https://someone.github.io'] });
    for (const transport of ['websocket', 'polling'] as const) {
      const stranger = new TestClient(url, { origin: 'https://evil.example', transports: [transport] });
      await until('a refusal', () => stranger.refused);
      expect(stranger.session).toBeNull();
      const friend = await TestClient.connect(url, { origin: 'https://someone.github.io', transports: [transport] });
      expect(friend.session).not.toBeNull();
    }
  });

  it('refuses outdated clients and too many connections', async () => {
    const { url } = await startServer({ maxConnectionsPerIp: 2 });
    const old = new TestClient(url, { protocol: PROTOCOL_VERSION - 1 });
    await until('a refusal', () => old.refused);
    expect(old.refused).toBe('protocol-mismatch');
    await TestClient.connect(url);
    await TestClient.connect(url);
    const extra = new TestClient(url);
    await until('a refusal', () => extra.refused);
    expect(extra.refused).toBe('too-many-connections');
  });

  it('counts connections per visitor behind a proxy, whatever address they claim', async () => {
    const { url } = await startServer({ trustProxy: true, maxConnectionsPerIp: 1 });
    const from = (visitor: string, claimed: string) => ({ headers: { 'cf-connecting-ip': visitor, 'x-forwarded-for': `${claimed}, ${visitor}` } });
    await TestClient.connect(url, from('203.0.113.1', '198.51.100.1'));
    const again = new TestClient(url, from('203.0.113.1', '198.51.100.2'));
    await until('a refusal', () => again.refused);
    expect(again.refused).toBe('too-many-connections');
    const other = await TestClient.connect(url, from('203.0.113.2', '198.51.100.1'));
    expect(other.session).not.toBeNull();
  });

  it('drops a connection that sends an oversized message', async () => {
    const { url } = await startServer();
    const client = await TestClient.connect(url);
    client.socket.emit('profile:update', { name: 'x'.repeat(50_000), character: 'cat' });
    await until('the connection to close', () => !client.socket.connected);
  });
});
