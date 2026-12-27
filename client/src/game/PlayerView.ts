import {
  CanvasTexture,
  ConeGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  type ShaderMaterial,
} from 'three';
import type { CharacterId, Dir, PlayerSlot } from '@bomberwaks/shared';
import { Character } from './Character';
import { shieldMaterial } from './Fire';
import type { ArmorLevel } from './might';
import { TEAM } from './palette';

/** What the view needs to know about a player each frame. Positions are in world units. */
export interface PlayerFrame {
  x: number;
  z: number;
  facing: Dir;
  /** Tiles per second. */
  speed: number;
  shielded: boolean;
  /** Milliseconds of shield left. */
  shieldLeft: number;
  protected: boolean;
  /** Milliseconds for which the ability still goes on. */
  busy: number;
  /** Someone has slowed them down. */
  slowed: boolean;
  /** What they wear, now that they are strong. */
  armor: ArmorLevel;
}

/** The ring of someone who has been slowed down. */
const SLOWED = 0xa66bff;

function tagTexture(name: string, slot: PlayerSlot): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '700 50px "Barlow Semi Condensed", sans-serif';
  const width = Math.min(372, ctx.measureText(name).width + 52);
  const left = (canvas.width - width) / 2;
  ctx.fillStyle = '#17142b';
  ctx.beginPath();
  ctx.roundRect(left, 14, width, 68, 10);
  ctx.fill();
  ctx.fillStyle = TEAM[slot].css;
  ctx.beginPath();
  ctx.roundRect(left + 5, 19, width - 10, 58, 7);
  ctx.fill();
  ctx.fillStyle = '#fff4d9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, canvas.width / 2, 50, width - 28);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** A character plus everything that travels with it: ring, name, shield, pointer. */
export class PlayerView {
  readonly group = new Group();
  readonly character: Character;
  private readonly ring: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly shield: Mesh;
  private readonly shieldSkin: ShaderMaterial;
  private readonly tag: Sprite;
  private readonly pointer: Mesh;
  private isLocal = false;
  private time = 0;
  private shieldPop = 0;
  /** False until the first picture. What someone wears by then is nothing new. */
  private isDressed = false;

  constructor(
    readonly slot: PlayerSlot,
    character: CharacterId,
  ) {
    this.character = new Character(character, slot);
    this.group.add(this.character.root);

    const ringMaterial = new MeshBasicMaterial({ color: TEAM[slot].bright, transparent: true, opacity: 0.85, depthWrite: false });
    this.ring = new Mesh(new RingGeometry(0.4, 0.475, 32, 1, 0, Math.PI * 1.55).rotateX(-Math.PI / 2), ringMaterial);
    this.ring.position.y = 0.025;
    this.ring.renderOrder = 2;

    this.shieldSkin = shieldMaterial(0xffd25e);
    this.shield = new Mesh(new IcosahedronGeometry(0.78, 4), this.shieldSkin);
    this.shield.position.y = 0.56;
    this.shield.visible = false;
    this.shield.renderOrder = 11;

    this.tag = new Sprite(new SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }));
    this.tag.scale.set(1.62, 0.405, 1);
    this.tag.position.y = 1.62;
    this.tag.renderOrder = 20;

    this.pointer = new Mesh(new ConeGeometry(0.13, 0.2, 4).rotateX(Math.PI), new MeshBasicMaterial({ color: 0xffd84a, depthTest: false, transparent: true }));
    this.pointer.renderOrder = 21;
    this.group.add(this.ring, this.shield, this.tag, this.pointer);
  }

  setIdentity(name: string, isLocal: boolean): void {
    this.isLocal = isLocal;
    const { material } = this.tag;
    material.map?.dispose();
    material.map = tagTexture(name, this.slot);
    material.needsUpdate = true;
  }

  /** Name, ring and pointer are only useful during play. */
  setLabels(visible: boolean): void {
    this.tag.visible = this.ring.visible = visible;
    this.pointer.visible = visible && this.isLocal;
  }

  breakShield(): void {
    this.shieldPop = 1;
  }

  reset(): void {
    this.character.reset();
    this.isDressed = false;
    this.shieldPop = 0;
    this.shield.visible = false;
  }

  /** Tells whether they have just put on better armor. */
  update(dt: number, frame: PlayerFrame): boolean {
    this.time += dt;
    this.group.position.set(frame.x, 0, frame.z);
    this.character.face(frame.facing);
    // Nothing hurts a rhino during its charge either. But that is over soon, and it should look strong.
    const isCharging = this.character.id === 'rhino' && frame.busy > 0;
    this.character.setFlicker(frame.protected && !frame.shielded && !isCharging);
    this.character.setBusy(frame.busy > 0);
    const isStronger = this.character.wear(frame.armor, this.isDressed) && this.isDressed;
    this.isDressed = true;
    this.character.update(dt, frame.speed);
    this.ring.rotation.y += dt * (frame.slowed ? -0.5 : 1.6);
    this.ring.material.color.setHex(frame.slowed ? SLOWED : TEAM[this.slot].bright);
    this.pointer.position.y = 2.02 + Math.sin(this.time * 5) * 0.07;
    this.pointer.rotation.y = this.time * 2;

    this.shieldPop = Math.max(0, this.shieldPop - dt * 4);
    this.shield.visible = frame.shielded || this.shieldPop > 0;
    if (!this.shield.visible) return isStronger;
    // Flickers during its last two seconds.
    const ending = frame.shielded && frame.shieldLeft < 2000 ? 0.45 + 0.55 * Math.abs(Math.sin(this.time * 9)) : 1;
    this.shieldSkin.uniforms.uTime!.value = this.time;
    this.shieldSkin.uniforms.uStrength!.value = frame.shielded ? ending : this.shieldPop * 2;
    this.shield.scale.setScalar(frame.shielded ? 1 + Math.sin(this.time * 4) * 0.02 : 1.6 - this.shieldPop * 0.5);
    return isStronger;
  }
}
