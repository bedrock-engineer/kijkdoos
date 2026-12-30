"""The widget."""

from __future__ import annotations

import gzip
import warnings
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import anywidget
import polars as pl
import pyproj
import traitlets

from kijkdoos._colors import colors_of
from kijkdoos._model import from_file, from_frame, outline
from kijkdoos._place import Place, place

_ID = pl.col("id").cast(pl.String).alias("_id")


class Viewer(anywidget.AnyWidget):
    """Shows a model in 3D, at its place on the map.

    Click an element to select it, and shift-click to select several. In marimo, wrap the viewer
    in ``mo.ui.anywidget`` and use ``viewer.selection`` in another cell, which then runs again
    after every click.

    A model in RD New gets PDOK's map and the 3D BAG around it, and elsewhere the map is
    OpenStreetMap. A model without a georeferenced CRS is shown on its own.

    Args:
        model (pl.DataFrame | bytes | str | Path): A polars DataFrame with a row per element, or a
            glb file. The DataFrame has the columns ``id`` and ``mesh``: a struct like a glTF node,
            with a ``matrix`` to the CRS and ``primitives``, as bimpolars makes it. In a glb the
            names of the nodes are the ids, and x, y and z are metres to the east, up, and to the
            south.
        crs (Any): The CRS of the model, as pyproj takes it, such as ``"EPSG:7415"``. Without it,
            it is the CRS in the type of the ``mesh`` column, and a glb has no place.
        properties (pl.DataFrame | None): The properties of the elements in a glb, with a column
            ``id``. A DataFrame has them itself.
        color_by (str | pl.Expr | None): The column or polars expression to color the elements by.
            Without it they have the colors of their materials.
        colors (Mapping[Any, str] | None): The color of each value of ``color_by``, such as
            ``{"Sand": "#ffff00"}``, in the order of the legend. Elements with another value have
            the colors of their materials. Without it the viewer picks the colors.
        filter (pl.Expr | None): Which elements to show. Without it, all of them.
        map (bool): Whether to show the map.
        terrain (bool): Whether the ground has the height of the terrain. It is flat otherwise.
        ground_opacity (float): How solid the ground is, from 0 to 1. Make it lower to see soil,
            piles and basements from above.
        buildings (bool): Whether to show the buildings around it, which only the Netherlands has.
        replaces_buildings (bool | pl.Expr): Whether the model stands in place of the buildings
            that are there now, which are then left out. An expression says which elements do:
            a design for a new building does, but the soil below a neighborhood doesn't.
        height (int): The height of the viewer in pixels.
    """

    _esm = Path(__file__).parent / "static" / "widget.js"

    selected = traitlets.List(traitlets.Unicode()).tag(sync=True)
    buildings = traitlets.Bool(True).tag(sync=True)
    ground_opacity = traitlets.Float(1, min=0, max=1).tag(sync=True)
    height = traitlets.Int(600).tag(sync=True)
    _glb = traitlets.Bytes().tag(sync=True)
    _scene = traitlets.Dict().tag(sync=True)
    _hidden: Any = traitlets.List(traitlets.Unicode()).tag(sync=True)
    _colors: Any = traitlets.Dict().tag(sync=True)
    _legend: Any = traitlets.Dict(None, allow_none=True).tag(sync=True)

    def __init__(
        self,
        model: pl.DataFrame | bytes | str | Path,
        *,
        crs: Any = None,
        properties: pl.DataFrame | None = None,
        color_by: str | pl.Expr | None = None,
        colors: Mapping[Any, str] | None = None,
        filter: pl.Expr | None = None,
        map: bool = True,
        terrain: bool = True,
        ground_opacity: float = 1,
        buildings: bool = True,
        replaces_buildings: bool | pl.Expr = True,
        height: int = 600,
    ) -> None:
        crs = None if crs is None else pyproj.CRS.from_user_input(crs)
        if isinstance(model, pl.DataFrame):
            glb, crs = from_frame(model, crs)
            properties = model if properties is None else properties
        elif isinstance(model, bytes | str | Path):
            glb = from_file(model)
        else:
            raise TypeError(f"The model is a polars DataFrame or a glb, not {type(model).__name__}")
        self._ids = pl.DataFrame({"id": glb.ids}).unique(maintain_order=True)
        self._properties = self._ids if properties is None else properties
        matrix, where = place(glb.corners.reshape(-1, 3), crs)
        corners = glb.corners @ matrix[:3, :3].T + matrix[:3, 3]
        scene = _scene(where, float(corners[:, :, 2].min()), map=map, terrain=terrain)
        scene["matrix"] = matrix.T.ravel().tolist()  # column by column
        if where and where.in_rd_new:
            scene["has_buildings"] = where.geoid_height is not None
            if buildings and not scene["has_buildings"]:
                warnings.warn(
                    "The buildings around the model are left out: PROJ can't download the grid "
                    "with the height of NAP from cdn.proj.org",
                    stacklevel=2,
                )
            if isinstance(replaces_buildings, pl.Expr):
                replacing = self._ids_where(replaces_buildings)
                corners = corners[[id in replacing for id in glb.ids]]
            if replaces_buildings is not False and len(corners):
                scene["outline"] = [outline(corners)]
        super().__init__(
            height=height,
            buildings=buildings,
            ground_opacity=ground_opacity,
            _scene=scene,
            _glb=gzip.compress(glb.data, compresslevel=5),
        )
        self._color_by = color_by
        self.colors = colors
        self.filter = filter

    @property
    def selection(self) -> pl.DataFrame:
        """The rows of the selected elements."""
        return self._properties.filter(pl.col("id").cast(pl.String).is_in(self.selected))

    @property
    def color_by(self) -> str | pl.Expr | None:
        """The column or expression that the elements are colored by. Change it at any time."""
        return self._color_by

    @color_by.setter
    def color_by(self, color_by: str | pl.Expr | None) -> None:
        self._color_by = color_by
        self._set_colors()

    @property
    def colors(self) -> Mapping[Any, str] | None:
        """The color of each value of ``color_by``. Change it at any time."""
        return self._colors_by_value

    @colors.setter
    def colors(self, colors: Mapping[Any, str] | None) -> None:
        self._colors_by_value = colors
        self._set_colors()

    @property
    def filter(self) -> pl.Expr | None:
        """Which elements to show. Change it at any time."""
        return self._filter

    @filter.setter
    def filter(self, filter: pl.Expr | None) -> None:
        self._filter = filter
        shown = None if filter is None else self._ids_where(filter)
        self._hidden = [] if shown is None else [id for id in self._ids["id"] if id not in shown]

    def _set_colors(self) -> None:
        color_by = self._color_by
        if color_by is None:
            self._colors = {}
            self._legend = None
            return
        if isinstance(color_by, str):
            color_by = pl.col(color_by)
        ids, values = self._drawn().select(_ID, color_by).collect()
        colors, items = colors_of(values, self._colors_by_value)
        self._colors = {id: color for id, color in zip(ids, colors, strict=True) if color}
        self._legend = {"title": values.name, "items": items}

    def _drawn(self) -> pl.LazyFrame:
        """The rows of the elements with a mesh."""
        return self._properties.lazy().filter(_ID.is_in(self._ids["id"].implode()))

    def _ids_where(self, condition: pl.Expr) -> set[str]:
        return set(self._drawn().filter(condition).select(_ID).collect()["_id"])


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
        "has_buildings": False,
        "outline": None,
    }
