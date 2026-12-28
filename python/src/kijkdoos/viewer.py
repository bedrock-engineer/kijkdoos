"""The widget."""

from __future__ import annotations

import gzip
import warnings
from pathlib import Path
from typing import Any

import anywidget
import polars as pl
import traitlets
from bimpolars import BimDataFrame
from bimpolars.gltf import EXCLUDED_CLASSES

from kijkdoos._colors import colors_of
from kijkdoos._place import Place, place
from kijkdoos._triangles import outline, triangles


class Viewer(anywidget.AnyWidget):
    """Shows a BimDataFrame in 3D, at its place on the map.

    Click an element to select it, and shift-click to select several. In marimo, wrap the viewer
    in ``mo.ui.anywidget`` and use ``viewer.selection`` in another cell, which then runs again
    after every click.

    A model in RD New gets PDOK's map and the 3D BAG around it, and elsewhere the map is
    OpenStreetMap. A model that isn't georeferenced is shown on its own: place it with
    ``bimpolars.set_crs`` first.

    Args:
        bimdf (BimDataFrame): The elements. Those with a mesh are drawn, except openings.
        color_by (str | pl.Expr | None): The column or polars expression to color the elements by.
            Without it they have the colors of their materials.
        map (bool): Whether to show the map.
        terrain (bool): Whether the ground has the height of the terrain. It is flat otherwise.
        buildings (bool): Whether to show the buildings around it, which only the Netherlands has.
        height (int): The height of the viewer in pixels.
    """

    _esm = Path(__file__).parent / "static" / "widget.js"

    selected = traitlets.List(traitlets.Unicode()).tag(sync=True)
    height = traitlets.Int(600).tag(sync=True)
    _geometry = traitlets.Bytes().tag(sync=True)
    _ids = traitlets.List(traitlets.Unicode()).tag(sync=True)
    _scene = traitlets.Dict().tag(sync=True)
    _colors = traitlets.List(traitlets.Unicode(allow_none=True)).tag(sync=True)
    _legend: Any = traitlets.Dict(None, allow_none=True).tag(sync=True)

    def __init__(
        self,
        bimdf: BimDataFrame,
        *,
        color_by: str | pl.Expr | None = None,
        map: bool = True,
        terrain: bool = True,
        buildings: bool = True,
        height: int = 600,
    ) -> None:
        is_opening = pl.col("class").cast(pl.String).is_in(EXCLUDED_CLASSES).fill_null(False)
        self._bimdf = bimdf
        self._drawn = bimdf.frame.filter(pl.col("mesh").is_not_null() & ~is_opening)
        if self._drawn.is_empty():
            raise ValueError("The BimDataFrame has no elements with a mesh to show")
        shapes = triangles(self._drawn["mesh"])
        points, where = place(shapes.vertices, bimdf.crs)
        scene = _scene(where, float(points[:, 2].min()), map=map, terrain=terrain)
        if where and where.in_rd_new and buildings:
            if where.geoid_height is None:
                warnings.warn(
                    "The buildings around the model are left out: PROJ can't download the grid "
                    "with the height of NAP from cdn.proj.org",
                    stacklevel=2,
                )
            else:
                scene["buildings"] = [outline(points, shapes.vertex_counts)]
        super().__init__(
            height=height,
            _ids=self._drawn["id"].to_list(),
            _scene=scene,
            _geometry=gzip.compress(
                shapes.face_counts.astype("<u4").tobytes()
                + points[shapes.faces].astype("<f4").tobytes()
                + shapes.colors.tobytes(),
                compresslevel=5,
            ),
        )
        self.color_by = color_by

    @property
    def selection(self) -> BimDataFrame:
        """The rows of the selected elements."""
        rows = self._bimdf.frame.filter(pl.col("id").is_in(self.selected))
        return self._bimdf.with_frame(rows)

    @property
    def color_by(self) -> str | pl.Expr | None:
        """The column or expression that the elements are colored by. Change it at any time."""
        return self._color_by

    @color_by.setter
    def color_by(self, color_by: str | pl.Expr | None) -> None:
        self._color_by = color_by
        if color_by is None:
            self._colors = []
            self._legend = None
            return
        values = self._drawn.select(color_by).to_series()
        self._colors, items = colors_of(values)
        self._legend = {"title": values.name, "items": items}


def _scene(where: Place | None, lowest: float, *, map: bool, terrain: bool) -> dict[str, Any]:
    if where is None:
        where = Place(0, 0, lowest, 0, in_rd_new=False)
        map = terrain = False
    return {
        # Every place its own code: Giro3D keeps the first definition of a code
        "crs": {"code": f"kijkdoos:{where.lon},{where.lat}", "proj4": where.proj4},
        "center": [0, 0, where.ground],
        "geoidHeight": where.geoid_height or 0,
        "map": ("pdok" if where.in_rd_new else "openstreetmap") if map else None,
        "terrain": terrain,
        "buildings": None,
    }
