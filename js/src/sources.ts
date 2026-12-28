/** Map tiles in Web Mercator, with `{z}`, `{x}` and `{y}` in the URL. */
export interface MapSource {
  url: string;
  maxZoom: number;
  attribution: string;
}

/** Elevation tiles in Terrarium's format, in the heights of the viewer's CRS. */
export interface TerrainSource {
  url: string;
  tileSize: number;
  /** From fine to coarse: the first zoom level with a tile at the center is used. */
  zooms: number[];
  attribution: string;
}

/** 3D Tiles at heights above the ellipsoid. */
export interface TilesSource {
  url: string;
  attribution: string;
}

export const PDOK_MAP: MapSource = {
  url: "https://service.pdok.nl/brt/achtergrondkaart/wmts/v2_0/standaard/EPSG:3857/{z}/{x}/{y}.png",
  maxZoom: 19,
  attribution: "Map: Kadaster / PDOK (CC BY 4.0)",
};

export const PDOK_AERIAL: MapSource = {
  url: "https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/{z}/{x}/{y}.jpeg",
  maxZoom: 20,
  attribution: "Aerial photo: Beeldmateriaal Nederland / PDOK (CC BY 4.0)",
};

export const OPENSTREETMAP: MapSource = {
  url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  maxZoom: 19,
  attribution: "Map: © OpenStreetMap contributors",
};

export const MAPTERHORN: TerrainSource = {
  url: "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp",
  tileSize: 512,
  zooms: [16, 15, 14, 13, 12],
  attribution: "Terrain: Mapterhorn",
};

/** The Netherlands' buildings, from the 3D BAG. */
export const PDOK_3D_BUILDINGS: TilesSource = {
  url: "https://api.pdok.nl/kadaster/3d-basisvoorziening/ogc/v1/collections/gebouwen/3dtiles?f=json",
  attribution: "Buildings: 3D Basisvoorziening, Kadaster (CC BY 4.0)",
};
