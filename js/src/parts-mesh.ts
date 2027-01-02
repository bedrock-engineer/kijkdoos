import * as THREE from "three";
import type { Part } from "./model";

// How many triangles a block has room for. Larger blocks draw no faster, and what a shape leaves
// empty is work for nothing: a box has 12 triangles.
const BLOCK = 16;
const WIDTH = 4096;
/** Makes every triangle a point, which isn't drawn. */
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * For the vertex shader of whatever draws a `PartsMesh`. The corners of its shapes are in a
 * texture, and every instance is a block of them. Where a shape ends before its last block does,
 * the triangles are empty.
 */
export const CORNERS = /* glsl */ `
  attribute ivec3 block; // the first corner, how many come after it, and the element's number
  uniform highp sampler2D corners;
  int cornerIndex() { return block.x + min(gl_VertexID, block.y); }
  vec3 cornerAt(int i) { return texelFetch(corners, ivec2(i % ${WIDTH}, i / ${WIDTH}), 0).xyz; }`;

// From the triangle where it stands, so that it is right for mirrored and skewed parts too
const FLAT_NORMAL = /* glsl */ `
  int triangle = cornerIndex() / 3 * 3;
  vec3 corner = cornerAt(triangle);
  mat3 turn = mat3(instanceMatrix);
  vec3 transformedNormal = normalize(normalMatrix * cross(
    turn * (cornerAt(triangle + 1) - corner), turn * (cornerAt(triangle + 2) - corner)));`;

/** Corners in the texture, around the first of them. */
interface Shape {
  first: number;
  count: number;
  /** Where the first corner is in the part's own coordinates, which can be large. */
  center: THREE.Vector3;
  sphere: THREE.Sphere;
}

type Triangles = Pick<Part, "positions" | "indices">;

export interface PlacedPart extends Triangles {
  element: number;
  /** From the positions to the CRS. */
  matrix: THREE.Matrix4;
}

/** Draws many parts at once. Parts with the same shape share its triangles on the graphics card. */
export class PartsMesh extends THREE.InstancedMesh<
  THREE.BufferGeometry,
  THREE.MeshStandardMaterial
