import { PointLight } from 'three';
import {
  DEFAULT_RULES,
  Ground,
  blastCells,
  cellIndex,
  slotsOf,
  terrainOf,
  tileOfIndex,
  type BlastState,
  type GameEvent,
  type GridPos,
  type MatchState,
  type PerPlayer,
  type PlayerSlot,
  type PowerUpKind,
  type PowerUpState,
  type Terrain,
} from '@bomberwaks/shared';
import type { MatchCamera } from '../camera/MatchCamera';
import { AbilityEffects, panOf, type SoundPlayer } from './AbilityEffects';
import { Arena } from './Arena';
import { BombFactory, BombView } from './BombView';
import { makeSoon } from './characters';
import { Debris } from './Debris';
import { Fire } from './Fire';
import { fireKind } from './might';
import { Effects, Shape } from './Particles';
import { PlayerView, type PlayerFrame } from './PlayerView';
import { PowerUpFactory, PowerUpView } from './PowerUpView';
import type { Stage } from './Stage';
import { Threats, type Threat } from './Threats';
import { FIRE, POWER_UP_COLOR, TEAM, arena, tileX, tileZ } from './palette';

/** A bomb to draw. Bombs the server has not confirmed yet have no ID. */
export interface BombFrame {
  id: number | null;
  owner: PlayerSlot;
  col: number;
  row: number;
  /** How far it burns, in tiles. */
  range: number;
  special: boolean;
  detonatesAt: number;
}

export interface MatchFrame {
  /** The time on the match clock by which fuses burn. */
  clock: number;
  players: PerPlayer<PlayerFrame>;
  bombs: BombFrame[];
  powerUps: Iterable<PowerUpState>;
  /** Tiles that are about to burn because of a dragon. */
  danger: readonly GridPos[];
  /** Tiles that the fire of a bomb will reach. */
  threats: readonly Threat[];
  /** Whatever burns right now. */
  fires: readonly BlastState[];
}

/** Seconds a blast needs to travel one tile, for the eye only. */
const RIPPLE = 0.018;
/** Nobody walks this far from one frame to the next, so this was a jump. In tiles. */
const LEAP = 1.5;
/** No alien gets this far with one jump, so this was a tunnel. */
const TUNNEL = 8;

const between = (min: number, max: number): number => min + Math.random() * (max - min);

/** Draws a match: turns game state and events into models, fire, and sound. */
export class MatchView {
  /** As many as there can be. Those who do not take part are hidden. */
  readonly players = ([0, 1, 2, 3] as const).map((slot) => new PlayerView(slot)) as PerPlayer<PlayerView>;
  readonly effects = new Effects();
  private readonly arena = new Arena();
  private readonly fire = new Fire();
  private readonly debris = new Debris();
  private readonly threats = new Threats();
  private readonly bombFactory: BombFactory;
  private readonly powerUpFactory: PowerUpFactory;
  private readonly bombs = new Map<number, BombView & { id?: number | null }>();
  private readonly powerUps = new Map<number, PowerUpView>();
  private readonly abilities: AbilityEffects;
  /** Where bombs come from that have been thrown, by ID, until they are shown. */
  private readonly throws = new Map<number, GridPos>();
  private groundAt: Terrain['groundAt'] = () => Ground.Plain;
  /** Who stood in water in the last frame. */
  private readonly wet = new Set<PlayerSlot>();
  /** Where everyone was in the last frame. */
  private last: { x: number; z: number }[] | null = null;
  private rules: Pick<MatchState['rules'], 'fuseMs' | 'abilities'> = DEFAULT_RULES;
  /** Lights up the arena during an explosion. Only used on high quality. */
  private readonly flash = new PointLight(0xff9a3c, 0, 8, 1.6);
  /** Whom the camera follows. */
  watched: PlayerSlot | null = null;
  /** Whose screen this is. Nobody's in the scenes behind the menus. */
  private localSlot: PlayerSlot | null = null;
  private time = 0;

