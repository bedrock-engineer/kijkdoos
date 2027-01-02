import * as THREE from "three";
import { PartsMesh } from "./parts-mesh";

/** Triangles of one color, as three.js has them. The parts with the same id are one element. */
export interface Part {
  id: string;
  /** Three numbers per vertex. Parts that share the array and `indices` are drawn from one copy. */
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
  readonly mesh: PartsMesh;
  readonly bounds: THREE.Box3;

  /** The element and the own color of every part of the mesh. */
  #parts: { element: number; color: THREE.Color }[];
  #colorBy?: (id: string) => THREE.ColorRepresentation | undefined;
  #selected = new Set<string>();

  constructor({ parts, matrix }: ModelData) {
    const elements = new Map<string, number>();
    const toCrs = new THREE.Matrix4();
    if (matrix) {
      toCrs.fromArray(matrix);
    }
    const placed = parts.flatMap(({ id, positions, indices, color, matrix }) => {
      const count = indices?.length ?? positions.length / 3;
      if (count % 3 || positions.length % 3) {
        throw new Error(`The positions or indices of ${id} aren't whole triangles`);
      }
      if (!elements.has(id)) {
        elements.set(id, elements.size);
      }
      const toModel = new THREE.Matrix4();
      if (matrix) {
        toModel.fromArray(matrix);
      }
      const part = {
        positions,
        indices,
        element: elements.get(id)!,
        color: new THREE.Color(color ?? GREY).convertSRGBToLinear(),
        matrix: toModel.premultiply(toCrs),
      };
      return count ? [part] : [];
    });
    this.ids = [...elements.keys()];
    this.#parts = placed.map(({ element, color }) => ({ element, color }));
    this.mesh = new PartsMesh(
      placed,
      new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }),
    );
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.bounds = this.mesh.bounds;
    this.#paint();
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

  /** Shows only the elements that `isShown` is true for, or all of them without it. */
  filter(isShown?: (id: string) => boolean): void {
    const shown = this.ids.map((id) => isShown?.(id) ?? true);
    this.#parts.forEach(({ element }, part) => this.mesh.showPart(part, shown[element]));
  }

  /** The id of the element that the ray hits first, and where. */
  pick(ray: THREE.Raycaster): { id: string; point: THREE.Vector3; distance: number } | undefined {
    const [hit] = ray.intersectObject(this.mesh, false);
    return (
      hit && {
        id: this.ids[this.#parts[hit.instanceId!].element],
        point: hit.point,
        distance: hit.distance,
      }
    );
  }

  /** The sphere around an element, in the CRS. */
  sphereOf(id: string): THREE.Sphere | undefined {
    const element = this.ids.indexOf(id);
    return this.#parts
      .flatMap((part, i) => (part.element === element ? [this.mesh.sphereOf(i)] : []))
      .reduce<THREE.Sphere | undefined>((all, sphere) => all?.union(sphere) ?? sphere, undefined);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
  }

  #paint(): void {
    const colors = this.ids.map((id) => {
      const color = this.#selected.has(id) ? SELECTED : this.#colorBy?.(id);
      return color === undefined ? undefined : new THREE.Color(color).convertSRGBToLinear();
    });
    this.#parts.forEach(({ element, color }, part) => {
      this.mesh.setPartColor(part, colors[element] ?? color);
    });
  }
}
