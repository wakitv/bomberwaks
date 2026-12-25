import {
  AdditiveBlending,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Shape as Outline,
  Sprite,
  SpriteMaterial,
  type BufferGeometry,
  type Texture,
} from 'three';
import type { PowerUpKind, PowerUpState } from '@bomberwaks/shared';
import { haloTexture } from '../assets/textures';
import { merge, solid } from './kit';
import { Shape, type Effects } from './Particles';
import { POWER_UP_COLOR, WORLD, tileX, tileZ } from './palette';

type Point = [number, number];

function outline(points: Point[]): Outline {
  const shape = new Outline();
  points.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  return shape;
}

const circle = (x: number, y: number, radius: number, steps = 18): Outline =>
  outline(Array.from({ length: steps }, (_, i): Point => {
    const angle = (i / steps) * Math.PI * 2;
    return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
  }));

function star(points: number, outer: number, inner: number): Outline {
  return outline(Array.from({ length: points * 2 }, (_, i): Point => {
    const angle = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const radius = i % 2 === 0 ? outer : inner;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  }));
}

function flame(scale: number, drop: number): Outline {
  const shape = new Outline();
  const p = (x: number, y: number): Point => [x * scale, y * scale - drop];
  shape.moveTo(...p(0, -0.22));
  shape.bezierCurveTo(...p(0.16, -0.22), ...p(0.22, -0.08), ...p(0.17, 0.05));
  shape.bezierCurveTo(...p(0.15, 0.11), ...p(0.11, 0.1), ...p(0.1, 0.05));
  shape.bezierCurveTo(...p(0.1, 0.16), ...p(0.04, 0.22), ...p(-0.03, 0.27));
  shape.bezierCurveTo(...p(-0.01, 0.14), ...p(-0.09, 0.11), ...p(-0.15, 0.02));
  shape.bezierCurveTo(...p(-0.22, -0.09), ...p(-0.15, -0.22), ...p(0, -0.22));
  return shape;
}

function shieldOutline(scale: number): Outline {
  const shape = new Outline();
  shape.moveTo(0, 0.24 * scale);
  shape.bezierCurveTo(0.08 * scale, 0.18 * scale, 0.14 * scale, 0.16 * scale, 0.2 * scale, 0.16 * scale);
  shape.bezierCurveTo(0.21 * scale, -0.04 * scale, 0.12 * scale, -0.17 * scale, 0, -0.24 * scale);
  shape.bezierCurveTo(-0.12 * scale, -0.17 * scale, -0.21 * scale, -0.04 * scale, -0.2 * scale, 0.16 * scale);
  shape.bezierCurveTo(-0.14 * scale, 0.16 * scale, -0.08 * scale, 0.18 * scale, 0, 0.24 * scale);
  return shape;
}

const slab = (shape: Outline, color: number, z: number, depth = 0.05): BufferGeometry =>
  solid(new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1, curveSegments: 6 }), color, { at: [0, 0, z] });

const chevron = (x: number): Outline =>
  outline([[x - 0.1, 0.18], [x + 0.02, 0.18], [x + 0.15, 0], [x + 0.02, -0.18], [x - 0.1, -0.18], [x + 0.03, 0]]);

const ICONS: Record<PowerUpKind, () => BufferGeometry[]> = {
  bomb: () => [
    slab(circle(-0.02, -0.04, 0.17), 0x20264d, 0.05),
    slab(circle(-0.075, 0.015, 0.045, 10), 0xaec2ff, 0.1, 0.02),
    slab(outline([[0.05, 0.1], [0.12, 0.04], [0.17, 0.1], [0.1, 0.16]]), WORLD.brass, 0.05),
    slab(star(4, 0.085, 0.03), 0xffe27a, 0.06),
  ].map((geometry, i) => (i === 3 ? geometry.translate(0.185, 0.18, 0) : geometry)),
  fire: () => [slab(flame(1, 0.02), 0xff4d12, 0.05), slab(flame(0.58, 0.065), 0xffd23d, 0.09)],
  speed: () => [slab(chevron(-0.12), 0xffffff, 0.05), slab(chevron(0.06), 0xd6fff0, 0.05)],
  shield: () => [slab(shieldOutline(1), 0xffffff, 0.05), slab(shieldOutline(0.62), 0x2f6bff, 0.09)],
  special: () => [slab(star(8, 0.25, 0.115), 0xffe27a, 0.05), slab(star(8, 0.14, 0.07), 0xffffff, 0.09)],
};

