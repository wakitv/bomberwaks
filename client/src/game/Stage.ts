import {
  ACESFilmicToneMapping,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PCFShadowMap,
  PMREMGenerator,
  Scene,
  WebGLRenderer,
  type PerspectiveCamera,
  type Texture,
} from 'three';
import { MODES, PLACES, type GridSize, type PlaceId } from '@bomberwaks/shared';
import { glowTexture } from '../assets/textures';
import { Backdrop } from './Backdrop';
import { hair } from './pelt';
import { LOOKS } from './places';
import { coarseness } from './sculpt';
import { dress } from './surfaces';

/** A rectangle on the page, in CSS pixels from the top-left corner. */
export interface Viewport {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Quality = 'low' | 'medium' | 'high';

interface QualitySettings {
  pixelRatio: number;
  shadowSize: number;
  /** Shadows are drawn anew every so many frames. They are about half of the work. */
  shadowEvery: number;
  particles: number;
  /** Surfaces with real depth, which catch the light of the sky. */
  isRich: boolean;
}

const QUALITY: Record<Quality, QualitySettings> = {
  low: { pixelRatio: 1, shadowSize: 0, shadowEvery: 1, particles: 0.4, isRich: false },
  medium: { pixelRatio: 1.5, shadowSize: 1024, shadowEvery: 2, particles: 0.7, isRich: true },
  high: { pixelRatio: 2, shadowSize: 2048, shadowEvery: 1, particles: 1, isRich: true },
};

export interface Warmth {
  isDone: boolean;
}

/** Has everything in a scene prepared for the graphics card in the background. */
export function warmUp(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): Warmth {
  const warmth = { isDone: false };
  const done = (): void => void (warmth.isDone = true);
  renderer.compileAsync(scene, camera).then(done, done);
  return warmth;
}

/** The renderer, the one shared scene, and its light. */
export class Stage {
  readonly scene = new Scene();
  readonly renderer: WebGLRenderer;
  /** Where everything happens at the moment. */
  place: PlaceId = PLACES[0];
  readonly glow = glowTexture();
  private readonly sun = new DirectionalLight();
  private readonly rim = new DirectionalLight();
  private readonly ambient = new HemisphereLight();
  private readonly fog = new Fog(0);
  /** Every place that has been shown, with what metal reflects there: a blurred copy of the island and sky. */
  private readonly places = new Map<PlaceId, { backdrop: Backdrop; reflection: Texture }>();
  quality: Quality = 'high';
  /** Frames since the shadows were drawn. */
  private shadowAge = Infinity;
  private width = 1;
  private height = 1;

  private warmth: Warmth | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    // The shadow map is drawn once per frame, also when the lobby shows two views.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setScissorTest(true);
    // Transparent wherever nothing is drawn, so the page shows around the lobby's portraits.
    this.renderer.setClearColor(0x000000, 0);

    this.sun.position.set(-6.5, 13, 6.5);
    this.sun.castShadow = true;
    const { shadow } = this.sun;
    shadow.camera.near = 1;
    shadow.camera.far = 36;
    shadow.bias = -0.0006;
    shadow.normalBias = 0.03;
    shadow.radius = 3.5;
    this.rim.position.set(-8, 5, -12);
    this.scene.fog = this.fog;
    this.scene.add(this.ambient, this.sun, this.rim);
    this.scene.environmentIntensity = 0.55;
    this.setArena(MODES.duel, this.place);

    this.setQuality('high');
  }

  get particleDensity(): number {
    return QUALITY[this.quality].particles;
  }

  setQuality(quality: Quality): void {
    if (QUALITY[quality].isRich !== QUALITY[this.quality].isRich) this.warmth = null;
    this.quality = quality;
    const { shadowSize } = QUALITY[quality];
    const { shadow } = this.sun;
    this.sun.castShadow = shadowSize > 0;
    this.shadowAge = Infinity;
    if (shadowSize > 0 && shadow.mapSize.x !== shadowSize) {
      shadow.mapSize.set(shadowSize, shadowSize);
      shadow.map?.dispose();
      shadow.map = null;
    }
    hair.isDrawn = QUALITY[quality].isRich;
    coarseness.value = hair.isDrawn ? 1 : 1.3;
    this.light();
    this.dress();
    this.applySize(true);
  }

