import { CanvasTexture, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { ARM_DIRS, DIR_DELTA, blastCells, slotsOf, type AbilityRules, type BlastState, type CharacterId, type Dir, type GridPos, type PerPlayer, type PlayerSlot, type PowerUpKind } from '@bomberwaks/shared';
import type { SoundName } from '../audio/sounds';
import type { MatchCamera } from '../camera/MatchCamera';
import type { Fire } from './Fire';
import type { MatchFrame } from './MatchView';
import { Shape, type Effects } from './Particles';
import type { PlayerFrame, PlayerView } from './PlayerView';
import type { PowerUpFactory } from './PowerUpView';
import { Waves } from './Waves';
import { POWER_UP_COLOR, TEAM, arena, tileX, tileZ } from './palette';

export interface SoundPlayer {
  play(name: SoundName, options?: { pan?: number; volume?: number }): void;
}

/** What the ears should know about a place in the arena. */
export const panOf = (x: number): number => (x / (arena.cols / 2)) * 0.45;

const between = (min: number, max: number): number => min + Math.random() * (max - min);

const SOUNDS: Readonly<Record<CharacterId, SoundName | null>> = {
  tiger: 'sprint',
  lion: 'roar',
  // Heard when it disappears, which can be a moment later on the screen of the opponent.
  alien: null,
  dragon: 'inhale',
  dog: 'dig',
  robot: 'remote',
  rhino: 'charge',
  cat: 'dodge',
  panda: 'beat',
  gorilla: 'toss',
};

// The floor is bright, so all of these have to be strong.
const GOLD = 0xffa51f;
const GREEN = 0x21c55d;
const CYAN = 0x0fb5e0;
const VIOLET = 0x8b45f5;
const ORANGE = 0xff7a1a;
/** The most tiles four dragons can threaten at once. */
const MARKS = 24;
/** Seconds between two flames on the same tile, where a dragon has breathed. */
const FLICKER = 0.075;
/** A flame needs this long to go out, in milliseconds, so the last one appears earlier. */
const LAST_FLAME = 330;

/** A tile that is about to burn. */
function warningTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  ctx.roundRect(8, 8, 112, 112, 16);
  ctx.clip();
  ctx.fillStyle = 'rgb(240 58 14 / 0.8)';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgb(255 178 38 / 0.9)';
  ctx.lineWidth = 11;
  for (let x = -128; x < 128; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 128);
    ctx.lineTo(x + 128, 0);
    ctx.stroke();
  }
  ctx.strokeStyle = '#8f1505';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.roundRect(8, 8, 112, 112, 16);
  ctx.stroke();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/**
 * What the abilities look and sound like. Each one has to be recognized at a
 * glance, because everyone else has to react to it.
 */
export class AbilityEffects {
  readonly group = new Group();
  private readonly waves = new Waves();
  private readonly marks: Mesh[];
  private readonly markMaterial: MeshBasicMaterial;
  /** Seconds until the next particle of an effect that goes on for a while. */
  private readonly due = [0, 0, 0, 0] as PerPlayer<number>;
  /** Seconds for which nothing can hurt a cat. */
  private readonly charm = [0, 0, 0, 0] as PerPlayer<number>;
  /** What a dog has just dug up, and for how many seconds everyone has seen it. */
  private readonly treasures = [null, null, null, null] as PerPlayer<{ token: Mesh; age: number } | null>;
  private nextFlame = 0;
  private time = 0;

  constructor(
    private readonly effects: Effects,
    private readonly fire: Fire,
    private readonly players: PerPlayer<PlayerView>,
    private readonly powerUps: PowerUpFactory,
    private readonly camera: MatchCamera,
    private readonly sound: SoundPlayer,
  ) {
    this.group.add(this.waves.group);
    this.markMaterial = new MeshBasicMaterial({ map: warningTexture(), transparent: true, depthWrite: false, side: DoubleSide });
    const plane = new PlaneGeometry(0.98, 0.98).rotateX(-Math.PI / 2);
    this.marks = Array.from({ length: MARKS }, () => {
      const mark = new Mesh(plane, this.markMaterial);
      mark.position.y = 0.03;
      mark.renderOrder = 3;
      mark.visible = false;
      this.group.add(mark);
      return mark;
    });
  }

