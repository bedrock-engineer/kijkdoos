# @bedrock-engineer/kijkdoos

A good-looking 3D viewer for georeferenced geometry and its properties, on a map with terrain and 3D Tiles, built on [Giro3D](https://giro3d.org) and [three.js](https://threejs.org).

[![The structure of Sixty5 in Eindhoven among the buildings of the 3D BAG, beside a map with the footprint of the selected floor](https://raw.githubusercontent.com/bedrock-engineer/kijkdoos/main/docs/images/sixty5.webp)](https://bedrock-engineer.github.io/kijkdoos/)

## Installation

```sh
npm install @bedrock-engineer/kijkdoos
```

## Usage

```ts
import {
  MAPTERHORN,
  PDOK_3D_BUILDINGS,
  PDOK_MAP,
  RD_NEW,
  Viewer,
} from "@bedrock-engineer/kijkdoos";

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

A glb has no CRS and no ids of its own. Its x, y and z are metres to the east, up, and to the south, and the names of its nodes are the ids.

Without a file, `viewer.addModel({ parts })` takes plain arrays as three.js has them: each part has an `id`, `positions`, and optionally `indices`, a `color` and a `matrix`. Parts that share their arrays, such as a hundred equal doors, are kept in memory once.

Dragging turns the camera around the point under the mouse, and with the right button it slides. To drag the ground as on a map instead, call `viewer.setNavigation(new MapNavigation())`. Your own class can be a navigation too; see the type `Navigation`.

[Source, example and more on GitHub](https://github.com/bedrock-engineer/kijkdoos)

---

Made by [Bedrock.engineer](https://bedrock.engineer). Questions or ideas? [Open an issue](https://github.com/bedrock-engineer/kijkdoos/issues). Licensed under Apache-2.0.
