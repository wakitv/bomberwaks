import {
  Cell,
  DIR_DELTA,
  Dir,
  GRID_COLS,
  POSITION_SCALE,
  TICK_MS,
  blastCells,
  blastReach,
  cellIndex,
  inBounds,
  speedForLevel,
  type BombState,
  type MatchState,
  type PlayerSlot,
  type PlayerStats,
  type PowerUpKind,
  type RandomSource,
} from '@bomberwaks/shared';
import { Forecast } from './Forecast';
import { NEIGHBOURS, explore, isRefuge, routeTo, type Stop, type Walker } from './routes';
import type { Skill } from './skills';

/** What a bot presses during one tick. */
export interface Press {
  dir: Dir;
  alt: Dir;
  bomb: boolean;
}

/** Something a bot could do next. */
interface Idea {
  stop: Stop;
  /** Place a bomb there, at this time. */
  plantAt: number | null;
  score: number;
}

interface Plan {
  route: Stop[];
  /** The first stop on the route that has not been reached. */
  next: number;
  plants: boolean;
}

const NOTHING: Press = { dir: Dir.None, alt: Dir.None, bomb: false };
/** How many ideas are checked before settling for a safe place. */
const MAX_CHECKS = 10;
/** How many places for an attack are worked out in full. */
const MAX_ATTACKS = 6;
/** Attacks further away than this are guesswork, in milliseconds. */
const ATTACK_HORIZON = 2200;
/** An opponent further away than this cannot lock anyone in, in tiles. */
const MAX_TRAP_DISTANCE = 6;
/** What breaking a crate costs on the way to the opponent, in tiles of walking. */
const CRATE_DETOUR = 5;
/** Someone stands in fire this long before it hurts, so the last resort is to run through it. */
const LAST_RESORT = -60;

/** How close to the middle of a tile it goes before it places a bomb, in tiles. */
const BOMB_PRECISION = 0.2;

const tileOf = (x: number, y: number): number => cellIndex(Math.round(x), Math.round(y));
/** Distance to the middle of the nearest tile, in tiles. */
const offCentre = ({ x, y }: Walker): number => Math.abs(Math.round(x) - x) + Math.abs(Math.round(y) - y);
const colOf = (tile: number): number => tile % GRID_COLS;
const rowOf = (tile: number): number => Math.floor(tile / GRID_COLS);

function direction(from: number, to: number): Dir {
  if (to === from - GRID_COLS) return Dir.Up;
  if (to === from + GRID_COLS) return Dir.Down;
  return to < from ? Dir.Left : Dir.Right;
}

/** How much a power-up is worth to someone, compared to breaking one crate. */
function worth(kind: PowerUpKind, stats: PlayerStats, { rules }: MatchState, at: number): number {
  switch (kind) {
    case 'bomb':
      return stats.maxBombs < rules.maxBombs ? 5 : 1;
    case 'fire':
      return stats.range < rules.maxRange ? 4.5 : 1;
    case 'speed':
      return stats.speedLevel < rules.maxSpeedLevel ? 5 : 1;
    case 'shield':
      return stats.shieldUntil > at ? 1.5 : 4.5;
    case 'special':
      return stats.specialCharges < rules.maxSpecialCharges ? 3.5 : 1;
  }
}

/**
 * Plays for the computer. Once per tick it is shown the match, the same way a
 * player sees it, and answers with the buttons to press. It has no other way to
 * act, and it is never told what is hidden in a crate.
 *
 * It thinks in plans: walk there, and maybe place a bomb. Every idea gets a
 * score, and the best one that does not end in a fire is carried out.
 */
export class Bot {
  private plan: Plan | null = null;
  private thinkAt = 0;
  /** It has placed a bomb, and rests as soon as it is safe. */
  private isTired = false;
  private restUntil = 0;
  /** From when on it reckons with each bomb. */
  private readonly noticedAt = new Map<number, number>();
  /** Which tiles it happens to like at the moment, from -1 to 1. */
  private mood: number[] = [];

  constructor(
    private readonly slot: PlayerSlot,
    private readonly skill: Skill,
    private readonly random: RandomSource,
  ) {
    this.changeMood();
  }

  act(view: MatchState): Press {
    const now = view.tick * TICK_MS;
    if (!view.stats[this.slot].alive) return NOTHING;
    if (this.lookAround(view, now) || now >= this.thinkAt || !this.plan) this.think(view, now);
    return this.follow(view, now);
  }

  /* ----------------------------------------------------------------- seeing */