  reset(): void {
    this.charm.fill(0);
    this.due.fill(0);
    this.waves.clear();
    for (const slot of slotsOf(this.players)) this.putAway(slot);
    for (const mark of this.marks) mark.visible = false;
  }

  /** Someone presses the button. */
  begin(slot: PlayerSlot, id: CharacterId, { activeMs, reach }: AbilityRules): void {
    const { waves } = this;
    const { character, group } = this.players[slot];
    const { x, z } = group.position;
    const sound = SOUNDS[id];
    if (sound) this.sound.play(sound, { pan: panOf(x) });
    // A dragon and a dog are not done yet. They get their moment at the end.
    if (id !== 'dragon' && id !== 'dog') character.playAbility();
    switch (id) {
      case 'tiger':
      case 'rhino':
        this.dust(x, z, 12, 2.6);
        break;
      case 'lion':
        for (const i of [0, 1, 2]) waves.spread(x, z, [0.4, reach + 0.8], 0.55, GOLD, i * 0.13);
        this.dust(x, z, 22, 6);
        this.camera.shake(0.3);
        break;
      case 'robot':
        for (const i of [0, 1, 2]) waves.spread(x, z, [0.1, 1.5], 0.4, CYAN, i * 0.13);
        break;
      case 'cat':
        this.charm[slot] = activeMs / 1000;
        waves.spread(x, z, [1.9, 0.4], 0.35, GOLD);
        this.stars(x, z, 16, 0xffe27a);
        break;
      case 'panda':
        for (const i of [0, 1, 2, 3]) waves.spread(x, z, [0.4, reach], 0.8, VIOLET, i * 0.19);
        for (let i = 0; i < 9; i++) this.note(x, z, 1.8);
        break;
      case 'gorilla':
      case 'dragon':
      case 'dog':
        waves.spread(x, z, [0.3, 1.2], 0.35, TEAM[slot].main);
        break;
      case 'alien':
        break;
    }
  }

  /** The alien is gone from one place and stands in another. */
  beam(from: { x: number; z: number }, to: { x: number; z: number }): void {
    const { light, smoke } = this.effects;
    for (const [{ x, z }, rises] of [[from, true], [to, false]] as const) {
      for (let y = 0.15; y < 3; y += 0.35) smoke.emit({ at: { x, y, z }, life: 0.5, size: [2, 0.9], color: [0x5dff93, GREEN] });
      for (let i = light.amount(26); i > 0; i--) {
        const angle = Math.random() * Math.PI * 2;
        const away = between(0.05, 0.42);
        light.emit({
          at: { x: x + Math.cos(angle) * away, y: rises ? between(0, 0.9) : between(1.2, 2.6), z: z + Math.sin(angle) * away },
          velocity: { x: 0, y: rises ? between(3, 6) : between(-5, -2.5), z: 0 },
          life: between(0.25, 0.5),
          size: [0.15, 0.04],
          color: [0xffffff, GREEN],
          shape: Shape.Spark,
        });
      }
      this.waves.spread(x, z, rises ? [0.9, 0.1] : [0.2, 1.4], 0.45, GREEN);
    }
    this.sound.play('beam', { pan: panOf(to.x) });
  }

  /** Someone has walked into a tunnel and comes out of the other end. */
  passTunnel(from: { x: number; z: number }, to: { x: number; z: number }): void {
    const { light, smoke } = this.effects;
    for (const { x, z } of [from, to]) {
      for (let i = smoke.amount(7); i > 0; i--) {
        smoke.emit({
          at: { x: x + between(-0.25, 0.25), y: between(0.1, 0.8), z: z + between(-0.25, 0.25) },
          velocity: { x: between(-0.9, 0.9), y: between(0.3, 1.2), z: between(-0.9, 0.9) },
          drag: 2.2,
          life: between(0.35, 0.6),
          size: [0.35, 0.95],
          color: [0xffffff, 0xb9a6ea],
          opacity: 0.6,
          shape: Shape.Puff,
        });
      }
      light.emit({ at: { x, y: 0.5, z }, life: 0.35, size: [0.5, 2.2], color: [0xffffff, VIOLET], shape: Shape.Ring });
    }
    this.sound.play('tunnel', { pan: panOf(to.x), volume: 0.7 });
  }

