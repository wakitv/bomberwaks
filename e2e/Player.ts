import { join } from 'node:path';
import type { CDPSession, Page } from 'playwright-core';
import {
  Cell,
  Dir,
  POSITION_SCALE,
  TICK_RATE,
  cellAt,
  cellIndex,
  type BombState,
  type GameEvent,
  type GameMode,
  type GridPos,
  type MatchResult,
  type MatchState,
  type PlayerSlot,
  type PlayerStats,
  type RankingView,
  type RoomView,
  type SearchView,
  type Snapshot,
} from '@bomberwaks/shared';
import { OUTPUT, type Cable } from './Environment';
import type { CameraReport } from './probes';

/** The first two players use one half of the keyboard each, so that both are tried. */
const KEYS: Record<Dir, string>[] = [
  { [Dir.None]: '', [Dir.Up]: 'w', [Dir.Down]: 's', [Dir.Left]: 'a', [Dir.Right]: 'd' },
  { [Dir.None]: '', [Dir.Up]: 'ArrowUp', [Dir.Down]: 'ArrowDown', [Dir.Left]: 'ArrowLeft', [Dir.Right]: 'ArrowRight' },
];
const STEPS: [Dir, number, number][] = [
  [Dir.Up, 0, -1],
  [Dir.Down, 0, 1],
  [Dir.Left, -1, 0],
  [Dir.Right, 1, 0],
];

export const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
export const same = (a: GridPos, b: GridPos): boolean => a.col === b.col && a.row === b.row;

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/**
 * Where a normal bomb should burn, worked out from the written rules alone, so
 * it can be held against what the server says.
 */
export function expectedBlast(map: MatchState['map'], bomb: Pick<BombState, 'col' | 'row' | 'range'>) {
  const arms: number[] = [];
  const crates: number[] = [];
  const tiles: GridPos[] = [{ col: bomb.col, row: bomb.row }];
  for (const [, dx, dy] of STEPS) {
    let length = 0;
    while (length < bomb.range) {
      const tile = { col: bomb.col + dx * (length + 1), row: bomb.row + dy * (length + 1) };
      const cell = cellAt(map, tile.col, tile.row);
      if (cell === Cell.Wall) break;
      length++;
      tiles.push(tile);
      if (cell === Cell.Crate) {
        crates.push(cellIndex(tile.col, tile.row, map));
        break;
      }
      // Water puts the fire out.
      if (map.ground[cellIndex(tile.col, tile.row, map)] === 2) break;
    }
    arms.push(length);
  }
  return { arms, crates, tiles };
}

/**
 * One person at one browser. It acts through real key presses, clicks and
 * touches, and knows the state of the game from the messages the page receives.
 */
export class Player {
  playerId = '';
  room: RoomView | null = null;
  /** The latest news about a search for opponents. */
  search: SearchView | null = null;
  /** Kept up to date with every snapshot. */
  match: MatchState | null = null;
  result: MatchResult | null = null;
  events: GameEvent[] = [];
  snapshots = 0;
  /** How often the server has sent the leaderboard of each mode. */
  private readonly boards: Record<GameMode, number> = { duel: 0, squad: 0 };
  /** Errors the page reported. */
  readonly problems: string[] = [];
  private held: Dir = Dir.None;
  private cdp: CDPSession | null = null;
  private thumbAt: { x: number; y: number } | null = null;

