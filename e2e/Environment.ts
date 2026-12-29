import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { connect, createServer as createTcpServer, type AddressInfo, type Socket } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type BrowserContextOptions } from 'playwright-core';
import { build } from 'vite';
import { FakeDatabase } from '../server/test/FakeDatabase';
import { Player } from './Player';
import { TAG_HEIGHT, installProbes } from './probes';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const OUTPUT = join(ROOT, 'e2e', 'output');
/** The page as it is after the first deployment, before the game server exists. */
export const ALONE = '/alone/';
/** The folder a GitHub Pages project is served from. Vercel uses the root of a domain. */
export const FOLDER = '/bomberwaks/';
const SITES: [address: string, directory: string][] = [
  [ALONE, join(OUTPUT, 'site-alone')],
  [FOLDER, join(OUTPUT, 'site')],
  ['/', join(OUTPUT, 'site')],
];
/** Only exists inside the test browsers, which are told where to find it. */
const GAME_SERVER = 'game-server.test';
/** The menu of the tested page leads here, whichever addresses client/src/links.ts has. */
export const LINKS = { x: 'https://x.example/bomberwaks', telegram: 'https://telegram.example/bomberwaks' };
const VERCEL = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
/** How long a match waits for a missing player in these tests. The real default is 20. */
export const GRACE_SECONDS = 6;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

const listen = (server: { listen(port: number, host: string, done: () => void): unknown; address(): unknown }): Promise<number> =>
  new Promise((done) => server.listen(0, '127.0.0.1', () => done((server.address() as AddressInfo).port)));

/** One browser's own line to the game server. It can be interrupted without the server's help. */
export class Cable {
  private readonly pairs = new Set<[Socket, Socket]>();
  private state: 'up' | 'silent' | 'cut' = 'up';
  /** How long data travels in each direction, and how much that varies, in milliseconds. */
  delay = { ms: 0, jitter: 0 };
  private readonly server = createTcpServer((near) => {
    if (this.state === 'cut') return void near.destroy();
    const far = connect(this.target, '127.0.0.1');
    const pair: [Socket, Socket] = [near, far];
    this.pairs.add(pair);
    for (const [from, to] of [pair, [far, near]] as const) {
      let arrives = 0;
      // Nothing overtakes anything on the way, just like in a real connection.
      const onTheWay: Buffer[] = [];
      const deliver = (): void => {
        const next = onTheWay.shift();
        if (next && to.writable) to.write(next);
      };
      from.on('data', (data) => {
        const isEmpty = onTheWay.length === 0;
        onTheWay.push(data as Buffer);
        arrives = Math.max(arrives, performance.now() + this.delay.ms + (Math.random() * 2 - 1) * this.delay.jitter);
        if (this.delay.ms === 0 && isEmpty) deliver();
        else setTimeout(deliver, arrives - performance.now());
      });
      from.on('error', () => undefined);
      from.on('close', () => {
        to.destroy();
        this.pairs.delete(pair);
      });
    }
    if (this.state === 'silent') this.hold();
  });

  constructor(private target: number) {}

  open(): Promise<number> {
    return listen(this.server);
  }

  /** Nothing gets through any more, and nobody is told. This is what a lost signal looks like. */
  silence(): void {
    this.state = 'silent';
    this.hold();
  }

  /** Every connection breaks, and new ones are refused. */
  cut(): void {
    this.state = 'cut';
    for (const pair of this.pairs) pair.forEach((socket) => socket.destroy());
  }

  restore(): void {
    this.state = 'up';
    for (const pair of this.pairs) pair.forEach((socket) => socket.resume());
  }

  /** Leads to another server from now on, as if the one before had been started anew. */
  moveTo(port: number): void {
    this.target = port;
    for (const pair of this.pairs) pair.forEach((socket) => socket.destroy());
  }

  close(): void {
    this.cut();
    this.server.close();
  }

  private hold(): void {
    for (const pair of this.pairs) pair.forEach((socket) => socket.pause());
  }
}

/** Where the game under test lives: built and hosted here, or already online. */
export class Environment {
  pageUrl = '';
  private host: Server | null = null;
  private readonly games: ChildProcess[] = [];
  private gamePort = 0;
  private readonly browsers: Browser[] = [];
  private readonly cables: Cable[] = [];
  readonly serverLog: string[] = [];
  /** Where the leaderboard is when no game server is running. */
  readonly database = new FakeDatabase();

  /** Set when the tests run against a deployed copy of the game. */
  readonly remote = process.env.E2E_URL?.trim() || null;

  /** Only for a game server that runs here. */
  get serverUrl(): string {
    return `http://127.0.0.1:${this.gamePort}`;
  }

