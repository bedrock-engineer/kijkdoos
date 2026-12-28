"""Where a model is on earth."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any

import numpy as np
import numpy.typing as npt
import pyproj
import pyproj.network as network
from pyproj.crs import CompoundCRS
from pyproj.exceptions import ProjError

Array = npt.NDArray[np.float64]


@dataclass(frozen=True)
class Place:
    """The middle of a model on earth.

    The viewer draws in metres east and north of it, so that the coordinates are small and a
    metre is a metre, wherever the model is.
    """

    lon: float
    lat: float
    ground: float
    """The height of the model's zero level, or else of its lowest point."""
    geoid_height: float | None
    """The height of sea level above the ellipsoid, or None if PROJ can't get the grid for it."""
    in_rd_new: bool

    @property
    def proj4(self) -> str:
        return (
            f"+proj=tmerc +lat_0={self.lat} +lon_0={self.lon} +k=1 +x_0=0 +y_0=0 "
            "+datum=WGS84 +units=m +no_defs +type=crs"
        )


def place(points: Array, crs: pyproj.CRS | None) -> tuple[Array, Place | None]:
    """The matrix that takes a model to metres around its middle, and where that middle is.

    ``points`` are the outer points of the model, in metres along the axes of the CRS. There is no
    place without a CRS that is georeferenced, such as for a model fresh from its IFC file.
    """
    middle = _middle(points)
    if crs is None or any(part.is_engineering for part in (crs, *crs.sub_crs_list)):
        matrix = np.eye(4)
        matrix[:2, 3] = -middle[:2]
        return matrix, None

    if crs.is_geographic or crs.is_geocentric:
        raise ValueError(
            f"A model is in metres along the axes of its CRS, so {crs.name} can't be it"
        )

    base = _base(crs)
    horizontal = (base.sub_crs_list or [base])[0]
    vertical_unit = base.axis_info[-1].unit_conversion_factor if len(base.axis_info) == 3 else 1
    # One matrix fits the whole model: the map projections differ by less than 5 mm over 1 km
    reach = max(10.0, float(np.ptp(points[:, :2], axis=0).max()) / 2)
    zero = np.array([middle[0], middle[1], 0.0])
    steps = zero + reach * np.vstack([np.zeros(3), np.eye(3), -np.eye(3)])
    x, y, z = _transform(crs, base, (steps / units(crs)).T)
    z = z * vertical_unit
    try:
        with _grids():
            lon, lat, middle_lon, middle_lat, geoid_height = _on_earth(base, horizontal, x, y)
    except ProjError:  # no internet: less exact, without the grids
        lon, lat, middle_lon, middle_lat, geoid_height = _on_earth(base, horizontal, x, y)
    result = Place(
        middle_lon,
        middle_lat,
        float(z[0]) if base is not crs else float(z[0] + points[:, 2].min()),
        geoid_height,
        in_rd_new=horizontal.to_epsg() == 28992,
    )
    east, north = _transform("OGC:CRS84", result.proj4, (lon, lat))
    placed = np.column_stack([east, north, z])
    matrix = np.eye(4)
    matrix[:3, :3] = (placed[1:4] - placed[4:7]).T / (2 * reach)
    matrix[:3, 3] = placed[0] - matrix[:3, :3] @ zero
    return matrix, result


def _on_earth(
    base: pyproj.CRS, horizontal: pyproj.CRS, x: Array, y: Array
) -> tuple[Array, Array, float, float, float | None]:
    lon, lat = _transform(horizontal, "OGC:CRS84", (x, y))
    middle_lon, middle_lat = round(float(lon[0]), 7), round(float(lat[0]), 7)
    inverse = pyproj.Transformer.from_crs("OGC:CRS84", horizontal, always_xy=True)
    middle_x, middle_y = inverse.transform(middle_lon, middle_lat)
    return lon, lat, middle_lon, middle_lat, _geoid_height(base, middle_x, middle_y)


def units(crs: pyproj.CRS | None) -> tuple[float, float, float]:
    """How many metres a unit of each axis is."""
    factors = [axis.unit_conversion_factor for axis in crs.axis_info] if crs else [1.0] * 3
    x, y, z = (*factors, 1.0)[:3]
    return x, y, z


def _middle(points: Array) -> Array:
    middle: Array = (points.min(axis=0) + points.max(axis=0)) / 2
    return middle


def _transform(source: Any, target: Any, coordinates: Any) -> Any:
    transformer = pyproj.Transformer.from_crs(source, target, always_xy=True)
    return transformer.transform(*coordinates, errcheck=True)  # type: ignore[call-overload]


def _base(crs: pyproj.CRS) -> pyproj.CRS:
    """The CRS that a georeferenced BIM CRS is derived from, such as RD New with NAP heights."""
    parts = crs.sub_crs_list or [crs]
    # pyproj calls a projected CRS derived too, from its geographic one
    derived = [part.type_name.startswith("Derived") for part in parts]
    if not any(derived):
        return crs
    bases = [
        part.source_crs if is_derived and part.source_crs else part
        for part, is_derived in zip(parts, derived, strict=True)
    ]
    return bases[0] if len(bases) == 1 else CompoundCRS(name="base", components=bases)


def _geoid_height(base: pyproj.CRS, x: float, y: float) -> float | None:
    if not any(part.is_vertical for part in base.sub_crs_list):
        return 0.0  # its heights are above the ellipsoid already
    group = pyproj.transformer.TransformerGroup(base, "OGC:CRS84h", always_xy=True)
    if not group.best_available:
        return None
    height = group.transformers[0].transform(x, y, 0)[2]
    return float(height) if np.isfinite(height) else None


@contextmanager
def _grids() -> Iterator[None]:
    """Lets PROJ download the grids it needs, such as those of RD New and NAP."""
    before = network.is_network_enabled()
    network.set_network_enabled(True)
    try:
        yield
    finally:
        network.set_network_enabled(before)