> {
  readonly bounds: THREE.Box3;

  #corners: THREE.DataTexture;
  /** Per part: its shape, its place in the mesh, its blocks, and whether it is drawn. */
  #parts: { shape: Shape; matrix: THREE.Matrix4; first: number; end: number; shown: boolean }[];

  constructor(parts: PlacedPart[], material: THREE.MeshStandardMaterial) {
    const { shapes, data } = collect(parts);
    let blocks = 0;
    const placed = parts.map((part) => {
      const shape = shapes.get(part.positions)!.get(part.indices)!;
      const first = blocks;
      blocks += Math.ceil(shape.count / 3 / BLOCK);
      return { shape, matrix: part.matrix.clone(), first, end: blocks, shown: true };
    });

    // three.js wants positions and normals, but the shader makes them from the corners
    const empty = new THREE.BufferAttribute(new Float32Array(9 * BLOCK), 3);
    const block = new THREE.InstancedBufferAttribute(new Int32Array(3 * blocks), 3);
    block.gpuType = THREE.IntType;
    const geometry = new THREE.BufferGeometry()
      .setAttribute("position", empty)
      .setAttribute("normal", empty)
      .setAttribute("block", block);
    super(geometry, material, blocks);
    this.#parts = placed;
    this.#corners = new THREE.DataTexture(
      data,
      WIDTH,
      data.length / 4 / WIDTH,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    this.#corners.needsUpdate = true;
    readCorners(material, this.#corners);
    this.customDepthMaterial = readCorners(new THREE.MeshDepthMaterial(), this.#corners);

    // The coordinates of a CRS are too large for float32, so the mesh is around its first corner
    const box = new THREE.Box3();
    const corner = new THREE.Vector3();
    placed.forEach(({ shape, matrix, first, end }, p) => {
      matrix.setPosition(shape.center.clone().applyMatrix4(matrix));
      if (p === 0) {
        this.position.setFromMatrixPosition(matrix);
      }
      corner.setFromMatrixPosition(matrix).sub(this.position);
      matrix.setPosition(corner);
      for (let i = first; i < end; i++) {
        const start = 3 * BLOCK * (i - first);
        const more = Math.min(3 * BLOCK, shape.count - start) - 1;
        block.setXYZ(i, shape.first + start, more, parts[p].element);
        this.setMatrixAt(i, matrix);
      }
      for (let i = shape.first; i < shape.first + shape.count; i++) {
        box.expandByPoint(corner.fromArray(data, 4 * i).applyMatrix4(matrix));
      }
    });
    this.boundingBox = box;
    this.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    // Giro3D looks here for how near and far the camera has to see
    geometry.boundingSphere = this.boundingSphere;
    this.updateMatrixWorld(true);
    this.bounds = box.clone().translate(this.position);
  }

  setPartColor(part: number, color: THREE.Color): void {
    const { first, end } = this.#parts[part];
    for (let i = first; i < end; i++) {
      this.setColorAt(i, color);
    }
    if (this.instanceColor) {
      this.instanceColor.needsUpdate = true;
    }
  }

  /** The sphere around a part, in the CRS. */
  sphereOf(part: number): THREE.Sphere {
    const { shape, matrix } = this.#parts[part];
    return shape.sphere.clone().applyMatrix4(matrix).applyMatrix4(this.matrixWorld);
  }

  showPart(part: number, shown: boolean): void {
    const { matrix, first, end, shown: before } = this.#parts[part];
    if (shown === before) {
      return;
    }
    this.#parts[part].shown = shown;
    for (let i = first; i < end; i++) {
      this.setMatrixAt(i, shown ? matrix : NOWHERE); // for every material that draws the mesh
    }
    this.instanceMatrix.needsUpdate = true;
  }

  /** The look draws with materials of its own, which need the corners of the mesh they draw. */
  override onBeforeRender = (
    ...[, , , , material]: Parameters<THREE.Object3D["onBeforeRender"]>
  ): void => {
    if (material instanceof THREE.ShaderMaterial && material.uniforms.corners) {
      material.uniforms.corners.value = this.#corners;
      material.uniformsNeedUpdate = true;
    }
  };

  /** As in three.js, but `instanceId` is the number of the part. */
  override raycast(ray: THREE.Raycaster, hits: THREE.Intersection[]): void {
    const corners = new THREE.InterleavedBuffer(this.#corners.image.data as Float32Array, 4);
    const geometry = new THREE.BufferGeometry().setAttribute(
      "position",
      new THREE.InterleavedBufferAttribute(corners, 3, 0),
    );
    const mesh = new THREE.Mesh(geometry, this.material);
    this.#parts.forEach(({ shape, matrix, shown }, instanceId) => {
      if (!shown) {
        return;
      }
      geometry.setDrawRange(shape.first, shape.count);
      geometry.boundingSphere = shape.sphere;
      mesh.matrixWorld.multiplyMatrices(this.matrixWorld, matrix);
      const found: THREE.Intersection[] = [];
      mesh.raycast(ray, found);
      hits.push(...found.map((hit) => ({ ...hit, object: this, instanceId })));
    });
  }

  override dispose(): this {
    super.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.customDepthMaterial?.dispose();
    this.#corners.dispose();
    return this;
  }
}

/** The different shapes of the parts, and their corners as the pixels of a texture. */
function collect(parts: Triangles[]) {
  const shapes = new Map<Triangles["positions"], Map<Triangles["indices"], Shape>>();
  const found: [Triangles, Shape][] = [];
  let corners = 0;
  for (const { positions, indices } of parts) {
    const sameCorners = shapes.get(positions) ?? new Map<Triangles["indices"], Shape>();
    shapes.set(positions, sameCorners);
    if (!sameCorners.has(indices)) {
      const count = indices?.length ?? positions.length / 3;
      const center = new THREE.Vector3().fromArray(positions, 3 * (indices?.[0] ?? 0));
      const shape = { first: corners, count, center, sphere: new THREE.Sphere() };
      sameCorners.set(indices, shape);
      found.push([{ positions, indices }, shape]);
      corners += count;
    }
  }
  const data = new Float32Array(4 * WIDTH * Math.max(1, Math.ceil(corners / WIDTH)));
  const corner = new THREE.Vector3();
  const box = new THREE.Box3();
  for (const [{ positions, indices }, { first, count, center, sphere }] of found) {
    box.makeEmpty();
    for (let i = 0; i < count; i++) {
      corner.fromArray(positions, 3 * (indices ? indices[i] : i)).sub(center);
      corner.toArray(data, 4 * (first + i));
      box.expandByPoint(corner);
    }
    box.getBoundingSphere(sphere);
  }
  return { shapes, data };
}

/** Lets a material of three.js draw the blocks of a `PartsMesh`. */
function readCorners<M extends THREE.Material>(material: M, corners: THREE.Texture): M {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.corners = { value: corners };
    shader.vertexShader = `${CORNERS}\n${shader.vertexShader}`
      .replace("#include <begin_vertex>", "vec3 transformed = cornerAt(cornerIndex());")
      .replace("#include <defaultnormal_vertex>", FLAT_NORMAL);
  };
  return material;
}
