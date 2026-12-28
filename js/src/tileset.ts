export interface Tile {
  boundingVolume: { region?: number[]; [other: string]: unknown };
  geometricError: number;
  refine?: string;
  transform?: number[];
  content?: { uri: string };
  children?: Tile[];
}

export interface Tileset {
  asset: { version: string };
  geometricError: number;
  root: Tile;
}

/** `[west, south, east, north]` in degrees. */
export type LonLatBox = [west: number, south: number, east: number, north: number];

// An empty parent's error passes the renderer's target of 16 pixels within about 3 km, on a
// screen that is 1080 pixels high.
const NEARBY = 40;

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${response.status} for ${url}`);
  }
  return response.json() as Promise<T>;
}

function multiply(a: number[], b: number[]): number[] {
  return Array.from({ length: 16 }, (_, i) =>
    [0, 1, 2, 3].reduce((sum, k) => sum + a[4 * k + (i % 4)] * b[4 * Math.floor(i / 4) + k], 0),
  );
}

/**
 * A tileset with only the finest tiles in the box, each of which loads when the camera comes near.
 *
 * It walks the tree itself, because 3d-tiles-renderer also loads the siblings of each tile it
 * uses: for a tileset of a whole country, that is half the country.
 */
export async function tilesInBox(url: string, box: LonLatBox): Promise<Tileset> {
  const [west, south, east, north] = box.map((degrees) => (degrees * Math.PI) / 180);
  const overlaps = ({ boundingVolume: { region } }: Tile) =>
    !region || (region[0] <= east && region[2] >= west && region[1] <= north && region[3] >= south);
  const found: Tile[] = [];

  async function walk(tile: Tile, base: string, parent?: number[], refineAs = "REPLACE") {
    if (!overlaps(tile)) {
      return;
    }
    const refine = (tile.refine ?? refineAs).toUpperCase();
    const transform =
      parent && tile.transform ? multiply(parent, tile.transform) : (tile.transform ?? parent);
    const uri = tile.content && new URL(tile.content.uri, base).href;
    if (uri && new URL(uri).pathname.endsWith(".json")) {
      await walk((await fetchJson<Tileset>(uri)).root, uri, transform, refine);
      return;
    }
    const children = (tile.children ?? []).filter(overlaps);
    const isFinest = children.length === 0 || tile.geometricError === 0;
    if (uri && (isFinest || refine === "ADD")) {
      const { boundingVolume } = tile;
      const content = { boundingVolume, geometricError: 0, transform, content: { uri } };
      found.push({ boundingVolume, geometricError: NEARBY, refine: "ADD", children: [content] });
    }
    if (!isFinest) {
      await Promise.all(children.map((child) => walk(child, base, transform, refine)));
    }
  }

  await walk((await fetchJson<Tileset>(url)).root, url);
  return {
    asset: { version: "1.1" },
    geometricError: 1000,
    root: {
      geometricError: 1000,
      refine: "ADD",
      boundingVolume: { region: [west, south, east, north, -100, 500] },
      children: found,
    },
  };
}

/** The buildings registered in the BAG in the box, as rings of longitude and latitude. */
export async function bagPanden(box: LonLatBox): Promise<number[][][][]> {
  type Geometry =
    | { type: "Polygon"; coordinates: number[][][] }
    | { type: "MultiPolygon"; coordinates: number[][][][] };
  const { features } = await fetchJson<{ features: { geometry: Geometry }[] }>(
    `https://api.pdok.nl/kadaster/bag/ogc/v2/collections/pand/items?f=json&limit=1000&bbox=${box.join(",")}`,
  );
  return features.flatMap(({ geometry }) =>
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates,
  );
}
