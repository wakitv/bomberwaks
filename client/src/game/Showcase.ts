import { MathUtils, PerspectiveCamera } from 'three';
import {
  CHARACTERS,
  Cell,
  DEFAULT_RULES,
  Dir,
  Ground,
  MODES,
  PLACES,
  slotsOf,
  type CharacterId,
  type MatchState,
  type PerPlayer,
  type PlayerSlot,
  type PlayerStats,
} from '@bomberwaks/shared';
import type { MatchView } from './MatchView';
import { isReady } from './characters';
import { armorOf } from './might';
import type { PlayerFrame } from './PlayerView';
import type { Stage, Viewport } from './Stage';
import { TEAM } from './palette';

const FOV = 30;
const HALF = Math.tan(MathUtils.degToRad(FOV) / 2);

/** An arena made to be looked at: an open stage in front, a skyline of blocks behind. */
function displayArena(): MatchState['map'] {
  const { cols, rows } = MODES.duel;
  const cells: Cell[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const edge = Math.min(col, cols - 1 - col);
      if (row >= 8 || (row >= 5 && edge > 2)) cells.push(Cell.Floor);
      else if (row % 2 === 1 && col % 2 === 1) cells.push(Cell.Wall);
      else cells.push((col * 7 + row * 5) % 4 === 0 ? Cell.Floor : Cell.Crate);
    }
  }
  const ground = cells.map(() => Ground.Plain);
  return { id: 'display', name: '', place: PLACES[0], cols, rows, cells, ground, tunnels: { rows: [], cols: [] }, spawns: [{ col: 0, row: 10 }, { col: 12, row: 0 }], pads: [{ col: 6, row: 5 }] };
}

const stats = { alive: true } as PlayerStats;
const DISPLAY: Parameters<MatchView['load']>[0] = {
  rules: DEFAULT_RULES,
  map: displayArena(),
  players: Array.from({ length: 4 }, () => ({ playerId: '', name: '', character: 'tiger', isBot: false })) as unknown as MatchState['players'],
  motion: Array.from({ length: 4 }, () => [0, 0, Dir.Down, 0, 0, 0, 0, 0, 0, 0]) as unknown as MatchState['motion'],
  stats: Array.from({ length: 4 }, () => stats) as MatchState['stats'],
};

export type Scene =
  /** The player, and someone else from the cast who changes all the time. */
  | { kind: 'menu'; character: CharacterId }
  /** One character to look at, in the colours of the player's place. */
  | { kind: 'choose'; character: CharacterId; slot: PlayerSlot }
  /** A place without a character is still empty. */
  | { kind: 'lobby'; characters: readonly (CharacterId | null)[] }
  /** `winner` is null after a draw between those in the first place. */
  | { kind: 'results'; players: readonly { character: CharacterId; place: number; stats: PlayerStats }[]; winner: PlayerSlot | null };

interface Spot {
  x: number;
  z: number;
  yaw: number;
}

const HIDDEN: Spot = { x: 0, z: -4, yaw: 0 };
/** In the lobby, everyone stands far enough away from the others to have the picture for themselves. */
const LOBBY: Readonly<Record<number, readonly Spot[]>> = {
  2: [{ x: -3, z: 3.6, yaw: 0.22 }, { x: 3, z: 3.6, yaw: -0.22 }],
  4: [{ x: -4.8, z: 3.6, yaw: 0.22 }, { x: -1.6, z: 3.6, yaw: 0.1 }, { x: 1.6, z: 3.6, yaw: -0.1 }, { x: 4.8, z: 3.6, yaw: -0.22 }],
};
/** Around the winner, the best one first. */
const LOSERS: readonly Spot[] = [{ x: 1.75, z: 3.1, yaw: -0.45 }, { x: -1.75, z: 3.1, yaw: 0.45 }, { x: 0.95, z: 2, yaw: -0.2 }];
/** The four of a squad with a single winner, in the order of their places. Nobody stands behind someone else. */
const FOUR: readonly Spot[] = [{ x: -0.4, z: 4.1, yaw: 0 }, { x: 1.05, z: 3.2, yaw: -0.3 }, { x: -1.9, z: 3, yaw: 0.45 }, { x: 2.3, z: 2.4, yaw: -0.5 }];

/** Seconds until the next guest shows up in the menu, and for how long a new face jumps for joy. */
const GUEST_SECONDS = 5;
const HELLO_SECONDS = 1.15;

const between = (min: number, max: number): number => min + Math.random() * (max - min);

