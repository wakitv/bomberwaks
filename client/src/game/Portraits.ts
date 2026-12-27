import { DirectionalLight, HemisphereLight, MathUtils, PerspectiveCamera, Scene } from 'three';
import type { CharacterId, PlayerSlot } from '@bomberwaks/shared';
import { Character } from './Character';
import type { Stage } from './Stage';

/** Edge of a picture in pixels. The canvases on the page have the same size. */
export const PORTRAIT_SIZE = 192;

const FOV = 20;
/** How much of the world a picture shows: from the shoulders to the tips of the antennae. */
const HEIGHT = 1.02;
const MIDDLE = 0.93;

/** Shows the face of a character in a canvas, in the colours of a team. */
export type PaintPortrait = (canvas: HTMLCanvasElement, id: CharacterId, slot: PlayerSlot) => void;

/**
 * Pictures of the characters, taken with the game's own camera and models. Each
 * one is taken when it is first needed, and only one per frame, so that nothing
 * stutters.
 */
export class Portraits {
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 20);
  private readonly pictures = new Map<string, HTMLCanvasElement>();
  /** Canvases on the page that still wait for a picture. */
  private readonly waiting = new Map<string, { id: CharacterId; slot: PlayerSlot; canvases: Set<HTMLCanvasElement> }>();

  constructor(private readonly stage: Stage) {
    const sun = new DirectionalLight(0xffe9cf, 3.1);
    sun.position.set(-2.5, 4, 4.5);
    const rim = new DirectionalLight(0xff9a66, 1.6);
    rim.position.set(3, 3, -4);
    this.scene.add(new HemisphereLight(0xc6d2ff, 0xffc9a6, 1.9), sun, rim);
    this.scene.environment = stage.scene.environment;
    this.scene.environmentIntensity = stage.scene.environmentIntensity;
    this.camera.position.set(0, MIDDLE + 0.42, HEIGHT / 2 / Math.tan(MathUtils.degToRad(FOV / 2)) + 0.3);
    this.camera.lookAt(0, MIDDLE, 0);
  }

  readonly paint: PaintPortrait = (canvas, id, slot) => {
    const key = `${id} ${slot}`;
    if (canvas.dataset.shows === key) return;
    canvas.dataset.shows = key;
    const picture = this.pictures.get(key);
    if (picture) {
      this.copy(picture, canvas);
      return;
    }
    const entry = this.waiting.get(key) ?? { id, slot, canvases: new Set() };
    entry.canvases.add(canvas);
    this.waiting.set(key, entry);
  };

  /** Takes one missing picture. Call before the frame is drawn, because it uses the same canvas. */
  takeNext(): void {
    const [next] = this.waiting;
    if (!next) return;
    const [key, { id, slot, canvases }] = next;
    this.waiting.delete(key);
    const picture = this.photograph(id, slot);
    this.pictures.set(key, picture);
    // Some may show someone else by now.
    for (const canvas of canvases) if (canvas.dataset.shows === key) this.copy(picture, canvas);
  }

  /** During a match, nothing else is drawn. So whatever its display needs has to be there before. */
  takeAll(): void {
    while (this.waiting.size > 0) this.takeNext();
  }

  private photograph(id: CharacterId, slot: PlayerSlot): HTMLCanvasElement {
    const { stage, scene } = this;
    const character = new Character(id, slot);
    character.turnTo(0.36, true);
    character.holdStill();
    scene.add(character.root);
    const size = PORTRAIT_SIZE / stage.renderer.getPixelRatio();
    stage.beginFrame();
    stage.draw(this.camera, { x: 0, y: 0, width: size, height: size }, scene);
    scene.remove(character.root);
    character.dispose();

    const picture = document.createElement('canvas');
    picture.width = picture.height = PORTRAIT_SIZE;
    // Right away: the browser clears the big canvas after each frame.
    picture.getContext('2d')!.drawImage(stage.canvas, 0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE, 0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);
    return picture;
  }

  private copy(picture: HTMLCanvasElement, canvas: HTMLCanvasElement): void {
    canvas.width = canvas.height = PORTRAIT_SIZE;
    canvas.getContext('2d')!.drawImage(picture, 0, 0);
  }
}
