import { Box3, Color, Matrix4, Raycaster, Vector3 } from "three";
import { expect, test } from "vitest";
import { readGlb } from "./glb";
import { Model } from "./model";

const POSITIONS = new Float32Array([0, 0, 0, 1, 0, 0, 1, 2, 0, 0, 2, 0]);
const INDICES = new Uint16Array([0, 1, 2, 0, 2, 3]);

const RECTANGLE = { positions: POSITIONS, indices: INDICES };
const TURNED = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1];

/** A ray straight down at a place. */
const above = (x: number, y: number) =>
  new Raycaster(new Vector3(x, y, 100), new Vector3(0, 0, -1));

/** The color and the element's number of a block of triangles. */
const blockAt = ({ mesh }: Model, i: number) => [
  ...mesh.getColorAt(i, new Color()).toArray(),
  mesh.geometry.getAttribute("block").getZ(i),
];

test("parts with the same id are one element", () => {
  const model = new Model({
    parts: [
      { id: "door", ...RECTANGLE, color: "#ff0000" },
      { id: "wall", ...RECTANGLE },
      { id: "door", positions: POSITIONS.slice(0, 9), color: "#0000ff" },
    ],
  });
  expect(model.ids).toEqual(["door", "wall"]);
  expect(blockAt(model, 0)).toEqual([1, 0, 0, 0]);
  expect(blockAt(model, 1)[3]).toBe(1);
  expect(blockAt(model, 2)).toEqual([0, 0, 1, 0]);
  model.colorBy((id) => (id === "door" ? "#00ff00" : undefined));
  expect([blockAt(model, 0), blockAt(model, 2)]).toEqual([
    [0, 1, 0, 0],
    [0, 1, 0, 0],
  ]);
  model.colorBy();
  expect(blockAt(model, 0)).toEqual([1, 0, 0, 0]);
});

test("parts that share a shape are drawn from one copy, each at its own place", () => {
  const model = new Model({
    parts: [
      { id: "a", ...RECTANGLE },
      { id: "b", ...RECTANGLE, matrix: TURNED },
    ],
  });
  const { array } = model.mesh.geometry.getAttribute("block");
  expect([...array]).toEqual([0, 5, 0, 0, 5, 1]);
  expect(model.bounds).toEqual(new Box3(new Vector3(0, 0, 0), new Vector3(10, 2, 0)));
  // Without this Giro3D cuts off what is close to the camera
  expect(model.mesh.geometry.boundingSphere?.radius).toBeCloseTo(Math.hypot(5, 1));
  expect(model.pick(above(0.5, 1.5))).toMatchObject({ id: "a", distance: 100 });
  expect(model.pick(above(8.5, 0.5))).toMatchObject({ id: "b", distance: 100 });
  expect(model.pick(above(5, 0.5))).toBeUndefined();
});

test("the sphere around an element is around all its parts", () => {
  const model = new Model({
    parts: [
      { id: "a", ...RECTANGLE },
      { id: "b", ...RECTANGLE },
      { id: "a", ...RECTANGLE, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1] },
    ],
  });
  const { center, radius } = model.sphereOf("a")!;
  expect(center.distanceTo(new Vector3(5.5, 1, 0))).toBeCloseTo(0);
  expect(radius).toBeCloseTo(5 + Math.hypot(0.5, 1));
  expect(model.sphereOf("c")).toBeUndefined();
});

test("an element that is filtered out isn't drawn or picked", () => {
  const model = new Model({
    parts: [
      { id: "a", ...RECTANGLE },
      { id: "b", ...RECTANGLE, matrix: TURNED },
    ],
  });
  const matrixAt = (i: number) => {
    const matrix = new Matrix4();
    model.mesh.getMatrixAt(i, matrix);
    return matrix;
  };
  const before = matrixAt(0);
  model.filter((id) => id !== "a");
  expect(matrixAt(0).determinant()).toBe(0);
  expect(model.pick(above(0.5, 1.5))).toBeUndefined();
  expect(model.pick(above(8.5, 0.5))?.id).toBe("b");
  model.filter();
  expect(matrixAt(0)).toEqual(before);
  expect(model.pick(above(0.5, 1.5))?.id).toBe("a");
});

test("a shape with many triangles is drawn in blocks", () => {
  const triangles = Array.from({ length: 20 }, () => [0, 1, 2]).flat();
  const { mesh } = new Model({ parts: [{ id: "a", positions: POSITIONS, indices: triangles }] });
  expect([...mesh.geometry.getAttribute("block").array]).toEqual([0, 47, 0, 48, 11, 0]);
});

test("a model without triangles is empty", () => {
  const model = new Model({ parts: [{ id: "a", positions: [] }] });
  expect(model.ids).toEqual(["a"]);
  expect(model.bounds.isEmpty()).toBe(true);
  expect(model.pick(above(0, 0))).toBeUndefined();
});

test("a part far from the origin keeps its size", () => {
  const [x, y, z] = [160071.503, 384156.507, 18.625];
  const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const far = Array.from(POSITIONS, (value, i) => value + [x, y, z][i % 3]);
  for (const part of [
    { id: "a", ...RECTANGLE, matrix },
    { id: "a", positions: far, indices: INDICES },
  ]) {
    const { mesh, bounds } = new Model({ parts: [part] });
    expect(mesh.position.toArray()).toEqual([x, y, z]);
    const size = bounds.getSize(new Vector3());
    expect([size.x, size.y]).toEqual([expect.closeTo(1, 6), expect.closeTo(2, 6)]);
  }
});

test("a glb has its nodes as elements, with z up", async () => {
  const model = new Model(await readGlb(glb()));
  // three.js itself makes 0$a_b and 0$a_b_1 of these
  expect(model.ids).toEqual(["0$a.b", "0$a b"]);
  const { min, max } = model.bounds;
  expect([...min.toArray(), ...max.toArray()]).toEqual([5, -30, 7, 16, -30, 9]);
  // The second one is drawn from the same corners
  expect(model.mesh.geometry.getAttribute("block").getX(1)).toBe(0);
});

/** Two nodes with the same rectangle, which stands up. */
function glb(): ArrayBuffer {
  const header = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { translation: [5, 7, 30], children: [1, 2] },
      { name: "0$a.b", mesh: 0 },
      { name: "0$a b", mesh: 0, translation: [10, 0, 0] },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 4,
        type: "VEC3",
        min: [0, 0, 0],
        max: [1, 2, 0],
      },
      { bufferView: 1, componentType: 5123, count: 6, type: "SCALAR" },
    ],
    bufferViews: [
      { buffer: 0, byteLength: 48 },
      { buffer: 0, byteOffset: 48, byteLength: 12 },
    ],
    buffers: [{ byteLength: 60 }],
  };
  let json = JSON.stringify(header);
  json += " ".repeat((4 - (json.length % 4)) % 4);
  const result = new ArrayBuffer(28 + json.length + 60);
  const numbers = [0x46546c67, 2, result.byteLength, json.length, 0x4e4f534a];
  new Uint32Array(result, 0, 5).set(numbers);
  new Uint8Array(result, 20).set(new TextEncoder().encode(json));
  new Uint32Array(result, 20 + json.length, 2).set([60, 0x004e4942]);
  new Float32Array(result, 28 + json.length, 12).set(POSITIONS);
  new Uint16Array(result, 76 + json.length, 6).set(INDICES);
  return result;
}