  /** Notices new bombs, some sooner than others. Returns whether there is one to think about. */
  private lookAround({ bombs }: MatchState, now: number): boolean {
    const ahead = this.plan?.route[this.plan.next]?.tile;
    let alarmed = false;
    for (const { id, owner, col, row } of bombs) {
      let at = this.noticedAt.get(id);
      if (at === undefined) {
        at = owner === this.slot ? now : now + this.skill.reactionMs * (0.7 + 0.6 * this.random());
        this.noticedAt.set(id, at);
      } else if (at > now && cellIndex(col, row) === ahead) {
        // Nobody walks into a bomb without noticing it.
        at = now;
        this.noticedAt.set(id, at);
      }
      if (at > now - TICK_MS && at <= now) alarmed = true;
    }
    for (const id of this.noticedAt.keys()) if (!bombs.some((bomb) => bomb.id === id)) this.noticedAt.delete(id);
    return alarmed;
  }

  private walker(view: MatchState, slot: PlayerSlot, care: number): Walker {
    const [x, y] = view.motion[slot];
    const { speedLevel, protectedUntil } = view.stats[slot];
    return {
      x: x / POSITION_SCALE,
      y: y / POSITION_SCALE,
      pace: 1000 / speedForLevel(view.rules, speedLevel),
      immuneUntil: protectedUntil,
      care,
    };
  }

  private forecast(view: MatchState, bombs: readonly BombState[]): Forecast {
    return new Forecast(view, bombs, this.skill.seesChains);
  }

  /** The bomb a player would place on a tile at some time. */
  private bombOf({ stats, rules }: MatchState, slot: PlayerSlot, tile: number, at: number): BombState {
    const { range, specialCharges } = stats[slot];
    const special = specialCharges > 0;
    return {
      id: -1 - slot,
      owner: slot,
      col: colOf(tile),
      row: rowOf(tile),
      placedAt: at,
      detonatesAt: at + rules.fuseMs,
      range: range + (special ? rules.specialRangeBonus : 0),
      special,
      active: true,
    };
  }

  /* --------------------------------------------------------------- thinking */

  private think(view: MatchState, now: number): void {
    const { skill, slot } = this;
    this.thinkAt = now + skill.thinkMs;
    const bombs = view.bombs.filter(({ id }) => this.noticedAt.get(id)! <= now);
    const forecast = this.forecast(view, bombs);

    let me = this.walker(view, slot, skill.care);
    let stops = explore(forecast, me, now);
    for (const care of [0, LAST_RESORT]) {
      if (stops.some(isRefuge)) break;
      me = { ...me, care };
      stops = explore(forecast, me, now);
    }
    if (!stops.some(isRefuge)) {
      // Locked in. All that is left is to be where the fire comes last.
      this.begin(stops.reduce((best, stop) => (stop.safe.to > best.safe.to ? stop : best)), false);
      return;
    }
    if (isRefuge(stops[0]!)) {
      if (this.isTired) {
        this.isTired = false;
        this.restUntil = now + this.random() * skill.restMs;
      }
      if (now < this.restUntil) {
        this.begin(stops[0]!, false);
        return;
      }
    }

    const ideas = this.ideas(view, bombs, forecast, stops, now).sort((a, b) => b.score - a.score);
    let secondBest: Idea | null = null;
    for (const idea of ideas.slice(0, MAX_CHECKS)) {
      const { stop, plantAt } = idea;
      const then = plantAt === null ? bombs : [...bombs, this.bombOf(view, slot, stop.tile, plantAt)];
      const at = plantAt ?? stop.at;
      if (!this.hasWayOut(view, then, me, stop.tile, at)) continue;
      if (skill.avoidsTraps && this.canBeLockedIn(view, then, me, stop.tile, at)) {
        secondBest ??= idea;
        continue;
      }
      this.begin(stop, plantAt !== null);
      return;
    }
    if (secondBest) this.begin(secondBest.stop, secondBest.plantAt !== null);
    else this.begin(ideas.find(({ stop, plantAt }) => plantAt === null && isRefuge(stop))?.stop ?? stops.find(isRefuge)!, false);
  }

  private begin(goal: Stop, plants: boolean): void {
    this.plan = { route: routeTo(goal), next: 0, plants };
  }

  private changeMood(): void {
    this.mood = Array.from(NEIGHBOURS, () => this.random() * 2 - 1);
  }