  constructor(
    private readonly stage: Stage,
    private readonly camera: MatchCamera,
    private readonly sound: SoundPlayer,
  ) {
    this.bombFactory = new BombFactory(stage.glow);
    this.powerUpFactory = new PowerUpFactory(stage.glow);
    this.abilities = new AbilityEffects(this.effects, this.fire, this.players, this.powerUpFactory, camera, sound);
    stage.scene.add(
      this.arena.group,
      this.abilities.group,
      this.threats.mesh,
      ...this.players.map(({ group }) => group),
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
    this.localSlot = this.watched = localSlot;
    this.rules = match.rules;
    Object.assign(arena, { cols: match.map.cols, rows: match.map.rows });
    this.stage.setArena(match.map, match.map.place);
    this.arena.load(match.map);
    this.stage.dress();
    this.groundAt = terrainOf(match.map).groundAt;
    for (const { group } of this.players) group.visible = false;
    for (const slot of slotsOf(match.players)) {
      const view = this.players[slot];
      view.reset();
      view.group.visible = true;
      view.setIdentity(match.players[slot].name, slot === localSlot);
      view.character.become(match.players[slot].character);
      // What they will wear later on, while there is time.
      if (localSlot !== null) makeSoon(match.players[slot].character, slot);
      view.setLabels(true);
      view.character.face(match.motion[slot][2], true);
      if (!match.stats[slot].alive) {
        view.character.playEliminated(true);
        view.setLabels(false);
      }
    }
  }

  /** The faces of all characters, for the tiles where they start. None behind the menus. */
  showFaces(faces: readonly CanvasImageSource[]): void {
    this.arena.showFaces(faces);
  }

  clear(): void {
    for (const key of [...this.bombs.keys()]) this.removeBomb(key);
    for (const id of [...this.powerUps.keys()]) this.removePowerUp(id);
    this.effects.clear();
    this.fire.clear();
    this.debris.clear();
    this.abilities.reset();
    this.throws.clear();
    this.wet.clear();
    this.last = null;
  }

  /** Call after the stage's quality changes. */
  applyQuality(): void {
    this.effects.setDensity(this.stage.particleDensity);
    // One light more or less changes how everything is painted. So whoever began with it keeps it, or the match would stop for a moment.
    const { quality, hasBegun } = this.stage;
    this.flash.visible = quality === 'high' || (quality === 'medium' && hasBegun && this.flash.visible);
  }

  /** Shows something that just happened. */
  handle(event: GameEvent): void {
    switch (event.type) {
      case 'bomb-placed':
        // The local player's bomb was already shown when the button was pressed.
        if (event.bomb.owner !== this.localSlot) this.showPlacing(event.bomb.owner, event.bomb.col);
        break;
      case 'ability-used':
        // The same goes for their ability.
        if (event.slot !== this.localSlot) this.showAbility(event.slot);
        break;
      case 'bombs-blown-out':
        this.abilities.blowOut(this.bombsWith(event.ids));
        break;
      case 'bombs-set-off':
        this.abilities.setOff(this.bombsWith(event.ids));
        break;
      case 'bomb-thrown':
        this.throws.set(event.bomb.id, event.from);
        break;
      case 'crate-smashed':
        this.showSmash(event.index);
        break;
      case 'explosion':
        this.showExplosion(event.blasts, event.crates);
        break;
      case 'power-up-spawned':
        this.sound.play('reveal', { pan: panOf(tileX(event.powerUp.col)), volume: event.fromPad ? 1 : 0.6 });
        break;
      case 'power-up-collected':
        this.showCollected(event.id, event.slot, event.kind);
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
      case 'player-left':
        this.showHit(event.slot, 2);
        this.showDeparture(event.slot);
        this.sound.play('eliminated');
        break;
    }
  }

  /** The moment a bomb is put down. Called early for the local player. */
  showPlacing(slot: PlayerSlot, col: number): void {
    this.players[slot].character.playPlace();
    this.sound.play('place', { pan: panOf(tileX(col)) });
  }

  /** Someone uses their ability. Called early for the local player, too. */
  showAbility(slot: PlayerSlot): void {
    const { id } = this.players[slot].character;
    this.abilities.begin(slot, id, this.rules.abilities[id]);
  }

  /** A rhino runs through a crate. */
  showSmash(index: number): void {
    if (this.breakCrates([index]) === 0) return;
    this.sound.play('crate', { pan: panOf(tileX(tileOfIndex(index, arena).col)), volume: 0.9 });
    this.camera.shake(0.18);
  }

  /** It turned out that the crate is still there. */
  undoSmash(index: number): void {
    this.arena.restoreCrate(index);
  }

  update(dt: number, frame: MatchFrame): void {
    this.time += dt;
    this.stage.backdrop.update(this.time);
    this.arena.update(this.time, this.localSlot === null ? 0 : frame.clock);
    this.threats.update(dt, frame.threats, frame.fires, frame.clock, this.rules.fuseMs);
    this.syncBombs(frame.bombs);
    this.syncPowerUps(frame.powerUps);
    for (const bomb of this.bombs.values()) {
      const heard = bomb.update(dt, frame.clock, this.effects);
      if (heard) this.sound.play(heard === 'beat' ? 'tick' : 'place', { pan: panOf(tileX(bomb.col)), volume: 0.7 });
    }
    for (const powerUp of this.powerUps.values()) powerUp.update(dt, this.effects);
    for (const slot of slotsOf(frame.players)) {
      if (this.players[slot].update(dt, frame.players[slot])) this.showArming(slot);
      this.showSteps(dt, slot, frame.players[slot]);
    }
    this.showLeaps(frame.players);
    this.abilities.update(dt, frame);
    if (this.watched !== null) this.camera.follow(frame.players[this.watched].x, frame.players[this.watched].z);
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

  /** Only through a tunnel, or as an alien, someone gets from one place to another without walking there. */
  private showLeaps(players: readonly PlayerFrame[]): void {
    const { last } = this;
    this.last = players.map(({ x, z }) => ({ x, z }));
    // Behind the menus, they change places from one scene to the next.
    if (!last || this.localSlot === null) return;
    this.last.forEach((now, slot) => {
      const before = last[slot];
      const distance = before ? Math.abs(now.x - before.x) + Math.abs(now.z - before.z) : 0;
      if (distance > TUNNEL) this.abilities.passTunnel(before!, now);
      else if (distance >= LEAP && this.players[slot as PlayerSlot].character.id === 'alien') this.abilities.beam(before!, now);
    });
  }

  private bombsWith(ids: readonly number[]): BombView[] {
    return [...this.bombs.values()].filter(({ id }) => id != null && ids.includes(id));
  }

  private syncBombs(wanted: BombFrame[]): void {
    const seen = new Set<number>();
    for (const bomb of wanted) {
      const kind = fireKind(bomb);
      const key = cellIndex(bomb.col, bomb.row, arena);
      seen.add(key);
      let view = this.bombs.get(key);
      // A different bomb on the same tile, or the server says it is another kind.
      const replaced = view && ((view.id != null && bomb.id !== null && view.id !== bomb.id) || view.kind !== kind || view.owner !== bomb.owner);
      if (view && replaced) {
        this.removeBomb(key);
        view = undefined;
      }
      if (!view) {
        view = new BombView(this.bombFactory, bomb.owner, bomb.col, bomb.row, kind, bomb.detonatesAt, this.rules.fuseMs);
        this.bombs.set(key, view);
        this.stage.scene.add(view.group);
        const from = bomb.id !== null && this.throws.get(bomb.id);
        if (from) view.flyFrom(from);
      }
      if (bomb.id !== null) view.id = bomb.id;
      view.detonatesAt = bomb.detonatesAt;
    }
    for (const key of [...this.bombs.keys()]) if (!seen.has(key)) this.removeBomb(key);
    this.throws.clear();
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
    // From inside the arena, the glow would turn the whole picture white.
    const glare = this.camera.current === 'eyes' ? 0.12 : 1;
    const bombs = blasts.filter((blast) => {
      if (blast.isBreath) this.abilities.breathe(blast);
      return !blast.isBreath;
    });
    for (const blast of bombs) {
      const x = tileX(blast.col);
      const z = tileZ(blast.row);
      const { special } = blast;
      // The blast itself does not say how strong it is, because walls may have held it back.
      const kind = this.bombsWith([blast.id])[0]?.kind ?? fireKind({ range: 0, special });
      const { ember, smoke: haze, flash } = FIRE[kind];

      for (const cell of blastCells(blast)) {
        const cx = tileX(cell.col);
        const cz = tileZ(cell.row);
        const delay = cell.distance * RIPPLE;
        const core = cell.part === 'core';
        const size = core ? 0.72 : cell.part === 'arm' ? 0.5 : 0.44;
        this.fire.burst(cx, 0.4, cz, size, between(0.6, 0.75), delay, kind);
        const extra = light.amount(core ? 5 : 3);
        for (let i = 0; i < extra; i++) {
          this.fire.burst(cx + between(-0.3, 0.3), between(0.25, 0.75), cz + between(-0.3, 0.3), size * between(0.5, 0.8), between(0.5, 0.72), delay + between(0, 0.07), kind);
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
            life: between(0.8, 1.5),
            size: [0.6, between(1.3, 2)],
            color: haze,
            opacity: 0.42,
            shape: Shape.Puff,
            spin: between(-0.7, 0.7),
          });
        }
        light.emit({ at: { x: cx, y: 0.45, z: cz }, delay, life: 0.42, size: [1.3, 2.3], color: ember, opacity: (special ? 0.2 : 0.3) * glare });
        const index = cellIndex(cell.col, cell.row, arena);
        if (!scorched.has(index)) {
          scorched.add(index);
          this.fire.scorchAt(cx, cz, core ? 1.7 : 1.25, kind);
        }
      }

      light.emit({ at: { x, y: 0.7, z }, life: 0.24, size: [2.6, 6], color: [0xffffff, ember[1]], opacity: (special ? 0.35 : 0.45) * glare });
      light.emit({ at: { x, y: 0.5, z }, life: 0.45, size: [0.8, 5.6], color: [0xffffff, ember[1]], opacity: 0.4 * glare, shape: Shape.Ring });
      this.flash.position.set(x, 1.2, z);
      this.flash.color.setHex(flash);
      this.flash.intensity = 20;

      if (this.watched !== null) {
        const { position } = this.players[this.watched].group;
        const distance = Math.hypot(position.x - x, position.z - z);
        this.camera.shake(Math.max(0.12, 0.62 - distance * 0.055));
      }
    }

    this.breakCrates(crates);
    const middle = tileX(blasts.reduce((sum, blast) => sum + blast.col, 0) / blasts.length);
    if (bombs.length > 0) {
      const louder = Math.min(1, 0.8 + bombs.length * 0.1);
      this.sound.play(bombs.some(({ special }) => special) ? 'starburst' : 'explosion', { pan: panOf(middle), volume: louder });
    }
    if (crates.length > 0) this.sound.play('crate', { pan: panOf(middle), volume: Math.min(1, 0.5 + crates.length * 0.15) });
  }

