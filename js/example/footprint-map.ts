import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import {
  LngLatBounds,
  Map as MapLibre,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
  type FilterSpecification,
  type GeoJSONSource,
  type LayerSpecification,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { PDOK_AERIAL, PDOK_MAP } from "../src";

// MapLibre looks for its worker beside its own file, which a bundle doesn't have
setWorkerUrl(workerUrl);

export type Footprint = Feature<Polygon | MultiPolygon, { id: string; storey: string | null }>;

const BACKGROUNDS = { map: PDOK_MAP, aerial: PDOK_AERIAL };
export type Background = keyof typeof BACKGROUNDS;

const SELECTED = "#047efb";
const STOREY = "#9cc3ff";
const NONE: FilterSpecification = ["boolean", false];
const noFeatures: FeatureCollection = { type: "FeatureCollection", features: [] };

function boundsOf(features: Feature<Polygon | MultiPolygon>[]): LngLatBounds {
  const bounds = new LngLatBounds();
  for (const { geometry } of features) {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    polygons.flat(2).forEach(([lng, lat]) => bounds.extend([lng, lat]));
  }
  return bounds;
}

/**
 * A MapLibre map with the building's outline. Selected elements are filled in, with a ring around
 * each so that a small column stands out, and the rest of their storeys is faint.
 */
export class FootprintMap {
  readonly map: MapLibre;
  #outline: Feature<Polygon | MultiPolygon>;
  #footprints: Footprint[];

  constructor(
    container: HTMLElement,
    outline: Feature<Polygon | MultiPolygon>,
    footprints: Footprint[],
  ) {
    this.#outline = outline;
    this.#footprints = footprints;
    const backgrounds = Object.entries(BACKGROUNDS);
    this.map = new MapLibre({
      container,
      style: {
        version: 8,
        sources: {
          ...Object.fromEntries(
            backgrounds.map(([name, { url, maxZoom, attribution }]) => [
              name,
              { type: "raster", tiles: [url], tileSize: 256, maxzoom: maxZoom, attribution },
            ]),
          ),
          outline: { type: "geojson", data: outline },
          footprints: {
            type: "geojson",
            data: { type: "FeatureCollection", features: footprints },
          },
          rings: { type: "geojson", data: noFeatures },
        },
        layers: [
          ...backgrounds.map(([name]): LayerSpecification => ({
            id: name,
            type: "raster",
            source: name,
            layout: { visibility: name === "map" ? "visible" : "none" },
          })),
          {
            id: "storey",
            type: "fill",
            source: "footprints",
            filter: NONE,
            paint: { "fill-color": STOREY, "fill-opacity": 0.15 },
          },
          {
            id: "storey-line",
            type: "line",
            source: "footprints",
            filter: NONE,
            paint: { "line-color": STOREY },
          },
          {
            id: "outline",
            type: "line",
            source: "outline",
            // Dots: dashes without length, with round ends
            layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": "#e3262b", "line-width": 3, "line-dasharray": [0, 2] },
          },
          {
            id: "selected",
            type: "fill",
            source: "footprints",
            filter: NONE,
            paint: { "fill-color": SELECTED, "fill-opacity": 0.75 },
          },
          {
            id: "selected-line",
            type: "line",
            source: "footprints",
            filter: NONE,
            paint: { "line-color": SELECTED, "line-width": 2 },
          },
          {
            id: "rings",
            type: "circle",
            source: "rings",
            paint: {
              "circle-radius": 14,
              "circle-opacity": 0,
              "circle-stroke-color": SELECTED,
              "circle-stroke-width": 3,
            },
          },
        ],
      },
      bounds: boundsOf([outline]),
      fitBoundsOptions: { padding: 40 },
      maxZoom: 22,
      // The map turns but never tilts
      maxPitch: 0,
      pitchWithRotate: false,
      touchPitch: false,
    });
    this.map.addControl(new NavigationControl(), "top-left");
    this.map.addControl(new ScaleControl(), "bottom-left");
  }

  setBackground(background: Background): void {
    for (const name of Object.keys(BACKGROUNDS)) {
      this.map.setLayoutProperty(name, "visibility", name === background ? "visible" : "none");
    }
  }

  /** Shows these elements and goes to them, or back to the whole building without any. */
  select(ids: string[]): void {
    if (!this.map.getSource("rings")) {
      this.map.once("style.load", () => this.select(ids));
      return;
    }
    const selected = this.#footprints.filter(({ properties }) => ids.includes(properties.id));
    const storeys = [...new Set(selected.flatMap(({ properties }) => properties.storey ?? []))];
    const isSelected: FilterSpecification = ["in", ["get", "id"], ["literal", ids]];
    const isOnStorey: FilterSpecification = ["in", ["get", "storey"], ["literal", storeys]];
    for (const layer of ["storey", "storey-line"]) {
      this.map.setFilter(layer, ["all", isOnStorey, ["!", isSelected]]);
    }
    for (const layer of ["selected", "selected-line"]) {
      this.map.setFilter(layer, isSelected);
    }
    this.map.getSource<GeoJSONSource>("rings")!.setData({
      type: "FeatureCollection",
      features: selected.map((footprint) => ({
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: boundsOf([footprint]).getCenter().toArray() },
      })),
    });
    // Zoom 20 keeps some of the storey in view around a column
    this.map.fitBounds(boundsOf(selected.length ? selected : [this.#outline]), {
      padding: { top: 60, right: 60, bottom: 130, left: 60 }, // the card is at the bottom
      maxZoom: 20,
      duration: 600,
    });
  }
}