  /** Whether someone on a tile can get to safety from these bombs. */
  private hasWayOut(view: MatchState, bombs: readonly BombState[], me: Walker, tile: number, at: number): boolean {
    const there: Walker = { ...me, x: colOf(tile), y: rowOf(tile) };
    return isRefuge(explore(this.forecast(view, bombs), there, at, isRefuge).at(-1)!);
  }

  /** Whether the opponent could take away the last way out with one more bomb. */
  private canBeLockedIn(view: MatchState, bombs: readonly BombState[], me: Walker, tile: number, at: number): boolean {
    const foe: PlayerSlot = this.slot === 0 ? 1 : 0;
    const { activeBombs, maxBombs, alive } = view.stats[foe];
    if (!alive || activeBombs >= maxBombs) return false;
    const [x, y, facing, moving] = view.motion[foe];
    const { dx, dy } = DIR_DELTA[moving ? facing : Dir.None];
    const here = tileOf(x / POSITION_SCALE, y / POSITION_SCALE);
    const spots = new Set([here, tileOf(x / POSITION_SCALE + dx, y / POSITION_SCALE + dy)]);
    return [...spots].some((spot) => {
      const distance = Math.abs(colOf(spot) - colOf(tile)) + Math.abs(rowOf(spot) - rowOf(tile));
      if (distance > MAX_TRAP_DISTANCE || !inBounds(colOf(spot), rowOf(spot)) || view.map.cells[spot] !== Cell.Floor) return false;
      if (bombs.some(({ col, row }) => cellIndex(col, row) === spot)) return false;
      return !this.hasWayOut(view, [...bombs, this.bombOf(view, foe, spot, at)], me, tile, at);
    });
  }

  private ideas(view: MatchState, bombs: readonly BombState[], forecast: Forecast, stops: readonly Stop[], now: number): Idea[] {
    const { skill, slot, plan, mood } = this;
    const own = view.stats[slot];
    const foe: PlayerSlot = slot === 0 ? 1 : 0;
    const chaser = this.walker(view, foe, 0);
    const foeTile = tileOf(chaser.x, chaser.y);
    const foeStops = explore(forecast, chaser, now);
    const foeAt: number[] = [];
    for (const { tile, at } of foeStops) foeAt[tile] ??= at;
    const foeRefuges = foeStops.filter(isRefuge).length;

    const way = this.wayTo(forecast, foeTile);
    const gate = this.firstCrate(forecast, way, stops[0]!.tile);
    const closeness = (tile: number): number => 1 / (1 + way[tile]! / 6);

    const readyAt =
      own.activeBombs < own.maxBombs
        ? now
        : Math.min(...bombs.filter((bomb) => bomb.owner === slot).map(({ col, row }) => forecast.blockedUntil[cellIndex(col, row)]!));

    const goal = plan?.route.at(-1)?.tile;
    const score = (tile: number, gain: number, at: number, plants: boolean): number => {
      const committed = tile === goal && plan!.plants === plants ? 1.25 : 1;
      return ((gain * committed) / ((at - now) / 1000 + 1.5)) * (1 + skill.error * mood[tile]!);
    };

    const ideas: Idea[] = [];
    const attacks: { idea: Idea; tile: number; plantAt: number; gain: number }[] = [];
    const planted = new Set<number>();
    for (const stop of stops) {
      const { tile, at, safe } = stop;
      const [col, row] = [colOf(tile), rowOf(tile)];

      const powerUp = view.powerUps.find((each) => each.col === col && each.row === row);
      if (powerUp && !forecast.fires[tile]?.some(({ from }) => from > now && from < at)) {
        const late = (foeAt[tile] ?? Infinity) < at - 100;
        ideas.push({ stop, plantAt: null, score: score(tile, worth(powerUp.kind, own, view, at) * (late ? 0.35 : 1), at, false) });
      }

      const plantAt = Math.max(at, readyAt);
      if (!planted.has(tile) && plantAt + 100 < safe.to && !view.bombs.some((bomb) => bomb.col === col && bomb.row === row)) {
        planted.add(tile);
        const charge = this.bombOf(view, slot, tile, plantAt);
        const burned = blastCells({ col, row, ...blastReach(charge, forecast.world) });
        let gain = 0;
        let near = Infinity;
        for (const cell of burned) {
          const index = cellIndex(cell.col, cell.row);
          if (forecast.world.isCrate(cell.col, cell.row)) gain += index === gate ? 1 + 1.5 * skill.aggression : 1;
          near = Math.min(near, Math.abs(cell.col - colOf(foeTile)) + Math.abs(cell.row - rowOf(foeTile)));
        }
        const idea: Idea = { stop, plantAt, score: score(tile, gain, plantAt, true) };
        if (near <= 1 && plantAt - now < ATTACK_HORIZON) attacks.push({ idea, tile, plantAt, gain: gain + (near === 0 ? 2 : 0.8) * skill.aggression });
        if (gain > 0 || near <= 1) ideas.push(idea);
      }

      if (isRefuge(stop)) ideas.push({ stop, plantAt: null, score: 0.22 * skill.aggression * closeness(tile) - 0.004 * ((at - now) / 1000) });
    }

    attacks.sort((a, b) => a.plantAt - b.plantAt);
    attacks.forEach(({ idea, tile, plantAt, gain }, i) => {
      let threat = 0;
      if (skill.setsTraps && i < MAX_ATTACKS && foeRefuges > 0) {
        const after = this.forecast(view, [...bombs, this.bombOf(view, slot, tile, plantAt)]);
        const left = explore(after, chaser, now).filter(isRefuge).length;
        threat = left === 0 ? 10 : 4 * (1 - left / foeRefuges) ** 2;
      }
      idea.score = score(tile, gain + threat * skill.aggression, plantAt, true);
    });
    return ideas;
  }

