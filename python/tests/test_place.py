import numpy as np
import pyproj
import pytest
from bimpolars import engineering_crs, georeferenced_bim_crs

from kijkdoos._place import place

BOX = np.array([[0.0, 0, -5000], [40_000, 0, 0], [40_000, 20_000, 70_000], [0, 20_000, 0]])


def test_a_georeferenced_model_keeps_its_size_and_direction() -> None:
    crs = georeferenced_bim_crs("EPSG:7415", 160_071.5, 384_156.5, 18.625, 30, unit="millimetre")
    points, where = place(BOX, crs)
    assert where is not None and where.in_rd_new
    assert (where.lon, where.lat) == pytest.approx((5.4603, 51.4467), abs=2e-4)
    assert where.ground == pytest.approx(18.625)
    assert points[:, 2] == pytest.approx([13.625, 18.625, 88.625, 18.625])
    east, north = points[1, :2] - points[0, :2]
    assert np.hypot(east, north) == pytest.approx(40, abs=0.01)
    # 30 degrees from RD New's grid, which is turned 0.06 degrees from true north there
    assert np.degrees(np.arctan2(north, east)) == pytest.approx(30, abs=0.1)


def test_a_model_in_a_projected_crs_stands_on_its_lowest_point() -> None:
    points, where = place(BOX / 1000 + [160_071.5, 384_156.5, 20], pyproj.CRS("EPSG:7415"))
    assert where is not None and where.ground == pytest.approx(15)
    assert np.abs(points[:, :2]).max() < 25


def test_a_model_without_a_place_is_in_metres_around_its_middle() -> None:
    points, where = place(BOX, pyproj.CRS(engineering_crs("Model", unit="millimetre")))
    assert where is None
    assert points.min(axis=0) == pytest.approx([-20, -10, -5])
