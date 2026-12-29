import {
  Cell,
  Dir,
  POSITION_SCALE,
  TICK_MS,
  beginAbility,
  blastCells,
  blastReach,
  breathOf,
  cellIndex,
  encodeInput,
  inBounds,
  occupiedCell,
  slotsOf,
  speedOf,
  stepBody,
  terrainOf,
  type AbilityScene,
  type AbilityWorld,
  type BlastState,
  type BombState,
  type GameEvent,
  type GridPos,
  type InputCommand,
  type InputWire,
  type MatchResult,
  type MatchState,
  type MotionBody,
  type MotionWire,
  type PerPlayer,
  type PlayerSlot,
  type PlayerStats,
  type PowerUpState,
  type Snapshot,
  type Terrain,
} from '@bomberwaks/shared';
import { Signal, type SignalState } from './Signal';
import { Timeline } from './Timeline';

/** What the player is pressing at one moment. */
export interface ControlSample {
  dir: Dir;
  alt: Dir;
  /** True once per press. */
  bomb: boolean;
  ability: boolean;
}

/** A bomb on screen. `id` is null while the server has not confirmed it. */
export interface ShownBomb {
  id: number | null;
  owner: PlayerSlot;
  col: number;
  row: number;
  range: number;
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
  /** Milliseconds for which the ability still goes on: a sprint, a charge, a deep breath, or digging. */
  busy: number;
  /** Someone has slowed this player down. */
  slowed: boolean;
}

/** How far a player's ability is. */
export interface AbilityState {
  /** Milliseconds until it is ready. */
  wait: number;
  /** Milliseconds from one use to the next. */
  cooldown: number;
  /** It is ready, and would do something right now. */
  usable: boolean;
}

export interface MatchHooks {
  sample(): ControlSample;
  send(input: InputWire): void;
  onEvent(event: GameEvent): void;
  /** Our own bomb, shown the moment the button is pressed. */
  onPredictedBomb(bomb: ShownBomb): void;
  /** Our own ability, the same way. */
  onPredictedAbility(): void;
  /** A crate that breaks when we run into it, and one that turned out to be still there. */
  onPredictedSmash(index: number): void;
  onSmashRevoked(index: number): void;
}

interface RemoteSample {
  tick: number;
  x: number;
  y: number;
  facing: Dir;
  moving: boolean;
  busy: number;
  slowed: number;
}

/** More of a gap than this is shown as a jump instead of a glide, in tiles. */
const TELEPORT = 1.5;
/** After a gap in the line, the opponents catch up at this many times their speed. If they are too far behind, in ticks, they jump. */
const CATCH_UP = 2;
const MAX_BEHIND = 30;
/** While nothing new arrives, the opponents go on the way they were going, for this many ticks at most. */
const MAX_GUESS = 8;
/** How quickly the difference fades away when they did something else, per second. */
const GUESS_RATE = 9;
/** How quickly a corrected position is blended in, per second. */
const CORRECTION_RATE = 10;
/** How often to say "still here" while there is nothing else to say. */
const HEARTBEAT_MS = 500;
/** If the page did not draw anything for this long, it was busy itself. That says nothing about the line. */
const FROZEN_MS = 250;
/** Someone is not heard of for this long before we are told. Pages in the background speak up less often. */
const SILENCE_MS = HEARTBEAT_MS + 300;
/** How far our own time may be ahead of the clock on the screen, and how quickly it adapts, per second. */
const MAX_LEAD_MS = 1000;
const LEAD_RATE = 5;

/** For this many inputs, a direction that was let go of still counts, if it leads to the turn that is pressed now. */
const TURN_MEMORY = 6;
/** How many more inputs it takes at most to get around the corner after that. */
const TURN_STEPS = 9;

const isSideways = (dir: Dir): boolean => dir === Dir.Left || dir === Dir.Right;

