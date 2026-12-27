import {
  Cell,
  Dir,
  TICK_MS,
  blastCells,
  blastReach,
  cellIndex,
  inBounds,
  slotsOf,
  type BombState,
  type GridPos,
  type GridSize,
  type MatchState,
  type PlayerSlot,
  type PlayerStats,
  type PowerUpKind,
  type RandomSource,
} from '@bomberwaks/shared';
import { Forecast, breathsIn, type ComingBreath } from './Forecast';
import { explore, isRefuge, pathsOf, routeTo, type Stop, type Walker } from './routes';
import type { Skill } from './skills';
import { bodyOf, paceOf, tileSoon, tricksOf, type Trick } from './tricks';

/** What a bot presses during one tick. */
export interface Press {
  dir: Dir;
  alt: Dir;
  bomb: boolean;
  ability: boolean;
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

/** A bomb as the bot believes it to be, and what it will notice about it next. */
interface Memory {
  known: BombState | null;
  news: BombState;
  noticeAt: number;
  /** Takes its fire for shorter than it is. */
  isMisjudged: boolean;
}

const NOTHING: Press = { dir: Dir.None, alt: Dir.None, bomb: false, ability: false };
/** How many ideas are checked before settling for a safe place. */
const MAX_CHECKS = 10;
/** How many places for an attack are worked out in full. */
const MAX_ATTACKS = 6;
/** How long it keeps to its decision to spare people, or not to. */
const MERCY_MS = 4000;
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

/**
 * An ability is worth it if it leaves the opponent with no more than this share of
 * the places to run to. The longer it has been ready, the less there is to wait for.
 */
const HARD_PRESSED = [0.3, 0.75] as const;
/** The same for what it brings without the opponent, compared to breaking one crate. */
const WORTHWHILE = [3, 1] as const;
/** Nobody waits for a better moment longer than this share of the cooldown. */
const PATIENCE = 0.5;
/** Nobody looks for treasure with the opponent this close, in tiles. */
const PRIVACY = 3;
/** It goes on after the same opponent until another one is this much closer, in tiles. */
const LOYALTY = 3;
/** Ways shorter than this are not worth a sprint or a jump, in tiles. */
const LONG_WAY = 4;

/** Distance to the middle of the nearest tile, in tiles. */
const offCentre = ({ x, y }: Walker): number => Math.abs(Math.round(x) - x) + Math.abs(Math.round(y) - y);

/** Which way it is to a tile that is not next to this one, more or less. */
function direction(from: number, to: number, { cols }: GridSize): Dir {
  if (to === from - cols) return Dir.Up;
  if (to === from + cols) return Dir.Down;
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
  /** Its bombs are not meant for people at the moment. It thinks about that again from time to time. */
  private isMerciful = false;
  private mercyUntil = 0;
  private readonly memory = new Map<number, Memory>();
  /** From when on it reckons with the deep breath of each dragon. */
  private readonly breathNoticedAt = new Map<PlayerSlot, number>();
  private wasSlowed = false;
  /** Since when the ability has been ready. */
  private readyAt = 0;
  /** Presses the button for the ability now, looking this way. */
  private trick: Dir | null = null;
  /** Which tiles it happens to like at the moment, from -1 to 1. */
  private mood: number[] = [];
  private size: GridSize = { cols: 0, rows: 0 };
  /** The opponent it is after. */
  private foe: PlayerSlot;

  constructor(
    private readonly slot: PlayerSlot,
    private readonly skill: Skill,
    private readonly random: RandomSource,
  ) {
    this.foe = slot === 0 ? 1 : 0;
  }

  act(view: MatchState): Press {
    const now = view.tick * TICK_MS;
    if (!view.stats[this.slot].alive) return NOTHING;
    this.size = view.map;
    if (this.mood.length === 0) this.changeMood();
    this.chooseFoe(view);
    this.trick = null;
    if (bodyOf(view, this.slot).cooldown > 0) this.readyAt = now;
    if (this.lookAround(view, now) || now >= this.thinkAt || !this.plan) this.think(view, now);
    const press = this.follow(view, now);
    if (this.trick === null) return press;
    return { ...press, ...(this.trick !== Dir.None && { dir: this.trick }), bomb: false, ability: true };
  }

  private colOf(tile: number): number {
    return tile % this.size.cols;
  }

  private rowOf(tile: number): number {
    return Math.floor(tile / this.size.cols);
  }

  private tileOf(x: number, y: number): number {
    return cellIndex(Math.round(x), Math.round(y), this.size);
  }

  /* ----------------------------------------------------------------- seeing */

  /** Everyone else who is still in the match. */
  private opponentsIn({ stats }: MatchState): PlayerSlot[] {
    return slotsOf(stats).filter((slot) => slot !== this.slot && stats[slot].alive);
  }

  /** Goes after whoever is closest. */
  private chooseFoe(view: MatchState): void {
    const opponents = this.opponentsIn(view);
    const { x, y } = bodyOf(view, this.slot);
    const distance = (slot: PlayerSlot): number => {
      const body = bodyOf(view, slot);
      return Math.abs(body.x - x) + Math.abs(body.y - y) - (slot === this.foe ? LOYALTY : 0);
    };
    this.foe = opponents.reduce((best, slot) => (distance(slot) < distance(best) ? slot : best), opponents[0] ?? this.foe);
  }

  /** Notices new bombs, and what others do to them, some sooner than others. Returns whether there is something to think about. */
  private lookAround(view: MatchState, now: number): boolean {
    const { bombs, players, motion } = view;
    const { memory, slot } = this;
    const ahead = this.plan?.route[this.plan.next]?.tile;
    const reaction = (): number => this.skill.reactionMs * (0.7 + 0.6 * this.random());
    let alarmed = false;
    for (const bomb of bombs) {
      const { id, owner, col, row, detonatesAt } = bomb;
      let entry = memory.get(id);
      if (!entry) memory.set(id, (entry = { known: null, news: bomb, noticeAt: owner === slot ? now : now + reaction(), isMisjudged: this.random() < this.skill.careless }));
      const { news } = entry;
      if (news.col !== col || news.row !== row || news.detonatesAt !== detonatesAt) {
        entry.news = bomb;
        entry.noticeAt = owner === slot ? now : now + reaction();
      }
      // Nobody walks into a bomb without noticing it.
      if (cellIndex(col, row, this.size) === ahead) entry.noticeAt = Math.min(entry.noticeAt, now);
      if (entry.known === entry.news || now < entry.noticeAt) continue;
      entry.known = entry.news;
      alarmed = true;
    }
    for (const id of memory.keys()) if (!bombs.some((bomb) => bomb.id === id)) memory.delete(id);

    const { breathNoticedAt } = this;
    for (const dragon of this.opponentsIn(view)) {
      if (players[dragon].character !== 'dragon') continue;
      if (motion[dragon][8] === 0) breathNoticedAt.delete(dragon);
      else if (!breathNoticedAt.has(dragon)) breathNoticedAt.set(dragon, now + reaction());
      const noticedAt = breathNoticedAt.get(dragon) ?? Infinity;
      if (noticedAt > now - TICK_MS && noticedAt <= now) alarmed = true;
    }

    const isSlowed = motion[slot][9] > 0;
    if (isSlowed !== this.wasSlowed) alarmed = true;
    this.wasSlowed = isSlowed;
    return alarmed;
  }

  private get knownBombs(): BombState[] {
    return [...this.memory.values()].flatMap(({ known, isMisjudged }) => (known && isMisjudged ? { ...known, range: known.range - 1 } : known ?? []));
  }

  private walker(view: MatchState, slot: PlayerSlot, care: number): Walker {
    const { x, y } = bodyOf(view, slot);
    return { slot, x, y, pace: paceOf(view, slot), immuneUntil: view.stats[slot].protectedUntil, care };
  }

  /** What will burn, with these bombs in the arena. */
  private forecast(view: MatchState, bombs: readonly BombState[], more: readonly ComingBreath[] = []): Forecast {
    const now = view.tick * TICK_MS;
    const breaths = breathsIn(view, (slot) => {
      const { x, y } = bodyOf(view, slot);
      return { col: Math.round(x), row: Math.round(y) };
    }).filter(({ owner }) => owner === this.slot || (this.breathNoticedAt.get(owner) ?? Infinity) <= now);
    return new Forecast(view, bombs, this.skill.seesChains, [...breaths, ...more]);
  }

  /** The bomb a player would place on a tile at some time. */
  private bombOf({ stats, rules }: MatchState, slot: PlayerSlot, tile: number, at: number): BombState {
    const { range, specialCharges } = stats[slot];
    const special = specialCharges > 0;
    return {
      id: -1 - slot,
      owner: slot,
      col: this.colOf(tile),
      row: this.rowOf(tile),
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
    if (now >= this.mercyUntil) {
      this.mercyUntil = now + MERCY_MS;
      this.isMerciful = this.random() < skill.mercy;
    }
    const bombs = this.knownBombs;
    const forecast = this.forecast(view, bombs);

    let me = this.walker(view, slot, skill.care);
    let stops = explore(forecast, me, now);
    for (const care of [0, LAST_RESORT]) {
      if (stops.some(isRefuge)) break;
      if (care === LAST_RESORT && this.savesItself(view, bombs, me, stops[0]!, now)) return;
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

    if (this.usesAbility(view, bombs, forecast, me, stops[0]!, now)) return;
    this.choosePlan(view, bombs, forecast, me, stops, now);
    this.takesShortcut(view, bombs, me, now);
  }

  private choosePlan(view: MatchState, bombs: readonly BombState[], forecast: Forecast, me: Walker, stops: readonly Stop[], now: number): void {
    const { skill, slot } = this;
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

  /** Whether a person is in one of these places, or right next to it. Bots do not spare each other. */
  private couldHit(view: MatchState, burned: readonly GridPos[]): boolean {
    return this.opponentsIn(view).some((foe) => {
      if (view.players[foe].isBot) return false;
      const { x, y } = bodyOf(view, foe);
      return burned.some(({ col, row }) => Math.abs(col - x) + Math.abs(row - y) < 1.5);
    });
  }

  private changeMood(): void {
    this.mood = Array.from({ length: this.size.cols * this.size.rows }, () => this.random() * 2 - 1);
  }

  /** Whether someone on a tile can get to safety from these bombs. */
  private hasWayOut(view: MatchState, bombs: readonly BombState[], me: Walker, tile: number, at: number): boolean {
    const there: Walker = { ...me, x: this.colOf(tile), y: this.rowOf(tile) };
    return isRefuge(explore(this.forecast(view, bombs), there, at, isRefuge).at(-1)!);
  }

  /** Whether an opponent could take away the last way out with one more bomb. */
  private canBeLockedIn(view: MatchState, bombs: readonly BombState[], me: Walker, tile: number, at: number): boolean {
    return this.opponentsIn(view).some((foe) => this.canLockIn(view, foe, bombs, me, tile, at));
  }

  private canLockIn(view: MatchState, foe: PlayerSlot, bombs: readonly BombState[], me: Walker, tile: number, at: number): boolean {
    const { activeBombs, maxBombs } = view.stats[foe];
    if (activeBombs >= maxBombs) return false;
    const spots = new Set([0, 1].map((distance) => {
      const { col, row } = tileSoon(view, foe, distance);
      return this.tileOf(col, row);
    }));
    return [...spots].some((spot) => {
      const distance = Math.abs(this.colOf(spot) - this.colOf(tile)) + Math.abs(this.rowOf(spot) - this.rowOf(tile));
      if (distance > MAX_TRAP_DISTANCE || !inBounds(this.colOf(spot), this.rowOf(spot), this.size) || view.map.cells[spot] !== Cell.Floor) return false;
      if (bombs.some(({ col, row }) => cellIndex(col, row, this.size) === spot)) return false;
      return !this.hasWayOut(view, [...bombs, this.bombOf(view, foe, spot, at)], me, tile, at);
    });
  }

  private ideas(view: MatchState, bombs: readonly BombState[], forecast: Forecast, stops: readonly Stop[], now: number): Idea[] {
    const { skill, slot, plan, mood } = this;
    const own = view.stats[slot];
    const { foe } = this;
    // Whoever is to be spared is not chased either.
    const aggression = this.isMerciful && !view.players[foe].isBot ? 0 : skill.aggression;
    const chaser = this.walker(view, foe, 0);
    const foeTile = this.tileOf(chaser.x, chaser.y);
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
        : Math.min(...bombs.filter((bomb) => bomb.owner === slot).map(({ col, row }) => forecast.blockedUntil[cellIndex(col, row, this.size)]!));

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
      const [col, row] = [this.colOf(tile), this.rowOf(tile)];

      const powerUp = view.powerUps.find((each) => each.col === col && each.row === row);
      if (powerUp && !forecast.fires[tile]?.some(({ from }) => from > now && from < at)) {
        const late = (foeAt[tile] ?? Infinity) < at - 100;
        ideas.push({ stop, plantAt: null, score: score(tile, worth(powerUp.kind, own, view, at) * skill.greed * (late ? 0.35 : 1), at, false) });
      }

      const plantAt = Math.max(at, readyAt);
      if (!planted.has(tile) && plantAt + 100 < safe.to && !view.bombs.some((bomb) => bomb.col === col && bomb.row === row)) {
        planted.add(tile);
        const charge = this.bombOf(view, slot, tile, plantAt);
        const burned = blastCells({ col, row, ...blastReach(charge, forecast.world) });
        if (this.isMerciful && this.couldHit(view, burned)) continue;
        let gain = 0;
        let near = Infinity;
        for (const cell of burned) {
          const index = cellIndex(cell.col, cell.row, this.size);
          if (forecast.world.isCrate(cell.col, cell.row)) gain += index === gate ? 1 + 1.5 * aggression : 1;
          near = Math.min(near, Math.abs(cell.col - this.colOf(foeTile)) + Math.abs(cell.row - this.rowOf(foeTile)));
        }
        const idea: Idea = { stop, plantAt, score: score(tile, gain, plantAt, true) };
        if (near <= 1 && plantAt - now < ATTACK_HORIZON) attacks.push({ idea, tile, plantAt, gain: gain + (near === 0 ? 2 : 0.8) * aggression });
        if (gain > 0 || near <= 1) ideas.push(idea);
      }

      if (isRefuge(stop)) ideas.push({ stop, plantAt: null, score: 0.22 * aggression * closeness(tile) - 0.004 * ((at - now) / 1000) });
    }

    attacks.sort((a, b) => a.plantAt - b.plantAt);
    attacks.forEach(({ idea, tile, plantAt, gain }, i) => {
      let threat = 0;
      if (skill.setsTraps && i < MAX_ATTACKS && foeRefuges > 0) {
        const after = this.forecast(view, [...bombs, this.bombOf(view, slot, tile, plantAt)]);
        const left = explore(after, chaser, now).filter(isRefuge).length;
        threat = left === 0 ? 10 : 4 * (1 - left / foeRefuges) ** 2;
      }
      idea.score = score(tile, gain + threat * aggression, plantAt, true);
    });
    return ideas;
  }

  /* ---------------------------------------------------------------- ability */

  /** Everything the ability could do right now, and what would come of it. Nothing while it is not ready, or not thought of. */
  private tricks(view: MatchState, bombs: readonly BombState[], me: Walker, here: Stop, now: number): { trick: Trick; after: Forecast; refuge: Stop | null }[] {
    if (bodyOf(view, this.slot).cooldown > 0 || this.random() >= this.skill.wit) return [];
    return tricksOf(view, this.slot, this.foe, bombs, now)
      .filter(({ delay, me: { immuneUntil = 0 } }) => Math.max(here.safe.to, immuneUntil) >= now + delay)
      .map((trick) => {
        const cells = [...view.map.cells];
        for (const tile of trick.broken) cells[tile] = Cell.Floor;
        const after = this.forecast({ ...view, map: { ...view.map, cells } }, trick.bombs, trick.breath && [trick.breath]);
        const last = explore(after, { ...me, ...trick.me }, now + trick.delay, isRefuge).at(-1)!;
        return { trick, after, refuge: isRefuge(last) ? last : null };
      });
  }

  private use({ dir, delay }: Trick, here: Stop, now: number): true {
    this.trick = dir;
    this.begin(here, false);
    this.thinkAt = now + delay + TICK_MS;
    return true;
  }

  /** Locked in, but not without the ability. */
  private savesItself(view: MatchState, bombs: readonly BombState[], me: Walker, here: Stop, now: number): boolean {
    const [best] = this.tricks(view, bombs, me, here, now)
      .filter(({ refuge }) => refuge)
      .sort((a, b) => a.refuge!.at - b.refuge!.at);
    return best !== undefined && this.use(best.trick, here, now);
  }

  /** Drives an opponent into a corner, or gets something out of a quiet moment. */
  private usesAbility(view: MatchState, bombs: readonly BombState[], forecast: Forecast, me: Walker, here: Stop, now: number): boolean {
    const foe = this.walker(view, this.foe, 0);
    const safe = this.tricks(view, bombs, me, here, now).filter(({ refuge }) => refuge);
    if (safe.length === 0) return false;

    const soon = tileSoon(view, foe.slot);
    const distance = Math.abs(soon.col - Math.round(me.x)) + Math.abs(soon.row - Math.round(me.y));
    const waysOut = (walker: Walker, fires: Forecast): number => explore(fires, walker, now).filter(isRefuge).length;
    const before = waysOut(foe, forecast);
    const { cooldownMs } = view.rules.abilities[view.players[this.slot].character];
    const patience = 1 - Math.min(1, (now - this.readyAt) / (cooldownMs * PATIENCE));
    const limit = ([first, last]: readonly [number, number]): number => last + (first - last) * patience;
    let best: { trick: Trick; worth: number } | null = null;
    for (const { trick, after, refuge } of safe) {
      const left = before > 0 ? waysOut({ ...foe, ...trick.foe }, after) / before : 1;
      const isQuiet = distance > PRIVACY && refuge!.from === null;
      const isInTheWay = trick.foe.pace !== undefined && forecast.fires[cellIndex(soon.col, soon.row, this.size)]?.some(({ from }) => from > now);
      const worth = left <= limit(HARD_PRESSED) ? 10 * (1 - left) : isInTheWay ? 1 : isQuiet && trick.gain >= limit(WORTHWHILE) ? trick.gain : 0;
      if (worth <= (best?.worth ?? 0)) continue;
      const { x, y } = { ...me, ...trick.me };
      if (this.skill.avoidsTraps && this.canBeLockedIn(view, trick.bombs, { ...me, ...trick.me }, this.tileOf(x, y), now + trick.delay)) continue;
      best = { trick, worth };
    }
    return best !== null && this.use(best.trick, here, now);
  }

  /** Gets to the end of a long way sooner. */
  private takesShortcut(view: MatchState, bombs: readonly BombState[], me: Walker, now: number): void {
    const { route, next } = this.plan!;
    const steps = route.length - next;
    if (steps < LONG_WAY) return;
    for (const { trick, refuge } of this.tricks(view, bombs, me, route[0]!, now)) {
      const { pace, x, y } = trick.me;
      const isFaster = pace !== undefined && pace < me.pace;
      const jumpsTo = x !== undefined && y !== undefined && trick.broken.length === 0 ? route.findIndex(({ tile }) => tile === this.tileOf(x, y)) : -1;
      if (!refuge || (!isFaster && jumpsTo - next + 1 < LONG_WAY)) continue;
      this.trick = trick.dir;
      if (!isFaster) this.thinkAt = now;
      return;
    }
  }

  /** How far every tile is from the opponent, counting crates as a detour. */
  private wayTo({ world, paths }: Forecast, target: number): number[] {
    const way: number[] = new Array(paths.links.length).fill(Infinity);
    way[target] = 0;
    let edge = [target];
    while (edge.length > 0) {
      const further: number[] = [];
      for (const tile of edge) {
        for (const { tile: next } of paths.links[tile]!) {
          if (world.isWall(this.colOf(next), this.rowOf(next))) continue;
          const cost = way[tile]! + (world.isCrate(this.colOf(next), this.rowOf(next)) ? CRATE_DETOUR : 1);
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
  private firstCrate({ world, paths }: Forecast, way: readonly number[], from: number): number | null {
    let tile = from;
    while (way[tile]! > 0) {
      const next = paths.links[tile]!.reduce((best, each) => (way[each.tile]! < way[best]! ? each.tile : best), tile);
      if (next === tile) return null;
      tile = next;
      if (world.isCrate(this.colOf(tile), this.rowOf(tile))) return tile;
    }
    return null;
  }

  /* ----------------------------------------------------------------- acting */

  private follow(view: MatchState, now: number): Press {
    const plan = this.plan!;
    const { route } = plan;
    const me = this.walker(view, this.slot, this.skill.care);
    const here = this.tileOf(me.x, me.y);
    const { links, toll } = pathsOf(view.map, view.rules);
    const pace = me.pace * toll[here]!;
    while (route[plan.next]?.tile === here) plan.next++;

    const step = route[plan.next];
    if (step) {
      if (now + offCentre(me) * pace + TICK_MS / 2 < step.leaveAt) return this.standStill(me, pace);
      const link = links[here]!.find(({ tile }) => tile === step.tile);
      return { ...NOTHING, dir: link?.dir ?? direction(here, step.tile, this.size) };
    }
    if (!plan.plants) return this.standStill(me, pace);

    const { activeBombs, maxBombs } = view.stats[this.slot];
    if (activeBombs >= maxBombs || view.bombs.some(({ col, row }) => cellIndex(col, row, this.size) === here)) return this.standStill(me, pace);
    if (offCentre(me) > BOMB_PRECISION) return this.standStill(me, pace);
    const bomb = this.bombOf(view, this.slot, here, now);
    const after = this.forecast(view, [...this.knownBombs, bomb]);
    const isSafe = isRefuge(explore(after, me, now, isRefuge).at(-1)!);
    const isUnkind = this.isMerciful && this.couldHit(view, blastCells({ ...bomb, ...blastReach(bomb, after.world) }));
    this.thinkAt = now;
    if (isUnkind || !isSafe) {
      // Something has changed on the way here.
      plan.plants = false;
      return this.standStill(me, pace);
    }
    this.changeMood();
    this.isTired = true;
    return { ...NOTHING, bomb: true };
  }

  /** Stops, but not half way between two tiles. */
  private standStill(me: Walker, pace: number): Press {
    if (offCentre(me) <= TICK_MS / pace) return NOTHING;
    const [dx, dy] = [Math.round(me.x) - me.x, Math.round(me.y) - me.y];
    const dir = dx !== 0 ? (dx > 0 ? Dir.Right : Dir.Left) : dy > 0 ? Dir.Down : Dir.Up;
    return { ...NOTHING, dir };
  }
}