/** The 3D scenes behind the menus, the lobby and the results. They reuse the match's world. */
export class Showcase {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 260);
  private scene: Scene | null = null;
  /** Who the menu shows next to the player, one after the other. */
  private readonly guests = [...CHARACTERS].sort(() => Math.random() - 0.5);
  private nextGuest = 0;
  /** Seconds left to jump, per place. */
  private readonly hello = [0, 0, 0, 0] as PerPlayer<number>;
  /** Where everyone stands. Whoever has no place is out of sight. */
  private spots: readonly (Spot | undefined)[] = [];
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
    // After a match, everyone stays where it took place.
    if (!before) {
      view.load({ ...DISPLAY, map: { ...DISPLAY.map, place: this.stage.place } }, null);
      view.showFaces([]);
    }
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
    switch (scene.kind) {
      case 'menu':
        this.place([{ x: -1.05, z: 3.9, yaw: 0.3 }, { x: 1.05, z: 3.9, yaw: -0.3 }]);
        this.show(0, scene.character, !isNew);
        if (isNew || this.guests[0] === scene.character) this.inviteGuest(!isNew);
        break;
      case 'choose': {
        const spots: Spot[] = [];
        spots[scene.slot] = { x: 0, z: 4.1, yaw: 0 };
        this.place(spots);
        this.show(scene.slot, scene.character, !isNew);
        break;
      }
      case 'lobby': {
        const wasThere = view.players.map(({ group }) => group.visible);
        this.place(LOBBY[scene.characters.length]!.map((spot, slot) => (scene.characters[slot] ? spot : undefined)));
        scene.characters.forEach((character, slot) => {
          if (character) this.show(slot as PlayerSlot, character, !isNew && wasThere[slot]);
        });
        break;
      }
      case 'results': {
        const { players, winner } = scene;
        const first = players.filter(({ place }) => place === 1).length;
        const order = [...players.keys()].sort((a, b) => players[a]!.place - players[b]!.place);
        const spots: Spot[] = [];
        order.forEach((slot, i) => {
          // After a draw, everyone in the first place stands in front.
          const row = i - first;
          if (first === 1 && players.length === 4) spots[slot] = { ...FOUR[i]! };
          else spots[slot] = row < 0 ? { x: (i - (first - 1) / 2) * 1.7, z: 4.1, yaw: 0 } : { ...LOSERS[row]! };
        });
        // In a duel, the loser stands where their side of the arena is.
        if (winner === 1 && players.length === 2) spots[0] = { x: -1.75, z: 3.1, yaw: 0.45 };
        this.place(spots);
        players.forEach(({ character }, slot) => {
          this.show(slot as PlayerSlot, character);
          view.players[slot as PlayerSlot].character.mood = winner === slot ? 'victory' : 'defeat';
        });
        break;
      }
    }
  }

  private place(spots: readonly (Spot | undefined)[]): void {
    this.spots = spots.map((spot) => spot && { ...spot });
    this.view.players.forEach(({ group }, slot) => (group.visible = !!spots[slot]));
  }

  /** Puts a character in one of the places. A new face says hello. */
  private show(slot: PlayerSlot, id: CharacterId, sayHello = false): void {
    const { character } = this.view.players[slot];
    if (!character.become(id) || !sayHello) return;
    this.hello[slot] = HELLO_SECONDS;
    character.mood = 'victory';
  }

  /** Whether everyone in the scene is modelled. If not, goes on with it for so many milliseconds. */
  isReady(forMs: number): boolean {
    const { scene } = this;
    const cast: (CharacterId | null)[] = [];
    if (scene?.kind === 'menu') cast.push(scene.character, this.guests[0]!);
    if (scene?.kind === 'choose') cast[scene.slot] = scene.character;
    if (scene?.kind === 'lobby') cast.push(...scene.characters);
    const end = performance.now() + forMs;
    return cast.every((id, slot) => !id || isReady(id, slot as PlayerSlot, end - performance.now()));
  }

  /** Who comes after the guest that is there now. */
  private following(): CharacterId {
    const mine = this.scene?.kind === 'menu' ? this.scene.character : null;
    return this.guests.slice(1).find((id) => id !== mine) ?? this.guests[0]!;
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
    for (const slot of slotsOf(this.hello)) {
      if (this.hello[slot] <= 0) continue;
      this.hello[slot] -= dt;
      if (this.hello[slot] <= 0) this.view.players[slot].character.mood = 'play';
    }
    if (this.scene?.kind === 'menu' && (this.nextGuest -= dt) <= 0 && isReady(this.following(), 1, 3)) this.inviteGuest(true);
    if (this.scene?.kind === 'choose') this.spots[this.scene.slot]!.yaw = Math.sin(this.time * 0.9) * 0.6;
    const spots = this.view.players.map((_, slot) => this.spots[slot] ?? HIDDEN);
    // After a match, they still wear what they fought in.
    const fighters = this.scene?.kind === 'results' ? this.scene.players : [];
    const players = spots.map(
      ({ x, z }, slot): PlayerFrame => ({ x, z, facing: Dir.None, speed: 0, shielded: false, shieldLeft: 0, protected: false, busy: 0, slowed: false, armor: fighters[slot] ? armorOf(fighters[slot].stats) : 0 }),
    ) as PerPlayer<PlayerFrame>;
    this.view.players.forEach(({ character }, slot) => character.turnTo(spots[slot]!.yaw));
    this.view.update(dt, { clock: 0, players, bombs: [], powerUps: [], danger: [], threats: [], fires: [] });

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

  /** Everyone's portrait, each in its own window on the page. */
  drawLobby(windows: readonly Viewport[]): void {
    const { camera } = this;
    windows.forEach((window, slot) => {
      const { x, z } = LOBBY[windows.length]![slot]!;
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
    const { camera } = this;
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