  /** The lion has blown out these bombs. */
  blowOut(bombs: readonly GridPos[]): void {
    const { smoke, light } = this.effects;
    for (const { col, row } of bombs) {
      const [x, z] = [tileX(col), tileZ(row)];
      for (let i = smoke.amount(7); i > 0; i--) {
        smoke.emit({
          at: { x: x + between(-0.2, 0.2), y: between(0.2, 0.6), z: z + between(-0.2, 0.2) },
          velocity: { x: between(-0.6, 0.6), y: between(0.8, 2), z: between(-0.6, 0.6) },
          drag: 1.5,
          life: between(0.6, 1.1),
          size: [0.35, 1],
          color: [0xffffff, 0xa9b0c8],
          opacity: 0.75,
          shape: Shape.Puff,
          spin: between(-1, 1),
        });
      }
      light.emit({ at: { x, y: 0.4, z }, life: 0.3, size: [1.2, 0.2], color: [0xffffff, 0xffd98a], opacity: 0.7 });
    }
    if (bombs.length > 0) this.sound.play('fizzle', { pan: panOf(tileX(bombs[0]!.col)) });
  }

  /** The robot has set off these bombs. */
  setOff(bombs: readonly GridPos[]): void {
    for (const { col, row } of bombs) {
      for (const i of [0, 1, 2]) this.waves.spread(tileX(col), tileZ(row), [1.15, 0.2], 0.22, CYAN, i * 0.15);
    }
  }

  /** What the dog has found, or anything else that nobody saw lying around. */
  found(slot: PlayerSlot, kind: PowerUpKind): void {
    const { character, group } = this.players[slot];
    character.playAbility();
    this.stars(group.position.x, group.position.z, 18, POWER_UP_COLOR[kind]);
    this.putAway(slot);
    const token = new Mesh(this.powerUps.tokens.get(kind), this.powerUps.material);
    token.rotation.x = -0.62;
    group.add(token);
    this.treasures[slot] = { token, age: 0 };
  }

  private putAway(slot: PlayerSlot): void {
    this.treasures[slot]?.token.removeFromParent();
    this.treasures[slot] = null;
  }

  /** A dragon breathes out. */
  breathe(blast: BlastState): void {
    const { light, smoke } = this.effects;
    this.players[blast.owner].character.playAbility();
    const arm = blast.arms.findIndex((length) => length > 0);
    const dir: Dir | undefined = ARM_DIRS[arm];
    const { dx, dy } = dir === undefined ? { dx: 0, dy: 0 } : DIR_DELTA[dir];
    for (const { col, row, distance } of blastCells(blast)) {
      const [x, z] = [tileX(col), tileZ(row)];
      const delay = distance * 0.045;
      // The fire gets wider on its way.
      const size = 0.34 + distance * 0.05;
      for (let i = light.amount(4); i > 0; i--) {
        this.fire.burst(x + between(-0.26, 0.26), between(0.3, 0.75), z + between(-0.26, 0.26), size * between(0.75, 1.15), between(0.4, 0.56), delay + between(0, 0.09), 'plain');
      }
      for (let i = light.amount(6); i > 0; i--) {
        light.emit({
          at: { x: x + between(-0.2, 0.2), y: between(0.3, 0.9), z: z + between(-0.2, 0.2) },
          velocity: { x: dx * between(3, 7) + between(-1, 1), y: between(0, 2.5), z: dy * between(3, 7) + between(-1, 1) },
          gravity: 4,
          drag: 1.5,
          delay,
          life: between(0.3, 0.6),
          size: [0.12, 0.03],
          color: [0xfff0b0, 0xff5a14],
          shape: Shape.Spark,
        });
      }
      smoke.emit({ at: { x, y: 0.7, z }, velocity: { x: dx, y: 1.2, z: dy }, drag: 0.8, delay: delay + 0.3, life: 0.8, size: [0.4, 1.1], color: [0x8d6a68, 0x5d5268], opacity: 0.45, shape: Shape.Puff });
      light.emit({ at: { x, y: 0.5, z }, delay, life: 0.4, size: [1.2, 2], color: [0xfff0b0, 0xff5a14], opacity: 0.4 });
      this.fire.scorchAt(x, z, 1.15, 'plain');
    }
    this.sound.play('breath', { pan: panOf(tileX(blast.col)) });
    this.camera.shake(0.22);
  }

