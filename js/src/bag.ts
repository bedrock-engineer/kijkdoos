/** `[west, south, east, north]` in degrees. */
export type LonLatBox = [west: number, south: number, east: number, north: number];

/** The buildings registered in the BAG in the box, as rings of longitude and latitude. */
export async function bagPanden(box: LonLatBox): Promise<number[][][][]> {
  type Geometry =
    | { type: "Polygon"; coordinates: number[][][] }
    | { type: "MultiPolygon"; coordinates: number[][][][] };
  const response = await fetch(
    `https://api.pdok.nl/kadaster/bag/ogc/v2/collections/pand/items?f=json&limit=1000&bbox=${box.join(",")}`,
  );
  if (!response.ok) {
    throw new Error(`${response.status} for the BAG`);
  }
  const { features } = (await response.json()) as { features: { geometry: Geometry }[] };
  return features.flatMap(({ geometry }) =>
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates,
  );
}