  constructor(
    readonly label: string,
    readonly page: Page,
    /** Null when the game under test is online, where the line cannot be cut. */
    readonly cable: Cable | null,
  ) {
    page.setDefaultTimeout(8000);
    page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => this.read(String(payload))));
    page.on('pageerror', (error) => this.report(error.stack ?? error.message));
    page.on('console', (message) => {
      // A broken or refused connection is reported by the browser itself, and some tests cause that on purpose.
      if (message.type() === 'error' && !/WebSocket|ERR_|CORS policy|Failed to load resource/.test(message.text())) this.report(message.text());
    });
    page.on('response', (response) => {
      if (response.status() >= 400) this.report(`${response.status()} ${response.url()}`);
    });
  }

  /** Something that goes wrong in every frame only has to be read once. */
  private report(problem: string): void {
    if (!this.problems.includes(problem) && this.problems.length < 5) this.problems.push(problem);
  }

  /* ------------------------------------------------------------------ state */

  get slot(): PlayerSlot {
    // Places in the room may change after a match.
    const everyone = this.room?.phase !== 'lobby' && this.match ? this.match.players : (this.room?.members ?? []);
    return Math.max(0, everyone.findIndex((player) => player?.playerId === this.playerId)) as PlayerSlot;
  }

  get stats(): PlayerStats {
    return this.match!.stats[this.slot];
  }

  /** The match clock in milliseconds. */
  get clock(): number {
    return (this.match!.tick * 1000) / TICK_RATE;
  }

  position(slot: PlayerSlot = this.slot): { x: number; y: number } {
    const [x, y] = this.match!.motion[slot];
    return { x: x / POSITION_SCALE, y: y / POSITION_SCALE };
  }

  /** Ticks until the ability can be used again. */
  get cooldown(): number {
    return this.match!.motion[this.slot][7];
  }

  /** Ticks for which the ability goes on. */
  get busy(): number {
    return this.match!.motion[this.slot][8];
  }

  tile(slot: PlayerSlot = this.slot): GridPos {
    const { x, y } = this.position(slot);
    return { col: Math.round(x), row: Math.round(y) };
  }

  of<T extends GameEvent['type']>(type: T): Extract<GameEvent, { type: T }>[] {
    return this.events.filter((event): event is Extract<GameEvent, { type: T }> => event.type === type);
  }

  async until(what: string, check: () => unknown, ms = 8000): Promise<void> {
    const end = Date.now() + ms;
    while (!check()) {
      if (Date.now() > end) throw new Error(`${this.label} waited ${ms / 1000} seconds for ${what}`);
      await pause(4);
    }
  }

  private read(frame: string): void {
    // Socket.IO marks events with "42" and answers to a request with "43" and a number.
    const parts = /^4([23])\d*(\[.*)$/s.exec(frame);
    if (!parts) return;
    const data = JSON.parse(parts[2]!) as unknown[];
    if (parts[1] === '3') {
      const answer = data[0] as { ok?: boolean; data?: Partial<RoomView & RankingView & SearchView> } | undefined;
      if (answer?.ok && answer.data?.members) this.room = answer.data as RoomView;
      if (answer?.ok && answer.data?.top) this.boards[answer.data.mode!]++;
      if (answer?.ok && answer.data?.offerAt) this.search = answer.data as SearchView;
      return;
    }
    const [name, payload] = data as [string, never];
    switch (name) {
      case 'session:ready': {
        const session = payload as { playerId: string; room: RoomView | null; match: MatchState | null; result: MatchResult | null };
        this.playerId = session.playerId;
        this.room = session.room;
        this.match = session.match;
        this.result = session.result;
        break;
      }
      case 'queue:state':
        this.search = payload;
        break;
      case 'room:state':
        this.room = payload;
        break;
      case 'room:closed':
        this.room = null;
        break;
      case 'match:start':
        this.match = payload;
        this.result = null;
        this.events = [];
        break;
      case 'match:snapshot':
        this.apply(payload);
        break;
      case 'match:end':
        this.result = payload;
        break;
    }
  }

  private apply({ tick, motion, stats, events = [] }: Snapshot): void {
    const { match } = this;
    if (!match) return;
    this.snapshots++;
    match.tick = tick;
    match.motion = motion;
    stats?.forEach((line, slot) => {
      if (line) match.stats[slot as PlayerSlot] = line;
    });
    this.events.push(...events);
    for (const event of events) {
      switch (event.type) {
        case 'bomb-placed':
          match.bombs.push(event.bomb);
          break;
        case 'bomb-thrown':
          match.bombs = [...match.bombs.filter(({ id }) => id !== event.bomb.id), event.bomb];
          break;
        case 'bombs-blown-out':
          match.bombs = match.bombs.filter(({ id }) => !event.ids.includes(id));
          break;
        case 'bombs-set-off':
          match.bombs = match.bombs.map((bomb) => (event.ids.includes(bomb.id) ? { ...bomb, detonatesAt: event.detonatesAt } : bomb));
          break;
        case 'crate-smashed':
          match.map.cells[event.index] = Cell.Floor;
          break;
        case 'explosion':
          match.bombs = match.bombs.filter(({ id }) => !event.blasts.some((blast) => blast.id === id));
          for (const index of event.crates) match.map.cells[index] = Cell.Floor;
          break;
        case 'power-up-spawned':
          match.powerUps.push(event.powerUp);
          break;
        case 'power-up-collected':
        case 'power-up-burned':
          match.powerUps = match.powerUps.filter(({ id }) => id !== event.id);
          break;
      }
    }
  }

  /* ------------------------------------------------------------------- page */

  async sees(selector: string, what: string, ms = 8000): Promise<void> {
    await this.page
      .locator(selector)
      .first()
      .waitFor({ state: 'visible', timeout: ms })
      .catch(() => {
        throw new Error(`${this.label} does not see ${what} (${selector})`);
      });
  }

  /** For something that is only there for a moment: looks at every frame. */
  async glimpses(selector: string, what: string, ms = 3000): Promise<void> {
    await this.page
      .waitForFunction((css) => document.querySelector(css)?.checkVisibility(), selector, { timeout: ms })
      .catch(() => {
        throw new Error(`${this.label} does not see ${what} (${selector})`);
      });
  }

  async click(text: string, inside = 'body'): Promise<void> {
    await this.page.locator(inside).getByRole('button', { name: text, exact: true }).first().click();
  }

  text(selector: string): Promise<string> {
    return this.page.locator(selector).first().innerText();
  }

  /** Waits until a part of the page shows this text. */
  async reads(selector: string, expected: string | RegExp, ms = 4000): Promise<void> {
    const end = Date.now() + ms;
    let found = '';
    do {
      found = (await this.page.locator(selector).first().textContent()) ?? '';
      if (typeof expected === 'string' ? found === expected : expected.test(found)) return;
      await pause(20);
    } while (Date.now() < end);
    throw new Error(`${this.label} reads "${found}" in ${selector} instead of ${expected}`);
  }

  shot(name: string): Promise<unknown> {
    return this.page.screenshot({ path: join(OUTPUT, `${name}-${this.label.toLowerCase().replace(/\W+/g, '-')}.png`) });
  }

  /** The camera as it drew the latest frame. There must be only one, on the whole page. */
  async camera(): Promise<CameraReport> {
    await this.page.evaluate(() => window.__cameras.clear());
    // The first picture of a match takes a moment.
    await this.page.waitForFunction(() => window.__cameras.size > 0);
    await pause(100);
    const { views, width, height } = await this.page.evaluate(() => {
      const all = [...window.__cameras.values()];
      const newest = Math.max(...all.map(({ at }) => at));
      const canvas = document.querySelector('canvas')!;
      return { views: all.filter(({ at }) => newest - at < 60), width: canvas.width, height: canvas.height };
    });
    assert(views.length === 1, `${this.label} sees ${views.length} views instead of 1`);
    const [view] = views as [CameraReport];
    assert(view.viewport.join() === [0, 0, width, height].join(), `${this.label}'s view does not fill the page`);
    assert(Math.abs(view.aspect - width / height) < 0.01, `${this.label}'s view is stretched`);
    return view;
  }

  /** Where something that stands on a tile appears on the page, in pixels. */
  onPage({ view, projection }: CameraReport, { col, row }: GridPos): { x: number; y: number } {
    const { cols, rows } = this.match!.map;
    const times = (m: number[], v: number[]): number[] => [0, 1, 2, 3].map((i) => m[i]! * v[0]! + m[i + 4]! * v[1]! + m[i + 8]! * v[2]! + m[i + 12]! * v[3]!);
    const [x, y, , w] = times(projection, times(view, [col - (cols - 1) / 2, 0, row - (rows - 1) / 2, 1])) as [number, number, number, number];
    const { width, height } = this.page.viewportSize()!;
    return { x: ((x / w + 1) / 2) * width, y: ((1 - y / w) / 2) * height };
  }

  /** Where the page has just drawn the name tags. They float above the players. */
  drawn(): Promise<{ x: number; z: number }[]> {
    return this.page.evaluate(() => {
      const last = window.__tags.at(-1)?.at ?? 0;
      return window.__tags.filter(({ at }) => last - at < 5);
    });
  }

  /** How loud the page is right now, from 0 to 1. */
  loudness(): Promise<number> {
    return this.page.evaluate(() => {
      if (!window.__ears) return 0;
      const samples = new Float32Array(window.__ears.fftSize);
      window.__ears.getFloatTimeDomainData(samples);
      return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
    });
  }

  /* ---------------------------------------------------------------- playing */

  /** Presses or changes the held direction. */
  async steer(dir: Dir): Promise<void> {
    if (dir === this.held) return;
    const { keyboard } = this.page;
    const keys = KEYS[this.slot % 2]!;
    if (this.held) await keyboard.up(keys[this.held]);
    this.held = dir;
    if (dir) await keyboard.down(keys[dir]);
  }

  async pressBomb(): Promise<void> {
    await this.page.keyboard.press(this.slot % 2 === 0 ? 'Space' : 'Enter');
  }

  async pressAbility(): Promise<void> {
    await this.page.keyboard.press(this.slot % 2 === 0 ? 'e' : '/');
  }

  /** Picks a character on the screen that is open for it. */
  async pick(name: string): Promise<void> {
    await this.page.locator('.choose .tile', { hasText: name }).click();
    await this.reads('.choose__name', name);
    await this.page.locator('.choose__done').click();
    await this.page.locator('.dialog[open]').getByRole('button', { name: `Choose ${name}` }).click();
  }

  /** Opens the leaderboard, reads its lines and closes it: name, who that is, score, matches won. */
  async board(side: 'Everyone' | 'This browser', inside = '.menu', mode: '2 players' | '4 players' = '2 players'): Promise<string[]> {
    const wanted = mode === '2 players' ? 'duel' : 'squad';
    const before = this.boards[wanted];
    await this.click('Leaderboard', inside);
    await this.sees('.dialog--board[open]', 'the leaderboard');
    for (const choice of [mode, side]) await this.page.locator('.board__choice').getByText(choice, { exact: true }).click();
    if (side === 'Everyone') await this.until("the server's leaderboard", () => this.boards[wanted] > before);
    await pause(100);
    const lines = await this.page.locator('.board tbody tr').evaluateAll((rows) =>
      rows.map((row) => {
        const text = (selector: string): string => row.querySelector(selector)?.textContent ?? '?';
        return `${text('.board__names b')} | ${text('.board__who, .board__switch')} | ${text('.board__score')} | ${row.querySelector('td[aria-label]')?.getAttribute('aria-label')}`;
      }),
    );
    await this.page.keyboard.press('Escape');
    return lines;
  }

  /** Places a bomb and waits until the server confirms it. */
  async placeBomb(): Promise<BombState> {
    const before = this.of('bomb-placed').length;
    await this.pressBomb();
    const mine = () => this.of('bomb-placed').slice(before).find(({ bomb }) => bomb.owner === this.slot);
    await this.until('its bomb to be placed', mine);
    return mine()!.bomb;
  }

  isOpen({ col, row }: GridPos): boolean {
    return cellAt(this.match!.map, col, row) === Cell.Floor;
  }

  /** The shortest way to a tile that fits, without the tile the walk starts on. */
  pathTo(goal: (tile: GridPos) => boolean, avoid: (tile: GridPos) => boolean = () => false, from = this.tile()): GridPos[] | null {
    const { map } = this.match!;
    const cameFrom = new Map<number, GridPos | null>([[cellIndex(from.col, from.row, map), null]]);
    const queue = [from];
    for (let tile = queue.shift(); tile; tile = queue.shift()) {
      if (goal(tile)) {
        const path: GridPos[] = [];
        for (let step: GridPos | null = tile; step && !same(step, from); step = cameFrom.get(cellIndex(step.col, step.row, map))!) path.unshift(step);
        return path;
      }
      for (const [, dx, dy] of STEPS) {
        const next = { col: tile.col + dx, row: tile.row + dy };
        if (cameFrom.has(cellIndex(next.col, next.row, map)) || !this.isOpen(next) || avoid(next)) continue;
        if (this.match!.bombs.some((bomb) => same(bomb, next))) continue;
        cameFrom.set(cellIndex(next.col, next.row, map), tile);
        queue.push(next);
      }
    }
    return null;
  }

  /** Walks along neighbouring tiles by holding the right keys. */
  async walk(path: GridPos[]): Promise<void> {
    let last = this.tile();
    for (const tile of path) {
      const step = STEPS.find(([, dx, dy]) => last.col + dx === tile.col && last.row + dy === tile.row);
      assert(step, `${this.label} cannot step from column ${last.col}, row ${last.row} to column ${tile.col}, row ${tile.row}`);
      const [dir] = step;
      await this.steer(dir);
      await this.until(`its way to column ${tile.col}, row ${tile.row}`, () => {
        const { x, y } = this.position();
        const missing = { [Dir.None]: 0, [Dir.Up]: y - tile.row, [Dir.Down]: tile.row - y, [Dir.Left]: x - tile.col, [Dir.Right]: tile.col - x }[dir];
        return missing < 0.1;
      }, 3000);
      last = tile;
    }
    await this.steer(Dir.None);
  }

  /** Every tile a bomb here might burn, to be on the safe side. */
  danger(bomb: GridPos, range: number): (tile: GridPos) => boolean {
    const { tiles } = expectedBlast(this.match!.map, { ...bomb, range });
    const special = this.stats.specialCharges > 0;
    return ({ col, row }) =>
      tiles.some((tile) => tile.col === col && tile.row === row) ||
      (special && ((col === bomb.col && Math.abs(row - bomb.row) <= range + 1) || (row === bomb.row && Math.abs(col - bomb.col) <= range + 1) || (Math.abs(col - bomb.col) === 1 && Math.abs(row - bomb.row) === 1)));
  }

  /** The best tile to break crates from without getting caught, and the way out. Leaves power-ups alone if it can. */
  bombSpot(): { to: GridPos[]; escape: GridPos[] } | null {
    return this.findSpot((tile) => this.match!.powerUps.some((powerUp) => same(powerUp, tile))) ?? this.findSpot(() => false);
  }

  private findSpot(avoid: (tile: GridPos) => boolean): { to: GridPos[]; escape: GridPos[] } | null {
    const { map } = this.match!;
    const { range } = this.stats;
    const home = map.spawns[this.slot];
    let best: { to: GridPos[]; escape: GridPos[]; value: number } | null = null;
    this.pathTo((tile) => {
      const { crates } = expectedBlast(map, { ...tile, range });
      if (crates.length === 0) return false;
      const danger = this.danger(tile, range);
      const escape = this.pathTo((candidate) => !danger(candidate), avoid, tile);
      const to = this.pathTo((candidate) => same(candidate, tile), avoid);
      if (!escape || escape.length > 7 || !to) return false;
      const value = crates.length + 0.8 * (Math.abs(tile.col - home.col) + Math.abs(tile.row - home.row)) - 0.3 * to.length - 0.1 * escape.length;
      if (!best || value > best.value) best = { to, escape, value };
      return false;
    }, avoid);
    return best;
  }

  /** Breaks some crates, then waits in safety until the fire is out. */
  async breakCrates(): Promise<void> {
    const spot = this.bombSpot();
    assert(spot, `${this.label} finds no crate to break`);
    await this.walk(spot.to);
    const bomb = await this.placeBomb();
    await this.walk(spot.escape);
    const blast = () => this.of('explosion').flatMap(({ blasts }) => blasts).find(({ id }) => id === bomb.id);
    await this.until('its bomb to go off', blast);
    await this.until('the fire to go out', () => this.clock > blast()!.endsAt + 60);
  }

  /** A thumb on the touch screen: put it down, on the stick or somewhere else, drag it towards a direction, lift it. */
  async thumb(action: Dir | 'lift', from?: { x: number; y: number }): Promise<void> {
    this.cdp ??= await this.page.context().newCDPSession(this.page);
    if (action === 'lift') {
      this.thumbAt = null;
      await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      return;
    }
    if (!this.thumbAt) {
      const stick = (await this.page.locator('.stick').boundingBox())!;
      this.thumbAt = from ?? { x: stick.x + stick.width / 2, y: stick.y + stick.height / 2 };
      await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [this.thumbAt] });
    }
    const [, dx, dy] = STEPS.find(([dir]) => dir === action)!;
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: this.thumbAt.x + dx * 34, y: this.thumbAt.y + dy * 34 }] });
  }
}
