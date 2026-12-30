# kijkdoos

A good-looking 3D viewer for georeferenced BIM in Python notebooks, on a map with terrain and 3D Tiles.

[![The structure of Sixty5 in Eindhoven among the buildings of the 3D BAG, beside a map with the footprint of the selected floor](https://raw.githubusercontent.com/bedrock-engineer/kijkdoos/main/docs/images/sixty5.webp)](https://bedrock-engineer.github.io/kijkdoos/)

## Installation

```sh
pip install kijkdoos
```

## Usage

In a [marimo](https://marimo.io) notebook, with a glb file:

```python
import kijkdoos
import marimo as mo

viewer = mo.ui.anywidget(kijkdoos.Viewer("model.glb", crs="EPSG:7415"))
viewer
```

A glb has no CRS and no ids of its own. Its x, y and z are metres to the east, up, and to the south, and the names of its nodes are the ids.

It also takes a polars DataFrame that has the columns `id` and `mesh`, such as from [bimpolars](https://github.com/bedrock-engineer/bimpolars). The CRS then comes from the mesh column:

```python
viewer = mo.ui.anywidget(kijkdoos.Viewer(elements, color_by="class"))
```

In another cell, `viewer.selection` has the rows of the elements you click. Shift-click selects several.

Soil and piles are below the ground. `Viewer(soil, ground_opacity=0, replaces_buildings=False)` leaves the ground out and keeps the buildings that stand on the soil. `viewer.widget.filter = pl.col("class") != "Sand"` hides elements, and `colors` sets the color of each value of `color_by`.

[Source, example and more on GitHub](https://github.com/bedrock-engineer/kijkdoos)

---

Made by [Bedrock.engineer](https://bedrock.engineer). Questions or ideas? [Open an issue](https://github.com/bedrock-engineer/kijkdoos/issues). Licensed under Apache-2.0.
