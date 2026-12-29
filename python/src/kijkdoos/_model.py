"""What the viewer shows: a dataframe with a mesh column, or a glb."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import polars as pl
import pyproj
import shapely

from kijkdoos._glb import Glb, read_glb, write_glb
from kijkdoos._place import units

OPENINGS = ["IfcOpeningElement"]
"""The classes that aren't drawn: their mesh is the hole in a wall."""


def from_frame(frame: pl.DataFrame, crs: pyproj.CRS | None) -> tuple[Glb, pyproj.CRS | None]:
    """The elements with a mesh as a glb, and the CRS, which is that of the column by default."""
    missing = {"id", "mesh"} - set(frame.columns)
    if missing:
        raise ValueError(f"The dataframe has no column {' and no column '.join(sorted(missing))}")
    drawn = pl.col("mesh").is_not_null()
    if "class" in frame.columns:
        drawn &= ~pl.col("class").cast(pl.String).is_in(OPENINGS).fill_null(False)
    rows = frame.lazy().filter(drawn).select(pl.col("id").cast(pl.String), "mesh").collect()
    mesh = rows["mesh"]
    if isinstance(mesh.dtype, pl.datatypes.BaseExtension):
        crs = crs or _crs(mesh.dtype)
        mesh = mesh.ext.storage()
    has_shape = mesh.struct.field("primitives").list.len() > 0
    rows, mesh = rows.filter(has_shape), mesh.filter(has_shape)
    if rows.is_empty():
        raise ValueError("The dataframe has no elements with a mesh to show")
    return read_glb(write_glb(rows["id"].to_list(), mesh, units(crs))), crs


def to_glb(frame: pl.DataFrame) -> bytes:
    """The elements of a DataFrame as a glb, such as for ``addGlb`` in a web page.

    Every element is a node with its id as name. Its x, y and z are metres along the x-axis, up,
    and against the y-axis of the CRS, which isn't in the file itself.
    """
    return from_frame(frame, None)[0].data


def from_file(glb: bytes | str | Path) -> Glb:
    return read_glb(glb if isinstance(glb, bytes) else Path(glb).read_bytes())


def outline(corners: npt.NDArray[np.float64]) -> list[list[float]]:
    """The outline of elements seen from above: that of the boxes around its elements."""
    boxes = shapely.convex_hull(shapely.multipoints(corners[:, :, :2]))
    parts = shapely.get_parts(shapely.union_all(shapely.buffer(boxes, 0.05)))
    largest = parts[np.argmax(shapely.area(parts))].simplify(0.1)
    return [list(point) for point in largest.exterior.coords]


def _crs(dtype: Any) -> pyproj.CRS | None:
    """The CRS in the metadata of an Arrow extension type, where GeoArrow has it too."""
    crs = json.loads(dtype.ext_metadata() or "{}").get("crs")
    return pyproj.CRS.from_user_input(crs) if crs else None
