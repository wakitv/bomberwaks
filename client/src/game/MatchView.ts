import { PointLight } from 'three';
import {
  GRID_COLS,
  blastCells,
  cellIndex,
  type BlastState,
  type GameEvent,
  type MatchState,
  type Pair,
  type PlayerSlot,
  type PowerUpState,
} from '@bomberwaks/shared';
import type { FollowCamera } from '../camera/FollowCamera';
import type { SoundName } from '../audio/sounds';
import { Arena } from './Arena';
import { BombFactory, BombView } from './BombView';
import { Debris } from './Debris';
import { Fire } from './Fire';
import { Effects, Shape } from './Particles';
import { PlayerView, type PlayerFrame } from './PlayerView';
import { PowerUpFactory, PowerUpView } from './PowerUpView';
import type { Stage } from './Stage';
import { POWER_UP_COLOR, TEAM, tileX, tileZ } from './palette';

/** A bomb to draw. Bombs the server has not confirmed yet have no ID. */
export interface BombFrame {
  id: number | null;
  owner: PlayerSlot;
  col: number;
  row: number;
  special: boolean;
  detonatesAt: number;
}

export interface MatchFrame {
  /** Current time on the match clock. */
  clock: number;
  players: Pair<PlayerFrame>;
  bombs: BombFrame[];
  powerUps: Iterable<PowerUpState>;
}

export interface SoundPlayer {
  play(name: SoundName, options?: { pan?: number; volume?: number }): void;
}

/** Seconds a blast needs to travel one tile, for the eye only. */
const RIPPLE = 0.018;

const between = (min: number, max: number): number => min + Math.random() * (max - min);

/** Draws a match: turns game state and events into models, fire, and sound. */
export class MatchView {
  readonly players: Pair<PlayerView> = [new PlayerView(0), new PlayerView(1)];
  readonly effects = new Effects();
  private readonly arena = new Arena();
  private readonly fire = new Fire();
  private readonly debris = new Debris();
  private readonly bombFactory: BombFactory;
  private readonly powerUpFactory: PowerUpFactory;
  private readonly bombs = new Map<number, BombView & { id?: number | null }>();
  private readonly powerUps = new Map<number, PowerUpView>();
  /** Lights up the arena during an explosion. Only used on high quality. */
  private readonly flash = new PointLight(0xff9a3c, 0, 8, 1.6);
  /** Whose screen this is. Nobody's in the scenes behind the menus. */
  private localSlot: PlayerSlot | null = null;
  private fuseMs = 3000;
  private time = 0;

  constructor(
    private readonly stage: Stage,
    private readonly camera: FollowCamera,
    private readonly sound: SoundPlayer,
  ) {
    this.bombFactory = new BombFactory(stage.glow);
    this.powerUpFactory = new PowerUpFactory(stage.glow);
    stage.scene.add(
      this.arena.group,
      this.players[0].group,
      this.players[1].group,
      this.fire.mesh,
      this.fire.scorch,
      this.debris.mesh,
      this.effects.light.mesh,
      this.effects.smoke.mesh,
      this.flash,
    );
  }

  /** Builds the scene for a match, from its start or from the middle after a reconnect. */
  load(match: Pick<MatchState, 'rules' | 'map' | 'players' | 'motion' | 'stats'>, localSlot: PlayerSlot | null): void {
    this.clear();
    this.localSlot = localSlot;
    this.fuseMs = match.rules.fuseMs;
    this.arena.load(match.map);
    for (const slot of [0, 1] as const) {
      const view = this.players[slot];
      view.reset();
      view.group.visible = true;
      view.setIdentity(match.players[slot].name, slot === localSlot);
      view.setLabels(true);
      view.character.face(match.motion[slot][2], true);
      if (!match.stats[slot].alive) view.character.playEliminated();
    }
  }

  clear(): void {
    for (const key of [...this.bombs.keys()]) this.removeBomb(key);
    for (const id of [...this.powerUps.keys()]) this.removePowerUp(id);
    this.effects.clear();
    this.fire.clear();
    this.debris.clear();
  }

  /** Call after the stage's quality changes. */
  applyQuality(): void {
    this.effects.setDensity(this.stage.particleDensity);
    this.flash.visible = this.stage.quality === 'high';
  }

