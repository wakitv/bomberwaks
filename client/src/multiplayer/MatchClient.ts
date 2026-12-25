import {
  Cell,
  Dir,
  POSITION_SCALE,
  TICK_MS,
  TICK_RATE,
  cellIndex,
  encodeInput,
  inBounds,
  speedForLevel,
  stepBody,
  type BombState,
  type GameEvent,
  type GridPos,
  type InputCommand,
  type InputWire,
  type MatchResult,
  type MatchState,
  type MotionBody,
  type MotionWire,
  type MotionWorld,
  type Pair,
  type PlayerSlot,
  type PlayerStats,
  type PowerUpState,
  type Snapshot,
} from '@bomberwaks/shared';
import { Timeline } from './Timeline';

/** What the player is pressing at one moment. */
export interface ControlSample {
  dir: Dir;
  alt: Dir;
  /** True once per press. */
  bomb: boolean;
}

/** A bomb on screen. `id` is null while the server has not confirmed it. */
export interface ShownBomb {
  id: number | null;
  owner: PlayerSlot;
  col: number;
  row: number;
  special: boolean;
  detonatesAt: number;
}

/** Where a player is drawn, in tiles. */
export interface Pose {
  x: number;
  y: number;
  facing: Dir;
  /** Tiles per second. */
  speed: number;
}

export interface MatchHooks {
  sample(): ControlSample;
  send(input: InputWire): void;
  onEvent(event: GameEvent): void;
  /** Our own bomb, shown the moment the button is pressed. */
  onPredictedBomb(bomb: ShownBomb): void;
}

interface RemoteSample {
  tick: number;
  x: number;
  y: number;
  facing: Dir;
  moving: boolean;
}

/** More of a gap than this is shown as a jump instead of a glide, in tiles. */
const TELEPORT = 1.5;
/** How quickly a corrected position is blended in, per second. */
const CORRECTION_RATE = 14;
const HEARTBEAT_MS = 500;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * The client's copy of a match.
 *
 * Our own player is predicted: every input is applied at once with the same code
 * the server uses, and sent. When the server answers, we take its position and
 * apply the inputs it has not seen yet on top. The opponent is shown a moment in
 * the past, gliding between positions the server has confirmed. The server is
 * always right. Nothing here decides anything.
 */
export class MatchClient {
  readonly stats: Pair<PlayerStats>;
  readonly powerUps = new Map<number, PowerUpState>();
  private readonly cells: Cell[];
  private readonly bombs = new Map<number, BombState>();
  private readonly world: MotionWorld;
  private readonly timeline = new Timeline();

  private body: MotionBody;
  /** Our position one input earlier, for drawing between two inputs. */
  private previous: { x: number; y: number };
  private error = { x: 0, y: 0 };
  private pending: InputCommand[] = [];
  private predicted: ShownBomb[] = [];
  private seq: number;
  private motion: Pair<MotionWire>;
  private remote: RemoteSample[] = [];

  private tick: number;
  private shownClock: number;
  private running = false;
  private lastInputAt = 0;
  private lastUpdateAt = 0;

  constructor(
    readonly match: MatchState,
    readonly slot: PlayerSlot,
    private readonly hooks: MatchHooks,
  ) {
    this.stats = [{ ...match.stats[0] }, { ...match.stats[1] }];
    this.cells = [...match.map.cells];
    for (const bomb of match.bombs) this.bombs.set(bomb.id, bomb);
    for (const powerUp of match.powerUps) this.powerUps.set(powerUp.id, powerUp);
    this.tick = match.tick;
    this.shownClock = match.tick * TICK_MS;
    this.motion = match.motion;
    this.seq = match.motion[slot][4];
    this.body = this.bodyFrom(match.motion[slot]);
    this.previous = { x: this.body.x, y: this.body.y };
    this.remember(match.tick, match.motion);
    this.world = {
      isSolid: (col, row) => !inBounds(col, row) || this.cells[cellIndex(col, row)] !== Cell.Floor,
      hasBomb: (col, row) => {
        for (const bomb of this.bombs.values()) if (bomb.col === col && bomb.row === row) return true;
        return this.predicted.some((bomb) => bomb.col === col && bomb.row === row);
      },
    };
  }

