import {
  BackSide,
  BufferGeometry,
  CircleGeometry,
  Color,
  CustomBlending,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  OneFactor,
  OneMinusSrcColorFactor,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
  Vector2,
  type Texture,
} from 'three';
import { block, chamferBox, merge, paint, place, solid } from './kit';
import { MODES, type GridSize, type PlayerSlot } from '@bomberwaks/shared';
import { LAYER, TEAM, WORLD } from './palette';
import type { Look } from './places';
import { surface, type Grain } from './surfaces';
import { floaters, furniture, tree, type Floaters } from './scenery';

function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/** How much larger an arena is than that of a duel, to each side. Everything around it moves outwards by that much. */
interface Growth {
  x: number;
  z: number;
}

const { duel } = MODES;
/** Moves a place next to the smallest arena to where it belongs next to a larger one. */
const outwards = (x: number, z: number, grow: Growth): [x: number, z: number] => [
  x + Math.max(-1, Math.min(1, x / (duel.cols / 2))) * grow.x,
  z + Math.max(-1, Math.min(1, z / (duel.rows / 2))) * grow.z,
];

/** Grass, sand or snow from close up. */
const COVER: Readonly<Record<Look['cover'], Grain>> = {
  grass: { relief: 'grass', scale: 0.7, bump: 1.5, contrast: 1, dirt: 0.5 },
  sand: { relief: 'sand', scale: 0.3, bump: 0.9, contrast: 0.3, dirt: 0.12 },
  snow: { relief: 'snow', scale: 0.4, bump: 1, contrast: 0.12, dirt: 0.12 },
};

/** How high the water stands around an island in the sea. The ground is at -0.3. */
const SEA_LEVEL = -1.2;

/** The island the arena stands on, and the sky around it. */
export class Backdrop {
  readonly group = new Group();
  private readonly flags: { mesh: Mesh; base: Float32Array; phase: number }[] = [];
  private readonly time = { value: 0 };
  private readonly floaters: Floaters;
  private readonly floating: InstancedMesh;
  private readonly floatingPaths: { x: number; y: number; z: number; speed: number; phase: number; size: number }[] = [];
  private readonly clouds: InstancedMesh;
  private readonly cloudPaths: { position: Vector3; scale: Vector3; turn: number; speed: number }[] = [];

  /** The island and what stands on it, for each size of arena that has been shown. */
  private readonly islands = new Map<string, Group>();

  constructor(
    private readonly glow: Texture,
    private readonly look: Look,
  ) {
    this.group.add(this.sky());
    this.setArena(duel);
    this.clouds = this.makeClouds();
    this.floaters = floaters(look);
    this.floating = this.makeFloaters();
    this.addDistantIslands();
    this.update(0);
  }

  /** A larger arena needs a larger island. */
  setArena({ cols, rows }: GridSize): void {
    const size = `${cols}x${rows}`;
    if (!this.islands.has(size)) {
      const grow: Growth = { x: (cols - duel.cols) / 2, z: (rows - duel.rows) / 2 };
      const island = new Group();
      island.add(this.island(grow), this.garden(grow));
      this.addLanternLines(island, grow);
      this.addFlags(island, grow);
      if (this.look.sea) island.add(...this.sea(this.look.sea, grow));
      this.islands.set(size, island);
      this.group.add(island);
    }
    for (const [key, island] of this.islands) island.visible = key === size;
  }

  update(time: number): void {
    this.time.value = time;
    for (const { mesh, base, phase } of this.flags) {
      if (!mesh.parent!.visible) continue;
      const position = mesh.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++) {
        const x = base[i * 3]!;
        const swing = Math.min(1, x * 1.4);
        position.setZ(i, Math.sin(time * 4.2 + phase - x * 5) * 0.11 * swing);
        position.setY(i, base[i * 3 + 1]! + Math.sin(time * 3 + phase - x * 4) * 0.03 * swing);
      }
      position.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    }

