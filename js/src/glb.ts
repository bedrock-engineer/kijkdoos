import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { ModelData, Part } from "./model";

/** From glTF's axes, with y up, to those of a CRS, with z up. */
const Z_UP = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);

/** The model in a glb: every node with a mesh is an element, with its name as id. */
export async function readGlb(
  glb: ArrayBuffer,
  matrix: ArrayLike<number> = new THREE.Matrix4().elements,
): Promise<ModelData> {
  const { scene } = await new GLTFLoader().parseAsync(glb, "");
  scene.updateMatrixWorld(true);
  const parts: Part[] = [];
  const positions = new Map<unknown, ArrayLike<number>>(); // one array for all uses of a shape
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      const { index, attributes } = object.geometry as THREE.BufferGeometry;
      const shape = positions.get(attributes.position) ?? numbers(attributes.position);
      positions.set(attributes.position, shape);
      parts.push({
        id: nameOf(object) ?? `${parts.length}`,
        positions: shape,
        indices: index?.array,
        color: hex(object.material as THREE.MeshStandardMaterial),
        matrix: object.matrixWorld.elements,
      });
    }
  });
  return { parts, matrix: new THREE.Matrix4().fromArray(matrix).multiply(Z_UP).elements };
}

/** The name in the file, of the node or else of what it is in: three.js changes `object.name`. */
function nameOf(object: THREE.Object3D | null): string | undefined {
  return object ? ((object.userData.name as string) ?? nameOf(object.parent)) : undefined;
}

/** Quantized and interleaved positions don't have three plain numbers per vertex. */
function numbers(
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): ArrayLike<number> {
  if (attribute instanceof THREE.BufferAttribute && !attribute.normalized) {
    return attribute.array;
  }
  return Array.from({ length: 3 * attribute.count }, (_, i) =>
    attribute.getComponent(Math.floor(i / 3), i % 3),
  );
}

function hex({ color }: THREE.MeshStandardMaterial): number {
  const [r, g, b] = color
    .clone()
    .convertLinearToSRGB()
    .toArray()
    .map((value) => Math.round(255 * value));
  return (r << 16) | (g << 8) | b;
}
