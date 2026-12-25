import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PCFShadowMap,
  PMREMGenerator,
  Scene,
  WebGLRenderer,
  type PerspectiveCamera,
} from 'three';
import { glowTexture } from '../assets/textures';
import { Backdrop } from './Backdrop';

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
  particles: number;
}

const QUALITY: Record<Quality, QualitySettings> = {
  low: { pixelRatio: 1, shadowSize: 0, particles: 0.4 },
  medium: { pixelRatio: 1.5, shadowSize: 1024, particles: 0.7 },
  high: { pixelRatio: 2, shadowSize: 2048, particles: 1 },
};

/** The renderer, the one shared scene, and its light. */
export class Stage {
  readonly scene = new Scene();
  readonly renderer: WebGLRenderer;
  readonly backdrop: Backdrop;
  readonly glow = glowTexture();
  readonly sun = new DirectionalLight(0xffe2bd, 3.1);
  quality: Quality = 'high';
  private width = 1;
  private height = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    // The shadow map is drawn once per frame, also when the lobby shows two views.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setScissorTest(true);
    // Transparent wherever nothing is drawn, so the page shows around the lobby's portraits.
    this.renderer.setClearColor(0x000000, 0);

    this.scene.fog = new Fog(new Color(0xeda08c), 34, 125);
    this.scene.add(new HemisphereLight(0xb9c8ff, 0xffbe98, 1.75));
    this.sun.position.set(-6.5, 13, 6.5);
    this.sun.castShadow = true;
    const { shadow } = this.sun;
    shadow.camera.left = shadow.camera.bottom = -11;
    shadow.camera.right = shadow.camera.top = 11;
    shadow.camera.near = 1;
    shadow.camera.far = 36;
    shadow.bias = -0.0006;
    shadow.normalBias = 0.03;
    shadow.radius = 2.5;
    const rim = new DirectionalLight(0xff9a66, 1.25);
    rim.position.set(-8, 5, -12);
    this.scene.add(this.sun, rim);

    this.backdrop = new Backdrop(this.glow);
    this.scene.add(this.backdrop.group);

    // Metal needs something to reflect: a blurred copy of the island and sky.
    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(this.scene, 0.05, 0.5, 200).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();

    this.setQuality('high');
  }

  get particleDensity(): number {
    return QUALITY[this.quality].particles;
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    const { shadowSize } = QUALITY[quality];
    const { shadow } = this.sun;
    this.sun.castShadow = shadowSize > 0;
    if (shadowSize > 0 && shadow.mapSize.x !== shadowSize) {
      shadow.mapSize.set(shadowSize, shadowSize);
      shadow.map?.dispose();
      shadow.map = null;
    }
    this.applySize(true);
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
    this.renderer.shadowMap.needsUpdate = true;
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