  /** Keeps the tiles burning that a dragon has set on fire. */
  private burn(fires: readonly BlastState[], clock: number): void {
    const { light, smoke } = this.effects;
    for (const blast of fires) {
      if (!blast.isBreath || blast.endsAt - clock < LAST_FLAME) continue;
      for (const { col, row, distance } of blastCells(blast)) {
        const [x, z] = [tileX(col), tileZ(row)];
        const size = 0.3 + distance * 0.03;
        this.fire.burst(x + between(-0.3, 0.3), between(0.18, 0.4), z + between(-0.3, 0.3), size * between(0.8, 1.2), between(0.38, 0.5), 0, 'plain');
        if (Math.random() < 0.3 * light.density) {
          light.emit({
            at: { x: x + between(-0.3, 0.3), y: 0.4, z: z + between(-0.3, 0.3) },
            velocity: { x: between(-0.4, 0.4), y: between(1.6, 3), z: between(-0.4, 0.4) },
            life: between(0.35, 0.6),
            size: [0.09, 0.02],
            color: [0xfff0b0, 0xff5a14],
            shape: Shape.Spark,
          });
        }
        if (Math.random() < 0.12 * smoke.density) {
          smoke.emit({ at: { x, y: 0.8, z }, velocity: { x: 0, y: 1, z: 0 }, life: 0.7, size: [0.3, 0.8], color: [0x8d6a68, 0x5d5268], opacity: 0.35, shape: Shape.Puff });
        }
      }
    }
  }

  update(dt: number, { players: frames, danger, fires, clock }: Pick<MatchFrame, 'players' | 'danger' | 'fires' | 'clock'>): void {
    this.time += dt;
    this.nextFlame -= dt;
    if (this.nextFlame <= 0) {
      this.nextFlame = FLICKER;
      this.burn(fires, clock);
    }
    // The tiles in front of a dragon that has taken a deep breath.
    this.markMaterial.opacity = 0.8 + 0.2 * Math.sin(this.time * 24);
    this.marks.forEach((mark, i) => {
      const tile = danger[i];
      mark.visible = tile !== undefined;
      if (tile) mark.position.set(tileX(tile.col), mark.position.y, tileZ(tile.row));
    });
    this.waves.update(dt);
    for (const slot of slotsOf(frames)) {
      const treasure = this.treasures[slot];
      if (treasure) {
        const age = (treasure.age += dt);
        treasure.token.position.y = 1 + 1.25 * (1 - (1 - Math.min(1, age / 0.45)) ** 3);
        treasure.token.rotation.y = Math.max(0, 1 - age / 0.6) * 9;
        treasure.token.scale.setScalar(1.25 * Math.max(0.01, Math.min(1, age / 0.2, (1.5 - age) / 0.25)));
        if (age >= 1.5) this.putAway(slot);
      }
      this.charm[slot] = Math.max(0, this.charm[slot] - dt);
      this.due[slot] -= dt * this.effects.light.density;
      if (this.due[slot] > 0) continue;
      this.due[slot] = this.goOn(slot, frames[slot]);
    }
  }

