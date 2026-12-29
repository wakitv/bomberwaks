import { InstancedBufferGeometry, Mesh, MeshStandardMaterial, Vector2, Vector3, type BufferGeometry, type Material, type PerspectiveCamera, type ShaderMaterial } from 'three';
import { reliefTexture } from '../assets/relief';

/*
 * What characters are covered with. Every point of a model says in `coat` what is there:
 * above zero the length of its hair, zero for bare skin, and below that one of these.
 */
export const WET = -1;
export const CLOTH = -2;
export const METAL = -3;

/** Real hair is drawn as so many thin layers above the skin. */
const LAYERS = 16;
/** Length of short hair, in tiles. */
const HAIR = 0.02;
/** With fewer pixels per tile than this, hair would be too short to see. */
const NEAR = 95;
/** How many hairs stand next to each other along one tile. */
const DENSITY = 230;

/** Whether the graphics card has time for hair. */
export const hair = { isDrawn: true };
/** How many layers there are at the moment, and how many pixels one tile takes up. */
const seen = { layers: { value: LAYERS }, pixels: { value: 500 } };

const COMMON = '#include <common>\nvarying vec3 vSpot;\nvarying vec3 vSide;\nvarying float vCoat;\n';

/** Skin, cloth, metal and eyes, and the short hair that lies flat. */
export function peltMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFur = { value: reliefTexture('fur') };
    shader.uniforms.uHide = { value: reliefTexture('hide') };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${COMMON}attribute float coat;`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSpot = position;\nvSide = normal;\nvCoat = coat;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${COMMON}uniform sampler2D uFur;\nuniform sampler2D uHide;\nuniform mat3 normalMatrix;`)
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        bool isHairy = vCoat > 0.04;
        bool isWet = vCoat < -0.5 && vCoat > -1.5;
        bool isCloth = vCoat <= -1.5 && vCoat > -2.5;
        bool isMetal = vCoat <= -2.5;
        {
          vec3 side = normalize(vSide);
          vec3 most = abs(side);
          bool isX = most.x > most.y && most.x > most.z;
          bool isY = !isX && most.y > most.z;
          vec2 spot = isX ? vSpot.zy : isY ? vSpot.xz : vSpot.xy;
          // Colour, depth, and how rough it is.
          vec3 look = isHairy ? vec3(0.3, 0.55, 0.82) : isCloth ? vec3(0.09, 0.12, 0.88) : isMetal ? vec3(0.06, 0.02, 0.3) : isWet ? vec3(0.0, 0.0, 0.08) : vec3(0.22, 0.42, 0.66);
          vec4 a = isHairy || isCloth ? texture2D(uFur, spot * (isCloth ? 9.0 : 3.6)) : texture2D(uHide, spot * 2.3);
          vec2 lean = (a.rg - 0.5) * look.y;
          side = normalize(side + (isX ? vec3(0.0, lean.g, lean.r) : isY ? vec3(lean.r, 0.0, lean.g) : vec3(lean, 0.0)));
          normal = normalize(normalMatrix * side);
          diffuseColor.rgb *= 1.0 + (a.b - 0.5) * look.x * 1.6;
          if (!isWet && !isMetal) diffuseColor.rgb *= mix(0.86, 1.0, a.a);
          roughnessFactor = clamp(look.z + (0.5 - a.b) * look.x, 0.05, 1.0);
          metalnessFactor = isMetal ? 0.85 : 0.0;
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `// Light catches in the tips of hair and in the fibres of cloth.
        if (isHairy || isCloth) outgoingLight += diffuseColor.rgb * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0) * (isHairy ? 0.55 : 0.25);
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => 'pelt';
  return material;
}

/** The hair that stands up. */
export function hairMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, emissive: 0xffffff, emissiveIntensity: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uLayers: seen.layers, uPixels: seen.pixels });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${COMMON}attribute float coat;\nuniform float uLayers;\nvarying float vLayer;`)
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vLayer = (float(gl_InstanceID) + 1.0) / uLayers;
        float hairLength = max(coat, 0.0) * ${HAIR};
        // Out of the skin, then bent down and back by its own weight.
        transformed += normal * vLayer * hairLength + vec3(0.0, -0.75, -0.35) * vLayer * vLayer * hairLength;`,
      )
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSpot = position;\nvSide = normal;\nvCoat = coat;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `${COMMON}varying float vLayer;
        uniform float uPixels;
        float chance(vec3 cell) { cell = fract(cell * 0.1031); cell += dot(cell, cell.zyx + 31.32); return fract((cell.x + cell.y) * cell.z); }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          if (vCoat < 0.08) discard;
          // Long hair grows in thicker strands, and from further away several are drawn as one. Single ones would flicker.
          vec3 grid = vSpot * min(${DENSITY.toFixed(1)}, uPixels / 2.6) / (1.0 + max(0.0, vCoat - 1.0) * 0.22);
          vec3 cell = floor(grid);
          float height = 0.35 + 0.65 * chance(cell);
          float thick = 0.95 * (1.0 - vLayer / height);
          if (vLayer > height || length(fract(grid) - 0.5) > thick) discard;
          diffuseColor.rgb *= (0.68 + 0.5 * vLayer) * (0.86 + 0.28 * chance(cell + 7.0));
        }`,
      );
  };
  material.customProgramCacheKey = () => 'hair';
  return material;
}

/** The same skin again, once for each layer. Null if nothing on it has hair. */
export function layersOf(skin: BufferGeometry): InstancedBufferGeometry | null {
  const coat = skin.getAttribute('coat');
  const all = skin.getIndex()!;
  const hairy: number[] = [];
  for (let i = 0; i < all.count; i += 3) {
    const corners = [all.getX(i), all.getX(i + 1), all.getX(i + 2)];
    if (corners.some((corner) => coat.getX(corner) > 0.08)) hairy.push(...corners);
  }
  if (hairy.length === 0) return null;
  const layers = new InstancedBufferGeometry();
  for (const name of ['position', 'normal', 'color', 'coat']) layers.setAttribute(name, skin.getAttribute(name));
  layers.setIndex(hairy);
  layers.instanceCount = LAYERS;
  return layers;
}

const size = new Vector2();
const spot = new Vector3();

/** Hair on a part of a body. The smaller it is on the screen, the fewer layers it needs. */
export function hairOn(layers: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(layers, material);
  mesh.receiveShadow = true;
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    const distance = Math.max(0.1, -spot.setFromMatrixPosition(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse).z);
    const pixels = (renderer.getDrawingBufferSize(size).y * (camera as PerspectiveCamera).projectionMatrix.elements[5]!) / 2 / distance;
    seen.pixels.value = pixels;
    seen.layers.value = (layers as InstancedBufferGeometry).instanceCount = pixels < NEAR ? 0 : Math.round(Math.min(LAYERS, Math.max(4, pixels / 28)));
    // The one material is used for hair of all sizes, so what it was told last does not hold.
    (material as ShaderMaterial).uniformsNeedUpdate = true;
  };
  return mesh;
}
