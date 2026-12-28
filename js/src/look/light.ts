import * as THREE from "three";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";
import hall from "@pmndrs/assets/hdri/hall.exr.js";

// Of the CC0 photos in @pmndrs/assets, turned and brightened like this, the hall's light is closest
// to that of the photo in Speckle's viewer: 12% off on average over all directions
const TURN = new THREE.Euler(-Math.PI / 2, 0, Math.PI / 4);
export const PHOTO_INTENSITY = 0.29;

/** Light from a 360 degree photo, with z up. */
export async function photoLight(renderer: THREE.WebGLRenderer): Promise<THREE.Texture> {
  const photo = await new EXRLoader().loadAsync(hall);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      photo: { value: photo },
      turn: { value: new THREE.Matrix4().makeRotationFromEuler(TURN) },
    },
    vertexShader: `varying vec3 direction;
      void main() { direction = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `#include <common>
      varying vec3 direction; uniform sampler2D photo; uniform mat4 turn;
      void main() { gl_FragColor = vec4(texture2D(photo, equirectUv(normalize((turn * vec4(normalize(direction), 0.)).xyz))).rgb, 1.); }`,
  });
  const sky = new THREE.Scene().add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), material));
  const generator = new THREE.PMREMGenerator(renderer);
  const { texture } = generator.fromScene(sky, 0, 0.1, 100);
  renderer.setRenderTarget(null);
  generator.dispose();
  material.dispose();
  photo.dispose();
  return texture;
}

/** Leaves the ambient light out of a material: it is there for the map, which has no photo light. */
export function withoutAmbientLight<M extends THREE.Material>(material: M): M {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_begin>",
      THREE.ShaderChunk.lights_fragment_begin.replace(
        "getAmbientLightIrradiance( ambientLightColor )",
        "vec3( 0.0 )",
      ),
    );
  };
  return material;
}
