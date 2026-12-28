"""Writing and reading glb, the binary form of glTF: the shape in which models go to the browser."""

from __future__ import annotations

import json
import struct
from dataclasses import dataclass
from itertools import product
from typing import Any

import numpy as np
import numpy.typing as npt
import polars as pl

Array = npt.NDArray[np.float64]

Z_UP = np.array([[1.0, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]])
"""From glTF's axes, with y up, to those of a CRS, with z up."""

_FLOAT, _UINT32 = 5126, 5125
_ARRAY_BUFFER, _ELEMENT_ARRAY_BUFFER = 34962, 34963


def write_glb(ids: list[str], mesh: pl.Series, units: tuple[float, float, float]) -> bytes:
    """A glb with a node per element, named after its id. Equal shapes are stored once.

    ``mesh`` has the fields of a glTF node and mesh: ``matrix``, from metres with y up to the CRS
    with z up, and ``primitives``. ``units`` are the metres in a unit of each axis of the CRS.
    """
    nodes = pl.DataFrame({"id": ids, "mesh": mesh}).unnest("mesh")
    shapes = nodes.group_by("primitives", maintain_order=True).agg("id", "matrix")
    nodes = shapes.with_row_index("shape").select("shape", "id", "matrix").explode("id", "matrix")
    primitives = (shapes.select("primitives").with_row_index("shape").explode("primitives")).unnest(
        "primitives"
    )
    materials = primitives.select("material").unique(maintain_order=True)
    primitives = primitives.join(
        materials.with_row_index("material_index"),
        on="material",
        nulls_equal=True,
        maintain_order="left",
    )

    positions = primitives["positions"].explode().to_numpy().reshape(-1, 3).astype("<f4")
    indices = primitives["indices"].explode().to_numpy().astype("<u4")
    position_counts = primitives["positions"].list.len().to_numpy().astype(np.int64)
    index_counts = primitives["indices"].list.len().to_numpy().astype(np.int64)
    first_position = np.cumsum(position_counts) - position_counts
    first_index = np.cumsum(index_counts) - index_counts
    lowest = np.minimum.reduceat(positions, first_position).tolist()
    highest = np.maximum.reduceat(positions, first_position).tolist()

    accessors: list[dict[str, Any]] = []
    meshes: list[dict[str, Any]] = [{"primitives": []} for _ in range(shapes.height)]
    for i, (shape, material) in enumerate(primitives.select("shape", "material_index").rows()):
        accessors += [
            {
                "bufferView": 0,
                "byteOffset": 12 * int(first_position[i]),
                "componentType": _FLOAT,
                "count": int(position_counts[i]),
                "type": "VEC3",
                "min": lowest[i],
                "max": highest[i],
            },
            {
                "bufferView": 1,
                "byteOffset": 4 * int(first_index[i]),
                "componentType": _UINT32,
                "count": int(index_counts[i]),
                "type": "SCALAR",
            },
        ]
        meshes[shape]["primitives"].append(
            {"attributes": {"POSITION": 2 * i}, "indices": 2 * i + 1, "material": material}
        )

    to_gltf = np.linalg.inv(Z_UP) @ np.diag([*units, 1.0])
    matrices = nodes["matrix"].to_numpy().reshape(-1, 4, 4) @ to_gltf.T  # column by column
    gltf = {
        "asset": {"version": "2.0", "generator": "kijkdoos"},
        "scene": 0,
        "scenes": [{"nodes": list(range(nodes.height))}],
        "nodes": [
            {"name": name, "mesh": shape, "matrix": matrix}
            for name, shape, matrix in zip(
                nodes["id"], nodes["shape"], matrices.reshape(-1, 16).tolist(), strict=True
            )
        ],
        "meshes": meshes,
        "materials": [_material(material) for material in materials["material"]],
        "accessors": accessors,
        "bufferViews": [
            {"buffer": 0, "byteLength": positions.nbytes, "target": _ARRAY_BUFFER},
            {
                "buffer": 0,
                "byteOffset": positions.nbytes,
                "byteLength": indices.nbytes,
                "target": _ELEMENT_ARRAY_BUFFER,
            },
        ],
        "buffers": [{"byteLength": positions.nbytes + indices.nbytes}],
    }
    header = json.dumps(gltf, separators=(",", ":"), allow_nan=False).encode()
    header += b" " * (-len(header) % 4)
    body = positions.tobytes() + indices.tobytes()
    return b"".join(
        [
            struct.pack("<4sII", b"glTF", 2, 28 + len(header) + len(body)),
            struct.pack("<I4s", len(header), b"JSON"),
            header,
            struct.pack("<I4s", len(body), b"BIN\0"),
            body,
        ]
    )


@dataclass(frozen=True)
class Glb:
    """What the widget has to know of a glb: which elements it has, and where."""

    data: bytes
    ids: list[str]
    """The id of each mesh: the name of its node, or of the nearest node with a name above it."""
    corners: Array
    """The corners of the box around each mesh, ``(n, 8, 3)``, in metres with z up."""


def read_glb(data: bytes) -> Glb:
    magic, version, _, length, kind = struct.unpack_from("<4sIII4s", data)
    if magic != b"glTF" or version != 2 or kind != b"JSON":
        raise ValueError("This isn't a glb file with glTF 2.0")
    gltf = json.loads(data[20 : 20 + length])
    nodes = gltf.get("nodes", [])
    ids: list[str] = []
    boxes: list[Array] = []
    matrices: list[Array] = []
    todo: list[tuple[int, Array, str]] = [
        (node, Z_UP, "") for node in gltf["scenes"][gltf.get("scene", 0)].get("nodes", [])
    ]
    while todo:
        index, parent, name = todo.pop()
        node = nodes[index]
        matrix = parent @ _matrix(node)
        name = node.get("name", name)
        todo += [(child, matrix, name) for child in node.get("children", [])]
        if "mesh" in node:
            positions = [
                gltf["accessors"][primitive["attributes"]["POSITION"]]
                for primitive in gltf["meshes"][node["mesh"]]["primitives"]
            ]
            low = np.min([accessor["min"] for accessor in positions], axis=0)
            high = np.max([accessor["max"] for accessor in positions], axis=0)
            ids.append(name)
            boxes.append(np.array([*product(*zip(low, high, strict=True))]))
            matrices.append(matrix)
    if not ids:
        raise ValueError("The glb has no meshes")
    placed = np.array(matrices)
    corners = np.array(boxes) @ placed[:, :3, :3].transpose(0, 2, 1) + placed[:, None, :3, 3]
    return Glb(data, ids, corners)


def _matrix(node: dict[str, Any]) -> Array:
    if "matrix" in node:
        return np.array(node["matrix"], dtype=np.float64).reshape(4, 4).T
    x, y, z, w = node.get("rotation", (0, 0, 0, 1))
    rotation = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]
    matrix = np.eye(4)
    matrix[:3, :3] = np.array(rotation) * node.get("scale", (1, 1, 1))
    matrix[:3, 3] = node.get("translation", (0, 0, 0))
    return matrix


def _material(material: dict[str, Any] | None) -> dict[str, Any]:
    material = material or {}
    pbr = {
        "baseColorFactor": material.get("base_color"),
        "metallicFactor": material.get("metallic"),
        "roughnessFactor": material.get("roughness"),
    }
    result = {
        "name": material.get("name"),
        "pbrMetallicRoughness": {key: value for key, value in pbr.items() if value is not None},
        "doubleSided": material.get("double_sided"),
    }
    return {key: value for key, value in result.items() if value is not None}
