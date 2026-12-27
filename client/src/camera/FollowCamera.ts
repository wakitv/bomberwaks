import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { MODES, type GridSize } from '@bomberwaks/shared';
import { damp } from '../game/Character';

const PITCH = MathUtils.degToRad(57);
const FOV = 36;
/** How much of the surroundings belongs in the picture, in tiles beyond the outer rows. */
const MARGIN_SIDE = 1;
const MARGIN_BOTTOM = 1.3;
/** More at the top, so a player in the last row fits in with their name tag. */
const MARGIN_TOP = 2;
/** Tiles never get narrower than this, in pixels, even if that hides a part of the arena. */
export const SMALLEST_TILE = 30;
/** Up to this width, seeing every column matters less than larger tiles. Every row still has to fit. */
const COMFORTABLE_TILE = 38;
/** How far the view leans towards the player when it shows the whole arena, in tiles. */
const LEAN = 0.35;

/** What lies on top of the picture, measured from the edges of the page in pixels. */
export interface Covered {
  top: number;
  bottom: number;
  /** On the left and on the right. */
  side: number;
}

/**
 * Looks down at the arena from the front. It shows everything if there is room.
 * On phones it comes closer and follows one player instead.
 */
export class FollowCamera {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 260);
  /** Turned off by the "camera shake" setting. */
  shakeEnabled = true;
  private readonly focus = new Vector3();
  private readonly target = new Vector3();
  private readonly point = new Vector3();
  private readonly page = { width: 1, height: 1 };
  private arena: GridSize = MODES.duel;
  private distance = 20;
  /** Where to look while the player is in the middle, and how far to go with them. */
  private middle = 0;
  private range = { x: 0, z: 0 };
  private trauma = 0;
  private time = Math.random() * 100;

  setView(width: number, height: number, covered: Covered, arena: GridSize): void {
    const { camera } = this;
    this.arena = arena;
    Object.assign(this.page, { width, height });
    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    const half = Math.tan(MathUtils.degToRad(FOV) / 2);
    const tilt = Math.cos(PITCH);
    // Where a line of sight meets the ground, seen from a distance of 1.
    const ground = (angle: number): number => tilt - Math.sin(PITCH) / Math.tan(PITCH - angle);
    const top = ground(Math.atan(half * (1 - (2 * covered.top) / height)));
    const bottom = ground(-Math.atan(half * (1 - (2 * covered.bottom) / height)));
    const centre = (top + bottom) / 2;
    const side = half * camera.aspect * (1 - (2 * covered.side) / width);

    const deep = arena.rows + MARGIN_TOP + MARGIN_BOTTOM;
    const wide = arena.cols / 2 + MARGIN_SIDE;
    // The outer edge of the front wall is closer than the point in the middle of the view. No other part of the arena looks this wide.
    const closer = tilt * (arena.rows / 2 + 0.85 + (MARGIN_TOP - MARGIN_BOTTOM) / 2);
    const forRows = deep / (bottom - top);
    const forColumns = (wide / side + closer) / (1 - tilt * centre);
    const forTile = (pixels: number): number => height / (2 * half * pixels);
    this.distance = Math.min(Math.max(forRows, forColumns), Math.max(forRows, forTile(COMFORTABLE_TILE)), forTile(SMALLEST_TILE));

    const toFront = this.distance * (1 - tilt * centre) - closer;
    this.range = {
      x: Math.max(LEAN, wide - toFront * side),
      z: Math.max(LEAN, (deep - this.distance * (bottom - top)) / 2),
    };
    this.middle = (MARGIN_BOTTOM - MARGIN_TOP) / 2 - this.distance * centre;
  }

  /** Sets which player position to follow. The camera glides there. */
  follow(x: number, z: number): void {
    const { cols, rows } = this.arena;
    // A player at a wall sees up to the edge of the picture's surroundings, but not beyond.
    this.target.set((x / (cols / 2 - 0.5)) * this.range.x, 0, this.middle + (z / (rows / 2 - 0.5)) * this.range.z);
  }

  /** Where a point in the world appears on the page, in pixels. It may be outside. */
  locate(x: number, y: number, z: number): { x: number; y: number } {
    const at = this.point.set(x, y, z).project(this.camera);
    return { x: ((at.x + 1) / 2) * this.page.width, y: ((1 - at.y) / 2) * this.page.height };
  }

  /** Jumps to the target without gliding. */
  snap(): void {
    this.focus.copy(this.target);
  }

  /** `strength` from 0 to 1. Several shakes add up, but never beyond 1. */
  shake(strength: number): void {
    this.trauma = Math.min(1, this.trauma + strength);
  }

  update(dt: number): void {
    this.time += dt;
    this.focus.x = damp(this.focus.x, this.target.x, 5.5, dt);
    this.focus.z = damp(this.focus.z, this.target.z, 5.5, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.9);

    const { camera, focus } = this;
    camera.position.set(
      focus.x,
      Math.sin(PITCH) * this.distance,
      focus.z + Math.cos(PITCH) * this.distance,
    );
    camera.rotation.set(-PITCH, 0, 0);
    if (this.trauma > 0 && this.shakeEnabled) {
      const power = this.trauma * this.trauma;
      const wobble = (speed: number, seed: number) =>
        Math.sin(this.time * speed + seed) * 0.6 + Math.sin(this.time * speed * 1.71 + seed * 2.3) * 0.4;
      camera.position.x += wobble(47, 1) * 0.34 * power;
      camera.position.y += wobble(53, 5) * 0.3 * power;
      camera.rotation.z = wobble(41, 9) * 0.02 * power;
    }
    camera.updateMatrixWorld();
  }
}