  /** Shows something that just happened. */
  handle(event: GameEvent): void {
    switch (event.type) {
      case 'bomb-placed':
        // The local player's bomb was already shown when the button was pressed.
        if (event.bomb.owner !== this.localSlot) this.showPlacing(event.bomb.owner, event.bomb.col);
        break;
      case 'explosion':
        this.showExplosion(event.blasts, event.crates);
        break;
      case 'power-up-spawned':
        this.sound.play('reveal', { pan: this.pan(event.powerUp.col), volume: event.fromPad ? 1 : 0.6 });
        break;
      case 'power-up-collected':
        this.showCollected(event.id, event.slot);
        break;
      case 'power-up-burned':
        this.showBurned(event.id);
        break;
      case 'player-hurt':
        this.players[event.slot].character.playHurt();
        this.showHit(event.slot, 1);
        this.sound.play('hurt', { volume: event.slot === this.localSlot ? 1 : 0.65 });
        break;
      case 'shield-broken':
        this.players[event.slot].breakShield();
        this.showHit(event.slot, 0);
        this.sound.play('shieldBreak');
        break;
      case 'player-eliminated':
        this.players[event.slot].character.playEliminated();
        this.showHit(event.slot, 2);
        this.sound.play('eliminated');
        break;
    }
  }

  /** The moment a bomb is put down. Called early for the local player. */
  showPlacing(slot: PlayerSlot, col: number): void {
    this.players[slot].character.playPlace();
    this.sound.play('place', { pan: this.pan(col) });
  }

  update(dt: number, frame: MatchFrame): void {
    this.time += dt;
    this.stage.backdrop.update(this.time);
    this.arena.update(this.time);
    this.syncBombs(frame.bombs);
    this.syncPowerUps(frame.powerUps);
    for (const bomb of this.bombs.values()) {
      if (bomb.update(dt, frame.clock, this.effects)) this.sound.play('tick', { pan: this.pan(bomb.col), volume: 0.7 });
    }
    for (const powerUp of this.powerUps.values()) powerUp.update(dt, this.effects);
    for (const slot of [0, 1] as const) {
      this.players[slot].update(dt, frame.players[slot]);
      this.stepDust(dt, frame.players[slot]);
    }
    if (this.localSlot !== null) this.camera.follow(frame.players[this.localSlot].x, frame.players[this.localSlot].z);
    this.flash.intensity *= Math.exp(-dt * 7.5);
    this.fire.update(dt);
    this.debris.update(dt);
    this.effects.update(dt);
  }

  /** A firework above the island, for menus and winners. */
  launchFirework(x: number, y: number, z: number, color: number, silent = false): void {
    const { light } = this.effects;
    const count = light.amount(70);
    for (let i = 0; i < count; i++) {
      // Evenly spread over a sphere.
      const u = 1 - (2 * (i + 0.5)) / count;
      const angle = i * 2.39996;
      const r = Math.sqrt(1 - u * u);
      const speed = between(5.2, 6.4);
      light.emit({
        at: { x, y, z },
        velocity: { x: Math.cos(angle) * r * speed, y: u * speed, z: Math.sin(angle) * r * speed },
        gravity: 1.7,
        drag: 1.5,
        life: between(1.1, 1.7),
        size: [0.24, 0.07],
        color: [0xfff4cf, color],
        shape: Shape.Spark,
      });
    }
    light.emit({ at: { x, y, z }, life: 0.4, size: [2, 8], color: [0xffffff, color], opacity: 0.8 });
    if (!silent) this.sound.play('firework', { pan: x / 14, volume: 0.6 });
  }

  private pan(col: number): number {
    return (tileX(col) / 6.5) * 0.45;
  }

  private syncBombs(wanted: BombFrame[]): void {
    const seen = new Set<number>();
    for (const bomb of wanted) {
      const key = cellIndex(bomb.col, bomb.row);
      seen.add(key);
      let view = this.bombs.get(key);
      // A different bomb on the same tile, or the server says it is another kind.
      const replaced = view && ((view.id != null && bomb.id !== null && view.id !== bomb.id) || view.special !== bomb.special || view.owner !== bomb.owner);
      if (view && replaced) {
        this.removeBomb(key);
        view = undefined;
      }
      if (!view) {
        view = new BombView(this.bombFactory, bomb.owner, bomb.col, bomb.row, bomb.special, bomb.detonatesAt, this.fuseMs);
        this.bombs.set(key, view);
        this.stage.scene.add(view.group);
      }
      if (bomb.id !== null) view.id = bomb.id;
      view.detonatesAt = bomb.detonatesAt;
    }
    for (const key of [...this.bombs.keys()]) if (!seen.has(key)) this.removeBomb(key);
  }

  private removeBomb(key: number): void {
    const view = this.bombs.get(key);
    if (!view) return;
    this.stage.scene.remove(view.group);
    view.dispose();
    this.bombs.delete(key);
  }

  private syncPowerUps(wanted: Iterable<PowerUpState>): void {
    const seen = new Set<number>();
    for (const state of wanted) {
      seen.add(state.id);
      if (this.powerUps.has(state.id)) continue;
      const view = new PowerUpView(this.powerUpFactory, state);
      this.powerUps.set(state.id, view);
      this.stage.scene.add(view.group);
    }
    for (const id of [...this.powerUps.keys()]) if (!seen.has(id)) this.removePowerUp(id);
  }

