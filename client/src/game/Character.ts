import { Color, Group, type Object3D } from 'three';
import { Dir, type CharacterId, type PlayerSlot } from '@bomberwaks/shared';
import { BODY_CENTER, buildCharacter, type CharacterRig } from './characters';
import { buildArmor } from './characters/armor';
import type { ArmorLevel } from './might';
import { TEAM } from './palette';
import { hair, hairMaterial, peltMaterial } from './pelt';
import { addBurning } from './surfaces';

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
const DRESS_SECONDS = 0.45;
/** Whoever is out burns away, from and until so long after the hit. */
const BURN_SECONDS = [0.5, 1.5] as const;
/** How long the gesture for each ability takes. A tiger and a rhino have none, they are busy running. */
const GESTURE_SECONDS: Readonly<Record<CharacterId, number>> = {
  tiger: 0,
  lion: 0.85,
  alien: 0.4,
  dragon: 0.6,
  dog: 0.6,
  robot: 0.75,
  rhino: 0,
  cat: 0.6,
  panda: 1.3,
  gorilla: 0.5,
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Up and down again, once. */
const arc = (t: number): number => Math.sin(clamp01(t) * Math.PI);
/** Moves a value towards a target at a rate that does not depend on the frame rate. */
export const damp = (value: number, target: number, rate: number, dt: number): number =>
  target + (value - target) * Math.exp(-rate * dt);

/** A character model and all of its animation. Every pose is computed, none are recorded. */
export class Character {
  readonly root = new Group();
  mood: Mood = 'play';
  private model: CharacterRig | null = null;
  private readonly material = peltMaterial();
  private readonly fur = hairMaterial();
  private readonly metal = peltMaterial();
  private readonly flash = new Color(0xffffff);
  /** How much of the body and of the armor is gone, from 0 to 1. */
  private readonly burnt: { value: number }[];
  private armor: { level: ArmorLevel; pieces: Group[]; age: number } = { level: 0, pieces: [], age: 0 };

  private time = Math.random() * 10;
  private yaw = 0;
  private targetYaw = 0;
  private stride = 0;
  private walk = 0;
  private place = Infinity;
  private hurt = Infinity;
  private gesture = Infinity;
  /** The ability goes on for a while: a sprint, a charge, a deep breath, or digging. */
  private isBusy = false;
  private effort = 0;
  private fall: number | null = null;
  private nextBlink = 2;
  private blink = Infinity;
  private flicker = false;

  constructor(
    private chosen: CharacterId | null,
    private readonly slot: PlayerSlot,
  ) {
    const { main } = TEAM[slot];
    this.burnt = [this.material, this.fur, this.metal].map((material) => addBurning(material, main));
  }

  get id(): CharacterId {
    return this.chosen ?? 'tiger';
  }

  /** Not modelled before someone wants to see it. */
  private get rig(): CharacterRig {
    if (this.model) return this.model;
    this.model = buildCharacter(this.id, this.slot, this.material, this.fur);
    this.root.add(this.model.body);
    return this.model;
  }

  /** Puts armor on, or takes it off. Returns true if it is better than before. */
  wear(level: ArmorLevel, animated = false): boolean {
    const before = this.armor.level;
    if (level === before) return false;
    this.removeArmor();
    const pieces = level === 0 ? [] : buildArmor(this.id, this.slot, level, this.rig, this.metal);
    this.armor = { level, pieces, age: animated ? 0 : Infinity };
    return level > before;
  }

  private removeArmor(): void {
    for (const piece of this.armor.pieces) piece.removeFromParent();
    this.armor = { level: 0, pieces: [], age: 0 };
  }

  /** Turns into another character, in the middle of whatever this one was doing. Returns false if it was the same. */
  become(id: CharacterId): boolean {
    if (id === this.chosen) return false;
    this.removeModel();
    this.chosen = id;
    return true;
  }

  /** The neutral pose, for a picture. */
  holdStill(): void {
    this.time = 0;
    this.update(0, 0);
  }

  dispose(): void {
    this.removeModel();
    this.material.dispose();
    this.fur.dispose();
    this.metal.dispose();
  }

  private removeModel(): void {
    this.removeArmor();
    this.model?.body.removeFromParent();
    this.model = null;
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

  /** `isOver` if that was a while ago. */
  playEliminated(isOver = false): void {
    this.fall ??= isOver ? BURN_SECONDS[1] : 0;
  }

  /** The model as it stands right now. */
  get body(): Object3D {
    return this.rig.body;
  }

  /** The gesture that belongs to the ability of this character. */
  playAbility(): void {
    this.gesture = 0;
  }

  setBusy(busy: boolean): void {
    this.isBusy = busy;
  }

  /** Back on their feet, for a new match. */
  reset(): void {
    this.mood = 'play';
    this.fall = null;
    this.place = this.hurt = this.gesture = Infinity;
    this.walk = this.effort = 0;
    this.flicker = this.isBusy = false;
    this.removeArmor();
  }

  /** Flashes while the player cannot be hurt. Never hides them, so both players can keep track. */
  setFlicker(on: boolean): void {
    this.flicker = on;
  }

  /** `speed` is in tiles per second. */
  update(dt: number, speed: number): void {
    // Nobody stands here yet.
    if (!this.chosen) return;
    this.time += dt;
    this.place += dt;
    this.hurt += dt;
    this.gesture += dt;
    this.effort = damp(this.effort, this.isBusy ? 1 : 0, 15, dt);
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
      this.addEffort();
      this.addGesture();
      this.addPlace();
      this.addHurt();
    }
    this.updateEyes(dt);
    const [from, until] = BURN_SECONDS;
    const burnt = this.fall === null ? 0 : clamp01((this.fall - from) / (until - from));
    for (const each of this.burnt) each.value = burnt;
    this.root.visible = burnt < 1;
    this.armor.age += dt;
    const dressed = clamp01(this.armor.age / DRESS_SECONDS);
    // Each piece snaps into place from a little further out.
    for (const piece of this.armor.pieces) piece.scale.setScalar(1 + (1 - dressed) ** 2 * 0.9);

    const { material } = this;
    const hit = this.hurt < HURT_SECONDS ? 1 - this.hurt / HURT_SECONDS : 0;
    const flashing = this.flicker && this.fall === null && hit === 0;
    this.flash.setHex(flashing ? 0xffffff : 0xff5a3c);
    material.emissive.copy(this.flash);
    material.emissiveIntensity = flashing ? 0.34 + 0.34 * Math.sin(this.time * 30) : hit * hit * 1.3;
    this.fur.visible = hair.isDrawn;
    this.fur.emissive.copy(this.flash);
    this.fur.emissiveIntensity = material.emissiveIntensity;
    this.metal.emissive.copy(this.flash);
    this.metal.emissiveIntensity = material.emissiveIntensity * 0.6;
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
      node.rotation.set(rig.tailLift - i * 0.12, Math.sin(time * 2.2 - i * 0.7) * (0.18 + i * 0.1), 0);
    });
    rig.flutter.forEach(({ node, side, rest, axis, amount, lift = 0 }, i) => {
      const wind = Math.sin(time * 2.6 + i * 0.8) * amount * (0.4 + this.walk * 0.8);
      node.rotation[axis] = side * (rest + lift * this.walk + wind);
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

  /** The whole body at work, for as long as the ability goes on. */
  private addEffort(): void {
    const { rig, time, effort } = this;
    if (effort < 0.01) return;
    const [left, right] = rig.arms;
    switch (this.id) {
      case 'tiger':
        // Bent forward, with both arms straight back.
        rig.body.rotation.x += 0.34 * effort;
        rig.head.rotation.x -= 0.3 * effort;
        for (const arm of rig.arms) arm.rotation.x = mix(arm.rotation.x, 1.5, effort);
        break;
      case 'rhino':
        // Horn first.
        rig.body.rotation.x += 0.5 * effort;
        rig.body.position.y -= 0.04 * effort;
        rig.head.rotation.x = mix(rig.head.rotation.x, 0.3, effort);
        for (const arm of rig.arms) arm.rotation.x = mix(arm.rotation.x, 0.9, effort);
        break;
      case 'dragon':
        // The chest swells, the head goes back.
        rig.torso.scale.multiplyScalar(1 + 0.16 * effort);
        rig.body.rotation.x -= 0.16 * effort;
        rig.body.position.x += Math.sin(time * 55) * 0.012 * effort;
        rig.head.rotation.x -= 0.42 * effort;
        left.rotation.z += 0.9 * effort;
        right.rotation.z -= 0.9 * effort;
        break;
      case 'dog': {
        // Nose down, both paws at work, and a happy tail.
        rig.body.rotation.x += 0.62 * effort;
        rig.body.position.y -= 0.08 * effort;
        for (const leg of rig.legs) leg.rotation.x -= 0.55 * effort;
        const scratch = Math.sin(time * 34) * 0.75;
        left.rotation.x = mix(left.rotation.x, -1.1 + scratch, effort);
        right.rotation.x = mix(right.rotation.x, -1.1 - scratch, effort);
        for (const node of rig.tail) node.rotation.y += Math.sin(time * 30) * 0.4 * effort;
        break;
      }
    }
  }

  private addGesture(): void {
    const seconds = GESTURE_SECONDS[this.id];
    if (this.gesture >= seconds) return;
    const { rig, time } = this;
    const [left, right] = rig.arms;
    const t = this.gesture / seconds;
    const swell = arc(t);
    switch (this.id) {
      case 'lion': {
        // Rears up, then roars with the whole body.
        const [back, out] = [arc(t / 0.3), arc((t - 0.2) / 0.8)];
        rig.body.rotation.x += 0.26 * out - 0.3 * back;
        rig.body.position.y += 0.1 * back;
        rig.head.rotation.x -= 0.35 * back + 0.25 * out;
        rig.head.rotation.z += Math.sin(time * 70) * 0.07 * out;
        rig.torso.scale.multiplyScalar(1 + 0.1 * out);
        left.rotation.z += 1.3 * out;
        right.rotation.z -= 1.3 * out;
        break;
      }
      case 'alien': {
        // Lands on its feet.
        const squash = (1 - t) ** 2;
        rig.body.scale.set(1 + squash * 0.25, 1 - squash * 0.34, 1 + squash * 0.25);
        rig.body.position.y -= squash * 0.12;
        left.rotation.z += 1.6 * squash;
        right.rotation.z -= 1.6 * squash;
        break;
      }
      case 'dragon':
        rig.body.rotation.x += 0.3 * swell;
        rig.head.rotation.x += 0.12 * swell;
        rig.head.rotation.z += Math.sin(time * 60) * 0.04 * swell;
        left.rotation.x += 0.9 * swell;
        right.rotation.x += 0.9 * swell;
        break;
      case 'dog':
        // Look what I found!
        rig.body.position.y += 0.4 * swell;
        left.rotation.z += 2.2 * swell;
        right.rotation.z -= 2.2 * swell;
        break;
      case 'robot':
        // Holds up the remote control and presses the button.
        right.rotation.x = mix(right.rotation.x, -2.5, Math.min(1, swell * 1.8));
        rig.body.position.y -= 0.05 * arc((t - 0.35) / 0.25);
        rig.head.rotation.x -= 0.18 * swell;
        rig.head.rotation.z += 0.16 * swell;
        break;
      case 'cat':
        // A pirouette in the air.
        rig.body.rotation.y += (1 - (1 - t) ** 2) * Math.PI * 4;
        rig.body.position.y += 0.34 * swell;
        left.rotation.z += 1.9 * swell;
        right.rotation.z -= 1.9 * swell;
        break;
      case 'panda': {
        // One paw on the record, one on the headphones.
        const on = Math.min(1, t * 7, (1 - t) * 7);
        left.rotation.x = mix(left.rotation.x, -1.25 + Math.sin(time * 26) * 0.4, on);
        right.rotation.z = mix(right.rotation.z, -2.5, on);
        rig.head.rotation.x += Math.sin(time * 15) * 0.2 * on;
        rig.body.position.y += Math.abs(Math.sin(time * 7.5)) * 0.07 * on;
        break;
      }
      case 'gorilla': {
        // Over the head, and away with it.
        const [lift, swing] = [arc(t / 0.5), arc((t - 0.3) / 0.7)];
        rig.body.rotation.x += 0.42 * swing - 0.26 * lift;
        for (const arm of rig.arms) arm.rotation.x = mix(arm.rotation.x, -3 * lift - 1.2 * swing, Math.min(1, swell * 2));
        break;
      }
    }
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
    rig.flutter.forEach(({ node, side, rest, axis, amount, lift = 0 }, i) => {
      node.rotation[axis] = side * (rest + 0.1 + lift * 0.4 + Math.sin(time * 16 + i) * Math.min(0.35, amount * 2));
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
    for (const { node, side, rest, axis, droop = 0 } of rig.flutter) node.rotation[axis] = side * (rest - droop);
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
