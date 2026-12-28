import numpy as np
import pyproj
import pytest
from bimpolars import engineering_crs, georeferenced_bim_crs

from kijkdoos._place import Array, _grids, place, units

BOX = np.array([[0.0, 0, -5], [40, 0, 0], [40, 20, 70], [0, 20, 0]])


def placed(matrix: Array, points: Array) -> Array:
    return points @ matrix[:3, :3].T + matrix[:3, 3]


def test_a_georeferenced_model_keeps_its_size_and_direction() -> None:
    crs = georeferenced_bim_crs("EPSG:7415", 160_071.5, 384_156.5, 18.625, 30, unit="millimetre")
    matrix, where = place(BOX, crs)
    points = placed(matrix, BOX)
    assert where is not None and where.in_rd_new
    assert (where.lon, where.lat) == pytest.approx((5.4603, 51.4467), abs=2e-4)
    assert where.ground == pytest.approx(18.625)
    assert points[:, 2] == pytest.approx([13.625, 18.625, 88.625, 18.625])
    east, north = points[1, :2] - points[0, :2]
    assert np.hypot(east, north) == pytest.approx(40, abs=0.01)
    # 30 degrees from RD New's grid, which is turned 0.06 degrees from true north there
    assert np.degrees(np.arctan2(north, east)) == pytest.approx(30, abs=0.1)


def test_a_model_in_a_projected_crs_stands_on_its_lowest_point() -> None:
    box = BOX + np.array([160_071.5, 384_156.5, 20])
    matrix, where = place(box, pyproj.CRS("EPSG:7415"))
    assert where is not None and where.ground == pytest.approx(15)
    assert np.abs(placed(matrix, box)[:, :2]).max() < 25


@pytest.mark.parametrize("crs", ["EPSG:7415", "EPSG:25832+7837", "EPSG:6539+6360"])
def test_one_matrix_places_a_square_kilometre(crs: str) -> None:
    start = {"EPSG:7415": (30_000, 380_000), "EPSG:25832+7837": (690_000, 5_335_000)}
    x, y = start.get(crs, (300_000, 65_000))
    points = np.array([[x + i * 500.0, y + j * 500.0, 10] for i in range(3) for j in range(3)])
    metres = pyproj.CRS(crs)
    matrix, where = place(points, metres)
    assert where is not None
    horizontal = metres.sub_crs_list[0]
    local = pyproj.Transformer.from_crs("OGC:CRS84", where.proj4, always_xy=True)
    with _grids():  # as place does, because the grids move everything a little
        lon_lat = pyproj.Transformer.from_crs(horizontal, "OGC:CRS84", always_xy=True)
        exact = np.column_stack(
            local.transform(*lon_lat.transform(*(points / units(metres)).T[:2]))
        )
    assert np.abs(placed(matrix, points)[:, :2] - exact).max() < 0.005


def test_a_model_without_a_place_is_in_metres_around_its_middle() -> None:
    for crs in (None, pyproj.CRS(engineering_crs("Model", unit="millimetre"))):
        matrix, where = place(BOX, crs)
        assert where is None
        assert placed(matrix, BOX).min(axis=0) == pytest.approx([-20, -10, -5])


def test_a_model_needs_a_crs_in_metres() -> None:
    with pytest.raises(ValueError, match="WGS 84"):
        place(BOX, pyproj.CRS("EPSG:4326"))