  private removePowerUp(id: number): PowerUpView | undefined {
    const view = this.powerUps.get(id);
    if (!view) return undefined;
    this.stage.scene.remove(view.group);
    view.dispose();
    this.powerUps.delete(id);
    return view;
  }

  private showExplosion(blasts: BlastState[], crates: number[]): void {
    const { light, smoke } = this.effects;
    const scorched = new Set<number>();
    for (const blast of blasts) {
      const x = tileX(blast.col);
      const z = tileZ(blast.row);
      const { special } = blast;
      const ember: [number, number] = special ? [0xffe0ff, 0xa040ff] : [0xfff0b0, 0xff5a14];

      for (const cell of blastCells(blast)) {
        const cx = tileX(cell.col);
        const cz = tileZ(cell.row);
        const delay = cell.distance * RIPPLE;
        const core = cell.part === 'core';
        const size = core ? 0.72 : cell.part === 'arm' ? 0.5 : 0.44;
        this.fire.burst(cx, 0.42, cz, size, between(0.56, 0.68), delay, special);
        const extra = light.amount(core ? 4 : 2);
        for (let i = 0; i < extra; i++) {
          this.fire.burst(cx + between(-0.3, 0.3), between(0.25, 0.75), cz + between(-0.3, 0.3), size * between(0.45, 0.72), between(0.45, 0.62), delay + between(0, 0.05), special);
        }
        for (let i = light.amount(core ? 16 : 4); i > 0; i--) {
          const angle = Math.random() * Math.PI * 2;
          const push = between(1, core ? 7 : 4);
          light.emit({
            at: { x: cx, y: 0.4, z: cz },
            velocity: { x: Math.cos(angle) * push, y: between(2, 7), z: Math.sin(angle) * push },
            gravity: 13,
            drag: 0.8,
            delay,
            life: between(0.4, 0.95),
            size: [0.12, 0.03],
            color: ember,
            shape: special && Math.random() < 0.4 ? Shape.Star : Shape.Spark,
          });
        }
        for (let i = smoke.amount(core ? 4 : 1.6); i > 0; i--) {
          smoke.emit({
            at: { x: cx + between(-0.25, 0.25), y: between(0.3, 0.7), z: cz + between(-0.25, 0.25) },
            velocity: { x: between(-0.4, 0.4), y: between(0.7, 1.6), z: between(-0.4, 0.4) },
            drag: 0.9,
            delay: delay + between(0.2, 0.4),
            life: between(0.55, 1),
            size: [0.4, between(0.9, 1.4)],
            color: special ? [0x8a68bd, 0x5a4d8c] : [0x8d6a68, 0x5d5268],
            opacity: 0.55,
            shape: Shape.Puff,
            spin: between(-0.7, 0.7),
          });
        }
        light.emit({ at: { x: cx, y: 0.45, z: cz }, delay, life: 0.42, size: [1.3, 2.3], color: ember, opacity: special ? 0.26 : 0.42 });
        const index = cellIndex(cell.col, cell.row);
        if (!scorched.has(index)) {
          scorched.add(index);
          this.fire.scorchAt(cx, cz, core ? 1.5 : 1.12);
        }
      }

      light.emit({ at: { x, y: 0.7, z }, life: 0.24, size: [2.6, 6], color: [0xffffff, ember[1]], opacity: special ? 0.5 : 0.75 });
      light.emit({ at: { x, y: 0.5, z }, life: 0.45, size: [0.8, 5.6], color: [0xffffff, ember[1]], opacity: 0.7, shape: Shape.Ring });
      this.flash.position.set(x, 1.2, z);
      this.flash.color.setHex(special ? 0xc07aff : 0xff9a3c);
      this.flash.intensity = 20;

      if (this.localSlot !== null) {
        const { position } = this.players[this.localSlot].group;
        const distance = Math.hypot(position.x - x, position.z - z);
        this.camera.shake(Math.max(0.12, 0.62 - distance * 0.055));
      }
    }

    for (const index of crates) {
      if (!this.arena.breakCrate(index)) continue;
      const x = tileX(index % GRID_COLS);
      const z = tileZ(Math.floor(index / GRID_COLS));
      this.debris.burst(x, z, light.amount(11));
      for (let i = smoke.amount(4); i > 0; i--) {
        smoke.emit({
          at: { x: x + between(-0.3, 0.3), y: between(0.1, 0.6), z: z + between(-0.3, 0.3) },
          velocity: { x: between(-1.3, 1.3), y: between(0.4, 1.3), z: between(-1.3, 1.3) },
          drag: 2.4,
          life: between(0.7, 1.1),
          size: [0.4, 1.15],
          color: [0xe8c294, 0xb98a6a],
          opacity: 0.62,
          shape: Shape.Puff,
          spin: between(-1, 1),
        });
      }
    }

    const middle = blasts.reduce((sum, blast) => sum + blast.col, 0) / blasts.length;
    const louder = Math.min(1, 0.8 + blasts.length * 0.1);
    this.sound.play(blasts.some(({ special }) => special) ? 'starburst' : 'explosion', { pan: this.pan(middle), volume: louder });
    if (crates.length > 0) this.sound.play('crate', { pan: this.pan(middle), volume: Math.min(1, 0.5 + crates.length * 0.15) });
  }