  /** False during the countdown, while the match is paused, and after it ends. */
  setRunning(running: boolean, now: number): void {
    if (running === this.running) return;
    this.running = running;
    this.timeline.reset();
    this.lastInputAt = now;
    if (!running) {
      this.pending = [];
      this.reconcile(now);
    }
  }

  /** Match-clock time to show, in milliseconds. */
  get clock(): number {
    return this.shownClock;
  }

  /** The match is decided, so nobody can act any more. */
  private get isOver(): boolean {
    return !this.stats[0].alive || !this.stats[1].alive;
  }

  /* ----------------------------------------------------------- from server */

  receive(snapshot: Snapshot, now: number): void {
    if (snapshot.tick <= this.tick) return;
    this.tick = snapshot.tick;
    this.motion = snapshot.motion;
    this.timeline.add(snapshot.tick, now);
    this.remember(snapshot.tick, snapshot.motion);
    for (const event of snapshot.events ?? []) this.apply(event);
    snapshot.stats?.forEach((stats, slot) => {
      if (stats) this.stats[slot as PlayerSlot] = stats;
    });
    this.reconcile(now);
    for (const event of snapshot.events ?? []) this.hooks.onEvent(event);
  }

  finish(result: MatchResult, now: number): void {
    this.stats[0] = result.players[0].stats;
    this.stats[1] = result.players[1].stats;
    this.setRunning(false, now);
  }

  private apply(event: GameEvent): void {
    switch (event.type) {
      case 'bomb-placed':
        this.bombs.set(event.bomb.id, event.bomb);
        break;
      case 'explosion':
        for (const blast of event.blasts) this.bombs.delete(blast.id);
        for (const index of event.crates) this.cells[index] = Cell.Floor;
        break;
      case 'power-up-spawned':
        this.powerUps.set(event.powerUp.id, event.powerUp);
        break;
      case 'power-up-collected':
      case 'power-up-burned':
        this.powerUps.delete(event.id);
        break;
    }
  }

  private remember(tick: number, motion: Pair<MotionWire>): void {
    const [x, y, facing, moving] = motion[this.slot === 0 ? 1 : 0];
    this.remote.push({ tick, x: x / POSITION_SCALE, y: y / POSITION_SCALE, facing, moving: moving === 1 });
    if (this.remote.length > 30) this.remote.shift();
  }

  /** Starts from what the server knows and replays what it has not seen yet. */
  private reconcile(now: number): void {
    const before = this.localPosition(now);
    const { body: expected, previous } = this;
    const wire = this.motion[this.slot];
    this.body = this.bodyFrom(wire);
    this.previous = { x: this.body.x, y: this.body.y };
    this.predicted = [];
    this.pending = this.isOver ? [] : this.pending.filter((command) => command.seq > wire[4]);
    for (const command of this.pending) this.predict(command);
    if (this.body.x === expected.x && this.body.y === expected.y) {
      // Exactly as predicted, so the movement on screen simply goes on.
      this.previous = previous;
      return;
    }

    // Keep drawing where we were, and let the difference fade away.
    this.error = { x: 0, y: 0 };
    const after = this.localPosition(now);
    const x = before.x - after.x;
    const y = before.y - after.y;
    if (Math.abs(x) + Math.abs(y) < TELEPORT) this.error = { x, y };
  }

  private bodyFrom([x, y, facing, moving, , bombBuffer]: MotionWire): MotionBody {
    return { x: x / POSITION_SCALE, y: y / POSITION_SCALE, facing, moving: moving === 1, bombBuffer };
  }

  /* ------------------------------------------------------------- to server */

  private predict(command: InputCommand): ShownBomb | null {
    this.previous = { x: this.body.x, y: this.body.y };
    const stats = this.stats[this.slot];
    const placed = stepBody(this.body, command, this.speedOf(this.slot), 1 / TICK_RATE, this.world, (cell) => this.canPlace(cell));
    if (!placed) return null;
    const bomb: ShownBomb = {
      id: null,
      owner: this.slot,
      col: placed.col,
      row: placed.row,
      special: stats.specialCharges > this.predicted.filter(({ special }) => special).length,
      detonatesAt: this.shownClock + this.match.rules.fuseMs,
    };
    this.predicted.push(bomb);
    return bomb;
  }

