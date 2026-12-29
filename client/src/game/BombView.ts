import {
  AdditiveBlending,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type Texture,
} from 'three';
import type { GridPos, PlayerSlot } from '@bomberwaks/shared';
import { merge, solid } from './kit';
import type { FireKind } from './might';
import { Shape, type Effects } from './Particles';
import { FIRE, TEAM, WORLD, tileX, tileZ } from './palette';
import { addGrain } from './surfaces';

const FUSE = new CatmullRomCurve3([
  new Vector3(0, 0.42, 0),
  new Vector3(0.03, 0.53, 0.02),
  new Vector3(0.13, 0.6, 0.03),
  new Vector3(0.24, 0.55, 0.05),
]);

/** Cast iron. Heat shows first where it is thinnest, in the cracks. */
function iron(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.62 });
  addGrain(material, { relief: 'stone', scale: 0.9, bump: 0.55, contrast: 0.3, dirt: 0.5 }, true);
  const { onBeforeCompile } = material;
  material.onBeforeCompile = (shader, renderer) => {
    onBeforeCompile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      /* glsl */ `#include <emissivemap_fragment>
      {
        vec3 most = abs(vSide);
        vec2 spot = most.x > most.y && most.x > most.z ? vSpot.zy : most.y > most.z ? vSpot.xz : vSpot.xy;
        vec4 a = texture2D(uRelief, spot * uGrain.x);
        totalEmissiveRadiance *= 0.25 + 3.5 * (1.0 - a.a) + 1.2 * smoothstep(0.5, 0.25, a.b);
      }`,
    );
  };
  material.customProgramCacheKey = () => 'iron';
  return material;
}

/** Two strands wound around each other. */
function rope(): BufferGeometry[] {
  return [0, Math.PI].map((start) => {
    const strand = new CatmullRomCurve3(
      Array.from({ length: 26 }, (_, i) => {
        const at = FUSE.getPoint(i / 25);
        const turn = start + i * 1.15;
        return at.add(new Vector3(Math.cos(turn) * 0.013, Math.sin(turn) * 0.006, Math.sin(turn) * 0.013));
      }),
    );
    return solid(new TubeGeometry(strand, 40, 0.0165, 6), start ? 0xb99a6a : 0xd8bf8e);
  });
}

/** Shapes and materials shared by all bombs. */
export class BombFactory {
  readonly glow: Texture;
  readonly shell: Record<FireKind, BufferGeometry>;
  readonly band: Record<'ball' | 'mine', BufferGeometry>;
  readonly cord: BufferGeometry;
  readonly cordMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });

  constructor(glow: Texture) {
    this.glow = glow;
    const { brass } = WORLD;
    const neck = [
      solid(new CylinderGeometry(0.105, 0.135, 0.075, 24), 0x34343c, { at: [0, 0.335, 0] }),
      solid(new TorusGeometry(0.1, 0.022, 8, 24), brass, { at: [0, 0.374, 0], rotate: [Math.PI / 2, 0, 0] }),
      solid(new CylinderGeometry(0.036, 0.05, 0.07, 14), brass, { at: [0, 0.395, 0] }),
    ];
    // A heavy ball from a mould: there is a seam where its two halves meet.
    const ball = (kind: FireKind): BufferGeometry =>
      merge([solid(new SphereGeometry(0.34, 40, 28), FIRE[kind].shell), solid(new TorusGeometry(0.339, 0.009, 6, 48), FIRE[kind].shell, { rotate: [0, 0.6, 0] }), ...neck.map((part) => part.clone())]);
    // The Starburst: a mine with horns instead of a smooth ball, so nobody mistakes it.
    const horns: BufferGeometry[] = [];
    for (let i = 0; i < 14; i++) {
      const y = 1 - ((i + 0.5) / 14) * 2;
      const angle = i * 2.39996;
      const out = new Vector3(Math.cos(angle) * Math.sqrt(1 - y * y), y, Math.sin(angle) * Math.sqrt(1 - y * y));
      if (y > 0.8) continue;
      const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), out);
      for (const [shape, color, far] of [[new CylinderGeometry(0.05, 0.066, 0.05, 12), 0x4a3a5e, 0.3], [new ConeGeometry(0.04, 0.12, 12), 0xc9a4ff, 0.38]] as const) {
        horns.push(solid(shape.applyQuaternion(turn).translate(out.x * far, out.y * far, out.z * far), color));
      }
    }
    this.shell = { plain: ball('plain'), green: ball('green'), blue: ball('blue'), special: merge([solid(new SphereGeometry(0.29, 36, 24), FIRE.special.shell), ...horns, ...neck.map((part) => part.clone())]) };
    // A painted band says whose it is. It glows with each beat of the countdown.
    const band = (radius: number): BufferGeometry => merge([solid(new CylinderGeometry(radius, radius, 0.075, 48, 1, true), 0xffffff)]);
    this.band = { ball: band(0.3445), mine: band(0.297) };
    this.cord = merge(rope());
  }

  shellMaterial = iron;
}