  private showCollected(id: number, slot: PlayerSlot): void {
    const view = this.removePowerUp(id);
    this.sound.play('powerUp', { pan: view ? this.pan(view.state.col) : 0 });
    if (!view) return;
    const color = POWER_UP_COLOR[view.state.kind];
    const { x, z } = this.players[slot].group.position;
    const { light } = this.effects;
    for (let i = light.amount(18); i > 0; i--) {
      const angle = Math.random() * Math.PI * 2;
      light.emit({
        at: { x: x + Math.cos(angle) * 0.4, y: between(0.1, 0.5), z: z + Math.sin(angle) * 0.4 },
        velocity: { x: Math.cos(angle) * 0.5, y: between(1.6, 3), z: Math.sin(angle) * 0.5 },
        drag: 1.4,
        life: between(0.5, 0.9),
        size: [0.26, 0.05],
        color: [0xffffff, color],
        shape: Shape.Star,
        spin: between(-4, 4),
      });
    }
    light.emit({ at: { x, y: 0.5, z }, life: 0.45, size: [0.6, 2.4], color: [0xffffff, color], shape: Shape.Ring });
  }

  private showBurned(id: number): void {
    const view = this.removePowerUp(id);
    if (!view) return;
    const at = { x: tileX(view.state.col), y: 0.5, z: tileZ(view.state.row) };
    for (let i = this.effects.light.amount(10); i > 0; i--) {
      this.effects.light.emit({
        at,
        velocity: { x: between(-2, 2), y: between(1, 4), z: between(-2, 2) },
        gravity: 8,
        life: 0.6,
        size: [0.16, 0.03],
        color: [0xffffff, POWER_UP_COLOR[view.state.kind]],
        shape: Shape.Spark,
      });
    }
  }

  /** 0: shield broke, 1: lost a life, 2: eliminated. */
  private showHit(slot: PlayerSlot, level: 0 | 1 | 2): void {
    const { x, z } = this.players[slot].group.position;
    const { light, smoke } = this.effects;
    const color = level === 0 ? 0xffd25e : TEAM[slot].bright;
    for (let i = light.amount(14 + level * 12); i > 0; i--) {
      const angle = Math.random() * Math.PI * 2;
      const push = between(1.5, 4.5);
      light.emit({
        at: { x, y: 0.7, z },
        velocity: { x: Math.cos(angle) * push, y: between(1.5, 5), z: Math.sin(angle) * push },
        gravity: 9,
        life: between(0.45, 0.9),
        size: [0.2, 0.04],
        color: [0xffffff, color],
        shape: Math.random() < 0.5 ? Shape.Star : Shape.Spark,
      });
    }
    light.emit({ at: { x, y: 0.7, z }, life: 0.4, size: [0.7, 3.2 + level], color: [0xffffff, color], shape: Shape.Ring });
    if (level === 2) {
      for (let i = smoke.amount(9); i > 0; i--) {
        smoke.emit({
          at: { x, y: 0.4, z },
          velocity: { x: between(-1.8, 1.8), y: between(0.5, 2), z: between(-1.8, 1.8) },
          drag: 2,
          life: between(0.8, 1.4),
          size: [0.4, 1.3],
          color: [0xffffff, TEAM[slot].bright],
          opacity: 0.7,
          shape: Shape.Puff,
        });
      }
    }
    // Being hit has to feel different from hitting someone.
    this.camera.shake((0.35 + level * 0.25) * (slot === this.localSlot ? 1 : 0.4));
  }

  private stepDust(dt: number, player: PlayerFrame): void {
    if (player.speed < 0.5 || Math.random() > dt * 7 * this.effects.smoke.density) return;
    this.effects.smoke.emit({
      at: { x: player.x + between(-0.12, 0.12), y: 0.08, z: player.z + between(-0.08, 0.12) },
      velocity: { x: between(-0.3, 0.3), y: 0.45, z: between(-0.3, 0.3) },
      life: 0.42,
      size: [0.12, 0.38],
      color: [0xfff1d6, 0xd9c3a4],
      opacity: 0.55,
      shape: Shape.Puff,
    });
  }
}