  async start(): Promise<void> {
    mkdirSync(OUTPUT, { recursive: true });
    for (const file of readdirSync(OUTPUT)) if (file.endsWith('.png')) rmSync(join(OUTPUT, file));
    if (this.remote) {
      this.pageUrl = this.remote;
      return;
    }
    execSync('npm run build:server', { cwd: ROOT, stdio: 'pipe' });
    for (const [address, outDir] of SITES.slice(0, 2)) {
      process.env.VITE_SERVER_URL = address === ALONE ? '' : `http://${GAME_SERVER}`;
      const links = `export const LINKS = ${JSON.stringify(address === ALONE ? { x: '', telegram: '' } : LINKS)}`;
      const plugins = [{ name: 'test-links', load: (id: string) => (id.endsWith('/client/src/links.ts') ? links : null) }];
      await build({ root: join(ROOT, 'client'), logLevel: 'error', plugins, build: { outDir, emptyOutDir: true } });
    }

    // Like Vercel: only files, with the headers from vercel.json, and never the game server.
    this.host = createServer((request, response) => {
      const path = decodeURIComponent(new URL(request.url!, 'http://localhost').pathname);
      const [address, directory] = SITES.find(([start]) => path.startsWith(start))!;
      const file = normalize(path.slice(address.length) || 'index.html');
      try {
        if (file.startsWith('..')) throw new Error('outside');
        const body = readFileSync(join(directory, file));
        for (const rule of VERCEL.headers) if (new RegExp(`^${rule.source}$`).test(path)) rule.headers.forEach(({ key, value }) => response.setHeader(key, value));
        response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
      } catch {
        response.writeHead(404).end('Not found');
      }
    });
    const pagePort = await listen(this.host);
    this.pageUrl = `http://localhost:${pagePort}/`;

    await this.database.open();
    this.gamePort = await this.startServer();
  }

  /** Starts a game server, and returns its port. All of them share one database. */
  async startServer(settings: Record<string, string> = {}): Promise<number> {
    const probe = createServer();
    const port = await listen(probe);
    await new Promise((done) => probe.close(done));
    const game = spawn(process.execPath, ['--enable-source-maps', 'server/dist/index.js'], {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        CLIENT_ORIGIN: this.pageUrl,
        RECONNECT_GRACE_SECONDS: String(GRACE_SECONDS),
        UPSTASH_REDIS_REST_URL: this.database.url,
        UPSTASH_REDIS_REST_TOKEN: this.database.token,
        ...settings,
      },
    });
    this.games.push(game);
    for (const stream of [game.stdout!, game.stderr!]) stream.on('data', (data) => this.serverLog.push(String(data).trimEnd()));
    for (let i = 0; i < 100; i++) {
      const response = await fetch(`http://127.0.0.1:${port}/health`).catch(() => null);
      if (response?.ok) return port;
      await new Promise((done) => setTimeout(done, 100));
    }
    throw new Error(`The game server did not start:\n${this.serverLog.join('\n')}`);
  }

  /** Opens the game in a browser process of its own, so no two players share anything. */
  async player(label: string, { view = 'above', ...options }: BrowserContextOptions & { view?: 'eyes' | 'above' | 'default' } = {}): Promise<Player> {
    const args = ['--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required'];
    if (process.platform === 'win32') args.push('--use-angle=d3d11');
    let cable: Cable | null = null;
    if (!this.remote) {
      cable = new Cable(this.gamePort);
      this.cables.push(cable);
      args.push(`--host-resolver-rules=MAP ${GAME_SERVER} 127.0.0.1:${await cable.open()}`);
    }
    const browser = await chromium.launch({ channel: process.env.E2E_BROWSER ?? 'chrome', headless: !process.env.HEADED, args });
    this.browsers.push(browser);
    const context = await browser.newContext({ viewport: { width: 1100, height: 620 }, ...options });
    // The tool that runs these files adds calls to a helper which pages do not have.
    await context.addInitScript('globalThis.__name = (value) => value');
    await context.addInitScript(installProbes, TAG_HEIGHT);
    // From above, the keys are directions on the map, which is what most scenarios need.
    if (view !== 'default') {
      await context.addInitScript((view) => {
        if (location.protocol.startsWith('http') && !localStorage.getItem('bomberwaks.settings')) localStorage.setItem('bomberwaks.settings', JSON.stringify({ view }));
      }, view);
    }
    const player = new Player(label, await context.newPage(), cable);
    await player.page.goto(this.pageUrl);
    await player.sees('.menu__status[data-state="online"]', 'the connected menu', this.remote ? 90_000 : 10_000);
    return player;
  }

  async stop(): Promise<void> {
    await Promise.all(this.browsers.map((browser) => browser.close().catch(() => undefined)));
    this.cables.forEach((cable) => cable.close());
    this.host?.close();
    for (const game of this.games) game.kill();
    this.database.close();
  }
}