const STANDING: ControlSample = { dir: Dir.None, alt: Dir.None, bomb: false, ability: false };

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const isJump = (a: { x: number; y: number }, b: { x: number; y: number }): boolean => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) >= TELEPORT;

/**
 * The client's copy of a match.
 *
 * Our own player is predicted: every input is applied at once with the same code
 * the server uses, and sent. When the server answers, we take its position and
 * apply the inputs it has not seen yet on top. Everyone else is shown a moment in
 * the past, gliding between positions the server has confirmed. The server is
 * always right. Nothing here decides anything.
 */
export class MatchClient {
  readonly stats: PerPlayer<PlayerStats>;
  /** Those who have left the match, as far as we have seen it. */
  readonly left = new Set<PlayerSlot>();
  readonly powerUps = new Map<number, PowerUpState>();
  /** The arena as it is now. */
  readonly cells: Cell[];
  private readonly bombs = new Map<number, BombState>();
  /** Everything that has gone off, until its fire is out. */
  private blasts: BlastState[];
  private readonly world: AbilityWorld & Terrain;
  private readonly timeline = new Timeline();
  private readonly signal = new Signal();

  private body: MotionBody;
  /** Our position one input earlier, for drawing between two inputs. */
  private previous: { x: number; y: number };
  private error = { x: 0, y: 0 };
  private pending: InputCommand[] = [];
  /** The direction pressed last, the one before it, and for how many more inputs each of them counts. */
  private readonly course = { dir: Dir.None as Dir, dirLeft: 0, before: Dir.None as Dir, beforeLeft: 0 };
  private predicted: ShownBomb[] = [];
  /** Crates we have run through, as far as the server does not know yet. */
  private smashed = new Set<number>();
  /** Crates that are shown as broken, and the input that did it, until the server has confirmed it. */
  private readonly shownSmashes = new Map<number, number>();
  private seq: number;
  private motion: PerPlayer<MotionWire>;
  /** Where everyone else has been lately. */
  private readonly remote: PerPlayer<RemoteSample[]>;
  /** The tick at which the opponents are shown. Null means the latest one. */
  private remoteTick: number | null = null;
  /** Where they are shown, compared to where they should be. */
  private readonly remoteError: PerPlayer<{ x: number; y: number }>;
  /** How they go on after the last snapshot, one entry per tick, as far as somebody has asked. */
  private readonly guesses: PerPlayer<MotionBody[]>;

  private tick: number;
  private shownClock: number;
  /** How far our own inputs are ahead of the clock on the screen, in milliseconds. */
  private lead = 0;
  private running = false;
  /** Nothing comes from the server at the moment. Until it does, we stand still. */
  private isCutOff = false;
  private silentTicks = 0;
  /** When the server has last heard something new from each player. */
  private readonly heardAt: PerPlayer<number>;
  private lastInputAt = 0;
  private lastUpdateAt = 0;