  /** Shows one moment of whatever takes a while. Returns the seconds until the next one. */
  private goOn(slot: PlayerSlot, { x, z, facing, busy, slowed }: PlayerFrame): number {
    const { smoke } = this.effects;
    const { dx, dy } = DIR_DELTA[facing];
    if (slowed) {
      this.note(x, z, 0.5);
      return 0.2;
    }
    if (this.charm[slot] > 0) {
      // Stars that circle around the cat.
      const angle = this.time * 9;
      for (const turn of [0, Math.PI]) {
        const [cos, sin] = [Math.cos(angle + turn), Math.sin(angle + turn)];
        smoke.emit({ at: { x: x + cos * 0.58, y: 0.6 + Math.sin(this.time * 5 + turn) * 0.35, z: z + sin * 0.58 }, life: 0.42, size: [0.5, 0.12], color: [0xffb300, 0xff8a00], shape: Shape.Star });
      }
      return 0.03;
    }
    if (busy <= 0) return 0;
    switch (this.players[slot].character.id) {
      case 'tiger':
        // As if it was on fire. That also shows that the sprint goes on while the tiger stands still.
        smoke.emit({
          at: { x: x - dx * 0.25 + between(-0.16, 0.16), y: between(0.1, 0.85), z: z - dy * 0.25 + between(-0.16, 0.16) },
          velocity: { x: -dx * 1.6, y: between(0.2, 0.7), z: -dy * 1.6 },
          drag: 2,
          life: between(0.28, 0.45),
          size: [0.5, 0.14],
          color: [0xffc23d, ORANGE],
          opacity: 0.85,
          shape: Shape.Puff,
        });
        return 0.016;
      case 'rhino':
        smoke.emit({
          at: { x: x - dx * 0.3 + between(-0.2, 0.2), y: 0.15, z: z - dy * 0.3 + between(-0.2, 0.2) },
          velocity: { x: -dx + between(-0.5, 0.5), y: between(0.6, 1.4), z: -dy + between(-0.5, 0.5) },
          drag: 1,
          life: 0.6,
          size: [0.3, 0.95],
          color: [0xfff1d6, 0xcbb390],
          opacity: 0.7,
          shape: Shape.Puff,
        });
        return 0.02;
      case 'dragon': {
        // Air and embers rush towards its mouth.
        const angle = Math.random() * Math.PI * 2;
        const mouth = { x: x + dx * 0.35, y: 0.8, z: z + dy * 0.35 };
        const away = { x: Math.cos(angle) * 0.8 + dx * 0.4, y: between(-0.4, 0.6), z: Math.sin(angle) * 0.8 + dy * 0.4 };
        smoke.emit({
          at: { x: mouth.x + away.x, y: mouth.y + away.y, z: mouth.z + away.z },
          velocity: { x: -away.x * 4, y: -away.y * 4, z: -away.z * 4 },
          life: 0.25,
          size: [0.17, 0.07],
          color: [0xffa42e, 0xf03a0e],
          shape: Shape.Spark,
        });
        return 0.014;
      }
      case 'dog':
        smoke.emit({
          at: { x: x + dx * 0.3 + between(-0.15, 0.15), y: 0.1, z: z + dy * 0.3 + between(-0.15, 0.15) },
          velocity: { x: -dx * between(1.5, 3) + between(-1, 1), y: between(2.4, 4.4), z: -dy * between(1.5, 3) + between(-1, 1) },
          gravity: 11,
          life: 0.65,
          size: [0.27, 0.16],
          color: [0x9a6a3e, 0x6b4526],
          shape: Shape.Puff,
        });
        return 0.016;
      default:
        return 0;
    }
  }

  /** Dust that is blown away from someone's feet. */
  private dust(x: number, z: number, count: number, speed: number): void {
    const { smoke } = this.effects;
    for (let i = smoke.amount(count); i > 0; i--) {
      const angle = Math.random() * Math.PI * 2;
      smoke.emit({
        at: { x: x + Math.cos(angle) * 0.3, y: 0.12, z: z + Math.sin(angle) * 0.3 },
        velocity: { x: Math.cos(angle) * speed, y: between(0.2, 0.8), z: Math.sin(angle) * speed },
        drag: 3.2,
        life: between(0.4, 0.7),
        size: [0.2, 0.7],
        color: [0xfff1d6, 0xd9c3a4],
        opacity: 0.6,
        shape: Shape.Puff,
      });
    }
  }

  private stars(x: number, z: number, count: number, color: number): void {
    const { light } = this.effects;
    for (let i = light.amount(count); i > 0; i--) {
      const angle = Math.random() * Math.PI * 2;
      light.emit({
        at: { x: x + Math.cos(angle) * 0.4, y: between(0.1, 0.6), z: z + Math.sin(angle) * 0.4 },
        velocity: { x: Math.cos(angle) * 0.6, y: between(1.6, 3.2), z: Math.sin(angle) * 0.6 },
        drag: 1.4,
        life: between(0.5, 0.9),
        size: [0.28, 0.05],
        color: [0xffffff, color],
        shape: Shape.Star,
        spin: between(-4, 4),
      });
    }
  }

  /** A music note that floats up. */
  private note(x: number, z: number, spread: number): void {
    this.effects.smoke.emit({
      at: { x: x + between(-0.4, 0.4), y: between(0.7, 1.2), z: z + between(-0.2, 0.3) },
      velocity: { x: between(-spread, spread), y: between(0.7, 1.4), z: between(-spread, spread) },
      drag: 1.2,
      life: between(0.7, 1),
      size: [0.4, 0.62],
      color: [0x6d28e8, 0x9b4dff],
      shape: Shape.Note,
    });
  }
}
