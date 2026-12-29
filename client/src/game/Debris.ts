import { Color, DynamicDrawUsage, Euler, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { crateTexture } from '../assets/textures';
import { atlas, chamferBox } from './kit';
import { surface } from './surfaces';

const CAPACITY = 700;
const HIDDEN = new Matrix4().makeScale(0, 0, 0);

interface Chunk {
  position: Vector3;
  velocity: Vector3;
  turn: Euler;
  spin: Vector3;
  scale: Vector3;
  age: number;
  life: number;
  isStill: boolean;
}

/** Planks and splinters thrown out of a breaking crate. */
export class Debris {
  readonly mesh: InstancedMesh;
  private readonly chunks: (Chunk | null)[] = new Array(CAPACITY).fill(null);
  private next = 0;
  private live = 0;

  constructor() {
    const wood = surface({ map: crateTexture(), roughness: 0.8 });
    this.mesh = new InstancedMesh(atlas(chamferBox(1, 1, 1, 0.1), 0.52, 0.02, 0.86, 0.09), wood, CAPACITY);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    const tones = [0xd6b49a, 0xffe6cc, 0x9c7458, 0xe8c4a4];
    for (let i = 0; i < CAPACITY; i++) {
      this.mesh.setMatrixAt(i, HIDDEN);
      this.mesh.setColorAt(i, new Color(tones[i % tones.length]!));
    }
  }

  /** `linger` is how many seconds longer than usual they lie around. */
  burst(x: number, z: number, count: number, linger = 0): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const push = 1.2 + Math.random() * 2.8;
      const long = 0.16 + Math.random() * 0.3;
      if (!this.chunks[this.next]) this.live++;
      this.chunks[this.next] = {
        position: new Vector3(x + Math.cos(angle) * 0.25, 0.2 + Math.random() * 0.5, z + Math.sin(angle) * 0.25),
        velocity: new Vector3(Math.cos(angle) * push, 3 + Math.random() * 3.6, Math.sin(angle) * push),
        turn: new Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        spin: new Vector3((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18),
        scale: new Vector3(long, 0.05 + Math.random() * 0.03, 0.08 + Math.random() * 0.07),
        age: 0,
        life: 0.95 + Math.random() * 0.6 + linger * (0.5 + Math.random() * 0.5),
        isStill: false,
      };
      this.next = (this.next + 1) % CAPACITY;
    }
  }

  update(dt: number): void {
    if (this.live === 0) return;
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    const scale = new Vector3();
    this.chunks.forEach((chunk, i) => {
      if (!chunk) return;
      chunk.age += dt;
      if (chunk.age >= chunk.life) {
        this.chunks[i] = null;
        this.live--;
        this.mesh.setMatrixAt(i, HIDDEN);
        return;
      }
      // Nothing to do until it fades away.
      if (chunk.isStill && chunk.life - chunk.age > 0.35) return;
      if (!chunk.isStill) chunk.velocity.y -= 15 * dt;
      chunk.position.addScaledVector(chunk.velocity, dt);
      if (chunk.position.y < 0.05 && chunk.velocity.y < 0) {
        chunk.position.y = 0.05;
        chunk.velocity.multiplyScalar(0.45);
        chunk.velocity.y *= -0.8;
        chunk.spin.multiplyScalar(0.4);
        // Lies still from now on, flat on the floor.
        if (Math.abs(chunk.velocity.y) < 0.6) {
          chunk.velocity.set(0, 0, 0);
          chunk.spin.set(0, 0, 0);
          chunk.turn.set(0, chunk.turn.y, 0);
          chunk.isStill = true;
        }
      }
      chunk.turn.x += chunk.spin.x * dt;
      chunk.turn.y += chunk.spin.y * dt;
      chunk.turn.z += chunk.spin.z * dt;
      const fade = Math.min(1, (chunk.life - chunk.age) / 0.3);
      this.mesh.setMatrixAt(i, matrix.compose(chunk.position, rotation.setFromEuler(chunk.turn), scale.copy(chunk.scale).multiplyScalar(fade)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.chunks.fill(null);
    this.live = 0;
    for (let i = 0; i < CAPACITY; i++) this.mesh.setMatrixAt(i, HIDDEN);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
