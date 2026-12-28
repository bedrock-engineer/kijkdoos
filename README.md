# kijkdoos

A good-looking 3D viewer for georeferenced geometry and its properties, on a map with terrain and 3D Tiles, for web pages and Python notebooks. A _kijkdoos_ is the Dutch shoebox with a small scene inside that you look into.

[![The structure of Sixty5 in Eindhoven among the buildings of the 3D BAG, beside a map with the footprint of the selected floor](docs/images/sixty5.webp)](https://bedrock-engineer.github.io/kijkdoos/)

[Try it in your browser](https://bedrock-engineer.github.io/kijkdoos/)

## Highlights

- ✨ Looks good without settings: soft light, shadows and thin dark lines
- 🌍 Everything at its real place, with a map, terrain and 3D Tiles
- 🕳️ The camera can go below the ground, to piles and soil
- 🖱️ Click elements to get their ids, and color elements by their properties

## Usage

```ts
import { MAPTERHORN, PDOK_3D_BUILDINGS, PDOK_MAP, RD_NEW, Viewer } from "@bedrock-engineer/kijkdoos";

const viewer = await Viewer.create(document.querySelector("div"), {
  crs: RD_NEW,
  center: [160_071.5, 384_156.5, 18.6],
  geoidHeight: 43.9,
});
await viewer.addGlb(glb);
viewer.on("select", (ids) => console.log(ids));

await viewer.setMap(PDOK_MAP);
await viewer.setTerrain(MAPTERHORN);
await viewer.addTiles(PDOK_3D_BUILDINGS);
```

Without a file, `viewer.addModel({ parts })` takes plain arrays as three.js has them: each part has an `id`, `positions`, and optionally `indices`, a `color` and a `matrix`.

In a [marimo](https://marimo.io) notebook, with a polars DataFrame that has the columns `id` and `mesh`, such as from [bimpolars](https://github.com/bedrock-engineer/bimpolars), or with a glb:

```python
viewer = mo.ui.anywidget(kijkdoos.Viewer(elements, color_by="class"))
viewer = mo.ui.anywidget(kijkdoos.Viewer("model.glb", crs="EPSG:7415"))
```

A glb has no CRS and no ids of its own. Its x, y and z are metres to the east, up, and to the south, and the names of its nodes are the ids.

`viewer.selection` has the rows of the elements you click.

## Installation

```sh
npm install @bedrock-engineer/kijkdoos
pip install kijkdoos
```

To try it with the building Sixty5, you need [pnpm](https://pnpm.io) and [uv](https://docs.astral.sh/uv/). The notebook:

```sh
cd js
pnpm install
pnpm build:widget
cd ../python
uv run marimo edit examples/sixty5.py
```

The web page, in `js` after `pnpm build:widget`:

```sh
uv run example/sixty5.py
pnpm dev
```

## Inspiration

- [Speckle's viewer](https://github.com/specklesystems/speckle-server/tree/main/packages/viewer), for the look, and for the shaders of the lines and the soft shading
- [Giro3D](https://giro3d.org), which draws the map, the terrain and the 3D Tiles
- [How to write a good README](https://github.com/banesullivan/README) by Bane Sullivan, for this README

---

Made by [Bedrock.engineer](https://bedrock.engineer). Questions or ideas? [Open an issue](https://github.com/bedrock-engineer/kijkdoos/issues). Licensed under [Apache-2.0](LICENSE).
