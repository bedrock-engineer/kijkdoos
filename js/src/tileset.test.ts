import { afterEach, expect, test, vi } from "vitest";
import { tilesInBox, type LonLatBox } from "./tileset";

const region = (box: LonLatBox) => ({ region: [...box.map((d) => (d * Math.PI) / 180), 0, 100] });
const shift = (x: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];
const files: Record<string, unknown> = {
  "https://tiles.test/tiles?f=json": {
    root: {
      boundingVolume: region([3, 50, 7, 54]),
      geometricError: 500,
      refine: "REPLACE",
      transform: shift(10),
      content: { uri: "coarse.glb" },
      children: [
        {
          boundingVolume: region([5, 51, 6, 52]),
          geometricError: 100,
          content: { uri: "t/near.json" },
        },
        {
          boundingVolume: region([3, 53, 4, 54]),
          geometricError: 100,
          content: { uri: "t/far.json" },
        },
      ],
    },
  },
  "https://tiles.test/t/near.json": {
    root: {
      boundingVolume: region([5, 51, 6, 52]),
      geometricError: 0,
      transform: shift(5),
      content: { uri: "near.glb" },
    },
  },
};

afterEach(() => vi.unstubAllGlobals());

test("only the finest tiles in the box, with full addresses and transforms", async () => {
  vi.stubGlobal("fetch", async (url: string) => {
    expect(Object.keys(files)).toContain(url);
    return Response.json(files[url]);
  });
  const { root } = await tilesInBox("https://tiles.test/tiles?f=json", [5.4, 51.4, 5.5, 51.5]);
  const contents = root.children!.flatMap((tile) => tile.children!);
  expect(contents.map((tile) => tile.content!.uri)).toEqual(["https://tiles.test/t/near.glb"]);
  expect(contents[0].transform).toEqual(shift(15));
});
