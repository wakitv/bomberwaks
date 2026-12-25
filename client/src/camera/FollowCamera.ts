import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { GRID_COLS, GRID_ROWS } from '@bomberwaks/shared';
import { damp } from '../game/Character';

const PITCH = MathUtils.degToRad(57);
const FOV = 36;
/** Tiles that must fit across and down the view, whatever its shape. */
export const MIN_ACROSS = 9.2;
const MIN_DOWN = 7.8;
/** How far past the arena's edge the view may look, in tiles. */
const MARGIN_SIDE = 1.5;
const MARGIN_BOTTOM = 1.3;
/** More at the top, so a player in the last row fits in with their name tag. */
const MARGIN_TOP = 2;

/** Follows one player from above and behind. Each viewport has its own. */
export class FollowCamera {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 260);
  /** Turned off by the "camera shake" setting. */
  shakeEnabled = true;
  private readonly focus = new Vector3();
  private readonly target = new Vector3();
  private distance = 14;
  private limitX = 0;
  private nearZ = 0;
  private farZ = 0;
  private headroom = 0;
  private across = 0;
  private trauma = 0;
  private time = Math.random() * 100;

  /**
   * `headroom` is the share of the view's height that a panel covers at the top.
   * `across` is how many tiles should fit side by side.
   */
  setView(aspect: number, headroom: number, across = MIN_ACROSS): void {
    if (aspect === this.camera.aspect && headroom === this.headroom && across === this.across) return;
    this.camera.aspect = aspect;
    this.headroom = headroom;
    this.across = across;
    this.camera.updateProjectionMatrix();
    const half = Math.tan(MathUtils.degToRad(FOV) / 2);
    const down = MIN_DOWN / (1 - headroom);
    this.distance = Math.max(across / (2 * half * aspect), (down * Math.sin(PITCH)) / (2 * half));
    this.limitX = Math.max(0, GRID_COLS / 2 + MARGIN_SIDE - this.distance * half * aspect);

    // Where the lines of sight at the top and bottom of the free area meet the ground.
    const reach = (angle: number): number =>
      this.distance * (Math.cos(PITCH) - Math.sin(PITCH) / Math.tan(PITCH - angle));
    this.farZ = -(GRID_ROWS / 2 + MARGIN_TOP) - reach(Math.atan(half * (1 - 2 * headroom)));
    this.nearZ = GRID_ROWS / 2 + MARGIN_BOTTOM - reach(-Math.atan(half));
    // Everything fits: stay in the middle.
    if (this.farZ > this.nearZ) this.farZ = this.nearZ = (this.farZ + this.nearZ) / 2;
  }

  /** Sets where to look. The camera glides there, but stays over the arena. */
  follow(x: number, z: number): void {
    this.target.set(
      MathUtils.clamp(x, -this.limitX, this.limitX),
      0,
      MathUtils.clamp(z, this.farZ, this.nearZ),
    );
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
