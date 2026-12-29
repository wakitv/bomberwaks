import {
  AdditiveBlending,
  Color,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  ShaderMaterial,
  type ColorRepresentation,
  type Vector3Like,
} from 'three';
import { cloudTexture } from '../assets/relief';

/** How a particle is drawn. */
export const Shape = { Glow: 0, Puff: 1, Spark: 2, Star: 3, Ring: 4, Note: 5 } as const;
export type Shape = (typeof Shape)[keyof typeof Shape];

export interface ParticleOptions {
  at: Vector3Like;
  velocity?: Vector3Like;
  gravity?: number;
  drag?: number;
  life: number;
  delay?: number;
  size: [start: number, end: number];
  color: [start: ColorRepresentation, end: ColorRepresentation];
  opacity?: number;
  shape?: Shape;
  spin?: number;
}

const FLOATS = 24;

const vertexShader = /* glsl */ `
  uniform float uTime;
  attribute vec4 aStart;     // position, birth time
  attribute vec4 aVelocity;  // velocity, life
  attribute vec4 aMotion;    // gravity, drag, start size, end size
  attribute vec4 aColorA;    // colour, opacity
  attribute vec4 aColorB;    // colour, shape
  attribute vec2 aTurn;      // angle, spin
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vAge;
  varying float vShape;
  varying float vSeed;
  varying vec2 vLight;

  void main() {
    float age = uTime - aStart.w;
    float t = age / aVelocity.w;
    if (t < 0.0 || t >= 1.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float drag = max(aMotion.y, 0.0001);
    float glide = (1.0 - exp(-drag * age)) / drag;
    vec3 center = aStart.xyz + aVelocity.xyz * glide;
    center.y -= 0.5 * aMotion.x * age * age;
    if (aMotion.x > 0.0) center.y = max(center.y, 0.04);

    float size = mix(aMotion.z, aMotion.w, 1.0 - pow(1.0 - t, 2.0));
    vec4 view = viewMatrix * vec4(center, 1.0);
    float angle = aTurn.x + aTurn.y * age;
    vec2 corner = position.xy;
    if (aColorB.w > 1.5 && aColorB.w < 2.5) {
      // Sparks stretch along the direction they fly in.
      vec3 speed = aVelocity.xyz * exp(-drag * age) - vec3(0.0, aMotion.x * age, 0.0);
      vec2 flow = (viewMatrix * vec4(speed, 0.0)).xy;
      angle = atan(flow.y, flow.x);
      corner.x *= 1.0 + min(length(speed) * 0.32, 5.0);
    } else if (aColorB.w > 4.5) {
      // Notes stay upright, and sway to the beat.
      angle = sin(age * 7.0 + aTurn.x) * 0.35;
    }
    float c = cos(angle), s = sin(angle);
    view.xy += mat2(c, s, -s, c) * corner * size;
    // The way up, as seen from the turned picture.
    vLight = vec2(s, c);
    gl_Position = projectionMatrix * view;

    vUv = uv * 2.0 - 1.0;
    vColor = vec4(mix(aColorA.rgb, aColorB.rgb, smoothstep(0.0, 0.75, t)), aColorA.a);
    vAge = t;
    vShape = aColorB.w;
    vSeed = fract(aTurn.x * 7.31);
  }`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uClouds;
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vAge;
  varying float vShape;
  varying float vSeed;
  varying vec2 vLight;

  void main() {
    float d = length(vUv);
    float fade = 1.0 - smoothstep(0.55, 1.0, vAge);
    vec3 color = vColor.rgb;
    float alpha;
    if (vShape < 0.5) {
      alpha = pow(max(0.0, 1.0 - d), 2.2) * fade;
    } else if (vShape < 1.5) {
      // Smoke: soft and uneven, thinner and thinner. It is lit from above, so whatever has more smoke over it is darker.
      vec2 p = vUv * 0.36 + vSeed * vec2(7.0, 3.0) - vec2(0.0, vAge * 0.08);
      float lumps = texture2D(uClouds, p).r;
      float above = texture2D(uClouds, p + vLight * 0.055).r;
      float body = 1.0 - d * d - (1.0 - lumps) * (0.62 + vAge * 0.5);
      alpha = smoothstep(0.0, 0.55, body) * smoothstep(0.0, 0.06, vAge) * (1.0 - smoothstep(0.45, 1.0, vAge));
      color *= 0.86 + 0.24 * dot(vUv, vLight) + (lumps - above) * 1.5;
    } else if (vShape < 2.5) {
      alpha = pow(max(0.0, 1.0 - abs(vUv.y)), 1.5) * smoothstep(1.0, 0.2, abs(vUv.x)) * fade;
    } else if (vShape < 3.5) {
      vec2 p = abs(vUv);
      float ray = max(0.0, 1.0 - (p.x * p.y * 26.0 + d * 0.95));
      alpha = ray * (0.6 + 0.4 * sin(vAge * 40.0 + vSeed * 6.3)) * fade;
    } else if (vShape < 4.5) {
      alpha = smoothstep(0.62, 0.82, d) * smoothstep(1.0, 0.88, d) * (1.0 - vAge);
    } else {
      // A music note: a tilted head, a stem and a flag.
      vec2 head = mat2(0.92, -0.39, 0.39, 0.92) * (vUv - vec2(-0.26, -0.56));
      float note = length(head * vec2(1.0, 1.4)) - 0.36;
      note = min(note, max(abs(vUv.x - 0.06) - 0.075, abs(vUv.y - 0.12) - 0.72));
      note = min(note, max(abs(vUv.y - 0.7 + vUv.x * 0.7) - 0.15, abs(vUv.x - 0.32) - 0.33));
      alpha = smoothstep(0.05, -0.03, note) * fade;
    }
    alpha *= vColor.a;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }`;

/**
 * A pool of particles drawn in one call. Each particle is written once, when it
 * appears. Its whole flight is then worked out in the vertex shader.
 */
export class ParticleSystem {
  readonly mesh: Mesh;
  /** Scales how many particles effects ask for. Lowered on slower devices. */
  density = 1;
  private readonly material: ShaderMaterial;
  private readonly data: Float32Array;
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly geometry: InstancedBufferGeometry;
  private next = 0;
  private time = 0;
  /** When the last living particle will be gone. */
  private emptyAt = 0;
  private readonly colorA = new Color();
  private readonly colorB = new Color();

  constructor(private readonly capacity: number, additive: boolean) {
    this.data = new Float32Array(capacity * FLOATS);
    this.buffer = new InstancedInterleavedBuffer(this.data, FLOATS, 1);
    const geometry = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    geometry.setAttribute('uv', quad.getAttribute('uv'));
    const layout: [string, number, number][] = [
      ['aStart', 4, 0],
      ['aVelocity', 4, 4],
      ['aMotion', 4, 8],
      ['aColorA', 4, 12],
      ['aColorB', 4, 16],
      ['aTurn', 2, 20],
    ];
    for (const [name, size, offset] of layout) {
      geometry.setAttribute(name, new InterleavedBufferAttribute(this.buffer, size, offset));
    }
    geometry.instanceCount = 0;
    this.geometry = geometry;
    this.material = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uClouds: { value: cloudTexture() } },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: additive ? AdditiveBlending : NormalBlending,
    });
    this.mesh = new Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 12 : 10;
  }

  emit(options: ParticleOptions): void {
    const { at, velocity, life, size, color, delay = 0, shape = Shape.Glow } = options;
    const o = this.next * FLOATS;
    this.geometry.instanceCount = Math.max(this.geometry.instanceCount, this.next + 1);
    this.emptyAt = Math.max(this.emptyAt, this.time + delay + life);
    this.next = (this.next + 1) % this.capacity;
    this.colorA.set(color[0]);
    this.colorB.set(color[1]);
    this.data.set(
      [
        at.x, at.y, at.z, this.time + delay,
        velocity?.x ?? 0, velocity?.y ?? 0, velocity?.z ?? 0, life,
        options.gravity ?? 0, options.drag ?? 0, size[0], size[1],
        this.colorA.r, this.colorA.g, this.colorA.b, options.opacity ?? 1,
        this.colorB.r, this.colorB.g, this.colorB.b, shape,
        Math.random() * Math.PI * 2, options.spin ?? 0,
      ],
      o,
    );
    this.buffer.needsUpdate = true;
  }

  /** How many particles to use for an effect designed for `count`. */
  amount(count: number): number {
    return Math.max(1, Math.round(count * this.density));
  }

  update(dt: number): void {
    this.time += dt;
    this.material.uniforms.uTime!.value = this.time;
    if (this.geometry.instanceCount > 0 && this.time > this.emptyAt) this.clear();
  }

  clear(): void {
    this.geometry.instanceCount = this.next = 0;
  }
}

/** The two pools every effect draws from. */
export class Effects {
  /** Light: sparks, glows, flashes. */
  readonly light = new ParticleSystem(1600, true);
  /** Matter: smoke and dust. */
  readonly smoke = new ParticleSystem(700, false);

  setDensity(density: number): void {
    this.light.density = this.smoke.density = density;
  }

  update(dt: number): void {
    this.light.update(dt);
    this.smoke.update(dt);
  }

  clear(): void {
    this.light.clear();
    this.smoke.clear();
  }
}
