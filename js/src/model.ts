import * as THREE from "three";
import { withoutAmbientLight } from "./look/light";

/** Elements as triangles, such as the elements of a building. */
export interface ModelData {
  /** The corners of the triangles, nine numbers per triangle, element after element. */
  positions: Float32Array;
  /** How many triangles each element has. */
  triangleCounts: ArrayLike<number>;
  /** One id per element. */
  ids: string[];
  /** sRGB colors, three bytes per triangle. */
  colors: Uint8Array;
  /** The 4x4 matrix from `positions` to the viewer's CRS, column by column. */
  matrix?: number[];
}

const SELECTED = new THREE.Color(0x047efb);

export class Model {
  readonly ids: string[];
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly bounds: THREE.Box3;

  #ownColors: Float32Array;
  #first: number[] = [0];
  #colorBy?: (id: string, index: number) => THREE.ColorRepresentation | undefined;
  #selected = new Set<string>();

  constructor({ positions, triangleCounts, ids, colors, matrix }: ModelData) {
    const corners = positions.length / 3;
    const total = Array.from(triangleCounts).reduce((sum, count) => sum + count, 0);
    if (
      total * 3 !== corners ||
      colors.length !== corners ||
      ids.length !== triangleCounts.length
    ) {
      throw new Error(
        `The model has ${corners / 3} triangles, ${total} by triangleCounts, colors for ${colors.length / 3}, and ${ids.length} ids for ${triangleCounts.length} elements`,
      );
    }
    this.ids = ids;
    const element = new Float32Array(corners);
    for (let i = 0; i < ids.length; i++) {
      this.#first.push(this.#first[i] + 3 * triangleCounts[i]);
      element.fill(i, this.#first[i], this.#first[i + 1]);
    }
    const linear = Float32Array.from({ length: 256 }, (_, i) =>
      THREE.MathUtils.clamp(new THREE.Color(i / 255, 0, 0).convertSRGBToLinear().r, 0, 1),
    );
    this.#ownColors = Float32Array.from(
      { length: 3 * corners },
      (_, i) => linear[colors[3 * Math.floor(i / 9) + (i % 3)]],
    );
    const geometry = new THREE.BufferGeometry()
      .setAttribute("position", new THREE.BufferAttribute(positions, 3))
      .setAttribute("color", new THREE.BufferAttribute(this.#ownColors.slice(), 3))
      .setAttribute("element", new THREE.BufferAttribute(element, 1));
    geometry.computeVertexNormals();
    this.mesh = new THREE.Mesh(
      geometry,
      withoutAmbientLight(
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.6,
          side: THREE.DoubleSide,
        }),
      ),
    );
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    if (matrix) {
      this.mesh.applyMatrix4(new THREE.Matrix4().fromArray(matrix));
    }
    this.mesh.updateMatrixWorld(true);
    this.bounds = new THREE.Box3().setFromObject(this.mesh, true);
  }

  /** Colors the elements, or gives them their own colors back where `color` returns nothing. */
  colorBy(color?: (id: string, index: number) => THREE.ColorRepresentation | undefined): void {
    this.#colorBy = color;
    this.#paint();
  }

  select(ids: Iterable<string>): void {
    this.#selected = new Set(ids);
    this.#paint();
  }

  /** The id of the element that the ray hits first, and how far away. */
  pick(ray: THREE.Raycaster): { id: string; distance: number } | undefined {
    const [hit] = ray.intersectObject(this.mesh, false);
    if (!hit?.face) {
      return undefined;
    }
    const element = this.mesh.geometry.getAttribute("element").getX(hit.face.a);
    return { id: this.ids[element], distance: hit.distance };
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  #paint(): void {
    const attribute = this.mesh.geometry.getAttribute("color");
    const color = new THREE.Color();
    attribute.array.set(this.#ownColors);
    this.ids.forEach((id, i) => {
      const own = this.#colorBy?.(id, i);
      if (!this.#selected.has(id) && own === undefined) {
        return;
      }
      color.set(this.#selected.has(id) ? SELECTED : own!).convertSRGBToLinear();
      for (let corner = this.#first[i]; corner < this.#first[i + 1]; corner++) {
        attribute.setXYZ(corner, color.r, color.g, color.b);
      }
    });
    attribute.needsUpdate = true;
  }
}
