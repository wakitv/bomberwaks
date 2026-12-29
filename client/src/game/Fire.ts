import {
  AdditiveBlending,
  Color,
  CustomBlending,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  type BufferGeometry,
} from 'three';
import { cloudTexture } from '../assets/relief';
import type { FireKind } from './might';
import { FIRE } from './palette';

const CAPACITY = 420;
const LONGEST_LIFE = 1;
const DECALS = 72;
/** The order of the palettes in the shader. */
const KINDS = Object.keys(FIRE) as FireKind[];

function instanced(source: BufferGeometry, attributes: [string, number][], count: number): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.index = source.index;
  geometry.setAttribute('position', source.getAttribute('position'));
  geometry.setAttribute('normal', source.getAttribute('normal'));
  geometry.setAttribute('uv', source.getAttribute('uv'));
  for (const [name, size] of attributes) {
    geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(count * size), size));
  }
  geometry.instanceCount = count;
  return geometry;
}

/** What is drawn already shows through as far as alpha allows, and light comes on top of it. */
const GLOWING = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const;

/**
 * Fire. Each puff is a cloud of burning gas that swells, rolls upwards, cools from
 * white to dark red, and ends as a wisp of soot. One draw call for all of them.
 */
export class Fire {
  readonly mesh: Mesh;
  readonly scorch: Mesh;
  private readonly material: ShaderMaterial;
  private readonly scorchMaterial: ShaderMaterial;
  private readonly start: InstancedBufferAttribute;
  private readonly shape: InstancedBufferAttribute;
  private readonly mark: InstancedBufferAttribute;
  private readonly heat: InstancedBufferAttribute;
  private next = 0;
  private nextMark = 0;
  private readonly balls: InstancedBufferGeometry;
  private readonly marks: InstancedBufferGeometry;
  private burnedOutAt = 0;
  private fadedAt = 0;
  private time = 0;

