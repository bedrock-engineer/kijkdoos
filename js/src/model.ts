import * as THREE from "three";
import { withoutAmbientLight } from "./look/light";

/** Triangles of one color, as three.js has them. The parts with the same id are one element. */
export interface Part {
  id: string;
  /** Three numbers per vertex. Parts with the same shape can share the array. */
  positions: ArrayLike<number>;
  /** Three vertices per triangle. Without it, every three vertices are a triangle. */
  indices?: ArrayLike<number>;
  /** An sRGB color. Light grey without it. */
  color?: THREE.ColorRepresentation;
  /** The 4x4 matrix from `positions` to the model, column by column. */
  matrix?: ArrayLike<number>;
}

/** Elements with their triangles, such as the elements of a building. */
export interface ModelData {
  parts: Part[];
  /** The 4x4 matrix from the model to the viewer's CRS, column by column, with z up. */
  matrix?: ArrayLike<number>;
}

const SELECTED = new THREE.Color(0x047efb);
const GREY = 0xcccccc;

export class Model {
  readonly ids: string[];
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly bounds: THREE.Box3;

  #ownColors: Float32Array;
  /** Per part: its element, and where its corners are. */
  #parts: { element: number; first: number; end: number }[] = [];
  #colorBy?: (id: string) => THREE.ColorRepresentation | undefined;
  #selected = new Set<string>();

  constructor({ parts, matrix }: ModelData) {
    const elements = new Map<string, number>();
    let corners = 0;
    for (const { id, positions, indices } of parts) {
      const count = indices?.length ?? positions.length / 3;
      if (count % 3 || positions.length % 3) {
        throw new Error(`The positions or indices of ${id} aren't whole triangles`);
      }
      if (!elements.has(id)) {
        elements.set(id, elements.size);
      }
      this.#parts.push({ element: elements.get(id)!, first: corners, end: corners + count });
      corners += count;
    }
    this.ids = [...elements.keys()];

    const position = new Float32Array(3 * corners);
    const element = new Float32Array(corners);
    this.#ownColors = new Float32Array(3 * corners);
    const toCrs = new THREE.Matrix4();
    if (matrix) {
      toCrs.fromArray(matrix);
    }
    // The coordinates of a CRS are too large for float32, so the mesh is around its first vertex
    let origin: THREE.Vector3 | undefined;
    const transform = new THREE.Matrix4();
    const color = new THREE.Color();
    parts.forEach((part, p) => {
      const { positions, indices } = part;
      const { first, end } = this.#parts[p];
      transform.copy(toCrs);
      if (part.matrix) {
        transform.multiply(new THREE.Matrix4().fromArray(part.matrix));
      }
      origin ??= new THREE.Vector3().fromArray(positions).applyMatrix4(transform);
      const m = transform.elements;
      const [dx, dy, dz] = [m[12] - origin.x, m[13] - origin.y, m[14] - origin.z];
      color.set(part.color ?? GREY).convertSRGBToLinear();
      element.fill(this.#parts[p].element, first, end);
      for (let i = first; i < end; i++) {
        const v = 3 * (indices ? indices[i - first] : i - first);
        const [x, y, z] = [positions[v], positions[v + 1], positions[v + 2]];
        position[3 * i] = m[0] * x + m[4] * y + m[8] * z + dx;
        position[3 * i + 1] = m[1] * x + m[5] * y + m[9] * z + dy;
        position[3 * i + 2] = m[2] * x + m[6] * y + m[10] * z + dz;
        color.toArray(this.#ownColors, 3 * i);
      }
    });
    const geometry = new THREE.BufferGeometry()
      .setAttribute("position", new THREE.BufferAttribute(position, 3))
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
    if (origin) {
      this.mesh.position.copy(origin);
    }
    this.mesh.updateMatrixWorld(true);
    this.bounds = new THREE.Box3().setFromObject(this.mesh, true);
  }

  /** Colors the elements, or gives them their own colors back where `color` returns nothing. */
  colorBy(color?: (id: string) => THREE.ColorRepresentation | undefined): void {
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
    const colors = this.ids.map((id) => (this.#selected.has(id) ? SELECTED : this.#colorBy?.(id)));
    for (const { element, first, end } of this.#parts) {
      if (colors[element] === undefined) {
        continue;
      }
      color.set(colors[element]).convertSRGBToLinear();
      for (let corner = first; corner < end; corner++) {
        attribute.setXYZ(corner, color.r, color.g, color.b);
      }
    }
    attribute.needsUpdate = true;
  }
}
