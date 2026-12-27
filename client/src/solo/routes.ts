import { ARM_DIRS, DIR_DELTA, GRID_COLS, GRID_ROWS, cellIndex, inBounds, type PlayerSlot } from '@bomberwaks/shared';
import type { Forecast, Heat, Span } from './Forecast';

/** Someone who wants to get through the arena unharmed. */
export interface Walker {
  slot: PlayerSlot;
  x: number;
  y: number;
  /** Milliseconds per tile. */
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

/** The tiles next to each tile. */
export const NEIGHBOURS: readonly (readonly number[])[] = Array.from({ length: GRID_COLS * GRID_ROWS }, (_, tile) => {
  const col = tile % GRID_COLS;
  const row = Math.floor(tile / GRID_COLS);
  return ARM_DIRS.map((dir) => ({ col: col + DIR_DELTA[dir].dx, row: row + DIR_DELTA[dir].dy }))
    .filter((next) => inBounds(next.col, next.row))
    .map((next) => cellIndex(next.col, next.row));
});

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
function safeStay({ fires }: Forecast, tile: number, walker: Walker, now: number): Span {
  const { care, immuneUntil, pace } = walker;
  const fire = fires[tile]?.find((each) => each.to > now && !isHarmless(each, walker));
  if (!fire) return { from: now, to: Infinity };
  // Even in the middle of a fire there has to be time to leave.
  return { from: now, to: Math.max(now + pace, Math.max(fire.from, immuneUntil) - care) };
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
  const half = pace / 2;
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
  const here = cellIndex(col, row);
  const toMiddle = offset * pace;
  const start: Stop = { tile: here, safe: safeStay(forecast, here, walker, now), at: now + toMiddle, walk: toMiddle, from: null, leaveAt: now };
  add(start);
  if (offset > 0) {
    // Between two tiles, going on is as good as going back.
    const ahead = cellIndex(col + Math.sign(x - col), row + Math.sign(y - row));
    const enterAt = now + (0.5 - offset) * pace;
    const safe = spansOn(ahead).find(({ from, to }) => from <= enterAt && enterAt + half <= to);
    if (safe && enterAt <= start.safe.to) add({ tile: ahead, safe, at: enterAt + half, walk: pace - toMiddle, from: start, leaveAt: now });
  }

  const seen = new Set<Span>();
  const stops: Stop[] = [];
  for (let stop = queue.pop(); stop; stop = queue.pop()) {
    if (seen.has(stop.safe)) continue;
    seen.add(stop.safe);
    stops.push(stop);
    if (enough?.(stop)) break;
    for (const tile of NEIGHBOURS[stop.tile]!) {
      for (const safe of spansOn(tile)) {
        // A player counts as being on the next tile from half way on.
        const leaveAt = Math.max(stop.at, safe.from - half);
        if (leaveAt + half > stop.safe.to) break;
        if (leaveAt + pace > safe.to || seen.has(safe)) continue;
        add({ tile, safe, at: leaveAt + pace, walk: stop.walk + pace, from: stop, leaveAt });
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