  constructor() {
    const ball = instanced(new PlaneGeometry(2, 2), [['aStart', 4], ['aShape', 4]], CAPACITY);
    this.balls = ball;
    this.start = ball.getAttribute('aStart') as InstancedBufferAttribute;
    this.shape = ball.getAttribute('aShape') as InstancedBufferAttribute;
    // Five colours for each kind, from hot to cold.
    const uFlames = { value: KINDS.flatMap((kind) => FIRE[kind].flames.map((color) => new Color(color))) };
    const uClouds = { value: cloudTexture() };
    this.material = new ShaderMaterial({
      ...GLOWING,
      uniforms: { uTime: { value: 0 }, uFlames, uClouds },
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute vec4 aStart;  // position, birth time
        attribute vec4 aShape;  // radius, life, seed, palette
        varying float vAge;
        varying float vSeed;
        varying float vPalette;
        varying float vHeight;
        varying vec2 vUv;
        void main() {
          float age = (uTime - aStart.w) / aShape.y;
          if (age < 0.0 || age >= 1.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          float swell = 1.0 - pow(1.0 - min(age * 5.0, 1.0), 3.0);
          float size = aShape.x * 1.5 * (0.35 + 0.65 * swell) * (1.0 + 0.22 * age);
          vec3 center = aStart.xyz;
          center.y += age * age * 0.7 * aShape.x;
          float turn = (aShape.z - 0.5) * (6.0 + age * 1.4);
          vec2 corner = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy * size;
          vec4 view = viewMatrix * vec4(center, 1.0);
          view.xy += corner;
          // Upwards on the screen is partly upwards in the world.
          vHeight = center.y + corner.x * viewMatrix[1][0] + corner.y * viewMatrix[1][1];
          // A little closer than its middle, so that the ground does not cut it in half.
          view.xyz *= 1.0 - min(0.3, aShape.x * 0.55 / length(view.xyz));
          gl_Position = projectionMatrix * view;
          vAge = age;
          vSeed = aShape.z;
          vPalette = aShape.w;
          vUv = position.xy;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uFlames[${KINDS.length * 5}];
        uniform sampler2D uClouds;
        varying float vAge;
        varying float vSeed;
        varying float vPalette;
        varying float vHeight;
        varying vec2 vUv;
        void main() {
          float d = length(vUv);
          if (d > 1.0) discard;
          vec2 shift = vec2(vSeed * 7.3, vSeed * 3.1);
          // It rolls: the pattern flows outwards and is bent by another one.
          vec2 p = vUv * (0.42 - vAge * 0.12);
          float bend = texture2D(uClouds, p * 0.7 + shift + vAge * 0.12).g;
          float n = texture2D(uClouds, p + shift.yx + (bend - 0.5) * 0.24 - vec2(0.0, vAge * 0.16)).r;
          float body = 1.0 - d * d * 0.95 - (1.0 - n) * 0.75;
          float density = smoothstep(0.02, 0.4, body - max(0.0, vAge - 0.3) * 0.85);
          float heat = n * 0.85 + (1.0 - d) * 0.75 + 0.12 - vAge * 1.35;
          int first = int(vPalette + 0.5) * 5;
          vec3 hot = uFlames[first], warm = uFlames[first + 1], mid = uFlames[first + 2], cool = uFlames[first + 3], ash = uFlames[first + 4];
          vec3 color = mix(ash * 0.7, cool, smoothstep(0.02, 0.22, heat));
          color = mix(color, mid, smoothstep(0.16, 0.42, heat));
          color = mix(color, warm, smoothstep(0.4, 0.78, heat));
          color = mix(color, hot, smoothstep(0.74, 1.15, heat));
          // Gas that glows lets more light through than soot.
          float glow = smoothstep(0.1, 0.6, heat);
          float alpha = density * mix(0.62 * (1.0 - smoothstep(0.7, 1.0, vAge)), 0.9, glow) * smoothstep(0.0, 0.22, vHeight);
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(color * (1.0 + glow * 0.25), 1.0);
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha * mix(1.0, 0.82, glow));
        }`,
    });
    this.mesh = new Mesh(ball, this.material);
    this.mesh.frustumCulled = false;
    // On top of the smoke, below sparks and glow.
    this.mesh.renderOrder = 11;

    const plane = instanced(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), [['aMark', 4], ['aHeat', 1]], DECALS);
    this.marks = plane;
    this.mark = plane.getAttribute('aMark') as InstancedBufferAttribute;
    this.heat = plane.getAttribute('aHeat') as InstancedBufferAttribute;
    this.scorchMaterial = new ShaderMaterial({
      ...GLOWING,
      uniforms: { uTime: { value: 0 }, uFlames, uClouds },
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute vec4 aMark;  // x, z, birth time, size
        attribute float aHeat; // palette
        varying vec2 vUv;
        varying float vAge;
        varying float vSeed;
        varying float vPalette;
        void main() {
          vAge = uTime - aMark.z;
          if (vAge < 0.0 || vAge >= 6.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vUv = uv * 2.0 - 1.0;
          vSeed = fract(aMark.z * 3.7 + aMark.x * 1.3 + aMark.y);
          vPalette = aHeat;
          gl_Position = projectionMatrix * viewMatrix * vec4(position * aMark.w + vec3(aMark.x, 0.016, aMark.y), 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uFlames[${KINDS.length * 5}];
        uniform sampler2D uClouds;
        varying vec2 vUv;
        varying float vAge;
        varying float vSeed;
        varying float vPalette;
        void main() {
          vec4 n = texture2D(uClouds, vUv * 0.3 + vSeed * 11.0);
          float d = length(vUv) + (n.r - 0.5) * 0.9;
          float dark = smoothstep(1.0, 0.1, d) * (1.0 - smoothstep(1.5, 6.0, vAge)) * 0.74;
          // Embers glow in its cracks for a moment.
          float crack = smoothstep(0.09, 0.0, abs(n.g - 0.5)) + smoothstep(0.75, 0.95, n.r) * 0.6;
          float ember = crack * smoothstep(0.85, 0.2, d) * exp(-vAge * 1.9) * smoothstep(0.0, 0.25, vAge);
          int first = int(vPalette + 0.5) * 5;
          gl_FragColor = vec4(mix(uFlames[first + 2], uFlames[first + 1], ember), 1.0);
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * ember + vec3(0.1, 0.07, 0.08) * dark, dark);
        }`,
    });
    this.scorch = new Mesh(plane, this.scorchMaterial);
    this.scorch.frustumCulled = false;
    this.scorch.renderOrder = 1;
    this.clear();
  }

  burst(x: number, y: number, z: number, radius: number, life: number, delay: number, kind: FireKind): void {
    this.start.setXYZW(this.next, x, y, z, this.time + delay);
    this.shape.setXYZW(this.next, radius, life, Math.random(), KINDS.indexOf(kind));
    this.balls.instanceCount = Math.max(this.balls.instanceCount, this.next + 1);
    this.burnedOutAt = Math.max(this.burnedOutAt, this.time + delay + LONGEST_LIFE);
    this.next = (this.next + 1) % CAPACITY;
    this.start.needsUpdate = this.shape.needsUpdate = true;
  }

  scorchAt(x: number, z: number, size: number, kind: FireKind): void {
    this.heat.setX(this.nextMark, KINDS.indexOf(kind));
    this.heat.needsUpdate = true;
    this.mark.setXYZW(this.nextMark, x, z, this.time, size);
    this.marks.instanceCount = Math.max(this.marks.instanceCount, this.nextMark + 1);
    this.fadedAt = this.time + 6;
    this.nextMark = (this.nextMark + 1) % DECALS;
    this.mark.needsUpdate = true;
  }

  update(dt: number): void {
    this.time += dt;
    this.material.uniforms.uTime!.value = this.time;
    this.scorchMaterial.uniforms.uTime!.value = this.time;
    // Nothing left to draw: start filling the buffers from the beginning again.
    if (this.balls.instanceCount > 0 && this.time > this.burnedOutAt) this.balls.instanceCount = this.next = 0;
    if (this.marks.instanceCount > 0 && this.time > this.fadedAt) this.marks.instanceCount = this.nextMark = 0;
  }

  clear(): void {
    this.balls.instanceCount = this.marks.instanceCount = this.next = this.nextMark = 0;
  }
}

/** A soap-bubble shell that is brightest at its edge. Used for the shield. */
export function shieldMaterial(color: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new Color(color) }, uStrength: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vNormal2;
      varying vec3 vView;
      varying vec3 vLocal;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vNormal2 = normalize(normalMatrix * normal);
        vView = normalize(-view.xyz);
        vLocal = position;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uStrength;
      uniform vec3 uColor;
      varying vec3 vNormal2;
      varying vec3 vView;
      varying vec3 vLocal;
      void main() {
        float rim = pow(1.0 - max(dot(normalize(vNormal2), normalize(vView)), 0.0), 2.2);
        float bands = 0.5 + 0.5 * sin(vLocal.y * 16.0 - uTime * 5.0);
        float light = rim * 0.8 + bands * 0.014 + 0.004;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), rim * 0.45) * light * uStrength, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
