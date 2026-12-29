import { Color, MeshLambertMaterial, MeshStandardMaterial, Vector4, type ColorRepresentation, type Material, type Mesh, type Object3D, type Texture } from 'three';
import { cloudTexture, reliefTexture, type Relief } from '../assets/relief';

/** What a surface is like from close up. */
export interface Grain {
  relief: Relief;
  /** How often the detail repeats per tile. */
  scale: number;
  /** How deep it looks. */
  bump: number;
  /** How much lighter and darker the colour gets. */
  contrast: number;
  /** How dark the cracks are, from 0 to 1. */
  dirt: number;
}

export interface Surface {
  color?: ColorRepresentation;
  map?: Texture;
  vertexColors?: boolean;
  flatShading?: boolean;
  /** From a mirror, 0, to chalk, 1. */
  roughness?: number;
  /** Reads the depth of carvings and boards out of the picture on it. */
  carved?: number;
  grain?: Grain;
}

/**
 * Adds close-up detail to a material. It is laid on from whichever side a surface
 * faces, so no model needs coordinates for it. For things that stand still it belongs to the world,
 * for things that move (`isMoving`) to the model.
 */
export function addGrain(material: MeshStandardMaterial, { relief, scale, bump, contrast, dirt }: Grain, isMoving = false): Vector4 {
  const amount = new Vector4(scale, bump, contrast, dirt);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRelief = { value: reliefTexture(relief) };
    shader.uniforms.uGrain = { value: amount };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot;\nvarying vec3 vSide;')
      .replace(
        '#include <project_vertex>',
        isMoving
          ? '#include <project_vertex>\nvSpot = position;\nvSide = normal;'
          : /* glsl */ `#include <project_vertex>
            vec4 spot = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              spot = instanceMatrix * spot;
            #endif
            vSpot = (modelMatrix * spot).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uRelief;\nuniform vec4 uGrain;\nvarying vec3 vSpot;\nvarying vec3 vSide;\n${isMoving ? 'uniform mat3 normalMatrix;' : ''}`)
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        {
          vec3 side = ${isMoving ? 'normalize(vSide)' : 'transformDirectionByInverseViewMatrix(normal, viewMatrix)'};
          // Laid on from the side the surface faces most. Things are built of blocks, so that is enough.
          vec3 most = abs(side);
          bool isX = most.x > most.y && most.x > most.z;
          bool isY = !isX && most.y > most.z;
          vec4 a = texture2D(uRelief, (isX ? vSpot.zy : isY ? vSpot.xz : vSpot.xy) * uGrain.x);
          vec2 lean = a.rg - 0.5;
          vec3 tilt = isX ? vec3(0.0, lean.g, lean.r) : isY ? vec3(lean.r, 0.0, lean.g) : vec3(lean, 0.0);
          vec2 fine = a.ba;
          // The same picture again, much larger, so that no two spots look alike.
          float broad = texture2D(uRelief, (vSpot.xz + vSpot.y * 0.6) * uGrain.x * 0.19 + 0.37).b;
          side = normalize(side + tilt * uGrain.y);
          normal = normalize(${isMoving ? 'normalMatrix * side' : '(viewMatrix * vec4(side, 0.0)).xyz'});
          diffuseColor.rgb *= max(0.0, 1.0 + (fine.x - 0.5) * uGrain.z + (broad - 0.5) * uGrain.z * 1.3) * mix(1.0 - uGrain.w, 1.0, fine.y);
          roughnessFactor = clamp(roughnessFactor + (0.55 - fine.x) * 0.3 + (1.0 - fine.y) * 0.25, 0.05, 1.0);
        }`,
      );
  };
  material.customProgramCacheKey = () => `grain ${isMoving}`;
  return amount;
}

/**
 * Lets a model burn away, with a glowing edge, as the first number goes from 0 to 1.
 * Call it after `addGrain`.
 */
export function addBurning(material: MeshStandardMaterial, edge: ColorRepresentation): { value: number } {
  const [burnt, glow] = [{ value: 0 }, { value: new Color(edge) }];
  const { onBeforeCompile } = material;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    onBeforeCompile.call(material, shader, renderer);
    Object.assign(shader.uniforms, { uBurnt: burnt, uEdge: glow, uClouds: { value: cloudTexture() } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAsh;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAsh = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBurnt;\nuniform vec3 uEdge;\nuniform sampler2D uClouds;\nvarying vec3 vAsh;')
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        if (uBurnt > 0.0) {
          float left = texture2D(uClouds, vAsh.xy * 1.3 + vAsh.z * vec2(0.9, 0.7)).r - uBurnt * 1.15 + 0.1;
          if (left < 0.0) discard;
          totalEmissiveRadiance += uEdge * smoothstep(0.16, 0.0, left) * 4.0;
          diffuseColor.rgb *= smoothstep(0.0, 0.4, left);
        }`,
      );
  };
  material.customProgramCacheKey = () => `${key} burning`;
  return burnt;
}

/**
 * A material in two versions: a cheap one for slow devices, and one that catches the
 * light like the real thing. `dress` puts the right one on everything in a scene.
 */
export function surface({ roughness = 0.85, carved = 0, grain, ...look }: Surface): Material {
  const plain = new MeshLambertMaterial(look);
  let rich: MeshStandardMaterial | null = null;
  plain.userData.rich = (): Material => {
    if (rich) return rich;
    rich = new MeshStandardMaterial({ ...look, roughness });
    if (carved && look.map) [rich.bumpMap, rich.bumpScale] = [look.map, carved];
    if (grain) addGrain(rich, grain);
    rich.userData.plain = plain;
    return rich;
  };
  return plain;
}

export function dress(scene: Object3D, isRich: boolean): void {
  scene.traverse((node) => {
    const mesh = node as Mesh;
    const material = mesh.material as Material | undefined;
    if (isRich && material?.userData?.rich) mesh.material = (material.userData.rich as () => Material)();
    else if (!isRich && material?.userData?.plain) mesh.material = material.userData.plain as Material;
  });
}