  constructor(
    readonly match: MatchState,
    readonly slot: PlayerSlot,
    private readonly hooks: MatchHooks,
  ) {
    this.stats = match.stats.map((stats) => ({ ...stats })) as PerPlayer<PlayerStats>;
    this.remote = match.players.map((): RemoteSample[] => []) as PerPlayer<RemoteSample[]>;
    this.heardAt = match.players.map(() => 0) as PerPlayer<number>;
    this.remoteError = match.players.map(() => ({ x: 0, y: 0 })) as PerPlayer<{ x: number; y: number }>;
    this.guesses = match.players.map((): MotionBody[] => []) as PerPlayer<MotionBody[]>;
    this.cells = [...match.map.cells];
    for (const bomb of match.bombs) this.bombs.set(bomb.id, bomb);
    this.blasts = match.blasts;
    for (const powerUp of match.powerUps) this.powerUps.set(powerUp.id, powerUp);
    this.tick = match.tick;
    this.shownClock = match.tick * TICK_MS;
    this.motion = match.motion;
    this.seq = match.motion[slot][4];
    this.body = this.bodyFrom(match.motion[slot]);
    this.previous = { x: this.body.x, y: this.body.y };
    this.remember(match.tick, match.motion);
    this.world = {
      ...terrainOf(match.map),
      isWall: (col, row) => !inBounds(col, row, match.map) || this.cells[cellIndex(col, row, match.map)] === Cell.Wall,
      isSolid: (col, row) => {
        if (!inBounds(col, row, match.map)) return true;
        const index = cellIndex(col, row, match.map);
        return this.cells[index] !== Cell.Floor && !this.smashed.has(index);
      },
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
    this.isCutOff = false;
    this.timeline.reset();
    this.remoteTick = null;
    this.signal.start(now);
    this.heardAt.fill(now);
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

  /**
   * The match-clock time at which the server will apply what we do now. A fuse that
   * burns by this clock never goes off sooner than it looks, however long the way to
   * the server is: who is out of reach before it has burned down will not be hurt.
   */
  get ownClock(): number {
    return this.shownClock + this.lead;
  }

  /** How well we hear the server. `ping` is the time there and back, if it is known. */
  signalAt(now: number, ping: number | null): SignalState {
    return this.running ? this.signal.state(now, ping) : 'good';
  }

  /** The server hears nothing from this player, so they stand still. Bots always have something to say. */
  isSilent(slot: PlayerSlot, now: number): boolean {
    if (slot === this.slot || this.match.players[slot].isBot || !this.stats[slot].alive) return false;
    return this.running && !this.isCutOff && !this.isOver && now - this.heardAt[slot] > SILENCE_MS;
  }

  /** Everyone else who is still in the match. */
  get opponents(): PlayerSlot[] {
    return slotsOf(this.stats).filter((slot) => slot !== this.slot && this.stats[slot].alive);
  }

  /** We cannot act any more: the match is decided, or we are out of it. */
  private get isOver(): boolean {
    return !this.stats[this.slot].alive || this.opponents.length === 0;
  }

  /* ----------------------------------------------------------- from server */

  receive(snapshot: Snapshot, now: number): void {
    if (snapshot.tick <= this.tick) return;
    const before = this.match.players.map((_, slot) => (slot === this.slot ? null : this.remotePose(slot as PlayerSlot)));
    this.tick = snapshot.tick;
    for (const slot of slotsOf(snapshot.motion)) if (snapshot.motion[slot][4] !== this.motion[slot][4]) this.heardAt[slot] = now;
    this.motion = snapshot.motion;
    this.signal.heard(now);
    this.timeline.add(snapshot.tick, now);
    this.remember(snapshot.tick, snapshot.motion);
    for (const event of snapshot.events ?? []) this.apply(event);
    snapshot.stats?.forEach((stats, slot) => {
      if (stats) this.stats[slot as PlayerSlot] = stats;
    });
    before.forEach((pose, slot) => pose && this.settle(slot as PlayerSlot, pose));
    this.reconcile(now);
    for (const event of snapshot.events ?? []) this.hooks.onEvent(event);
    for (const [index, seq] of this.shownSmashes) {
      if (seq > snapshot.motion[this.slot][4]) continue;
      this.shownSmashes.delete(index);
      if (this.cells[index] === Cell.Crate) this.hooks.onSmashRevoked(index);
    }
  }

  finish(result: MatchResult, now: number): void {
    for (const slot of slotsOf(result.players)) this.stats[slot] = result.players[slot].stats;
    this.setRunning(false, now);
  }

  private apply(event: GameEvent): void {
    switch (event.type) {
      case 'bomb-placed':
      case 'bomb-thrown':
        this.bombs.set(event.bomb.id, event.bomb);
        break;
      case 'bombs-blown-out':
        for (const id of event.ids) this.bombs.delete(id);
        break;
      case 'bombs-set-off':
        for (const id of event.ids) this.bombs.get(id)!.detonatesAt = event.detonatesAt;
        break;
      case 'crate-smashed':
        this.cells[event.index] = Cell.Floor;
        break;
      case 'explosion':
        for (const blast of event.blasts) this.bombs.delete(blast.id);
        this.blasts = [...this.fires, ...event.blasts];
        for (const index of event.crates) this.cells[index] = Cell.Floor;
        break;
      case 'power-up-spawned':
        this.powerUps.set(event.powerUp.id, event.powerUp);
        break;
      case 'power-up-collected':
      case 'power-up-burned':
        this.powerUps.delete(event.id);
        break;
      case 'player-left':
        this.left.add(event.slot);
        break;
    }
  }

  /** We know more about an opponent now. Keep showing them where they were, and let the difference fade away. */
  private settle(slot: PlayerSlot, before: { x: number; y: number }): void {
    this.guesses[slot] = [];
    this.remoteError[slot] = { x: 0, y: 0 };
    const after = this.remotePose(slot);
    if (!isJump(before, after)) this.remoteError[slot] = { x: before.x - after.x, y: before.y - after.y };
  }

  /** Where an opponent is this many ticks after the last snapshot, if they just go on. */
  private guess(slot: PlayerSlot, ticks: number): MotionBody {
    const steps = this.guesses[slot];
    if (steps.length === 0) steps.push(this.bodyFrom(this.motion[slot]));
    const actor = { ...this.traitsOf(slot), world: this.world, placeBomb: () => false, useAbility: () => false, endAbility: () => undefined, smash: () => false };
    while (steps.length <= ticks) {
      const body = { ...steps.at(-1)! };
      stepBody(body, { seq: 0, dir: body.moving ? body.facing : Dir.None, alt: Dir.None, bomb: false, ability: false }, actor);
      steps.push(body);
    }
    return steps[ticks]!;
  }

  private remember(tick: number, motion: PerPlayer<MotionWire>): void {
    for (const slot of slotsOf(motion)) {
      if (slot === this.slot) continue;
      const { x, y, facing, moving, busy, slowed } = this.bodyFrom(motion[slot]);
      this.remote[slot].push({ tick, x, y, facing, moving, busy, slowed });
      if (this.remote[slot].length > 45) this.remote[slot].shift();
    }
  }

  /** Starts from what the server knows and replays what it has not seen yet. */
  private reconcile(now: number): void {
    const before = this.localPosition(now);
    const { body: expected, previous } = this;
    const wire = this.motion[this.slot];
    this.body = this.bodyFrom(wire);
    this.previous = { x: this.body.x, y: this.body.y };
    this.predicted = [];
    this.smashed.clear();
    this.pending = this.isOver ? [] : this.pending.filter((command) => command.seq > wire[4]);
    this.pending.forEach((command, i) => this.predict(command, this.clockAt(i + 1)));
    if (this.body.x === expected.x && this.body.y === expected.y) {
      // Exactly as predicted, so the movement on screen simply goes on.
      this.previous = previous;
      return;
    }

    // Keep drawing where we were, and let the difference fade away.
    this.error = { x: 0, y: 0 };
    const after = this.localPosition(now);
    if (!isJump(before, after)) this.error = { x: before.x - after.x, y: before.y - after.y };
  }

  private bodyFrom([x, y, facing, moving, , bombBuffer, abilityBuffer, cooldown, busy, slowed]: MotionWire): MotionBody {
    return { x: x / POSITION_SCALE, y: y / POSITION_SCALE, facing, moving: moving === 1, bombBuffer, abilityBuffer, cooldown, busy, slowed };
  }

  /* ------------------------------------------------------------- to server */

  /** When the server will apply the input at this place in the line of those it has not confirmed. It takes one per tick. */
  private clockAt(place: number): number {
    return (this.tick + place) * TICK_MS;
  }

  /** Plays one input before the server does. Only the first time, the hooks are told what comes of it. */
  private predict(command: InputCommand, clock: number, hooks?: MatchHooks): void {
    const { body, slot, world, predicted, smashed } = this;
    this.previous = { x: body.x, y: body.y };
    stepBody(body, command, {
      ...this.traitsOf(slot),
      world,
      placeBomb: ({ col, row }) => {
        if (!this.hasBombLeft || world.isSolid(col, row) || world.hasBomb(col, row)) return false;
        const special = this.stats[slot].specialCharges > predicted.filter((bomb) => bomb.special).length;
        const bomb: ShownBomb = { id: null, owner: slot, col, row, range: this.stats[slot].range, special, detonatesAt: clock + this.match.rules.fuseMs };
        predicted.push(bomb);
        hooks?.onPredictedBomb(bomb);
        return true;
      },
      useAbility: () => {
        if (!beginAbility(this.scene(body, clock))) return false;
        hooks?.onPredictedAbility();
        return true;
      },
      // What comes out in the end is up to the server.
      endAbility: () => undefined,
      smash: (col, row) => {
        const index = cellIndex(col, row, this.match.map);
        if (!inBounds(col, row, this.match.map) || this.cells[index] !== Cell.Crate) return false;
        smashed.add(index);
        if (hooks) this.shownSmashes.set(index, command.seq);
        hooks?.onPredictedSmash(index);
        return true;
      },
    });
    if (isJump(this.previous, body)) this.previous = { x: body.x, y: body.y };
  }

  private traitsOf(slot: PlayerSlot) {
    const { players, rules } = this.match;
    return { character: players[slot].character, speedLevel: this.stats[slot].speedLevel, rules };
  }

  private get hasBombLeft(): boolean {
    const { alive, activeBombs, maxBombs } = this.stats[this.slot];
    return alive && activeBombs + this.predicted.length < maxBombs;
  }

  /** The surroundings of our own player, as far as we know them. */
  private scene(body: MotionBody, clock: number): AbilityScene {
    const { slot, match, world } = this;
    return {
      slot,
      character: match.players[slot].character,
      body,
      rules: match.rules,
      clock,
      world,
      bombs: this.shownBombs,
      hasBombLeft: this.hasBombLeft,
      opponents: this.opponents.map((other) => this.bodyFrom(this.motion[other])),
    };
  }

  private act(): void {
    // Always asked, so that nothing pressed in the meantime is left over for later.
    const pressed = this.hooks.sample();
    if (this.isCutOff && this.silentTicks++ % Math.round(HEARTBEAT_MS / TICK_MS) > 0) return;
    const command: InputCommand = { seq: ++this.seq, ...(this.isCutOff ? STANDING : { ...pressed, alt: this.wayToTurn(pressed) }) };
    this.hooks.send(encodeInput(command));
    if (this.isOver) return;
    this.pending.push(command);
    this.predict(command, this.clockAt(this.pending.length), this.hooks);
  }

  /**
   * Thumbs and fingers let go of the old direction a little before the corner. If going on for
   * a few more steps leads to the turn, we do that instead of stopping at the wall.
   */
  private wayToTurn({ dir, alt }: ControlSample): Dir {
    const { course } = this;
    if (course.beforeLeft > 0) course.beforeLeft--;
    if (dir === Dir.None) {
      if (course.dirLeft > 0) course.dirLeft--;
      return alt;
    }
    if (dir !== course.dir) Object.assign(course, { before: course.dir, beforeLeft: course.dirLeft });
    Object.assign(course, { dir, dirLeft: TURN_MEMORY });
    const { before, beforeLeft } = course;
    if (alt !== Dir.None || beforeLeft === 0 || before === Dir.None || isSideways(before) === isSideways(dir)) return alt;

    const body = { ...this.body, bombBuffer: 0, abilityBuffer: 0 };
    const actor = { ...this.traitsOf(this.slot), world: this.world, placeBomb: () => false, useAbility: () => false, endAbility: () => undefined, smash: () => false };
    const { x, y } = body;
    for (let i = 0; i < beforeLeft + TURN_STEPS; i++) {
      stepBody(body, { seq: 0, dir, alt: i < beforeLeft ? before : Dir.None, bomb: false, ability: false }, actor);
      if (isSideways(dir) ? body.x !== x : body.y !== y) return before;
    }
    return alt;
  }

  /** Says "still here" without pressing anything, for example from a hidden tab. */
  heartbeat(): void {
    this.pending = [];
    this.hooks.send([++this.seq, Dir.None, Dir.None, 0, 0]);
  }

  /* -------------------------------------------------------------- to screen */

  /** Call once per frame, before reading anything that is drawn. */
  update(now: number): void {
    const elapsed = Math.max(0, now - this.lastUpdateAt);
    const dt = Math.min(0.1, elapsed / 1000);
    this.lastUpdateAt = now;
    if (elapsed > FROZEN_MS) this.signal.start(now);
    this.isCutOff = this.running && this.signal.isSilent(now);
    if (!this.isCutOff) this.silentTicks = 0;
    if (this.running) {
      // After a long break, continue from now instead of making up for it.
      if (now - this.lastInputAt > TICK_MS * 6) this.lastInputAt = now - TICK_MS;
      while (now - this.lastInputAt >= TICK_MS) {
        this.lastInputAt += TICK_MS;
        this.act();
      }
      // Never run far ahead of what the server has confirmed.
      const tick = Math.min(this.timeline.tickAt(now), this.tick + 8);
      if (this.timeline.isKnown) {
        this.shownClock = Math.max(this.shownClock, tick * TICK_MS);
        this.moveOpponents(Math.min(this.tick + MAX_GUESS, this.timeline.tickAt(now) - this.timeline.delay), elapsed / TICK_MS);
      }
    } else if (now - this.lastInputAt > HEARTBEAT_MS) {
      this.lastInputAt = now;
      this.heartbeat();
    }
    if (!this.isCutOff) {
      const ahead = this.running ? this.clockAt(this.pending.length) + now - this.lastInputAt - this.shownClock : 0;
      this.lead += (Math.min(MAX_LEAD_MS, Math.max(0, ahead)) - this.lead) * (1 - Math.exp(-LEAD_RATE * dt));
    }
    const fade = Math.exp(-CORRECTION_RATE * dt);
    this.error.x *= fade;
    this.error.y *= fade;
    const settling = Math.exp(-GUESS_RATE * dt);
    for (const error of this.remoteError) {
      error.x *= settling;
      error.y *= settling;
    }
  }

  /** Never backwards, and never much faster than time goes by, so that nobody jumps after a gap in the line. */
  private moveOpponents(wanted: number, ticks: number): void {
    const before = this.remoteTick;
    if (before === null || wanted - before > MAX_BEHIND) this.remoteTick = wanted;
    else this.remoteTick = Math.max(before, Math.min(wanted, before + ticks * CATCH_UP));
  }

  pose(slot: PlayerSlot, now: number): Pose {
    if (slot !== this.slot) return this.remotePose(slot);
    return { ...this.localPosition(now), ...this.gait(slot, this.body) };
  }

  /** How a player moves right now, wherever they are. */
  private gait(slot: PlayerSlot, body: Pick<MotionBody, 'x' | 'y' | 'facing' | 'moving' | 'busy' | 'slowed'>): Omit<Pose, 'x' | 'y'> {
    const { col, row } = occupiedCell(body);
    const speed = body.moving && this.running && !this.isCutOff ? speedOf(body, this.traitsOf(slot), this.world.groundAt(col, row)) : 0;
    return { facing: body.facing, speed, busy: body.busy * TICK_MS, slowed: body.slowed > 0 };
  }

  ability(slot: PlayerSlot): AbilityState {
    const isOwn = slot === this.slot;
    const { cooldown } = isOwn ? this.body : this.bodyFrom(this.motion[slot]);
    const { character, rules } = this.traitsOf(slot);
    return {
      wait: cooldown * TICK_MS,
      cooldown: rules.abilities[character].cooldownMs,
      usable: cooldown === 0 && (!isOwn || (this.running && !this.isCutOff && !this.isOver && beginAbility(this.scene({ ...this.body }, this.ownClock)))),
    };
  }

  /** The tiles that burn as soon as a dragon breathes out. The warning never comes late, so it is not delayed like everyone else. */
  get danger(): GridPos[] {
    return slotsOf(this.stats).flatMap((slot) => {
      const { character, rules } = this.traitsOf(slot);
      const body = slot === this.slot ? this.body : this.bodyFrom(this.motion[slot]);
      if (character !== 'dragon' || body.busy === 0 || !this.stats[slot].alive) return [];
      const breath = breathOf(slot, occupiedCell(body), body.facing, rules);
      return blastCells({ ...breath, ...blastReach(breath, { ...this.world, isCrate: () => false }) });
    });
  }

  /**
   * Every tile the fire of a bomb will reach, and when. A bomb in the fire of another one goes off
   * together with it.
   */
  get threats(): (GridPos & { at: number })[] {
    const world = { ...this.world, isCrate: (col: number, row: number) => this.cells[cellIndex(col, row, this.match.map)] === Cell.Crate };
    const bombs = this.shownBombs.map((bomb) => ({ bomb, at: bomb.detonatesAt, cells: blastCells({ ...bomb, ...blastReach(bomb, world) }) }));
    const first = [...bombs].sort((a, b) => a.at - b.at);
    const tiles = new Map<number, GridPos & { at: number }>();
    while (first.length > 0) {
      const { at, cells } = first.shift()!;
      for (const { col, row } of cells) {
        const index = cellIndex(col, row, this.match.map);
        if (!tiles.has(index)) tiles.set(index, { col, row, at });
        for (const other of first) if (other.bomb.col === col && other.bomb.row === row) other.at = Math.min(other.at, at);
      }
      first.sort((a, b) => a.at - b.at);
    }
    return [...tiles.values()];
  }

  /** Whatever still burns, by the clock on the screen. */
  get fires(): BlastState[] {
    return this.blasts.filter(({ endsAt }) => endsAt > this.shownClock);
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
      blasts: this.fires,
      powerUps: [...this.powerUps.values()],
    };
  }

  private localPosition(now: number): { x: number; y: number } {
    const t = this.running ? Math.min(1, Math.max(0, (now - this.lastInputAt) / TICK_MS)) : 1;
    return {
      x: lerp(this.previous.x, this.body.x, t) + this.error.x,
      y: lerp(this.previous.y, this.body.y, t) + this.error.y,
    };
  }

  private remotePose(slot: PlayerSlot): Pose {
    const remote = this.remote[slot];
    const latest = remote.at(-1)!;
    const at = this.remoteTick ?? latest.tick;
    const error = this.remoteError[slot];
    if (at > latest.tick && this.stats[slot].alive) {
      const ahead = at - latest.tick;
      const [from, to] = [this.guess(slot, Math.floor(ahead)), this.guess(slot, Math.ceil(ahead))];
      return { x: lerp(from.x, to.x, ahead % 1) + error.x, y: lerp(from.y, to.y, ahead % 1) + error.y, ...this.gait(slot, to) };
    }
    let next = latest;
    let past = latest;
    for (let i = remote.length - 1; i >= 0; i--) {
      past = remote[i]!;
      if (past.tick <= at) break;
      next = past;
    }
    let t = next.tick > past.tick ? Math.min(1, Math.max(0, (at - past.tick) / (next.tick - past.tick))) : 1;
    // Nobody glides through walls: an alien is gone from one place and appears in the other.
    if (isJump(past, next)) t = Math.floor(t);
    return { x: lerp(past.x, next.x, t) + error.x, y: lerp(past.y, next.y, t) + error.y, ...this.gait(slot, next) };
  }
}