  /** How far every tile is from the opponent, counting crates as a detour. */
  private wayTo({ world }: Forecast, target: number): number[] {
    const way: number[] = new Array(NEIGHBOURS.length).fill(Infinity);
    way[target] = 0;
    let edge = [target];
    while (edge.length > 0) {
      const further: number[] = [];
      for (const tile of edge) {
        for (const next of NEIGHBOURS[tile]!) {
          if (world.isWall(colOf(next), rowOf(next))) continue;
          const cost = way[tile]! + (world.isCrate(colOf(next), rowOf(next)) ? CRATE_DETOUR : 1);
          if (cost >= way[next]!) continue;
          way[next] = cost;
          further.push(next);
        }
      }
      edge = further;
    }
    return way;
  }

  /** The first crate in the way on the shortest route to the opponent, if there is one. */
  private firstCrate({ world }: Forecast, way: readonly number[], from: number): number | null {
    let tile = from;
    while (way[tile]! > 0) {
      const next = NEIGHBOURS[tile]!.reduce((best, each) => (way[each]! < way[best]! ? each : best), tile);
      if (next === tile) return null;
      tile = next;
      if (world.isCrate(colOf(tile), rowOf(tile))) return tile;
    }
    return null;
  }

  /* ----------------------------------------------------------------- acting */

  private follow(view: MatchState, now: number): Press {
    const plan = this.plan!;
    const { route } = plan;
    const me = this.walker(view, this.slot, this.skill.care);
    const here = tileOf(me.x, me.y);
    while (route[plan.next]?.tile === here) plan.next++;

    const step = route[plan.next];
    if (step) {
      if (now + offCentre(me) * me.pace + TICK_MS / 2 < step.leaveAt) return this.standStill(me);
      return { dir: direction(here, step.tile), alt: Dir.None, bomb: false };
    }
    if (!plan.plants) return this.standStill(me);

    const { activeBombs, maxBombs } = view.stats[this.slot];
    if (activeBombs >= maxBombs || view.bombs.some(({ col, row }) => cellIndex(col, row) === here)) return this.standStill(me);
    if (offCentre(me) > BOMB_PRECISION) return this.standStill(me);
    const bombs = view.bombs.filter(({ id }) => this.noticedAt.get(id)! <= now);
    const after = this.forecast(view, [...bombs, this.bombOf(view, this.slot, here, now)]);
    const isSafe = isRefuge(explore(after, me, now, isRefuge).at(-1)!);
    this.thinkAt = now;
    if (!isSafe && this.random() >= this.skill.careless) {
      // Something has changed on the way here.
      plan.plants = false;
      return this.standStill(me);
    }
    this.changeMood();
    this.isTired = true;
    return { dir: Dir.None, alt: Dir.None, bomb: true };
  }

  /** Stops, but not half way between two tiles. */
  private standStill(me: Walker): Press {
    if (offCentre(me) <= TICK_MS / me.pace) return NOTHING;
    const [dx, dy] = [Math.round(me.x) - me.x, Math.round(me.y) - me.y];
    const dir = dx !== 0 ? (dx > 0 ? Dir.Right : Dir.Left) : dy > 0 ? Dir.Down : Dir.Up;
    return { dir, alt: Dir.None, bomb: false };
  }
}
