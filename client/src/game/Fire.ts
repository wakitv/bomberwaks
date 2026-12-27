import {
  AdditiveBlending,
  Color,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MultiplyBlending,
  PlaneGeometry,
  ShaderMaterial,
  type BufferGeometry,
} from 'three';

const CAPACITY = 420;
const LONGEST_LIFE = 1;
const DECALS = 72;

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

const NOISE = /* glsl */ `
  float hash31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise3(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

/**
 * The fireballs. Each is a lumpy sphere that swells, boils, cools from white to
 * dark red, and is eaten away by noise. One draw call for all of them.
 */
export class Fire {
  readonly mesh: Mesh;
  readonly scorch: Mesh;
  private readonly material: ShaderMaterial;
  private readonly scorchMaterial: ShaderMaterial;
  private readonly start: InstancedBufferAttribute;
  private readonly shape: InstancedBufferAttribute;
  private readonly mark: InstancedBufferAttribute;
  private next = 0;
  private nextMark = 0;
  private readonly balls: InstancedBufferGeometry;
  private readonly marks: InstancedBufferGeometry;
  private burnedOutAt = 0;
  private fadedAt = 0;
  private time = 0;

  constructor() {
    const ball = instanced(new IcosahedronGeometry(1, 3), [['aStart', 4], ['aShape', 4]], CAPACITY);
    this.balls = ball;
    this.start = ball.getAttribute('aStart') as InstancedBufferAttribute;
    this.shape = ball.getAttribute('aShape') as InstancedBufferAttribute;
    this.material = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uHot: { value: [new Color(0xfff6cf), new Color(0xffffff)] },
        uWarm: { value: [new Color(0xffc02e), new Color(0xffb3f4)] },
        uMid: { value: [new Color(0xff6a12), new Color(0xb84dff)] },
        uCool: { value: [new Color(0xb81f0c), new Color(0x4a22c8)] },
        uAsh: { value: [new Color(0x3a1a22), new Color(0x1f1450)] },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute vec4 aStart;  // position, birth time
        attribute vec4 aShape;  // radius, life, seed, palette
        varying float vAge;
        varying float vLump;
        varying float vPalette;
        varying vec3 vNormal2;
        varying vec3 vView;
        varying vec3 vSeedPos;
        ${NOISE}
        void main() {
          float age = (uTime - aStart.w) / aShape.y;
          if (age < 0.0 || age >= 1.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          vec3 seed = position * 1.7 + aShape.z * 31.0;
          float lump = noise3(seed + vec3(0.0, -uTime * 2.6, 0.0));
          float fine = noise3(seed * 2.3 + vec3(0.0, -uTime * 4.0, 0.0));
          float swell = 1.0 - pow(1.0 - min(age * 4.5, 1.0), 3.0);
          float size = aShape.x * swell * (1.0 - 0.3 * smoothstep(0.5, 1.0, age));
          vec3 p = position * size * (0.72 + lump * 0.52 + fine * 0.18);
          p.y += smoothstep(0.2, 1.0, age) * 0.35 * aShape.x;
          vec4 view = viewMatrix * vec4(aStart.xyz + p, 1.0);
          gl_Position = projectionMatrix * view;
          vAge = age;
          vLump = lump * 0.7 + fine * 0.3;
          vPalette = aShape.w;
          vNormal2 = normalize((viewMatrix * vec4(normal, 0.0)).xyz);
          vView = normalize(-view.xyz);
          vSeedPos = seed;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uHot[2], uWarm[2], uMid[2], uCool[2], uAsh[2];
        varying float vAge;
        varying float vLump;
        varying float vPalette;
        varying vec3 vNormal2;
        varying vec3 vView;
        varying vec3 vSeedPos;
        ${NOISE}
        void main() {
          float detail = noise3(vSeedPos * 2.6 + vec3(0.0, -vAge * 3.0, 0.0));
          if (detail * 0.55 + vLump * 0.45 < smoothstep(0.42, 1.02, vAge) * 0.95) discard;
          float facing = max(dot(normalize(vNormal2), normalize(vView)), 0.0);
          float heat = facing * 0.62 + vLump * 0.5 + detail * 0.16 - vAge * 1.22 + 0.34;
          vec3 hot, warm, mid, cool, ash;
          if (vPalette < 0.5) { hot = uHot[0]; warm = uWarm[0]; mid = uMid[0]; cool = uCool[0]; ash = uAsh[0]; }
          else { hot = uHot[1]; warm = uWarm[1]; mid = uMid[1]; cool = uCool[1]; ash = uAsh[1]; }
          // Hard-edged bands of colour, softened just enough to avoid jagged lines.
          float soft = 0.035;
          vec3 color = mix(ash, cool, smoothstep(0.05 - soft, 0.05 + soft, heat));
          color = mix(color, mid, smoothstep(0.27 - soft, 0.27 + soft, heat));
          color = mix(color, warm, smoothstep(0.52 - soft, 0.52 + soft, heat));
          color = mix(color, hot, smoothstep(0.8 - soft, 0.8 + soft, heat));
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(ball, this.material);
    this.mesh.frustumCulled = false;

    const plane = instanced(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), [['aMark', 4]], DECALS);
    this.marks = plane;
    this.mark = plane.getAttribute('aMark') as InstancedBufferAttribute;
    this.scorchMaterial = new ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: MultiplyBlending,
      premultipliedAlpha: true,
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute vec4 aMark;  // x, z, birth time, size
        varying vec2 vUv;
        varying float vFade;
        varying float vSeed;
        void main() {
          float age = uTime - aMark.z;
          vFade = 1.0 - smoothstep(1.5, 6.0, age);
          if (age < 0.0 || vFade <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vUv = uv * 2.0 - 1.0;
          vSeed = fract(aMark.z * 3.7 + aMark.x * 1.3 + aMark.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(position * aMark.w + vec3(aMark.x, 0.016, aMark.y), 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying float vFade;
        varying float vSeed;
        ${NOISE}
        void main() {
          float d = length(vUv) + (noise3(vec3(vUv * 2.6, vSeed * 40.0)) - 0.5) * 0.5;
          float dark = smoothstep(0.95, 0.15, d) * vFade * 0.72;
          gl_FragColor = vec4(mix(vec3(1.0), vec3(0.2, 0.13, 0.16), dark), 1.0);
        }`,
    });
    this.scorch = new Mesh(plane, this.scorchMaterial);
    this.scorch.frustumCulled = false;
    this.scorch.renderOrder = 1;
    this.clear();
  }

  burst(x: number, y: number, z: number, radius: number, life: number, delay: number, special: boolean): void {
    this.start.setXYZW(this.next, x, y, z, this.time + delay);
    this.shape.setXYZW(this.next, radius, life, Math.random(), special ? 1 : 0);
    this.balls.instanceCount = Math.max(this.balls.instanceCount, this.next + 1);
    this.burnedOutAt = Math.max(this.burnedOutAt, this.time + delay + LONGEST_LIFE);
    this.next = (this.next + 1) % CAPACITY;
    this.start.needsUpdate = this.shape.needsUpdate = true;
  }

  scorchAt(x: number, z: number, size: number): void {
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
