import { MathUtils, PerspectiveCamera } from 'three';
import {
  CHARACTERS,
  Cell,
  DEFAULT_RULES,
  Dir,
  GRID_COLS,
  GRID_ROWS,
  POSITION_SCALE,
  type CharacterId,
  type MatchState,
  type Pair,
  type PlayerSlot,
  type PlayerStats,
} from '@bomberwaks/shared';
import type { MatchView } from './MatchView';
import type { PlayerFrame } from './PlayerView';
import type { Stage, Viewport } from './Stage';
import { TEAM } from './palette';

const FOV = 30;
const HALF = Math.tan(MathUtils.degToRad(FOV) / 2);

/** An arena made to be looked at: an open stage in front, a skyline of blocks behind. */
function displayArena(): MatchState['map'] {
  const cells: Cell[] = [];
  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      const edge = Math.min(col, GRID_COLS - 1 - col);
      if (row >= 8 || (row >= 5 && edge > 2)) cells.push(Cell.Floor);
      else if (row % 2 === 1 && col % 2 === 1) cells.push(Cell.Wall);
      else cells.push((col * 7 + row * 5) % 4 === 0 ? Cell.Floor : Cell.Crate);
    }
  }
  return { id: 'display', name: '', cols: GRID_COLS, rows: GRID_ROWS, cells, spawns: [{ col: 0, row: 10 }, { col: 12, row: 0 }], pads: [{ col: 6, row: 5 }] };
}

const stats = { alive: true } as PlayerStats;
const DISPLAY: Parameters<MatchView['load']>[0] = {
  rules: DEFAULT_RULES,
  map: displayArena(),
  players: [{ playerId: '', name: '', character: 'tiger' }, { playerId: '', name: '', character: 'panda' }],
  motion: [[0, 0, Dir.Down, 0, 0, 0, 0, 0, 0, 0], [POSITION_SCALE, 0, Dir.Down, 0, 0, 0, 0, 0, 0, 0]],
  stats: [stats, stats],
};

export type Scene =
  /** The player, and someone else from the cast who changes all the time. */
  | { kind: 'menu'; character: CharacterId }
  /** One character to look at, in the colours of the player's place. */
  | { kind: 'choose'; character: CharacterId; slot: PlayerSlot }
  /** A place without a character is still empty. */
  | { kind: 'lobby'; characters: Pair<CharacterId | null> }
  | { kind: 'results'; characters: Pair<CharacterId>; winner: PlayerSlot | null };

/** Seconds until the next guest shows up in the menu, and for how long a new face jumps for joy. */
const GUEST_SECONDS = 5;
const HELLO_SECONDS = 1.15;

const between = (min: number, max: number): number => min + Math.random() * (max - min);

/** The 3D scenes behind the menus, the lobby and the results. They reuse the match's world. */
export class Showcase {
  private readonly cameras: Pair<PerspectiveCamera> = [new PerspectiveCamera(FOV, 1, 0.5, 260), new PerspectiveCamera(FOV, 1, 0.5, 260)];
  private scene: Scene | null = null;
  /** Who the menu shows next to the player, one after the other. */
  private readonly guests = [...CHARACTERS].sort(() => Math.random() - 0.5);
  private nextGuest = 0;
  /** Seconds left to jump, per place. */
  private readonly hello: Pair<number> = [0, 0];
  private spots: Pair<{ x: number; z: number; yaw: number }> = [{ x: 0, z: 0, yaw: 0 }, { x: 0, z: 0, yaw: 0 }];
  private time = 0;
  private nextFirework = 1;

  constructor(
    private readonly stage: Stage,
    private readonly view: MatchView,
  ) {}

  /** Leaves the display, so the next match can load its own arena. */
  close(): void {
    this.scene = null;
  }

  /** Also call this when something about the scene changes. */
  open(scene: Scene): void {
    const { view } = this;
    const before = this.scene;
    const isNew = before?.kind !== scene.kind;
    if (!before) view.load(DISPLAY, null);
    if (isNew) {
      this.nextFirework = 0.6;
      this.hello.fill(0);
      for (const player of view.players) {
        player.reset();
        player.setLabels(false);
        player.group.visible = true;
      }
    }
    this.scene = scene;
    const [one, two] = view.players;
    switch (scene.kind) {
      case 'menu':
        this.spots = [{ x: -1.05, z: 3.9, yaw: 0.3 }, { x: 1.05, z: 3.9, yaw: -0.3 }];
        this.show(0, scene.character, !isNew);
        if (isNew || this.guests[0] === scene.character) this.inviteGuest(!isNew);
        break;
      case 'choose': {
        const { slot } = scene;
        const spot = { x: 0, z: 4.1, yaw: 0 };
        const outOfSight = { x: 0, z: -4, yaw: 0 };
        this.spots = slot === 0 ? [spot, outOfSight] : [outOfSight, spot];
        one.group.visible = slot === 0;
        two.group.visible = slot === 1;
        this.show(slot, scene.character, !isNew);
        break;
      }
      case 'lobby':
        this.spots = [{ x: -3, z: 3.6, yaw: 0.22 }, { x: 3, z: 3.6, yaw: -0.22 }];
        scene.characters.forEach((character, slot) => {
          const { group } = view.players[slot as PlayerSlot];
          if (character) this.show(slot as PlayerSlot, character, !isNew && group.visible);
          group.visible = character !== null;
        });
        break;
      case 'results': {
        scene.characters.forEach((character, slot) => this.show(slot as PlayerSlot, character));
        const { winner } = scene;
        const first = { x: winner === null ? -0.85 : 0, z: 4.1, yaw: 0 };
        const second = { x: winner === null ? 0.85 : winner === 0 ? 1.75 : -1.75, z: winner === null ? 4.1 : 3.1, yaw: winner === 0 ? -0.45 : 0.45 };
        this.spots = winner === 1 ? [second, first] : [first, second];
        one.character.mood = winner === 0 ? 'victory' : 'defeat';
        two.character.mood = winner === 1 ? 'victory' : 'defeat';
        break;
      }
    }
  }