  /** Call after something with a surface was added to the scene. */
  dress(): void {
    dress(this.scene, QUALITY[this.quality].isRich);
  }

  /** What is rich catches light from the whole sky, so it needs less of the light that comes from everywhere. */
  private light(): void {
    const { light } = LOOKS[this.place];
    const { isRich } = QUALITY[this.quality];
    this.ambient.intensity = light.ambient * (isRich ? 0.55 : 0.9);
    this.sun.intensity = light.sunStrength * (isRich ? 1.25 : 1.05);
  }

  get backdrop(): Backdrop {
    return this.places.get(this.place)!.backdrop;
  }

  /** Goes to a place and makes room for an arena of this size: the island grows, and so does the area with shadows. */
  setArena(size: GridSize, place: PlaceId): void {
    this.shadowAge = Infinity;
    this.goTo(place);
    this.backdrop.setArena(size);
    const { camera } = this.sun.shadow;
    const reach = Math.hypot(size.cols, size.rows) / 2 + 2.5;
    camera.left = camera.bottom = -reach;
    camera.right = camera.top = reach;
    camera.updateProjectionMatrix();
  }

  /** Changes the light and everything around the arena. A place is built when it is first needed. */
  private goTo(place: PlaceId): void {
    if (this.place === place && this.places.has(place)) return;
    const { fog, light } = LOOKS[place];
    this.fog.color.setHex(fog.color);
    [this.fog.near, this.fog.far] = [fog.near, fog.far];
    this.ambient.color.setHex(light.above);
    this.ambient.groundColor.setHex(light.below);
    this.sun.color.setHex(light.sun);
    this.rim.color.setHex(light.rim);
    this.rim.intensity = light.rimStrength;
    this.renderer.toneMappingExposure = light.exposure;
    if (!this.places.has(place)) {
      this.places.set(place, this.build(place));
      this.warmth = null;
    }
    this.place = place;
    this.light();
    this.dress();
    for (const [id, { backdrop }] of this.places) backdrop.group.visible = id === place;
    this.scene.environment = this.places.get(place)!.reflection;
  }

  private build(place: PlaceId): { backdrop: Backdrop; reflection: Texture } {
    const backdrop = new Backdrop(this.glow, LOOKS[place]);
    // Nothing but the place itself may show in the reflection.
    const empty = new Scene();
    empty.fog = this.fog;
    empty.add(backdrop.group, this.ambient, this.sun, this.rim);
    const pmrem = new PMREMGenerator(this.renderer);
    const reflection = pmrem.fromScene(empty, 0.05, 0.5, 200).texture;
    pmrem.dispose();
    this.scene.add(backdrop.group, this.ambient, this.sun, this.rim);
    return { backdrop, reflection };
  }

  /**
   * Whether the graphics card knows how to paint everything in the scene. It learns that in the background,
   * and the page would stop if something were drawn before.
   */
  isWarm(camera: PerspectiveCamera): boolean {
    this.warmth ??= warmUp(this.renderer, this.scene, camera);
    return this.warmth.isDone;
  }

  /** Whether something has been drawn yet. */
  get hasBegun(): boolean {
    return this.warmth !== null;
  }

  /** Call every frame. Does nothing unless the canvas changed size. */
  applySize(force = false): void {
    const { clientWidth, clientHeight } = this.canvas;
    if (!force && clientWidth === this.width && clientHeight === this.height) return;
    this.width = Math.max(1, clientWidth);
    this.height = Math.max(1, clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY[this.quality].pixelRatio));
    this.renderer.setSize(this.width, this.height, false);
  }

  beginFrame(): void {
    this.applySize();
    if (++this.shadowAge >= QUALITY[this.quality].shadowEvery) {
      this.shadowAge = 0;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.setViewport(0, 0, this.width, this.height);
    this.renderer.setScissor(0, 0, this.width, this.height);
    this.renderer.clear();
  }

  /** Draws a scene into one part of the canvas and leaves the rest untouched. */
  draw(camera: PerspectiveCamera, { x, y, width, height }: Viewport, scene: Scene = this.scene): void {
    if (width < 1 || height < 1) return;
    const bottom = this.height - y - height;
    this.renderer.setViewport(x, bottom, width, height);
    this.renderer.setScissor(x, bottom, width, height);
    this.renderer.render(scene, camera);
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }
}
