import { Euler, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { GridSize } from '@bomberwaks/shared';
import { FollowCamera, type Covered } from './FollowCamera';

/**
 * 'above' looks down at the arena. 'eyes' is what the player sees themselves.
 * 'behind' stands behind the player and shows them, too: when the match is decided.
 */
export type Shot = 'above' | 'eyes' | 'behind';

/** Clearly higher than the blocks, so that the ways behind them can be seen. */
const EYE_HEIGHT = 1.5;
/** So far behind the middle of the tile that the ways to the left and to the right are in the picture. */
const EYE_BACK = 0.8;
const EYE_PITCH = -0.36;
/** How much is in the picture from top to bottom, in degrees, and how much there has to be from left to right. */
const EYE_FOV = 66;
const EYE_WIDTH = 66;
const WIDEST = 92;
const BEHIND = { back: 2.7, height: 2.35, pitch: -0.52, fov: 58 };
/** Bobbing up and down, once for each step. */
const STEP_HEIGHT = 0.022;
const STEPS_PER_TILE = 1.6;
/** So close to the camera, a character would only be in the way. */
const TOO_CLOSE = 1.3;

interface Pose {
  readonly position: Vector3;
  readonly turn: Quaternion;
  fov: number;
}

const pose = (): Pose => ({ position: new Vector3(), turn: new Quaternion(), fov: 60 });

/** The camera of a match. It goes from one kind of shot to the next without a cut. */
export class MatchCamera {
  readonly camera = new PerspectiveCamera(60, 1, 0.5, 260);
  private readonly above = new FollowCamera();
  private readonly page = { width: 1, height: 1 };
  private readonly at = new Vector3();
  private readonly point = new Vector3();
  private shot: Shot = 'above';
  /** The picture from which it glides to the current shot, and how far it has come. */
  private readonly from = pose();
  private readonly to = pose();
  private progress = 1;
  private duration = 1;
  private yaw = 0;
  private walked = 0;
  private trauma = 0;
  private time = Math.random() * 100;

  /** Turned off by the "camera shake" setting. */
  set shakeEnabled(enabled: boolean) {
    this.above.shakeEnabled = enabled;
  }

  get current(): Shot {
    return this.shot;
  }

  setView(width: number, height: number, covered: Covered, arena: GridSize): void {
    Object.assign(this.page, { width, height });
    this.above.setView(width, height, covered, arena);
    this.camera.aspect = width / height;
  }

  /** Glides to another kind of shot. */
  show(shot: Shot, seconds: number): void {
    if (shot === this.shot) return;
    this.shot = shot;
    this.from.position.copy(this.camera.position);
    this.from.turn.copy(this.camera.quaternion);
    this.from.fov = this.camera.fov;
    this.progress = seconds > 0 ? 0 : 1;
    this.duration = seconds;
  }

  /** Sets which player to follow. */
  follow(x: number, z: number): void {
    this.above.follow(x, z);
    const step = Math.hypot(x - this.at.x, z - this.at.z);
    // Jumps and tunnels are no steps.
    if (step < 1) this.walked += step;
    this.at.set(x, 0, z);
  }

  /** Which way the player looks, as an angle. Zero is up on the map, and it grows to the left. */
  lookTo(yaw: number): void {
    this.yaw = yaw;
  }

  get lookingTo(): number {
    return this.yaw;
  }

  /** Jumps to the target without gliding. */
  snap(): void {
    this.above.snap();
    this.progress = 1;
  }

  /** `strength` from 0 to 1. Several shakes add up, but never beyond 1. */
  shake(strength: number): void {
    this.above.shake(strength);
    this.trauma = Math.min(1, this.trauma + strength);
  }

  /** Whether a character at this place would fill the picture from the inside. */
  isInside(x: number, z: number): boolean {
    const { position } = this.camera;
    return Math.hypot(position.x - x, position.y - 0.8, position.z - z) < TOO_CLOSE;
  }

  /**
   * Where a point in the world appears on the page, in pixels. It may be outside.
   * Whatever is behind the camera is far out on the side where it is closer to turn.
   */
  locate(x: number, y: number, z: number): { x: number; y: number } {
    const { width, height } = this.page;
    const at = this.point.set(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
    if (at.z > -0.05) return { x: at.x < 0 ? -width : 2 * width, y: height / 2 };
    at.applyMatrix4(this.camera.projectionMatrix);
    return { x: ((at.x + 1) / 2) * width, y: ((1 - at.y) / 2) * height };
  }

  update(dt: number): void {
    const { camera, above, to, from } = this;
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    above.update(dt);
    this.aim(to);
    this.progress = Math.min(1, this.progress + dt / this.duration);
    const share = MathUtils.smootherstep(this.progress, 0, 1);
    camera.position.lerpVectors(from.position, to.position, share);
    camera.quaternion.slerpQuaternions(from.turn, to.turn, share);
    camera.fov = MathUtils.lerp(from.fov, to.fov, share);
    // From above, nothing is close, and distances can be told apart better.
    camera.near = this.shot === 'above' && this.progress === 1 ? 0.5 : 0.06;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  /** Where the current shot is taken from. */
  private aim(shot: Pose): void {
    const { at, yaw, above, camera } = this;
    if (this.shot === 'above') {
      shot.position.copy(above.camera.position);
      shot.turn.copy(above.camera.quaternion);
      shot.fov = above.camera.fov;
      return;
    }
    const isInside = this.shot === 'eyes';
    const back = isInside ? EYE_BACK : BEHIND.back;
    const bob = isInside ? Math.abs(Math.sin(this.walked * Math.PI * STEPS_PER_TILE)) * STEP_HEIGHT : 0;
    shot.position.set(at.x + Math.sin(yaw) * back, (isInside ? EYE_HEIGHT : BEHIND.height) + bob, at.z + Math.cos(yaw) * back);
    const wobble = above.shakeEnabled ? this.trauma * this.trauma : 0;
    const wave = (speed: number, seed: number): number => (Math.sin(this.time * speed + seed) * 0.6 + Math.sin(this.time * speed * 1.71 + seed * 2.3) * 0.4) * wobble;
    shot.position.y += wave(53, 5) * 0.05;
    shot.turn.setFromEuler(new Euler((isInside ? EYE_PITCH : BEHIND.pitch) + wave(47, 1) * 0.025, yaw + wave(43, 3) * 0.02, wave(41, 9) * 0.03, 'YXZ'));
    // An upright phone sees more from top to bottom, so that there is enough from left to right.
    const wide = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(EYE_WIDTH / 2)) / camera.aspect));
    shot.fov = Math.min(WIDEST, Math.max(isInside ? EYE_FOV : BEHIND.fov, wide));
  }
}