const RING_SEGMENTS = 48;
/** Stronger bombs are a little larger. */
const SIZE: Readonly<Record<FireKind, number>> = { plain: 1, green: 1.07, blue: 1.14, special: 1 };
/** How long a thrown bomb is in the air. */
const FLIGHT_SECONDS = 0.45;

/** One bomb, ticking. */
export class BombView {
  readonly group = new Group();
  private readonly body = new Group();
  private readonly paint: MeshBasicMaterial;
  private readonly skin: MeshStandardMaterial;
  private readonly spark: Sprite;
  private readonly ring: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly halo: Sprite;
  private readonly tip = new Vector3();
  private readonly team = new Color();
  private readonly hot = new Color(0xffffff);
  /** Where it was thrown from, seen from where it lands. */
  private flight: Vector3 | null = null;
  private age = 0;
  private beat = 0;
  private sparkle = 0;

  constructor(
    factory: BombFactory,
    readonly owner: PlayerSlot,
    readonly col: number,
    readonly row: number,
    readonly kind: FireKind,
    /** Match-clock time of the explosion. */
    public detonatesAt: number,
    private readonly fuseMs: number,
  ) {
    const special = kind === 'special';
    this.team.setHex(special ? 0xf2b4ff : TEAM[owner].bright);
    this.skin = factory.shellMaterial();
    this.skin.emissive.setHex(FIRE[kind].alarm);
    this.paint = new MeshBasicMaterial({ color: this.team });
    const shell = new Mesh(factory.shell[kind], this.skin);
    shell.castShadow = true;
    const cord = new Mesh(factory.cord, factory.cordMaterial);
    this.body.add(shell, new Mesh(factory.band[special ? 'mine' : 'ball'], this.paint), cord);
    this.body.position.y = 0.37;
    this.body.rotation.y = ((col * 7 + row * 3) % 8) * 0.4;

    const glow = (color: number, opacity: number) =>
      new Sprite(new SpriteMaterial({ map: factory.glow, color, blending: AdditiveBlending, transparent: true, opacity, depthWrite: false }));
    this.spark = glow(kind === 'green' || kind === 'blue' ? FIRE[kind].flames[1] : 0xffd27a, 1);
    this.halo = glow(special ? 0xb04dff : TEAM[owner].main, 0.35);
    this.halo.position.y = 0.36;
    this.halo.scale.setScalar(1.7);

    // Shows whose bomb it is and how much time is left, also from straight above.
    this.ring = new Mesh(
      new RingGeometry(0.385, 0.475, RING_SEGMENTS, 1, Math.PI / 2, Math.PI * 2).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: TEAM[owner].main, transparent: true, depthWrite: false }),
    );
    this.ring.position.y = 0.024;
    this.ring.renderOrder = 2;
    this.group.add(this.body, this.spark, this.halo, this.ring);
    this.group.position.set(tileX(col), 0, tileZ(row));
  }

  /** It comes flying from another tile. Call right after creating it. */
  flyFrom({ col, row }: GridPos): void {
    this.flight = new Vector3(col - this.col, 1.1, row - this.row);
  }

  /** Tells what there is to hear: a beat of the countdown, or the landing after a throw. */
  update(dt: number, clock: number, effects: Effects): 'beat' | 'landing' | null {
    this.age += dt;
    const left = Math.max(0, this.detonatesAt - clock);
    const burned = 1 - Math.min(1, left / this.fuseMs);

    // The beat speeds up as the fuse runs down: from once a second to eight times.
    const beats = burned * 3 + Math.pow(burned, 3) * 6.5;
    const pulse = 0.5 - 0.5 * Math.cos(beats * Math.PI * 2);
    const drop = Math.min(1, this.age / 0.22);
    const settle = 1 + Math.sin(drop * Math.PI) * 0.22;
    const swell = SIZE[this.kind] * (1 + pulse * (0.05 + burned * 0.12));
    this.body.scale.set((swell * drop * 0.4 + swell * 0.6) * settle, swell / settle, (swell * drop * 0.4 + swell * 0.6) * settle);
    this.body.position.set(0, 0.37 * swell + (1 - drop) * 0.25, 0);
    this.body.rotation.x = 0;
    let landed = false;
    if (this.flight) {
      const t = Math.min(1, this.age / FLIGHT_SECONDS);
      const { x, y, z } = this.flight;
      const height = 1 + Math.hypot(x, z) * 0.3;
      this.body.scale.setScalar(swell);
      this.body.position.set(x * (1 - t), 0.37 + y * (1 - t) + 4 * height * t * (1 - t), z * (1 - t));
      this.body.rotation.x = (1 - t) * Math.PI * -4;
      if (t === 1) {
        landed = true;
        this.flight = null;
        // It bounces the way a bomb does that was just placed.
        this.age = 0.05;
      }
    }
    this.halo.position.copy(this.body.position);

    const alarm = Math.pow(pulse, 3) * (0.15 + burned * 0.85);
    this.skin.emissiveIntensity = alarm * 0.75 + burned * burned * 0.5;
    this.paint.color.copy(this.team).lerp(this.hot, alarm).multiplyScalar(0.55 + pulse * 0.7);
    this.halo.material.opacity = 0.22 + pulse * 0.4;
    this.ring.geometry.setDrawRange(0, Math.ceil((1 - burned) * RING_SEGMENTS) * 6);
    this.ring.material.color.setHex(TEAM[this.owner].main).lerp(this.hot, alarm * 0.6);

    // The flame eats its way along the cord.
    FUSE.getPoint(1 - burned * 0.96, this.tip);
    this.tip.multiply(this.body.scale).applyEuler(this.body.rotation);
    this.spark.position.copy(this.tip).add(this.body.position);
    this.spark.scale.setScalar(0.34 + Math.random() * 0.24);

    const beat = Math.floor(beats + 0.5);
    const ticked = beat > this.beat;
    this.beat = beat;

    this.sparkle += dt * effects.light.density;
    if (this.sparkle > 0.035) {
      this.sparkle = 0;
      const at = this.spark.position.clone().add(this.group.position);
      effects.light.emit({
        at,
        velocity: { x: (Math.random() - 0.5) * 2.2, y: 0.8 + Math.random() * 1.8, z: (Math.random() - 0.5) * 2.2 },
        gravity: 6,
        life: 0.22 + Math.random() * 0.22,
        size: [0.07, 0.02],
        color: FIRE[this.kind].ember,
        shape: Shape.Spark,
      });
      if (Math.random() < 0.35) {
        effects.smoke.emit({
          at,
          velocity: { x: (Math.random() - 0.5) * 0.3, y: 0.7, z: (Math.random() - 0.5) * 0.3 },
          life: 0.7,
          size: [0.08, 0.34],
          color: [0xd8cbd6, 0xa59bb8],
          opacity: 0.4,
          shape: Shape.Puff,
        });
      }
    }
    return landed ? 'landing' : ticked ? 'beat' : null;
  }

  dispose(): void {
    this.skin.dispose();
    this.paint.dispose();
    this.spark.material.dispose();
    this.halo.material.dispose();
    this.ring.geometry.dispose();
    this.ring.material.dispose();
  }
}
