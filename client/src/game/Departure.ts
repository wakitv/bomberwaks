import { AdditiveBlending, Color, CylinderGeometry, DoubleSide, Group, Mesh, ShaderMaterial, type Object3D } from 'three';
import type { TeamColors } from './palette';

/** The spirit leaves the body so long after the hit, in seconds, and is gone so long after that. */
const RISES_AFTER = 0.45;
const RISES_FOR = 1.75;
const HEIGHT = 1.8;

const smooth = (from: number, to: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Pale and see-through, but still in the colours of whoever it was. */
function spiritMaterial(color: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uStrength: { value: 0 } },
    vertexColors: true,
    transparent: true,
    vertexShader: /* glsl */ `
      varying vec3 vPaint;
      varying vec3 vNormal2;
      varying vec3 vView;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vPaint = color;
        vNormal2 = normalize(normalMatrix * normal);
        vView = normalize(-view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      varying vec3 vPaint;
      varying vec3 vNormal2;
      varying vec3 vView;
      void main() {
        float rim = pow(1.0 - max(dot(normalize(vNormal2), normalize(vView)), 0.0), 1.6);
        vec3 light = mix(vPaint, uColor, 0.45) * (0.8 + 0.3 * vNormal2.y) + rim * mix(uColor, vec3(1.0), 0.5);
        gl_FragColor = vec4(light, uStrength * min(1.0, 0.62 + rim * 0.5));
        #include <colorspace_fragment>
      }`,
  });
}

/** What is left of someone who is out: their spirit, which floats away in a pillar of light. */
export class Departure {
  readonly group = new Group();
  private readonly skin: ShaderMaterial;
  private readonly pillar: Mesh<CylinderGeometry, ShaderMaterial>;
  private spirit: Object3D | null = null;
  private age = Infinity;

  constructor({ main, bright }: TeamColors) {
    this.skin = spiritMaterial(bright);
    this.pillar = new Mesh(
      new CylinderGeometry(0.62, 0.5, 4.4, 28, 1, true).translate(0, 2.2, 0),
      new ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uColor: { value: new Color(main).lerp(new Color(bright), 0.4) }, uStrength: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying float vFacing;
          void main() {
            vUv = uv;
            vec4 view = modelViewMatrix * vec4(position, 1.0);
            vec3 side = normalize(normalMatrix * vec3(normal.x, 0.0, normal.z));
            vFacing = abs(dot(side, normalize(view.xyz)));
            gl_Position = projectionMatrix * view;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime, uStrength;
          uniform vec3 uColor;
          varying vec2 vUv;
          varying float vFacing;
          void main() {
            // Rays that turn slowly, bright at the ground and gone at the top. No hard edge to the left and right.
            float rays = 0.45 + 0.35 * sin(vUv.x * 50.0 + uTime * 2.0) * sin(vUv.x * 31.0 - uTime * 1.3);
            float light = rays * pow(1.0 - vUv.y, 1.8) * vFacing * vFacing * uStrength;
            gl_FragColor = vec4(uColor * light * 0.55, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.pillar.renderOrder = 11;
    this.group.add(this.pillar);
    this.group.visible = false;
  }

  /** `body` is the model as it stands at this moment. */
  begin(body: Object3D, yaw: number): void {
    this.end();
    // The copy shares its shapes with the body, so there is nothing to throw away later.
    this.spirit = body.clone();
    this.spirit.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      mesh.material = this.skin;
      mesh.castShadow = mesh.receiveShadow = false;
      mesh.renderOrder = 12;
    });
    this.spirit.rotation.set(0, yaw, 0);
    this.group.add(this.spirit);
    this.group.visible = true;
    this.age = 0;
    this.update(0);
  }

  update(dt: number): void {
    const { spirit } = this;
    if (!spirit) return;
    this.age += dt;
    const t = (this.age - RISES_AFTER) / RISES_FOR;
    if (t >= 1) {
      this.end();
      return;
    }
    const risen = Math.max(0, t);
    spirit.visible = t > 0;
    spirit.position.set(Math.sin(this.age * 3.2) * 0.12 * risen, 0.55 + risen ** 1.5 * HEIGHT, 0);
    spirit.rotation.y += dt * (0.8 + risen * 4);
    spirit.scale.setScalar(1 - risen * 0.25);
    this.pillar.material.uniforms.uTime!.value = this.age;
    this.skin.uniforms.uStrength!.value = smooth(0, 0.15, risen) * (1 - smooth(0.55, 1, risen));
    this.pillar.material.uniforms.uStrength!.value = smooth(0.1, 0.55, this.age) * (1 - smooth(0.4, 0.95, risen));
    const width = 0.7 + 0.3 * smooth(0.1, 0.6, this.age);
    this.pillar.scale.set(width, 1, width);
  }

  end(): void {
    this.spirit?.removeFromParent();
    this.spirit = null;
    this.group.visible = false;
    this.age = Infinity;
  }
}
