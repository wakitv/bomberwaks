import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';

/** More than two abilities at once need. If they run out, the oldest one is used again. */
const POOL = 14;

interface Wave {
  mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  radius: [from: number, to: number];
  /** Seconds. Below zero, it has not begun. */
  age: number;
  life: number;
}

/** A soft slope on the inside and a sharp edge on the outside, like a wave that runs up a beach. */
function waveTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const slope = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
  for (const [at, alpha] of [[0.58, 0], [0.88, 0.42], [0.905, 1], [0.985, 1], [1, 0]] as const) slope.addColorStop(at, `rgb(255 255 255 / ${alpha})`);
  ctx.fillStyle = slope;
  ctx.fillRect(0, 0, 512, 512);
  return new CanvasTexture(canvas);
}

/**
 * Rings that spread over the arena from whoever uses an ability. They are drawn
 * on top of crates and walls, because most of the arena consists of those.
 */
export class Waves {
  readonly group = new Group();
  private readonly pool: Wave[];
  private next = 0;

  constructor() {
    const plane = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const map = waveTexture();
    this.pool = Array.from({ length: POOL }, () => {
      const mesh = new Mesh(plane, new MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false }));
      mesh.renderOrder = 9;
      mesh.visible = false;
      this.group.add(mesh);
      return { mesh, radius: [0, 1], age: 0, life: 0 };
    });
  }

  /** `radius` is in tiles. It may also shrink. */
  spread(x: number, z: number, radius: Wave['radius'], life: number, color: number, delay = 0): void {
    const wave = this.pool[this.next]!;
    this.next = (this.next + 1) % POOL;
    Object.assign(wave, { radius, life, age: -delay });
    wave.mesh.position.set(x, 0.5, z);
    wave.mesh.material.color.setHex(color);
    wave.mesh.visible = false;
  }

  update(dt: number): void {
    for (const wave of this.pool) {
      if (wave.life === 0) continue;
      wave.age += dt;
      const t = wave.age / wave.life;
      wave.mesh.visible = t >= 0 && t < 1;
      if (t >= 1) wave.life = 0;
      if (!wave.mesh.visible) continue;
      const [from, to] = wave.radius;
      wave.mesh.scale.setScalar(from + (to - from) * (1 - (1 - t) ** 2));
      wave.mesh.material.opacity = 0.9 * Math.min(1, (1 - t) * 2.2);
    }
  }

  clear(): void {
    for (const wave of this.pool) {
      wave.life = 0;
      wave.mesh.visible = false;
    }
  }
}
