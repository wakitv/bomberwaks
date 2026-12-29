import { Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial } from 'three';
import { MODES, blastCells, type BlastState } from '@bomberwaks/shared';
import { tileX, tileZ } from './palette';

/** A tile that will burn, and when, in milliseconds on the match clock. */
export interface Threat {
  col: number;
  row: number;
  at: number;
}

/** From here on it is high time to leave. */
const URGENT_MS = 1000;

/** Marks on the floor: where the fire of each bomb will reach, and where it burns right now. */
export class Threats {
  readonly mesh: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  /** From 0 for a fuse that was just lit, to 1 for one that is nearly gone, and 2 for fire. */
  private readonly heat: InstancedBufferAttribute;
  private readonly matrix = new Matrix4();

  constructor() {
    const tiles = Math.max(...Object.values(MODES).map(({ cols, rows }) => cols * rows));
    this.heat = new InstancedBufferAttribute(new Float32Array(tiles), 1).setUsage(DynamicDrawUsage);
    const geometry = new PlaneGeometry(0.98, 0.98).rotateX(-Math.PI / 2);
    geometry.setAttribute('heat', this.heat);
    const material = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCool: { value: new Color(0xffa21f) }, uHot: { value: new Color(0xff2410) }, uFire: { value: new Color(0xff7a14) } },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      vertexShader: /* glsl */ `
        attribute float heat;
        varying float vHeat;
        varying vec2 vUv;
        void main() {
          vHeat = heat;
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uCool;
        uniform vec3 uHot;
        uniform vec3 uFire;
        varying float vHeat;
        varying vec2 vUv;
        void main() {
          vec2 far = abs(vUv - 0.5) * 2.0;
          // Square, with round corners, and strongest along its edge.
          float edge = length(max(far - 0.72, 0.0)) / 0.26;
          float inside = 1.0 - smoothstep(0.86, 1.0, edge);
          float rim = smoothstep(0.62, 0.92, max(max(far.x, far.y), edge));
          bool isFire = vHeat > 1.5;
          float beat = 0.5 + 0.5 * sin(uTime * mix(5.0, 19.0, smoothstep(0.55, 1.0, vHeat)));
          vec3 color = isFire ? uFire : mix(uCool, uHot, smoothstep(0.25, 0.85, vHeat));
          float strength = isFire ? 0.8 : mix(0.24, 0.5, vHeat) + 0.42 * rim + 0.2 * beat * vHeat;
          gl_FragColor = vec4(color, strength * inside);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new InstancedMesh(geometry, material, tiles);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.position.y = 0.012;
    this.mesh.count = 0;
  }

  update(dt: number, threats: Iterable<Threat>, fires: readonly BlastState[], clock: number, fuseMs: number): void {
    this.mesh.material.uniforms.uTime!.value += dt;
    let count = 0;
    const mark = (col: number, row: number, heat: number): void => {
      if (count >= this.heat.count) return;
      this.mesh.setMatrixAt(count, this.matrix.makeTranslation(tileX(col), 0, tileZ(row)));
      this.heat.setX(count++, heat);
    };
    const burning = new Set<string>();
    for (const fire of fires)
      for (const { col, row } of blastCells(fire)) {
        const key = `${col} ${row}`;
        if (burning.has(key)) continue;
        burning.add(key);
        mark(col, row, 2);
      }
    for (const { col, row, at } of threats) {
      if (burning.has(`${col} ${row}`)) continue;
      const left = Math.max(0, at - clock);
      mark(col, row, left < URGENT_MS ? 1 - 0.3 * (left / URGENT_MS) : 0.7 * (1 - (left - URGENT_MS) / Math.max(1, fuseMs - URGENT_MS)));
    }
    this.mesh.count = count;
    if (count === 0) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.heat.needsUpdate = true;
  }
}
