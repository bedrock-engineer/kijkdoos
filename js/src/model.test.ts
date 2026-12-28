import { Vector3 } from "three";
import { expect, test } from "vitest";
import { readGlb } from "./glb";
import { Model } from "./model";

const POSITIONS = new Float32Array([0, 0, 0, 1, 0, 0, 1, 2, 0, 0, 2, 0]);
const INDICES = new Uint16Array([0, 1, 2, 0, 2, 3]);

test("parts with the same id are one element, and can share a shape", () => {
  const model = new Model({
    parts: [
      { id: "door", positions: POSITIONS, indices: INDICES, color: "#ff0000" },
      { id: "wall", positions: POSITIONS, indices: INDICES },
      { id: "door", positions: POSITIONS.slice(0, 9), color: "#0000ff" },
    ],
  });
  expect(model.ids).toEqual(["door", "wall"]);
  const { element, color } = model.mesh.geometry.attributes;
  expect([element.getX(0), element.getX(6), element.getX(12)]).toEqual([0, 1, 0]);
  expect([color.getX(0), color.getZ(12)]).toEqual([1, 1]);
});

test("a part far from the origin keeps its size", () => {
  const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 160071.503, 384156.507, 18.625, 1];
  const { mesh } = new Model({
    parts: [{ id: "a", positions: POSITIONS, indices: INDICES, matrix }],
  });
  const corner = new Vector3().fromBufferAttribute(mesh.geometry.attributes.position, 2);
  expect(corner.toArray()).toEqual([1, 2, 0]);
  expect(mesh.position.toArray()).toEqual([160071.503, 384156.507, 18.625]);
});

test("a glb has its nodes as elements, with z up", async () => {
  const model = new Model(await readGlb(glb()));
  // three.js itself makes 0$a_b and 0$a_b_1 of these
  expect(model.ids).toEqual(["0$a.b", "0$a b"]);
  const { min, max } = model.bounds;
  expect([...min.toArray(), ...max.toArray()]).toEqual([5, -30, 7, 16, -30, 9]);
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