    const matrix = new Matrix4();
    const position = new Vector3();
    const rotation = new Quaternion();
    const scale = new Vector3();
    const up = new Vector3(0, 1, 0);
    const { bottom, range } = this.floaters;
    this.floatingPaths.forEach((path, i) => {
      const height = bottom + ((((path.y + time * path.speed) % range) + range) % range);
      const fade = Math.min(1, (height - bottom) / 6, (bottom + range - height) / 8);
      position.set(path.x + Math.sin(time * 0.3 + path.phase) * 1.2, height, path.z);
      rotation.setFromAxisAngle(up, path.phase + time * 0.2);
      this.floating.setMatrixAt(i, matrix.compose(position, rotation, scale.setScalar(path.size * Math.max(0, fade))));
    });
    this.floating.instanceMatrix.needsUpdate = true;

    this.cloudPaths.forEach((path, i) => {
      position.copy(path.position);
      position.x = ((path.position.x + time * path.speed + 90) % 180) - 90;
      position.y += Math.sin(time * 0.4 + i) * 0.15;
      rotation.setFromAxisAngle(up, path.turn);
      this.clouds.setMatrixAt(i, matrix.compose(position, rotation, path.scale));
    });
    this.clouds.instanceMatrix.needsUpdate = true;
  }

  private sky(): Mesh {
    const { sky, stars, aurora } = this.look;
    const material = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        zenith: { value: new Color(sky.zenith) },
        high: { value: new Color(sky.high) },
        low: { value: new Color(sky.low) },
        horizon: { value: new Color(sky.horizon) },
        below: { value: new Color(sky.below) },
        sun: { value: new Vector3(-0.55, 0.1, -0.83).normalize() },
        sunlight: { value: new Color(sky.sunlight) },
        stars: { value: stars },
        aurora: { value: aurora },
        time: this.time,
      },
      vertexShader: /* glsl */ `
        varying vec3 vDirection;
        void main() {
          vDirection = normalize(position);
          vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = clip.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 zenith, high, low, horizon, below, sun, sunlight;
        uniform float stars, aurora, time;
        varying vec3 vDirection;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }
        void main() {
          vec3 d = normalize(vDirection);
          float h = d.y;
          vec3 color = mix(horizon, low, smoothstep(0.0, 0.16, h));
          color = mix(color, high, smoothstep(0.1, 0.42, h));
          color = mix(color, zenith, smoothstep(0.35, 0.95, h));
          color = mix(color, below, smoothstep(0.02, -0.25, h));
          color = mix(color, high, smoothstep(-0.2, -0.95, h) * 0.75);
          float glow = max(dot(d, sun), 0.0);
          color = mix(color, sunlight, pow(glow, 6.0) * 0.3 + pow(glow, 60.0) * 0.6);
          vec3 cell = floor(d * 130.0);
          float star = step(0.9965, hash(cell)) * smoothstep(0.25, 0.6, h);
          color += stars * star * (0.35 + 0.65 * hash(cell + 7.0)) * smoothstep(0.75, 0.1, length(fract(d * 130.0) - 0.5) * 1.6);
          // Curtains of light that sway slowly.
          float around = atan(d.x, d.z);
          float curtain = pow(0.5 + 0.5 * sin(around * 5.0 + sin(around * 3.0 + time * 0.07) * 1.8 + h * 3.0 + time * 0.05), 3.0);
          float rays = 0.75 + 0.25 * sin(around * 90.0 + sin(around * 17.0) * 4.0);
          float reach = smoothstep(0.06, 0.2, h) * smoothstep(0.62, 0.22, h);
          color += aurora * curtain * rays * reach * mix(vec3(0.1, 0.75, 0.42), vec3(0.38, 0.2, 0.75), smoothstep(0.18, 0.5, h));
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const dome = new Mesh(new SphereGeometry(1, 32, 20), material);
    dome.frustumCulled = false;
    dome.renderOrder = LAYER.sky;
    return dome;
  }

  /** The water around an island, with a flat beach where it begins. */
  private sea({ shallow, deep, sand }: NonNullable<Look['sea']>, grow: Growth): Mesh[] {
    const shore = { x: (12.6 + grow.x * 1.15) * 1.1, z: (10.8 + grow.z * 1.15) * 1.1 };
    const beach = new Mesh(new CircleGeometry(1, 48).rotateX(-Math.PI / 2).scale(shore.x, 1, shore.z), surface({ color: sand, roughness: 0.95, grain: COVER.sand }));
    beach.position.y = SEA_LEVEL + 0.1;
    const material = new ShaderMaterial({
      fog: false,
      uniforms: {
        shallow: { value: new Color(shallow) },
        deep: { value: new Color(deep) },
        haze: { value: new Color(this.look.sky.horizon) },
        shore: { value: new Vector2(shore.x, shore.z) },
        time: this.time,
      },
      vertexShader: /* glsl */ `
        varying vec3 vPlace;
        void main() {
          vec4 place = modelMatrix * vec4(position, 1.0);
          vPlace = place.xyz;
          gl_Position = projectionMatrix * viewMatrix * place;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 shallow, deep, haze;
        uniform vec2 shore;
        uniform float time;
        varying vec3 vPlace;
        void main() {
          vec2 p = vPlace.xz;
          float around = atan(p.y, p.x);
          // 0 where the beach ends, in tiles.
          float away = (length(p / shore) - 1.0) * shore.y + sin(around * 7.0 + time * 0.4) * 0.12 + sin(around * 17.0 - time * 0.3) * 0.06;
          vec3 color = mix(shallow, deep, smoothstep(0.0, 14.0, away));
          float ripple = sin(p.x * 1.1 + time * 0.8 + sin(p.y * 0.8 + time * 0.5) * 1.7) * sin(p.y * 1.4 - time * 0.6 + sin(p.x * 0.7) * 1.3);
          float far = distance(cameraPosition, vPlace);
          color += smoothstep(0.8, 0.95, ripple) * 0.13 * smoothstep(70.0, 25.0, far);
          float wave = 0.55 + 0.3 * sin(time * 0.7);
          float foam = smoothstep(wave, wave - 0.12, away) + 0.45 * smoothstep(0.1, 0.0, abs(away - wave - 0.75));
          color = mix(color, vec3(1.0), clamp(foam, 0.0, 1.0) * 0.8);
          color = mix(color, haze, smoothstep(45.0, 150.0, far));
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const water = new Mesh(new CircleGeometry(190, 64).rotateX(-Math.PI / 2), material);
    water.position.y = SEA_LEVEL;
    beach.renderOrder = water.renderOrder = LAYER.distant;
    return [beach, water];
  }

  /** Whatever grows on top, layered rock underneath, tapering to a point. */
  private rockGeometry(radiusX: number, radiusZ: number, depth: number, seed: number): BufferGeometry {
    const { top, edge, soil, rock, layer: band, layerLow, deep } = this.look.ground;
    const random = randomFrom(seed);
    const sides = 30;
    const wobble = Array.from({ length: sides }, () => 0.9 + random() * 0.2);
    const layers: [height: number, width: number, color: number][] = [
      [0, 0.0, top],
      [0, 0.94, top],
      [-0.12, 1, top],
      [-0.55, 1.01, edge],
      [-0.6, 0.93, soil],
      [-0.16 * depth, 0.88, rock],
      [-0.2 * depth, 0.78, band],
      [-0.42 * depth, 0.6, rock],
      [-0.47 * depth, 0.49, layerLow],
      [-0.72 * depth, 0.28, deep],
      [-depth, 0.02, deep],
    ];
    const ring = layers.map(([y, width, color], layer) =>
      wobble.map((w, i) => {
        const angle = (i / sides) * Math.PI * 2;
        const rough = layer > 3 ? 0.86 + random() * 0.28 : 1;
        const drop = layer > 3 ? (random() - 0.5) * depth * 0.05 : 0;
        return {
          p: [Math.cos(angle) * radiusX * width * w * rough, y + drop, Math.sin(angle) * radiusZ * width * w * rough],
          color: new Color(color).multiplyScalar(layer > 3 ? 0.88 + random() * 0.2 : 0.96 + random() * 0.08),
        };
      }),
    );
    const positions: number[] = [];
    const colors: number[] = [];
    const push = (...points: { p: number[]; color: Color }[]) => {
      // One colour per facet keeps the rock crisp.
      const tone = points[0]!.color;
      for (const { p } of points) {
        positions.push(...p);
        colors.push(tone.r, tone.g, tone.b);
      }
    };
    for (let layer = 0; layer < ring.length - 1; layer++) {
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const [a, b] = [ring[layer]![i]!, ring[layer]![j]!];
        const [c, d] = [ring[layer + 1]![i]!, ring[layer + 1]![j]!];
        push(c, a, b);
        push(d, c, b);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    return geometry;
  }

  private island(grow: Growth): Mesh {
    const mesh = new Mesh(
      this.rockGeometry(12.6 + grow.x * 1.15, 10.8 + grow.z * 1.15, 15, 11),
      surface({ vertexColors: true, flatShading: true, roughness: 0.95, grain: COVER[this.look.cover] }),
    );
    mesh.position.y = -0.3;
    mesh.receiveShadow = true;
    mesh.renderOrder = LAYER.island;
    return mesh;
  }

  /** Everything that grows or stands around the arena, merged into one mesh. */
  private garden(grow: Growth): Mesh {
    const { look } = this;
    const { bushes } = look;
    const parts: BufferGeometry[] = [];
    const treeAt = (x: number, z: number, size: number, second = false) => tree(look, ...outwards(x, z, grow), size, second);
    const { wood, woodDark } = WORLD;
    parts.push(
      ...treeAt(-9.6, -5.6, 1.25),
      ...treeAt(-7.4, -7.9, 0.95, true),
      ...treeAt(9.5, -6.1, 1.1, true),
      ...treeAt(6.4, -8.2, 1.2),
      ...treeAt(-10.4, 2.4, 0.95, true),
      ...treeAt(10.5, 1.6, 1.15),
      ...treeAt(-8.8, 7.3, 0.8),
      ...treeAt(9.1, 7, 0.75, true),
    );

    const random = randomFrom(5);
    const rim = (angle: number, inset: number): [number, number] => [
      Math.cos(angle) * (11.2 - inset),
      Math.sin(angle) * (9.5 - inset),
    ];
    const occupied: [number, number, number][] = [
      [-4.2, -7.6, 1.5], [0.6, -8, 1.5], [8.9, -2.4, 1.5], [-9, -1.6, 1.5],
      [8.8, 4.4, 1.2], [-8.5, -3.7, 0.9], [-8.4, 4.6, 0.9],
      [-9.6, -5.6, 0.8], [-7.4, -7.9, 0.8], [9.5, -6.1, 0.8], [6.4, -8.2, 0.8],
    ];
    for (let i = 0; i < 64; i++) {
      const [nearX, nearZ] = rim(random() * Math.PI * 2, random() * 1.6);
      if (Math.abs(nearX) < 7.9 && Math.abs(nearZ) < 6.9) continue;
      if (occupied.some(([ox, oz, r]) => Math.hypot(nearX - ox, nearZ - oz) < r)) continue;
      const [x, z] = outwards(nearX, nearZ, grow);
      const size = 0.25 + random() * 0.4;
      const turn = random() * 3;
      const kind = random();
      if (kind < 0.45) {
        const tone = random() > 0.5 ? bushes.dark : bushes.other;
        parts.push(
          block({ size: [size * 1.5, size, size * 1.4], color: tone, bevel: size * 0.25, shade: 0.35, at: [x, size * 0.4 - 0.3, z], rotate: [0, turn, 0] }),
          block({ size: [size, size * 0.8, size], color: bushes.tip, bevel: size * 0.2, shade: 0.3, at: [x + size * 0.4, size * 0.75 - 0.3, z], rotate: [0, turn, 0] }),
        );
      } else if (kind < 0.72) {
        parts.push(block({ size: [size * 1.3, size, size], color: look.stones, bevel: size * 0.2, shade: 0.4, at: [x, size * 0.3 - 0.3, z], rotate: [0.15, turn, 0.1] }));
      } else {
        for (let k = 0; k < 4; k++) {
          const [fx, fz] = [x + (random() - 0.5) * 0.7, z + (random() - 0.5) * 0.7];
          parts.push(block({ size: [0.1, 0.1, 0.1], color: look.specks[random() > 0.5 ? 0 : 1], bevel: 0.03, at: [fx, -0.12, fz] }));
        }
      }
    }

    // Firework mortars, ready for the end of the match.
    const papers = [TEAM[0].main, WORLD.cream, TEAM[1].main, 0xffc23d, 0x25a597];
    const rack = (nearX: number, nearZ: number, turn: number, first: number) => {
      const [x, z] = outwards(nearX, nearZ, grow);
      const group: BufferGeometry[] = [];
      for (let i = 0; i < 4; i++) {
        const at: [number, number, number] = [(i - 1.5) * 0.36, 0.42, 0];
        const height = 0.8 + ((i * 7 + first) % 3) * 0.12;
        group.push(
          solid(new CylinderGeometry(0.15, 0.15, height, 10), papers[(first + i) % papers.length]!, { at, shade: 0.3 }),
          solid(new CylinderGeometry(0.165, 0.165, 0.09, 10), WORLD.cream, { at: [at[0], 0.42 + height / 2 - 0.12, 0] }),
          solid(new CylinderGeometry(0.11, 0.11, 0.02, 10), 0x2a2036, { at: [at[0], 0.43 + height / 2, 0] }),
        );
      }
      group.push(
        block({ size: [1.6, 0.12, 0.44], color: wood, at: [0, 0.12, 0], shade: 0.2 }),
        block({ size: [1.6, 0.1, 0.06], color: woodDark, at: [0, 0.52, 0.2] }),
        block({ size: [1.6, 0.1, 0.06], color: woodDark, at: [0, 0.52, -0.2] }),
      );
      parts.push(...group.map((part) => place(part, { at: [x, -0.3, z], rotate: [0, turn, 0] })));
    };
    rack(-4.2, -7.6, 0.08, 0);
    rack(0.6, -8, -0.05, 2);
    rack(8.9, -2.4, -1.45, 3);
    rack(-9, -1.6, 1.5, 1);

    const places: [number, number, number][] = [[8.5, 4.2, -0.35], [9.2, 5.1, 0], [-8.5, -3.7, 0.25], [-8.4, 4.6, 0.35]];
    furniture(look).forEach((piece, i) => {
      const [nearX, nearZ, turn] = places[i]!;
      const [x, z] = outwards(nearX, nearZ, grow);
      parts.push(...piece.map((part) => place(part, { at: [x, -0.3, z], rotate: [0, turn, 0] })));
    });

    const mesh = new Mesh(merge(parts), surface({ vertexColors: true, roughness: 0.9, grain: { ...COVER.grass, scale: 0.9, contrast: 0.6, dirt: 0.35 } }));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.renderOrder = LAYER.ground;
    return mesh;
  }

  /** Posts and strings of paper lanterns along the back and sides, never in front of the action. */
  private addLanternLines(island: Group, grow: Growth): void {
    const near: [number, number, number][] = [
      [-7.35, -6.35, 3.1],
      [-2.6, -6.6, 3.3],
      [2.6, -6.6, 3.3],
      [7.35, -6.35, 3.1],
      [-7.6, 0, 2.7],
      [7.6, 0, 2.7],
    ];
    const posts = near.map(([x, z, height]) => [...outwards(x, z, grow), height] as const);
    const wood: BufferGeometry[] = [];
    for (const [x, z, height] of posts) {
      wood.push(
        block({ size: [0.17, height, 0.17], color: this.look.posts, at: [x, height / 2 - 0.3, z], shade: 0.3 }),
        block({ size: [0.3, 0.12, 0.3], color: WORLD.brass, at: [x, height - 0.28, z] }),
      );
    }
    const bulbs: Vector3[] = [];
    const strings: BufferGeometry[] = [];
    for (const [a, b] of [[4, 0], [0, 1], [1, 2], [2, 3], [3, 5]] as const) {
      const start = new Vector3(posts[a]![0], posts[a]![2] - 0.35, posts[a]![1]);
      const end = new Vector3(posts[b]![0], posts[b]![2] - 0.35, posts[b]![1]);
      let previous = start;
      for (let i = 1; i <= 12; i++) {
        const t = i / 12;
        const point = start.clone().lerp(end, t);
        point.y -= Math.sin(t * Math.PI) * 0.75;
        const middle = previous.clone().add(point).multiplyScalar(0.5);
        const span = point.clone().sub(previous);
        const cord = paint(new CylinderGeometry(0.016, 0.016, span.length(), 4), 0x3a2340);
        cord.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), span.clone().normalize()));
        strings.push(place(cord, { at: [middle.x, middle.y, middle.z] }));
        if (i % 2 === 0 && i < 12) bulbs.push(point);
        previous = point;
      }
    }
    const frame = new Mesh(merge([...wood, ...strings]), new MeshLambertMaterial({ vertexColors: true }));
    frame.castShadow = true;
    island.add(frame);

    const paper = new InstancedMesh(
      merge([
        paint(chamferBox(0.26, 0.3, 0.26, 0.09), 0xffffff),
        block({ size: [0.16, 0.05, 0.16], color: 0x6b2f3a, at: [0, 0.17, 0], bevel: 0.01 }),
        block({ size: [0.16, 0.05, 0.16], color: 0x6b2f3a, at: [0, -0.17, 0], bevel: 0.01 }),
      ]),
      new MeshBasicMaterial({ vertexColors: true }),
      bulbs.length,
    );
    // "Screen" blending: brightens like light, but never turns a bright sky yellow.
    const halo = new SpriteMaterial({
      map: this.glow,
      color: this.look.halo,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcColorFactor,
    });
    halo.onBeforeCompile = (shader) => {
      // Sprites leave this step out, but the blending above depends on it.
      shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', '#include <fog_fragment>\n#include <premultiplied_alpha_fragment>');
    };
    const tones = this.look.bulbs;
    bulbs.forEach((point, i) => {
      paper.setMatrixAt(i, new Matrix4().makeTranslation(point.x, point.y - 0.2, point.z));
      paper.setColorAt(i, new Color(tones[i % tones.length]!));
      const sprite = new Sprite(halo);
      sprite.position.set(point.x, point.y - 0.2, point.z);
      sprite.scale.setScalar(1.5);
      island.add(sprite);
    });
    island.add(paper);
  }

  private addFlags(island: Group, grow: Growth): void {
    const pole = merge([
      solid(new CylinderGeometry(0.05, 0.06, 3.4, 6), this.look.posts, { at: [0, 1.4, 0] }),
      solid(new IcosahedronGeometry(0.12, 1), WORLD.brass, { at: [0, 3.15, 0] }),
    ]);
    const poleMaterial = new MeshLambertMaterial({ vertexColors: true });
    const spots: [number, number, PlayerSlot][] = [
      [-8.3, 5.9, 0],
      [-8.6, 3.2, 0],
      [8.3, -4.9, 1],
      [8.6, -3.7, 1],
    ];
    // With four players, the other two corners have flags as well.
    if (grow.x > 0) spots.push([-8.3, -4.9, 2], [-8.6, -3.7, 2], [8.3, 5.9, 3], [8.6, 3.2, 3]);
    spots.forEach(([nearX, nearZ, slot], i) => {
      const [x, z] = outwards(nearX, nearZ, grow);
      const post = new Mesh(pole, poleMaterial);
      post.position.set(x, 0, z);
      post.castShadow = true;
      const cloth = new PlaneGeometry(1.25, 0.72, 10, 4).translate(0.66, 0, 0);
      const mesh = new Mesh(cloth, new MeshLambertMaterial({ color: TEAM[slot].main, side: DoubleSide }));
      mesh.position.set(x, 2.66, z);
      mesh.rotation.y = -0.35;
      mesh.castShadow = true;
      island.add(post, mesh);
      this.flags.push({ mesh, base: new Float32Array(cloth.getAttribute('position').array), phase: i * 1.7 });
    });
  }

  private makeClouds(): InstancedMesh {
    // Below an island in the sky. Above one in the sea, but far behind it: they drift
    // sideways, and must never come between the camera and the arena.
    const isAbove = this.look.sea !== null;
    const random = randomFrom(77);
    const count = isAbove ? 60 : 120;
    const material = new MeshLambertMaterial({ color: this.look.clouds.color, emissive: this.look.clouds.glow, emissiveIntensity: 0.55 });
    const mesh = new InstancedMesh(chamferBox(1, 1, 1, 0.28), material, count);
    let i = 0;
    while (i < count) {
      const angle = random() * Math.PI * 2;
      const distance = (isAbove ? 62 : 17) + Math.pow(random(), 0.7) * (isAbove ? 45 : 62);
      const x = isAbove ? (random() - 0.5) * 180 : Math.cos(angle) * distance;
      const z = isAbove ? -distance : Math.sin(angle) * distance;
      const y = isAbove ? 9 + random() * 16 : -10 - random() * 7 - distance * 0.03;
      const size = 3 + random() * 7;
      const speed = 0.12 + random() * 0.2;
      const lumps = Math.min(count - i, 2 + Math.floor(random() * 3));
      for (let k = 0; k < lumps; k++, i++) {
        const s = size * (k === 0 ? 1 : 0.45 + random() * 0.3);
        this.cloudPaths.push({
          position: new Vector3(x + (k ? (random() - 0.5) * size * 1.3 : 0), y + (k ? size * 0.16 : 0), z + (k ? (random() - 0.5) * size * 0.8 : 0)),
          scale: new Vector3(s * 1.5, s * 0.42, s),
          turn: random() * 0.6,
          speed,
        });
      }
    }
    mesh.frustumCulled = false;
    mesh.renderOrder = LAYER.distant;
    this.group.add(mesh);
    return mesh;
  }

  private makeFloaters(): InstancedMesh {
    const { parts, tones, count, from, to, range, speed, size } = this.floaters;
    const random = randomFrom(19);
    const within = ([min, max]: readonly [number, number]): number => min + random() * (max - min);
    const mesh = new InstancedMesh(merge(parts), new MeshBasicMaterial({ vertexColors: true }), count);
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const distance = within([from, to]);
      const x = Math.cos(angle) * distance;
      const z = Math.sin(angle) * distance;
      // The camera stands in front of the arena, so whatever would float there floats behind it.
      const isInFront = z > 0 && Math.abs(x) < 20;
      this.floatingPaths.push({
        x,
        y: random() * range,
        z: (isInFront ? -z : z) - 6,
        speed: within(speed),
        phase: random() * 6,
        size: within(size),
      });
      mesh.setColorAt(i, new Color(tones[i % tones.length]!));
    }
    mesh.frustumCulled = false;
    mesh.renderOrder = LAYER.distant;
    this.group.add(mesh);
    return mesh;
  }

  private addDistantIslands(): void {
    const material = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const leafy = new MeshLambertMaterial({ vertexColors: true });
    const spots: [number, number, number, number][] = [
      [-27, -3.5, -26, 4.2],
      [25, -1, -30, 3.4],
      [5, 1.5, -44, 4.6],
      [-44, -6, -8, 5],
      [42, -8, -6, 4.4],
      [-24, -9, 20, 3.4],
      [27, -10, 18, 3],
    ];
    spots.forEach(([x, y, z, size], i) => {
      const group = new Group();
      const rock = new Mesh(this.rockGeometry(size, size * 0.8, size * 1.6, 31 + i), material);
      const trees = [
        ...tree(this.look, -size * 0.3, 0, 0.9 + (i % 3) * 0.2, false),
        ...tree(this.look, size * 0.35, -size * 0.2, 0.8, true),
      ];
      const plants = new Mesh(merge(trees), leafy);
      rock.renderOrder = plants.renderOrder = LAYER.distant;
      group.add(rock, plants);
      group.position.set(x, this.look.sea ? SEA_LEVEL + 0.75 : y, z);
      this.group.add(group);
    });
  }
}