  /** The same conditions as on the server, as far as we can know them. */
  private canPlace({ col, row }: GridPos): boolean {
    const stats = this.stats[this.slot];
    return (
      stats.alive &&
      stats.activeBombs + this.predicted.length < stats.maxBombs &&
      !this.world.isSolid(col, row) &&
      !this.world.hasBomb(col, row)
    );
  }

  private act(): void {
    const { dir, alt, bomb } = this.hooks.sample();
    const command: InputCommand = { seq: ++this.seq, dir, alt, bomb };
    this.hooks.send(encodeInput(command));
    if (this.isOver) return;
    this.pending.push(command);
    const placed = this.predict(command);
    if (placed) this.hooks.onPredictedBomb(placed);
  }

  /** Says "still here" without pressing anything, for example from a hidden tab. */
  heartbeat(): void {
    this.pending = [];
    this.hooks.send([++this.seq, Dir.None, Dir.None, 0]);
  }

  /* -------------------------------------------------------------- to screen */

  /** Call once per frame, before reading anything that is drawn. */
  update(now: number): void {
    const dt = Math.min(0.1, Math.max(0, now - this.lastUpdateAt) / 1000);
    this.lastUpdateAt = now;
    if (this.running) {
      // After a long break, continue from now instead of making up for it.
      if (now - this.lastInputAt > TICK_MS * 6) this.lastInputAt = now - TICK_MS;
      while (now - this.lastInputAt >= TICK_MS) {
        this.lastInputAt += TICK_MS;
        this.act();
      }
      // Never run far ahead of what the server has confirmed.
      const tick = Math.min(this.timeline.tickAt(now), this.tick + 8);
      if (this.timeline.isKnown) this.shownClock = Math.max(this.shownClock, tick * TICK_MS);
    } else if (now - this.lastInputAt > HEARTBEAT_MS) {
      this.lastInputAt = now;
      this.heartbeat();
    }
    const fade = Math.exp(-CORRECTION_RATE * dt);
    this.error.x *= fade;
    this.error.y *= fade;
  }

  pose(slot: PlayerSlot, now: number): Pose {
    if (slot !== this.slot) return this.remotePose(now);
    const { x, y } = this.localPosition(now);
    return { x, y, facing: this.body.facing, speed: this.body.moving && this.running ? this.speedOf(slot) : 0 };
  }

  get shownBombs(): ShownBomb[] {
    return [...this.bombs.values(), ...this.predicted];
  }

  /** The match as it is now, to rebuild the whole scene from. */
  state(): MatchState {
    return {
      ...this.match,
      map: { ...this.match.map, cells: [...this.cells] },
      tick: this.tick,
      motion: this.motion,
      stats: this.stats,
      bombs: [...this.bombs.values()],
      blasts: [],
      powerUps: [...this.powerUps.values()],
    };
  }

  private speedOf(slot: PlayerSlot): number {
    return speedForLevel(this.match.rules, this.stats[slot].speedLevel);
  }

  private localPosition(now: number): { x: number; y: number } {
    const t = this.running ? Math.min(1, Math.max(0, (now - this.lastInputAt) / TICK_MS)) : 1;
    return {
      x: lerp(this.previous.x, this.body.x, t) + this.error.x,
      y: lerp(this.previous.y, this.body.y, t) + this.error.y,
    };
  }

  private remotePose(now: number): Pose {
    const slot: PlayerSlot = this.slot === 0 ? 1 : 0;
    const latest = this.remote.at(-1)!;
    const at = this.running ? Math.min(latest.tick, this.timeline.tickAt(now) - this.timeline.delay) : latest.tick;
    let next = latest;
    let past = latest;
    for (let i = this.remote.length - 1; i >= 0; i--) {
      past = this.remote[i]!;
      if (past.tick <= at) break;
      next = past;
    }
    const t = next.tick > past.tick ? Math.min(1, Math.max(0, (at - past.tick) / (next.tick - past.tick))) : 1;
    return {
      x: lerp(past.x, next.x, t),
      y: lerp(past.y, next.y, t),
      facing: next.facing,
      speed: next.moving && this.running ? this.speedOf(slot) : 0,
    };
  }
}