  /** Puts a character in one of the two places. A new face says hello. */
  private show(slot: PlayerSlot, id: CharacterId, sayHello = false): void {
    const { character } = this.view.players[slot];
    if (!character.become(id) || !sayHello) return;
    this.hello[slot] = HELLO_SECONDS;
    character.mood = 'victory';
  }

  /** The next one in line, but never the player's own character. */
  private inviteGuest(sayHello: boolean): void {
    if (this.scene?.kind !== 'menu') return;
    do this.guests.push(this.guests.shift()!);
    while (this.guests[0] === this.scene.character);
    this.nextGuest = GUEST_SECONDS;
    this.show(1, this.guests[0]!, sayHello);
  }

  update(dt: number): void {
    this.time += dt;
    for (const slot of [0, 1] as const) {
      if (this.hello[slot] <= 0) continue;
      this.hello[slot] -= dt;
      if (this.hello[slot] <= 0) this.view.players[slot].character.mood = 'play';
    }
    if (this.scene?.kind === 'menu' && (this.nextGuest -= dt) <= 0) this.inviteGuest(true);
    if (this.scene?.kind === 'choose') this.spots[this.scene.slot].yaw = Math.sin(this.time * 0.9) * 0.6;
    const players = this.spots.map(
      ({ x, z }): PlayerFrame => ({ x, z, facing: Dir.None, speed: 0, shielded: false, shieldLeft: 0, protected: false, busy: 0, slowed: false }),
    ) as Pair<PlayerFrame>;
    for (const slot of [0, 1] as const) this.view.players[slot].character.turnTo(this.spots[slot].yaw);
    this.view.update(dt, { clock: 0, players, bombs: [], powerUps: [], danger: [], fires: [] });

    this.nextFirework -= dt;
    if (this.scene?.kind === 'lobby' || this.nextFirework > 0) return;
    const party = this.scene?.kind === 'results';
    this.nextFirework = party ? between(0.35, 1.1) : between(1.6, 3.6);
    const colors = [TEAM[0].bright, TEAM[1].bright, 0xffd25e, 0xff8fb0, 0x8ff0d0];
    this.view.launchFirework(between(-10, 10), between(6, 11), between(-20, -9), colors[Math.floor(Math.random() * colors.length)]!, !party);
  }

  /** One wide shot with both characters in the free part of the page. */
  drawMenu(focus: Viewport): void {
    this.shoot(focus, { width: 5.2, height: 4.4, y: 1.15, z: 3.4, turn: Math.sin(this.time * 0.16) * 0.2, lift: 0.17 });
  }

  /** One character, as large as possible. */
  drawChoice(focus: Viewport): void {
    this.shoot(focus, { width: 2.1, height: 2.05, y: 0.8, z: 4.1, turn: 0, lift: 0.16 });
  }

  /** The camera sways around the winner. */
  drawResults(focus: Viewport): void {
    this.shoot(focus, { width: 4.6, height: 3.9, y: 0.95, z: 3.8, turn: Math.sin(this.time * 0.35) * 0.32, lift: 0.14 });
  }

  /** Two portraits, each in its own window on the page. */
  drawLobby(windows: Pair<Viewport>): void {
    windows.forEach((window, slot) => {
      const camera = this.cameras[slot as PlayerSlot];
      const { x, z } = this.spots[slot as PlayerSlot];
      const aspect = window.width / Math.max(1, window.height);
      const distance = Math.max(2.15, 2.0 / aspect) / (2 * HALF);
      camera.aspect = aspect;
      camera.clearViewOffset();
      camera.position.set(x + Math.sin(this.time * 0.4 + slot) * 0.18, 1.25, z + distance);
      camera.lookAt(x, 0.8, z);
      camera.updateProjectionMatrix();
      this.stage.draw(camera, window);
    });
  }

  private shoot(focus: Viewport, shot: { width: number; height: number; y: number; z: number; turn: number; lift: number }): void {
    const [camera] = this.cameras;
    const { width, height } = this.stage.size;
    // Far enough away for the subject to fit into the free area, not just the page.
    const distance = Math.max((shot.height * height) / focus.height, (shot.width * height) / focus.width) / (2 * HALF);
    camera.aspect = width / height;
    camera.position.set(
      Math.sin(shot.turn) * distance * Math.cos(shot.lift),
      shot.y + Math.sin(shot.lift) * distance,
      shot.z + Math.cos(shot.turn) * distance * Math.cos(shot.lift),
    );
    camera.lookAt(0, shot.y, shot.z);
    camera.setViewOffset(width, height, width / 2 - focus.x - focus.width / 2, height / 2 - focus.y - focus.height / 2, width, height);
    this.stage.draw(camera, { x: 0, y: 0, width, height });
  }
}
