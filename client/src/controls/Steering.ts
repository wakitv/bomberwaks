import { Dir } from '@bomberwaks/shared';

export interface Wanted {
  dir: Dir;
  alt: Dir;
}

/** Clockwise, seen from above. Each one is a quarter turn to the right of the one before. */
const COMPASS = [Dir.Up, Dir.Right, Dir.Down, Dir.Left] as const;
const QUARTER = Math.PI / 2;
/** From this angle on, someone who looks around has turned. A little more than half of a quarter, so that it does not flicker. */
const TURNED = QUARTER * 0.56;
/** From this angle on, walking on means the way they look towards as well. */
const SLANT = 0.35;
/** How quickly the view turns, per second. */
const TURN_RATE = 11;

const isTurn = (key: Dir): boolean => key === Dir.Left || key === Dir.Right;
const placeOf = (dir: Dir): number => COMPASS.indexOf(dir as (typeof COMPASS)[number]);
/** A direction as seen by someone who looks that way: Right is on the right of them. */
export const seenFrom = (heading: Dir, dir: Dir): Dir => (dir === Dir.None ? Dir.None : COMPASS[(placeOf(heading) + placeOf(dir)) % 4]!);
/** The angle of a camera that looks into a direction. */
export const yawOf = (dir: Dir): number => -placeOf(dir) * QUARTER;

/** So long a short press on left or right is remembered, for the next corner on that side. */
const REMEMBERED_MS = 450;
/** Whoever lets go of forward this shortly before a turn is still walking. */
const STILL_WALKING_MS = 250;

/**
 * Turns what the keys mean to someone inside the arena into directions on the map.
 *
 * Forward is wherever they look. Left and right turn at the next corner, once for each
 * press, and until there the player walks on instead of running into the wall. The view
 * follows as soon as they have gone around the corner. Back walks backwards.
 */
export class Steering {
  /** Where forward is. */
  heading: Dir = Dir.Up;
  /** How far they look aside from there while they drag, in radians. */
  private aside = 0;
  private isLooking = false;
  /** The view on its way to the heading. */
  private yaw = 0;
  /** What left, right and back meant when they were pressed. The view turns in the meantime. */
  private readonly pressed = new Map<Dir, Dir>();
  /** The latest directions that somebody asked for, and by which key. */
  private asked: { key: Dir; dir: Dir }[] = [];
  /** A turn whose key was let go before the corner. */
  private planned: { key: Dir; dir: Dir; until: number } | null = null;
  /** The latest walk forward or back. */
  private walk: { key: Dir; dir: Dir; at: number } | null = null;
  /** Where to go on until the corner, with nothing but left or right pressed. */
  private along: { key: Dir; dir: Dir } | null = null;

  reset(heading: Dir): void {
    this.heading = heading;
    this.yaw = yawOf(heading);
    this.aside = 0;
    this.isLooking = false;
    this.pressed.clear();
    this.asked = [];
    this.planned = this.walk = this.along = null;
  }

  /** What was pressed, as directions on the map. `now` is in milliseconds. */
  toMap({ dir, alt }: Wanted, now: number): Wanted {
    this.notePresses(dir, alt, now);
    if (dir === Dir.None) return { dir, alt: dir };
    const mean = (key: Dir): { key: Dir; dir: Dir } => ({ key, dir: this.pressed.get(key) ?? seenFrom(this.heading, key) });
    let [first, second] = [mean(dir), alt === Dir.None ? null : mean(alt)];
    const walking = [first, second].find((each) => each && !isTurn(each.key));
    if (walking) this.walk = { ...walking, at: now };
    if (!second && !walking) second = this.along;
    else if (!second && this.planned) [first, second] = [this.planned, first];
    this.asked = second ? [first, second] : [first];
    // Someone who walks on while they look around takes the next way on that side.
    if (dir === Dir.Up && !second && Math.abs(this.aside) > SLANT) {
      return { dir: first.dir, alt: seenFrom(this.heading, this.aside > 0 ? Dir.Left : Dir.Right) };
    }
    return { dir: first.dir, alt: !second || second.dir === first.dir ? Dir.None : second.dir };
  }

  /** Remembers what the keys mean from the moment they are pressed. */
  private notePresses(dir: Dir, alt: Dir, now: number): void {
    for (const key of [Dir.Left, Dir.Right, Dir.Down]) {
      const before = this.pressed.get(key);
      if (key === dir || key === alt) {
        if (before !== undefined) continue;
        this.pressed.set(key, seenFrom(this.heading, key));
        if (!isTurn(key)) continue;
        this.planned = null;
        this.along = this.walk && now - this.walk.at < STILL_WALKING_MS ? this.walk : null;
      } else if (before !== undefined) {
        this.pressed.delete(key);
        if (isTurn(key)) this.planned = { key, dir: before, until: now + REMEMBERED_MS };
      }
    }
    if (dir === Dir.None || (this.planned && (now > this.planned.until || this.planned.dir === this.heading))) this.planned = null;
    // Around the corner, there is nothing left to walk along.
    if (this.along && [...this.pressed].some(([key, meant]) => isTurn(key) && meant === this.heading)) this.along = null;
  }

  /** The player faces this way now. If they have turned there, the view follows. */
  follow(facing: Dir): void {
    if (facing === this.heading || this.isLooking) return;
    // Nobody looks behind them just because they take a step back.
    if (this.asked.some(({ key, dir }) => dir === facing && key !== Dir.Down)) {
      this.heading = facing;
      // Whoever backs around a corner goes on from there, and not back to where they came from.
      if (this.pressed.has(Dir.Down)) this.pressed.set(Dir.Down, facing);
    }
  }

  /** Looks around by an angle, to the left if it is positive. */
  look(angle: number): void {
    this.isLooking = true;
    this.aside += angle;
    while (Math.abs(this.aside) > TURNED) {
      const side = Math.sign(this.aside);
      this.heading = seenFrom(this.heading, side > 0 ? Dir.Left : Dir.Right);
      // The picture stays where it is. Only what is ahead has changed.
      this.aside -= side * QUARTER;
      this.yaw += side * QUARTER;
      this.asked = [];
    }
  }

  /** From here on, the view returns to what is ahead. */
  stopLooking(): void {
    this.isLooking = false;
  }

  /** Where the view points, as the angle of the camera. */
  update(dt: number): number {
    const rest = Math.exp(-TURN_RATE * dt);
    // The shorter way around.
    const gap = Math.atan2(Math.sin(yawOf(this.heading) - this.yaw), Math.cos(yawOf(this.heading) - this.yaw));
    this.yaw += gap * (1 - rest);
    if (!this.isLooking) this.aside *= rest;
    return this.yaw + this.aside;
  }
}
