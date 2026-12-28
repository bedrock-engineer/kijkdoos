"""The triangles of a BimDataFrame's meshes."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import numpy.typing as npt
import polars as pl
import shapely

GREY = (0.8, 0.8, 0.8, 1.0)


@dataclass(frozen=True)
class Triangles:
    vertices: npt.NDArray[np.float64]
    vertex_counts: npt.NDArray[np.int64]
    """The number of vertices of each element."""
    faces: npt.NDArray[np.int64]
    """Three vertices per triangle, element after element."""
    face_counts: npt.NDArray[np.int64]
    """The number of triangles of each element."""
    colors: npt.NDArray[np.uint8]
    """The sRGB color of each triangle."""


def triangles(mesh: pl.Series) -> Triangles:
    fields = mesh.struct
    vertex_counts = _counts(fields.field("vertices"))
    face_counts = _counts(fields.field("faces"))
    vertices = _values(fields.field("vertices")).reshape(-1, 3).astype(np.float64)
    faces = _values(fields.field("faces")).reshape(-1, 3).astype(np.int64)
    first_vertices = np.cumsum(vertex_counts) - vertex_counts
    faces += np.repeat(first_vertices, face_counts)[:, None]
    styles = fields.field("styles").explode().drop_nulls().struct
    rgba = np.array([color or GREY for color in styles.field("rgba").to_list()]).reshape(-1, 4)
    colors = np.repeat(rgba[:, :3], styles.field("face_count").to_numpy(), axis=0)
    return Triangles(
        vertices, vertex_counts, faces, face_counts, (colors * 255).round().astype(np.uint8)
    )


def outline(points: npt.NDArray[np.float64], counts: npt.NDArray[np.int64]) -> list[list[float]]:
    """The outline of a model seen from above: that of its elements' convex hulls together."""
    elements = shapely.multipoints(points[:, :2], indices=np.repeat(np.arange(len(counts)), counts))
    parts = shapely.get_parts(
        shapely.union_all(shapely.buffer(shapely.convex_hull(elements), 0.05))
    )
    largest = parts[np.argmax(shapely.area(parts))].simplify(0.1)
    return [list(point) for point in largest.exterior.coords]


def _counts(lists: pl.Series) -> npt.NDArray[np.int64]:
    return (lists.list.len() // 3).to_numpy().astype(np.int64)


def _values(lists: pl.Series) -> npt.NDArray[np.float64]:
    return lists.explode().drop_nulls().to_numpy()