export class PowerUpFactory {
  readonly halo = haloTexture();
  readonly tokens = new Map<PowerUpKind, BufferGeometry>();
  readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.1, emissive: 0xffffff, emissiveIntensity: 0.06 });

  constructor(readonly glow: Texture) {
    for (const kind of Object.keys(ICONS) as PowerUpKind[]) {
      const color = POWER_UP_COLOR[kind];
      this.tokens.set(
        kind,
        merge([
          solid(new CylinderGeometry(0.37, 0.37, 0.09, 24), WORLD.brass, { rotate: [Math.PI / 2, 0, 0] }),
          solid(new CylinderGeometry(0.315, 0.315, 0.11, 24), color, { rotate: [Math.PI / 2, 0, 0] }),
          ...ICONS[kind](),
        ]),
      );
    }
  }
}

/** A power-up token, floating and swaying above its tile. */
export class PowerUpView {
  readonly group = new Group();
  private readonly token: Mesh;
  private readonly halo: Sprite;
  private readonly pool: Mesh;
  private readonly materials: { dispose(): void }[];
  private age = 0;
  private sparkle = 0;

  constructor(factory: PowerUpFactory, readonly state: PowerUpState) {
    const color = POWER_UP_COLOR[state.kind];
    this.token = new Mesh(factory.tokens.get(state.kind), factory.material);
    this.token.castShadow = true;
    const additive = { blending: AdditiveBlending, transparent: true, depthWrite: false } as const;
    const halo = new SpriteMaterial({ map: factory.halo, color, opacity: 0.9, ...additive });
    const pool = new MeshBasicMaterial({ map: factory.glow, color, opacity: 0.85, side: DoubleSide, ...additive });
    this.materials = [halo, pool];
    this.halo = new Sprite(halo);
    this.pool = new Mesh(new PlaneGeometry(1.25, 1.25).rotateX(-Math.PI / 2), pool);
    this.pool.position.y = 0.02;
    this.group.add(this.token, this.halo, this.pool);
    this.group.position.set(tileX(state.col), 0, tileZ(state.row));
  }

  update(dt: number, effects: Effects): void {
    this.age += dt;
    const { age, token } = this;
    const pop = Math.min(1, age / 0.35);
    const scale = pop < 1 ? 1 + Math.sin(pop * Math.PI) * 0.45 - (1 - pop) : 1;
    const y = 0.52 + Math.sin(age * 2.6) * 0.07 + Math.sin(pop * Math.PI) * 0.35;
    token.scale.setScalar(Math.max(0.01, scale));
    token.position.y = y;
    // Always leaning towards the cameras, so the symbol stays readable.
    token.rotation.set(-0.62, Math.sin(age * 1.7) * 0.5, 0);
    this.halo.position.y = y;
    this.halo.scale.setScalar(1.35 + Math.sin(age * 3.4) * 0.14);
    this.pool.scale.setScalar(0.9 + Math.sin(age * 3.4) * 0.1);

    this.sparkle += dt * effects.light.density;
    if (this.sparkle > 0.22) {
      this.sparkle = 0;
      const angle = Math.random() * Math.PI * 2;
      effects.light.emit({
        at: { x: this.group.position.x + Math.cos(angle) * 0.34, y: 0.15 + Math.random() * 0.3, z: this.group.position.z + Math.sin(angle) * 0.34 },
        velocity: { x: 0, y: 0.7, z: 0 },
        life: 0.8,
        size: [0.15, 0.03],
        color: [0xffffff, POWER_UP_COLOR[this.state.kind]],
        shape: Shape.Star,
      });
    }
  }

  dispose(): void {
    for (const material of this.materials) material.dispose();
    this.pool.geometry.dispose();
  }
}