  /** Returns how many of them were still there. */
  private breakCrates(crates: readonly number[]): number {
    const { light, smoke } = this.effects;
    const broken = crates.filter((index) => this.arena.breakCrate(index));
    for (const index of broken) {
      const { col, row } = tileOfIndex(index, arena);
      const [x, z] = [tileX(col), tileZ(row)];
      // Whoever stands in front of it sees every plank. From above, they would hide what was in the crate.
      const isNear = this.camera.current === 'eyes';
      this.debris.burst(x, z, light.amount(isNear ? 46 : 11), isNear ? 2.6 : 0);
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
    return broken.length;
  }

  private showCollected(id: number, slot: PlayerSlot, kind: PowerUpKind): void {
    const { x, z } = this.players[slot].group.position;
    this.sound.play('powerUp', { pan: panOf(x) });
    // Nobody has seen it before: a dog has just dug it up.
    if (!this.removePowerUp(id)) this.abilities.found(slot, kind);
    const color = POWER_UP_COLOR[kind];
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

  /** Someone has become strong enough for armor, or for even better armor. */
  private showArming(slot: PlayerSlot): void {
    const { x, z } = this.players[slot].group.position;
    const { light } = this.effects;
    for (let i = light.amount(22); i > 0; i--) {
      const angle = Math.random() * Math.PI * 2;
      light.emit({
        at: { x: x + Math.cos(angle) * 0.55, y: between(0.1, 1.1), z: z + Math.sin(angle) * 0.55 },
        velocity: { x: Math.cos(angle) * -0.6, y: between(0.5, 1.6), z: Math.sin(angle) * -0.6 },
        life: between(0.4, 0.8),
        size: [0.24, 0.04],
        color: [0xffffff, 0xffd25e],
        shape: Shape.Star,
        spin: between(-4, 4),
      });
    }
    light.emit({ at: { x, y: 0.6, z }, life: 0.5, size: [2.8, 0.8], color: [0xffffff, 0xffd25e], shape: Shape.Ring });
    this.sound.play('armor', { pan: panOf(x), volume: slot === this.localSlot ? 1 : 0.6 });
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

  /** Someone is out. Light in their colour gathers around them, and rises with their spirit. */
  private showDeparture(slot: PlayerSlot): void {
    const view = this.players[slot];
    const { x, z } = view.group.position;
    const { light } = this.effects;
    const color = TEAM[slot].bright;
    view.depart();
    // The last glow of the body, as it burns away.
    for (let i = light.amount(46); i > 0; i--) {
      const angle = Math.random() * Math.PI * 2;
      const far = between(0.05, 0.55);
      light.emit({
        at: { x: x + Math.cos(angle) * far, y: between(0.1, 0.6), z: z + Math.sin(angle) * far },
        velocity: { x: Math.cos(angle + 1.6) * 0.5, y: between(0.5, 1.5), z: Math.sin(angle + 1.6) * 0.5 },
        drag: 0.4,
        delay: between(0.45, 1.6),
        life: between(0.7, 1.4),
        size: [between(0.08, 0.2), 0.02],
        color: [0xffffff, color],
        shape: Math.random() < 0.3 ? Shape.Star : Shape.Glow,
        spin: between(-2, 2),
      });
    }
    // Rings on the ground, one after another, and one at the top when the spirit is gone.
    for (const delay of [0.4, 0.75, 1.1]) light.emit({ at: { x, y: 0.3, z }, delay, life: 0.7, size: [0.5, 2.6], color: [0xffffff, color], opacity: 0.55, shape: Shape.Ring });
    light.emit({ at: { x, y: 2.9, z }, delay: 2, life: 0.5, size: [0.4, 2.2], color: [0xffffff, color], opacity: 0.8, shape: Shape.Star });
  }

  /** What the feet stir up: dust, water, or splinters of ice. */
  private showSteps(dt: number, slot: PlayerSlot, player: PlayerFrame): void {
    const ground = this.groundAt(Math.round(player.x + (arena.cols - 1) / 2), Math.round(player.z + (arena.rows - 1) / 2));
    const isIn = ground === Ground.Water;
    if (isIn && !this.wet.has(slot)) {
      this.splash(player, 9);
      this.sound.play('splash', { pan: panOf(player.x), volume: slot === this.localSlot ? 0.6 : 0.3 });
    }
    if (isIn) this.wet.add(slot);
    else this.wet.delete(slot);
    if (ground === Ground.Plain) {
      this.stepDust(dt, player);
      return;
    }
    if (player.speed < 0.5 || Math.random() > dt * 12 * this.effects.light.density) return;
    if (isIn) {
      this.splash(player, 2);
      this.effects.light.emit({ at: { x: player.x, y: 0.05, z: player.z }, life: 0.5, size: [0.3, 1.1], color: [0xffffff, 0xa8f2ff], opacity: 0.5, shape: Shape.Ring });
      return;
    }
    this.effects.light.emit({
      at: { x: player.x + between(-0.2, 0.2), y: 0.08, z: player.z + between(-0.1, 0.2) },
      velocity: { x: between(-0.8, 0.8), y: between(0.6, 1.6), z: between(-0.8, 0.8) },
      gravity: 3,
      life: between(0.3, 0.5),
      size: [0.2, 0.04],
      color: [0xffffff, 0x8fe4ff],
      shape: Shape.Star,
    });
  }

  private splash({ x, z }: PlayerFrame, drops: number): void {
    for (let i = this.effects.light.amount(drops); i > 0; i--) {
      const angle = Math.random() * Math.PI * 2;
      this.effects.light.emit({
        at: { x: x + Math.cos(angle) * 0.25, y: 0.1, z: z + Math.sin(angle) * 0.25 },
        velocity: { x: Math.cos(angle) * between(0.5, 1.4), y: between(1.5, 3), z: Math.sin(angle) * between(0.5, 1.4) },
        gravity: 9,
        life: between(0.3, 0.55),
        size: [0.15, 0.05],
        color: [0xffffff, 0x5cd8f0],
        shape: Shape.Spark,
      });
    }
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
