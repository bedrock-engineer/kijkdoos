import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import numpy as np
import polars as pl
import pytest

from kijkdoos import Viewer, to_glb
from kijkdoos._glb import read_glb


class WithCrs(pl.datatypes.BaseExtension):
    """A type with a CRS, as bimpolars and GeoArrow have them."""

    def __init__(self, storage: pl.DataType, crs: str) -> None:
        super().__init__("test.mesh", storage, json.dumps({"crs": crs}))


def mesh(x: float, y: float, size: float = 1.0) -> dict[str, Any]:
    """A slab of 1 x 1 x 0.5 m, at a place in a CRS with z up."""
    return {
        "matrix": [float(v) for v in (1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, x, y, 10, 1)],
        "primitives": [
            {
                "positions": [[0.0, 0.0, 0.0], [size, 0.0, 0.0], [size, 0.5, -1.0]],
                "indices": [0, 1, 2],
                "material": {"name": "Concrete", "base_color": [0.5, 0.5, 0.5, 1.0]},
            }
        ],
    }


STORAGE = pl.Struct(
    {
        "matrix": pl.Array(pl.Float64, 16),
        "primitives": pl.List(
            pl.Struct(
                {
                    "positions": pl.List(pl.Array(pl.Float32, 3)),
                    "indices": pl.List(pl.UInt32),
                    "material": pl.Struct(
                        {"name": pl.String, "base_color": pl.Array(pl.Float32, 4)}
                    ),
                }
            )
        ),
    }
)
FRAME = pl.DataFrame(
    {
        "id": ["slab", "same", "wide", "hole", "nothing"],
        "class": ["IfcSlab", "IfcSlab", "IfcWall", "IfcOpeningElement", None],
        "mesh": [mesh(160_000, 384_000), mesh(160_005, 384_000), mesh(0, 0, 3.0), mesh(0, 0), None],
    },
    schema_overrides={"mesh": STORAGE},
)
RD_NEW = FRAME.head(2).with_columns(pl.col("mesh").ext.to(WithCrs(STORAGE, "EPSG:7415")))


def test_a_glb_has_every_element_and_each_shape_once() -> None:
    glb = read_glb(to_glb(FRAME))
    ids = ["slab", "same", "wide"]
    assert sorted(glb.ids) == sorted(ids)
    slab = glb.corners[glb.ids.index("slab")]
    assert slab.min(axis=0) == pytest.approx([160_000, 384_000, 10])
    assert slab.max(axis=0) == pytest.approx([160_001, 384_001, 10.5])
    header = json.loads(glb.data[20 : 20 + int.from_bytes(glb.data[12:16], "little")])
    assert (len(header["nodes"]), len(header["meshes"]), len(header["materials"])) == (3, 2, 1)


def test_a_dataframe_brings_its_place_and_its_rows() -> None:
    viewer = Viewer(RD_NEW, color_by="class", buildings=False)
    assert viewer._scene["map"] == "pdok"
    assert viewer._colors.keys() == {"slab", "same"}
    viewer.selected = ["same"]
    assert viewer.selection.equals(RD_NEW.filter(pl.col("id") == "same"))


def test_a_filter_and_colors_can_change() -> None:
    viewer = Viewer(RD_NEW, buildings=False, filter=pl.col("id") == "slab")
    assert viewer._hidden == ["same"]
    viewer.color_by, viewer.colors = "id", {"same": "#ff0000"}
    assert viewer._colors == {"same": "#ff0000"}
    viewer.filter = None
    assert viewer._hidden == []


def test_only_some_elements_replace_buildings() -> None:
    def outline(replaces_buildings: bool | pl.Expr) -> Any:
        return Viewer(RD_NEW, replaces_buildings=replaces_buildings)._scene["outline"]

    slab, same = (np.array(outline(pl.col("id") == id)[0])[:, 0] for id in ("slab", "same"))
    assert same.min() - slab.min() == pytest.approx(5, abs=0.01)
    assert outline(True) is not None
    assert outline(False) is None


def test_a_glb_takes_a_crs_and_properties(tmp_path: Path) -> None:
    file = tmp_path / "model.glb"
    file.write_bytes(to_glb(RD_NEW))
    properties = pl.DataFrame({"id": ["slab", "same"], "load": [1, 2]})
    viewer = Viewer(file, crs="EPSG:7415", properties=properties, color_by="load", buildings=False)
    assert np.allclose(viewer._scene["matrix"], Viewer(RD_NEW, buildings=False)._scene["matrix"])
    viewer.selected = ["same"]
    assert viewer.selection["load"].to_list() == [2]


def test_a_glb_alone_has_no_place_and_only_ids() -> None:
    viewer = Viewer(to_glb(RD_NEW))
    assert viewer._scene["map"] is None
    viewer.selected = ["slab"]
    assert viewer.selection.to_dict(as_series=False) == {"id": ["slab"]}


def test_it_does_not_import_bimpolars() -> None:
    code = "import kijkdoos, sys; assert 'bimpolars' not in sys.modules"
    subprocess.run([sys.executable, "-c", code], check=True)
