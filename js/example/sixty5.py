# /// script
# requires-python = ">=3.12"
# dependencies = ["bimpolars[ifc]", "shapely"]
#
# [tool.uv.sources]
# bimpolars = { git = "https://github.com/bedrock-engineer/bimpolars", rev = "8d58a51d434580ee6eeb3a2dd701cdc071b52495" }
# ///
"""Writes the example's data into public/: `uv run example/sixty5.py`.

The model is the structure of Sixty5, a building at Strijp-S in Eindhoven.
"""

import json
import math
from pathlib import Path

import numpy as np
import polars as pl
import pyproj
import shapely
from bimpolars import data, read_ifc, simple_features
from bimpolars.geobim import georeferenced_bim_crs, set_crs, with_geog
from bimpolars.geometry import geometries
from bimpolars.gltf import EXCLUDED_CLASSES, _geometry

# Sixty5's place in RD New and NAP, as its architects gave it, and NLGEO2018's height there
ORIGIN = [160_071.5, 384_156.5, 18.625]
ANGLE = math.atan2(-0.7700680491484481, 0.6379617540893054)
GEOID_HEIGHT = 43.919

model = read_ifc(data.fetch(data.SIXTY5_STRUCTURAL))
elements = model.frame
storeys = elements.filter(pl.col("class") == "IfcBuildingStorey").select(
    container="id", storey="name", level="elevation"
)
elements = elements.filter(
    pl.col("mesh").is_not_null() & ~pl.col("class").cast(pl.String).is_in(EXCLUDED_CLASSES)
).join(storeys, on="container", how="left", maintain_order="left")

vertices, faces, materials, face_material = _geometry(elements["mesh"], 0.001)
counts = (elements["mesh"].struct.field("faces").list.len() // 3).to_numpy()
colors = np.array([rgba[:3] for _, rgba in materials])[face_material]

# The outline of the floors, to leave the building itself out of the 3D BAG
is_floor = elements["class"].cast(pl.String).is_in(["IfcSlab", "IfcFooting"]).to_numpy()
floors = shapely.polygons(vertices[faces[np.repeat(is_floor, counts)]][:, :, :2])
floors = shapely.buffer(floors[shapely.area(floors) > 1e-6], 0.05)
outline = max(shapely.get_parts(shapely.union_all(floors)), key=shapely.area).simplify(0.1)

cos, sin, (x, y, z) = math.cos(ANGLE), math.sin(ANGLE), ORIGIN
properties = elements.select(
    "id", "name", pl.col("class").cast(pl.String), "storey", pl.col("level") / 1000
)
out = Path(__file__).parent / "public"
out.mkdir(exist_ok=True)
(out / "sixty5.bin").write_bytes(
    vertices[faces].astype("<f4").tobytes() + (colors * 255).round().astype("u1").tobytes()
)
(out / "sixty5.json").write_text(
    json.dumps(
        {
            "center": ORIGIN,
            "geoidHeight": GEOID_HEIGHT,
            "matrix": [cos, sin, 0, 0, -sin, cos, 0, 0, 0, 0, 1, 0, x, y, z, 1],
            "triangleCounts": counts.tolist(),
            "outline": [
                [x + cos * u - sin * v, y + sin * u + cos * v] for u, v in outline.exterior.coords
            ],
            "properties": properties.to_dict(as_series=False),
        }
    )
)

# The footprints in longitude and latitude, for the map beside the viewer
pyproj.network.set_network_enabled(True)  # downloads the grids from RD New to WGS 84
crs = georeferenced_bim_crs("EPSG:7415", *ORIGIN, math.degrees(ANGLE), unit=model, name="Sixty5")
geog = with_geog(simple_features(set_crs(model, crs))).frame
geog = elements.select("id", "storey").join(geog.select("id", "geog"), on="id")
shapes = shapely.set_precision(shapely.force_2d(geometries(geog["geog"])), 1e-8)


def feature(shape: shapely.Geometry, **properties: str | None) -> dict:
    return {
        "type": "Feature",
        "properties": properties,
        "geometry": shapely.geometry.mapping(shape),
    }


footprints = [
    feature(shape, **row)
    for row, shape in zip(geog.select("id", "storey").to_dicts(), shapes, strict=True)
    if not shape.is_empty
]
for name, features in {
    "footprints": footprints,
    "outline": [feature(shapely.union_all(shapes))],
}.items():
    collection = {"type": "FeatureCollection", "features": features}
    (out / f"sixty5-{name}.geojson").write_text(json.dumps(collection))
