import { Color, Group, MeshStandardMaterial, type Mesh } from 'three';
import { Dir, type PlayerSlot } from '@bomberwaks/shared';
import { BODY_CENTER, buildCharacter, type CharacterRig } from './characterModels';

export type Mood = 'play' | 'victory' | 'defeat';

const YAW: Record<Dir, number> = {
  [Dir.None]: 0,
  [Dir.Down]: 0,
  [Dir.Right]: Math.PI / 2,
  [Dir.Up]: Math.PI,
  [Dir.Left]: -Math.PI / 2,
};

const PLACE_SECONDS = 0.32;
const HURT_SECONDS = 0.55;
const FALL_SECONDS = 0.75;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
/** Moves a value towards a target at a rate that does not depend on the frame rate. */
export const damp = (value: number, target: number, rate: number, dt: number): number =>
  target + (value - target) * Math.exp(-rate * dt);

/** A character model and all of its animation. Every pose is computed, none are recorded. */
export class Character {
  readonly root = new Group();
  mood: Mood = 'play';
  private readonly rig: CharacterRig;
  private readonly material: MeshStandardMaterial;
  private readonly flash = new Color(0xffffff);

  private time = Math.random() * 10;
  private yaw = 0;
  private targetYaw = 0;
  private stride = 0;
  private walk = 0;
  private place = Infinity;
  private hurt = Infinity;
  private fall: number | null = null;
  private nextBlink = 2;
  private blink = Infinity;
  private flicker = false;

