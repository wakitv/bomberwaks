import { ARM_DIRS, DIR_DELTA, cellIndex, groundFactor, inBounds, terrainOf, tileOfIndex, type Dir, type GameRules, type MapData, type PlayerSlot } from '@bomberwaks/shared';
import type { Forecast, Heat, Span } from './Forecast';

/** Someone who wants to get through the arena unharmed. */
export interface Walker {
  slot: PlayerSlot;
  x: number;
  y: number;
  /** Milliseconds per tile, on a plain floor. */
  pace: number;
  /** Fire does no harm before this time. */
  immuneUntil: number;
  /** How far to stay away from fire, in milliseconds. */
  care: number;
}

/** A tile on a route, and when to be there. */
export interface Stop {
  tile: number;
  /** How long the tile stays safe. */
  safe: Span;
  /** Arrival in the middle of the tile. */
  at: number;
  /** Time spent walking to get here. */
  walk: number;
  /** The stop before this one, and when to leave it. */
  from: Stop | null;
  leaveAt: number;
}

/** What it is like to walk through an arena, apart from everything that can change. */
export interface Paths {
  /** The tiles next to each tile, and which way they are. In front of a tunnel, that includes the other end. */
  links: readonly (readonly { tile: number; dir: Dir }[])[];
  /** How much longer than on a plain floor it takes to cross each tile. */
  toll: readonly number[];
}

/** By the tunnels of an arena, because every copy of a map has the same ones. */
const known = new WeakMap<MapData['tunnels'], Paths>();

export function pathsOf(map: MapData, rules: GameRules): Paths {
  let paths = known.get(map.tunnels);
  if (!paths) {
    const { passage } = terrainOf(map);
    const links = map.cells.map((_, tile) => {
      const { col, row } = tileOfIndex(tile, map);
      return ARM_DIRS.flatMap((dir) => {
        const [x, y] = [col + DIR_DELTA[dir].dx, row + DIR_DELTA[dir].dy];
        const next = inBounds(x, y, map) ? { col: x, row: y } : passage(x, y);
        return next ? [{ tile: cellIndex(next.col, next.row, map), dir }] : [];
      });
    });
    paths = { links, toll: map.ground.map((ground) => 1 / groundFactor(ground, rules)) };
    known.set(map.tunnels, paths);
  }
  return paths;
}

/** A stop where no known bomb will ever do harm. */
export const isRefuge = ({ safe }: Stop): boolean => safe.to === Infinity;

const isHarmless = ({ to, spares }: Heat, { slot, immuneUntil }: Walker): boolean => to <= immuneUntil || spares === slot;

/** The stretches of time in which a tile can be entered and stood on. */
function safeSpans({ fires, blockedUntil }: Forecast, tile: number, walker: Walker): Span[] {
  const { care, immuneUntil } = walker;
  let from = blockedUntil[tile]!;
  if (from === Infinity) return [];
  const spans: Span[] = [];
  for (const fire of fires[tile] ?? []) {
    if (isHarmless(fire, walker)) continue;
    const until = Math.max(fire.from, immuneUntil) - care;
    if (until > from) spans.push({ from, to: until });
    from = Math.max(from, fire.to + care);
  }
  spans.push({ from, to: Infinity });
  return spans;
}

/** How long someone can stay where they are, even on top of a bomb. */
function safeStay({ fires, paths }: Forecast, tile: number, walker: Walker, now: number): Span {
  const { care, immuneUntil, pace } = walker;
  const fire = fires[tile]?.find((each) => each.to > now && !isHarmless(each, walker));
  if (!fire) return { from: now, to: Infinity };
  // Even in the middle of a fire there has to be time to leave.
  return { from: now, to: Math.max(now + pace * paths.toll[tile]!, Math.max(fire.from, immuneUntil) - care) };
}

/**
 * Finds every tile that can be reached without getting burned, in order of
 * arrival, including those that first need a wait for a fire to go out.
 *
 * A tile that burns for a while is safe before and after, so it can appear once
 * for each of these stretches. Arriving early in a stretch is never worse than
 * arriving late, because it is always possible to wait. That is why the first
 * arrival in each stretch is all that has to be looked at.
 *
 * Of two routes that arrive at the same time, the one with less walking wins. So
 * someone who has started to walk one way is never sent back for the other.
 *
 * Stops as soon as `enough` accepts a stop, which is then the last one returned.
 */
export function explore(forecast: Forecast, walker: Walker, now: number, enough?: (stop: Stop) => boolean): Stop[] {
  const { x, y, pace } = walker;
  const { size, paths } = forecast;
  /** How long it takes from the middle of a tile to its edge. */
  const half = (tile: number): number => (pace * paths.toll[tile]!) / 2;
  const spans: Span[][] = [];
  const spansOn = (tile: number): Span[] => (spans[tile] ??= safeSpans(forecast, tile, walker));

  // The latest arrival comes first, so the next one to look at is at the end.
  const queue: Stop[] = [];
  const isBefore = (a: Stop, b: Stop): boolean => a.at < b.at || (a.at === b.at && a.walk <= b.walk);
  const add = (stop: Stop): void => {
    let i = queue.length;
    while (i > 0 && isBefore(queue[i - 1]!, stop)) i--;
    queue.splice(i, 0, stop);
  };

  const col = Math.round(x);
  const row = Math.round(y);
  const offset = Math.abs(x - col) + Math.abs(y - row);
  const here = cellIndex(col, row, size);
  const toMiddle = offset * 2 * half(here);
  const start: Stop = { tile: here, safe: safeStay(forecast, here, walker, now), at: now + toMiddle, walk: toMiddle, from: null, leaveAt: now };
  add(start);
  if (offset > 0) {
    // Between two tiles, going on is as good as going back.
    const { dx, dy } = { dx: Math.sign(x - col), dy: Math.sign(y - row) };
    const ahead = paths.links[here]!.find(({ dir }) => DIR_DELTA[dir].dx === dx && DIR_DELTA[dir].dy === dy)!.tile;
    const enterAt = now + (1 - 2 * offset) * half(here);
    const at = enterAt + half(ahead);
    const safe = spansOn(ahead).find(({ from, to }) => from <= enterAt && at <= to);
    if (safe && enterAt <= start.safe.to) add({ tile: ahead, safe, at, walk: at - now, from: start, leaveAt: now });
  }

  const seen = new Set<Span>();
  const stops: Stop[] = [];
  for (let stop = queue.pop(); stop; stop = queue.pop()) {
    if (seen.has(stop.safe)) continue;
    seen.add(stop.safe);
    stops.push(stop);
    if (enough?.(stop)) break;
    const out = half(stop.tile);
    for (const { tile } of paths.links[stop.tile]!) {
      const step = out + half(tile);
      for (const safe of spansOn(tile)) {
        // A player counts as being on the next tile from half way on.
        const leaveAt = Math.max(stop.at, safe.from - out);
        if (leaveAt + out > stop.safe.to) break;
        if (leaveAt + step > safe.to || seen.has(safe)) continue;
        add({ tile, safe, at: leaveAt + step, walk: stop.walk + step, from: stop, leaveAt });
      }
    }
  }
  return stops;
}

/** All stops on the way to this one, beginning with the tile the walker is on. */
export function routeTo(stop: Stop): Stop[] {
  const route: Stop[] = [];
  for (let step: Stop | null = stop; step; step = step.from) route.unshift(step);
  return route;
}