  constructor(readonly slot: PlayerSlot) {
    this.material = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.58,
      emissive: 0xffffff,
      emissiveIntensity: 0,
    });
    this.rig = buildCharacter(slot, this.material);
    this.root.add(this.rig.body);
  }

  face(dir: Dir, instantly = false): void {
    if (dir !== Dir.None) this.turnTo(YAW[dir], instantly);
  }

  turnTo(yaw: number, instantly = false): void {
    this.targetYaw = yaw;
    if (instantly) this.yaw = yaw;
  }

  playPlace(): void {
    this.place = 0;
  }

  playHurt(): void {
    this.hurt = 0;
  }

  playEliminated(): void {
    this.fall ??= 0;
  }

  /** Back on their feet, for a new match. */
  reset(): void {
    this.mood = 'play';
    this.fall = null;
    this.place = this.hurt = Infinity;
    this.walk = 0;
    this.flicker = false;
  }

  /** Flashes while the player cannot be hurt. Never hides them, so both players can keep track. */
  setFlicker(on: boolean): void {
    this.flicker = on;
  }

  setShadows(on: boolean): void {
    this.root.traverse((node) => {
      if ((node as Mesh).isMesh) node.castShadow = on;
    });
  }

  /** `speed` is in tiles per second. */
  update(dt: number, speed: number): void {
    this.time += dt;
    this.place += dt;
    this.hurt += dt;
    if (this.fall !== null) this.fall += dt;

    const turn = Math.atan2(Math.sin(this.targetYaw - this.yaw), Math.cos(this.targetYaw - this.yaw));
    this.yaw += turn * (1 - Math.exp(-18 * dt));
    this.root.rotation.y = this.yaw;

    this.walk = damp(this.walk, speed > 0.1 ? 1 : 0, 14, dt);
    this.stride += speed * dt * 3.3;

    this.rest();
    if (this.fall !== null) this.poseFall(this.fall);
    else if (this.mood === 'victory') this.poseVictory();
    else if (this.mood === 'defeat') this.poseDefeat();
    else this.poseWalk();
    if (this.fall === null) {
      this.addPlace();
      this.addHurt();
    }
    this.updateEyes(dt);

    const { material } = this;
    const hit = this.hurt < HURT_SECONDS ? 1 - this.hurt / HURT_SECONDS : 0;
    const flashing = this.flicker && this.fall === null && hit === 0;
    this.flash.setHex(flashing ? 0xffffff : 0xff5a3c);
    material.emissive.copy(this.flash);
    material.emissiveIntensity = flashing ? 0.34 + 0.34 * Math.sin(this.time * 30) : hit * hit * 1.3;
  }

  /** The neutral pose, with breathing. All other poses build on it. */
  private rest(): void {
    const { rig, time } = this;
    const breath = Math.sin(time * 2.6);
    rig.body.position.set(0, BODY_CENTER, 0);
    rig.body.rotation.set(0, 0, 0);
    rig.body.scale.set(1, 1, 1);
    rig.torso.rotation.set(0, 0, 0);
    rig.torso.scale.set(1 + breath * 0.012, 1 + breath * 0.022, 1 + breath * 0.012);
    rig.head.rotation.set(Math.sin(time * 1.3) * 0.03, Math.sin(time * 0.7) * 0.12, Math.sin(time * 0.9) * 0.03);
    rig.arms[0].rotation.set(0.05, 0, 0.16 + breath * 0.03);
    rig.arms[1].rotation.set(0.05, 0, -0.16 - breath * 0.03);
    rig.legs[0].rotation.set(0, 0, 0);
    rig.legs[1].rotation.set(0, 0, 0);
    rig.tail.forEach((node, i) => {
      node.rotation.set(0.22 - i * 0.12, Math.sin(time * 2.2 - i * 0.7) * (0.18 + i * 0.1), 0);
    });
    rig.flutter.forEach(({ node, side, rest, axis, amount }, i) => {
      node.rotation[axis] = side * (rest + Math.sin(time * 2.6 + i * 0.8) * amount * (0.4 + this.walk * 0.8));
    });
  }

  private poseWalk(): void {
    const { rig, stride, walk } = this;
    if (walk < 0.01) return;
    const swing = Math.sin(stride);
    const bounce = Math.abs(Math.cos(stride));
    rig.legs[0].rotation.x = swing * 0.95 * walk;
    rig.legs[1].rotation.x = -swing * 0.95 * walk;
    rig.arms[0].rotation.x = -swing * 0.8 * walk;
    rig.arms[1].rotation.x = swing * 0.8 * walk;
    rig.body.position.y += bounce * 0.075 * walk;
    rig.body.rotation.x = 0.13 * walk;
    rig.body.rotation.z = Math.sin(stride) * 0.05 * walk;
    rig.torso.rotation.y = swing * 0.14 * walk;
    rig.head.rotation.x = -0.08 * walk + bounce * 0.05 * walk;
    rig.head.rotation.y *= 1 - walk;
    rig.tail.forEach((node, i) => {
      node.rotation.y += Math.sin(stride - i * 0.6) * 0.25 * walk;
    });
  }

  /** Crouch, push both arms forward, spring back up. */
  private addPlace(): void {
    if (this.place > PLACE_SECONDS) return;
    const t = this.place / PLACE_SECONDS;
    const push = Math.sin(clamp01(t * 1.15) * Math.PI);
    const { rig } = this;
    rig.body.scale.set(1 + push * 0.12, 1 - push * 0.2, 1 + push * 0.12);
    rig.body.position.y -= push * 0.09;
    rig.torso.rotation.x += push * 0.42;
    rig.head.rotation.x -= push * 0.2;
    for (const arm of rig.arms) arm.rotation.x = arm.rotation.x * (1 - push) - push * 1.55;
  }

  /** Thrown back with arms up, then a wobble. */
  private addHurt(): void {
    if (this.hurt > HURT_SECONDS) return;
    const t = this.hurt / HURT_SECONDS;
    const kick = Math.pow(1 - t, 1.5);
    const { rig } = this;
    rig.body.rotation.x -= kick * 0.55;
    rig.body.rotation.z += Math.sin(t * 26) * 0.2 * kick;
    rig.body.position.y += Math.sin(clamp01(t * 1.8) * Math.PI) * 0.28;
    rig.arms[0].rotation.z += kick * 1.9;
    rig.arms[1].rotation.z -= kick * 1.9;
    rig.legs[0].rotation.x -= kick * 0.6;
    rig.legs[1].rotation.x += kick * 0.5;
    rig.head.rotation.x -= kick * 0.3;
  }

  /** Flung into the air with a full somersault, landing flat with one bounce. */
  private poseFall(seconds: number): void {
    const { rig } = this;
    const t = clamp01(seconds / FALL_SECONDS);
    const bounce = clamp01((seconds - FALL_SECONDS) / 0.32);
    rig.body.rotation.x = -(Math.PI * 2 + Math.PI / 2) * (1 - Math.pow(1 - t, 1.6));
    rig.body.position.y = BODY_CENTER * (1 - t) + 0.26 * t + Math.sin(t * Math.PI) * 1.5;
    rig.body.position.y += Math.sin(bounce * Math.PI) * 0.16;
    const limp = 0.4 + t * 0.8;
    rig.arms[0].rotation.z = limp * 1.35;
    rig.arms[1].rotation.z = -limp * 1.35;
    rig.legs[0].rotation.set(0, 0, 0.24 * t);
    rig.legs[1].rotation.set(0, 0, -0.24 * t);
    rig.head.rotation.set(-0.12, 0.25 * t, 0);
  }

  /** Jumping with both arms up, and a spin on every second jump. */
  private poseVictory(): void {
    const { rig, time } = this;
    const beat = time * 1.7;
    const t = beat % 1;
    const air = Math.sin(clamp01(t / 0.72) * Math.PI);
    const land = t > 0.72 ? Math.sin(((t - 0.72) / 0.28) * Math.PI) : 0;
    rig.body.position.y += air * 0.42 - land * 0.06;
    rig.body.scale.set(1 + land * 0.12, 1 - land * 0.16 + air * 0.05, 1 + land * 0.12);
    if (Math.floor(beat) % 2 === 1) rig.body.rotation.y = clamp01(t / 0.72) * Math.PI * 2;
    const wave = Math.sin(time * 11) * 0.22;
    rig.arms[0].rotation.set(0, 0, 2.55 + wave);
    rig.arms[1].rotation.set(0, 0, -2.55 + wave);
    rig.legs[0].rotation.x = -air * 0.55;
    rig.legs[1].rotation.x = air * 0.45;
    rig.head.rotation.x = -0.14;
    rig.flutter.forEach(({ node, side, rest, axis }, i) => {
      node.rotation[axis] = side * (rest + 0.1 + Math.sin(time * 16 + i) * 0.35);
    });
  }

  /** Sitting down with the head hanging, sighing. */
  private poseDefeat(): void {
    const { rig, time } = this;
    const sigh = Math.sin(time * 1.6);
    rig.body.position.y = BODY_CENTER - 0.19;
    rig.legs[0].rotation.set(-1.45, 0, 0.2);
    rig.legs[1].rotation.set(-1.45, 0, -0.2);
    rig.torso.rotation.x = 0.24 + sigh * 0.03;
    rig.head.rotation.set(0.38 + sigh * 0.04, Math.sin(time * 0.8) * 0.2, 0);
    rig.arms[0].rotation.set(-0.35, 0, 0.12);
    rig.arms[1].rotation.set(-0.35, 0, -0.12);
    rig.flutter.forEach(({ node, side, rest, axis }) => {
      node.rotation[axis] = side * (rest - (axis === 'z' ? 0.5 : 0.35));
    });
  }

  private updateEyes(dt: number): void {
    this.blink += dt;
    this.nextBlink -= dt;
    if (this.nextBlink < 0) {
      this.nextBlink = 1.8 + Math.random() * 3.2;
      this.blink = 0;
    }
    let open = this.blink < 0.14 ? Math.abs(this.blink / 0.07 - 1) : 1;
    if (this.mood === 'victory') open = 0.45;
    if (this.mood === 'defeat') open = Math.min(open, 0.6);
    if (this.hurt < HURT_SECONDS || this.fall !== null) open = 0.14;
    this.rig.eyes.scale.y = Math.max(0.1, open);
  }
}
